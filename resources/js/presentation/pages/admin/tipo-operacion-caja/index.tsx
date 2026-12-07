// Tipos de Operación de Caja — Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx)
import { Head, Link, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import AppLayout from '@/layouts/app-layout';
import type { TipoOperacionCaja } from '@/domain/entities/tipo-operacion-caja';
import { BentoCard, BentoGrid, CountPill, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui';
import { ConfirmDialog } from '@/presentation/components/bento/confirm-dialog';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { cn } from '@/lib/utils';
import {
    AlertTriangle,
    ArrowDownLeft,
    ArrowUpRight,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Layers,
    List,
    Lock,
    Pencil,
    Plus,
    Search,
    Trash2,
    Wrench,
    X,
    type LucideIcon,
} from 'lucide-react';

type Item = TipoOperacionCaja & { movimientos_count?: number };

interface Props {
    'tipo-operacion-caja': Item[];
    pagination: {
        total: number;
        count: number;
        per_page: number;
        current_page: number;
        from: number | null;
        to: number | null;
        links: { url: string | null; label: string; active: boolean }[];
    };
    conteo_direccion: Record<string, number>;
    filters?: { q?: string; direccion?: string };
}

const BASE = '/tipo-operacion-caja';

const DIRECCIONES: { valor: string; label: string; icon: LucideIcon; iconCls: string; ayuda: string }[] = [
    { valor: 'ENTRADA', label: 'Entrada', icon: ArrowDownLeft, iconCls: 'text-green-600 dark:text-green-400', ayuda: 'Suma al saldo de caja' },
    { valor: 'SALIDA', label: 'Salida', icon: ArrowUpRight, iconCls: 'text-red-600 dark:text-red-400', ayuda: 'Resta del saldo de caja' },
    { valor: 'AJUSTE', label: 'Ajuste', icon: Wrench, iconCls: 'text-muted-foreground', ayuda: 'Corrección de diferencias' },
    { valor: 'ESPECIAL', label: 'Especial', icon: Lock, iconCls: 'text-muted-foreground', ayuda: 'Operación del sistema' },
];

const fmt = (n: number) => n.toLocaleString('es-BO');

function DireccionBadge({ direccion }: { direccion?: string | null }) {
    const d = DIRECCIONES.find((x) => x.valor === direccion);
    if (!d) {
        return (
            <span
                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                title="El cierre de caja no considera los movimientos de este tipo"
            >
                <AlertTriangle className="h-3 w-3" /> Sin dirección
            </span>
        );
    }
    const Icon = d.icon;
    return (
        <span className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium" title={d.ayuda}>
            <Icon className={cn('h-3 w-3', d.iconCls)} /> {d.label}
        </span>
    );
}

export default function TipoOperacionCajaPage({ 'tipo-operacion-caja': items, pagination, conteo_direccion = {}, filters = {} }: Props) {
    const { props } = usePage<{ flash?: { success?: string | null; error?: string | null } }>();
    const [busqueda, setBusqueda] = useState(filters.q ?? '');
    const direccion = filters.direccion ?? '';
    const [aEliminar, setAEliminar] = useState<Item | null>(null);

    const totalTipos = Object.values(conteo_direccion).reduce((a, b) => a + Number(b), 0);
    const sinDireccion = Number(conteo_direccion.SIN ?? 0);

    const navegar = (params: { q?: string; direccion?: string }) => {
        const query = Object.fromEntries(Object.entries({ search: params.q, direccion: params.direccion }).filter(([, v]) => v));
        router.get(BASE, query, { preserveState: true, preserveScroll: true });
    };

    const buscar = (e: React.FormEvent) => {
        e.preventDefault();
        navegar({ q: busqueda.trim(), direccion });
    };

    const eliminar = () => {
        if (!aEliminar) return;
        router.delete(`${BASE}/${aEliminar.id}`, { preserveScroll: true, onFinish: () => setAEliminar(null) });
    };

    const opcionesDireccion = [
        { valor: '', label: 'Todas', cantidad: totalTipos },
        ...DIRECCIONES.map((d) => ({ valor: d.valor, label: d.label, cantidad: Number(conteo_direccion[d.valor] ?? 0) })),
        { valor: 'SIN', label: 'Sin dirección', cantidad: sinDireccion },
    ];

    const links = pagination.links ?? [];
    const hayFiltros = Boolean(filters.q || direccion);

    return (
        <AppLayout breadcrumbs={[{ title: 'Tipos de operación de caja', href: BASE }]}>
            <Head title="Tipos de Operación de Caja" />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title="Tipos de operación de caja"
                    description="Clasifican cada movimiento de caja. La dirección define si suma o resta al saldo y al cierre."
                    actions={
                        <Button size="sm" asChild>
                            <Link href={`${BASE}/create`}>
                                <Plus className="h-4 w-4" /> Nuevo tipo
                            </Link>
                        </Button>
                    }
                />

                {(props.flash?.success || props.flash?.error) && (
                    <div
                        className={cn(
                            'mb-3 flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
                            props.flash?.error
                                ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                                : 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-300',
                        )}
                    >
                        {props.flash?.error ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
                        {props.flash?.error || props.flash?.success}
                    </div>
                )}

                <BentoGrid>
                    {sinDireccion > 0 && direccion !== 'SIN' && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 md:col-span-6 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>
                                {sinDireccion} tipo{sinDireccion === 1 ? '' : 's'} sin dirección: el cierre de caja no considera sus movimientos.
                            </span>
                            <button type="button" onClick={() => navegar({ q: filters.q, direccion: 'SIN' })} className="ml-auto text-xs font-medium underline underline-offset-2">
                                Ver cuáles
                            </button>
                        </div>
                    )}

                    <BentoCard title="Filtros" icon={Layers} bodyClassName="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
                        <form onSubmit={buscar} className="flex flex-1 gap-2">
                            <div className="relative flex-1">
                                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    value={busqueda}
                                    onChange={(e) => setBusqueda(e.target.value)}
                                    placeholder="Buscar por código, nombre o descripción…"
                                    aria-label="Buscar tipo de operación"
                                    className={`${denseInput} pl-8`}
                                />
                            </div>
                            <Button type="submit" size="sm" className="h-8">
                                Buscar
                            </Button>
                            {hayFiltros && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8"
                                    onClick={() => {
                                        setBusqueda('');
                                        navegar({});
                                    }}
                                    aria-label="Limpiar filtros"
                                    title="Limpiar filtros"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </Button>
                            )}
                        </form>

                        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por dirección">
                            {opcionesDireccion.map((o) => {
                                const activo = direccion === o.valor;
                                return (
                                    <button
                                        key={o.valor || 'todas'}
                                        type="button"
                                        onClick={() => navegar({ q: filters.q, direccion: o.valor })}
                                        aria-pressed={activo}
                                        className={cn(
                                            'flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                                            activo ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                            !activo && o.valor === 'SIN' && o.cantidad > 0 && 'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300',
                                        )}
                                    >
                                        {o.label}
                                        <span className={cn('font-mono text-[11px] tabular-nums', activo ? 'opacity-80' : 'opacity-70')}>{o.cantidad}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </BentoCard>

                    <BentoCard title="Listado" icon={List} aside={<CountPill>{pagination.total}</CountPill>} bodyClassName="p-0">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[760px] text-sm">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        {['Código', 'Nombre', 'Dirección'].map((h) => (
                                            <th key={h} className="px-3 py-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                                {h}
                                            </th>
                                        ))}
                                        <th className="px-3 py-2 text-right text-[11px] font-medium tracking-wide text-muted-foreground uppercase" title="Movimientos de caja registrados con este tipo">
                                            Movimientos
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Estado</th>
                                        <th className="w-20" />
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {items.length ? (
                                        items.map((item) => {
                                            const usos = item.movimientos_count ?? 0;
                                            return (
                                                <tr key={item.id} className={cn('hover:bg-muted/30', !item.activo && 'text-muted-foreground')}>
                                                    <td className="px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap">{item.codigo}</td>
                                                    <td className="px-3 py-1.5">
                                                        <div className="text-sm">{item.nombre}</div>
                                                        {item.descripcion && (
                                                            <div className="max-w-md truncate text-[11px] text-muted-foreground" title={item.descripcion}>
                                                                {item.descripcion}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5">
                                                        <DireccionBadge direccion={item.direccion} />
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right font-mono text-xs tabular-nums">{usos ? fmt(usos) : <span className="text-muted-foreground">0</span>}</td>
                                                    <td className="px-3 py-1.5">
                                                        <span className="inline-flex items-center gap-1.5 text-xs">
                                                            <span className={cn('h-1.5 w-1.5 rounded-full', item.activo ? 'bg-green-500' : 'bg-muted-foreground/40')} aria-hidden />
                                                            {item.activo ? 'Activo' : 'Inactivo'}
                                                        </span>
                                                    </td>
                                                    <td className="px-2 py-1.5">
                                                        <div className="flex justify-end gap-0.5">
                                                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground" asChild>
                                                                <Link href={`${BASE}/${item.id}/edit`} aria-label={`Editar ${item.nombre}`} title="Editar">
                                                                    <Pencil className="h-3.5 w-3.5" />
                                                                </Link>
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600"
                                                                onClick={() => setAEliminar(item)}
                                                                disabled={usos > 0}
                                                                aria-label={`Eliminar ${item.nombre}`}
                                                                title={usos > 0 ? `No se puede eliminar: tiene ${fmt(usos)} movimientos. Puede desactivarlo.` : 'Eliminar'}
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td colSpan={6} className="px-3 py-10 text-center text-sm text-muted-foreground">
                                                {hayFiltros ? 'No hay tipos con estos filtros.' : 'No hay tipos de operación registrados.'}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {pagination.total > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
                                <p className="text-xs text-muted-foreground">
                                    <span className="font-mono tabular-nums">
                                        {pagination.from ?? 0}–{pagination.to ?? 0}
                                    </span>{' '}
                                    de <span className="font-mono tabular-nums">{pagination.total}</span>
                                </p>
                                {links.length > 3 && (
                                    <nav className="flex items-center gap-1" aria-label="Paginación">
                                        {links.map((link, idx) => {
                                            const esPrimero = idx === 0;
                                            const esUltimo = idx === links.length - 1;
                                            return (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    onClick={() => link.url && router.get(link.url, {}, { preserveScroll: true, preserveState: true })}
                                                    disabled={!link.url}
                                                    aria-label={esPrimero ? 'Página anterior' : esUltimo ? 'Página siguiente' : `Página ${link.label}`}
                                                    aria-current={link.active ? 'page' : undefined}
                                                    className={cn(
                                                        'flex h-7 min-w-7 items-center justify-center rounded-md border px-2 font-mono text-xs tabular-nums transition-colors',
                                                        link.active ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                                        !link.url && 'pointer-events-none opacity-40',
                                                    )}
                                                >
                                                    {esPrimero ? <ChevronLeft className="h-3.5 w-3.5" /> : esUltimo ? <ChevronRight className="h-3.5 w-3.5" /> : link.label}
                                                </button>
                                            );
                                        })}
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
                title="Eliminar tipo de operación"
                description={
                    aEliminar && (
                        <>
                            Se eliminará <strong className="font-mono">{aEliminar.codigo}</strong> ({aEliminar.nombre}). Esta acción no se puede deshacer.
                        </>
                    )
                }
                onConfirm={eliminar}
            />
        </AppLayout>
    );
}
