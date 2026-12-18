<?php

namespace App\Services\Producto\Relaciones;

use App\Enums\TipoCodigoBarraEnum;
use App\Models\CodigoBarra;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use PhpOffice\PhpSpreadsheet\Spreadsheet;

/**
 * Hoja "Códigos de barra": un renglón por código (tabla codigos_barra).
 *
 * - El código se identifica por producto + código. Si no existe se agrega; si existe se actualiza
 *   tipo / principal.
 * - "Quitar" = SI elimina el código (igual que quitarlo en el formulario del producto).
 *   Un código que no aparece en la hoja no se toca.
 * - Un código activo no puede estar en dos productos (en todo el sistema).
 * - Marcar uno como Principal desmarca los demás del producto.
 */
class PlanillaCodigosBarraService extends HojaRelacion
{
    public function hoja(): string
    {
        return 'Códigos de barra';
    }

    public function clave(): string
    {
        return 'codigos';
    }

    protected function columnasProducto(): array
    {
        return ['sku' => ['Producto', 'producto']];
    }

    protected function columnasBase(): array
    {
        return [
            'sku' => 'SKU',
            'producto' => 'Producto (no se importa)',
            'codigo' => 'Código',
            'tipo' => 'Tipo (EAN, UPC, CODE128, INTERNAL, QR)',
            'principal' => 'Principal (SI/NO)',
            'quitar' => 'Quitar (SI = eliminar)',
        ];
    }

    protected function requeridas(): array
    {
        return ['sku', 'codigo'];
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    public function agregarHoja(Spreadsheet $libro, Collection $productos): void
    {
        $porId = $productos->keyBy('id');

        $filas = CodigoBarra::whereIn('producto_id', $productos->pluck('id'))
            ->where('activo', true)
            ->get()
            ->sortBy(fn ($c) => [$porId[$c->producto_id]->nombre ?? '', $c->es_principal ? 0 : 1, $c->codigo])
            ->map(fn ($c) => [
                'sku' => $this->etiquetaDe($porId[$c->producto_id] ?? null),
                'producto' => $porId[$c->producto_id]->nombre ?? null,
                'codigo' => $c->codigo,
                'tipo' => $c->tipo,
                'principal' => $this->siNo((bool) $c->es_principal),
            ])
            ->values()
            ->all();

        $this->escribirHoja($libro, $filas, ['sku', 'codigo'], ['producto'], [
            'sku' => $this->porNombre ? 40 : 16, 'producto' => 40, 'codigo' => 24, 'tipo' => 22, 'principal' => 16, 'quitar' => 20,
        ], '0D9488');
    }

    // ─────────────────────────────── Validación ───────────────────────────────

    protected function validarFilas(array $datos, array $mapa, ContextoPlanilla $ctx): array
    {
        $codigosArchivo = collect($datos)->map(fn ($f) => $this->texto($f['codigo'] ?? null))->filter()
            ->map(fn ($c) => mb_strtolower($c))->unique()->values();

        // Todos los registros con esos códigos (de cualquier producto y empresa)
        $registros = $codigosArchivo->isEmpty() ? collect() : CodigoBarra::query()
            ->whereIn(DB::raw('LOWER(codigo)'), $codigosArchivo->all())
            ->with(['producto' => fn ($q) => $q->withoutGlobalScope('empresa')->select('id', 'sku', 'nombre', 'empresa_id')])
            ->get()
            ->groupBy(fn ($c) => mb_strtolower($c->codigo));

        // Tipos del enum más los que ya existen en la base (hay datos históricos con p. ej. BARCODE)
        $tiposValidos = collect(TipoCodigoBarraEnum::cases())->map(fn ($t) => $t->value)
            ->merge(CodigoBarra::query()->distinct()->pluck('tipo')->filter()->map(fn ($t) => strtoupper($t)))
            ->unique()->values()->all();

        $filas = [];
        $errores = [];
        $vistos = [];
        $principales = [];

        foreach ($datos as $numFila => $fila) {
            $e = [];
            $sku = $this->sku($fila['sku'] ?? null, $ctx, $e);
            $codigo = $this->texto($fila['codigo'] ?? null);

            if ($codigo === null) {
                $e[] = 'Indica el código.';
            } elseif (mb_strlen($codigo) > 255) {
                $e[] = 'El código no puede tener más de 255 caracteres.';
            }

            $tipo = $this->texto($fila['tipo'] ?? null);
            if ($tipo !== null) {
                $tipo = strtoupper($tipo);
                // En una migración se aceptan los tipos tal como vienen de la otra base
                if (! $this->porNombre && ! in_array($tipo, $tiposValidos, true)) {
                    $e[] = "Tipo \"{$tipo}\" no válido (usa ".implode(', ', $tiposValidos).').';
                }
            }

            $principal = $this->booleano($fila['principal'] ?? null, $e, 'Principal');
            $quitar = $this->booleano($fila['quitar'] ?? null, $e, 'Quitar') === true;

            if ($codigo !== null) {
                $clave = mb_strtolower($codigo);
                if (isset($vistos[$clave])) {
                    $e[] = "El código {$codigo} está repetido (fila {$vistos[$clave]}).";
                }
                $vistos[$clave] = $numFila;
            }

            $producto = $sku !== null ? $ctx->producto($sku) : null;
            $actual = null;

            if (! $e && $codigo !== null) {
                $mismos = $registros->get(mb_strtolower($codigo), collect());
                $actual = $producto ? $mismos->firstWhere('producto_id', $producto->id) : null;

                // ¿Lo usa otro producto?
                $ajeno = $mismos->first(fn ($c) => $c->activo && (! $producto || $c->producto_id !== $producto->id));
                if ($ajeno && ! $quitar) {
                    $dueno = $ajeno->producto;
                    $e[] = $dueno && $dueno->empresa_id === $ctx->empresaId
                        ? "El código {$codigo} ya lo usa el producto {$dueno->sku} ({$dueno->nombre})."
                        : "El código {$codigo} ya lo usa un producto de otra empresa.";
                }
            }

            if (! $e && $principal === true && ! $quitar) {
                if (isset($principales[$sku])) {
                    $e[] = "Hay otro código del producto con Principal = SI (fila {$principales[$sku]}): deja solo uno en SI.";
                }
                $principales[$sku] = $numFila;
            }

            if ($e) {
                foreach ($e as $msg) {
                    $errores[] = $this->error($numFila, $sku, $msg, $ctx->nombre($sku));
                }

                continue;
            }

            if ($quitar) {
                if ($actual) {
                    $filas[] = $this->fila($numFila, 'quitar', $sku, $ctx, $codigo, $actual->tipo, (bool) $actual->es_principal);
                }

                continue;
            }

            if ($actual) {
                $cambia = ! $actual->activo
                    || ($tipo !== null && $tipo !== $actual->tipo)
                    || ($principal !== null && $principal !== (bool) $actual->es_principal);
                if ($cambia) {
                    $filas[] = $this->fila($numFila, 'actualizar', $sku, $ctx, $codigo, $tipo ?? $actual->tipo, $principal ?? (bool) $actual->es_principal);
                }

                continue;
            }

            $filas[] = $this->fila($numFila, 'crear', $sku, $ctx, $codigo, $tipo ?? TipoCodigoBarraEnum::EAN->value, (bool) $principal);
        }

        return [$filas, $errores];
    }

    private function fila(int $numFila, string $accion, string $sku, ContextoPlanilla $ctx, string $codigo, string $tipo, bool $principal): array
    {
        return [
            'fila' => $numFila,
            'accion' => $accion,
            'sku' => $sku,
            'producto' => $ctx->nombre($sku),
            'codigo' => $codigo,
            'tipo' => $tipo,
            'principal' => $principal,
        ];
    }

    public function detalle(array $fila): string
    {
        return "{$fila['codigo']} ({$fila['tipo']})".($fila['principal'] ? ' · principal' : '');
    }

    // ─────────────────────────────── Importación ───────────────────────────────

    public function aplicar(array $filas, Collection $productosPorSku): void
    {
        // Primero se eliminan (libera códigos que otra fila podría usar), después se crean / actualizan
        usort($filas, fn ($a, $b) => ($a['accion'] === 'quitar' ? 0 : 1) <=> ($b['accion'] === 'quitar' ? 0 : 1));

        $tocados = [];

        foreach ($filas as $f) {
            $producto = $productosPorSku->get($f['sku']);
            if (! $producto) {
                throw new \RuntimeException("Fila {$f['fila']} (Códigos de barra): no se encontró el producto {$f['sku']}.");
            }
            $tocados[$producto->id] = true;

            $existente = CodigoBarra::where('producto_id', $producto->id)
                ->whereRaw('LOWER(codigo) = ?', [mb_strtolower($f['codigo'])])
                ->first();

            if ($f['accion'] === 'quitar') {
                $existente?->forceDelete();

                continue;
            }

            if ($f['principal']) {
                CodigoBarra::where('producto_id', $producto->id)->where('es_principal', true)
                    ->when($existente, fn ($q) => $q->where('id', '!=', $existente->id))
                    ->update(['es_principal' => false]);
            }

            if ($existente) {
                $existente->update(['tipo' => $f['tipo'], 'es_principal' => $f['principal'], 'activo' => true]);
            } else {
                CodigoBarra::create([
                    'producto_id' => $producto->id,
                    'codigo' => $f['codigo'],
                    'tipo' => $f['tipo'],
                    'es_principal' => $f['principal'],
                    'activo' => true,
                ]);
            }
        }

        // Cada producto tocado debe quedar con un principal si tiene códigos activos
        foreach (array_keys($tocados) as $productoId) {
            $activos = CodigoBarra::where('producto_id', $productoId)->where('activo', true)->orderBy('id')->get();
            if ($activos->isNotEmpty() && ! $activos->contains('es_principal', true)) {
                $activos->first()->update(['es_principal' => true]);
            }
        }
    }
}
