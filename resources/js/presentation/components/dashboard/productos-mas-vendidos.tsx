/**
 * Productos más vendidos del período.
 * Estilo: Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 * Tipografía +2px respecto al resto de tarjetas densas (pedido del usuario).
 */
import { ChevronDown, Coins, Crown, Package, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { BentoCard, KpiStrip, MiniKpi } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';

interface ProductosMasVendidosProps {
    productos: Array<{
        nombre: string;
        total_vendido: number;
        ingresos_total: number;
    }>;
    loading?: boolean;
    className?: string;
}

const VISIBLES = 5;

const formatBs = (monto: number) =>
    `Bs. ${monto.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatCant = (n: number) => n.toLocaleString('es-BO', { maximumFractionDigits: 2 });

export function ProductosMasVendidos({ productos, loading = false, className = '' }: ProductosMasVendidosProps) {
    const [mostrarTodos, setMostrarTodos] = useState(false);

    const lista = (productos ?? []).map((p) => ({ ...p, total_vendido: Number(p.total_vendido) || 0, ingresos_total: Number(p.ingresos_total) || 0 }));
    const totalIngresos = lista.reduce((s, p) => s + p.ingresos_total, 0);
    const totalUnidades = lista.reduce((s, p) => s + p.total_vendido, 0);
    const maxVendido = Math.max(0, ...lista.map((p) => p.total_vendido));
    const visibles = mostrarTodos ? lista : lista.slice(0, VISIBLES);
    const lider = lista[0];

    return (
        <BentoCard
            icon={TrendingUp}
            accent="emerald"
            title={<span className="text-base">Productos más vendidos</span>}
            // BentoCard trae md:col-span-6; aquí vive en grillas de 2–3 columnas
            className={cn('md:col-span-1', className)}
            bodyClassName="p-0"
        >
            {loading ? (
                <div className="animate-pulse space-y-2 p-3">
                    {[1, 2, 3, 4, 5].map((i) => (
                        <div key={`product-skeleton-${i}`} className="h-7 rounded bg-muted" />
                    ))}
                </div>
            ) : lista.length === 0 ? (
                <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                    <Package className="h-4 w-4" />
                    Sin ventas en el período: los productos más vendidos aparecerán aquí.
                </div>
            ) : (
                <>
                    <KpiStrip className="sm:grid-cols-3">
                        <MiniKpi size="md" icon={Coins} label="Ingresos" value={formatBs(totalIngresos)} tone="text-emerald-700 dark:text-emerald-400" />
                        <MiniKpi size="md" icon={Package} label="Unidades" value={formatCant(totalUnidades)} hint={`${lista.length} producto${lista.length !== 1 ? 's' : ''}`} />
                        <MiniKpi
                            size="md"
                            icon={Crown}
                            label="Líder"
                            value={totalIngresos > 0 ? `${Math.round((lider.ingresos_total / totalIngresos) * 100)}%` : '—'}
                            hint={lider.nombre}
                        />
                    </KpiStrip>

                    <table className="w-full text-sm">
                        <thead className="border-b bg-muted/60 text-[13px] uppercase tracking-wide text-muted-foreground">
                            <tr>
                                <th className="w-8 px-3 py-1.5 text-right font-medium">#</th>
                                <th className="px-3 py-1.5 text-left font-medium">Producto</th>
                                <th className="px-3 py-1.5 text-right font-medium">Unid.</th>
                                <th className="px-3 py-1.5 text-right font-medium">Ingresos</th>
                                <th className="hidden px-3 py-1.5 text-right font-medium sm:table-cell">%</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {visibles.map((p, index) => {
                                const pctUnidades = maxVendido > 0 ? (p.total_vendido / maxVendido) * 100 : 0;
                                const pctIngresos = totalIngresos > 0 ? (p.ingresos_total / totalIngresos) * 100 : 0;
                                return (
                                    <tr key={`${p.nombre}-${index}`} className="hover:bg-muted/50">
                                        <td className="px-3 py-1.5 text-right font-mono text-[13px] tabular-nums text-muted-foreground">{index + 1}</td>
                                        <td className="max-w-0 px-3 py-1.5">
                                            <div className="truncate font-medium" title={p.nombre}>
                                                {p.nombre}
                                            </div>
                                            <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                                                <div
                                                    className={cn('h-full rounded-full transition-all duration-500', index === 0 ? 'bg-emerald-500' : 'bg-foreground/60')}
                                                    style={{ width: `${pctUnidades}%` }}
                                                />
                                            </div>
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatCant(p.total_vendido)}</td>
                                        <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatBs(p.ingresos_total)}</td>
                                        <td className="hidden px-3 py-1.5 text-right font-mono text-[13px] tabular-nums text-muted-foreground sm:table-cell">
                                            {pctIngresos.toFixed(1)}%
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>

                    {lista.length > VISIBLES && (
                        <div className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-[13px] text-muted-foreground">
                            <span className="font-mono tabular-nums">
                                {visibles.length} de {lista.length}
                            </span>
                            <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[13px]" onClick={() => setMostrarTodos(!mostrarTodos)}>
                                {mostrarTodos ? 'Ver menos' : `Ver más (${lista.length - VISIBLES})`}
                                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', mostrarTodos && 'rotate-180')} />
                            </Button>
                        </div>
                    )}
                </>
            )}
        </BentoCard>
    );
}
