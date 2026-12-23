import { Breadcrumbs } from '@/presentation/components/breadcrumbs';
import { SidebarTrigger } from '@/presentation/components/ui/sidebar';
import ProformaNotificationPanel from '@/presentation/components/proforma-notification-panel';
import { CajaStatusIndicator } from '@/presentation/components/caja-status-indicator';
import AppearanceToggleTab from '@/presentation/components/appearance-tabs';
import { Link } from '@inertiajs/react';
import { type BreadcrumbItem as BreadcrumbItemType } from '@/types';
import { type ReactNode } from 'react';
export function AppSidebarHeader({ breadcrumbs = [], accionExtra }: { breadcrumbs?: BreadcrumbItemType[]; accionExtra?: ReactNode }) {
    return (
        <header className="sticky top-0 z-40 flex h-11 shrink-0 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 md:px-4">
            <div className="flex items-center gap-2">
                <SidebarTrigger className="-ml-1" />
                <Breadcrumbs breadcrumbs={breadcrumbs} />
            </div>
            {/* ✅ Indicadores en el lado derecho */}
            <div className="ml-auto flex items-center gap-3">
                {accionExtra}
                {/* ✅ Botón rápido para crear venta */}
                <Link
                    href="/ventas/create"
                    className="flex h-7 items-center gap-1.5 rounded-md bg-slate-900 px-2.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                    title="Crear nueva venta"
                >
                    <span className="text-sm text-white">💵</span>
                    <span className="hidden sm:inline">Venta</span>
                </Link>
                {/* ✅ Indicador de estado de caja */}
                <CajaStatusIndicator />
                {/* ✅ Panel de notificaciones de proformas */}
                <ProformaNotificationPanel />
                {/* ✅ Selector de apariencia (claro / oscuro / sistema) */}
                <AppearanceToggleTab compact className="hidden sm:inline-flex" />
            </div>
        </header>
    );
}
