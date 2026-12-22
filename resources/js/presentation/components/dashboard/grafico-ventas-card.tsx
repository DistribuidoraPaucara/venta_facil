/**
 * Evolución de ventas por día (monto en barras + cantidad en línea, dos ejes).
 * Estilo: Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 * Tipografía +2px, igual que las tarjetas con las que comparte grilla.
 *
 * Espera el formato de DashboardService::getGraficoVentas():
 *   datasets[0] = monto por día (Bs), datasets[1] = cantidad de ventas por día.
 */
import { Chart } from 'react-chartjs-2';
import { BarController, BarElement, CategoryScale, Chart as ChartJS, LinearScale, LineController, LineElement, PointElement, Tooltip } from 'chart.js';
import { CalendarCheck, Coins, LineChart, Receipt, Store } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BentoCard, KpiStrip, MiniKpi } from '@/presentation/components/bento/bento-ui';

ChartJS.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip);

interface GraficoVentasCardProps {
    data: {
        labels: string[];
        datasets: Array<{ label: string; data: number[] }>;
    };
    loading?: boolean;
    className?: string;
    height?: number;
}

const COLOR_MONTO = '#3b82f6'; // blue-500
const COLOR_CANTIDAD = '#10b981'; // emerald-500
const GRIS = 'rgb(115 115 115)';
const GRILLA = 'rgba(115, 115, 115, 0.12)';

const formatBs = (n: number) => `Bs. ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatBsCorto = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('es-BO', { maximumFractionDigits: 1 })} M` : n >= 1_000 ? `${(n / 1_000).toLocaleString('es-BO', { maximumFractionDigits: 1 })} k` : n.toLocaleString('es-BO');

/** Leyenda propia: punto/raya + texto (no depende solo del color). */
function Serie({ color, label, linea }: { color: string; label: string; linea?: boolean }) {
    return (
        <span className="flex items-center gap-1.5">
            <span className={cn('shrink-0', linea ? 'h-0.5 w-3 rounded-full' : 'h-2.5 w-2.5 rounded-sm')} style={{ backgroundColor: color }} />
            {label}
        </span>
    );
}

export function GraficoVentasCard({ data, loading = false, className = '', height = 260 }: GraficoVentasCardProps) {
    const labels = data?.labels ?? [];
    const montos = (data?.datasets?.[0]?.data ?? []).map((v) => Number(v) || 0);
    const cantidades = (data?.datasets?.[1]?.data ?? []).map((v) => Number(v) || 0);

    const montoTotal = montos.reduce((s, v) => s + v, 0);
    const ventasTotal = cantidades.reduce((s, v) => s + v, 0);
    const idxMejor = montos.length ? montos.indexOf(Math.max(...montos)) : -1;
    const vacio = labels.length === 0 || montoTotal === 0;

    return (
        <BentoCard
            icon={LineChart}
            accent="blue"
            title={<span className="text-base">Evolución de ventas</span>}
            aside={
                !loading && !vacio ? (
                    <div className="hidden items-center gap-3 text-[13px] text-muted-foreground sm:flex">
                        <Serie color={COLOR_MONTO} label="Monto (Bs.)" />
                        <Serie color={COLOR_CANTIDAD} label="N.º de ventas" linea />
                    </div>
                ) : undefined
            }
            // BentoCard trae md:col-span-6; aquí vive en grillas de 2 columnas (el caller decide el span)
            className={cn('md:col-span-1', className)}
            bodyClassName="p-0"
        >
            {loading ? (
                <div className="animate-pulse p-3">
                    <div className="rounded-md bg-muted" style={{ height }} />
                </div>
            ) : vacio ? (
                <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                    <Store className="h-4 w-4" />
                    Sin ventas aprobadas en el período.
                </div>
            ) : (
                <>
                    <KpiStrip className="sm:grid-cols-4">
                        <MiniKpi size="md" icon={Coins} label="Monto del período" value={formatBs(montoTotal)} tone="text-blue-700 dark:text-blue-400" />
                        <MiniKpi
                            size="md"
                            icon={Receipt}
                            label="Ventas"
                            value={ventasTotal.toLocaleString('es-BO')}
                            hint={`${labels.length} día${labels.length !== 1 ? 's' : ''} con ventas`}
                            tone="text-emerald-700 dark:text-emerald-400"
                        />
                        <MiniKpi size="md" icon={Store} label="Venta promedio" value={ventasTotal > 0 ? formatBs(montoTotal / ventasTotal) : '—'} />
                        <MiniKpi
                            size="md"
                            icon={CalendarCheck}
                            label="Mejor día"
                            value={idxMejor >= 0 ? labels[idxMejor] : '—'}
                            hint={idxMejor >= 0 ? `${formatBs(montos[idxMejor])} · ${cantidades[idxMejor] ?? 0} ventas` : undefined}
                        />
                    </KpiStrip>

                    <div className="px-3 pb-2 pt-3" style={{ height }}>
                        <Chart
                            type="bar"
                            data={{
                                labels,
                                datasets: [
                                    {
                                        type: 'line' as const,
                                        label: 'N.º de ventas',
                                        data: cantidades,
                                        yAxisID: 'y1',
                                        borderColor: COLOR_CANTIDAD,
                                        backgroundColor: COLOR_CANTIDAD,
                                        borderWidth: 2,
                                        pointRadius: labels.length > 20 ? 0 : 2.5,
                                        pointHoverRadius: 4,
                                        tension: 0.3,
                                        order: 0,
                                    },
                                    {
                                        type: 'bar' as const,
                                        label: 'Monto (Bs.)',
                                        data: montos,
                                        yAxisID: 'y',
                                        backgroundColor: montos.map((_, i) => (i === idxMejor ? COLOR_MONTO : 'rgba(59, 130, 246, 0.45)')),
                                        borderRadius: 3,
                                        maxBarThickness: 28,
                                        order: 1,
                                    },
                                ],
                            }}
                            options={{
                                responsive: true,
                                maintainAspectRatio: false,
                                interaction: { mode: 'index', intersect: false },
                                plugins: {
                                    legend: { display: false },
                                    tooltip: {
                                        titleFont: { size: 13 },
                                        bodyFont: { size: 13, family: 'ui-monospace, monospace' },
                                        callbacks: {
                                            label: (ctx) =>
                                                ctx.dataset.yAxisID === 'y1' ? ` ${ctx.raw} ventas` : ` ${formatBs(Number(ctx.raw))}`,
                                        },
                                    },
                                },
                                scales: {
                                    x: {
                                        grid: { display: false },
                                        ticks: { color: GRIS, font: { size: 12 }, maxRotation: 0, autoSkipPadding: 8 },
                                    },
                                    y: {
                                        position: 'left',
                                        beginAtZero: true,
                                        grid: { color: GRILLA },
                                        border: { display: false },
                                        ticks: { color: GRIS, font: { size: 12 }, callback: (v) => formatBsCorto(Number(v)) },
                                    },
                                    y1: {
                                        position: 'right',
                                        beginAtZero: true,
                                        grid: { display: false },
                                        border: { display: false },
                                        ticks: { color: GRIS, font: { size: 12 }, precision: 0 },
                                    },
                                },
                            }}
                        />
                    </div>

                    {/* Leyenda en móvil (en escritorio va en el encabezado) */}
                    <div className="flex items-center gap-3 border-t px-3 py-1.5 text-[13px] text-muted-foreground sm:hidden">
                        <Serie color={COLOR_MONTO} label="Monto (Bs.)" />
                        <Serie color={COLOR_CANTIDAD} label="N.º de ventas" linea />
                    </div>
                </>
            )}
        </BentoCard>
    );
}
