import { Doughnut } from 'react-chartjs-2';
import { ArcElement, Chart as ChartJS, Legend, Tooltip } from 'chart.js';

ChartJS.register(ArcElement, Tooltip, Legend);

interface VentasPorCanalCardProps {
    datos: Record<string, { total: number; monto: number }>;
    loading?: boolean;
    className?: string;
}

// Paleta sobria: el primer color (negro/blanco según tema) es el canal principal
const COLORES = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6'];

const formatearBs = (n: number) =>
    `Bs ${Number(n).toLocaleString('es-BO', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

export function VentasPorCanalCard({ datos, loading = false, className = '' }: VentasPorCanalCardProps) {
    const contenedor = `rounded-lg border border-sidebar-border/70 bg-sidebar p-4 dark:border-sidebar-border ${className}`;
    const titulo = (
        <h3 className="mb-3 text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Ventas por canal
        </h3>
    );

    if (loading) {
        return (
            <div className={contenedor}>
                {titulo}
                <div className="h-44 animate-pulse rounded-md bg-neutral-200 dark:bg-neutral-800" />
            </div>
        );
    }

    // Canales ordenados de mayor a menor monto
    const canales = Object.entries(datos ?? {})
        .map(([nombre, v]) => ({ nombre, monto: Number(v.monto) || 0, total: Number(v.total) || 0 }))
        .sort((a, b) => b.monto - a.monto);
    const montoTotal = canales.reduce((s, c) => s + c.monto, 0);
    const ventasTotal = canales.reduce((s, c) => s + c.total, 0);

    if (canales.length === 0 || montoTotal === 0) {
        return (
            <div className={contenedor}>
                {titulo}
                <p className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">Sin ventas en el periodo</p>
            </div>
        );
    }

    return (
        <div className={contenedor}>
            {titulo}

            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                {/* Dona con el total al centro */}
                <div className="relative h-40 w-40 shrink-0">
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
                            cutout: '72%',
                            plugins: {
                                legend: { display: false },
                                tooltip: {
                                    callbacks: {
                                        label: (ctx) => ` ${ctx.label}: ${formatearBs(Number(ctx.raw))}`,
                                    },
                                },
                            },
                        }}
                    />
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Total</span>
                        <span className="text-sm font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">{formatearBs(montoTotal)}</span>
                        <span className="text-[10px] tabular-nums text-neutral-500 dark:text-neutral-400">{ventasTotal} ventas</span>
                    </div>
                </div>

                {/* Detalle por canal */}
                <ul className="w-full min-w-0 flex-1 divide-y divide-neutral-200/60 dark:divide-neutral-800">
                    {canales.map((c, i) => {
                        const pct = (c.monto / montoTotal) * 100;
                        return (
                            <li key={c.nombre} className="flex items-center justify-between gap-3 py-2">
                                <div className="flex min-w-0 items-center gap-2">
                                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: COLORES[i % COLORES.length] }} />
                                    <span className="truncate text-xs font-medium text-neutral-900 dark:text-neutral-100">{c.nombre}</span>
                                </div>
                                <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
                                    <span className="text-neutral-500 dark:text-neutral-400">{pct.toFixed(1)}%</span>
                                    <span className="font-semibold text-neutral-900 dark:text-neutral-100">{formatearBs(c.monto)}</span>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </div>
    );
}
