import { useState, useEffect } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { ChevronDown } from 'lucide-react';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    useSidebar,
} from '@/presentation/components/ui/sidebar';
import { cn } from '@/lib/utils';
import type { NavItem } from '@/types';
import { InertiaLinkProps } from '@inertiajs/react';

interface NavMainProps {
    items: NavItem[];
}

/**
 * Acento por módulo (clases completas para que Tailwind las detecte).
 * chip: icono en reposo · solid: icono activo · bar: barra lateral activa
 * tint: fondo activo (+hover) · line: guía del submenú · dot: viñeta del hijo · text: texto activo.
 */
const NAV_ACCENTS = [
    { chip: 'bg-blue-500/10 text-blue-600 dark:text-blue-400', solid: 'bg-blue-500 text-white', bar: 'before:bg-blue-500', tint: 'bg-blue-500/10 hover:bg-blue-500/15', line: 'border-blue-500/40', dot: 'bg-blue-500', text: 'text-blue-700 hover:text-blue-700 dark:text-blue-300 dark:hover:text-blue-300' },
    { chip: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', solid: 'bg-emerald-500 text-white', bar: 'before:bg-emerald-500', tint: 'bg-emerald-500/10 hover:bg-emerald-500/15', line: 'border-emerald-500/40', dot: 'bg-emerald-500', text: 'text-emerald-700 hover:text-emerald-700 dark:text-emerald-300 dark:hover:text-emerald-300' },
    { chip: 'bg-violet-500/10 text-violet-600 dark:text-violet-400', solid: 'bg-violet-500 text-white', bar: 'before:bg-violet-500', tint: 'bg-violet-500/10 hover:bg-violet-500/15', line: 'border-violet-500/40', dot: 'bg-violet-500', text: 'text-violet-700 hover:text-violet-700 dark:text-violet-300 dark:hover:text-violet-300' },
    { chip: 'bg-orange-500/10 text-orange-600 dark:text-orange-400', solid: 'bg-orange-500 text-white', bar: 'before:bg-orange-500', tint: 'bg-orange-500/10 hover:bg-orange-500/15', line: 'border-orange-500/40', dot: 'bg-orange-500', text: 'text-orange-700 hover:text-orange-700 dark:text-orange-300 dark:hover:text-orange-300' },
    { chip: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400', solid: 'bg-cyan-500 text-white', bar: 'before:bg-cyan-500', tint: 'bg-cyan-500/10 hover:bg-cyan-500/15', line: 'border-cyan-500/40', dot: 'bg-cyan-500', text: 'text-cyan-700 hover:text-cyan-700 dark:text-cyan-300 dark:hover:text-cyan-300' },
    { chip: 'bg-rose-500/10 text-rose-600 dark:text-rose-400', solid: 'bg-rose-500 text-white', bar: 'before:bg-rose-500', tint: 'bg-rose-500/10 hover:bg-rose-500/15', line: 'border-rose-500/40', dot: 'bg-rose-500', text: 'text-rose-700 hover:text-rose-700 dark:text-rose-300 dark:hover:text-rose-300' },
    { chip: 'bg-amber-500/10 text-amber-600 dark:text-amber-400', solid: 'bg-amber-500 text-white', bar: 'before:bg-amber-500', tint: 'bg-amber-500/10 hover:bg-amber-500/15', line: 'border-amber-500/40', dot: 'bg-amber-500', text: 'text-amber-700 hover:text-amber-700 dark:text-amber-300 dark:hover:text-amber-300' },
    { chip: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400', solid: 'bg-indigo-500 text-white', bar: 'before:bg-indigo-500', tint: 'bg-indigo-500/10 hover:bg-indigo-500/15', line: 'border-indigo-500/40', dot: 'bg-indigo-500', text: 'text-indigo-700 hover:text-indigo-700 dark:text-indigo-300 dark:hover:text-indigo-300' },
    { chip: 'bg-teal-500/10 text-teal-600 dark:text-teal-400', solid: 'bg-teal-500 text-white', bar: 'before:bg-teal-500', tint: 'bg-teal-500/10 hover:bg-teal-500/15', line: 'border-teal-500/40', dot: 'bg-teal-500', text: 'text-teal-700 hover:text-teal-700 dark:text-teal-300 dark:hover:text-teal-300' },
    { chip: 'bg-pink-500/10 text-pink-600 dark:text-pink-400', solid: 'bg-pink-500 text-white', bar: 'before:bg-pink-500', tint: 'bg-pink-500/10 hover:bg-pink-500/15', line: 'border-pink-500/40', dot: 'bg-pink-500', text: 'text-pink-700 hover:text-pink-700 dark:text-pink-300 dark:hover:text-pink-300' },
] as const;

type NavAccent = (typeof NAV_ACCENTS)[number];

// Color estable por módulo: depende del título, no de la posición, para que no cambie si se reordena el menú.
const accentFor = (title: string): NavAccent => {
    let hash = 0;
    for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
    return NAV_ACCENTS[hash % NAV_ACCENTS.length];
};

const getUrlString = (href: NonNullable<InertiaLinkProps['href']> | undefined | null): string => {
    if (!href) return '';
    if (typeof href === 'string') return href;
    return href.url || '';
};

function IconChip({ item, accent, active }: { item: NavItem; accent: NavAccent; active: boolean }) {
    if (!item.icon) {
        return <span className={cn('h-6 w-6 flex-shrink-0 rounded-md', active ? accent.solid : accent.chip)} />;
    }
    return (
        <span
            className={cn(
                'flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md transition-colors duration-150',
                active ? cn(accent.solid, 'shadow-sm') : accent.chip,
            )}
        >
            <item.icon className="h-3.5 w-3.5" />
        </span>
    );
}

export function NavMain({ items }: NavMainProps) {
    const { url } = usePage();
    const { state } = useSidebar();
    const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

    // Coincidencia exacta: evita que un padre quede activo por URLs de hijos.
    const isActive = (href: NavItem['href']) => {
        const urlString = getUrlString(href);
        if (!urlString) return false;
        if (urlString === '/') return url === '/';
        return url === urlString;
    };

    const isParentActive = (item: NavItem) =>
        isActive(item.href) || !!item.children?.some((child) => isActive(child.href));

    // Expandir automáticamente el módulo que contiene la página actual.
    useEffect(() => {
        const activeParents = new Set<string>();
        items.forEach((item) => {
            if (item.children?.some((child) => isActive(child.href))) activeParents.add(item.title);
        });
        setExpandedItems(activeParents);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [url, items]);

    const toggleExpanded = (title: string) => {
        setExpandedItems((prev) => {
            const next = new Set(prev);
            if (next.has(title)) next.delete(title);
            else next.add(title);
            return next;
        });
    };

    const rowClass = (accent: NavAccent, active: boolean) =>
        cn(
            'group relative flex h-8 w-full items-center gap-2.5 rounded-md pl-2 pr-1.5 text-xs font-medium',
            'transition-colors duration-150 ease-out group-data-[collapsible=icon]:p-1!',
            active
                ? cn(
                      accent.tint,
                      accent.text,
                      'font-semibold',
                      'before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full',
                      accent.bar,
                      'group-data-[collapsible=icon]:before:hidden',
                  )
                : 'text-sidebar-foreground/80 hover:bg-sidebar-foreground/5 hover:text-sidebar-foreground',
        );

    return (
        <SidebarGroup className="py-3">
            <SidebarGroupLabel className="flex items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                <span>Navegación</span>
                <span className="rounded border border-sidebar-foreground/10 px-1.5 font-mono text-[10px] tabular-nums text-sidebar-foreground/60">
                    {items.length}
                </span>
            </SidebarGroupLabel>
            <SidebarMenu className="gap-0.5">
                {items.map((item, index) => {
                    const isExpanded = expandedItems.has(item.title);
                    const hasChildren = !!item.children && item.children.length > 0;
                    const itemActive = isParentActive(item);
                    const accent = accentFor(item.title);
                    const itemKey = item.id ?? item.title ?? `item-${index}`;

                    return (
                        <SidebarMenuItem key={itemKey} className="relative">
                            {hasChildren ? (
                                <SidebarMenuButton
                                    onClick={() => toggleExpanded(item.title)}
                                    className={cn(rowClass(accent, itemActive), 'cursor-pointer')}
                                    aria-expanded={isExpanded}
                                    tooltip={state === 'collapsed' ? item.title : undefined}
                                >
                                    <IconChip item={item} accent={accent} active={itemActive} />
                                    <span className="min-w-0 flex-1 truncate text-left">{item.title}</span>
                                    <span
                                        className={cn(
                                            'rounded px-1 font-mono text-[10px] tabular-nums',
                                            itemActive ? accent.chip : 'bg-sidebar-foreground/5 text-sidebar-foreground/50',
                                        )}
                                    >
                                        {item.children!.length}
                                    </span>
                                    <ChevronDown
                                        className={cn(
                                            'h-3.5 w-3.5 flex-shrink-0 text-sidebar-foreground/40 transition-transform duration-200',
                                            isExpanded && 'rotate-180',
                                        )}
                                    />
                                </SidebarMenuButton>
                            ) : item.href ? (
                                <SidebarMenuButton
                                    asChild
                                    className={rowClass(accent, itemActive)}
                                    aria-current={itemActive ? 'page' : undefined}
                                    tooltip={state === 'collapsed' ? item.title : undefined}
                                >
                                    <Link href={item.href} prefetch>
                                        <IconChip item={item} accent={accent} active={itemActive} />
                                        <span className="min-w-0 flex-1 truncate">{item.title}</span>
                                    </Link>
                                </SidebarMenuButton>
                            ) : (
                                <SidebarMenuButton
                                    className={cn(rowClass(accent, false), 'cursor-not-allowed opacity-50')}
                                    tooltip={state === 'collapsed' ? item.title : undefined}
                                >
                                    <IconChip item={item} accent={accent} active={false} />
                                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                                </SidebarMenuButton>
                            )}

                            {hasChildren && isExpanded && (
                                <SidebarMenuSub
                                    className={cn(
                                        'mx-0 ml-[18px] mt-0.5 gap-0.5 border-l-2 px-0 pl-2 py-0.5',
                                        'animate-in fade-in slide-in-from-top-1 duration-150',
                                        itemActive ? accent.line : 'border-sidebar-foreground/10',
                                    )}
                                >
                                    {item.children!.map((child, childIndex) => {
                                        const childKey = child.id ?? child.title ?? `child-${itemKey}-${childIndex}`;
                                        const childActive = isActive(child.href);
                                        return (
                                            <SidebarMenuSubItem key={childKey}>
                                                <SidebarMenuSubButton
                                                    asChild
                                                    className={cn(
                                                        'flex h-7 items-center gap-2 rounded-md px-2 text-xs',
                                                        'transition-colors duration-150',
                                                        childActive
                                                            ? cn(accent.tint, accent.text, 'font-semibold')
                                                            : child.href
                                                              ? 'text-sidebar-foreground/70 hover:bg-sidebar-foreground/5 hover:text-sidebar-foreground'
                                                              : 'cursor-not-allowed opacity-50',
                                                    )}
                                                    aria-current={childActive ? 'page' : undefined}
                                                >
                                                    {child.href ? (
                                                        <Link href={child.href} prefetch>
                                                            <ChildMarker child={child} accent={accent} active={childActive} />
                                                            <span className="truncate">{child.title}</span>
                                                        </Link>
                                                    ) : (
                                                        <span>
                                                            <ChildMarker child={child} accent={accent} active={false} />
                                                            <span className="truncate">{child.title}</span>
                                                        </span>
                                                    )}
                                                </SidebarMenuSubButton>
                                            </SidebarMenuSubItem>
                                        );
                                    })}
                                </SidebarMenuSub>
                            )}
                        </SidebarMenuItem>
                    );
                })}
            </SidebarMenu>
        </SidebarGroup>
    );
}

function ChildMarker({ child, accent, active }: { child: NavItem; accent: NavAccent; active: boolean }) {
    if (child.icon) {
        // Envuelto en span: el SubButton de shadcn fuerza el color de sus <svg> hijos directos.
        return (
            <span className={cn('flex flex-shrink-0', active ? accent.text : 'text-sidebar-foreground/40')}>
                <child.icon className="h-3.5 w-3.5" />
            </span>
        );
    }
    return <span className={cn('h-1.5 w-1.5 flex-shrink-0 rounded-full', active ? accent.dot : 'bg-sidebar-foreground/25')} />;
}
