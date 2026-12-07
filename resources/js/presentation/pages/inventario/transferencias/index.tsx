/**
 * Página: Transferencias (/inventario/transferencias)
 *
 * Movimientos de productos entre almacenes de la empresa: borrador → enviada (sale del origen) → recibida
 * (entra al destino), o cancelada. Filtros en el servidor y contadores por estado.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile, type StatAccent } from '@/presentation/components/bento/bento-ui';
import AccionTransferenciaDialog, { type TipoAccionTransferencia } from '@/presentation/components/transferencias/AccionTransferenciaDialog';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ArrowRight,
    Ban,
    ChevronLeft,
    ChevronRight,
    Eye,
    FilePen,
    Loader2,
    PackageCheck,
    Pencil,
    Plus,
    Search,
    Send,
    Truck,
    Workflow,
    X,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';

type Estado = 'BORRADOR' | 'ENVIADO' | 'RECIBIDO' | 'CANCELADO';

interface Transferencia {
    id: number;
    numero: string;
    fecha: string;
    estado: Estado;
    observaciones: string | null;
    fecha_envio: string | null;
    fecha_recepcion: string | null;
    total_productos: number;
    total_cantidad: string | number;
    almacen_origen: { id: number; nombre: string } | null;
    almacen_destino: { id: number; nombre: string } | null;
    usuario: { id: number; name: string } | null;
}

interface Paginacion<T> {
    data: T[];
    current_page: number;
    last_page: number;
    total: number;
    from: number | null;
    to: number | null;
    prev_page_url: string | null;
    next_page_url: string | null;
}

interface Filtros {
    search?: string;
    estado?: string;
    almacen_origen?: string | number;
    almacen_destino?: string | number;
    fecha_desde?: string;
    fecha_hasta?: string;
}

interface PageProps extends InertiaPageProps {
    transferencias: Paginacion<Transferencia>;
    almacenes: Array<{ id: number; nombre: string }>;
    porEstado: Record<Estado, number>;
    filtros: Filtros;
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Transferencias', href: '/inventario/transferencias' },
];

// Estado: siempre icono + texto; el color solo refuerza
const ESTADOS: Record<Estado, { label: string; plural: string; icon: LucideIcon; accent?: StatAccent; chip: string; hint: string }> = {
    BORRADOR: {
        label: 'Borrador',
        plural: 'Borradores',
        icon: FilePen,
        chip: 'border-border bg-muted/50 text-muted-foreground',
        hint: 'Sin enviar, no mueven stock',
    },
    ENVIADO: {
        label: 'En tránsito',
        plural: 'En tránsito',
        icon: Truck,
        accent: 'blue',
        chip: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300',
        hint: 'Salieron del origen, falta recibir',
    },
    RECIBIDO: {
        label: 'Recibida',
        plural: 'Recibidas',
        icon: PackageCheck,
        accent: 'emerald',
        chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
        hint: 'Ya ingresaron al destino',
    },
    CANCELADO: {
        label: 'Cancelada',
        plural: 'Canceladas',
        icon: Ban,
        accent: 'red',
        chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
        hint: 'Anuladas (el stock se devolvió)',
    },
};
const ORDEN_ESTADOS: Estado[] = ['BORRADOR', 'ENVIADO', 'RECIBIDO', 'CANCELADO'];

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const cant = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

// Las que genera el sistema (Actualizar stock, unidades sueltas de un fraccionamiento) se envían y reciben solas
const esAutomatica = (t: Transferencia) => /^(Transferencia desde Actualizar Stock|Unidades sueltas)/i.test(t.observaciones ?? '');

type Accion = { tipo: TipoAccionTransferencia; transferencia: Transferencia };

function ChipEstado({ estado }: { estado: Estado }) {
    const e = ESTADOS[estado];
    if (!e) return <span className="text-muted-foreground">{estado}</span>;
    const Icon = e.icon;
    return (
        <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', e.chip)}>
            <Icon className="h-3 w-3" />
            {e.label}
        </span>
    );
}

export default function TransferenciasIndex() {
    const { props } = usePage<PageProps>();
    const { transferencias, almacenes, porEstado, filtros } = props;
    const { can } = useAuth();

    const [busqueda, setBusqueda] = useState(filtros.search ?? '');
    const [cargando, setCargando] = useState(false);
    const [accion, setAccion] = useState<Accion | null>(null);

    useEffect(() => {
        const quitarInicio = router.on('start', () => setCargando(true));
        const quitarFin = router.on('finish', () => setCargando(false));
        return () => {
            quitarInicio();
            quitarFin();
        };
    }, []);

    if (!can('inventario.transferencias.index')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso denegado" />
                <div className="p-6 text-center text-sm text-muted-foreground">No tienes permisos para acceder a esta página.</div>
            </AppLayout>
        );
    }

    const estado = filtros.estado || 'todos';
    const filas = transferencias?.data ?? [];

    const visitar = (cambios: Filtros) => {
        const f = { ...filtros, ...cambios };
        const params = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== undefined && v !== '' && !(k === 'estado' && v === 'todos')));
        router.get('/inventario/transferencias', params, { preserveState: true, preserveScroll: true, replace: true });
    };

    const limpiar = () => {
        setBusqueda('');
        router.get('/inventario/transferencias', {}, { preserveState: true, replace: true });
    };

    const hayFiltros = !!(filtros.search || filtros.almacen_origen || filtros.almacen_destino || filtros.fecha_desde || filtros.fecha_hasta || estado !== 'todos');

    const irAPagina = (url: string | null) => url && router.get(url, {}, { preserveState: true, preserveScroll: true, replace: true });

    const abrirAccion = (tipo: TipoAccionTransferencia, transferencia: Transferencia) => setAccion({ tipo, transferencia });

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Transferencias" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Transferencias"
                    description="Movimientos de productos entre tus almacenes: se envían desde el origen y se reciben en el destino"
                    actions={
                        can('inventario.transferencias.crear') && (
                            <Button asChild size="sm" className="h-8 gap-1.5">
                                <Link href="/inventario/transferencias/crear">
                                    <Plus className="h-3.5 w-3.5" /> Nueva transferencia
                                </Link>
                            </Button>
                        )
                    }
                />

                {/* Cada tarjeta filtra por su estado (clic de nuevo para quitar el filtro) */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {ORDEN_ESTADOS.map((k) => {
                        const e = ESTADOS[k];
                        const valor = porEstado?.[k] ?? 0;
                        const activa = estado === k;
                        return (
                            <button
                                key={k}
                                type="button"
                                aria-pressed={activa}
                                onClick={() => visitar({ estado: activa ? 'todos' : k })}
                                title={activa ? 'Quitar filtro' : `Ver solo ${e.plural.toLowerCase()}`}
                                className={cn(
                                    'rounded-lg text-left transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&>div]:h-full [&>div]:transition-colors hover:[&>div]:border-foreground/25',
                                    activa && '[&>div]:border-foreground/60 [&>div]:ring-1 [&>div]:ring-foreground/20',
                                )}
                            >
                                <StatTile
                                    className="md:col-span-1"
                                    label={e.plural}
                                    icon={e.icon}
                                    accent={valor ? e.accent : undefined}
                                    value={cant(valor)}
                                    hint={activa ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : e.hint}
                                />
                            </button>
                        );
                    })}
                </div>

                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    {/* Filtros: búsqueda con Enter; el resto al cambiar */}
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <form
                            className="relative min-w-[14rem] flex-1"
                            onSubmit={(e) => {
                                e.preventDefault();
                                visitar({ search: busqueda.trim() });
                            }}
                        >
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busqueda}
                                onChange={(e) => {
                                    setBusqueda(e.target.value);
                                    if (e.target.value === '' && filtros.search) visitar({ search: '' });
                                }}
                                placeholder="Número, producto u observación · Enter para buscar"
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar transferencia"
                            />
                        </form>

                        <select
                            value={filtros.almacen_origen ?? ''}
                            onChange={(e) => visitar({ almacen_origen: e.target.value })}
                            className={cn(inputDenso, 'max-w-[10rem]')}
                            aria-label="Almacén origen"
                        >
                            <option value="">Cualquier origen</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>
                        <select
                            value={filtros.almacen_destino ?? ''}
                            onChange={(e) => visitar({ almacen_destino: e.target.value })}
                            className={cn(inputDenso, 'max-w-[10rem]')}
                            aria-label="Almacén destino"
                        >
                            <option value="">Cualquier destino</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>

                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            <input
                                type="date"
                                value={filtros.fecha_desde ?? ''}
                                max={filtros.fecha_hasta || undefined}
                                onChange={(e) => visitar({ fecha_desde: e.target.value })}
                                className={cn(inputDenso, 'w-[8.5rem]')}
                                aria-label="Desde"
                            />
                            –
                            <input
                                type="date"
                                value={filtros.fecha_hasta ?? ''}
                                min={filtros.fecha_desde || undefined}
                                onChange={(e) => visitar({ fecha_hasta: e.target.value })}
                                className={cn(inputDenso, 'w-[8.5rem]')}
                                aria-label="Hasta"
                            />
                        </div>

                        {hayFiltros && (
                            <button
                                type="button"
                                onClick={limpiar}
                                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" /> Limpiar
                            </button>
                        )}

                        {cargando && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                    </div>

                    <div className={cn('overflow-x-auto transition-opacity', cargando && 'opacity-60')} aria-busy={cargando}>
                        {filas.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                                <Truck className="h-8 w-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">{hayFiltros ? 'Sin resultados' : 'Aún no hay transferencias'}</p>
                                <p className="text-xs text-muted-foreground">
                                    {hayFiltros ? 'Ninguna transferencia coincide con los filtros.' : 'Crea una para mover productos de un almacén a otro.'}
                                </p>
                                {hayFiltros ? (
                                    <Button type="button" variant="outline" size="sm" className="mt-1 h-7" onClick={limpiar}>
                                        Limpiar filtros
                                    </Button>
                                ) : (
                                    can('inventario.transferencias.crear') && (
                                        <Button asChild size="sm" className="mt-1 h-7 gap-1.5">
                                            <Link href="/inventario/transferencias/crear">
                                                <Plus className="h-3.5 w-3.5" /> Nueva transferencia
                                            </Link>
                                        </Button>
                                    )
                                )}
                            </div>
                        ) : (
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={th}>Número</th>
                                        <th className={th}>Fecha</th>
                                        <th className={th}>Ruta</th>
                                        <th className={cn(th, 'text-right')}>Productos</th>
                                        <th className={cn(th, 'text-right')}>Unidades</th>
                                        <th className={th}>Estado</th>
                                        <th className={th}>Usuario</th>
                                        <th className={cn(th, 'text-right')}>Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((t) => {
                                        const auto = esAutomatica(t);
                                        // Último hito según el estado (cuándo se envió / recibió)
                                        const hito =
                                            t.estado === 'RECIBIDO' && t.fecha_recepcion
                                                ? `Recibida ${fecha(t.fecha_recepcion)}`
                                                : t.estado === 'ENVIADO' && t.fecha_envio
                                                  ? `Enviada ${fecha(t.fecha_envio)}`
                                                  : null;
                                        return (
                                            <tr key={t.id} className="hover:bg-muted/40">
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    {can('inventario.transferencias.ver') ? (
                                                        <Link href={`/inventario/transferencias/${t.id}`} className="font-mono text-xs font-medium hover:underline">
                                                            {t.numero}
                                                        </Link>
                                                    ) : (
                                                        <span className="font-mono text-xs font-medium">{t.numero}</span>
                                                    )}
                                                    {auto && (
                                                        <div
                                                            className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground"
                                                            title={t.observaciones ?? undefined}
                                                        >
                                                            <Workflow className="h-3 w-3" /> Automática
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    <div className="tabular-nums">{fecha(t.fecha)}</div>
                                                    <div className="text-[11px] text-muted-foreground tabular-nums">{hito ?? hora(t.fecha)}</div>
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <div className="flex flex-wrap items-center gap-1">
                                                        <span>{t.almacen_origen?.nombre ?? '—'}</span>
                                                        <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                                                        <span className="font-medium">{t.almacen_destino?.nombre ?? '—'}</span>
                                                    </div>
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">{cant(t.total_productos)}</td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{cant(t.total_cantidad)}</td>
                                                <td className="px-3 py-1.5">
                                                    <ChipEstado estado={t.estado} />
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">{t.usuario?.name ?? '—'}</td>
                                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-0.5">
                                                        {can('inventario.transferencias.ver') && (
                                                            <Button asChild variant="ghost" size="icon" className="h-7 w-7" title="Ver detalle">
                                                                <Link href={`/inventario/transferencias/${t.id}`} aria-label={`Ver ${t.numero}`}>
                                                                    <Eye className="h-3.5 w-3.5" />
                                                                </Link>
                                                            </Button>
                                                        )}
                                                        {t.estado === 'BORRADOR' && can('inventario.transferencias.edit') && (
                                                            <Button asChild variant="ghost" size="icon" className="h-7 w-7" title="Editar">
                                                                <Link href={`/inventario/transferencias/${t.id}/edit`} aria-label={`Editar ${t.numero}`}>
                                                                    <Pencil className="h-3.5 w-3.5" />
                                                                </Link>
                                                            </Button>
                                                        )}
                                                        {t.estado === 'BORRADOR' && can('inventario.transferencias.enviar') && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7"
                                                                title="Enviar (descuenta del origen)"
                                                                aria-label={`Enviar ${t.numero}`}
                                                                onClick={() => abrirAccion('enviar', t)}
                                                            >
                                                                <Send className="h-3.5 w-3.5" />
                                                            </Button>
                                                        )}
                                                        {t.estado === 'ENVIADO' && can('inventario.transferencias.recibir') && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7"
                                                                title="Recibir (suma al destino)"
                                                                aria-label={`Recibir ${t.numero}`}
                                                                onClick={() => abrirAccion('recibir', t)}
                                                            >
                                                                <PackageCheck className="h-3.5 w-3.5" />
                                                            </Button>
                                                        )}
                                                        {(t.estado === 'BORRADOR' || t.estado === 'ENVIADO') && can('inventario.transferencias.cancelar') && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                                title="Cancelar"
                                                                aria-label={`Cancelar ${t.numero}`}
                                                                onClick={() => abrirAccion('cancelar', t)}
                                                            >
                                                                <Ban className="h-3.5 w-3.5" />
                                                            </Button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {transferencias?.total > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <span>
                                <span className="font-mono tabular-nums">
                                    {transferencias.from}–{transferencias.to}
                                </span>{' '}
                                de <span className="font-mono tabular-nums">{cant(transferencias.total)}</span>
                            </span>
                            <div className="flex items-center gap-2">
                                <span className="font-mono tabular-nums">
                                    {transferencias.current_page} / {transferencias.last_page}
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(transferencias.prev_page_url)}
                                    disabled={!transferencias.prev_page_url}
                                    aria-label="Página anterior"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(transferencias.next_page_url)}
                                    disabled={!transferencias.next_page_url}
                                    aria-label="Página siguiente"
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Confirmación de enviar / recibir / cancelar */}
            <AccionTransferenciaDialog accion={accion} onClose={() => setAccion(null)} onDone={() => router.reload({ only: ['transferencias', 'porEstado'] })} />
        </AppLayout>
    );
}
