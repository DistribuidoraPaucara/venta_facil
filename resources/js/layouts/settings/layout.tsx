import { cn } from '@/lib/utils';
import { appearance } from '@/routes';
import { type NavItem, type SharedData } from '@/types';
import { Link, usePage } from '@inertiajs/react';
import { Building2, KeyRound, Palette, UserRound } from 'lucide-react';
import { type PropsWithChildren } from 'react';

const sidebarNavItems: NavItem[] = [
    { title: 'Perfil', href: '/settings/profile', icon: UserRound },
    { title: 'Empresa', href: '/settings/empresa', icon: Building2 },
    { title: 'Contraseña', href: '/settings/password', icon: KeyRound },
    { title: 'Apariencia', href: appearance(), icon: Palette },
];

const hrefToString = (href: NavItem['href']) => (typeof href === 'string' ? href : (href?.url ?? ''));

export default function SettingsLayout({ children }: PropsWithChildren) {
    const { auth } = usePage<SharedData>().props;
    const puedeEditarEmpresa = auth.permissions?.includes('empresas.edit');
    const navItems = sidebarNavItems.filter((item) => item.href !== '/settings/empresa' || puedeEditarEmpresa);

    // When server-side rendering, we only render the layout on the client...
    if (typeof window === 'undefined') {
        return null;
    }

    const currentPath = window.location.pathname;

    return (
        <div className="mx-auto w-full max-w-6xl px-4 py-5">
            <div className="mb-5 flex items-end justify-between gap-4 border-b pb-4">
                <div>
                    <h2 className="text-lg font-semibold tracking-tight">Configuración</h2>
                    <p className="text-sm text-muted-foreground">Administra tu perfil y ajustes de cuenta</p>
                </div>
            </div>

            <div className="flex flex-col gap-5 lg:flex-row lg:gap-8">
                <aside className="lg:w-48 lg:shrink-0">
                    <nav className="flex gap-1 overflow-x-auto lg:sticky lg:top-16 lg:flex-col" aria-label="Secciones de configuración">
                        {navItems.map((item) => {
                            const href = hrefToString(item.href);
                            const active = currentPath === href;
                            const Icon = item.icon;
                            return (
                                <Link
                                    key={href}
                                    href={href}
                                    prefetch
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        'flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-sm transition-colors',
                                        active
                                            ? 'bg-muted font-medium text-foreground'
                                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                    )}
                                >
                                    {Icon && <Icon className="h-4 w-4" />}
                                    {item.title}
                                </Link>
                            );
                        })}
                    </nav>
                </aside>

                <div className="min-w-0 flex-1">{children}</div>
            </div>
        </div>
    );
}
