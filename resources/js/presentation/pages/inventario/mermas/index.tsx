/**
 * Página: Mermas (/inventario/mermas)
 *
 * Productos dados de baja por vencimiento, daño, robo, etc. Si el tipo requiere aprobación y quien la registra
 * no puede aprobar, la merma queda pendiente y no descuenta stock hasta que se aprueba.
 * Filtros en el servidor. Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile, type StatAccent } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import AccionMermaDialog, { type TipoAccionMerma } from '@/presentation/components/mermas/AccionMermaDialog';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    Ban,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Eye,
    Loader2,
    PackageMinus,
    Plus,
    Printer,
    Search,
    Wallet,
    X,
    XCircle,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';

type Estado = 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';

interface Merma {
    id: number;
    numero: string;
    tipo_merma: string;
    cantidad_productos: number;
    unidades: number;
    productos: string[];
    productos_mas: number;
    costo_total: number;
    motivo: string | null;
    estado: Estado;
    created_at: string | null;
    almacen: { id: number; nombre: string } | null;
    user: { id: number; name: string } | null;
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
    tipo_merma?: string;
    estado?: string;
    almacen_id?: string | number;
    fecha_desde?: string;
    fecha_hasta?: string;
    per_page?: string | number;
}

interface PageProps extends InertiaPageProps {
    mermas: Paginacion<Merma>;
    almacenes: Array<{ id: number; nombre: string }>;
    tipos: Array<{ clave: string; label: string }>;
    estadisticas: {
        total_mermas: number;
        total_pendientes: number;
        total_aprobadas: number;
        total_rechazadas: number;
        costo_total_mes: number;
    };
    filtros: Filtros;
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Mermas', href: '/inventario/mermas' },
];

// Estado: siempre icono + texto; el color solo refuerza
const ESTADOS: Record<Estado, { label: string; plural: string; icon: LucideIcon; accent?: StatAccent; ambar?: boolean; chip: string; hint: string }> = {
    PENDIENTE: {
        label: 'Pendiente',
        plural: 'Pendientes',
        icon: Clock,
        ambar: true,
        chip: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
        hint: 'Esperan aprobación, aún no descuentan stock',
    },
    APROBADO: {
        label: 'Aprobada',
        plural: 'Aprobadas',
        icon: CheckCircle2,
        accent: 'emerald',
        chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
        hint: 'Ya se descontaron del stock',
    },
    RECHAZADO: {
        label: 'Rechazada',
        plural: 'Rechazadas',
        icon: Ban,
        accent: 'red',
        chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
        hint: 'No movieron stock',
    },
};
const ORDEN_ESTADOS: Estado[] = ['PENDIENTE', 'APROBADO', 'RECHAZADO'];
const TOTAL_ESTADO: Record<Estado, keyof PageProps['estadisticas']> = {
    PENDIENTE: 'total_pendientes',
    APROBADO: 'total_aprobadas',
    RECHAZADO: 'total_rechazadas',
};

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });
const bs = (n: number | string | null | undefined) =>
    `Bs ${Number(n ?? 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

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

export default function MermasIndex() {
    const { props } = usePage<PageProps>();
    const { mermas, almacenes, tipos, estadisticas, filtros } = props;
    const { can } = useAuth();

    const [busqueda, setBusqueda] = useState(filtros.search ?? '');
    const [cargando, setCargando] = useState(false);
    const [accion, setAccion] = useState<{ tipo: TipoAccionMerma; merma: Merma } | null>(null);
    const [imprimir, setImprimir] = useState<Merma | null>(null);

    useEffect(() => {
        const quitarInicio = router.on('start', () => setCargando(true));
        const quitarFin = router.on('finish', () => setCargando(false));
        return () => {
            quitarInicio();
            quitarFin();
        };
    }, []);

    if (!can('inventario.mermas.index')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso denegado" />
                <div className="p-6 text-center text-sm text-muted-foreground">No tienes permisos para acceder a esta página.</div>
            </AppLayout>
        );
    }

    const estado = filtros.estado || '';
    const filas = mermas?.data ?? [];
    const etiquetaTipo = (clave: string) => tipos.find((t) => t.clave === clave)?.label ?? clave;

    const visitar = (cambios: Filtros) => {
        const f = { ...filtros, ...cambios };
        const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null && v !== ''));
        router.get('/inventario/mermas', params, { preserveState: true, preserveScroll: true, replace: true });
    };

    const limpiar = () => {
        setBusqueda('');
        router.get('/inventario/mermas', {}, { preserveState: true, replace: true });
    };

    const hayFiltros = !!(filtros.search || filtros.tipo_merma || filtros.almacen_id || filtros.fecha_desde || filtros.fecha_hasta || estado);

    // Las URLs de la paginación ya traen los filtros (withQueryString)
    const irAPagina = (url: string | null) => url && router.get(url, {}, { preserveState: true, preserveScroll: true, replace: true });

    const puedeVer = can('inventario.mermas.show');
    const mes = new Date().toLocaleDateString('es-ES', { month: 'long' });

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Mermas" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Mermas"
                    description="Productos dados de baja por vencimiento, daño, robo u otros motivos"
                    actions={
                        can('inventario.mermas.registrar') && (
                            <Button asChild size="sm" className="h-8 gap-1.5">
                                <Link href="/inventario/mermas/registrar">
                                    <Plus className="h-3.5 w-3.5" /> Registrar merma
                                </Link>
                            </Button>
                        )
                    }
                />

                {/* Las tarjetas de estado filtran (clic de nuevo para quitar el filtro) */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {ORDEN_ESTADOS.map((k) => {
                        const e = ESTADOS[k];
                        const valor = estadisticas?.[TOTAL_ESTADO[k]] ?? 0;
                        const activa = estado === k;
                        return (
                            <button
                                key={k}
                                type="button"
                                aria-pressed={activa}
                                onClick={() => visitar({ estado: activa ? '' : k })}
                                title={activa ? 'Quitar filtro' : `Ver solo ${e.plural.toLowerCase()}`}
                                className={cn(
                                    'rounded-lg text-left transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&>div]:h-full [&>div]:transition-colors hover:[&>div]:border-foreground/25',
                                    activa && '[&>div]:border-foreground/60 [&>div]:ring-1 [&>div]:ring-foreground/20',
                                    // Ámbar no está en STAT_ACCENTS: barra lateral propia
                                    e.ambar && valor > 0 && '[&>div]:before:absolute [&>div]:before:inset-y-0 [&>div]:before:left-0 [&>div]:before:w-1 [&>div]:before:bg-amber-500',
                                )}
                            >
                                <StatTile
                                    className="md:col-span-1"
                                    label={e.plural}
                                    icon={e.icon}
                                    accent={valor ? e.accent : undefined}
                                    value={e.ambar && valor > 0 ? <span className="text-amber-700 dark:text-amber-400">{num(valor)}</span> : num(valor)}
                                    hint={activa ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : e.hint}
                                />
                            </button>
                        );
                    })}
                    <StatTile
                        className="md:col-span-1"
                        label={`Costo de ${mes}`}
                        icon={Wallet}
                        value={bs(estadisticas?.costo_total_mes)}
                        hint="Mermas aprobadas este mes"
                    />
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
                                placeholder="Número, producto o motivo · Enter para buscar"
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar merma"
                            />
                        </form>

                        <select
                            value={filtros.tipo_merma ?? ''}
                            onChange={(e) => visitar({ tipo_merma: e.target.value })}
                            className={cn(inputDenso, 'max-w-[10rem]')}
                            aria-label="Tipo de merma"
                        >
                            <option value="">Todos los tipos</option>
                            {tipos.map((t) => (
                                <option key={t.clave} value={t.clave}>
                                    {t.label}
                                </option>
                            ))}
                        </select>
                        <select
                            value={filtros.almacen_id ?? ''}
                            onChange={(e) => visitar({ almacen_id: e.target.value })}
                            className={cn(inputDenso, 'max-w-[10rem]')}
                            aria-label="Almacén"
                        >
                            <option value="">Todos los almacenes</option>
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
                                <PackageMinus className="h-8 w-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">{hayFiltros ? 'Sin resultados' : 'Aún no hay mermas'}</p>
                                <p className="text-xs text-muted-foreground">
                                    {hayFiltros ? 'Ninguna merma coincide con los filtros.' : 'Registra una cuando un producto se venza, se dañe o se pierda.'}
                                </p>
                                {hayFiltros ? (
                                    <Button type="button" variant="outline" size="sm" className="mt-1 h-7" onClick={limpiar}>
                                        Limpiar filtros
                                    </Button>
                                ) : (
                                    can('inventario.mermas.registrar') && (
                                        <Button asChild size="sm" className="mt-1 h-7 gap-1.5">
                                            <Link href="/inventario/mermas/registrar">
                                                <Plus className="h-3.5 w-3.5" /> Registrar merma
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
                                        <th className={th}>Tipo</th>
                                        <th className={th}>Productos</th>
                                        <th className={cn(th, 'text-right')}>Unidades</th>
                                        <th className={cn(th, 'text-right')}>Costo</th>
                                        <th className={th}>Almacén</th>
                                        <th className={th}>Estado</th>
                                        <th className={th}>Usuario</th>
                                        <th className={cn(th, 'text-right')}>Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((m) => (
                                        <tr key={m.id} className="hover:bg-muted/40">
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                {puedeVer ? (
                                                    <Link href={`/inventario/mermas/${m.id}`} className="font-mono text-xs font-medium hover:underline">
                                                        {m.numero}
                                                    </Link>
                                                ) : (
                                                    <span className="font-mono text-xs font-medium">{m.numero}</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                {m.created_at ? (
                                                    <>
                                                        <div className="tabular-nums">{fecha(m.created_at)}</div>
                                                        <div className="text-[11px] text-muted-foreground tabular-nums">{hora(m.created_at)}</div>
                                                    </>
                                                ) : (
                                                    '—'
                                                )}
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                <span className="inline-flex rounded border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium">{etiquetaTipo(m.tipo_merma)}</span>
                                            </td>
                                            <td className="max-w-[18rem] px-3 py-1.5">
                                                <div className="truncate" title={m.productos.join(', ')}>
                                                    {m.productos.length ? m.productos.join(', ') : <span className="text-muted-foreground">—</span>}
                                                </div>
                                                <div className="truncate text-[11px] text-muted-foreground" title={m.motivo ?? undefined}>
                                                    {m.productos_mas > 0 && <span className="font-medium">+{m.productos_mas} más · </span>}
                                                    {m.motivo ?? `${num(m.cantidad_productos)} producto(s)`}
                                                </div>
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">{num(m.unidades)}</td>
                                            <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{bs(m.costo_total)}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">{m.almacen?.nombre ?? '—'}</td>
                                            <td className="px-3 py-1.5">
                                                <ChipEstado estado={m.estado} />
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">{m.user?.name ?? '—'}</td>
                                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-0.5">
                                                    {puedeVer && (
                                                        <Button asChild variant="ghost" size="icon" className="h-7 w-7" title="Ver detalle">
                                                            <Link href={`/inventario/mermas/${m.id}`} aria-label={`Ver ${m.numero}`}>
                                                                <Eye className="h-3.5 w-3.5" />
                                                            </Link>
                                                        </Button>
                                                    )}
                                                    {puedeVer && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7"
                                                            title="Imprimir"
                                                            aria-label={`Imprimir ${m.numero}`}
                                                            onClick={() => setImprimir(m)}
                                                        >
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                    {m.estado === 'PENDIENTE' && can('inventario.mermas.aprobar') && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7 text-muted-foreground hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400"
                                                            title="Aprobar (descuenta el stock)"
                                                            aria-label={`Aprobar ${m.numero}`}
                                                            onClick={() => setAccion({ tipo: 'aprobar', merma: m })}
                                                        >
                                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                    {m.estado === 'PENDIENTE' && can('inventario.mermas.rechazar') && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                            title="Rechazar"
                                                            aria-label={`Rechazar ${m.numero}`}
                                                            onClick={() => setAccion({ tipo: 'rechazar', merma: m })}
                                                        >
                                                            <XCircle className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {mermas?.total > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <div className="flex items-center gap-2">
                                <span>
                                    <span className="font-mono tabular-nums">
                                        {mermas.from}–{mermas.to}
                                    </span>{' '}
                                    de <span className="font-mono tabular-nums">{num(mermas.total)}</span>
                                </span>
                                <select
                                    value={String(filtros.per_page ?? 15)}
                                    onChange={(e) => visitar({ per_page: e.target.value === '15' ? '' : e.target.value })}
                                    className={cn(inputDenso, 'h-7 w-auto text-xs')}
                                    aria-label="Filas por página"
                                >
                                    {[15, 30, 50].map((n) => (
                                        <option key={n} value={n}>
                                            {n} por página
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="font-mono tabular-nums">
                                    {mermas.current_page} / {mermas.last_page}
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(mermas.prev_page_url)}
                                    disabled={!mermas.prev_page_url}
                                    aria-label="Página anterior"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(mermas.next_page_url)}
                                    disabled={!mermas.next_page_url}
                                    aria-label="Página siguiente"
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Confirmación de aprobar / rechazar */}
            <AccionMermaDialog accion={accion} onClose={() => setAccion(null)} onDone={() => router.reload({ only: ['mermas', 'estadisticas'] })} />

            {imprimir && (
                <OutputSelectionModal
                    isOpen
                    onClose={() => setImprimir(null)}
                    documentoId={imprimir.id}
                    tipoDocumento="merma"
                    documentoInfo={{
                        numero: imprimir.numero,
                        fecha: imprimir.created_at ? new Date(imprimir.created_at).toLocaleDateString('es-ES') : undefined,
                    }}
                />
            )}
        </AppLayout>
    );
}
