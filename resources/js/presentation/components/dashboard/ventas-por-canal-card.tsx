/**
 * Ventas por canal del período.
 * Estilo: Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 * Tipografía +2px, igual que "Productos más vendidos" (comparten fila en el dashboard).
 */
import { Doughnut } from 'react-chartjs-2';
import { ArcElement, Chart as ChartJS, Legend, Tooltip } from 'chart.js';
import { Coins, PieChart, Receipt, Store } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BentoCard, KpiStrip, MiniKpi } from '@/presentation/components/bento/bento-ui';

ChartJS.register(ArcElement, Tooltip, Legend);

interface VentasPorCanalCardProps {
    datos: Record<string, { total: number; monto: number }>;
    loading?: boolean;
    className?: string;
}

// Colores de identidad por canal (no de estado); siempre acompañados del nombre
const COLORES = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6'];

const formatBs = (n: number) => `Bs. ${Number(n).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function VentasPorCanalCard({ datos, loading = false, className = '' }: VentasPorCanalCardProps) {
    // Canales ordenados de mayor a menor monto
    const canales = Object.entries(datos ?? {})
        .map(([nombre, v]) => ({ nombre, monto: Number(v.monto) || 0, total: Number(v.total) || 0 }))
        .sort((a, b) => b.monto - a.monto);
    const montoTotal = canales.reduce((s, c) => s + c.monto, 0);
    const ventasTotal = canales.reduce((s, c) => s + c.total, 0);
    const vacio = canales.length === 0 || montoTotal === 0;

    return (
        <BentoCard
            icon={PieChart}
            accent="violet"
            title={<span className="text-base">Ventas por canal</span>}
            // BentoCard trae md:col-span-6; aquí vive en una grilla de 2 columnas
            className={cn('md:col-span-1', className)}
            bodyClassName="p-0"
        >
            {loading ? (
                <div className="flex animate-pulse items-center gap-4 p-3">
                    <div className="h-32 w-32 shrink-0 rounded-full bg-muted" />
                    <div className="flex-1 space-y-2">
                        {[1, 2, 3].map((i) => (
                            <div key={`canal-skeleton-${i}`} className="h-7 rounded bg-muted" />
                        ))}
                    </div>
                </div>
            ) : vacio ? (
                <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                    <Store className="h-4 w-4" />
                    Sin ventas en el período.
                </div>
            ) : (
                <>
                    <KpiStrip className="sm:grid-cols-3">
                        <MiniKpi size="md" icon={Coins} label="Monto total" value={formatBs(montoTotal)} tone="text-violet-700 dark:text-violet-400" />
                        <MiniKpi size="md" icon={Receipt} label="Ventas" value={ventasTotal.toLocaleString('es-BO')} hint={`${canales.length} canal${canales.length !== 1 ? 'es' : ''}`} />
                        <MiniKpi size="md" icon={Store} label="Venta promedio" value={ventasTotal > 0 ? formatBs(montoTotal / ventasTotal) : '—'} />
                    </KpiStrip>

                    <div className="flex flex-col items-center gap-3 p-3 sm:flex-row sm:items-start">
                        {/* Dona: proporción del monto por canal */}
                        <div className="relative h-32 w-32 shrink-0">
                            <Doughnut
                                data={{
                                    labels: canales.map((c) => c.nombre),
                                    datasets: [
                                        {
                                            data: canales.map((c) => c.monto),
                                            backgroundColor: canales.map((_, i) => COLORES[i % COLORES.length]),
                                            borderWidth: 0,
                                        },
                                    ],
                                }}
                                options={{
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    cutout: '74%',
                                    plugins: {
                                        legend: { display: false },
                                        tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatBs(Number(ctx.raw))}` } },
                                    },
                                }}
                            />
                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                                <span className="font-mono text-lg font-semibold tabular-nums leading-none">{canales.length}</span>
                                <span className="text-xs text-muted-foreground">canal{canales.length !== 1 ? 'es' : ''}</span>
                            </div>
                        </div>

                        {/* Detalle por canal */}
                        <table className="w-full min-w-0 flex-1 text-sm">
                            <thead className="border-b text-[13px] uppercase tracking-wide text-muted-foreground">
                                <tr>
                                    <th className="py-1 pr-2 text-left font-medium">Canal</th>
                                    <th className="px-2 py-1 text-right font-medium">Ventas</th>
                                    <th className="px-2 py-1 text-right font-medium">Monto</th>
                                    <th className="py-1 pl-2 text-right font-medium">%</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {canales.map((c, i) => {
                                    const pct = (c.monto / montoTotal) * 100;
                                    const color = COLORES[i % COLORES.length];
                                    return (
                                        <tr key={c.nombre} className="hover:bg-muted/50">
                                            <td className="max-w-0 py-1.5 pr-2">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                                                    <span className="truncate font-medium" title={c.nombre}>
                                                        {c.nombre}
                                                    </span>
                                                </div>
                                                <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                                                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                                                </div>
                                            </td>
                                            <td className="px-2 py-1.5 text-right font-mono tabular-nums">{c.total.toLocaleString('es-BO')}</td>
                                            <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono font-semibold tabular-nums">{formatBs(c.monto)}</td>
                                            <td className="py-1.5 pl-2 text-right font-mono text-[13px] tabular-nums text-muted-foreground">{pct.toFixed(1)}%</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </BentoCard>
    );
}
