import type { GananciasPaginatedData, OrdenGanancias } from '@/domain/entities/reportes';
import { formatCurrency } from '@/lib/reportes.utils';
import { cn } from '@/lib/utils';
import GenericPagination from '@/presentation/components/generic/generic-pagination';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUpDown, PackageSearch } from 'lucide-react';

interface GananciasTableProps {
    ganancias: GananciasPaginatedData;
    orden: string;
    direccion: string;
    onOrdenar: (columna: OrdenGanancias) => void;
}

const formatCantidad = (n: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(n);

/** Ganancia por producto, unidad y tipo de precio sobre ventas reales (Data-Dense). */
export function GananciasTable({ ganancias, orden, direccion, onOrdenar }: GananciasTableProps) {
    // Encabezado ordenable: alterna asc/desc
    const Th = ({ col, texto, derecha = true, className }: { col?: OrdenGanancias; texto: string; derecha?: boolean; className?: string }) => {
        const activo = col && orden === col;
        return (
            <th
                scope="col"
                aria-sort={activo ? (direccion === 'asc' ? 'ascending' : 'descending') : undefined}
                className={cn('px-3 py-2 font-medium whitespace-nowrap', derecha ? 'text-right' : 'text-left', className)}
            >
                {col ? (
                    <button
                        type="button"
                        onClick={() => onOrdenar(col)}
                        className={cn('group inline-flex items-center gap-1 uppercase hover:text-foreground', activo && 'text-foreground')}
                        title={`Ordenar por ${texto.toLowerCase()}`}
                    >
                        {texto}
                        {activo ? (
                            direccion === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                        ) : (
                            <ChevronsUpDown className="h-3 w-3 opacity-40 group-hover:opacity-80" />
                        )}
                    </button>
                ) : (
                    texto
                )}
            </th>
        );
    };

    return (
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
            <div className="max-h-[calc(100vh-380px)] overflow-auto">
                <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                        <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                            <Th col="producto" texto="Producto" derecha={false} />
                            <Th texto="Tipo de precio" derecha={false} className="hidden lg:table-cell" />
                            <Th col="cantidad" texto="Cantidad" className="hidden sm:table-cell" />
                            <Th texto="Precio prom." className="hidden xl:table-cell" />
                            <Th texto="Costo prom." className="hidden xl:table-cell" />
                            <Th col="ingresos" texto="Vendido" />
                            <Th texto="Costo total" className="hidden md:table-cell" />
                            <Th col="ganancia" texto="Ganancia" />
                            <Th col="margen" texto="Margen" className="hidden sm:table-cell" />
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {ganancias.data.length === 0 ? (
                            <tr>
                                <td colSpan={9} className="px-4 py-10 text-center">
                                    <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                        <PackageSearch className="h-4 w-4" />
                                    </span>
                                    <p className="text-sm font-medium">Sin ventas</p>
                                    <p className="mt-1 text-xs text-muted-foreground">Ninguna venta coincide con los filtros seleccionados.</p>
                                </td>
                            </tr>
                        ) : (
                            ganancias.data.map((g) => {
                                const sinCosto = g.estado_costo === 'sin_costo';
                                const perdida = !sinCosto && g.ganancia < 0;
                                return (
                                    <tr key={g.key} className={cn('transition-colors hover:bg-muted/40', sinCosto && 'bg-amber-50/50 dark:bg-amber-950/10')}>
                                        <td className="max-w-[20rem] px-3 py-1.5">
                                            <a
                                                href={`/productos/${g.producto.id}/edit`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="block truncate font-medium hover:underline"
                                                title={`${g.producto.nombre} — editar en otra pestaña`}
                                            >
                                                {g.producto.nombre}
                                            </a>
                                            <span className="block truncate font-mono text-[10px] text-muted-foreground">
                                                #{g.producto.id}
                                                {g.producto.sku && <> · {g.producto.sku}</>}
                                                {g.unidad_medida && <> · {g.unidad_medida}</>}
                                                <span className="lg:hidden"> · {g.tipo_precio.nombre}</span>
                                            </span>
                                        </td>
                                        <td className="hidden px-3 py-1.5 lg:table-cell">
                                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: g.tipo_precio.color || '#94a3b8' }} />
                                                {g.tipo_precio.nombre}
                                            </span>
                                        </td>
                                        <td className="hidden px-3 py-1.5 text-right font-mono tabular-nums sm:table-cell">{formatCantidad(g.cantidad_vendida)}</td>
                                        <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap tabular-nums xl:table-cell">{formatCurrency(g.precio_promedio)}</td>
                                        <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums xl:table-cell">
                                            {g.costo_promedio === null ? '—' : formatCurrency(g.costo_promedio)}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{formatCurrency(g.ingresos_totales)}</td>

                                        {sinCosto ? (
                                            <td colSpan={3} className="px-3 py-1.5 text-right">
                                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                                                    <AlertTriangle className="h-3 w-3" />
                                                    Sin costo registrado
                                                </span>
                                            </td>
                                        ) : (
                                            <>
                                                <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
                                                    {formatCurrency(g.costos_totales)}
                                                </td>
                                                <td
                                                    className={cn(
                                                        'px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums',
                                                        perdida ? 'text-red-700 dark:text-red-400' : 'text-green-700 dark:text-green-400',
                                                    )}
                                                >
                                                    {formatCurrency(g.ganancia)}
                                                    {g.estado_costo === 'parcial' && (
                                                        <span
                                                            className="flex items-center justify-end gap-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-400"
                                                            title="Parte de las ventas no tiene costo para su fecha o unidad y no se suma a la ganancia"
                                                        >
                                                            <AlertTriangle className="h-2.5 w-2.5" />
                                                            {formatCurrency(g.ingresos_sin_costo)} sin costo
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap tabular-nums sm:table-cell">
                                                    {g.margen === null ? '—' : `${g.margen.toFixed(1)}%`}
                                                    {g.markup !== null && (
                                                        <span className="block text-[10px] text-muted-foreground" title="Ganancia sobre el costo">
                                                            {g.markup.toFixed(1)}% s/costo
                                                        </span>
                                                    )}
                                                </td>
                                            </>
                                        )}
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {ganancias.total > 0 && (
                <div className="flex flex-col gap-2 border-t px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground tabular-nums">
                        <span className="font-medium text-foreground">{ganancias.from}</span>–<span className="font-medium text-foreground">{ganancias.to}</span> de{' '}
                        <span className="font-medium text-foreground">{ganancias.total}</span>
                        {ganancias.last_page > 1 && (
                            <span className="ml-2 border-l pl-2">
                                Página {ganancias.current_page} de {ganancias.last_page}
                            </span>
                        )}
                    </p>
                    {ganancias.last_page > 1 && <GenericPagination links={ganancias.links} />}
                </div>
            )}
        </div>
    );
}
