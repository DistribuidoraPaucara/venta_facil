import type { PreciosPaginatedData } from '@/domain/entities/reportes';
import { formatCurrency } from '@/lib/reportes.utils';
import { cn } from '@/lib/utils';
import GenericPagination from '@/presentation/components/generic/generic-pagination';
import { ArrowDownRight, ArrowUpRight, History } from 'lucide-react';

interface PreciosTableProps {
    cambios: PreciosPaginatedData;
}

const formatFecha = (fecha: string | null) => {
    if (!fecha) return { dia: '—', hora: '' };
    const d = new Date(fecha.replace(' ', 'T'));
    if (isNaN(d.getTime())) return { dia: fecha, hora: '' };
    return {
        dia: d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        hora: d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }),
    };
};

/** Tabla densa del historial de precios. Sube = verde, baja = rojo, con flecha y signo. */
export function PreciosTable({ cambios }: PreciosTableProps) {
    return (
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
            <div className="max-h-[calc(100vh-360px)] overflow-auto">
                <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                        <tr className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium sm:table-cell">Fecha</th>
                            <th scope="col" className="px-3 py-2 text-left font-medium">Producto</th>
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium md:table-cell">Tipo de precio</th>
                            <th scope="col" className="hidden px-3 py-2 text-right font-medium md:table-cell">Anterior</th>
                            <th scope="col" className="px-3 py-2 text-right font-medium">Nuevo</th>
                            <th scope="col" className="px-3 py-2 text-right font-medium">Variación</th>
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium lg:table-cell">Motivo</th>
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium xl:table-cell">Usuario</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {cambios.data.length === 0 ? (
                            <tr>
                                <td colSpan={8} className="px-4 py-10 text-center">
                                    <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                        <History className="h-4 w-4" />
                                    </span>
                                    <p className="text-sm font-medium">Sin cambios de precio</p>
                                    <p className="mt-1 text-xs text-muted-foreground">Ningún cambio coincide con los filtros seleccionados.</p>
                                </td>
                            </tr>
                        ) : (
                            cambios.data.map((c) => {
                                const sube = c.valor_nuevo > c.valor_anterior;
                                const baja = c.valor_nuevo < c.valor_anterior;
                                const f = formatFecha(c.fecha_cambio);
                                const Flecha = sube ? ArrowUpRight : baja ? ArrowDownRight : null;
                                return (
                                    <tr key={c.id} className="transition-colors hover:bg-muted/40">
                                        <td className="hidden px-3 py-1.5 whitespace-nowrap tabular-nums sm:table-cell">
                                            {f.dia}
                                            <span className="block text-[10px] text-muted-foreground">{f.hora}</span>
                                        </td>
                                        <td className="max-w-[20rem] px-3 py-1.5">
                                            {c.producto ? (
                                                <>
                                                    <a
                                                        href={`/productos/${c.producto.id}/edit`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="block truncate font-medium hover:underline"
                                                        title={c.producto.nombre}
                                                    >
                                                        {c.producto.nombre}
                                                    </a>
                                                    <span className="block font-mono text-[10px] text-muted-foreground">
                                                        #{c.producto.id}
                                                        {c.producto.sku && <> · {c.producto.sku}</>}
                                                        <span className="sm:hidden"> · {f.dia}</span>
                                                    </span>
                                                </>
                                            ) : (
                                                '—'
                                            )}
                                        </td>
                                        <td className="hidden px-3 py-1.5 md:table-cell">
                                            <span className="inline-flex items-center gap-1.5">
                                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.tipo_precio?.color || '#94a3b8' }} />
                                                {c.tipo_precio?.nombre ?? '—'}
                                            </span>
                                            {(c.unidad_medida || !c.precio_activo) && (
                                                <span className="block text-[10px] text-muted-foreground">
                                                    {c.unidad_medida}
                                                    {!c.precio_activo && `${c.unidad_medida ? ' · ' : ''}precio inactivo`}
                                                </span>
                                            )}
                                        </td>
                                        <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
                                            {formatCurrency(c.valor_anterior)}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{formatCurrency(c.valor_nuevo)}</td>
                                        <td
                                            className={cn(
                                                'px-3 py-1.5 text-right font-mono whitespace-nowrap tabular-nums',
                                                sube ? 'text-green-700 dark:text-green-400' : baja ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground',
                                            )}
                                        >
                                            <span className="inline-flex items-center justify-end gap-0.5 font-semibold">
                                                {Flecha && <Flecha className="h-3 w-3" aria-label={sube ? 'Sube' : 'Baja'} />}
                                                {sube ? '+' : ''}
                                                {formatCurrency(c.variacion)}
                                            </span>
                                            {c.porcentaje_cambio !== null && (
                                                <span className="block text-[10px]">
                                                    {c.porcentaje_cambio > 0 ? '+' : ''}
                                                    {c.porcentaje_cambio.toFixed(1)}%
                                                </span>
                                            )}
                                        </td>
                                        <td className="hidden max-w-[14rem] px-3 py-1.5 text-muted-foreground lg:table-cell">
                                            <span className="block truncate" title={c.motivo ?? undefined}>
                                                {c.motivo || '—'}
                                            </span>
                                        </td>
                                        <td className="hidden px-3 py-1.5 whitespace-nowrap text-muted-foreground xl:table-cell">{c.usuario || '—'}</td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {cambios.total > 0 && (
                <div className="flex flex-col gap-2 border-t px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground tabular-nums">
                        <span className="font-medium text-foreground">{cambios.from}</span>–<span className="font-medium text-foreground">{cambios.to}</span> de{' '}
                        <span className="font-medium text-foreground">{cambios.total}</span>
                        {cambios.last_page > 1 && (
                            <span className="ml-2 border-l pl-2">
                                Página {cambios.current_page} de {cambios.last_page}
                            </span>
                        )}
                    </p>
                    {cambios.last_page > 1 && <GenericPagination links={cambios.links} />}
                </div>
            )}
        </div>
    );
}
