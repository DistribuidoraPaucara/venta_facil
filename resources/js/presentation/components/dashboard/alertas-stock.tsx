import { useEffect, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Package, PackageMinus, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BentoCard, KpiStrip, MiniKpi } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';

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

const ESTILO = {
    critico: { label: 'Crítico', bar: 'bg-red-500', border: 'border-l-red-500', text: 'text-red-600 dark:text-red-400', badge: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400' },
    bajo: { label: 'Bajo', bar: 'bg-amber-400', border: 'border-l-amber-400', text: 'text-amber-600 dark:text-amber-400', badge: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400' },
};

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

    const hayAlertas = alertas.stock_bajo > 0 || alertas.stock_critico > 0;
    const totalPaginas = meta?.last_page ?? 1;
    const totalRegistros = meta?.total ?? alertas.stock_bajo;
    const porPagina = meta?.per_page ?? 5;
    const desde = (pagina - 1) * porPagina + 1;
    const hasta = Math.min(pagina * porPagina, totalRegistros);
    // stock_bajo incluye a los críticos (≤ 50% del mínimo)
    const soloBajos = Math.max(0, alertas.stock_bajo - alertas.stock_critico);

    return (
        <BentoCard
            icon={AlertTriangle}
            accent="orange"
            title="Alertas de stock"
            aside={
                hayAlertas && !loading ? (
                    <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
                        {abierto ? 'Ocultar detalle' : 'Ver detalle'}
                        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} />
                    </Button>
                ) : undefined
            }
            className={className}
            bodyClassName="p-0"
        >
            {loading ? (
                <div className="animate-pulse space-y-2 p-3">
                    {[1, 2, 3].map((i) => (
                        <div key={`alert-skeleton-${i}`} className="h-6 rounded bg-muted" />
                    ))}
                </div>
            ) : !hayAlertas ? (
                <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                    <Package className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    Sin alertas: todos los productos están sobre su stock mínimo.
                </div>
            ) : (
                <>
                    <KpiStrip className={cn('sm:grid-cols-3', !abierto && 'border-b-0')}>
                        <MiniKpi icon={TrendingDown} label="Bajo mínimo" value={alertas.stock_bajo} hint="producto × almacén" />
                        <MiniKpi
                            icon={AlertTriangle}
                            label="Críticos (≤ 50%)"
                            value={alertas.stock_critico}
                            tone={alertas.stock_critico ? ESTILO.critico.text : undefined}
                        />
                        <MiniKpi icon={PackageMinus} label="Bajos" value={soloBajos} tone={soloBajos ? ESTILO.bajo.text : undefined} />
                    </KpiStrip>

                    {abierto &&
                        (error ? (
                            <p className="px-4 py-6 text-center text-xs text-red-600 dark:text-red-400">{error}</p>
                        ) : (
                            <>
                                <div className="max-h-[360px] overflow-auto">
                                    <table className="w-full text-xs">
                                        <thead className="sticky top-0 z-10 border-b bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                                            <tr>
                                                <th className="px-3 py-1.5 text-left font-medium">Producto</th>
                                                <th className="px-3 py-1.5 text-left font-medium">Almacén</th>
                                                <th className="px-3 py-1.5 text-left font-medium">Cobertura</th>
                                                <th className="px-3 py-1.5 text-right font-medium">Stock</th>
                                                <th className="px-3 py-1.5 text-right font-medium">Mínimo</th>
                                            </tr>
                                        </thead>
                                        <tbody className={cn('divide-y', cargando && 'opacity-50')}>
                                            {filas.map((p, idx) => {
                                                const e = esCritico(p) ? ESTILO.critico : ESTILO.bajo;
                                                const min = Number(p.stock_minimo) || 0;
                                                const pct = min > 0 ? Math.max(0, Math.min(100, (Number(p.cantidad_actual) / min) * 100)) : 0;
                                                return (
                                                    <tr key={`${p.producto}-${p.almacen}-${idx}`} className="hover:bg-muted/50">
                                                        <td className={cn('border-l-2 px-3 py-1.5 font-medium', e.border)}>{p.producto}</td>
                                                        <td className="px-3 py-1.5 text-muted-foreground">{p.almacen}</td>
                                                        <td className="px-3 py-1.5">
                                                            <div className="flex items-center gap-2">
                                                                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                                                                    <div className={cn('h-full rounded-full', e.bar)} style={{ width: `${pct}%` }} />
                                                                </div>
                                                                <span className={cn('inline-flex items-center rounded border px-1.5 py-px font-mono text-[10px] font-medium tabular-nums', e.badge)}>
                                                                    {e.label} · {Math.round(pct)}%
                                                                </span>
                                                            </div>
                                                        </td>
                                                        <td className={cn('px-3 py-1.5 text-right font-mono font-semibold tabular-nums', e.text)}>{formatear(p.cantidad_actual)}</td>
                                                        <td className="px-3 py-1.5 text-right font-mono tabular-nums text-muted-foreground">{formatear(p.stock_minimo)}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                                    <span className="font-mono tabular-nums">
                                        {desde}–{hasta} de {totalRegistros}
                                    </span>
                                    {totalRegistros > porPagina ? (
                                        <div className="flex items-center gap-1">
                                            <Button
                                                variant="outline"
                                                size="icon"
                                                className="h-6 w-6"
                                                onClick={() => setPagina((p) => Math.max(1, p - 1))}
                                                disabled={pagina <= 1 || cargando}
                                                aria-label="Página anterior"
                                            >
                                                <ChevronLeft className="h-3.5 w-3.5" />
                                            </Button>
                                            <span className="px-1 font-mono tabular-nums">
                                                {pagina}/{totalPaginas}
                                            </span>
                                            <Button
                                                variant="outline"
                                                size="icon"
                                                className="h-6 w-6"
                                                onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                                                disabled={pagina >= totalPaginas || cargando}
                                                aria-label="Página siguiente"
                                            >
                                                <ChevronRight className="h-3.5 w-3.5" />
                                            </Button>
                                        </div>
                                    ) : null}
                                    <a href="/inventario/stock-bajo" className="inline-flex items-center gap-0.5 font-medium text-blue-600 hover:underline dark:text-blue-400">
                                        Ver stock bajo
                                        <ExternalLink className="h-3 w-3" />
                                    </a>
                                </div>
                            </>
                        ))}
                </>
            )}
        </BentoCard>
    );
}
