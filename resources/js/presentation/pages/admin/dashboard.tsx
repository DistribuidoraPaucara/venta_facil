/**
 * Dashboard Administrativo
 * Resumen completo del sistema con todas las métricas
 */

import AppLayout from '@/layouts/app-layout';
import { type BreadcrumbItem } from '@/types';
import { Head, router } from '@inertiajs/react';
import { useState } from 'react';
import {
    DollarSign,
    ShoppingCart,
    Package,
    Wallet,
    Users,
    FileText,
    Activity
} from 'lucide-react';

import { MetricCard } from '@/presentation/components/dashboard/metric-card';
import { GraficoVentasCard } from '@/presentation/components/dashboard/grafico-ventas-card';
import { VentasPorCanalCard } from '@/presentation/components/dashboard/ventas-por-canal-card';
import { AlertasStock } from '@/presentation/components/dashboard/alertas-stock';
import { ProductosMasVendidos } from '@/presentation/components/dashboard/productos-mas-vendidos';
import { PeriodSelector } from '@/presentation/components/dashboard/period-selector';
import { AlertCircle, ChevronDown, Clock, ExternalLink, TrendingDown } from 'lucide-react';
import CalendarioVencimientos, { type CuentaCalendario, type LoteCalendario } from '@/presentation/pages/compras/lotes-vencimientos/components/calendario-vencimientos';
import { cn } from '@/lib/utils';
import { BentoCard, KpiStrip, MiniKpi } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';

const formatBs = (monto: number) =>
    `Bs. ${monto.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Tramos de antigüedad de cuentas vencidas (color = urgencia, siempre con texto). */
const TRAMOS = [
    { label: '1–15 días', max: 15, text: 'text-amber-600 dark:text-amber-400', dot: 'bg-amber-400', border: 'border-l-amber-400', badge: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400' },
    { label: '16–30 días', max: 30, text: 'text-orange-600 dark:text-orange-400', dot: 'bg-orange-500', border: 'border-l-orange-500', badge: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-400' },
    { label: '+30 días', max: Infinity, text: 'text-red-600 dark:text-red-400', dot: 'bg-red-500', border: 'border-l-red-500', badge: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400' },
] as const;
const tramoDe = (dias: number) => TRAMOS.find((t) => dias <= t.max) ?? TRAMOS[TRAMOS.length - 1];

interface AdminDashboardProps {
    metricas: {
        ventas: {
            total: number;
            cantidad: number;
            promedio: number;
            cambio_porcentual: number;
        };
        compras: {
            total: number;
            cantidad: number;
            promedio: number;
            cambio_porcentual: number;
        };
        inventario: {
            total_productos: number;
            stock_total: number;
            valor_inventario: number;
            productos_sin_stock: number;
        };
        caja: {
            ingresos: number;
            egresos: number;
            saldo: number;
            total_movimientos: number;
        };
        clientes: {
            total: number;
            nuevos: number;
            activos: number;
            con_credito: number;
        };
        proformas: {
            total: number;
            aprobadas: number;
            pendientes: number;
            tasa_aprobacion: number;
        };
    };
    graficoVentas: {
        labels: string[];
        datasets: Array<{
            label: string;
            data: number[];
            backgroundColor: string;
            borderColor: string;
            tension?: number;
            yAxisID?: string;
        }>;
    };
    productosMasVendidos: Array<{
        nombre: string;
        total_vendido: number;
        ingresos_total: number;
    }>;
    alertasStock: {
        stock_bajo: number;
        stock_critico: number;
        productos_afectados: Array<{
            producto: string;
            almacen: string;
            cantidad_actual: number;
            stock_minimo: number;
        }>;
    };
    ventasPorCanal: Record<string, {
        total: number;
        monto: number;
    }>;
    cuentasVencidas?: Array<{
        id: number;
        cliente_nombre: string;
        saldo_pendiente: number;
        dias_vencido: number;
        fecha_vencimiento: string;
        referencia_documento: string;
        estado: string;
    }>;
    totalCuentasVencidas?: number;
    totalMontoVencido?: number;
    calendario?: LoteCalendario[];
    cuentasCalendario?: CuentaCalendario[];
    mesCalendario?: string;
    periodo: string;
    titulo: string;
    descripcion: string;
    ruta?: string;
    breadcrumbs?: BreadcrumbItem[];
}

const defaultBreadcrumbs: BreadcrumbItem[] = [
    {
        title: 'Admin',
        href: '/admin/dashboard',
    },
    {
        title: 'Dashboard',
        href: '/admin/dashboard',
    },
];

export default function AdminDashboard({
    metricas,
    graficoVentas,
    productosMasVendidos,
    alertasStock,
    ventasPorCanal,
    cuentasVencidas = [],
    totalCuentasVencidas = 0,
    totalMontoVencido = 0,
    calendario = [],
    cuentasCalendario = [],
    mesCalendario = new Date().toISOString().slice(0, 7),
    periodo: initialPeriodo = 'mes_actual',
    titulo = 'Dashboard Administrativo',
    descripcion = 'Resumen completo del sistema',
    ruta = '/admin/dashboard',
    breadcrumbs = defaultBreadcrumbs,
}: AdminDashboardProps) {
    const [periodo, setPeriodo] = useState(initialPeriodo);
    const [loading, setLoading] = useState(false);

    const defaultMetricas = {
        ventas: { total: 0, cantidad: 0, promedio: 0, cambio_porcentual: 0 },
        compras: { total: 0, cantidad: 0, promedio: 0, cambio_porcentual: 0 },
        inventario: { total_productos: 0, stock_total: 0, valor_inventario: 0, productos_sin_stock: 0 },
        caja: { ingresos: 0, egresos: 0, saldo: 0, total_movimientos: 0 },
        clientes: { total: 0, nuevos: 0, activos: 0, con_credito: 0 },
        proformas: { total: 0, aprobadas: 0, pendientes: 0, tasa_aprobacion: 0 },
    };

    const safeMetricas = {
        ...defaultMetricas,
        ventas: { ...defaultMetricas.ventas, ...metricas.ventas },
        compras: { ...defaultMetricas.compras, ...metricas.compras },
        inventario: { ...defaultMetricas.inventario, ...metricas.inventario },
        caja: { ...defaultMetricas.caja, ...metricas.caja },
        clientes: { ...defaultMetricas.clientes, ...metricas.clientes },
        proformas: { ...defaultMetricas.proformas, ...metricas.proformas },
    };

    const safeGraficoVentas = graficoVentas || { labels: [], datasets: [] };
    const safeProductosMasVendidos = productosMasVendidos || [];
    const safeAlertasStock = alertasStock || { stock_bajo: 0, stock_critico: 0, productos_afectados: [] };
    const safeVentasPorCanal = ventasPorCanal || {};

    const handlePeriodChange = (newPeriod: string) => {
        setPeriodo(newPeriod);
        setLoading(true);

        router.get(ruta, { periodo: newPeriod, mes: mesCalendario }, {
            preserveScroll: true,
            onFinish: () => setLoading(false),
        });
    };

    const ventasPorCanalData = {
        labels: Object.keys(safeVentasPorCanal),
        datasets: [{
            data: Object.values(safeVentasPorCanal).map((canal: { total: number; monto: number }) => canal.monto),
            backgroundColor: [
                'rgba(59, 130, 246, 0.8)',
                'rgba(16, 185, 129, 0.8)',
                'rgba(245, 158, 11, 0.8)',
                'rgba(239, 68, 68, 0.8)',
                'rgba(139, 92, 246, 0.8)',
            ],
            borderWidth: 0,
        }],
    };

    const [cuentasAbiertas, setCuentasAbiertas] = useState(false);

    // Antigüedad de las cuentas vencidas recibidas (el backend puede enviar solo una parte)
    const listaParcial = cuentasVencidas.length < totalCuentasVencidas;
    const antiguedad = Object.fromEntries(TRAMOS.map((t) => [t.label, { cantidad: 0, monto: 0 }])) as Record<string, { cantidad: number; monto: number }>;
    cuentasVencidas.forEach((c) => {
        const a = antiguedad[tramoDe(c.dias_vencido).label];
        a.cantidad++;
        a.monto += Number(c.saldo_pendiente) || 0;
    });

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={titulo} />

            <div className="flex h-full flex-1 flex-col gap-6 overflow-x-auto p-6">
                {/* Header */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                            {titulo}
                        </h1>
                        <p className="text-neutral-600 dark:text-neutral-400">
                            {descripcion}
                        </p>
                    </div>
                    <PeriodSelector
                        value={periodo}
                        onChange={handlePeriodChange}
                    />
                </div>

                {/* Calendario de vencimientos de lotes */}
                <CalendarioVencimientos
                    lotes={calendario}
                    cuentas={cuentasCalendario}
                    mes={mesCalendario}
                    ruta={ruta}
                    filtros={{ periodo }}
                />

                {/* Cuentas por Cobrar Vencidas (tabla densa) */}
                {totalCuentasVencidas > 0 && (
                    <BentoCard
                        icon={AlertCircle}
                        accent="red"
                        title="Cuentas por cobrar vencidas"
                        aside={
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 px-2 text-xs"
                                aria-expanded={cuentasAbiertas}
                                onClick={() => setCuentasAbiertas(!cuentasAbiertas)}
                            >
                                {cuentasAbiertas ? 'Ocultar detalle' : 'Ver detalle'}
                                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', cuentasAbiertas && 'rotate-180')} />
                            </Button>
                        }
                        bodyClassName="p-0"
                    >
                        <KpiStrip className={cn('sm:grid-cols-5', !cuentasAbiertas && 'border-b-0')}>
                            <MiniKpi icon={Wallet} label="Monto vencido" value={formatBs(totalMontoVencido)} tone="text-red-600 dark:text-red-400" />
                            <MiniKpi icon={FileText} label="Cuentas vencidas" value={totalCuentasVencidas} hint={`saldo prom. ${formatBs(totalMontoVencido / totalCuentasVencidas)}`} />
                            {TRAMOS.map((t) => (
                                <MiniKpi
                                    key={t.label}
                                    icon={Clock}
                                    label={t.label}
                                    value={formatBs(antiguedad[t.label].monto)}
                                    hint={`${antiguedad[t.label].cantidad} cuenta${antiguedad[t.label].cantidad !== 1 ? 's' : ''}${listaParcial ? ' (de las mostradas)' : ''}`}
                                    tone={antiguedad[t.label].cantidad ? t.text : undefined}
                                />
                            ))}
                        </KpiStrip>

                        {cuentasAbiertas && (
                            <>
                                <div className="max-h-[360px] overflow-auto">
                                    <table className="w-full text-xs">
                                        <thead className="sticky top-0 z-10 border-b bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                                            <tr>
                                                <th className="px-3 py-1.5 text-left font-medium">Cliente</th>
                                                <th className="px-3 py-1.5 text-left font-medium">Referencia</th>
                                                <th className="px-3 py-1.5 text-left font-medium">Vencimiento</th>
                                                <th className="px-3 py-1.5 text-left font-medium">Antigüedad</th>
                                                <th className="px-3 py-1.5 text-right font-medium">Saldo</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {cuentasVencidas.map((cuenta) => {
                                                const t = tramoDe(cuenta.dias_vencido);
                                                return (
                                                    <tr key={cuenta.id} className="hover:bg-muted/50">
                                                        <td className={cn('border-l-2 px-3 py-1.5 font-medium', t.border)}>{cuenta.cliente_nombre}</td>
                                                        <td className="px-3 py-1.5">
                                                            <a
                                                                href={`/ventas/cuentas-por-cobrar/${cuenta.id}/show`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                title="Ver cuenta por cobrar (nueva pestaña)"
                                                                className="inline-flex items-center gap-0.5 font-mono text-blue-600 hover:underline dark:text-blue-400"
                                                            >
                                                                {cuenta.referencia_documento || `#${cuenta.id}`}
                                                                <ExternalLink className="h-3 w-3" />
                                                            </a>
                                                        </td>
                                                        <td className="px-3 py-1.5 font-mono tabular-nums text-muted-foreground">{cuenta.fecha_vencimiento}</td>
                                                        <td className="px-3 py-1.5">
                                                            <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-px font-mono text-[10px] font-medium tabular-nums', t.badge)}>
                                                                <span className={cn('h-1.5 w-1.5 rounded-full', t.dot)} />
                                                                {cuenta.dias_vencido} d
                                                            </span>
                                                        </td>
                                                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatBs(cuenta.saldo_pendiente)}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                <div className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                                    <span>
                                        Mostrando <span className="font-mono tabular-nums">{cuentasVencidas.length}</span> de{' '}
                                        <span className="font-mono tabular-nums">{totalCuentasVencidas}</span>
                                    </span>
                                    <a href="/ventas/cuentas-por-cobrar" className="inline-flex items-center gap-0.5 font-medium text-blue-600 hover:underline dark:text-blue-400">
                                        Ver todas en Cuentas por cobrar
                                        <ExternalLink className="h-3 w-3" />
                                    </a>
                                </div>
                            </>
                        )}
                    </BentoCard>
                )}

                {/* Gráficos y datos detallados */}
                <div className="grid gap-4 lg:grid-cols-2">
                    {/* Gráfico de ventas */}
                    <GraficoVentasCard
                        data={safeGraficoVentas}
                        loading={loading}
                        className="lg:col-span-2"
                    />

                    {/* Ventas por canal */}
                    <VentasPorCanalCard datos={safeVentasPorCanal} loading={loading} />

                    {/* Productos más vendidos */}
                    <ProductosMasVendidos
                        productos={safeProductosMasVendidos}
                        loading={loading}
                    />
                </div>

                {/* Alertas de stock */}
                <AlertasStock
                    alertas={safeAlertasStock}
                    loading={loading}
                />

                

            </div>
        </AppLayout>
    );
}
