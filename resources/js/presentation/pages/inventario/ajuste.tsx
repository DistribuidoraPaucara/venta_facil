/**
 * Página: Ajustes de stock (/inventario/ajuste)
 *
 * Historial de ajustes de inventario (correcciones por conteo, donaciones, errores…): qué entró y qué salió,
 * con filtros en el servidor. Los ajustes nuevos se registran en /inventario/ajuste/nuevo o en la tabla editable.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import AnularAjusteDialog from '@/presentation/components/ajustes/AnularAjusteDialog';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ArrowDownToLine,
    ArrowUpFromLine,
    Ban,
    CalendarRange,
    ChevronLeft,
    ChevronRight,
    Eye,
    Loader2,
    Plus,
    Printer,
    Search,
    SlidersHorizontal,
    Table2,
    X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

interface Ajuste {
    id: number;
    numero: string;
    estado: 'procesado' | 'anulado' | 'pendiente';
    observacion: string | null;
    tipos: string[];
    cantidad_productos: number;
    cantidad_entradas: number;
    cantidad_salidas: number;
    productos: string[];
    productos_mas: number;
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
    almacen_id?: string | number;
    estado?: string;
    sentido?: string;
    fecha_desde?: string;
    fecha_hasta?: string;
    per_page?: string | number;
}

interface PageProps extends InertiaPageProps {
    ajustes: Paginacion<Ajuste>;
    almacenes: Array<{ id: number; nombre: string }>;
    estadisticas: { mes: number; entradas_mes: number; salidas_mes: number; anulados: number };
    filtros: Filtros;
    puede_anular: boolean;
    flash?: { success?: string };
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Ajustes de stock', href: '/inventario/ajuste' },
];

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const num = (v: unknown) => (Number(v) || 0).toLocaleString('es-BO', { maximumFractionDigits: 4 });
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export default function AjustesIndex() {
    const { props } = usePage<PageProps>();
    const { ajustes, almacenes, estadisticas, filtros, puede_anular, flash } = props;
    const { can } = useAuth();

    const [busqueda, setBusqueda] = useState(filtros.search ?? '');
    const [cargando, setCargando] = useState(false);
    const [anular, setAnular] = useState<Ajuste | null>(null);
    const [imprimir, setImprimir] = useState<Ajuste | null>(null);

    useEffect(() => {
        const quitarInicio = router.on('start', () => setCargando(true));
        const quitarFin = router.on('finish', () => setCargando(false));
        return () => {
            quitarInicio();
            quitarFin();
        };
    }, []);

    useEffect(() => {
        if (flash?.success) toast.success(flash.success);
    }, [flash?.success]);

    if (!can('inventario.ajuste.form')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso denegado" />
                <div className="p-6 text-center text-sm text-muted-foreground">No tienes permisos para acceder a esta página.</div>
            </AppLayout>
        );
    }

    const filas = ajustes?.data ?? [];
    const mes = new Date().toLocaleDateString('es-ES', { month: 'long' });

    const visitar = (cambios: Filtros) => {
        const f = { ...filtros, ...cambios };
        const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null && v !== ''));
        router.get('/inventario/ajuste', params, { preserveState: true, preserveScroll: true, replace: true });
    };
    const limpiar = () => {
        setBusqueda('');
        router.get('/inventario/ajuste', {}, { preserveState: true, replace: true });
    };
    const hayFiltros = !!(filtros.search || filtros.almacen_id || filtros.estado || filtros.sentido || filtros.fecha_desde || filtros.fecha_hasta);
    const irAPagina = (url: string | null) => url && router.get(url, {}, { preserveState: true, preserveScroll: true, replace: true });

    // Tarjetas que filtran (clic de nuevo para quitar)
    const filtroTarjeta = (activa: boolean, cambios: Filtros, quitar: Filtros) => (
        {
            'aria-pressed': activa,
            onClick: () => visitar(activa ? quitar : cambios),
            className: cn(
                'rounded-lg text-left transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&>div]:h-full [&>div]:transition-colors hover:[&>div]:border-foreground/25',
                activa && '[&>div]:border-foreground/60 [&>div]:ring-1 [&>div]:ring-foreground/20',
            ),
        }
    );
    const inicioMes = (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    })();
    const delMesActivo = filtros.fecha_desde === inicioMes && !filtros.fecha_hasta && !filtros.sentido && !filtros.estado;
    const entradasActivo = filtros.sentido === 'entrada';
    const salidasActivo = filtros.sentido === 'salida';
    const anuladosActivo = filtros.estado === 'anulado';

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Ajustes de stock" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Ajustes de stock"
                    description="Correcciones de inventario: conteos físicos, donaciones, errores de carga"
                    actions={
                        can('inventario.ajuste.procesar') && (
                            <>
                                <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                                    <Link href="/inventario/ajuste-tabla" title="Ajustar muchos productos del almacén en una planilla">
                                        <Table2 className="h-3.5 w-3.5" /> Tabla editable
                                    </Link>
                                </Button>
                                <Button asChild size="sm" className="h-8 gap-1.5">
                                    <Link href="/inventario/ajuste/nuevo">
                                        <Plus className="h-3.5 w-3.5" /> Nuevo ajuste
                                    </Link>
                                </Button>
                            </>
                        )
                    }
                />

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <button type="button" {...filtroTarjeta(delMesActivo, { fecha_desde: inicioMes, fecha_hasta: '', sentido: '', estado: '' }, { fecha_desde: '' })}>
                        <StatTile
                            className="md:col-span-1"
                            label={`Ajustes de ${mes}`}
                            icon={CalendarRange}
                            value={num(estadisticas.mes)}
                            hint={delMesActivo ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : 'Vigentes (sin anulados)'}
                        />
                    </button>
                    <button type="button" {...filtroTarjeta(entradasActivo, { sentido: 'entrada' }, { sentido: '' })}>
                        <StatTile
                            className="md:col-span-1"
                            label={`Entradas de ${mes}`}
                            icon={ArrowDownToLine}
                            accent={estadisticas.entradas_mes ? 'emerald' : undefined}
                            value={estadisticas.entradas_mes ? `+${num(estadisticas.entradas_mes)}` : "0"}
                            hint={entradasActivo ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : 'Unidades sumadas al stock'}
                        />
                    </button>
                    <button type="button" {...filtroTarjeta(salidasActivo, { sentido: 'salida' }, { sentido: '' })}>
                        <StatTile
                            className="md:col-span-1"
                            label={`Salidas de ${mes}`}
                            icon={ArrowUpFromLine}
                            accent={estadisticas.salidas_mes ? 'red' : undefined}
                            value={estadisticas.salidas_mes ? `−${num(estadisticas.salidas_mes)}` : "0"}
                            hint={salidasActivo ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : 'Unidades restadas del stock'}
                        />
                    </button>
                    <button type="button" {...filtroTarjeta(anuladosActivo, { estado: 'anulado' }, { estado: '' })}>
                        <StatTile
                            className="md:col-span-1"
                            label="Anulados"
                            icon={Ban}
                            value={num(estadisticas.anulados)}
                            hint={anuladosActivo ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : 'Revertidos (sin efecto en stock)'}
                        />
                    </button>
                </div>

                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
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
                                aria-label="Buscar ajuste"
                            />
                        </form>
                        <select value={filtros.almacen_id ?? ''} onChange={(e) => visitar({ almacen_id: e.target.value })} className={cn(inputDenso, 'max-w-[10rem]')} aria-label="Almacén">
                            <option value="">Todos los almacenes</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>
                        <select value={filtros.estado ?? ''} onChange={(e) => visitar({ estado: e.target.value })} className={cn(inputDenso, 'max-w-[9rem]')} aria-label="Estado">
                            <option value="">Todos</option>
                            <option value="procesado">Vigentes</option>
                            <option value="anulado">Anulados</option>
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
                                <SlidersHorizontal className="h-8 w-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">{hayFiltros ? 'Sin resultados' : 'Aún no hay ajustes'}</p>
                                <p className="text-xs text-muted-foreground">
                                    {hayFiltros ? 'Ningún ajuste coincide con los filtros.' : 'Registra uno cuando el stock del sistema no coincida con el real.'}
                                </p>
                                {hayFiltros ? (
                                    <Button type="button" variant="outline" size="sm" className="mt-1 h-7" onClick={limpiar}>
                                        Limpiar filtros
                                    </Button>
                                ) : (
                                    can('inventario.ajuste.procesar') && (
                                        <Button asChild size="sm" className="mt-1 h-7 gap-1.5">
                                            <Link href="/inventario/ajuste/nuevo">
                                                <Plus className="h-3.5 w-3.5" /> Nuevo ajuste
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
                                        <th className={cn(th, 'text-right')}>Entró</th>
                                        <th className={cn(th, 'text-right')}>Salió</th>
                                        <th className={th}>Almacén</th>
                                        <th className={th}>Usuario</th>
                                        <th className={cn(th, 'text-right')}>Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((a) => {
                                        const anulado = a.estado === 'anulado';
                                        return (
                                            <tr key={a.id} className={cn('hover:bg-muted/40', anulado && 'text-muted-foreground')}>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    <Link href={`/inventario/ajustes/${a.id}`} className={cn('font-mono text-xs font-medium hover:underline', anulado && 'line-through')}>
                                                        {a.numero}
                                                    </Link>
                                                    {anulado && (
                                                        <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                                                            <Ban className="h-3 w-3" /> Anulado
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    {a.created_at ? (
                                                        <>
                                                            <div className="tabular-nums">{fecha(a.created_at)}</div>
                                                            <div className="text-[11px] text-muted-foreground tabular-nums">{hora(a.created_at)}</div>
                                                        </>
                                                    ) : (
                                                        '—'
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <div className="flex flex-wrap gap-1">
                                                        {a.tipos.length ? (
                                                            a.tipos.map((t) => (
                                                                <span key={t} className="inline-flex rounded border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap">
                                                                    {t}
                                                                </span>
                                                            ))
                                                        ) : (
                                                            <span className="text-muted-foreground">—</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="max-w-[18rem] px-3 py-1.5">
                                                    <div className="truncate" title={a.productos.join(', ')}>
                                                        {a.productos.length ? a.productos.join(', ') : <span className="text-muted-foreground">—</span>}
                                                    </div>
                                                    <div className="truncate text-[11px] text-muted-foreground" title={a.observacion ?? undefined}>
                                                        {a.productos_mas > 0 && <span className="font-medium">+{a.productos_mas} más · </span>}
                                                        {a.observacion ?? `${num(a.cantidad_productos)} producto(s)`}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                                    {a.cantidad_entradas > 0 ? (
                                                        <span className={cn(!anulado && 'text-emerald-700 dark:text-emerald-400')}>+{num(a.cantidad_entradas)}</span>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                                    {a.cantidad_salidas > 0 ? (
                                                        <span className={cn(!anulado && 'text-red-600 dark:text-red-400')}>−{num(a.cantidad_salidas)}</span>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">{a.almacen?.nombre ?? '—'}</td>
                                                <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">{a.user?.name ?? '—'}</td>
                                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-0.5">
                                                        <Button asChild variant="ghost" size="icon" className="h-7 w-7" title="Ver detalle">
                                                            <Link href={`/inventario/ajustes/${a.id}`} aria-label={`Ver ${a.numero}`}>
                                                                <Eye className="h-3.5 w-3.5" />
                                                            </Link>
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7"
                                                            title="Imprimir"
                                                            aria-label={`Imprimir ${a.numero}`}
                                                            onClick={() => setImprimir(a)}
                                                        >
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </Button>
                                                        {puede_anular && a.estado === 'procesado' && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                                title="Anular (revierte el stock)"
                                                                aria-label={`Anular ${a.numero}`}
                                                                onClick={() => setAnular(a)}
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

                    {ajustes?.total > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <div className="flex items-center gap-2">
                                <span>
                                    <span className="font-mono tabular-nums">
                                        {ajustes.from}–{ajustes.to}
                                    </span>{' '}
                                    de <span className="font-mono tabular-nums">{num(ajustes.total)}</span>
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
                                    {ajustes.current_page} / {ajustes.last_page}
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(ajustes.prev_page_url)}
                                    disabled={!ajustes.prev_page_url}
                                    aria-label="Página anterior"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(ajustes.next_page_url)}
                                    disabled={!ajustes.next_page_url}
                                    aria-label="Página siguiente"
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <AnularAjusteDialog ajuste={anular} onClose={() => setAnular(null)} onDone={() => router.reload({ only: ['ajustes', 'estadisticas'] })} />

            {imprimir && (
                <OutputSelectionModal
                    isOpen
                    onClose={() => setImprimir(null)}
                    documentoId={imprimir.id}
                    tipoDocumento="ajuste"
                    documentoInfo={{ numero: imprimir.numero, fecha: imprimir.created_at ? new Date(imprimir.created_at).toLocaleDateString('es-ES') : undefined }}
                />
            )}
        </AppLayout>
    );
}
