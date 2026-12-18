import { NavFooter } from '@/presentation/components/nav-footer';
import { NavMain } from '@/presentation/components/nav-main';
import { NavUser } from '@/presentation/components/nav-user';
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/presentation/components/ui/sidebar';
import { type NavItem } from '@/types';
import { Link } from '@inertiajs/react';
import React, { useEffect, useState, useCallback } from 'react';
import * as LucideIcons from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import AppLogo from './app-logo';
import { useDashboardRoute } from '@/application/hooks/use-dashboard-route';
import { cn } from '@/lib/utils';

// Mapeo dinámico de TODOS los iconos de Lucide
// Simplemente asignamos todo lo que se exporta de lucide-react como LucideIcon
const iconMap = LucideIcons as unknown as Record<string, LucideIcon>;

// Debug: Ver cuántos iconos se cargaron y qué tipo son
/* const availableIcons = Object.keys(iconMap).filter(key =>
    key[0] === key[0].toUpperCase() && // Empieza con mayúscula
    !['Icon', 'createLucideIcon', 'default'].includes(key) // No es helper
); */

/* console.log('[AppSidebar] Total de iconos disponibles:', availableIcons.length);
console.log('[AppSidebar] Primeros 10 iconos disponibles:', availableIcons.slice(0, 10));
console.log('[AppSidebar] Ejemplo de icono (Package):', iconMap['Package']);
console.log('[AppSidebar] Tipo de Package:', typeof iconMap['Package']); */

// Tipos para los módulos de la API
interface ModuloAPI {
    title: string;
    href: string;
    icon?: string;
    children?: ModuloAPI[];
}

// Hook personalizado para obtener módulos del sidebar
const useSidebarModules = () => {
    const [modules, setModules] = useState<NavItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const processModules = useCallback((modules: ModuloAPI[]): NavItem[] => {
        return modules.map((module) => {
            // Debug: Ver qué icono se está buscando
            if (module.icon) {
                const iconFound = iconMap[module.icon];
                // console.log(`[AppSidebar] Módulo "${module.title}" - Icono buscado: "${module.icon}" - ${iconFound ? '✅ Encontrado' : '❌ NO ENCONTRADO'}`);
                if (!iconFound && module.icon.length > 0) {
                    console.log(`[AppSidebar] Iconos disponibles que empiezan con "${module.icon[0]}":`, Object.keys(iconMap).filter(k => k.startsWith(module.icon[0])).slice(0, 5));
                }
            }

            return {
                title: module.title,
                href: module.href,
                icon: module.icon && iconMap[module.icon] ? iconMap[module.icon] : null,
                children: module.children ? processModules(module.children) : undefined,
            };
        });
    }, []);

    useEffect(() => {
        const fetchModules = async () => {
            try {
                const response = await fetch('/api/modulos-sidebar', {
                    credentials: 'include',
                    headers: { Accept: 'application/json' },
                });
                // console.log('📡 Response status:', response.status, response.statusText);

                if (!response.ok) {
                    const responseText = await response.text();
                    console.error('❌ Response body:', responseText.substring(0, 500));
                    throw new Error(`Error al cargar módulos del sidebar (Status: ${response.status})`);
                }

                const contentType = response.headers.get('content-type') || '';
                if (!contentType.includes('application/json')) {
                    const responseText = await response.text();
                    console.error('❌ Unexpected sidebar API response:', responseText.substring(0, 500));
                    throw new Error('La API de módulos devolvió una respuesta que no es JSON. Verifica la sesión.');
                }

                const data: ModuloAPI[] = await response.json();
                // console.log('✅ Módulos cargados:', data.length);

                const processedModules = processModules(data);
                setModules(processedModules);
            } catch (err) {
                console.error('Error fetching sidebar modules:', err);
                setError(err instanceof Error ? err.message : 'Error desconocido');
                // Fallback a módulos vacíos en caso de error
                setModules([]);
            } finally {
                setLoading(false);
            }
        };

        fetchModules();
    }, [processModules]);

    return { modules, loading, error };
};

const footerNavItems: NavItem[] = [];

const SKELETON_TINTS = ['bg-blue-500/15', 'bg-emerald-500/15', 'bg-violet-500/15', 'bg-orange-500/15', 'bg-cyan-500/15', 'bg-rose-500/15', 'bg-amber-500/15', 'bg-indigo-500/15'];

/** Cabecera: tarjeta compacta con el logo de la empresa y una franja de color de marca. */
function SidebarBrand({ href }: { href: string }) {
    return (
        <SidebarHeader className="pb-0">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton
                        size="lg"
                        asChild
                        className={cn(
                            'relative overflow-hidden rounded-lg border border-sidebar-foreground/10 bg-sidebar px-2 shadow-xs',
                            'transition-colors duration-150 hover:border-sidebar-foreground/20 hover:bg-sidebar-foreground/5',
                            'after:absolute after:inset-x-0 after:top-0 after:h-0.5 after:bg-gradient-to-r after:from-blue-500 after:via-violet-500 after:to-emerald-500',
                            'group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:shadow-none group-data-[collapsible=icon]:after:hidden',
                        )}
                    >
                        <Link href={href} prefetch>
                            <AppLogo />
                        </Link>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        </SidebarHeader>
    );
}

export function AppSidebar() {
    const { modules, loading, error } = useSidebarModules();
    const dashboardRoute = useDashboardRoute();

    // Mientras carga, mostrar esqueleto
    if (loading) {
        return (
            <Sidebar collapsible="icon" variant="inset">
                <SidebarBrand href={dashboardRoute} />

                <SidebarContent>
                    <div className="space-y-1.5 p-3">
                        {SKELETON_TINTS.map((tint, i) => (
                            <div key={i} className="flex h-8 items-center gap-2.5 px-1.5">
                                <div className={cn('h-6 w-6 flex-shrink-0 animate-pulse rounded-md', tint)} />
                                <div className="h-2.5 flex-1 animate-pulse rounded bg-sidebar-foreground/10" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
                            </div>
                        ))}
                    </div>
                </SidebarContent>

                <SidebarFooter>
                    <NavFooter items={footerNavItems} className="mt-auto" />
                    <NavUser />
                </SidebarFooter>
            </Sidebar>
        );
    }

    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarBrand href={dashboardRoute} />

            <SidebarContent>
                {error ? (
                    <div className="m-3 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-400 group-data-[collapsible=icon]:hidden">
                        <p className="flex items-center gap-1.5 font-semibold">
                            <LucideIcons.TriangleAlert className="h-3.5 w-3.5" /> Error al cargar módulos
                        </p>
                        <p className="mt-1 text-[11px] opacity-80">{error}</p>
                    </div>
                ) : (
                    <NavMain items={modules} />
                )}
            </SidebarContent>

            <SidebarFooter>
                <NavFooter items={footerNavItems} className="mt-auto" />
                <NavUser />
            </SidebarFooter>
        </Sidebar>
    );
}
