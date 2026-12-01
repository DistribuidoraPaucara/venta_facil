import { useEffect, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Package } from 'lucide-react';

interface ProductoAfectado {
    producto: string;
    almacen: string;
    cantidad_actual: number;
    stock_minimo: number;
}

interface Paginacion {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
}

interface AlertasStockProps {
    alertas: {
        stock_bajo: number;
        stock_critico: number;
        productos_afectados: ProductoAfectado[];
    };
    loading?: boolean;
    className?: string;
    defaultOpen?: boolean; // Por defecto la tarjeta inicia minimizada
}

const esCritico = (p: ProductoAfectado) => p.cantidad_actual <= p.stock_minimo * 0.5;

const formatear = (n: number) => Number(n).toLocaleString('es-BO', { maximumFractionDigits: 4 });

export function AlertasStock({ alertas, loading = false, className = '', defaultOpen = false }: AlertasStockProps) {
    const [abierto, setAbierto] = useState(defaultOpen);
    const [pagina, setPagina] = useState(1);
    const [filas, setFilas] = useState<ProductoAfectado[]>(alertas?.productos_afectados ?? []);
    const [meta, setMeta] = useState<Paginacion | null>(null);
    const [cargando, setCargando] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Al cambiar de página (o abrir la tarjeta) se piden los datos de esa página
    useEffect(() => {
        if (!abierto || loading) return;
        let cancelado = false;
        setCargando(true);
        setError(null);
        axios
            .get('/api/dashboard/alertas-stock', { params: { page: pagina } })
            .then(({ data }) => {
                console.log('[AlertasStock] página', pagina, 'respuesta:', data);
                if (cancelado) return;
                const nuevas: ProductoAfectado[] = data?.data?.productos_afectados ?? [];
                const pag: Paginacion | null = data?.data?.pagination ?? null;
                if (nuevas.length === 0 && (pag?.total ?? 0) > 0) {
                    console.warn('[AlertasStock] la página llegó vacía con total > 0', pag);
                }
                setFilas(nuevas);
                setMeta(pag);
            })
            .catch((err) => {
                console.error('[AlertasStock] error al cargar la página', pagina, err);
                if (!cancelado) setError('No se pudieron cargar las alertas.');
            })
            .finally(() => {
                if (!cancelado) setCargando(false);
            });
        return () => {
            cancelado = true;
        };
    }, [abierto, pagina, loading]);

    if (loading) {
        return (
            <div className={`rounded-lg border border-sidebar-border/70 bg-sidebar p-4 dark:border-sidebar-border ${className}`}>
                <h3 className="mb-3 text-sm font-semibold text-neutral-900 dark:text-neutral-100">Alertas de stock</h3>
                <div className="animate-pulse space-y-2">
                    {[1, 2, 3].map((i) => (
                        <div key={`alert-skeleton-${i}`} className="h-8 rounded bg-neutral-200 dark:bg-neutral-800" />
                    ))}
                </div>
            </div>
        );
    }

    const hayAlertas = alertas.stock_bajo > 0 || alertas.stock_critico > 0;
    const totalPaginas = meta?.last_page ?? 1;
    const totalRegistros = meta?.total ?? alertas.stock_bajo;
    const porPagina = meta?.per_page ?? 5;
    const desde = (pagina - 1) * porPagina + 1;
    const hasta = Math.min(pagina * porPagina, totalRegistros);

    return (
        <div className={`overflow-hidden rounded-lg border border-sidebar-border/70 bg-sidebar dark:border-sidebar-border ${className}`}>
            {/* Encabezado (siempre visible): resumen y botón para desplegar */}
            <div
                role="button"
                tabIndex={0}
                aria-expanded={abierto}
                onClick={() => setAbierto(!abierto)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setAbierto(!abierto)}
                className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-neutral-100/50 dark:hover:bg-neutral-800/40"
            >
                <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
                        <AlertTriangle className="h-4 w-4" />
                    </span>
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Alertas de stock</h3>
                </div>
                <div className="flex items-center gap-2">
                    {alertas.stock_critico > 0 && (
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-400">
                            {alertas.stock_critico} crítico{alertas.stock_critico !== 1 ? 's' : ''}
                        </span>
                    )}
                    {alertas.stock_bajo > 0 && (
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            {alertas.stock_bajo} bajo{alertas.stock_bajo !== 1 ? 's' : ''}
                        </span>
                    )}
                    <ChevronDown className={`h-4 w-4 text-neutral-500 transition-transform ${abierto ? 'rotate-180' : ''}`} />
                </div>
            </div>

            {abierto && (
                <div className="border-t border-sidebar-border/70 dark:border-sidebar-border">
                    {!hayAlertas ? (
                        <div className="flex flex-col items-center gap-1 py-8 text-center">
                            <Package className="h-8 w-8 text-neutral-300 dark:text-neutral-600" />
                            <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300">No hay alertas de stock</p>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Todos los productos tienen stock adecuado</p>
                        </div>
                    ) : error ? (
                        <p className="px-4 py-6 text-center text-xs text-red-600 dark:text-red-400">{error}</p>
                    ) : (
                        <>
                            <div className="max-h-[360px] overflow-auto">
                                <table className="w-full text-xs tabular-nums">
                                    <thead className="sticky top-0 z-10 bg-neutral-100/80 text-[11px] uppercase tracking-wider text-neutral-500 backdrop-blur dark:bg-neutral-900/80 dark:text-neutral-400">
                                        <tr>
                                            <th className="px-4 py-2 text-left font-medium">Producto</th>
                                            <th className="px-4 py-2 text-left font-medium">Almacén</th>
                                            <th className="px-4 py-2 text-right font-medium">Stock</th>
                                            <th className="px-4 py-2 text-right font-medium">Mínimo</th>
                                            <th className="px-4 py-2 text-center font-medium">Estado</th>
                                        </tr>
                                    </thead>
                                    <tbody className={`divide-y divide-neutral-200/60 dark:divide-neutral-800 ${cargando ? 'opacity-50' : ''}`}>
                                        {filas.map((p, idx) => {
                                            const critico = esCritico(p);
                                            return (
                                                <tr key={`${p.producto}-${p.almacen}-${idx}`} className="hover:bg-neutral-100/50 dark:hover:bg-neutral-800/40">
                                                    <td className="px-4 py-2 font-medium text-neutral-900 dark:text-neutral-100">{p.producto}</td>
                                                    <td className="px-4 py-2 text-neutral-500 dark:text-neutral-400">{p.almacen}</td>
                                                    <td className={`px-4 py-2 text-right font-semibold ${critico ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                                        {formatear(p.cantidad_actual)}
                                                    </td>
                                                    <td className="px-4 py-2 text-right text-neutral-500 dark:text-neutral-400">{formatear(p.stock_minimo)}</td>
                                                    <td className="px-4 py-2 text-center">
                                                        <span
                                                            className={`inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                                                critico
                                                                    ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                                                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                                            }`}
                                                        >
                                                            {critico ? 'Crítico' : 'Bajo'}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {totalRegistros > porPagina && (
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sidebar-border/70 px-4 py-2 text-[11px] text-neutral-500 dark:border-sidebar-border dark:text-neutral-400">
                                    <span className="tabular-nums">
                                        {desde}–{hasta} de {totalRegistros}
                                    </span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setPagina((p) => Math.max(1, p - 1))}
                                            disabled={pagina <= 1 || cargando}
                                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-neutral-300 bg-white text-neutral-600 transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                                            aria-label="Página anterior"
                                        >
                                            <ChevronLeft className="h-3.5 w-3.5" />
                                        </button>
                                        <span className="tabular-nums">
                                            Página {pagina} de {totalPaginas}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                                            disabled={pagina >= totalPaginas || cargando}
                                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-neutral-300 bg-white text-neutral-600 transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                                            aria-label="Página siguiente"
                                        >
                                            <ChevronRight className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
