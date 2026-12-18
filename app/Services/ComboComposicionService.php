<?php

namespace App\Services;

use App\Models\ComboGrupo;
use App\Models\ComboGrupoItem;
use App\Models\ComboItem;
use App\Models\Producto;
use Illuminate\Validation\ValidationException;

/**
 * Composición de un combo: sus componentes (combo_items) y el grupo opcional (combo_grupos).
 * Lo usa el formulario de productos al guardar un producto marcado como combo.
 */
class ComboComposicionService
{
    /**
     * Reemplaza los componentes y el grupo opcional del combo (borrar y recrear, dentro de la transacción del llamador).
     *
     * @param  array<int, array{producto_id:int, cantidad:float, precio_unitario?:float, tipo_precio_id?:int|null, es_obligatorio?:bool}>  $items
     * @param  array{cantidad_a_llevar?:int, precio_grupo?:float}|null  $grupo  Config del grupo; sus productos son los ítems no obligatorios
     *
     * @throws ValidationException
     */
    public static function sincronizar(Producto $combo, array $items, ?array $grupo = null): void
    {
        $items = array_values(array_filter($items, fn ($i) => ! empty($i['producto_id'])));
        self::validar($combo, $items);

        $combo->comboItems()->delete();
        $combo->comboGrupos()->get()->each(function (ComboGrupo $g) {
            $g->items()->delete();
            $g->delete();
        });

        foreach ($items as $item) {
            ComboItem::create([
                'combo_id'        => $combo->id,
                'producto_id'     => (int) $item['producto_id'],
                'cantidad'        => (float) $item['cantidad'],
                'precio_unitario' => (float) ($item['precio_unitario'] ?? 0),
                'tipo_precio_id'  => ! empty($item['tipo_precio_id']) ? (int) $item['tipo_precio_id'] : null,
                'es_obligatorio'  => self::esObligatorio($item),
                'grupo_opcional'  => null,
            ]);
        }

        $opcionales = array_filter($items, fn ($i) => ! self::esObligatorio($i));
        if (! empty($opcionales)) {
            $nuevoGrupo = ComboGrupo::create([
                'combo_id'          => $combo->id,
                'nombre_grupo'      => $combo->sku ?: $combo->nombre,
                'cantidad_a_llevar' => max(1, (int) ($grupo['cantidad_a_llevar'] ?? 1)),
                'precio_grupo'      => max(0, (float) ($grupo['precio_grupo'] ?? 0)),
            ]);

            foreach ($opcionales as $item) {
                ComboGrupoItem::create([
                    'grupo_id'    => $nuevoGrupo->id,
                    'producto_id' => (int) $item['producto_id'],
                ]);
            }
        }
    }

    /** Quita componentes y grupos (el producto dejó de ser combo). */
    public static function limpiar(Producto $combo): void
    {
        $combo->comboItems()->delete();
        $combo->comboGrupos()->get()->each(function (ComboGrupo $g) {
            $g->items()->delete();
            $g->delete();
        });
    }

    /** Datos de la composición para el formulario de productos. */
    public static function paraFormulario(Producto $combo): array
    {
        $combo->loadMissing([
            'comboItems.producto:id,nombre,sku',
            'comboGrupos',
        ]);
        $grupo = $combo->comboGrupos->first();

        return [
            'combo_items' => $combo->comboItems->map(fn (ComboItem $item) => [
                'producto_id'     => $item->producto_id,
                'producto_nombre' => $item->producto?->nombre,
                'producto_sku'    => $item->producto?->sku,
                'cantidad'        => (float) $item->cantidad,
                'precio_unitario' => (float) $item->precio_unitario,
                'tipo_precio_id'  => $item->tipo_precio_id,
                'es_obligatorio'  => (bool) $item->es_obligatorio,
            ])->values()->all(),
            'combo_grupo' => $grupo ? [
                'cantidad_a_llevar' => (int) $grupo->cantidad_a_llevar,
                'precio_grupo'      => (float) $grupo->precio_grupo,
            ] : null,
        ];
    }

    private static function esObligatorio(array $item): bool
    {
        return filter_var($item['es_obligatorio'] ?? true, FILTER_VALIDATE_BOOLEAN);
    }

    /** @throws ValidationException */
    private static function validar(Producto $combo, array $items): void
    {
        $falla = fn (string $mensaje) => throw ValidationException::withMessages(['combo_items' => $mensaje]);

        if (empty($items)) {
            $falla('Un combo debe tener al menos un producto.');
        }

        $ids = array_map(fn ($i) => (int) $i['producto_id'], $items);

        if (count($ids) !== count(array_unique($ids))) {
            $falla('No se puede agregar el mismo producto dos veces al combo.');
        }

        if (in_array((int) $combo->id, $ids, true)) {
            $falla('Un combo no puede contenerse a sí mismo.');
        }

        $productos = Producto::whereIn('id', $ids)->get(['id', 'nombre', 'es_combo', 'activo', 'empresa_id']);

        $ajenos = $productos->filter(fn ($p) => $combo->empresa_id && $p->empresa_id && $p->empresa_id !== $combo->empresa_id);
        if ($productos->count() !== count($ids) || $ajenos->isNotEmpty()) {
            $falla('Alguno de los productos del combo no existe.');
        }

        $combos = $productos->where('es_combo', true)->pluck('nombre');
        if ($combos->isNotEmpty()) {
            $falla('Un combo no puede incluir otros combos: ' . $combos->implode(', '));
        }

        $inactivos = $productos->where('activo', false)->pluck('nombre');
        if ($inactivos->isNotEmpty()) {
            $falla('Productos inactivos en el combo: ' . $inactivos->implode(', '));
        }

        foreach ($items as $index => $item) {
            if ((float) ($item['cantidad'] ?? 0) <= 0) {
                $falla('El producto en la posición ' . ($index + 1) . ' del combo debe tener cantidad mayor a 0.');
            }
        }

        if (empty(array_filter($items, fn ($i) => self::esObligatorio($i)))) {
            $falla('El combo debe tener al menos un producto obligatorio.');
        }
    }
}
