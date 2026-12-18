<?php

namespace App\Services\Producto\Relaciones;

use App\Models\ComboItem;
use App\Models\Producto;
use App\Services\ComboComposicionService;
use Illuminate\Support\Collection;
use PhpOffice\PhpSpreadsheet\Spreadsheet;

/**
 * Hoja "Combos": un renglón por componente de combo (combo_items + grupo de opcionales).
 *
 * - Cada combo que aparece en la hoja se REEMPLAZA completo por sus filas (igual que al guardarlo en el
 *   formulario): para quitar un componente se borra su fila. Los combos que no aparecen no se tocan.
 * - El producto indicado en "SKU combo" queda marcado como combo.
 * - Los componentes "Obligatorio = NO" forman el grupo de opcionales; su configuración (cantidad a llevar
 *   y precio) va en las dos últimas columnas y debe ser la misma en todas las filas del combo.
 * - Mismas reglas que el formulario: al menos un obligatorio, sin repetidos, sin combos dentro de combos,
 *   sin productos inactivos y sin contenerse a sí mismo.
 */
class PlanillaCombosService extends HojaRelacion
{
    public function hoja(): string
    {
        return 'Combos';
    }

    public function clave(): string
    {
        return 'combos';
    }

    protected function columnasProducto(): array
    {
        return [
            'sku_combo' => ['Combo', 'combo'],
            'sku' => ['Producto', 'producto'],
        ];
    }

    protected function columnasBase(): array
    {
        return [
            'sku_combo' => 'SKU combo',
            'combo' => 'Combo (no se importa)',
            'sku' => 'SKU producto',
            'producto' => 'Producto (no se importa)',
            'cantidad' => 'Cantidad',
            'precio' => 'Precio unitario',
            'tipo' => 'Tipo de precio (opcional)',
            'obligatorio' => 'Obligatorio (SI/NO)',
            'grupo_cantidad' => 'Opcionales: cantidad a llevar',
            'grupo_precio' => 'Opcionales: precio c/u',
        ];
    }

    protected function requeridas(): array
    {
        return ['sku_combo', 'sku', 'cantidad'];
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    public function agregarHoja(Spreadsheet $libro, Collection $productos): void
    {
        $porId = $productos->keyBy('id');

        $combos = Producto::withoutGlobalScope('empresa')
            ->whereIn('id', $productos->pluck('id'))
            ->where('es_combo', true)
            ->with([
                'comboItems.producto' => fn ($q) => $q->withoutGlobalScope('empresa')->select('id', 'sku', 'nombre'),
                'comboItems.tipoPrecio:id,codigo',
                'comboGrupos',
            ])
            ->orderBy('nombre')
            ->get(['id', 'sku', 'nombre']);

        $filas = [];
        foreach ($combos as $combo) {
            $grupo = $combo->comboGrupos->first();
            foreach ($combo->comboItems->sortBy([['es_obligatorio', 'desc'], ['id', 'asc']]) as $item) {
                $opcional = ! $item->es_obligatorio;
                $filas[] = [
                    'sku_combo' => $this->etiquetaDe($combo),
                    'combo' => $combo->nombre,
                    'sku' => $this->etiquetaDe($item->producto),
                    'producto' => $item->producto?->nombre,
                    'cantidad' => (float) $item->cantidad,
                    'precio' => (float) $item->precio_unitario,
                    'tipo' => $item->tipoPrecio?->codigo,
                    'obligatorio' => $this->siNo((bool) $item->es_obligatorio),
                    'grupo_cantidad' => $opcional && $grupo ? (int) $grupo->cantidad_a_llevar : null,
                    'grupo_precio' => $opcional && $grupo ? (float) $grupo->precio_grupo : null,
                ];
            }
        }

        $ancho = $this->porNombre ? 34 : 16;
        $this->escribirHoja($libro, $filas, ['sku_combo', 'sku'], ['combo', 'producto'], [
            'sku_combo' => $ancho, 'combo' => 34, 'sku' => $ancho, 'producto' => 34, 'cantidad' => 11, 'precio' => 15,
            'tipo' => 18, 'obligatorio' => 18, 'grupo_cantidad' => 18, 'grupo_precio' => 18,
        ], 'DB2777', ['precio' => '#,##0.00', 'grupo_precio' => '#,##0.00']);
    }

    // ─────────────────────────────── Validación ───────────────────────────────

    protected function validarFilas(array $datos, array $mapa, ContextoPlanilla $ctx): array
    {
        $errores = [];

        // 1) Validar cada fila y agrupar por combo
        $porCombo = [];
        foreach ($datos as $numFila => $fila) {
            $e = [];
            $skuCombo = $this->sku($fila['sku_combo'] ?? null, $ctx, $e, 'SKU combo');
            $sku = $this->sku($fila['sku'] ?? null, $ctx, $e, 'SKU producto');

            $cantidad = $this->numero($fila['cantidad'] ?? null, 'Cantidad', $e);
            if ($cantidad === null || $cantidad <= 0) {
                if (! collect($e)->contains(fn ($m) => str_starts_with($m, 'Cantidad'))) {
                    $e[] = 'Cantidad: debe ser mayor a 0.';
                }
            }
            $precio = $this->numero($fila['precio'] ?? null, 'Precio unitario', $e);

            $tipo = $this->texto($fila['tipo'] ?? null);
            if ($tipo !== null) {
                $this->validarTipoPrecio($tipo, $ctx, $e);
            }

            $obligatorio = $this->booleano($fila['obligatorio'] ?? null, $e, 'Obligatorio') ?? true;
            $grupoCantidad = $this->numero($fila['grupo_cantidad'] ?? null, 'Opcionales: cantidad a llevar', $e, true);
            $grupoPrecio = $this->numero($fila['grupo_precio'] ?? null, 'Opcionales: precio c/u', $e);
            if ($grupoCantidad !== null && $grupoCantidad < 1) {
                $e[] = 'Opcionales: la cantidad a llevar debe ser al menos 1.';
            }

            if ($e) {
                foreach ($e as $msg) {
                    $errores[] = $this->error($numFila, $skuCombo, $msg, $ctx->nombre($skuCombo));
                }
            }

            // La fila se agrupa igual (aunque tenga errores) para no reportar "sin obligatorios" de más
            if ($skuCombo !== null) {
                $porCombo[$skuCombo][] = [
                    'fila' => $numFila,
                    'valida' => ! $e,
                    'sku' => $sku,
                    'cantidad' => $cantidad,
                    'precio' => $precio ?? 0.0,
                    'tipo' => $tipo,
                    'obligatorio' => $obligatorio,
                    'grupo_cantidad' => $grupoCantidad,
                    'grupo_precio' => $grupoPrecio,
                ];
            }
        }

        // 2) Reglas por combo
        $skusCombo = array_keys($porCombo);
        $esCombo = fn (string $sku) => in_array($sku, $skusCombo, true) || (bool) $ctx->producto($sku)?->es_combo;
        $actuales = $this->composicionesActuales($skusCombo, $ctx);

        $filas = [];
        foreach ($porCombo as $skuCombo => $items) {
            $e = [];
            $primera = $items[0]['fila'];
            $error = function (int $fila, string $msg) use (&$e) {
                $e[] = [$fila, $msg];
            };

            $vistos = [];
            foreach ($items as $it) {
                if ($it['sku'] === null) {
                    continue;
                }
                if ($it['sku'] === $skuCombo) {
                    $error($it['fila'], 'Un combo no puede contenerse a sí mismo.');
                } elseif ($esCombo($it['sku'])) {
                    $error($it['fila'], "El producto {$this->etiquetaClave($ctx, $it['sku'])} es un combo: un combo no puede incluir otros combos.");
                } elseif ($ctx->existeSku($it['sku']) && ! $ctx->activoFinal($it['sku'])) {
                    $error($it['fila'], "El producto {$this->etiquetaClave($ctx, $it['sku'])} está inactivo: no puede formar parte de un combo.");
                }
                if (isset($vistos[$it['sku']])) {
                    $error($it['fila'], "El producto {$this->etiquetaClave($ctx, $it['sku'])} ya está en este combo (fila {$vistos[$it['sku']]}).");
                }
                $vistos[$it['sku']] = $it['fila'];
            }

            if (! collect($items)->contains('obligatorio', true)) {
                $error($primera, 'El combo debe tener al menos un producto obligatorio.');
            }

            // Configuración del grupo de opcionales: la misma en todas las filas
            $grupo = ['cantidad_a_llevar' => null, 'precio_grupo' => null];
            foreach ($items as $it) {
                foreach (['grupo_cantidad' => 'cantidad_a_llevar', 'grupo_precio' => 'precio_grupo'] as $col => $campo) {
                    if ($it[$col] === null) {
                        continue;
                    }
                    if ($grupo[$campo] !== null && ! $this->iguales($grupo[$campo], $it[$col])) {
                        $error($it['fila'], 'La configuración de opcionales (cantidad a llevar / precio) debe ser la misma en todas las filas del combo.');
                    }
                    $grupo[$campo] ??= $it[$col];
                }
            }
            $hayOpcionales = collect($items)->contains('obligatorio', false);

            if ($e || collect($items)->contains('valida', false)) {
                foreach ($e as [$fila, $msg]) {
                    $errores[] = $this->error($fila, $skuCombo, $msg, $ctx->nombre($skuCombo));
                }

                continue;
            }

            $nuevos = array_map(fn ($it) => [
                'sku' => $it['sku'],
                'etiqueta' => $this->etiquetaClave($ctx, $it['sku']),
                'cantidad' => $it['cantidad'],
                'precio' => $it['precio'],
                'tipo' => $it['tipo'],
                'es_obligatorio' => $it['obligatorio'],
            ], $items);
            $grupoFinal = $hayOpcionales ? [
                'cantidad_a_llevar' => (int) ($grupo['cantidad_a_llevar'] ?? 1),
                'precio_grupo' => (float) ($grupo['precio_grupo'] ?? 0),
            ] : null;

            $actual = $actuales[$skuCombo] ?? null;
            if ($actual && $this->firma($actual['items'], $actual['grupo'], $ctx) === $this->firma($nuevos, $grupoFinal, $ctx)) {
                continue; // sin cambios
            }

            $filas[] = [
                'fila' => $primera,
                'accion' => $actual ? 'actualizar' : 'crear',
                'sku' => $skuCombo,
                'producto' => $ctx->nombre($skuCombo),
                'componentes' => count($nuevos),
                'items' => $nuevos,
                'grupo' => $grupoFinal,
            ];
        }

        return [$filas, $errores];
    }

    /**
     * Composición actual de los combos existentes que aparecen en la hoja, en el mismo formato que las filas.
     *
     * @return array<string, array{items: array, grupo: ?array}>
     */
    private function composicionesActuales(array $skus, ContextoPlanilla $ctx): array
    {
        $combos = collect($skus)->map(fn ($s) => $ctx->producto($s))->filter(fn ($p) => $p && $p->es_combo);
        if ($combos->isEmpty()) {
            return [];
        }

        $items = ComboItem::whereIn('combo_id', $combos->pluck('id'))
            ->with(['producto' => fn ($q) => $q->withoutGlobalScope('empresa')->select('id', 'sku', 'nombre'), 'tipoPrecio:id,codigo'])
            ->get()
            ->groupBy('combo_id');
        $grupos = \App\Models\ComboGrupo::whereIn('combo_id', $combos->pluck('id'))->get()->keyBy('combo_id');

        $res = [];
        foreach ($combos as $combo) {
            $lista = $items->get($combo->id, collect());
            if ($lista->isEmpty()) {
                continue;
            }
            $grupo = $grupos->get($combo->id);
            $res[$this->claveDe($combo)] = [
                'items' => $lista->map(fn ($i) => [
                    'sku' => $this->claveDe($i->producto),
                    'cantidad' => (float) $i->cantidad,
                    'precio' => (float) $i->precio_unitario,
                    'tipo' => $i->tipoPrecio?->codigo,
                    'es_obligatorio' => (bool) $i->es_obligatorio,
                ])->all(),
                'grupo' => $grupo && $lista->contains('es_obligatorio', false) ? [
                    'cantidad_a_llevar' => (int) $grupo->cantidad_a_llevar,
                    'precio_grupo' => (float) $grupo->precio_grupo,
                ] : null,
            ];
        }

        return $res;
    }

    /** Representación comparable de una composición (independiente del orden de filas). */
    private function firma(array $items, ?array $grupo, ContextoPlanilla $ctx): string
    {
        $norm = array_map(fn ($i) => implode('|', [
            $i['sku'],
            round((float) $i['cantidad'], 4),
            round((float) $i['precio'], 4),
            $i['tipo'] !== null ? ($ctx->buscarTipoPrecio($i['tipo'])?->id ?? $this->normalizar($i['tipo'])) : '',
            $i['es_obligatorio'] ? 1 : 0,
        ]), $items);
        sort($norm);

        return implode(';', $norm).'#'.($grupo ? $grupo['cantidad_a_llevar'].'|'.round($grupo['precio_grupo'], 4) : '');
    }

    public function detalle(array $fila): string
    {
        $partes = array_map(
            fn ($i) => $this->cifra($i['cantidad']).' × '.($i['etiqueta'] ?? $i['sku']).($i['es_obligatorio'] ? '' : ' (opc.)'),
            $fila['items']
        );

        return implode(', ', $partes)
            .($fila['grupo'] ? " · opcionales: lleva {$fila['grupo']['cantidad_a_llevar']} a {$this->cifra($fila['grupo']['precio_grupo'])}" : '');
    }

    // ─────────────────────────────── Importación ───────────────────────────────

    public function aplicar(array $filas, Collection $productosPorSku): void
    {
        $tipos = $this->tiposPrecio();

        // Marcar primero todos los combos, para que la validación del servicio vea el estado final
        $ids = collect($filas)->map(fn ($f) => $productosPorSku->get($f['sku'])?->id)->filter();
        Producto::withoutGlobalScope('empresa')->whereIn('id', $ids)->update(['es_combo' => true]);

        foreach ($filas as $f) {
            $combo = Producto::withoutGlobalScope('empresa')->find($productosPorSku->get($f['sku'])?->id);
            if (! $combo) {
                throw new \RuntimeException("Fila {$f['fila']} (Combos): no se encontró el combo {$f['sku']}.");
            }

            $items = array_map(function ($i) use ($productosPorSku, $tipos, $f) {
                $producto = $productosPorSku->get($i['sku']);
                if (! $producto) {
                    throw new \RuntimeException("Combos (combo {$f['sku']}): no se encontró el producto {$i['sku']}.");
                }

                return [
                    'producto_id' => $producto->id,
                    'cantidad' => $i['cantidad'],
                    'precio_unitario' => $i['precio'],
                    'tipo_precio_id' => $this->tipoPrecioParaAplicar($tipos, $i['tipo'])?->id,
                    'es_obligatorio' => $i['es_obligatorio'],
                ];
            }, $f['items']);

            ComboComposicionService::sincronizar($combo, $items, $f['grupo']);
        }
    }
}
