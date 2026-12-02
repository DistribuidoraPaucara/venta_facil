import type { StockPaginatedData } from '@/domain/entities/reportes';
import { formatNumber, getStockStatus } from '@/lib/inventario.utils';
import { cn } from '@/lib/utils';
import GenericPagination from '@/presentation/components/generic/generic-pagination';
import { Link } from '@inertiajs/react';
import { ChevronLeft, ChevronRight, PackageSearch } from 'lucide-react';

interface StockTableProps {
    stock: StockPaginatedData;
    isLoading?: boolean;
    onPageChange?: (page: number) => void;
    onPerPageChange?: (perPage: number) => void;
}

// Estado del stock: rojo = bajo, ámbar = alto, gris = normal. Siempre con ícono + texto.
const TONO_ESTADO: Record<string, string> = {
    bajo: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400',
    alto: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
    normal: 'bg-muted/50 text-muted-foreground',
};

/** Proveedores activos del producto, el principal primero (respaldo: proveedor principal antiguo). */
function proveedoresDe(producto: StockPaginatedData['data'][number]['producto']): string[] {
    const lista = (producto.proveedores ?? [])
        .filter((p) => p.pivot?.activo !== false)
        .sort((a, b) => Number(Boolean(b.pivot?.es_principal)) - Number(Boolean(a.pivot?.es_principal)))
        .map((p) => p.nombre);
    if (!lista.length && producto.proveedor?.nombre) lista.push(producto.proveedor.nombre);
    return Array.from(new Set(lista));
}

/** Páginas visibles: 1 … actual±1 … última */
function paginasVisibles(actual: number, ultima: number): (number | '…')[] {
    const out: (number | '…')[] = [];
    for (let p = 1; p <= ultima; p++) {
        if (p === 1 || p === ultima || Math.abs(p - actual) <= 1) out.push(p);
        else if (out[out.length - 1] !== '…') out.push('…');
    }
    return out;
}

export function StockTable({ stock, isLoading = false, onPageChange, onPerPageChange }: StockTableProps) {
    // Filas sin producto/almacén no se pueden mostrar (el backend ya las excluye)
    const filas = stock.data.filter((item) => item.producto && item.almacen);
    const desde = stock.total === 0 ? 0 : (stock.current_page - 1) * stock.per_page + 1;
    const hasta = Math.min(stock.current_page * stock.per_page, stock.total);

    return (
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
            <div className={cn('max-h-[calc(100vh-320px)] overflow-auto transition-opacity', isLoading && 'opacity-60')} aria-busy={isLoading}>
                <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                        <tr className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium lg:table-cell">ID</th>
                            <th scope="col" className="px-3 py-2 text-left font-medium">Producto</th>
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium md:table-cell">SKU</th>
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium sm:table-cell">Almacén</th>
                            <th scope="col" className="hidden px-3 py-2 text-left font-medium xl:table-cell">Proveedores</th>
                            <th scope="col" className="hidden px-3 py-2 text-right font-medium md:table-cell">Total</th>
                            <th scope="col" className="px-3 py-2 text-right font-medium">Disponible</th>
                            <th scope="col" className="hidden px-3 py-2 text-right font-medium md:table-cell">Reservada</th>
                            <th scope="col" className="px-3 py-2 text-left font-medium">Estado</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {filas.length === 0 ? (
                            <tr>
                                <td colSpan={9} className="px-4 py-10 text-center">
                                    <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                        <PackageSearch className="h-4 w-4" />
                                    </span>
                                    <p className="text-sm font-medium">Sin resultados</p>
                                    <p className="mt-1 text-xs text-muted-foreground">Ningún producto coincide con la búsqueda o los filtros.</p>
                                </td>
                            </tr>
                        ) : (
                            filas.map((item) => {
                                const estado = getStockStatus(item);
                                const Icon = estado.icon;
                                const provs = proveedoresDe(item.producto);
                                return (
                                    <tr key={item.id} className="transition-colors hover:bg-muted/40">
                                        <td className="hidden px-3 py-1.5 font-mono text-[11px] text-muted-foreground tabular-nums lg:table-cell">{item.producto.id}</td>
                                        <td className="max-w-[18rem] px-3 py-1.5">
                                            <Link href={`/productos/${item.producto.id}/edit`} className="block truncate font-medium hover:underline" title={item.producto.nombre}>
                                                {item.producto.nombre}
                                            </Link>
                                            {/* En pantallas chicas, el almacén va bajo el nombre */}
                                            <span className="block truncate text-[11px] text-muted-foreground sm:hidden">{item.almacen.nombre}</span>
                                        </td>
                                        <td className="hidden px-3 py-1.5 font-mono text-[11px] text-muted-foreground md:table-cell">{item.producto.sku || '—'}</td>
                                        <td className="hidden px-3 py-1.5 text-muted-foreground sm:table-cell">{item.almacen.nombre}</td>
                                        <td className="hidden max-w-[14rem] px-3 py-1.5 text-muted-foreground xl:table-cell" title={provs.join(', ') || undefined}>
                                            {provs.length === 0 ? (
                                                <span className="text-muted-foreground/50">—</span>
                                            ) : (
                                                <span className="flex items-center gap-1">
                                                    <span className="truncate">{provs[0]}</span>
                                                    {provs.length > 1 && <span className="shrink-0 rounded border bg-muted/50 px-1 text-[10px] font-medium tabular-nums">+{provs.length - 1}</span>}
                                                </span>
                                            )}
                                        </td>
                                        <td className="hidden px-3 py-1.5 text-right font-mono tabular-nums md:table-cell">{formatNumber(item.cantidad)}</td>
                                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatNumber(item.cantidad_disponible)}</td>
                                        <td
                                            className={cn(
                                                'hidden px-3 py-1.5 text-right font-mono tabular-nums md:table-cell',
                                                item.cantidad_reservada > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground/60',
                                            )}
                                        >
                                            {formatNumber(item.cantidad_reservada)}
                                        </td>
                                        <td className="px-3 py-1.5">
                                            <span
                                                className={cn(
                                                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
                                                    TONO_ESTADO[estado.status] ?? TONO_ESTADO.normal,
                                                )}
                                            >
                                                <Icon className="h-3 w-3" />
                                                {estado.label}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pie: rango + por página + paginación */}
            <div className="flex flex-col gap-2 border-t px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span>
                        <span className="font-medium text-foreground">{formatNumber(desde)}</span>–<span className="font-medium text-foreground">{formatNumber(hasta)}</span> de{' '}
                        <span className="font-medium text-foreground">{formatNumber(stock.total)}</span>
                    </span>
                    {onPerPageChange && (
                        <label className="flex items-center gap-1.5 border-l pl-3">
                            Por página
                            <select
                                value={stock.per_page}
                                onChange={(e) => onPerPageChange(parseInt(e.target.value))}
                                disabled={isLoading}
                                className="h-7 rounded-md border bg-background px-1.5 text-xs text-foreground disabled:opacity-50"
                            >
                                {[10, 20, 50, 100].map((n) => (
                                    <option key={n} value={n}>
                                        {n}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                </div>

                {stock.last_page > 1 &&
                    (onPageChange ? (
                        <nav className="flex flex-wrap items-center gap-0.5" aria-label="Paginación">
                            <button
                                type="button"
                                onClick={() => onPageChange(stock.current_page - 1)}
                                disabled={stock.current_page === 1 || isLoading}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                                aria-label="Página anterior"
                            >
                                <ChevronLeft className="h-3.5 w-3.5" />
                            </button>
                            {paginasVisibles(stock.current_page, stock.last_page).map((p, i) =>
                                p === '…' ? (
                                    <span key={`e${i}`} className="px-1 text-xs text-muted-foreground">
                                        …
                                    </span>
                                ) : (
                                    <button
                                        key={p}
                                        type="button"
                                        onClick={() => onPageChange(p)}
                                        disabled={isLoading}
                                        aria-current={p === stock.current_page ? 'page' : undefined}
                                        className={cn(
                                            'inline-flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-xs font-medium tabular-nums transition-colors disabled:opacity-60',
                                            p === stock.current_page ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                        )}
                                    >
                                        {p}
                                    </button>
                                ),
                            )}
                            <button
                                type="button"
                                onClick={() => onPageChange(stock.current_page + 1)}
                                disabled={stock.current_page === stock.last_page || isLoading}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                                aria-label="Página siguiente"
                            >
                                <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                        </nav>
                    ) : (
                        <GenericPagination links={stock.links} />
                    ))}
            </div>
        </div>
    );
}
