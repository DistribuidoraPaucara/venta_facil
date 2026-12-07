<?php

namespace App\Http\Controllers\Api;

use App\Helpers\ApiResponse;
use App\Http\Controllers\Controller;
use App\Models\FraccionamientoMasivo;
use App\Models\MovimientoFraccionamiento;
use App\Services\FraccionamientoMasivoService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

class FraccionamientoMasivoApiController extends Controller
{
    public function __construct(
        private FraccionamientoMasivoService $service
    ) {}

    /**
     * POST /api/fraccionamientos-masivos
     * Registrar múltiples fraccionamientos en una sola operación
     */
    public function store(Request $request): JsonResponse
    {
        try {
            // Almacén y productos solo de la empresa del usuario (antes se aceptaba el ID de cualquier empresa)
            $empresaId = auth()->user()?->empresa_id;
            $validated = $request->validate([
                'almacen_id' => ['required', 'integer', Rule::exists('almacenes', 'id')->where('empresa_id', $empresaId)],
                'sector_id' => 'nullable|integer',  // Ya no se valida contra base de datos (se obtiene del servicio)
                'razon' => 'required|in:fraccionamiento_manual,fraccionamiento_compra,reagrupamiento,ajuste_inventario',
                'notas' => 'nullable|string|max:1000',
                'detalles' => 'required|array|min:1',
                'detalles.*.producto_padre_id' => ['required', 'integer', Rule::exists('productos', 'id')->where('empresa_id', $empresaId)],
                'detalles.*.cantidad_padre' => 'required|numeric|min:0.01',
                'detalles.*.producto_hijo_id' => ['required', 'integer', Rule::exists('productos', 'id')->where('empresa_id', $empresaId)],
                'detalles.*.cantidad_hijo' => 'required|numeric|min:0.01',
                'detalles.*.factor_conversion' => 'nullable|numeric|min:0.01',
            ]);

            // El sector ya no es requerido porque se obtiene de stock_limites de cada producto
            $fm = $this->service->registrar(
                $validated['almacen_id'],
                $validated['sector_id'] ?? 0,  // Ya no es utilizado, se obtiene del servicio
                $validated['detalles'],
                $validated['razon'],
                $validated['notas'] ?? null
            );

            return ApiResponse::success(
                FraccionamientoMasivo::conRelaciones()->find($fm->id),
                'Fraccionamiento masivo registrado exitosamente',
                201
            );
        } catch (\Exception $e) {
            Log::error('Error en fraccionamiento masivo', [
                'error' => $e->getMessage(),
                'user_id' => auth()->id(),
            ]);

            return ApiResponse::error($e->getMessage(), 400);
        }
    }

    /**
     * GET /api/fraccionamientos-masivos
     * Historial unificado de fraccionamientos de la empresa del usuario:
     *  - masivos (pantalla web, varios productos por operación): tabla fraccionamiento_masivos, código FM-n
     *  - individuales (app, Actualizar stock, transferencias): tabla movimientos_fraccionamiento, código FR-n
     * Una sola paginación ordenada por fecha sobre las dos tablas.
     */
    public function index(Request $request): JsonResponse
    {
        try {
            $origen = (string) $request->string('origen'); // web | app | transferencia | ''

            $masivos = $this->filtrarMasivos($this->deLaEmpresa(FraccionamientoMasivo::query()), $request);
            $individuales = $this->filtrarIndividuales($this->individualesDeLaEmpresa(), $request);

            if ($origen === 'app') {
                $individuales->where(fn ($q) => $q->whereNull('notas')->orWhere('notas', 'not ilike', 'Para transferir%'));
            } elseif ($origen === 'transferencia') {
                $individuales->where('notas', 'ilike', 'Para transferir%');
            }

            $partes = [];
            if ($origen === '' || $origen === 'web') {
                $partes[] = $masivos->toBase()->select([DB::raw("'masivo' as tipo"), 'fraccionamiento_masivos.id', 'fraccionamiento_masivos.fecha_fraccionamiento']);
            }
            if ($origen !== 'web') {
                $partes[] = $individuales->toBase()->select([DB::raw("'individual' as tipo"), 'movimientos_fraccionamiento.id', 'movimientos_fraccionamiento.fecha_fraccionamiento']);
            }
            $union = array_shift($partes);
            foreach ($partes as $parte) {
                $union->unionAll($parte);
            }

            $perPage = $request->integer('per_page', 15);
            $perPage = in_array($perPage, [15, 30, 50], true) ? $perPage : 15;

            $pagina = DB::query()->fromSub($union, 'u')
                ->orderByDesc('fecha_fraccionamiento')
                ->orderByDesc('id')
                ->paginate($perPage);

            // Cargar cada fila con sus relaciones y llevarla a una forma común
            $ids = collect($pagina->items())->groupBy('tipo')->map(fn ($g) => $g->pluck('id'));
            $cargadosM = FraccionamientoMasivo::conRelaciones()->whereIn('id', $ids->get('masivo', collect()))->get()->keyBy('id');
            $cargadosI = MovimientoFraccionamiento::with([
                'almacen:id,nombre', 'sector:id,nombre', 'usuario:id,name',
                'productoPadre:id,nombre,sku', 'productoHijo:id,nombre,sku',
                'unidadPadre:id,nombre,codigo', 'unidadHijo:id,nombre,codigo',
            ])->whereIn('id', $ids->get('individual', collect()))->get()->keyBy('id');

            $filas = collect($pagina->items())->map(function ($f) use ($cargadosM, $cargadosI) {
                return $f->tipo === 'masivo'
                    ? $this->filaMasivo($cargadosM->get($f->id))
                    : $this->filaIndividual($cargadosI->get($f->id));
            })->filter()->values();

            $pagina->setCollection($filas);

            // Resumen de la empresa (sin filtros) para las tarjetas
            $inicioMes = now()->startOfMonth();
            $m = $this->deLaEmpresa(FraccionamientoMasivo::query());
            $i = $this->individualesDeLaEmpresa();
            $ultimas = array_filter([(clone $m)->max('fecha_fraccionamiento'), (clone $i)->max('fecha_fraccionamiento')]);
            $resumen = [
                'total'      => (clone $m)->count() + (clone $i)->count(),
                'mes'        => (clone $m)->where('fecha_fraccionamiento', '>=', $inicioMes)->count()
                              + (clone $i)->where('fecha_fraccionamiento', '>=', $inicioMes)->count(),
                'lineas_mes' => (int) (clone $m)->where('fecha_fraccionamiento', '>=', $inicioMes)->sum('cantidad_detalles')
                              + (clone $i)->where('fecha_fraccionamiento', '>=', $inicioMes)->count(),
                'ultima'     => $ultimas ? max($ultimas) : null,
            ];

            return ApiResponse::success(['pagina' => $pagina, 'resumen' => $resumen]);
        } catch (\Exception $e) {
            Log::error('Error al listar fraccionamientos', [
                'error' => $e->getMessage(),
            ]);

            return ApiResponse::error('Error al listar', 500);
        }
    }

    private function filtrarMasivos($q, Request $request)
    {
        $this->filtrosComunes($q, $request, 'fraccionamiento_masivos');

        if ($request->filled('busqueda')) {
            [$t, $num, $prefijo] = $this->terminoBusqueda($request);
            $q->where(function ($w) use ($t, $num, $prefijo) {
                if ($prefijo !== 'FR') {
                    $w->whereHas('detalles', function ($d) use ($t) {
                        $d->whereHas('productoPadre', fn ($p) => $this->coincideProducto($p, $t))
                          ->orWhereHas('productoHijo', fn ($p) => $this->coincideProducto($p, $t));
                    });
                }
                if ($num !== null && $prefijo !== 'FR') {
                    $w->orWhere('fraccionamiento_masivos.id', $num);
                }
                if ($prefijo === 'FR') {
                    $w->whereRaw('1 = 0'); // "FR-n" es un individual: ningún masivo coincide
                }
            });
        }

        return $q;
    }

    private function filtrarIndividuales($q, Request $request)
    {
        $this->filtrosComunes($q, $request, 'movimientos_fraccionamiento');

        if ($request->filled('busqueda')) {
            [$t, $num, $prefijo] = $this->terminoBusqueda($request);
            $q->where(function ($w) use ($t, $num, $prefijo) {
                if ($prefijo !== 'FM') {
                    $w->whereHas('productoPadre', fn ($p) => $this->coincideProducto($p, $t))
                      ->orWhereHas('productoHijo', fn ($p) => $this->coincideProducto($p, $t));
                }
                if ($num !== null && $prefijo !== 'FM') {
                    $w->orWhere('movimientos_fraccionamiento.id', $num);
                }
                if ($prefijo === 'FM') {
                    $w->whereRaw('1 = 0');
                }
            });
        }

        return $q;
    }

    private function filtrosComunes($q, Request $request, string $tabla): void
    {
        if ($request->filled('almacen_id')) {
            $q->where("{$tabla}.almacen_id", $request->integer('almacen_id'));
        }
        if ($request->filled('usuario_id')) {
            $q->where("{$tabla}.usuario_id", $request->integer('usuario_id'));
        }
        if ($request->filled('razon')) {
            $q->where("{$tabla}.razon", (string) $request->string('razon'));
        }
        if ($request->filled('fecha_desde')) {
            $q->whereDate("{$tabla}.fecha_fraccionamiento", '>=', (string) $request->string('fecha_desde'));
        }
        if ($request->filled('fecha_hasta')) {
            $q->whereDate("{$tabla}.fecha_fraccionamiento", '<=', (string) $request->string('fecha_hasta'));
        }
    }

    /** [texto, número de operación o null, prefijo 'FM'|'FR'|null] */
    private function terminoBusqueda(Request $request): array
    {
        $t = trim((string) $request->string('busqueda'));
        $prefijo = null;
        $resto = $t;
        if (preg_match('/^(FM|FR)\s*-?\s*(\d+)$/i', $t, $m)) {
            $prefijo = strtoupper($m[1]);
            $resto = $m[2];
        }
        $resto = ltrim($resto, '#');

        return [$t, ctype_digit($resto) ? (int) $resto : null, $prefijo];
    }

    private function coincideProducto($p, string $t)
    {
        return $p->where('nombre', 'ilike', "%{$t}%")->orWhere('sku', 'ilike', "%{$t}%");
    }

    private function filaMasivo(?FraccionamientoMasivo $f): ?array
    {
        if (! $f) {
            return null;
        }

        return [
            'tipo'                  => 'masivo',
            'id'                    => $f->id,
            'codigo'                => "FM-{$f->id}",
            'origen'                => 'web',
            'fecha_fraccionamiento' => $f->fecha_fraccionamiento?->toIso8601String(),
            'razon'                 => $f->razon,
            'notas'                 => $f->notas,
            'almacen'               => $f->almacen?->only(['id', 'nombre']),
            'sector'                => $f->sector?->only(['id', 'nombre']),
            'usuario'               => $f->usuario?->only(['id', 'name']),
            'detalles'              => $f->detalles->sortBy('numero_linea')->values()->map(fn ($d) => [
                'id'                => $d->id,
                'numero_linea'      => $d->numero_linea,
                'cantidad_padre'    => $d->cantidad_padre,
                'cantidad_hijo'     => $d->cantidad_hijo,
                'factor_conversion' => $d->factor_conversion,
                'producto_padre'    => $d->productoPadre?->only(['id', 'nombre', 'sku']),
                'producto_hijo'     => $d->productoHijo?->only(['id', 'nombre', 'sku']),
                'unidad_padre'      => $d->unidadPadre?->only(['id', 'nombre', 'codigo']),
                'unidad_hijo'       => $d->unidadHijo?->only(['id', 'nombre', 'codigo']),
            ]),
        ];
    }

    private function filaIndividual(?MovimientoFraccionamiento $f): ?array
    {
        if (! $f) {
            return null;
        }
        $esTransferencia = str_starts_with((string) $f->notas, 'Para transferir');
        $padre = (float) $f->cantidad_padre;

        return [
            'tipo'                  => 'individual',
            'id'                    => $f->id,
            'codigo'                => "FR-{$f->id}",
            'origen'                => $esTransferencia ? 'transferencia' : 'app',
            'fecha_fraccionamiento' => $f->fecha_fraccionamiento?->toIso8601String(),
            'razon'                 => $f->razon,
            'notas'                 => $f->notas,
            'almacen'               => $f->almacen?->only(['id', 'nombre']),
            'sector'                => $f->sector?->only(['id', 'nombre']),
            'usuario'               => $f->usuario?->only(['id', 'name']),
            'detalles'              => [[
                'id'                => $f->id,
                'numero_linea'      => 1,
                'cantidad_padre'    => $f->cantidad_padre,
                'cantidad_hijo'     => $f->cantidad_hijo,
                'factor_conversion' => $padre > 0 ? round((float) $f->cantidad_hijo / $padre, 4) : null,
                'producto_padre'    => $f->productoPadre?->only(['id', 'nombre', 'sku']),
                'producto_hijo'     => $f->productoHijo?->only(['id', 'nombre', 'sku']),
                'unidad_padre'      => $f->unidadPadre?->only(['id', 'nombre', 'codigo']),
                'unidad_hijo'       => $f->unidadHijo?->only(['id', 'nombre', 'codigo']),
            ]],
        ];
    }

    /** Individuales (app, Actualizar stock, transferencias) de almacenes de la empresa del usuario */
    private function individualesDeLaEmpresa()
    {
        $empresaId = auth()->user()?->empresa_id;

        return MovimientoFraccionamiento::query()->whereHas('almacen', fn ($q) => $q->where('empresa_id', $empresaId));
    }

    /**
     * GET /api/fraccionamientos-masivos/{id}
     */
    public function show(FraccionamientoMasivo $fraccionamientoMasivo): JsonResponse
    {
        // Antes: $fm->conRelaciones()->first() armaba una consulta nueva y devolvía el PRIMER registro de la tabla
        $esDeLaEmpresa = $this->deLaEmpresa(FraccionamientoMasivo::whereKey($fraccionamientoMasivo->id))->exists();
        if (! $esDeLaEmpresa) {
            return ApiResponse::error('No encontrado', 404);
        }

        return ApiResponse::success(FraccionamientoMasivo::conRelaciones()->find($fraccionamientoMasivo->id));
    }

    /** Solo operaciones de almacenes de la empresa del usuario */
    private function deLaEmpresa($query)
    {
        $empresaId = auth()->user()?->empresa_id;

        return $query->whereHas('almacen', fn ($q) => $q->where('empresa_id', $empresaId));
    }
}
