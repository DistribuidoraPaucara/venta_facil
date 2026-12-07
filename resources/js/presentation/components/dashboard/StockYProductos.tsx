/**
 * Stock de productos: una fila por producto con su stock en cada almacén, lotes y vencimiento.
 * Se carga paginado desde /api/inventario/stock-filtrado (?agrupar=producto).
 * Las filas con varios lotes o unidades fraccionadas se expanden para ver el detalle.
 * Clic en la fila: abre la edición del producto en otra pestaña.
 * Estilo Enterprise Minimal + Bento + Data-Dense.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import type { ProductoMasMovido, StockPorAlmacen } from '@/domain/entities/dashboard-inventario';
import { cn } from '@/lib/utils';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/presentation/components/ui/alert-dialog';
import { Button } from '@/presentation/components/ui/button';
import { AlertTriangle, CalendarClock, CalendarX2, ChevronLeft, ChevronRight, Columns3, Layers, Loader2, PackageSearch, Scale, Trash2 } from 'lucide-react';
import { ImprimirStockButton } from '../impresion/ImprimirStockButton';
import FiltrosStock, { FILTROS_INICIALES, type FiltrosState } from './FiltrosStock';

interface StockYProductosProps {
    almacenes: Array<{ id: number; nombre: string }>; // Almacenes de la empresa (para el filtro)
    productosMasMovidos: ProductoMasMovido[];
}

interface Paginacion {
    current_page: number;
    per_page: number;
    total: number;
    last_page: number;
    from: number;
    to: number;
}

// Cantidades: sin decimales si es entero, hasta 2 si no
const cant = (valor: number | string | null | undefined): string => {
    const n = typeof valor === 'string' ? parseFloat(valor) : Number(valor ?? 0);
    if (isNaN(n)) return '0';
    return Number.isInteger(n) ? n.toLocaleString('es-BO') : n.toLocaleString('es-BO', { maximumFractionDigits: 2 });
};

// Fechas de la API: dd/mm/aaaa → días que faltan (negativo = vencido)
const diasParaVencer = (fecha?: string | null): number | null => {
    if (!fecha) return null;
    const [d, m, a] = fecha.split('/').map(Number);
    if (!d || !m || !a) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((new Date(a, m - 1, d).getTime() - hoy.getTime()) / 86_400_000);
};

// Vencido = rojo, 30 días o menos = ámbar; siempre con icono y texto
function Vencimiento({ fecha }: { fecha?: string | null }) {
    const dias = diasParaVencer(fecha);
    if (!fecha || dias === null) return <span className="text-muted-foreground">—</span>;
    if (dias < 0)
        return (
            <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" title={`Venció hace ${-dias} día(s)`}>
                <CalendarX2 className="h-3 w-3" /> {fecha}
            </span>
        );
    if (dias <= 30)
        return (
            <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300" title={`Vence en ${dias} día(s)`}>
                <CalendarClock className="h-3 w-3" /> {fecha}
            </span>
        );
    return <span className="font-mono text-xs tabular-nums">{fecha}</span>;
}

const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

export default function StockYProductos({ almacenes }: StockYProductosProps) {
    const [filtros, setFiltros] = useState<FiltrosState>(FILTROS_INICIALES);
    const [stock, setStock] = useState<StockPorAlmacen[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [paginacion, setPaginacion] = useState<Paginacion>({ current_page: 1, per_page: 25, total: 0, last_page: 1, from: 0, to: 0 });
    const [expandidas, setExpandidas] = useState<Set<string>>(new Set());
    const [mostrarDisponibleReservado, setMostrarDisponibleReservado] = useState(false);
    const [loteParaEliminar, setLoteParaEliminar] = useState<{ id: number; lote: string; producto: string } | null>(null);
    const [eliminando, setEliminando] = useState(false);

    const totalColumnas = mostrarDisponibleReservado ? 9 : 7;

    // Al cambiar filtros, volver a la primera página
    const cambiarFiltros = (nuevos: FiltrosState) => {
        setFiltros(nuevos);
        setPaginacion((p) => ({ ...p, current_page: 1 }));
    };

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(null);
        try {
            const params = new URLSearchParams();
            if (filtros.busqueda) params.append('busqueda', filtros.busqueda);
            if (filtros.almacenId) params.append('almacen_id', filtros.almacenId);
            params.append('rango_stock', filtros.rangoStock);
            params.append('ordenamiento', filtros.ordenamiento);
            if (filtros.soloConStock) params.append('solo_con_stock', 'true');
            params.append('agrupar', 'producto'); // Una fila por producto con el stock de cada almacén
            params.append('page', String(paginacion.current_page));
            params.append('per_page', String(paginacion.per_page));

            const response = await fetch(`/api/inventario/stock-filtrado?${params.toString()}`, { headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error(`Error ${response.status}`);
            const json = await response.json();
            if (!json.success) throw new Error(json.message || 'No se pudo cargar el stock');

            setStock(json.data);
            setPaginacion((p) => ({
                ...p,
                current_page: json.current_page || 1,
                total: json.total || 0,
                last_page: json.last_page || 1,
                from: json.from || 0,
                to: json.to || 0,
            }));
        } catch (e) {
            setStock([]);
            setError(e instanceof Error ? e.message : 'No se pudo cargar el stock');
        } finally {
            setCargando(false);
        }
    }, [filtros, paginacion.current_page, paginacion.per_page]);

    useEffect(() => {
        cargar();
    }, [cargar]);

    // La impresión usa filas producto+almacén: se "desagrupa" cada producto
    const filasParaImprimir = useMemo(() => stock.flatMap((p) => p.almacenes ?? [p]), [stock]);

    // Clic en la fila: abrir productos/{id}/edit en otra pestaña (ignora botones y selección de texto)
    const abrirEdicionProducto = (e: React.MouseEvent, productoId: number) => {
        if ((e.target as HTMLElement).closest('button, a, input, select, label')) return;
        if (window.getSelection()?.toString()) return;
        window.open(`/productos/${productoId}/edit`, '_blank', 'noopener,noreferrer');
    };

    const alternarFila = (clave: string) =>
        setExpandidas((prev) => {
            const nuevo = new Set(prev);
            if (nuevo.has(clave)) nuevo.delete(clave);
            else nuevo.add(clave);
            return nuevo;
        });

    const eliminarLote = async () => {
        if (!loteParaEliminar) return;
        setEliminando(true);
        try {
            const response = await fetch(`/api/stock/productos/${loteParaEliminar.id}`, {
                method: 'DELETE',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '',
                },
            });
            if (!response.ok) {
                const datos = await response.json().catch(() => ({}));
                throw new Error(datos.message || `Error ${response.status}`);
            }
            toast.success(`Lote "${loteParaEliminar.lote}" eliminado`);
            setLoteParaEliminar(null);
            cargar();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'No se pudo eliminar el lote');
        } finally {
            setEliminando(false);
        }
    };

    const irAPagina = (pagina: number) => setPaginacion((p) => ({ ...p, current_page: Math.min(Math.max(1, pagina), p.last_page) }));

    return (
        <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
            <FiltrosStock
                almacenes={almacenes}
                onFiltrosChange={cambiarFiltros}
                acciones={
                    <>
                        <button
                            type="button"
                            aria-pressed={mostrarDisponibleReservado}
                            onClick={() => setMostrarDisponibleReservado((v) => !v)}
                            title="Mostrar las columnas Disponible y Reservado"
                            className={cn(
                                'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                                mostrarDisponibleReservado ? 'border-foreground/30 bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                        >
                            <Columns3 className="h-3.5 w-3.5" /> Disp. / Reserv.
                        </button>
                        <ImprimirStockButton
                            stock={filasParaImprimir}
                            className="h-8 px-2.5 text-xs"
                            almacenFiltro={filtros.almacenId ? almacenes.find((a) => a.id === parseInt(filtros.almacenId))?.nombre : undefined}
                            busquedaFiltro={filtros.busqueda || undefined}
                            rangoStockFiltro={filtros.rangoStock !== 'todos' ? filtros.rangoStock : undefined}
                            ordenamientoFiltro={filtros.ordenamiento}
                            soloConStockFiltro={filtros.soloConStock}
                            filtrosCompletos={filtros}
                        />
                    </>
                }
            />

            <div className={cn('relative overflow-x-auto transition-opacity', cargando && stock.length > 0 && 'opacity-60')}>
                {cargando && stock.length > 0 && <Loader2 className="absolute top-2 right-3 h-4 w-4 animate-spin text-muted-foreground" aria-label="Cargando" />}
                <table className="min-w-full border-collapse text-[13px]">
                    <thead className="border-b bg-muted/40">
                        <tr>
                            <th className={cn(th, 'w-8 px-1')}>
                                <span className="sr-only">Expandir</span>
                            </th>
                            <th className={th}>Producto</th>
                            <th className={th}>Por almacén</th>
                            <th className={cn(th, 'text-right')}>Stock total</th>
                            {mostrarDisponibleReservado && (
                                <>
                                    <th className={cn(th, 'text-right')}>Disponible</th>
                                    <th className={cn(th, 'text-right')}>Reservado</th>
                                </>
                            )}
                            <th className={th}>Lote</th>
                            <th className={th}>Vence</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {cargando && stock.length === 0 && (
                            <tr>
                                <td colSpan={totalColumnas} className="px-3 py-14 text-center text-sm text-muted-foreground">
                                    <span className="inline-flex items-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin" /> Cargando stock…
                                    </span>
                                </td>
                            </tr>
                        )}
                        {!cargando && error && (
                            <tr>
                                <td colSpan={totalColumnas} className="px-3 py-12 text-center">
                                    <p className="inline-flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400">
                                        <AlertTriangle className="h-4 w-4" /> {error}
                                    </p>
                                    <div>
                                        <Button variant="outline" size="sm" className="mt-2" onClick={cargar}>
                                            Reintentar
                                        </Button>
                                    </div>
                                </td>
                            </tr>
                        )}
                        {!cargando && !error && stock.length === 0 && (
                            <tr>
                                <td colSpan={totalColumnas} className="px-3 py-14 text-center">
                                    <div className="flex flex-col items-center gap-2">
                                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                            <PackageSearch className="h-5 w-5" />
                                        </span>
                                        <p className="text-sm font-medium">Ningún producto coincide con los filtros</p>
                                    </div>
                                </td>
                            </tr>
                        )}

                        {stock.map((fila) => {
                            const clave = `${fila.producto_id}-${fila.almacen_id}`;
                            const total = parseFloat(String(fila.cantidad || 0));
                            const disponible = parseFloat(String(fila.cantidad_disponible || 0));
                            const reservado = parseFloat(String(fila.cantidad_reservada || 0));
                            const expandida = expandidas.has(clave);

                            // Lotes reales (con ID de stock_productos); los productos sin stock traen lotes "virtuales" sin ID
                            const lotes = (fila.detalles_lotes ?? [])
                                .filter((l) => typeof l.id === 'number' && l.id > 0)
                                .sort((a, b) => (a.almacen_nombre ?? '').localeCompare(b.almacen_nombre ?? ''));
                            const variosLotes = lotes.length > 1;

                            const almacenesConStock = (fila.almacenes ?? [fila]).filter((a) => parseFloat(String(a.cantidad || 0)) > 0);
                            const conversiones = fila.detalles_lotes?.[0]?.conversiones ?? [];
                            const tieneConversiones = fila.es_fraccionado && conversiones.length > 0;
                            const expandible = variosLotes || tieneConversiones;

                            return (
                                <React.Fragment key={clave}>
                                    <tr
                                        className={cn('cursor-pointer align-top transition-colors hover:bg-muted/40', expandida && 'bg-muted/30')}
                                        title="Clic para editar el producto en otra pestaña"
                                        onClick={(e) => abrirEdicionProducto(e, fila.producto_id)}
                                    >
                                        <td className="px-1 py-2 text-center">
                                            {expandible && (
                                                <button
                                                    type="button"
                                                    onClick={() => alternarFila(clave)}
                                                    className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                                    aria-expanded={expandida}
                                                    aria-label={expandida ? 'Ocultar detalle' : 'Ver lotes y conversiones'}
                                                >
                                                    <ChevronRight className={cn('h-4 w-4 transition-transform', expandida && 'rotate-90')} />
                                                </button>
                                            )}
                                        </td>
                                        <td className="min-w-[16rem] px-3 py-2">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-medium">{fila.producto_nombre}</span>
                                                {fila.es_fraccionado && (
                                                    <span className="inline-flex items-center gap-1 rounded border px-1 py-px text-[10px] font-medium text-muted-foreground" title="Se vende en fracciones">
                                                        <Scale className="h-2.5 w-2.5" /> Fraccionado
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-0.5 flex flex-wrap gap-x-2 font-mono text-[11px] text-muted-foreground">
                                                <span>#{fila.producto_id}</span>
                                                {fila.producto_sku && <span>{fila.producto_sku}</span>}
                                                {fila.producto_codigo_barra && <span>{fila.producto_codigo_barra}</span>}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2">
                                            {/* Stock en cada almacén; los almacenes en 0 no se listan */}
                                            {almacenesConStock.length === 0 ? (
                                                <span className="text-xs text-muted-foreground">Sin stock</span>
                                            ) : (
                                                <div className="flex flex-col gap-0.5">
                                                    {almacenesConStock.map((a) => (
                                                        <div key={a.almacen_id} className="flex items-baseline justify-between gap-3 text-xs whitespace-nowrap">
                                                            <span className="text-muted-foreground">{a.almacen_nombre}</span>
                                                            <span className="font-mono tabular-nums">{cant(a.cantidad)}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-3 py-2 text-right whitespace-nowrap">
                                            <span className={cn('font-mono font-semibold tabular-nums', total <= 0 && 'text-red-600 dark:text-red-400')}>{cant(total)}</span>
                                            {fila.unidad_medida_nombre && <div className="text-[10px] text-muted-foreground">{fila.unidad_medida_nombre}</div>}
                                        </td>
                                        {mostrarDisponibleReservado && (
                                            <>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">{cant(disponible)}</td>
                                                <td className={cn('px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap', reservado > 0 ? 'text-foreground' : 'text-muted-foreground')}>
                                                    {cant(reservado)}
                                                </td>
                                            </>
                                        )}
                                        <td className="px-3 py-2 whitespace-nowrap">
                                            {variosLotes ? (
                                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                                    <Layers className="h-3 w-3" /> {lotes.length} lotes
                                                </span>
                                            ) : (
                                                lotes[0]?.lote && !/^sin lote$/i.test(lotes[0].lote.trim()) ? (
                                                    <span className="font-mono text-xs">{lotes[0].lote}</span>
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">{lotes[0] ? 'Sin lote' : '—'}</span>
                                                )
                                            )}
                                        </td>
                                        <td className="px-3 py-2 whitespace-nowrap">
                                            <Vencimiento fecha={fila.fecha_vencimiento_proximo} />
                                        </td>
                                    </tr>

                                    {/* Detalle: lotes por almacén y conversiones de unidad */}
                                    {expandida && expandible && (
                                        <tr className="bg-muted/20">
                                            <td colSpan={totalColumnas} className="px-3 py-3 pl-10">
                                                <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                                                    {variosLotes && (
                                                        <div className="overflow-hidden rounded-md border bg-card">
                                                            <div className="border-b px-3 py-1.5 text-xs font-medium">Lotes por almacén</div>
                                                            <table className="min-w-full text-xs">
                                                                <thead className="border-b bg-muted/40">
                                                                    <tr>
                                                                        <th className={cn(th, 'h-7')}>ID</th>
                                                                        <th className={cn(th, 'h-7')}>Almacén</th>
                                                                        <th className={cn(th, 'h-7')}>Lote</th>
                                                                        <th className={cn(th, 'h-7')}>Vence</th>
                                                                        <th className={cn(th, 'h-7 text-right')}>Cantidad</th>
                                                                        {mostrarDisponibleReservado && (
                                                                            <>
                                                                                <th className={cn(th, 'h-7 text-right')}>Disp.</th>
                                                                                <th className={cn(th, 'h-7 text-right')}>Reserv.</th>
                                                                            </>
                                                                        )}
                                                                        <th className={cn(th, 'h-7 text-right')}>
                                                                            <span className="sr-only">Acciones</span>
                                                                        </th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y">
                                                                    {lotes.map((lote) => (
                                                                        <tr key={lote.id} className="hover:bg-muted/40">
                                                                            <td className="px-3 py-1.5 font-mono text-muted-foreground">#{lote.id}</td>
                                                                            <td className="px-3 py-1.5">{lote.almacen_nombre ?? fila.almacen_nombre}</td>
                                                                            <td className="px-3 py-1.5 font-mono">{lote.lote}</td>
                                                                            <td className="px-3 py-1.5">
                                                                                <Vencimiento fecha={lote.fecha_vencimiento} />
                                                                            </td>
                                                                            <td className="px-3 py-1.5 text-right font-mono font-medium tabular-nums">{cant(lote.cantidad)}</td>
                                                                            {mostrarDisponibleReservado && (
                                                                                <>
                                                                                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{cant(lote.cantidad_disponible)}</td>
                                                                                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-muted-foreground">{cant(lote.cantidad_reservada)}</td>
                                                                                </>
                                                                            )}
                                                                            <td className="px-2 py-1 text-right">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setLoteParaEliminar({ id: lote.id, lote: lote.lote, producto: fila.producto_nombre })}
                                                                                    className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                                                    title="Eliminar lote"
                                                                                    aria-label={`Eliminar lote ${lote.lote}`}
                                                                                >
                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                </button>
                                                                            </td>
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                    )}

                                                    {tieneConversiones && (
                                                        <div className="overflow-hidden rounded-md border bg-card">
                                                            <div className="border-b px-3 py-1.5 text-xs font-medium">Equivalencias del stock total</div>
                                                            <dl className="divide-y text-xs">
                                                                <div className="flex items-baseline justify-between gap-3 px-3 py-1.5">
                                                                    <dt className="text-muted-foreground">{fila.unidad_medida_nombre ?? 'Unidad base'} (base)</dt>
                                                                    <dd className="font-mono font-semibold tabular-nums">
                                                                        {cant(total)} <span className="font-normal text-muted-foreground">· disp. {cant(disponible)}</span>
                                                                    </dd>
                                                                </div>
                                                                {conversiones.map((conv) => (
                                                                    <div key={conv.id} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
                                                                        <dt className="text-muted-foreground">
                                                                            {conv.unidad_destino_nombre} <span className="font-mono">×{cant(conv.factor_conversion)}</span>
                                                                        </dt>
                                                                        {/* Sobre el stock total (todos los almacenes), no solo el primer lote */}
                                                                        <dd className="font-mono font-semibold tabular-nums">
                                                                            {cant(total * conv.factor_conversion)}{' '}
                                                                            <span className="font-normal text-muted-foreground">· disp. {cant(disponible * conv.factor_conversion)}</span>
                                                                        </dd>
                                                                    </div>
                                                                ))}
                                                            </dl>
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Paginación */}
            {paginacion.total > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-3">
                        <span>
                            <span className="font-mono tabular-nums">
                                {paginacion.from}–{paginacion.to}
                            </span>{' '}
                            de <span className="font-mono tabular-nums">{paginacion.total.toLocaleString('es-BO')}</span> productos
                        </span>
                        <select
                            value={paginacion.per_page}
                            onChange={(e) => setPaginacion((p) => ({ ...p, per_page: parseInt(e.target.value), current_page: 1 }))}
                            className="h-7 rounded-md border border-input bg-transparent px-2 text-xs shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30"
                            aria-label="Filas por página"
                        >
                            {[25, 50, 100, 250].map((n) => (
                                <option key={n} value={n}>
                                    {n} por página
                                </option>
                            ))}
                        </select>
                    </div>
                    {paginacion.last_page > 1 && (
                        <div className="flex items-center gap-1.5">
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7"
                                disabled={paginacion.current_page <= 1 || cargando}
                                onClick={() => irAPagina(paginacion.current_page - 1)}
                                aria-label="Página anterior"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <span className="px-1">
                                Página <span className="font-mono tabular-nums">{paginacion.current_page}</span> de{' '}
                                <span className="font-mono tabular-nums">{paginacion.last_page}</span>
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7"
                                disabled={paginacion.current_page >= paginacion.last_page || cargando}
                                onClick={() => irAPagina(paginacion.current_page + 1)}
                                aria-label="Página siguiente"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {/* Confirmación para eliminar un lote */}
            <AlertDialog open={loteParaEliminar !== null} onOpenChange={(abierto) => !abierto && !eliminando && setLoteParaEliminar(null)}>
                <AlertDialogContent className="sm:max-w-md">
                    <AlertDialogHeader>
                        <AlertDialogTitle>¿Eliminar el lote {loteParaEliminar?.lote}?</AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-2">
                                <p>
                                    Se eliminará el lote <span className="font-medium text-foreground">{loteParaEliminar?.lote}</span> de{' '}
                                    <span className="font-medium text-foreground">{loteParaEliminar?.producto}</span>.
                                </p>
                                <p className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                    Se elimina aunque tenga movimientos asociados.
                                </p>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={eliminando}>Cancelar</AlertDialogCancel>
                        <Button variant="destructive" onClick={eliminarLote} disabled={eliminando}>
                            {eliminando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Eliminar lote
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
