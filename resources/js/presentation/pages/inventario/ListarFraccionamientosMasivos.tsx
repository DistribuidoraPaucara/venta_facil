/**
 * Página: Fraccionamiento (/inventario/fraccionamientos-masivos)
 *
 * Historial de fraccionamientos (producto padre → sus productos hijo) de todos los orígenes: esta pantalla web
 * (FM-n, varios productos por operación), la app / Actualizar stock y las transferencias (FR-n, uno por operación).
 * Filtros, resumen y el detalle de cada operación al expandir la fila.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import axios from 'axios';
import { ArrowLeftRight, ArrowRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, History, Layers, Loader2, Monitor, Plus, RotateCw, Scissors, Search, Smartphone, X, type LucideIcon } from 'lucide-react';
import { Fragment, useCallback, useEffect, useState } from 'react';

interface Unidad {
    id: number;
    nombre: string;
    codigo: string;
}
interface ProductoMin {
    id: number;
    nombre: string;
    sku: string | null;
}
interface Detalle {
    id: number;
    numero_linea: number;
    cantidad_padre: string;
    cantidad_hijo: string;
    factor_conversion: string | null;
    producto_padre: ProductoMin | null;
    producto_hijo: ProductoMin | null;
    unidad_padre: Unidad | null;
    unidad_hijo: Unidad | null;
}
type Origen = 'web' | 'app' | 'transferencia';
interface Fraccionamiento {
    tipo: 'masivo' | 'individual';
    id: number;
    codigo: string;
    origen: Origen;
    fecha_fraccionamiento: string;
    razon: string;
    notas: string | null;
    almacen: { id: number; nombre: string } | null;
    sector: { id: number; nombre: string } | null;
    usuario: { id: number; name: string } | null;
    detalles: Detalle[];
}
interface Pagina {
    data: Fraccionamiento[];
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number | null;
    to: number | null;
}
interface Resumen {
    total: number;
    mes: number;
    lineas_mes: number;
    ultima: string | null;
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Fraccionamiento', href: '/inventario/fraccionamientos-masivos' },
];

const RAZONES: Record<string, string> = {
    fraccionamiento_manual: 'Manual',
    fraccionamiento_compra: 'Por compra',
    reagrupamiento: 'Reagrupamiento',
    ajuste_inventario: 'Ajuste de inventario',
};

// De dónde salió la operación (siempre con icono + texto)
const ORIGENES: Record<Origen, { label: string; icon: LucideIcon; title: string }> = {
    web: { label: 'Web', icon: Monitor, title: 'Registrado en esta pantalla (varios productos por operación)' },
    app: { label: 'App', icon: Smartphone, title: 'Registrado desde la app o desde Actualizar stock' },
    transferencia: { label: 'Transferencia', icon: ArrowLeftRight, title: 'Hecho automáticamente al transferir unidades sueltas' },
};

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const cant = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

// "hoy", "ayer", "hace N días" para la tarjeta de última operación
const haceCuanto = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso.replace(' ', 'T'));
    const dias = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
    if (dias <= 0) return 'Hoy';
    if (dias === 1) return 'Ayer';
    return `Hace ${dias} d`;
};

const FILTROS_VACIOS = { busqueda: '', origen: '', almacen_id: '', razon: '', fecha_desde: '', fecha_hasta: '' };

export default function ListarFraccionamientosMasivos() {
    const [pagina, setPagina] = useState<Pagina | null>(null);
    const [resumen, setResumen] = useState<Resumen | null>(null);
    const [almacenes, setAlmacenes] = useState<Array<{ id: number; nombre: string }>>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState(false);

    const [filtros, setFiltros] = useState(FILTROS_VACIOS);
    const [busquedaLocal, setBusquedaLocal] = useState('');
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(15);
    const [abiertos, setAbiertos] = useState<Set<string>>(new Set());

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(false);
        try {
            const params = Object.fromEntries(Object.entries({ ...filtros, page, per_page: perPage }).filter(([, v]) => v !== ''));
            const { data } = await axios.get('/api/inventario/fraccionamientos-masivos', { params });
            setPagina(data.data.pagina);
            setResumen(data.data.resumen);
        } catch {
            setError(true);
        } finally {
            setCargando(false);
        }
    }, [filtros, page, perPage]);

    useEffect(() => {
        cargar();
    }, [cargar]);

    useEffect(() => {
        axios
            .get('/api/almacenes')
            .then(({ data }) => setAlmacenes(Array.isArray(data) ? data : (data.data ?? [])))
            .catch(() => setAlmacenes([]));
    }, []);

    const aplicar = (cambios: Partial<typeof FILTROS_VACIOS>) => {
        setFiltros((f) => ({ ...f, ...cambios }));
        setPage(1);
    };

    const limpiar = () => {
        setBusquedaLocal('');
        setFiltros(FILTROS_VACIOS);
        setPage(1);
    };

    const alternar = (id: string) =>
        setAbiertos((prev) => {
            const s = new Set(prev);
            if (s.has(id)) s.delete(id);
            else s.add(id);
            return s;
        });

    const hayFiltros = Object.values(filtros).some((v) => v !== '');
    const filas = pagina?.data ?? [];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Fraccionamiento" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Fraccionamiento"
                    description="Convierte productos padre (cajas, bolsas, paquetes) en sus productos hijo · historial de la web, la app y las transferencias"
                    actions={
                        <Button asChild size="sm" className="h-8 gap-1.5">
                            <Link href="/inventario/fraccionamientos-masivos/crear">
                                <Plus className="h-3.5 w-3.5" /> Nuevo fraccionamiento
                            </Link>
                        </Button>
                    }
                />

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Operaciones" icon={History} value={cant(resumen?.total)} hint="Registradas en total" />
                    <StatTile className="md:col-span-1" label="Este mes" icon={CalendarDays} accent={resumen?.mes ? 'blue' : undefined} value={cant(resumen?.mes)} hint="Operaciones del mes" />
                    <StatTile className="md:col-span-1" label="Productos fraccionados" icon={Layers} value={cant(resumen?.lineas_mes)} hint="Líneas padre → hijo este mes" />
                    <StatTile
                        className="md:col-span-1"
                        label="Última operación"
                        icon={Scissors}
                        value={<span className="text-xl">{haceCuanto(resumen?.ultima ?? null)}</span>}
                        hint={resumen?.ultima ? fecha(resumen.ultima.replace(' ', 'T')) : 'Aún no hay operaciones'}
                    />
                </div>

                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    {/* Filtros: búsqueda con Enter; selects y fechas al cambiar */}
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <form
                            className="relative min-w-[14rem] flex-1"
                            onSubmit={(e) => {
                                e.preventDefault();
                                aplicar({ busqueda: busquedaLocal.trim() });
                            }}
                        >
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busquedaLocal}
                                onChange={(e) => {
                                    setBusquedaLocal(e.target.value);
                                    if (e.target.value === '' && filtros.busqueda) aplicar({ busqueda: '' });
                                }}
                                placeholder="N° (FM-12, FR-3), producto o SKU · Enter para buscar"
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar fraccionamiento"
                            />
                        </form>

                        <select value={filtros.origen} onChange={(e) => aplicar({ origen: e.target.value })} className={cn(inputDenso, 'max-w-[11rem]')} aria-label="Origen">
                            <option value="">Todos los orígenes</option>
                            {Object.entries(ORIGENES).map(([v, o]) => (
                                <option key={v} value={v}>
                                    {o.label}
                                </option>
                            ))}
                        </select>

                        <select value={filtros.almacen_id} onChange={(e) => aplicar({ almacen_id: e.target.value })} className={cn(inputDenso, 'max-w-[11rem]')} aria-label="Almacén">
                            <option value="">Todos los almacenes</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>

                        <select value={filtros.razon} onChange={(e) => aplicar({ razon: e.target.value })} className={cn(inputDenso, 'max-w-[11rem]')} aria-label="Razón">
                            <option value="">Todas las razones</option>
                            {Object.entries(RAZONES).map(([v, l]) => (
                                <option key={v} value={v}>
                                    {l}
                                </option>
                            ))}
                        </select>

                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            <input
                                type="date"
                                value={filtros.fecha_desde}
                                max={filtros.fecha_hasta || undefined}
                                onChange={(e) => aplicar({ fecha_desde: e.target.value })}
                                className={cn(inputDenso, 'w-[8.5rem]')}
                                aria-label="Desde"
                            />
                            –
                            <input
                                type="date"
                                value={filtros.fecha_hasta}
                                min={filtros.fecha_desde || undefined}
                                onChange={(e) => aplicar({ fecha_hasta: e.target.value })}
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

                        <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                            {cargando && pagina && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            <span className="font-mono tabular-nums">{cant(pagina?.total ?? 0)}</span> operaciones
                        </div>
                    </div>

                    <div className={cn('overflow-x-auto transition-opacity', cargando && pagina && 'opacity-60')} aria-busy={cargando}>
                        {error ? (
                            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                                <p className="text-sm font-medium">No se pudo cargar el historial</p>
                                <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5" onClick={cargar}>
                                    <RotateCw className="h-3.5 w-3.5" /> Reintentar
                                </Button>
                            </div>
                        ) : !pagina ? (
                            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
                            </div>
                        ) : filas.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                                <Scissors className="h-8 w-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">{hayFiltros ? 'Sin resultados' : 'Aún no hay fraccionamientos'}</p>
                                <p className="text-xs text-muted-foreground">
                                    {hayFiltros ? 'Ninguna operación coincide con los filtros.' : 'Registra el primero para convertir un producto padre en sus productos hijo.'}
                                </p>
                                {hayFiltros ? (
                                    <Button type="button" variant="outline" size="sm" className="mt-1 h-7" onClick={limpiar}>
                                        Limpiar filtros
                                    </Button>
                                ) : (
                                    <Button asChild size="sm" className="mt-1 h-7 gap-1.5">
                                        <Link href="/inventario/fraccionamientos-masivos/crear">
                                            <Plus className="h-3.5 w-3.5" /> Nuevo fraccionamiento
                                        </Link>
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={cn(th, 'w-8 px-2')} />
                                        <th className={th}>N°</th>
                                        <th className={th}>Fecha</th>
                                        <th className={th}>Productos</th>
                                        <th className={th}>Almacén</th>
                                        <th className={th}>Origen</th>
                                        <th className={th}>Razón</th>
                                        <th className={th}>Usuario</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((f) => {
                                        const clave = `${f.tipo}-${f.id}`;
                                        const abierto = abiertos.has(clave);
                                        const origen = ORIGENES[f.origen] ?? ORIGENES.app;
                                        const IconoOrigen = origen.icon;
                                        const primero = f.detalles[0];
                                        const padres = new Set(f.detalles.map((d) => d.producto_padre?.id)).size;
                                        return (
                                            <Fragment key={clave}>
                                                <tr className={cn('cursor-pointer hover:bg-muted/40', abierto && 'bg-muted/30')} onClick={() => alternar(clave)}>
                                                    <td className="px-2 py-1.5 text-center">
                                                        <button
                                                            type="button"
                                                            aria-expanded={abierto}
                                                            aria-label={abierto ? 'Ocultar detalle' : 'Ver detalle'}
                                                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                                        >
                                                            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !abierto && '-rotate-90')} />
                                                        </button>
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap">{f.codigo}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <div className="tabular-nums">{fecha(f.fecha_fraccionamiento)}</div>
                                                        <div className="text-[11px] text-muted-foreground tabular-nums">{hora(f.fecha_fraccionamiento)}</div>
                                                    </td>
                                                    <td className="px-3 py-1.5">
                                                        {primero ? (
                                                            <div className="flex flex-wrap items-center gap-1">
                                                                <span className="font-medium">{primero.producto_padre?.nombre ?? '—'}</span>
                                                                <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                                                                <span>{primero.producto_hijo?.nombre ?? '—'}</span>
                                                            </div>
                                                        ) : (
                                                            <span className="text-muted-foreground">—</span>
                                                        )}
                                                        {f.detalles.length > 1 && (
                                                            <div className="text-[11px] text-muted-foreground">
                                                                +{f.detalles.length - 1} línea{f.detalles.length > 2 ? 's' : ''} más · {padres} producto{padres !== 1 ? 's' : ''} padre
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <div>{f.almacen?.nombre ?? '—'}</div>
                                                        {f.sector?.nombre && <div className="text-[11px] text-muted-foreground">{f.sector.nombre}</div>}
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <span title={origen.title} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                                            <IconoOrigen className="h-3.5 w-3.5" />
                                                            {origen.label}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <span className="inline-flex items-center rounded border bg-muted/40 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                                            {RAZONES[f.razon] ?? f.razon}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">{f.usuario?.name ?? '—'}</td>
                                                </tr>

                                                {abierto && (
                                                    <tr className="bg-muted/20">
                                                        <td />
                                                        <td colSpan={7} className="px-3 pt-1 pb-3">
                                                            <div className="overflow-hidden rounded-md border bg-background">
                                                                <table className="min-w-full text-[12px]">
                                                                    <thead className="border-b bg-muted/40">
                                                                        <tr>
                                                                            <th className={cn(th, 'h-7 w-8')}>#</th>
                                                                            <th className={cn(th, 'h-7')}>Producto padre</th>
                                                                            <th className={cn(th, 'h-7 text-right')}>Sale</th>
                                                                            <th className={cn(th, 'h-7 w-6 px-0')} />
                                                                            <th className={cn(th, 'h-7')}>Producto hijo</th>
                                                                            <th className={cn(th, 'h-7 text-right')}>Entra</th>
                                                                            <th className={cn(th, 'h-7 text-right')}>Factor</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody className="divide-y">
                                                                        {f.detalles.map((d) => (
                                                                            <tr key={d.id}>
                                                                                <td className="px-3 py-1 font-mono text-muted-foreground">{d.numero_linea}</td>
                                                                                <td className="px-3 py-1">
                                                                                    {d.producto_padre?.nombre ?? '—'}
                                                                                    {d.producto_padre && (
                                                                                        <span className="ml-1 font-mono text-[11px] text-muted-foreground">#{d.producto_padre.id}</span>
                                                                                    )}
                                                                                </td>
                                                                                <td className="px-3 py-1 text-right font-mono whitespace-nowrap tabular-nums">
                                                                                    <span className="text-red-600 dark:text-red-400">−{cant(d.cantidad_padre)}</span>{' '}
                                                                                    <span className="text-muted-foreground">{d.unidad_padre?.codigo ?? ''}</span>
                                                                                </td>
                                                                                <td className="px-0 py-1 text-center">
                                                                                    <ArrowRight className="inline h-3 w-3 text-muted-foreground" />
                                                                                </td>
                                                                                <td className="px-3 py-1">
                                                                                    {d.producto_hijo?.nombre ?? '—'}
                                                                                    {d.producto_hijo && (
                                                                                        <span className="ml-1 font-mono text-[11px] text-muted-foreground">#{d.producto_hijo.id}</span>
                                                                                    )}
                                                                                </td>
                                                                                <td className="px-3 py-1 text-right font-mono whitespace-nowrap tabular-nums">
                                                                                    <span className="text-emerald-600 dark:text-emerald-400">+{cant(d.cantidad_hijo)}</span>{' '}
                                                                                    <span className="text-muted-foreground">{d.unidad_hijo?.codigo ?? ''}</span>
                                                                                </td>
                                                                                <td className="px-3 py-1 text-right font-mono text-muted-foreground tabular-nums">
                                                                                    {d.factor_conversion ? `×${cant(d.factor_conversion)}` : '—'}
                                                                                </td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            </div>
                                                            {f.notas && (
                                                                <p className="mt-2 text-xs text-muted-foreground">
                                                                    <span className="font-medium text-foreground">Notas:</span> {f.notas}
                                                                </p>
                                                            )}
                                                        </td>
                                                    </tr>
                                                )}
                                            </Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {pagina && pagina.total > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <span>
                                <span className="font-mono tabular-nums">
                                    {pagina.from}–{pagina.to}
                                </span>{' '}
                                de <span className="font-mono tabular-nums">{cant(pagina.total)}</span>
                            </span>
                            <div className="flex items-center gap-2">
                                <label className="flex items-center gap-1.5">
                                    Por página
                                    <select
                                        value={perPage}
                                        onChange={(e) => {
                                            setPerPage(Number(e.target.value));
                                            setPage(1);
                                        }}
                                        className={cn(inputDenso, 'h-7 px-1.5 text-xs md:text-xs!')}
                                    >
                                        <option value={15}>15</option>
                                        <option value={30}>30</option>
                                        <option value={50}>50</option>
                                    </select>
                                </label>
                                <span className="font-mono tabular-nums">
                                    {pagina.current_page} / {pagina.last_page}
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={pagina.current_page <= 1}
                                    aria-label="Página anterior"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => setPage((p) => Math.min(pagina.last_page, p + 1))}
                                    disabled={pagina.current_page >= pagina.last_page}
                                    aria-label="Página siguiente"
                                >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
