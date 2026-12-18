<?php

namespace App\Services\Producto\Relaciones;

use App\Models\PrecioProducto;
use App\Models\TipoPrecio;
use Illuminate\Support\Collection;
use PhpOffice\PhpSpreadsheet\Spreadsheet;

/**
 * Hoja "Precios": un renglón por producto + tipo de precio + unidad (tabla precios_producto).
 *
 * - Incluye todos los tipos de precio y los precios por unidad de venta (productos fraccionados).
 * - El precio de COSTO y de VENTA en la unidad base NO va aquí: se edita en la hoja Productos.
 * - "Precio" vacío = no se toca. No se eliminan precios desde la planilla.
 */
class PlanillaPreciosService extends HojaRelacion
{
    public function hoja(): string
    {
        return 'Precios';
    }

    public function clave(): string
    {
        return 'precios';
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
            'tipo' => 'Tipo de precio',
            'unidad' => 'Unidad (vacío = unidad base)',
            'precio' => 'Precio',
        ];
    }

    protected function requeridas(): array
    {
        return ['sku', 'tipo', 'precio'];
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    public function agregarHoja(Spreadsheet $libro, Collection $productos): void
    {
        $base = $this->tiposDeHojaProductos($this->tiposPrecio());

        $precios = PrecioProducto::whereIn('producto_id', $productos->pluck('id'))
            ->where('activo', true)
            ->with(['tipoPrecio:id,codigo,nombre,orden', 'unidadMedida:id,codigo,nombre'])
            ->get()
            ->reject(fn ($p) => $p->unidad_medida_id === null && in_array($p->tipo_precio_id, $base, true));

        $porId = $productos->keyBy('id');
        $filas = $precios
            ->sortBy(fn ($p) => [$porId[$p->producto_id]->nombre ?? '', $p->unidad_medida_id ?? 0, $p->tipoPrecio?->orden ?? 0])
            ->map(fn ($p) => [
                'sku' => $this->etiquetaDe($porId[$p->producto_id] ?? null),
                'producto' => $porId[$p->producto_id]->nombre ?? null,
                'tipo' => $p->tipoPrecio?->codigo,
                'unidad' => $p->unidadMedida?->codigo,
                'precio' => (float) $p->precio,
            ])
            ->values()
            ->all();

        $this->escribirHoja($libro, $filas, ['sku'], ['producto'], [
            'sku' => $this->porNombre ? 40 : 16, 'producto' => 40, 'tipo' => 18, 'unidad' => 26, 'precio' => 14,
        ], '0891B2', ['precio' => '#,##0.00##']);
    }

    // ─────────────────────────────── Validación ───────────────────────────────

    protected function validarFilas(array $datos, array $mapa, ContextoPlanilla $ctx): array
    {
        $base = $this->tiposDeHojaProductos($ctx->tiposPrecio);

        // Precios actuales de los productos que aparecen en la hoja (activos o no: la clave es única)
        $ids = collect($datos)
            ->map(fn ($f) => ($clave = $this->claveProducto($f['sku'] ?? null)) ? $ctx->producto($clave)?->id : null)
            ->filter()->unique();
        $actuales = PrecioProducto::whereIn('producto_id', $ids->all())
            ->get(['id', 'producto_id', 'tipo_precio_id', 'unidad_medida_id', 'precio', 'activo'])
            ->keyBy(fn ($p) => "{$p->producto_id}|{$p->tipo_precio_id}|".($p->unidad_medida_id ?? 0));

        $filas = [];
        $errores = [];
        $vistos = [];

        foreach ($datos as $numFila => $fila) {
            $precioTexto = $this->texto($fila['precio'] ?? null);
            if ($precioTexto === null) {
                continue; // Precio vacío: la fila no se toca
            }

            $e = [];
            $sku = $this->sku($fila['sku'] ?? null, $ctx, $e);
            $precio = $this->numero($precioTexto, 'Precio', $e);

            $tipoTexto = $this->texto($fila['tipo'] ?? null);
            $tipo = null;
            $tipoNuevo = false;
            if ($tipoTexto === null) {
                $e[] = 'Indica el tipo de precio (código o nombre).';
            } elseif (! ($tipoNuevo = $this->validarTipoPrecio($tipoTexto, $ctx, $e))) {
                $tipo = $ctx->buscarTipoPrecio($tipoTexto);
            }

            $unidadTexto = $this->texto($fila['unidad'] ?? null);
            $unidad = null;
            if ($unidadTexto !== null) {
                if (! $ctx->unidadConocida($unidadTexto)) {
                    $e[] = "La unidad \"{$unidadTexto}\" no existe (revisa la hoja Unidades).";
                } else {
                    $unidad = $ctx->buscarUnidad($unidadTexto);
                }
            }

            $esDeProductos = $unidadTexto === null && $tipoTexto !== null && (
                ($tipo && in_array($tipo->id, $base, true))
                || (! $tipo && in_array(strtoupper($tipoTexto), ['COSTO', 'VENTA'], true))
            );
            if ($esDeProductos) {
                $e[] = 'El precio de costo y de venta en la unidad base se edita en la hoja Productos.';
            }

            if (! $e) {
                $clave = $sku.'|'.$this->normalizar($tipoTexto).'|'.$this->normalizar($unidadTexto);
                if (isset($vistos[$clave])) {
                    $e[] = "Ese producto, tipo de precio y unidad ya aparece en la fila {$vistos[$clave]}.";
                }
                $vistos[$clave] = $numFila;
            }

            if ($e) {
                foreach ($e as $msg) {
                    $errores[] = $this->error($numFila, $sku, $msg, $ctx->nombre($sku));
                }

                continue;
            }

            $producto = $ctx->producto($sku);
            $actual = ($producto && $tipo && ($unidadTexto === null || $unidad))
                ? $actuales->get("{$producto->id}|{$tipo->id}|".($unidad?->id ?? 0))
                : null;

            if ($actual && $actual->activo && $this->iguales($actual->precio, $precio)) {
                continue; // sin cambios
            }

            $filas[] = [
                'fila' => $numFila,
                'accion' => $actual ? 'actualizar' : 'crear',
                'sku' => $sku,
                'producto' => $ctx->nombre($sku),
                'tipo' => $tipoTexto,
                'unidad' => $unidadTexto,
                'precio_actual' => $actual ? (float) $actual->precio : null,
                'precio' => $precio,
                'tipo_nuevo' => $tipoNuevo,
            ];
        }

        return [$filas, $errores];
    }

    // ─────────────────────────────── Importación ───────────────────────────────

    public function aplicar(array $filas, Collection $productosPorSku): void
    {
        $tipos = $this->tiposPrecio();
        $unidades = $this->unidades();

        foreach ($filas as $f) {
            $producto = $productosPorSku->get($f['sku']);
            $tipo = $this->tipoPrecioParaAplicar($tipos, $f['tipo']);
            $unidad = $this->buscarEn($unidades, $f['unidad']);
            if (! $producto || ! $tipo || ($f['unidad'] !== null && ! $unidad)) {
                throw new \RuntimeException("Fila {$f['fila']} (Precios): no se encontró el producto, el tipo de precio o la unidad.");
            }

            $existente = PrecioProducto::where('producto_id', $producto->id)
                ->where('tipo_precio_id', $tipo->id)
                ->where('unidad_medida_id', $unidad?->id)
                ->first();

            if ($existente) {
                $existente->update(['precio' => $f['precio'], 'activo' => true]);

                continue;
            }

            PrecioProducto::create([
                'producto_id' => $producto->id,
                'tipo_precio_id' => $tipo->id,
                'unidad_medida_id' => $unidad?->id,
                'nombre' => $tipo->nombre,
                'precio' => $f['precio'],
                'es_precio_base' => (bool) $tipo->es_precio_base,
                'activo' => true,
                'fecha_inicio' => now()->toDateString(),
            ]);
        }
    }

    public function detalle(array $fila): string
    {
        $donde = $fila['tipo'].(! empty($fila['tipo_nuevo']) ? ' (tipo nuevo)' : '').($fila['unidad'] !== null ? " / {$fila['unidad']}" : '');

        return $fila['precio_actual'] !== null
            ? "{$donde}: {$this->cifra($fila['precio_actual'])} → {$this->cifra($fila['precio'])}"
            : "{$donde}: {$this->cifra($fila['precio'])}";
    }

    /**
     * IDs de los tipos que la hoja Productos maneja en la unidad base (columnas Precio costo / Precio venta).
     * Mismo criterio que ProductoPlanillaService::cargarTiposPrecio().
     */
    private function tiposDeHojaProductos(Collection $tipos): array
    {
        return array_values(array_filter([
            $tipos->first(fn (TipoPrecio $t) => (bool) $t->es_precio_base)?->id,
            $tipos->first(fn (TipoPrecio $t) => $t->codigo === 'VENTA')?->id,
        ]));
    }
}
