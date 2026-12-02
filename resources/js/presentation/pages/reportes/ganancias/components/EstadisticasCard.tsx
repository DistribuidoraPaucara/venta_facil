import type { GananciasEstadisticas } from '@/domain/entities/reportes';
import { formatCurrency } from '@/lib/reportes.utils';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { AlertTriangle, Coins, Percent, Receipt, TrendingDown, TrendingUp, Wallet } from 'lucide-react';

interface EstadisticasCardProps {
    estadisticas: GananciasEstadisticas;
    onVerSinCosto?: () => void;
}

/**
 * Resumen del reporte de ganancias (Bento + Data-Dense).
 * La ganancia y el margen se calculan solo con las ventas que tienen costo.
 */
export function EstadisticasCard({ estadisticas: e, onVerSinCosto }: EstadisticasCardProps) {
    const porcentajeSinCosto = e.ingresos_totales > 0 ? (e.ingresos_sin_costo / e.ingresos_totales) * 100 : 0;
    const perdida = e.ganancia_total < 0;

    return (
        <div className="flex flex-col gap-3">
            {e.ingresos_sin_costo > 0 && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                        <strong>{formatCurrency(e.ingresos_sin_costo)}</strong> vendidos ({porcentajeSinCosto.toFixed(1)}% del total) son de{' '}
                        <strong>{e.productos_sin_costo}</strong> producto{e.productos_sin_costo !== 1 ? 's' : ''} sin precio de costo para la fecha o unidad de la
                        venta. <strong>No se suman a la ganancia.</strong>
                    </span>
                    {onVerSinCosto && (
                        <button type="button" onClick={onVerSinCosto} className="font-medium underline underline-offset-2">
                            Ver productos sin costo
                        </button>
                    )}
                </div>
            )}

            <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-12">
                <StatTile label="Total vendido" value={formatCurrency(e.ingresos_totales)} hint={`${e.productos_vendidos} productos`} icon={Receipt} className="md:col-span-2" />
                <StatTile label="Vendido con costo" value={formatCurrency(e.ingresos_con_costo)} icon={Wallet} className="md:col-span-2" />
                <StatTile label="Costo de lo vendido" value={formatCurrency(e.costos_totales)} icon={Coins} className="md:col-span-2" />
                <StatTile
                    label="Ganancia"
                    value={<span className={perdida ? 'text-red-700 dark:text-red-400' : 'text-green-700 dark:text-green-400'}>{formatCurrency(e.ganancia_total)}</span>}
                    hint={perdida ? 'Pérdida en el período' : undefined}
                    icon={perdida ? TrendingDown : TrendingUp}
                    className="md:col-span-2"
                />
                <StatTile label="Margen" value={e.margen === null ? '—' : `${e.margen.toFixed(1)}%`} hint="Ganancia ÷ vendido con costo" icon={Percent} className="md:col-span-2" />
                <StatTile
                    label="Con pérdida"
                    value={<span className={e.productos_con_perdida > 0 ? 'text-red-700 dark:text-red-400' : undefined}>{e.productos_con_perdida}</span>}
                    hint="Productos"
                    icon={TrendingDown}
                    className="md:col-span-2"
                />
            </BentoGrid>
        </div>
    );
}
