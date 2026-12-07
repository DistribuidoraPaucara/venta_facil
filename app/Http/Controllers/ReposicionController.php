<?php

namespace App\Http\Controllers;

use App\Models\Reposicion;
use App\Models\ReposicionDetalle;
use App\Models\Almacen;
use App\Models\Producto;
use App\Models\StockLimite;
use App\Models\StockProducto;
use App\Models\MovimientoInventario;
use App\Helpers\ApiResponse;
use App\Services\ReposicionSugeridaService;
use App\Services\TransferenciaProductoService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class ReposicionController extends Controller
{
    /**
     * API (app móvil): qué reponer de ALMACÉN PRINCIPAL a SALA DE VENTAS, qué comprar
     * para el almacén y qué comprar directo para sala (productos sin límite en principal).
     */
    public function sugerenciasApi(ReposicionSugeridaService $service): \Illuminate\Http\JsonResponse
    {
        return ApiResponse::success($service->calcular((int) auth()->user()->empresa_id));
    }

    public function index()
    {
        $this->authorize('viewAny', Reposicion::class);

        $user     = auth()->user();
        $estado   = in_array(request('estado'), ['BORRADOR', 'ENVIADO', 'RECIBIDO'], true) ? request('estado') : '';
        $busqueda = trim((string) request('busqueda', ''));

        $reposiciones = Reposicion::with(['almacenOrigen:id,nombre', 'almacenDestino:id,nombre', 'usuario:id,name'])
            ->withCount('detalles')
            ->withSum('detalles as unidades_solicitadas', 'cantidad_solicitada')
            ->withSum('detalles as unidades_recibidas', 'cantidad_recibida')
            ->where('empresa_id', $user->empresa_id)
            ->when($estado, fn ($q) => $q->where('estado', $estado))
            ->when($busqueda !== '', fn ($q) => $q->where('numero', 'ilike', "%{$busqueda}%"))
            ->latest()
            ->paginate(20)
            ->withQueryString();

        // Cuántas hay en cada estado (sin filtros), para los indicadores y las pestañas
        $porEstado = Reposicion::where('empresa_id', $user->empresa_id)
            ->selectRaw('estado, count(*) as total')
            ->groupBy('estado')
            ->pluck('total', 'estado');

        return Inertia::render('reposiciones/Index', [
            'reposiciones' => $reposiciones,
            'porEstado'    => [
                'BORRADOR' => (int) ($porEstado['BORRADOR'] ?? 0),
                'ENVIADO'  => (int) ($porEstado['ENVIADO'] ?? 0),
                'RECIBIDO' => (int) ($porEstado['RECIBIDO'] ?? 0),
            ],
            'filtros' => ['estado' => $estado, 'busqueda' => $busqueda],
            'puede'   => [
                'crear'    => $user->can('inventario.reposiciones.create'),
                'editar'   => $user->can('inventario.reposiciones.edit'),
                'eliminar' => $user->can('inventario.reposiciones.delete'),
            ],
        ]);
    }

    public function create()
    {
        $this->authorize('create', Reposicion::class);

        $empresa = auth()->user()->empresa;
        $almacenes = Almacen::where('empresa_id', $empresa->id)->get();

        // Encontrar almacén principal y sala de ventas por nombre
        $almacenPrincipal = $almacenes->first(fn($a) =>
            stripos($a->nombre, 'principal') !== false
        );
        $almacenDestino = $almacenes->first(fn($a) =>
            stripos($a->nombre, 'sala') !== false || stripos($a->nombre, 'venta') !== false
        );

        $almacenDefecto = $almacenDestino?->id;

        return Inertia::render('reposiciones/Create', [
            'almacenes' => $almacenes,
            // Diferido: la página se abre de inmediato y esta consulta (recorre TODOS los
            // productos con límites de stock) se pide aparte, en segundo plano.
            'productosStockBajo' => Inertia::defer(function () use ($almacenDefecto, $almacenPrincipal) {
                $productosStockBajo = collect();

                if (!$almacenDefecto || !$almacenPrincipal) {
                    return $productosStockBajo->values();
                }

                // Obtener todos los límites de stock definidos para este almacén
                $limites = StockLimite::where('almacen_id', $almacenDefecto)
                    ->with([
                        'producto',
                        // Códigos de barra activos, el principal primero
                        'producto.codigosBarra' => fn($q) => $q->where('activo', true)
                            ->orderByDesc('es_principal')
                            ->select('id', 'producto_id', 'codigo', 'es_principal'),
                        'sector',
                        // Proveedores del producto, para filtrar la lista
                        'producto.productoProveedores:id,producto_id,proveedor_id,es_principal',
                        'producto.productoProveedores.proveedor:id,nombre',
                    ])
                    ->get()
                    ->groupBy('producto_id');

                // Para cada producto con límites definidos, verificar si está cerca del mínimo
                foreach ($limites as $productoId => $limitesProducto) {
                    $producto = $limitesProducto->first()->producto;

                    // Sumar cantidad disponible de TODOS los lotes en almacén destino
                    $totalDisponible = DB::table('stock_productos')
                        ->where('producto_id', $productoId)
                        ->where('almacen_id', $almacenDefecto)
                        ->whereNull('deleted_at')
                        ->sum('cantidad_disponible');

                    // Obtener el límite mínimo más bajo para este producto
                    $stockMinimoRequerido = $limitesProducto->min('stock_minimo');

                    // Calcular threshold de advertencia (20% por encima del mínimo)
                    $umbralAdvertencia = $stockMinimoRequerido * 1.2;

                    // Verificar stock disponible en almacén principal
                    $stockPrincipal = DB::table('stock_productos')
                        ->where('producto_id', $productoId)
                        ->where('almacen_id', $almacenPrincipal->id)
                        ->whereNull('deleted_at')
                        ->sum('cantidad_disponible');

                    // Si el stock está cerca del mínimo Y hay stock en principal, incluir en reposición
                    if ($totalDisponible <= $umbralAdvertencia && $stockPrincipal > 0) {
                        $producto->stock_actual = $totalDisponible;
                        $producto->stock_minimo_requerido = $stockMinimoRequerido;
                        $producto->umbral_advertencia = $umbralAdvertencia;
                        $producto->stock_principal = $stockPrincipal;

                        // Obtener sector desde stock_limites
                        $sector = $limitesProducto->first()->sector;
                        $producto->sector = $sector;

                        // Todos sus proveedores, el principal primero
                        $producto->proveedores_producto = $producto->productoProveedores
                            ->sortByDesc('es_principal')
                            ->map(fn ($pp) => ['id' => $pp->proveedor_id, 'nombre' => $pp->proveedor?->nombre ?? "Proveedor #{$pp->proveedor_id}"])
                            ->values();
                        $producto->unsetRelation('productoProveedores');

                        // Obtener stock máximo para calcular cantidad sugerida
                        $stockMaximoRequerido = $limitesProducto->max('stock_maximo');
                        $producto->stock_maximo_requerido = $stockMaximoRequerido;

                        // Cantidad sugerida: mínimo entre (lo que falta para llegar al máximo, lo disponible en principal)
                        $faltaParaLlenar = max(0, $stockMaximoRequerido - $totalDisponible);
                        $cantidad_sugerida = min($faltaParaLlenar, $stockPrincipal);
                        $producto->cantidad_sugerida = $cantidad_sugerida;

                        $productosStockBajo->push($producto);
                    }
                }

                return $productosStockBajo->values();
            }),
        ]);
    }

    public function store(Request $request, TransferenciaProductoService $transferenciaService)
    {
        $this->authorize('create', Reposicion::class);

        $validated = $request->validate([
            'almacen_origen_id' => 'required|exists:almacenes,id',
            'almacen_destino_id' => 'required|exists:almacenes,id',
            'observaciones' => 'nullable|string',
            'detalles' => 'required|array|min:1',
            'detalles.*.producto_id' => 'required|exists:productos,id',
            'detalles.*.cantidad_solicitada' => 'required|integer|min:1',
        ]);

        DB::beginTransaction();
        try {
            $reposicion = Reposicion::create([
                'numero' => 'temp',
                'empresa_id' => auth()->user()->empresa_id,
                'almacen_origen_id' => $validated['almacen_origen_id'],
                'almacen_destino_id' => $validated['almacen_destino_id'],
                'estado' => 'RECIBIDO',
                'observaciones' => $validated['observaciones'] ?? null,
                'usuario_id' => auth()->id(),
                'fecha_envio' => now(),
                'fecha_recepcion' => now(),
            ]);

            // Actualizar número con el ID
            $reposicion->update(['numero' => 'REP-' . $reposicion->id]);

            foreach ($validated['detalles'] as $detalle) {
                ReposicionDetalle::create([
                    'reposicion_id' => $reposicion->id,
                    'producto_id' => $detalle['producto_id'],
                    'cantidad_solicitada' => $detalle['cantidad_solicitada'],
                    // Se procesa completa en este mismo paso (o falla toda), así que se recibe lo solicitado
                    'cantidad_recibida' => $detalle['cantidad_solicitada'],
                ]);
            }

            // ✅ PROCESAR AUTOMÁTICAMENTE: mover el stock lote por lote (primero el que vence antes)
            $reposicion->load(['almacenOrigen', 'almacenDestino']);
            foreach ($reposicion->detalles as $detalle) {
                $this->moverStockPorLotes($reposicion, $detalle->producto_id, (float) $detalle->cantidad_solicitada, $transferenciaService);
            }

            DB::commit();
            return redirect('/inventario/reposiciones')->with('success', 'Reposición procesada correctamente');
        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error creando reposición: ' . $e->getMessage());
            return back()->withErrors(['error' => $e->getMessage()]);
        }
    }

    /**
     * Mueve la cantidad del almacén origen al destino repartiéndola entre los lotes del origen
     * (FEFO: primero el que vence antes, los sin vencimiento al final). Cada lote entra en
     * destino al MISMO lote (se crea si no existe) y registra su propio movimiento.
     */
    private function moverStockPorLotes(
        Reposicion $reposicion,
        int $productoId,
        float $cantidad,
        TransferenciaProductoService $transferenciaService
    ): void {
        $lotes = StockProducto::where('producto_id', $productoId)
            ->where('almacen_id', $reposicion->almacen_origen_id)
            ->where('cantidad_disponible', '>', 0)
            ->orderByRaw('CASE WHEN fecha_vencimiento IS NULL THEN 1 ELSE 0 END')
            ->orderBy('fecha_vencimiento')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        $disponible = (float) $lotes->sum('cantidad_disponible');
        if ($disponible < $cantidad) {
            $nombre = Producto::whereKey($productoId)->value('nombre') ?? "ID {$productoId}";
            throw new \Exception(
                "Stock insuficiente en {$reposicion->almacenOrigen->nombre} para '{$nombre}'. " .
                "Disponible: {$disponible}, solicitado: {$cantidad}"
            );
        }

        $pendiente = $cantidad;
        foreach ($lotes as $lote) {
            if ($pendiente <= 0) {
                break;
            }

            $mover = min($pendiente, (float) $lote->cantidad_disponible);
            $stockDestino = $transferenciaService->obtenerOCrearStockDestino($lote, $reposicion->almacen_destino_id);

            MovimientoInventario::registrar(
                $lote,
                -$mover,
                'SALIDA_REPOSICION',
                'Reposición a ' . $reposicion->almacenDestino->nombre,
                $reposicion->numero,
                auth()->id(),
                referenciaTipo: 'REPOSICION',
                referenciaId: $reposicion->id
            );

            MovimientoInventario::registrar(
                $stockDestino,
                $mover,
                'ENTRADA_REPOSICION',
                'Reposición desde ' . $reposicion->almacenOrigen->nombre,
                $reposicion->numero,
                auth()->id(),
                referenciaTipo: 'REPOSICION',
                referenciaId: $reposicion->id
            );

            $pendiente -= $mover;
        }
    }

    public function show(Reposicion $reposicion)
    {
        $this->authorize('view', $reposicion);

        $reposicion->load([
            'almacenOrigen:id,nombre',
            'almacenDestino:id,nombre',
            'usuario:id,name',
            'detalles.producto:id,nombre,sku,unidad_medida_id',
            'detalles.producto.unidad:id,nombre',
        ]);

        $user = auth()->user();

        return Inertia::render('reposiciones/Show', [
            'reposicion' => $reposicion,
            'puede'      => [
                'editar'   => $user->can('inventario.reposiciones.edit'),
                'eliminar' => $user->can('inventario.reposiciones.delete'),
                'enviar'   => $user->can('inventario.reposiciones.enviar'),
                'recibir'  => $user->can('inventario.reposiciones.recibir'),
            ],
        ]);
    }

    public function edit(Reposicion $reposicion)
    {
        $this->authorize('update', $reposicion);

        if ($reposicion->estado !== 'BORRADOR') {
            return back()->withErrors(['error' => 'Solo se pueden editar reposiciones en estado BORRADOR']);
        }

        $empresa = auth()->user()->empresa;
        $almacenes = Almacen::where('empresa_id', $empresa->id)->get();

        $reposicion->load(['detalles.producto:id,nombre,sku,unidad_medida_id', 'detalles.producto.unidad:id,nombre']);

        return Inertia::render('reposiciones/Edit', [
            'reposicion' => $reposicion,
            'almacenes' => $almacenes,
        ]);
    }

    public function update(Request $request, Reposicion $reposicion)
    {
        $this->authorize('update', $reposicion);

        if ($reposicion->estado !== 'BORRADOR') {
            return back()->withErrors(['error' => 'Solo se pueden editar reposiciones en estado BORRADOR']);
        }

        $validated = $request->validate([
            'almacen_origen_id' => 'required|exists:almacenes,id',
            'almacen_destino_id' => 'required|exists:almacenes,id',
            'observaciones' => 'nullable|string',
            'detalles' => 'required|array|min:1',
            'detalles.*.producto_id' => 'required|exists:productos,id',
            'detalles.*.cantidad_solicitada' => 'required|integer|min:1',
        ]);

        DB::beginTransaction();
        try {
            $reposicion->update([
                'almacen_origen_id' => $validated['almacen_origen_id'],
                'almacen_destino_id' => $validated['almacen_destino_id'],
                'observaciones' => $validated['observaciones'] ?? null,
            ]);

            $reposicion->detalles()->delete();
            foreach ($validated['detalles'] as $detalle) {
                ReposicionDetalle::create([
                    'reposicion_id' => $reposicion->id,
                    'producto_id' => $detalle['producto_id'],
                    'cantidad_solicitada' => $detalle['cantidad_solicitada'],
                ]);
            }

            DB::commit();
            return redirect()->route('inventario.reposiciones.show', $reposicion)->with('success', 'Reposición actualizada correctamente');
        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error actualizando reposición: ' . $e->getMessage());
            return back()->withErrors(['error' => 'Error al actualizar la reposición']);
        }
    }

    public function destroy(Reposicion $reposicion)
    {
        $this->authorize('delete', $reposicion);

        if ($reposicion->estado !== 'BORRADOR') {
            return back()->withErrors(['error' => 'Solo se pueden eliminar reposiciones en estado BORRADOR']);
        }

        $reposicion->delete();
        return redirect()->route('inventario.reposiciones.index')->with('success', 'Reposición eliminada correctamente');
    }

    /**
     * BORRADOR → ENVIADO. Todavía no mueve stock (eso pasa al recibir), pero valida que el
     * origen tenga hoy lo suficiente de cada producto, para no despachar algo que no existe.
     * El permiso específico (inventario.reposiciones.enviar) lo exige la ruta.
     */
    public function enviar(Reposicion $reposicion)
    {
        $this->authorize('view', $reposicion);

        try {
            DB::transaction(function () use ($reposicion) {
                // Bloquea la fila: dos clics seguidos no la envían dos veces
                $reposicion = Reposicion::whereKey($reposicion->id)->lockForUpdate()->firstOrFail();

                if ($reposicion->estado !== 'BORRADOR') {
                    throw new \RuntimeException('Solo se pueden enviar reposiciones en estado BORRADOR');
                }
                if ($reposicion->almacen_origen_id === $reposicion->almacen_destino_id) {
                    throw new \RuntimeException('El almacén de origen y el de destino deben ser distintos');
                }

                $reposicion->load(['almacenOrigen:id,nombre', 'detalles.producto:id,nombre']);
                if ($reposicion->detalles->isEmpty()) {
                    throw new \RuntimeException('La reposición no tiene productos');
                }

                $faltantes = $this->faltantesEnOrigen($reposicion);
                if ($faltantes) {
                    throw new \RuntimeException("Stock insuficiente en {$reposicion->almacenOrigen->nombre}: " . implode('; ', $faltantes));
                }

                $reposicion->update(['estado' => 'ENVIADO', 'fecha_envio' => now()]);
            });
        } catch (\RuntimeException $e) {
            return back()->withErrors(['error' => $e->getMessage()]);
        }

        return back()->with('success', 'Reposición enviada correctamente');
    }

    /**
     * ENVIADO → RECIBIDO. Mueve el stock igual que al crear: lote por lote (primero el que vence
     * antes), cada lote entra en destino al mismo lote y registra sus movimientos. Si a algún
     * producto le falta stock en origen, no se mueve nada (todo o nada).
     * El permiso específico (inventario.reposiciones.recibir) lo exige la ruta.
     */
    public function recibir(Reposicion $reposicion, TransferenciaProductoService $transferenciaService)
    {
        $this->authorize('view', $reposicion);

        try {
            DB::transaction(function () use ($reposicion, $transferenciaService) {
                $reposicion = Reposicion::whereKey($reposicion->id)->lockForUpdate()->firstOrFail();

                if ($reposicion->estado !== 'ENVIADO') {
                    throw new \RuntimeException('Solo se pueden recibir reposiciones en estado ENVIADO');
                }

                $reposicion->load(['almacenOrigen', 'almacenDestino', 'detalles']);

                foreach ($reposicion->detalles as $detalle) {
                    $cantidad = (float) $detalle->cantidad_solicitada;
                    // Lanza excepción (y se revierte todo) si el origen no alcanza
                    $this->moverStockPorLotes($reposicion, $detalle->producto_id, $cantidad, $transferenciaService);
                    $detalle->update(['cantidad_recibida' => $cantidad]);
                }

                $reposicion->update(['estado' => 'RECIBIDO', 'fecha_recepcion' => now()]);
            });
        } catch (\Exception $e) {
            Log::error('Error recibiendo reposición: ' . $e->getMessage(), ['reposicion_id' => $reposicion->id]);
            return back()->withErrors(['error' => $e->getMessage()]);
        }

        return back()->with('success', 'Reposición recibida: el stock ya pasó a ' . ($reposicion->almacenDestino?->nombre ?? 'destino'));
    }

    /**
     * Productos de la reposición a los que no les alcanza el stock disponible en el origen
     * (sumando todos sus lotes). Devuelve textos "Producto (disponible X, solicitado Y)".
     */
    private function faltantesEnOrigen(Reposicion $reposicion): array
    {
        $disponibles = StockProducto::where('almacen_id', $reposicion->almacen_origen_id)
            ->whereIn('producto_id', $reposicion->detalles->pluck('producto_id'))
            ->groupBy('producto_id')
            ->selectRaw('producto_id, SUM(cantidad_disponible) as total')
            ->pluck('total', 'producto_id');

        $faltantes = [];
        foreach ($reposicion->detalles as $detalle) {
            $disponible = (float) ($disponibles[$detalle->producto_id] ?? 0);
            $solicitado = (float) $detalle->cantidad_solicitada;
            if ($disponible < $solicitado) {
                $nombre = $detalle->producto?->nombre ?? "ID {$detalle->producto_id}";
                $faltantes[] = "{$nombre} (disponible " . (float) $disponible . ", solicitado " . (float) $solicitado . ')';
            }
        }

        return $faltantes;
    }
}
