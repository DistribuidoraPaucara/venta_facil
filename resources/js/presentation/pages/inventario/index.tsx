/**
 * Página: Stock de productos (/inventario/dashboard)
 *
 * Indicadores generales del inventario y la tabla de stock por producto y almacén
 * (la tabla se carga paginada desde la API, ver StockYProductos).
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { Head, Link, usePage } from '@inertiajs/react';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { ArrowRight, CalendarClock, CalendarX2, Package, TrendingDown } from 'lucide-react';
import type { ReactNode } from 'react';
import AppLayout from '@/layouts/app-layout';
import { useAuth } from '@/application/hooks/use-auth';
import type { DashboardPageProps } from '@/domain/entities/dashboard-inventario';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import StockYProductos from '@/presentation/components/dashboard/StockYProductos';

interface PageProps extends InertiaPageProps {
    estadisticas: DashboardPageProps['estadisticas'];
    productos_mas_movidos: DashboardPageProps['productos_mas_movidos'];
    almacenes: Array<{ id: number; nombre: string }>;
}

const breadcrumbs = [{ title: 'Inventario', href: '/inventario' }];

const numero = (n: number | undefined) => (n ?? 0).toLocaleString('es-BO');

// Indicador que lleva a su listado (solo si el usuario tiene permiso para verlo)
function IndicadorEnlace({ href, permitido, etiqueta, children }: { href: string; permitido: boolean; etiqueta: string; children: ReactNode }) {
    if (!permitido) return <>{children}</>;
    return (
        <Link
            href={href}
            aria-label={etiqueta}
            className="group relative block rounded-lg transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&>div]:h-full [&>div]:transition-colors hover:[&>div]:border-foreground/25"
        >
            {children}
            <span className="pointer-events-none absolute right-3 bottom-2.5 inline-flex items-center gap-0.5 text-[11px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                Ver listado <ArrowRight className="h-3 w-3" />
            </span>
        </Link>
    );
}

export default function Dashboard() {
    const { props } = usePage<PageProps>();
    const { can } = useAuth();
    const e = props.estadisticas;

    if (!can('inventario.dashboard')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso denegado" />
                <div className="p-6 text-center text-sm text-muted-foreground">No tienes permisos para acceder a esta página.</div>
            </AppLayout>
        );
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Stock de productos" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader title="Stock de productos" description="Existencias por producto, almacén y lote" />

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Productos activos" icon={Package} accent="violet" value={numero(e?.total_productos)} hint="En el catálogo" />
                    <IndicadorEnlace href="/inventario/stock-bajo" permitido={can('inventario.stock-bajo')} etiqueta="Ver productos con stock bajo">
                        <StatTile
                            className="md:col-span-1"
                            label="Stock bajo"
                            icon={TrendingDown}
                            accent={e?.productos_stock_bajo ? 'orange' : undefined}
                            value={numero(e?.productos_stock_bajo)}
                            hint="Lotes en o bajo su mínimo"
                        />
                    </IndicadorEnlace>
                    <IndicadorEnlace href="/inventario/proximos-vencer" permitido={can('inventario.proximos-vencer')} etiqueta="Ver productos por vencer">
                        <StatTile
                            className="md:col-span-1"
                            label="Por vencer"
                            icon={CalendarClock}
                            value={<span className={e?.productos_proximos_vencer ? 'text-amber-600 dark:text-amber-400' : undefined}>{numero(e?.productos_proximos_vencer)}</span>}
                            hint="Lotes que vencen en 30 días"
                        />
                    </IndicadorEnlace>
                    <IndicadorEnlace href="/inventario/vencidos" permitido={can('inventario.vencidos')} etiqueta="Ver productos vencidos">
                        <StatTile
                            className="md:col-span-1"
                            label="Vencidos"
                            icon={CalendarX2}
                            accent={e?.productos_vencidos ? 'red' : undefined}
                            value={numero(e?.productos_vencidos)}
                            hint="Lotes vencidos con stock"
                        />
                    </IndicadorEnlace>
                </div>

                <StockYProductos almacenes={props.almacenes ?? []} productosMasMovidos={props.productos_mas_movidos ?? []} />
            </div>
        </AppLayout>
    );
}
