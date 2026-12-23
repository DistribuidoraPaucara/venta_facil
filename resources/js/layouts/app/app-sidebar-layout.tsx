import { AppContent } from '@/presentation/components/app-content';
import { AppShell } from '@/presentation/components/app-shell';
import { AppSidebar } from '@/presentation/components/app-sidebar';
import { AppSidebarHeader } from '@/presentation/components/app-sidebar-header';
import { type BreadcrumbItem } from '@/types';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useState, type CSSProperties, type PropsWithChildren } from 'react';

export default function AppSidebarLayout({
    children,
    breadcrumbs = [],
    modoEnfoque = false,
}: PropsWithChildren<{ breadcrumbs?: BreadcrumbItem[]; modoEnfoque?: boolean }>) {
    // Activado desde la empresa (ventas_pantalla_completa): la página arranca sin menú ni header
    const [enfoque, setEnfoque] = useState(modoEnfoque);
    const cambiarEnfoque = setEnfoque;

    // Modo enfoque: sin menú lateral ni header, toda la pantalla para la página
    if (modoEnfoque && enfoque) {
        return (
            <AppShell variant="sidebar">
                <AppContent variant="sidebar" className="overflow-x-hidden" style={{ '--alto-header': '0px' } as CSSProperties}>
                    {children}
                </AppContent>
                <button
                    type="button"
                    onClick={() => cambiarEnfoque(false)}
                    title="Mostrar menú y header"
                    aria-label="Mostrar menú y header"
                    className="fixed top-3 right-3 z-50 flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white/95 text-xs font-medium text-slate-700 shadow-sm backdrop-blur transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                    <Minimize2 className="h-4 w-4" />
                </button>
            </AppShell>
        );
    }

    return (
        <AppShell variant="sidebar">
            <AppSidebar />
            {/* --alto-header: alto del header sticky, para que lo pegado al hacer scroll quede debajo */}
            <AppContent variant="sidebar" className="overflow-x-hidden" style={{ '--alto-header': '3rem' } as CSSProperties}>
                <AppSidebarHeader
                    breadcrumbs={breadcrumbs}
                    accionExtra={
                        modoEnfoque ? (
                            <button
                                type="button"
                                onClick={() => cambiarEnfoque(true)}
                                title="Ocultar menú y header"
                                aria-label="Ocultar menú y header"
                                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                                <Maximize2 className="h-3.5 w-3.5" />
                            </button>
                        ) : null
                    }
                />
                {children}
            </AppContent>
        </AppShell>
    );
}
