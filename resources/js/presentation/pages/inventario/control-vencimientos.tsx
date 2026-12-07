/**
 * Página: Control de vencimientos (/inventario/control-vencimientos)
 *
 * Todos los lotes con fecha de vencimiento, con filtros, orden y paginación en el servidor.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile, type StatAccent } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    AlertOctagon,
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    CalendarCheck,
    CalendarClock,
    CalendarX2,
    ChevronLeft,
    ChevronRight,
    Loader2,
    PackageSearch,
    Printer,
    Search,
    X,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

type EstadoVencimiento = 'vencido' | 'critico' | 'urgente' | 'atencion' | 'vigente';
type OrdenLista = 'vencimiento' | 'producto' | 'almacen' | 'stock';

const ESTADOS_ORDEN: EstadoVencimiento[] = ['vencido', 'critico', 'urgente', 'atencion', 'vigente'];

// Una sola fuente de etiquetas, colores e iconos: tarjetas, chips y filtro usan lo mismo
const ESTADOS: Record<EstadoVencimiento, { titulo: string; rango: string; icon: LucideIcon; accent?: StatAccent; texto: string; chip: string }> = {
    vencido: {
        titulo: 'Vencidos',
        rango: 'Fecha ya pasada',
        icon: CalendarX2,
        accent: 'red',
        texto: 'text-red-600 dark:text-red-400',
        chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
    },
    critico: {
        titulo: 'Crítico',
        rango: '0 a 7 días',
        icon: AlertOctagon,
        accent: 'rose',
        texto: 'text-rose-600 dark:text-rose-400',
        chip: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300',
    },
    urgente: {
        titulo: 'Urgente',
        rango: '8 a 15 días',
        icon: AlertTriangle,
        accent: 'orange',
        texto: 'text-orange-600 dark:text-orange-400',
        chip: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300',
    },
    atencion: {
        titulo: 'Atención',
        rango: '16 a 30 días',
        icon: CalendarClock,
        texto: 'text-amber-600 dark:text-amber-400',
        chip: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
    },
    vigente: {
        titulo: 'Vigente',
        rango: 'Más de 30 días',
        icon: CalendarCheck,
        accent: 'emerald',
        texto: 'text-muted-foreground',
        chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
    },
};

interface ProductoVencimiento {
    id: number;
    producto: { id: number; nombre: string; sku: string; codigo_barra: string | null; categoria: { nombre: string } };
    almacen: { id: number; nombre: string };
    sector: { id: number | null; nombre: string | null };
    lote: string | null;
    stock_actual: number;
    cantidad_disponible: number;
    cantidad_reservada: number;
    fecha_vencimiento: string;
    dias_para_vencer: number;
    estado_vencimiento: EstadoVencimiento;
}

interface Opcion {
    id: number;
    nombre: string;
}

// Paginador de Laravel (LengthAwarePaginator serializado)
interface Paginacion<T> {
    data: T[];
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number | null;
    to: number | null;
    prev_page_url: string | null;
    next_page_url: string | null;
}

interface PageProps extends InertiaPageProps {
    productos: Paginacion<ProductoVencimiento>;
    estadisticas: Record<EstadoVencimiento, number>;
    almacenes: Opcion[];
    sectores: Opcion[];
    filters: {
        almacen_id: number | null;
        sector_id: number | null;
        estado: string;
        busqueda: string;
        solo_con_stock: boolean;
        per_page: number;
        orden: OrdenLista;
        direccion: 'asc' | 'desc';
    };
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Control de vencimientos', href: '/inventario/control-vencimientos' },
];

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const cant = (n: number | string | undefined | null) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });

// 'YYYY-MM-DD' se interpreta como fecha local (no UTC), así no se corre de día
const formatearFecha = (fecha: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
    const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(fecha);
    return date.toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric' });
};

// Días para vencer: negativos se leen como "hace N d" (no como "-N d")
const textoDias = (dias: number) => {
    const n = Math.round(dias);
    if (n < 0) return `hace ${Math.abs(n)} d`;
    if (n === 0) return 'hoy';
    return `en ${n} d`;
};

function ChipEstado({ estado }: { estado: EstadoVencimiento }) {
    const e = ESTADOS[estado];
    if (!e) return <span className="text-muted-foreground">—</span>;
    const Icon = e.icon;
    return (
        <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', e.chip)}>
            <Icon className="h-3 w-3" />
            {estado === 'vencido' ? 'Vencido' : e.titulo}
        </span>
    );
}

export default function ControlVencimientos() {
    const { props } = usePage<PageProps>();
    const { productos: paginacion, estadisticas, almacenes, sectores, filters } = props;
    const productos = Array.isArray(paginacion?.data) ? paginacion.data : [];
    const { can } = useAuth();

    const [busqueda, setBusqueda] = useState(filters.busqueda || '');
    const [cargando, setCargando] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);

    // Indicador mientras Inertia recarga la lista (filtros, orden, página)
    useEffect(() => {
        const quitarInicio = router.on('start', () => setCargando(true));
        const quitarFin = router.on('finish', () => setCargando(false));
        return () => {
            quitarInicio();
            quitarFin();
        };
    }, []);

    if (!can('inventario.proximos-vencer')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso denegado" />
                <div className="p-6 text-center text-sm text-muted-foreground">No tienes permisos para acceder a esta página.</div>
            </AppLayout>
        );
    }

    // Los filtros vigentes salen de la URL (props); cada cambio visita la lista con los nuevos valores
    const estado = filters.estado || 'todos';
    const orden: OrdenLista = filters.orden || 'vencimiento';
    const direccion = filters.direccion || 'asc';
    const soloConStock = filters.solo_con_stock ?? true;

    const visitar = (
        cambios: Partial<{
            busqueda: string;
            almacen_id: number | null;
            sector_id: number | null;
            estado: string;
            solo_con_stock: boolean;
            per_page: number;
            orden: OrdenLista;
            direccion: 'asc' | 'desc';
        }>,
    ) => {
        const f = {
            busqueda: filters.busqueda || '',
            almacen_id: filters.almacen_id,
            sector_id: filters.sector_id,
            estado,
            solo_con_stock: soloConStock,
            per_page: filters.per_page || 25,
            orden,
            direccion,
            ...cambios,
        };
        const params = new URLSearchParams();
        if (f.busqueda) params.append('busqueda', f.busqueda);
        if (f.almacen_id) params.append('almacen_id', String(f.almacen_id));
        if (f.sector_id) params.append('sector_id', String(f.sector_id));
        if (f.estado && f.estado !== 'todos') params.append('estado', f.estado);
        // El servidor toma "solo con stock" por defecto: hay que mandar false explícito para verlos todos
        params.append('solo_con_stock', f.solo_con_stock ? '1' : '0');
        params.append('per_page', String(f.per_page));
        params.append('orden', f.orden);
        params.append('direccion', f.direccion);
        router.get(`/inventario/control-vencimientos?${params.toString()}`, {}, { preserveState: true, replace: true });
    };

    // Clic en una tarjeta: filtra por ese estado; si ya estaba activo, vuelve a "todos"
    const filtrarPorEstado = (valor: EstadoVencimiento) => visitar({ estado: estado === valor ? 'todos' : valor });

    // Clic en un encabezado: ordena por esa columna; si ya era la activa, alterna asc/desc
    const ordenarPor = (columna: OrdenLista) => visitar({ orden: columna, direccion: orden === columna && direccion === 'asc' ? 'desc' : 'asc' });

    // Enlace a merma o ajuste con el almacén y el producto ya preseleccionados.
    // El lote concreto lo elige la pantalla destino (no se preselecciona).
    const urlAccionLote = (lote: ProductoVencimiento, destino: 'merma' | 'ajuste') => {
        const codigo = lote.producto.codigo_barra || lote.producto.sku || '';
        const params = new URLSearchParams({ almacen_id: String(lote.almacen.id) });
        if (codigo) params.append('buscar', codigo);
        const ruta = destino === 'merma' ? '/inventario/mermas/registrar' : '/inventario/ajuste-tabla';
        return `${ruta}?${params.toString()}`;
    };

    // Cambiar de página conserva los filtros actuales (vienen en la URL de Laravel)
    const irAPagina = (url: string | null) => {
        if (!url) return;
        router.get(url, {}, { preserveState: true, preserveScroll: true, replace: true });
    };

    const limpiarFiltros = () => {
        setBusqueda('');
        router.get('/inventario/control-vencimientos');
    };

    const hayFiltros =
        !!filters.busqueda || !!filters.almacen_id || !!filters.sector_id || estado !== 'todos' || !soloConStock;

    const totalLotes = ESTADOS_ORDEN.reduce((s, k) => s + (estadisticas?.[k] ?? 0), 0);
    const puedeMerma = can('inventario.mermas.registrar');
    const puedeAjuste = can('inventario.ajuste.form');

    const Encabezado = ({ columna, children, className }: { columna: OrdenLista; children: ReactNode; className?: string }) => {
        const activa = orden === columna;
        const Icono = activa ? (direccion === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
        return (
            <th className={cn(th, className)} aria-sort={activa ? (direccion === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button
                    type="button"
                    onClick={() => ordenarPor(columna)}
                    className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', activa && 'text-foreground')}
                >
                    {children}
                    <Icono className={cn('h-3 w-3', !activa && 'opacity-40')} />
                </button>
            </th>
        );
    };

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Control de vencimientos" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Control de vencimientos"
                    description="Todos los lotes con fecha de vencimiento, del más próximo al más lejano"
                    actions={
                        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setIsModalOpen(true)}>
                            <Printer className="h-3.5 w-3.5" /> Imprimir
                        </Button>
                    }
                />

                {/* Cada tarjeta filtra por su estado (clic de nuevo para quitar el filtro) */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    {ESTADOS_ORDEN.map((k) => {
                        const e = ESTADOS[k];
                        const valor = estadisticas?.[k] ?? 0;
                        const activa = estado === k;
                        return (
                            <button
                                key={k}
                                type="button"
                                aria-pressed={activa}
                                onClick={() => filtrarPorEstado(k)}
                                title={activa ? 'Quitar filtro' : `Ver solo ${e.titulo.toLowerCase()}`}
                                className={cn(
                                    'group relative rounded-lg text-left transition-shadow hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&>div]:h-full [&>div]:transition-colors hover:[&>div]:border-foreground/25',
                                    activa && '[&>div]:border-foreground/60 [&>div]:ring-1 [&>div]:ring-foreground/20',
                                )}
                            >
                                <StatTile
                                    className="md:col-span-1"
                                    label={e.titulo}
                                    icon={e.icon}
                                    accent={valor ? e.accent : undefined}
                                    value={k === 'atencion' && valor ? <span className={e.texto}>{cant(valor)}</span> : cant(valor)}
                                    hint={activa ? <span className="font-medium text-foreground">Filtrando · clic para quitar</span> : e.rango}
                                />
                            </button>
                        );
                    })}
                </div>

                <div className={cn('overflow-hidden rounded-lg border bg-card shadow-xs')}>
                    {/* Barra de filtros: búsqueda con Enter; selects y toggles se aplican al instante */}
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <form
                            className="relative min-w-[14rem] flex-1"
                            onSubmit={(e) => {
                                e.preventDefault();
                                visitar({ busqueda: busqueda.trim() });
                            }}
                        >
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busqueda}
                                onChange={(e) => {
                                    setBusqueda(e.target.value);
                                    // Al borrar con la "x" del buscador se quita el filtro sin esperar Enter
                                    if (e.target.value === '' && filters.busqueda) visitar({ busqueda: '' });
                                }}
                                placeholder="ID, SKU, código o nombre · Enter para buscar"
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar producto"
                            />
                        </form>

                        <select
                            value={filters.almacen_id ?? ''}
                            onChange={(e) => visitar({ almacen_id: e.target.value ? Number(e.target.value) : null })}
                            className={cn(inputDenso, 'max-w-[11rem]')}
                            aria-label="Almacén"
                        >
                            <option value="">Todos los almacenes</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>

                        {sectores.length > 0 && (
                            <select
                                value={filters.sector_id ?? ''}
                                onChange={(e) => visitar({ sector_id: e.target.value ? Number(e.target.value) : null })}
                                className={cn(inputDenso, 'max-w-[11rem]')}
                                aria-label="Sector"
                            >
                                <option value="">Todos los sectores</option>
                                {sectores.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.nombre}
                                    </option>
                                ))}
                            </select>
                        )}

                        <button
                            type="button"
                            aria-pressed={soloConStock}
                            onClick={() => visitar({ solo_con_stock: !soloConStock })}
                            className={cn(
                                'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                                soloConStock ? 'border-foreground/30 bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                        >
                            <span className={cn('h-2 w-2 rounded-full border', soloConStock ? 'border-emerald-500 bg-emerald-500' : 'border-muted-foreground')} />
                            Solo con stock
                        </button>

                        {estado !== 'todos' && ESTADOS[estado as EstadoVencimiento] && (
                            <button
                                type="button"
                                onClick={() => visitar({ estado: 'todos' })}
                                className="inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs text-foreground hover:bg-muted"
                                title="Quitar filtro de estado"
                            >
                                Estado: {ESTADOS[estado as EstadoVencimiento].titulo}
                                <X className="h-3.5 w-3.5 text-muted-foreground" />
                            </button>
                        )}

                        {hayFiltros && (
                            <button
                                type="button"
                                onClick={limpiarFiltros}
                                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" /> Limpiar
                            </button>
                        )}

                        <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                            {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            <span className="font-mono tabular-nums">{cant(paginacion?.total ?? 0)}</span> de{' '}
                            <span className="font-mono tabular-nums">{cant(totalLotes)}</span> lotes
                        </div>
                    </div>

                    <div className={cn('overflow-x-auto transition-opacity', cargando && 'opacity-60')} aria-busy={cargando}>
                        {productos.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                                <PackageSearch className="h-8 w-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">Sin resultados</p>
                                <p className="text-xs text-muted-foreground">No hay lotes que coincidan con los filtros seleccionados.</p>
                                {hayFiltros && (
                                    <Button type="button" variant="outline" size="sm" className="mt-1 h-7" onClick={limpiarFiltros}>
                                        Limpiar filtros
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <Encabezado columna="producto">Producto</Encabezado>
                                        <Encabezado columna="almacen">Almacén · sector</Encabezado>
                                        <th className={th}>Lote</th>
                                        <Encabezado columna="stock" className="text-right [&>button]:flex-row-reverse">
                                            Stock
                                        </Encabezado>
                                        <Encabezado columna="vencimiento">Vence</Encabezado>
                                        <th className={th}>Estado</th>
                                        {(puedeMerma || puedeAjuste) && <th className={cn(th, 'text-right')}>Acciones</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {productos.map((p) => {
                                        const e = ESTADOS[p.estado_vencimiento];
                                        return (
                                            <tr key={p.id} className="hover:bg-muted/40">
                                                <td className="px-3 py-1.5">
                                                    <div className="font-medium">{p.producto.nombre}</div>
                                                    <div className="font-mono text-[11px] text-muted-foreground">
                                                        #{p.producto.id}
                                                        {(p.producto.codigo_barra || p.producto.sku) && ` · ${p.producto.codigo_barra || p.producto.sku}`}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    <div>{p.almacen.nombre}</div>
                                                    {p.sector?.nombre && <div className="text-[11px] text-muted-foreground">{p.sector.nombre}</div>}
                                                </td>
                                                <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                                                    {p.lote || <span className="font-sans text-muted-foreground">Sin lote</span>}
                                                </td>
                                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                    <div className={cn('font-mono font-semibold tabular-nums', Number(p.stock_actual) <= 0 && 'text-muted-foreground')}>
                                                        {cant(p.stock_actual)}
                                                    </div>
                                                    {Number(p.cantidad_reservada) > 0 && (
                                                        <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                                            disp. {cant(p.cantidad_disponible)} · res. {cant(p.cantidad_reservada)}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    <div className="tabular-nums">{formatearFecha(p.fecha_vencimiento)}</div>
                                                    <div className={cn('text-[11px] font-medium tabular-nums', e?.texto ?? 'text-muted-foreground')}>
                                                        {textoDias(p.dias_para_vencer)}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <ChipEstado estado={p.estado_vencimiento} />
                                                </td>
                                                {(puedeMerma || puedeAjuste) && (
                                                    <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                        <div className="inline-flex gap-1">
                                                            {puedeMerma && (
                                                                <Link
                                                                    href={urlAccionLote(p, 'merma')}
                                                                    className="rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                    title="Registrar merma de este producto en el mismo almacén"
                                                                >
                                                                    Merma
                                                                </Link>
                                                            )}
                                                            {puedeAjuste && (
                                                                <Link
                                                                    href={urlAccionLote(p, 'ajuste')}
                                                                    className="rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                    title="Ajustar stock de este producto en el mismo almacén"
                                                                >
                                                                    Ajustar
                                                                </Link>
                                                            )}
                                                        </div>
                                                    </td>
                                                )}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {paginacion?.total > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <span>
                                <span className="font-mono tabular-nums">
                                    {paginacion.from}–{paginacion.to}
                                </span>{' '}
                                de <span className="font-mono tabular-nums">{cant(paginacion.total)}</span>
                            </span>
                            <div className="flex items-center gap-2">
                                <label className="flex items-center gap-1.5">
                                    Por página
                                    <select
                                        value={filters.per_page || 25}
                                        onChange={(e) => visitar({ per_page: Number(e.target.value) })}
                                        className={cn(inputDenso, 'h-7 px-1.5 text-xs md:text-xs!')}
                                    >
                                        <option value={25}>25</option>
                                        <option value={50}>50</option>
                                        <option value={100}>100</option>
                                    </select>
                                </label>
                                <span className="font-mono tabular-nums">
                                    {paginacion.current_page} / {paginacion.last_page}
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(paginacion.prev_page_url)}
                                    disabled={!paginacion.prev_page_url}
                                    aria-label="Página anterior"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => irAPagina(paginacion.next_page_url)}
                                    disabled={!paginacion.next_page_url}
                                    aria-label="Página siguiente"
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Modal de impresión */}
            <OutputSelectionModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} documentoId={0} tipoDocumento="control-vencimientos" />
        </AppLayout>
    );
}
