/**
 * Pages: Empresas index page — Enterprise Minimal + Bento + Data-Dense
 * Filtros en servidor: q (texto), estado (activo|inactivo), principal (si|no)
 */
import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';
import { Building2, CircleCheck, CircleSlash, Package, Pencil, Plus, Search, Star, Trash2, Users, X } from 'lucide-react';

import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { ConfirmDialog } from '@/presentation/components/bento/confirm-dialog';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import empresasService from '@/infrastructure/services/empresas.service';
import type { Pagination } from '@/domain/entities/shared';
import type { Empresa } from '@/domain/entities/empresas';
import { FUNCIONALIDADES } from '@/presentation/components/empresas/funcionalidades';

interface EmpresasIndexProps {
    empresas: Pagination<Empresa>;
    filters: { q?: string; estado?: string; principal?: string };
}

const breadcrumbs = [
    { title: 'Dashboard', href: '/' },
    { title: 'Empresas', href: '/empresas' },
];

const selectCls = 'h-7 rounded-md border border-input bg-background px-2 text-xs shadow-xs';

export default function EmpresasIndex({ empresas, filters }: EmpresasIndexProps) {
    const [q, setQ] = useState(filters.q || '');
    const [aEliminar, setAEliminar] = useState<Empresa | null>(null);

    const hayFiltros = Boolean(filters.q || filters.estado || filters.principal);
    const paginado = empresas.total > empresas.data.length;

    const filtrar = (cambios: Partial<EmpresasIndexProps['filters']>) => {
        const f = { q: filters.q, estado: filters.estado, principal: filters.principal, ...cambios };
        router.get(
            empresasService.indexUrl(),
            { q: f.q || undefined, estado: f.estado || undefined, principal: f.principal || undefined },
            { preserveState: true, preserveScroll: true, replace: true },
        );
    };

    const limpiar = () => {
        setQ('');
        router.get(empresasService.indexUrl());
    };

    const confirmarEliminar = () => {
        if (!aEliminar) return;
        router.delete(empresasService.destroyUrl(aEliminar.id), { preserveScroll: true });
        setAEliminar(null);
    };

    const activas = empresas.data.filter((e) => e.activo).length;
    const principal = empresas.data.find((e) => e.es_principal);
    const totalUsuarios = empresas.data.reduce((s, e) => s + (e.usuarios_count ?? 0), 0);

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Empresas" />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title="Empresas"
                    description="Empresas del sistema, su identidad, estado y funcionalidades habilitadas"
                    actions={
                        <Button size="sm" asChild>
                            <Link href={empresasService.createUrl()}>
                                <Plus className="h-4 w-4" />
                                Nueva empresa
                            </Link>
                        </Button>
                    }
                />

                <BentoGrid className="md:grid-cols-8">
                    <StatTile label={hayFiltros ? 'Coincidencias' : 'Empresas'} value={empresas.total} icon={Building2} hint={paginado ? `${empresas.data.length} en esta página` : 'registradas'} />
                    <StatTile label="Activas" value={activas} icon={CircleCheck} hint={`${empresas.data.length - activas} inactivas${paginado ? ' · esta página' : ''}`} />
                    <StatTile
                        label="Principal"
                        value={<span className="block truncate text-lg">{principal?.nombre_comercial ?? '—'}</span>}
                        icon={Star}
                        hint={principal ? 'empresa por defecto' : paginado ? 'no está en esta página' : 'ninguna marcada'}
                    />
                    <StatTile label="Usuarios" value={totalUsuarios} icon={Users} hint={paginado ? 'en esta página' : 'en todas las empresas'} />

                    <BentoCard
                        className="md:col-span-8"
                        title="Empresas"
                        icon={Building2}
                        bodyClassName="p-0"
                        aside={
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    filtrar({ q });
                                }}
                                className="flex flex-wrap items-center gap-1.5"
                            >
                                <div className="relative">
                                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                    <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, razón social, NIT, email…" className="h-7 w-44 pl-7 text-xs sm:w-64" aria-label="Buscar empresas" />
                                </div>
                                <select value={filters.estado || ''} onChange={(e) => filtrar({ estado: e.target.value })} className={selectCls} aria-label="Estado">
                                    <option value="">Todos los estados</option>
                                    <option value="activo">Activas</option>
                                    <option value="inactivo">Inactivas</option>
                                </select>
                                <select value={filters.principal || ''} onChange={(e) => filtrar({ principal: e.target.value })} className={selectCls} aria-label="Principal">
                                    <option value="">Principal: todas</option>
                                    <option value="si">Solo principal</option>
                                    <option value="no">No principales</option>
                                </select>
                                <Button type="submit" size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                                    Buscar
                                </Button>
                                {hayFiltros && (
                                    <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={limpiar} title="Limpiar filtros">
                                        <X className="h-3.5 w-3.5" />
                                    </Button>
                                )}
                            </form>
                        }
                    >
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                                    <tr>
                                        <th className="w-12 px-4 py-2 font-medium">ID</th>
                                        <th className="px-4 py-2 font-medium">Empresa</th>
                                        <th className="px-4 py-2 font-medium">NIT</th>
                                        <th className="px-4 py-2 font-medium">Contacto</th>
                                        <th className="px-4 py-2 text-right font-medium">Uso</th>
                                        <th className="px-4 py-2 font-medium">Funcionalidades</th>
                                        <th className="px-4 py-2 font-medium">Estado</th>
                                        <th className="px-4 py-2 text-right font-medium">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {empresas.data.map((e) => {
                                        const funcs = FUNCIONALIDADES.filter((f) => e[f.key]);
                                        return (
                                            <tr key={e.id} className={cn('hover:bg-muted/30', !e.activo && 'text-muted-foreground')}>
                                                <td className="px-4 py-2 font-mono text-xs text-muted-foreground tabular-nums">{e.id}</td>
                                                <td className="px-4 py-2">
                                                    <div className="flex items-center gap-2.5">
                                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40">
                                                            {e.logo_compacto || e.logo_principal ? (
                                                                <img src={(e.logo_compacto || e.logo_principal)!} alt="" className="h-full w-full object-contain p-0.5" />
                                                            ) : (
                                                                <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                                                            )}
                                                        </span>
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-1.5 truncate font-medium">
                                                                {e.nombre_comercial}
                                                                {e.es_principal && (
                                                                    <span className="inline-flex items-center gap-0.5 rounded border border-foreground/30 px-1 text-[10px] font-medium" title="Empresa principal">
                                                                        <Star className="h-2.5 w-2.5" /> Principal
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="truncate text-xs text-muted-foreground">{e.razon_social}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-2 font-mono text-xs">{e.nit || <span className="text-muted-foreground/60">—</span>}</td>
                                                <td className="px-4 py-2 text-xs">
                                                    <div className="truncate">{e.email || <span className="text-muted-foreground/60">—</span>}</div>
                                                    {(e.telefono || e.ciudad) && (
                                                        <div className="truncate text-muted-foreground">{[e.telefono, e.ciudad].filter(Boolean).join(' · ')}</div>
                                                    )}
                                                </td>
                                                <td className="px-4 py-2 text-right">
                                                    <div className="inline-flex flex-col items-end gap-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                                                        <span title="Usuarios" className="inline-flex items-center gap-1">
                                                            {e.usuarios_count ?? 0} <Users className="h-3 w-3" />
                                                        </span>
                                                        <span title="Productos" className="inline-flex items-center gap-1">
                                                            {e.productos_count ?? 0} <Package className="h-3 w-3" />
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-2">
                                                    {funcs.length ? (
                                                        <div className="flex flex-wrap gap-1">
                                                            {funcs.map((f) => (
                                                                <span key={f.key} title={`${f.label}: ${f.descripcion}`} className="flex h-6 w-6 items-center justify-center rounded border bg-muted/40 text-muted-foreground">
                                                                    <f.icon className="h-3 w-3" />
                                                                    <span className="sr-only">{f.label}</span>
                                                                </span>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] text-muted-foreground/70">Básico</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-2">
                                                    {e.activo ? (
                                                        <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-800 dark:bg-green-950/50 dark:text-green-300">
                                                            <CircleCheck className="h-3 w-3" /> Activa
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                                            <CircleSlash className="h-3 w-3" /> Inactiva
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-2">
                                                    <div className="flex justify-end gap-0.5">
                                                        <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Editar">
                                                            <Link href={empresasService.editUrl(e.id)} aria-label={`Editar ${e.nombre_comercial}`}>
                                                                <Pencil className="h-3.5 w-3.5" />
                                                            </Link>
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                                                            onClick={() => setAEliminar(e)}
                                                            title="Eliminar"
                                                            aria-label={`Eliminar ${e.nombre_comercial}`}
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {empresas.data.length === 0 && (
                            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                                {hayFiltros ? 'Ninguna empresa coincide con los filtros.' : 'No hay empresas registradas.'}
                                {hayFiltros && (
                                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={limpiar}>
                                        Limpiar filtros
                                    </Button>
                                )}
                            </div>
                        )}

                        {empresas.data.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
                                <span className="text-xs text-muted-foreground">
                                    <span className="font-mono tabular-nums">
                                        {empresas.from}–{empresas.to}
                                    </span>{' '}
                                    de <span className="font-mono tabular-nums">{empresas.total}</span>
                                </span>
                                {empresas.links && empresas.links.length > 3 && (
                                    <nav className="flex flex-wrap gap-1" aria-label="Paginación">
                                        {empresas.links.map((link, i) => (
                                            <button
                                                key={i}
                                                type="button"
                                                onClick={() => link.url && router.get(link.url, {}, { preserveScroll: true })}
                                                disabled={!link.url}
                                                aria-current={link.active ? 'page' : undefined}
                                                className={cn(
                                                    'h-7 min-w-7 rounded-md border px-2 text-xs tabular-nums transition-colors disabled:opacity-40',
                                                    link.active ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted',
                                                )}
                                                dangerouslySetInnerHTML={{ __html: link.label }}
                                            />
                                        ))}
                                    </nav>
                                )}
                            </div>
                        )}
                    </BentoCard>
                </BentoGrid>
            </div>

            <ConfirmDialog
                open={aEliminar !== null}
                onOpenChange={(open) => !open && setAEliminar(null)}
                title="Eliminar empresa"
                confirmLabel="Eliminar empresa"
                description={
                    aEliminar && (
                        <>
                            Se eliminará <strong>{aEliminar.nombre_comercial}</strong>
                            {(aEliminar.usuarios_count || aEliminar.productos_count) ? (
                                <>
                                    , que tiene <strong>{aEliminar.usuarios_count ?? 0} usuarios</strong> y <strong>{aEliminar.productos_count ?? 0} productos</strong> asociados
                                </>
                            ) : null}
                            . Dejará de aparecer en el sistema.
                        </>
                    )
                }
                onConfirm={confirmarEliminar}
            />
        </AppLayout>
    );
}
