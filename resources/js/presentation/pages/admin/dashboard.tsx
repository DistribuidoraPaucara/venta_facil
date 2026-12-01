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
import { ChartWrapper } from '@/presentation/components/dashboard/chart-wrapper';
import { VentasPorCanalCard } from '@/presentation/components/dashboard/ventas-por-canal-card';
import { AlertasStock } from '@/presentation/components/dashboard/alertas-stock';
import { ProductosMasVendidos } from '@/presentation/components/dashboard/productos-mas-vendidos';
import { PeriodSelector } from '@/presentation/components/dashboard/period-selector';
import { AlertCircle, ChevronDown, TrendingDown } from 'lucide-react';
import CalendarioVencimientos, { type CuentaCalendario, type LoteCalendario } from '@/presentation/pages/compras/lotes-vencimientos/components/calendario-vencimientos';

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
                <div className="rounded-xl border bg-card p-4 shadow-sm">
                    <CalendarioVencimientos
                        lotes={calendario}
                        cuentas={cuentasCalendario}
                        mes={mesCalendario}
                        ruta={ruta}
                        filtros={{ periodo }}
                    />
                </div>

                {/* Cuentas por Cobrar Vencidas (tabla densa) */}
                {totalCuentasVencidas > 0 && (
                    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
                        <div
                            role="button"
                            tabIndex={0}
                            aria-expanded={cuentasAbiertas}
                            onClick={() => setCuentasAbiertas(!cuentasAbiertas)}
                            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setCuentasAbiertas(!cuentasAbiertas)}
                            className="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-4 py-3"
                        >
                            <div className="flex min-w-0 items-center gap-3">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400">
                                    <AlertCircle className="h-4 w-4" />
                                </span>
                                <div className="min-w-0">
                                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Cuentas por cobrar vencidas</p>
                                    <p className="text-sm font-semibold text-foreground">
                                        {totalCuentasVencidas} cuenta{totalCuentasVencidas !== 1 ? 's' : ''}
                                    </p>
                                </div>
                            </div>
                            <div className="text-right">
                                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Monto vencido</p>
                                <p className="text-lg font-semibold tabular-nums text-red-700 dark:text-red-300">
                                    Bs. {totalMontoVencido.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </p>
                            </div>
                            <ChevronDown className={`h-4 w-4 text-neutral-500 transition-transform ${cuentasAbiertas ? 'rotate-180' : ''}`} />
                        </div>

                        {cuentasAbiertas && (<>
                        <div className="max-h-[360px] overflow-auto border-t">
                            <table className="w-full text-xs tabular-nums">
                                <thead className="sticky top-0 z-10 bg-muted/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                                    <tr>
                                        <th className="px-4 py-2 text-left font-medium">Cliente</th>
                                        <th className="px-4 py-2 text-left font-medium">Referencia</th>
                                        <th className="px-4 py-2 text-left font-medium">Vencimiento</th>
                                        <th className="px-4 py-2 text-right font-medium">Saldo</th>
                                        <th className="px-4 py-2 text-center font-medium">Días vencido</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                    {cuentasVencidas.map((cuenta) => (
                                        <tr key={cuenta.id} className="hover:bg-accent/50">
                                            <td className="px-4 py-2 font-medium text-foreground">{cuenta.cliente_nombre}</td>
                                            <td className="px-4 py-2 text-muted-foreground">{cuenta.referencia_documento}</td>
                                            <td className="px-4 py-2 text-muted-foreground">{cuenta.fecha_vencimiento}</td>
                                            <td className="px-4 py-2 text-right font-semibold text-foreground">
                                                Bs. {cuenta.saldo_pendiente.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </td>
                                            <td className="px-4 py-2 text-center">
                                                <span
                                                    className={`inline-flex min-w-[64px] justify-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                                        cuenta.dias_vencido > 30
                                                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                                                            : cuenta.dias_vencido > 15
                                                              ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
                                                              : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                                    }`}
                                                >
                                                    {cuenta.dias_vencido} días
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {cuentasVencidas.length < totalCuentasVencidas && (
                            <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">
                                Mostrando {cuentasVencidas.length} de {totalCuentasVencidas} cuentas. Ver todas en módulo de Cuentas por Cobrar.
                            </p>
                        )}
                        </>)}
                    </div>
                )}

                {/* Gráficos y datos detallados */}
                <div className="grid gap-4 lg:grid-cols-2">
                    {/* Gráfico de ventas */}
                    {/* <ChartWrapper
                        title="Evolución de Ventas"
                        type="line"
                        data={safeGraficoVentas}
                        loading={loading}
                        className="lg:col-span-2"
                    /> */}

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
