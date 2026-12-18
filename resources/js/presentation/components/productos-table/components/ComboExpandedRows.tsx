import { formatCurrencyWith2Decimals } from '@/lib/utils';
import { Check, Package } from 'lucide-react';
import type { DetalleProducto } from '../types';

interface ComboExpandedRowsProps {
    detalle: DetalleProducto;
    index: number;
    tipo: 'compra' | 'venta';
    readOnly?: boolean;
    /** Columnas de la tabla: el panel ocupa toda la fila */
    totalColumnas: number;
    comboItemsMap: Record<number, any[]>;
    setComboItemsMap: (value: any) => void;
    onComboItemsChange?: (detailIndex: number, items: any[]) => void;
}

/** Disponible de un componente en el almacén de la línea (si no viene el desglose por almacén, el del almacén principal) */
export function stockComponenteEnAlmacen(item: any, almacenId?: number | null): number {
    const porAlmacen = item?.stock_por_almacen;
    if (almacenId && porAlmacen && !Array.isArray(porAlmacen)) return Number(porAlmacen[almacenId] ?? 0);
    return Number(item?.stock_disponible ?? 0);
}

const fmtCant = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/**
 * Componentes de un combo, en una sola fila de la tabla (panel a todo el ancho).
 * Cada componente: obligatorio (✓) u opcional (checkbox), cantidad por combo × combos = total, stock y precio.
 */
export default function ComboExpandedRows({
    detalle,
    index,
    readOnly = false,
    totalColumnas,
    comboItemsMap,
    setComboItemsMap,
    onComboItemsChange,
}: ComboExpandedRowsProps) {
    const productoInfo = detalle.producto as any;
    const esCombo = productoInfo?.es_combo === true;
    const comboId = productoInfo?.id;

    if (!esCombo || !comboId) return null;

    const detalleActual = detalle as any;
    const todosLosItems = productoInfo.combo_items || detalleActual?.combo_items || [];

    // Items opcionales que el usuario eligió (guardados en proforma)
    const idsSeleccionados = new Set((detalleActual?.combo_items_seleccionados || []).map((item: any) => item.id));
    const itemsDelMapa = comboItemsMap[comboId];

    const items = todosLosItems.map((item: any) => {
        const itemDelMapa = itemsDelMapa?.find((i: any) => i.id === item.id);
        return {
            ...item,
            cantidad: itemDelMapa?.cantidad ?? item.cantidad,
            // Los obligatorios siempre van; los opcionales según lo elegido
            _isChecked: item.es_obligatorio === true ? true : (itemDelMapa?._isChecked ?? idsSeleccionados.has(item.id)),
        };
    });

    const cantidadALlevar = detalleActual?.grupo_opcional?.cantidad_a_llevar;
    const opcionales = items.filter((i: any) => !i.es_obligatorio);
    const opcionalesElegidos = opcionales.filter((i: any) => i._isChecked).length;
    const combos = Number(detalle.cantidad) || 1;

    const toggleOpcional = (itemIndex: number, checked: boolean) => {
        const nuevosItems = items.map((it: any, i: number) => (i === itemIndex ? { ...it, _isChecked: checked } : it));
        setComboItemsMap((prev: Record<number, any[]>) => ({ ...prev, [comboId]: nuevosItems }));
        onComboItemsChange?.(index, nuevosItems);
    };

    return (
        <tr className="bg-muted/20 hover:bg-muted/20">
            <td colSpan={totalColumnas} className="px-2 pt-0 pb-2">
                <div className="ml-6 rounded-md border border-l-2 border-l-violet-500 bg-card">
                    {/* Encabezado: qué es y cuántos opcionales faltan elegir */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-2.5 py-1 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1 font-medium tracking-wide uppercase">
                            <Package className="h-3 w-3" /> Componentes por combo
                        </span>
                        <span className="font-mono">× {fmtCant(combos)}</span>
                        {opcionales.length > 0 && (
                            <span
                                className={`ml-auto rounded px-1.5 py-0.5 font-medium ${
                                    cantidadALlevar && opcionalesElegidos !== Number(cantidadALlevar)
                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                                        : 'bg-muted text-foreground/80'
                                }`}
                            >
                                Opcionales: {opcionalesElegidos}
                                {cantidadALlevar ? ` de ${cantidadALlevar}` : `/${opcionales.length}`}
                            </span>
                        )}
                    </div>

                    <ul className="divide-y text-xs">
                        {items.map((item: any, itemIndex: number) => {
                            const total = (Number(item.cantidad) || 0) * combos;
                            const stock = stockComponenteEnAlmacen(item, detalle.almacen_id);
                            const faltaStock = item._isChecked && stock < total;
                            return (
                                <li
                                    key={`combo-item-${index}-${item.id ?? itemIndex}`}
                                    className={`grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2 px-2.5 py-1 sm:grid-cols-[1rem_minmax(0,1fr)_7rem_8rem_6rem_6rem] ${
                                        item._isChecked ? '' : 'opacity-55'
                                    }`}
                                >
                                    {/* Obligatorio (✓) u opcional (checkbox) */}
                                    {item.es_obligatorio ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-label="Obligatorio" />
                                    ) : (
                                        <input
                                            type="checkbox"
                                            checked={item._isChecked === true}
                                            disabled={readOnly}
                                            onChange={(e) => toggleOpcional(itemIndex, e.target.checked)}
                                            className="h-3.5 w-3.5 cursor-pointer accent-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
                                            title={item._isChecked ? 'Quitar del combo' : 'Incluir en el combo'}
                                        />
                                    )}

                                    {/* Nombre + SKU */}
                                    <div className="flex min-w-0 items-baseline gap-2">
                                        <span className="truncate font-medium" title={item.producto_nombre}>
                                            {item.producto_nombre}
                                        </span>
                                        {item.producto_sku && (
                                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{item.producto_sku}</span>
                                        )}
                                        {!item.es_obligatorio && (
                                            <span className="shrink-0 rounded border px-1 text-[10px] text-muted-foreground uppercase">opcional</span>
                                        )}
                                    </div>

                                    {/* Cantidad: por combo × combos = total */}
                                    <div
                                        className="text-right font-mono tabular-nums"
                                        title={`${fmtCant(Number(item.cantidad) || 0)} por combo × ${fmtCant(combos)} combo${combos !== 1 ? 's' : ''}`}
                                    >
                                        <span className="text-muted-foreground">
                                            {fmtCant(Number(item.cantidad) || 0)}×{fmtCant(combos)} ={' '}
                                        </span>
                                        <span className="font-semibold">{fmtCant(total)}</span>
                                        {item.unidad_medida_nombre && (
                                            <span className="ml-1 font-sans text-[10px] text-muted-foreground">{item.unidad_medida_nombre}</span>
                                        )}
                                    </div>

                                    {/* Stock disponible (rojo si no alcanza) */}
                                    <div className="hidden text-right sm:block">
                                        <span
                                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                                                faltaStock
                                                    ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                                                    : 'bg-muted text-muted-foreground'
                                            }`}
                                            title="Stock disponible del componente"
                                        >
                                            Stock {fmtCant(stock)}
                                        </span>
                                    </div>

                                    {/* Precio unitario y subtotal por combo (referencia) */}
                                    <div className="hidden text-right text-muted-foreground tabular-nums sm:block" title="Precio unitario">
                                        {formatCurrencyWith2Decimals(item.precio_unitario || 0)}
                                    </div>
                                    <div className="hidden text-right font-semibold tabular-nums sm:block" title="Subtotal por combo">
                                        {formatCurrencyWith2Decimals((Number(item.cantidad) || 0) * (item.precio_unitario || 0))}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </td>
        </tr>
    );
}
