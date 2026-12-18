<?php

namespace App\Services\Producto\Relaciones;

use App\Models\ConversionUnidadProducto;
use App\Models\Producto;
use Illuminate\Support\Collection;
use PhpOffice\PhpSpreadsheet\Spreadsheet;

/**
 * Hoja "Conversiones": unidades de venta de productos fraccionados (tabla conversiones_unidad_producto).
 *
 * - La conversión se identifica por producto + unidad base + unidad de venta.
 * - Celda vacía en una conversión existente = no se modifica.
 * - No se eliminan conversiones: para dejar de usar una, Activo = NO.
 * - Un producto con al menos una conversión activa queda marcado como fraccionado.
 */
class PlanillaConversionesService extends HojaRelacion
{
    public function hoja(): string
    {
        return 'Conversiones';
    }

    public function clave(): string
    {
        return 'conversiones';
    }

    protected function columnasProducto(): array
    {
        return [
            'sku' => ['Producto', 'producto'],
            'sku_destino' => ['Producto destino (opcional)', 'producto_destino'],
        ];
    }

    protected function columnasBase(): array
    {
        return [
            'sku' => 'SKU',
            'producto' => 'Producto (no se importa)',
            'unidad_base' => 'Unidad base (vacío = la del producto)',
            'unidad_destino' => 'Unidad de venta',
            'factor' => 'Factor (unidades de venta por 1 base)',
            'nombre_venta' => 'Nombre al vender (opcional)',
            'sku_destino' => 'SKU producto destino (opcional)',
            'producto_destino' => 'Producto destino (no se importa)',
            'principal' => 'Principal (SI/NO)',
            'activo' => 'Activo (SI/NO)',
        ];
    }

    protected function requeridas(): array
    {
        return ['sku', 'unidad_destino', 'factor'];
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    public function agregarHoja(Spreadsheet $libro, Collection $productos): void
    {
        $porId = $productos->keyBy('id');

        $conversiones = ConversionUnidadProducto::whereIn('producto_id', $productos->pluck('id'))
            ->with(['unidadBase:id,codigo', 'unidadDestino:id,codigo'])
            ->get();

        $destinos = Producto::withoutGlobalScope('empresa')
            ->whereIn('id', $conversiones->pluck('producto_destino_id')->filter()->unique())
            ->get(['id', 'sku', 'nombre'])
            ->keyBy('id');

        $filas = $conversiones
            ->sortBy(fn ($c) => [$porId[$c->producto_id]->nombre ?? '', $c->es_conversion_principal ? 0 : 1, $c->id])
            ->map(fn ($c) => [
                'sku' => $this->etiquetaDe($porId[$c->producto_id] ?? null),
                'producto' => $porId[$c->producto_id]->nombre ?? null,
                'unidad_base' => $c->unidadBase?->codigo,
                'unidad_destino' => $c->unidadDestino?->codigo,
                'factor' => (float) $c->factor_conversion,
                'nombre_venta' => $c->nombre_cuando_se_vende_como,
                'sku_destino' => $this->etiquetaDe($destinos[$c->producto_destino_id] ?? null),
                'producto_destino' => $destinos[$c->producto_destino_id]->nombre ?? null,
                'principal' => $this->siNo((bool) $c->es_conversion_principal),
                'activo' => $this->siNo((bool) $c->activo),
            ])
            ->values()
            ->all();

        $ancho = $this->porNombre ? 40 : 16;
        $this->escribirHoja($libro, $filas, ['sku', 'sku_destino'], ['producto', 'producto_destino'], [
            'sku' => $ancho, 'producto' => 40, 'unidad_base' => 18, 'unidad_destino' => 18, 'factor' => 16,
            'nombre_venta' => 26, 'sku_destino' => $ancho, 'producto_destino' => 30, 'principal' => 14, 'activo' => 12,
        ], 'CA8A04');
    }

    // ─────────────────────────────── Validación ───────────────────────────────

    protected function validarFilas(array $datos, array $mapa, ContextoPlanilla $ctx): array
    {
        $ids = collect($datos)
            ->map(fn ($f) => ($clave = $this->claveProducto($f['sku'] ?? null)) ? $ctx->producto($clave)?->id : null)
            ->filter()->unique();
        $actuales = ConversionUnidadProducto::whereIn('producto_id', $ids->all())->get()
            ->keyBy(fn ($c) => "{$c->producto_id}|{$c->unidad_base_id}|{$c->unidad_destino_id}");

        $filas = [];
        $errores = [];
        $vistos = [];
        $principales = [];

        foreach ($datos as $numFila => $fila) {
            $e = [];
            $sku = $this->sku($fila['sku'] ?? null, $ctx, $e);

            // Unidad base: la indicada, o la que tendrá el producto después de la carga
            $baseTexto = $this->texto($fila['unidad_base'] ?? null);
            if ($baseTexto === null && $sku !== null) {
                $baseTexto = $ctx->archivo[$sku]['unidad'] ?? null
                    ?? $ctx->producto($sku)?->unidad?->codigo
                    ?? $ctx->producto($sku)?->unidad?->nombre;
                if ($baseTexto === null && $ctx->existeSku($sku)) {
                    $e[] = 'El producto no tiene unidad: indica la unidad base.';
                }
            }
            $destinoTexto = $this->texto($fila['unidad_destino'] ?? null);

            foreach (['Unidad base' => $baseTexto, 'Unidad de venta' => $destinoTexto] as $campo => $texto) {
                if ($texto !== null && ! $ctx->unidadConocida($texto)) {
                    $e[] = "{$campo}: la unidad \"{$texto}\" no existe (revisa la hoja Unidades).";
                }
            }
            if ($destinoTexto === null) {
                $e[] = 'Indica la unidad de venta.';
            } elseif ($baseTexto !== null && $this->mismaUnidad($baseTexto, $destinoTexto, $ctx)) {
                $e[] = 'La unidad base y la de venta deben ser diferentes.';
            }

            $factor = $this->numero($fila['factor'] ?? null, 'Factor', $e);
            if ($factor !== null && $factor <= 0) {
                $e[] = 'El factor debe ser mayor a 0.';
            }

            $nombreVenta = $this->texto($fila['nombre_venta'] ?? null);
            if ($nombreVenta !== null && mb_strlen($nombreVenta) > 255) {
                $e[] = 'El nombre al vender no puede tener más de 255 caracteres.';
            }

            $skuDestino = $this->texto($fila['sku_destino'] ?? null);
            if ($skuDestino !== null) {
                $skuDestino = $this->sku($skuDestino, $ctx, $e, 'SKU producto destino');
                if ($skuDestino === $sku) {
                    $e[] = 'El producto destino no puede ser el mismo producto.';
                }
            }

            $principal = $this->booleano($fila['principal'] ?? null, $e, 'Principal');
            $activo = $this->booleano($fila['activo'] ?? null, $e);

            // Conversión actual (si el producto y ambas unidades ya existen)
            $producto = $sku !== null ? $ctx->producto($sku) : null;
            $base = $baseTexto !== null ? $ctx->buscarUnidad($baseTexto) : null;
            $destino = $destinoTexto !== null ? $ctx->buscarUnidad($destinoTexto) : null;
            $actual = ($producto && $base && $destino) ? $actuales->get("{$producto->id}|{$base->id}|{$destino->id}") : null;

            if (! $actual && $factor === null && ! in_array('Indica la unidad de venta.', $e, true)) {
                $e[] = 'Indica el factor para una conversión nueva.';
            }

            if (! $e) {
                $clave = $sku.'|'.$this->normalizar($baseTexto).'|'.$this->normalizar($destinoTexto);
                if (isset($vistos[$clave])) {
                    $e[] = "Esa conversión ya aparece en la fila {$vistos[$clave]}.";
                }
                $vistos[$clave] = $numFila;

                $finalPrincipal = $principal ?? (bool) $actual?->es_conversion_principal;
                $finalActivo = $activo ?? ($actual ? (bool) $actual->activo : true);
                if ($finalPrincipal && $finalActivo) {
                    if (isset($principales[$sku])) {
                        $e[] = "El producto ya tiene otra conversión principal (fila {$principales[$sku]}).";
                    }
                    $principales[$sku] = $numFila;
                }
            }

            if ($e) {
                foreach ($e as $msg) {
                    $errores[] = $this->error($numFila, $sku, $msg, $ctx->nombre($sku));
                }

                continue;
            }

            $datosFila = [
                'factor' => $factor,
                'nombre_venta' => $nombreVenta,
                'sku_destino' => $skuDestino,
                'principal' => $principal,
                'activo' => $activo,
            ];

            if ($actual && ! $this->cambia($actual, $datosFila, $ctx)) {
                continue;
            }

            $filas[] = [
                'fila' => $numFila,
                'accion' => $actual ? 'actualizar' : 'crear',
                'sku' => $sku,
                'producto' => $ctx->nombre($sku),
                'unidad_base' => $baseTexto,
                'unidad_destino' => $destinoTexto,
            ] + $datosFila;
        }

        return [$filas, $errores];
    }

    private function mismaUnidad(string $a, string $b, ContextoPlanilla $ctx): bool
    {
        $ua = $ctx->buscarUnidad($a);
        $ub = $ctx->buscarUnidad($b);

        return $ua && $ub ? $ua->id === $ub->id : $this->normalizar($a) === $this->normalizar($b);
    }

    private function cambia(ConversionUnidadProducto $actual, array $f, ContextoPlanilla $ctx): bool
    {
        $destinoId = $f['sku_destino'] !== null ? $ctx->producto($f['sku_destino'])?->id : null;

        return ($f['factor'] !== null && ! $this->iguales($f['factor'], $actual->factor_conversion))
            || ($f['nombre_venta'] !== null && $f['nombre_venta'] !== $actual->nombre_cuando_se_vende_como)
            || ($f['sku_destino'] !== null && $destinoId !== $actual->producto_destino_id)
            || ($f['principal'] !== null && $f['principal'] !== (bool) $actual->es_conversion_principal)
            || ($f['activo'] !== null && $f['activo'] !== (bool) $actual->activo);
    }

    public function detalle(array $fila): string
    {
        $texto = "1 {$fila['unidad_base']} = ".($fila['factor'] !== null ? $this->cifra($fila['factor']) : '…')." {$fila['unidad_destino']}";
        if ($fila['activo'] === false) {
            $texto .= ' · inactiva';
        } elseif ($fila['principal']) {
            $texto .= ' · principal';
        }

        return $texto;
    }

    // ─────────────────────────────── Importación ───────────────────────────────

    public function aplicar(array $filas, Collection $productosPorSku): void
    {
        $unidades = $this->unidades();
        $tocados = [];

        foreach ($filas as $f) {
            $producto = $productosPorSku->get($f['sku']);
            $base = $this->buscarEn($unidades, $f['unidad_base']);
            $destino = $this->buscarEn($unidades, $f['unidad_destino']);
            if (! $producto || ! $base || ! $destino) {
                throw new \RuntimeException("Fila {$f['fila']} (Conversiones): no se encontró el producto o alguna de las unidades.");
            }

            $datos = array_filter([
                'factor_conversion' => $f['factor'],
                'nombre_cuando_se_vende_como' => $f['nombre_venta'],
                'producto_destino_id' => $f['sku_destino'] !== null ? $productosPorSku->get($f['sku_destino'])?->id : null,
                'es_conversion_principal' => $f['principal'],
                'activo' => $f['activo'],
            ], fn ($v) => $v !== null);

            $conversion = ConversionUnidadProducto::firstOrNew([
                'producto_id' => $producto->id,
                'unidad_base_id' => $base->id,
                'unidad_destino_id' => $destino->id,
            ]);
            if (! $conversion->exists) {
                $datos += ['activo' => true, 'es_conversion_principal' => false];
            }
            // El modelo desmarca las demás conversiones principales del producto al guardar
            $conversion->fill($datos)->save();

            $tocados[$producto->id] = true;
        }

        // Productos con conversiones activas: se venden fraccionados
        $conActivas = ConversionUnidadProducto::whereIn('producto_id', array_keys($tocados))
            ->where('activo', true)->distinct()->pluck('producto_id');
        Producto::withoutGlobalScope('empresa')->whereIn('id', $conActivas)->where('es_fraccionado', false)
            ->update(['es_fraccionado' => true]);
    }
}
