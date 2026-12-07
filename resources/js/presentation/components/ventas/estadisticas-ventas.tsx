/**
 * Indicadores del listado de ventas: KPIs (StatTile), métricas del mes y 4 paneles compactos
 * (por estado, productos, clientes y meses). Estilo Enterprise Minimal + Bento + Data-Dense.
 */
import type { EstadisticasVentas } from '@/domain/entities/ventas';
import { cn, formatCurrency } from '@/lib/utils';
import { BentoCard, StatTile } from '@/presentation/components/bento/bento-ui';
import { estadoCompraUI } from '@/presentation/components/compras/estado-compra';
import { BarChart3, CalendarDays, CalendarRange, Crown, Package, Receipt, ShoppingBag, TrendingUp, Users, Wallet, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EstadisticasVentasProps {
    estadisticas: EstadisticasVentas;
}

/** Panel compacto con lista de filas (etiqueta + detalle a la izquierda, cifra a la derecha). */
function Panel({ title, icon, accent, vacio, children }: { title: string; icon: LucideIcon; accent: 'emerald' | 'violet' | 'cyan' | 'blue'; vacio: boolean; children: ReactNode }) {
    return (
        <BentoCard title={title} icon={icon} accent={accent} className="md:col-span-1" bodyClassName="px-3 py-1.5">
            {vacio ? <p className="py-3 text-center text-xs text-muted-foreground">Sin datos</p> : <div className="divide-y">{children}</div>}
        </BentoCard>
    );
}

function Fila({ titulo, detalle, valor, icono }: { titulo: ReactNode; detalle?: ReactNode; valor: ReactNode; icono?: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3 py-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
                {icono}
                <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{titulo}</p>
                    {detalle && <p className="text-[11px] tabular-nums text-muted-foreground">{detalle}</p>}
                </div>
            </div>
            <div className="shrink-0 text-right font-mono text-xs font-semibold tabular-nums">{valor}</div>
        </div>
    );
}

export default function EstadisticasVentasComponent({ estadisticas }: EstadisticasVentasProps) {
    return (
        <div className="space-y-3">
            {/* KPIs */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <StatTile className="md:col-span-1" label="Ventas hoy" value={estadisticas.ventas_hoy.toLocaleString()} icon={Receipt} accent="emerald" />
                <StatTile className="md:col-span-1" label="Monto hoy" value={formatCurrency(estadisticas.monto_hoy)} icon={Wallet} accent="emerald" />
                <StatTile className="md:col-span-1" label="Total ventas" value={estadisticas.total_ventas.toLocaleString()} icon={ShoppingBag} />
                <StatTile className="md:col-span-1" label="Monto total" value={formatCurrency(estadisticas.monto_total)} icon={TrendingUp} />
                <StatTile className="md:col-span-1" label="Promedio por venta" value={formatCurrency(estadisticas.promedio_venta)} icon={BarChart3} accent="orange" />
                <StatTile className="md:col-span-1" label="Clientes activos" value={estadisticas.clientes_activos.toLocaleString()} icon={Users} accent="cyan" />
            </div>

            {/* Métricas del mes en una sola franja */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-xs shadow-xs">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                    <CalendarDays className="h-3.5 w-3.5" /> Este mes
                </span>
                {[
                    { k: 'Ventas', v: estadisticas.ventas_mes.toLocaleString() },
                    { k: 'Monto', v: formatCurrency(estadisticas.monto_mes) },
                    { k: 'Productos vendidos', v: estadisticas.productos_vendidos.toLocaleString() },
                ].map((m) => (
                    <span key={m.k} className="flex items-baseline gap-1.5">
                        <span className="text-muted-foreground">{m.k}</span>
                        <span className="font-mono text-sm font-semibold tabular-nums">{m.v}</span>
                    </span>
                ))}
            </div>

            {/* Paneles de detalle */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Panel title="Ventas por estado" icon={BarChart3} accent="blue" vacio={estadisticas.ventas_por_estado.length === 0}>
                    {estadisticas.ventas_por_estado.map((item) => {
                        const ui = estadoCompraUI(item.estado);
                        const Icono = ui.icon;
                        return (
                            <Fila
                                key={`estado-${item.estado}`}
                                icono={
                                    <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded border', ui.className)}>
                                        <Icono className="h-3 w-3" />
                                    </span>
                                }
                                titulo={item.estado}
                                valor={
                                    <>
                                        {item.cantidad}
                                        <span className="ml-1 font-sans text-[11px] font-normal text-muted-foreground">{item.porcentaje.toFixed(1)}%</span>
                                    </>
                                }
                            />
                        );
                    })}
                </Panel>

                <Panel title="Productos más vendidos" icon={Package} accent="violet" vacio={estadisticas.top_productos.length === 0}>
                    {estadisticas.top_productos.slice(0, 5).map((item) => (
                        <Fila key={`producto-${item.producto}`} titulo={item.producto} detalle={`${item.cantidad_vendida} unidades`} valor={formatCurrency(item.monto_total)} />
                    ))}
                </Panel>

                <Panel title="Mejores clientes" icon={Crown} accent="cyan" vacio={estadisticas.top_clientes.length === 0}>
                    {estadisticas.top_clientes.slice(0, 5).map((item) => (
                        <Fila key={`cliente-${item.cliente}`} titulo={item.cliente} detalle={`${item.total_compras} compras`} valor={formatCurrency(item.monto_total)} />
                    ))}
                </Panel>

                <Panel title="Ventas por mes" icon={CalendarRange} accent="emerald" vacio={estadisticas.ventas_por_mes.length === 0}>
                    {estadisticas.ventas_por_mes.slice(0, 6).map((item) => (
                        <Fila
                            key={`mes-${item.mes}`}
                            titulo={item.mes}
                            detalle={`${item.cantidad} ventas`}
                            valor={<span className="text-emerald-700 dark:text-emerald-400">{formatCurrency(item.monto)}</span>}
                        />
                    ))}
                </Panel>
            </div>
        </div>
    );
}
