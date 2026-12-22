/**
 * Reporte: ventas diarias por caja.
 * Estilo: Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 *
 * - KPIs con comparación contra el día anterior y el mismo día de la semana pasada.
 * - Ventas por hora (hora pico), formas de pago, estados y productos.
 * - Desglose por caja con participación en el total del día.
 * - Listado unificado de ventas (todas las cajas + fuera de caja) con búsqueda, filtros y orden.
 * - Atajos: ← / → cambian de día.
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, CountPill, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    Ban,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    Clock,
    CreditCard,
    Info,
    ListChecks,
    Loader2,
    Lock,
    LockOpen,
    Receipt,
    Search,
    Sheet,
    ShoppingBag,
    Store,
    Trophy,
    Wallet,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

interface Pago {
    tipo_pago: string;
    total: number;
    cantidad: number;
    porcentaje: number;
}
interface Estado {
    estado: string;
    total: number;
    cantidad: number;
    porcentaje: number;
}
interface Cliente {
    cliente: string;
    total: number;
    cantidad: number;
}
interface Producto {
    nombre: string;
    cantidad: number;
    monto: number;
}
interface Venta {
    id: number;
    numero: string;
    cliente: string;
    total: number;
    tipo_pago: string;
    estado: string;
    hora: string;
    registrado_por: string;
}
interface Hora {
    hora: number;
    total: number;
    cantidad: number;
}
interface TotalesDia {
    fecha: string;
    total_ventas: number;
    cantidad_ventas: number;
}
interface DetallesCaja {
    caja: { id: number; nombre: string; ubicacion: string; usuario: string; usuario_id: number };
    es_maxima: boolean;
    horario: {
        apertura: string;
        cierre: string | null;
        /** YYYY-MM-DD: puede ser anterior al día del reporte (turno que seguía abierto) */
        apertura_fecha?: string;
        cierre_fecha?: string | null;
        estado: 'CERRADA' | 'ABIERTA';
        duracion: string | null;
    };
    resumen: { total_ventas: number; cantidad_ventas: number; ticket_promedio: number; monto_apertura: number };
    por_tipo_pago: Pago[];
    por_estado: Estado[];
    top_clientes: Cliente[];
    productos_top: Producto[];
    cantidad_detalles: number;
    detalles_ventas: Venta[];
}
interface Props {
    reporte: {
        fecha: string;
        fecha_formato: string;
        resumen_general: {
            total_ventas: number;
            cantidad_ventas: number;
            ticket_promedio: number;
            anuladas?: number;
            monto_anulado?: number;
            cajas_activas: number;
            por_tipo_pago: Pago[];
            por_estado: Estado[];
            productos_top: Producto[];
            por_hora?: Hora[];
        };
        ventas_por_caja: DetallesCaja[];
        ventas_fuera_caja?: Venta[];
        comparativo?: { dia_anterior: TotalesDia; semana_anterior: TotalesDia };
    };
    fecha_actual: string;
    fecha_hoy: string;
    [key: string]: unknown;
}

/** Venta del listado unificado, con su origen (caja o fuera de caja) */
interface FilaVenta extends Venta {
    origen: string;
}

const FUERA = '__fuera__';
const fBs = (v: number) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(Number(v) || 0);
const fNum = (v: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(Number(v) || 0);
const moverDia = (iso: string, dias: number) => {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + dias);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const esAnulada = (estado: string) => ['anulado', 'cancelado'].includes(estado.toLowerCase());
const esEfectiva = (estado: string) => ['aprobado', 'facturado'].includes(estado.toLowerCase());
const hh = (h: number) => `${String(h).padStart(2, '0')}h`;
/** "07:36" si es del día del reporte; "17/12 07:36" si es de otro día */
const horaConDia = (hora: string, fecha: string | null | undefined, diaReporte: string) =>
    fecha && fecha !== diaReporte ? `${fecha.slice(8, 10)}/${fecha.slice(5, 7)} ${hora.slice(0, 5)}` : hora.slice(0, 5);

/** Variación porcentual con flecha + texto (nunca solo color). */
function Delta({ actual, anterior, etiqueta }: { actual: number; anterior?: number; etiqueta: string }) {
    if (anterior === undefined) return null;
    if (!anterior) return <span className="text-muted-foreground">sin ventas {etiqueta}</span>;
    const pct = ((actual - anterior) / anterior) * 100;
    const sube = pct >= 0;
    return (
        <span className={cn('inline-flex items-center gap-0.5 font-mono tabular-nums', sube ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
            {sube ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
            {Math.abs(pct).toFixed(0)}%<span className="ml-1 font-sans text-muted-foreground">{etiqueta}</span>
        </span>
    );
}

/** Pastilla de estado de documento: verde aprobado/facturado, rojo anulado/cancelado, ámbar resto. Siempre con texto. */
function EstadoPill({ estado, cantidad }: { estado: string; cantidad?: number }) {
    const tono = esEfectiva(estado)
        ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400'
        : esAnulada(estado)
          ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400'
          : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300';
    return (
        <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', tono)}>
            {estado}
            {cantidad !== undefined && <span className="font-mono tabular-nums opacity-80">{cantidad}</span>}
        </span>
    );
}

/** Lista compacta de formas de pago con barra de participación (un tono). */
function ListaPagos({ pagos }: { pagos: Pago[] }) {
    if (!pagos.length) return <p className="text-xs text-muted-foreground">Sin ventas.</p>;
    return (
        <ul className="space-y-2">
            {pagos.map((p) => (
                <li key={p.tipo_pago} className="text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium">{p.tipo_pago}</span>
                        <span className="font-mono tabular-nums">
                            {fBs(p.total)} <span className="text-muted-foreground">· {p.cantidad}</span>
                        </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                            <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, p.porcentaje)}%` }} />
                        </div>
                        <span className="w-12 text-right font-mono text-[11px] text-muted-foreground tabular-nums">{p.porcentaje.toFixed(1)}%</span>
                    </div>
                </li>
            ))}
        </ul>
    );
}

function ListaRanking({ filas, vacio }: { filas: { nombre: string; detalle: string; monto: number }[]; vacio: string }) {
    if (!filas.length) return <p className="text-xs text-muted-foreground">{vacio}</p>;
    return (
        <ol className="divide-y text-xs">
            {filas.map((f, i) => (
                <li key={`${f.nombre}-${i}`} className="flex items-center gap-2 py-1.5 first:pt-0 last:pb-0">
                    <span className="w-4 shrink-0 text-right font-mono text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium" title={f.nombre}>
                            {f.nombre}
                        </span>
                        <span className="block text-[10px] text-muted-foreground">{f.detalle}</span>
                    </span>
                    <span className="shrink-0 font-mono font-semibold tabular-nums">{fBs(f.monto)}</span>
                </li>
            ))}
        </ol>
    );
}

/** Barras por hora (de la primera a la última hora con ventas). La hora pico va resaltada. */
function BarrasPorHora({ horas }: { horas: Hora[] }) {
    if (!horas.length) return <p className="text-xs text-muted-foreground">Sin ventas.</p>;
    const desde = horas[0].hora;
    const hasta = horas[horas.length - 1].hora;
    const mapa = new Map(horas.map((h) => [h.hora, h]));
    const serie = Array.from({ length: hasta - desde + 1 }, (_, i) => mapa.get(desde + i) ?? { hora: desde + i, total: 0, cantidad: 0 });
    const max = Math.max(...serie.map((h) => h.total));
    const pico = serie.find((h) => h.total === max);

    return (
        <div>
            <div className="flex h-32 items-end gap-1">
                {serie.map((h) => {
                    const esPico = h === pico && max > 0;
                    return (
                        <div
                            key={h.hora}
                            className="group relative flex h-full min-w-0 flex-1 flex-col justify-end"
                            title={`${hh(h.hora)} · ${fBs(h.total)} · ${h.cantidad} venta${h.cantidad !== 1 ? 's' : ''}`}
                        >
                            <div
                                className={cn('w-full rounded-t-sm transition-colors', esPico ? 'bg-emerald-500' : h.total > 0 ? 'bg-primary/40 group-hover:bg-primary/60' : 'bg-muted')}
                                style={{ height: h.total > 0 ? `${Math.max(4, (h.total / max) * 100)}%` : '2px' }}
                            />
                        </div>
                    );
                })}
            </div>
            <div className="mt-1 flex gap-1 border-t pt-1">
                {serie.map((h, i) => (
                    <span key={h.hora} className="min-w-0 flex-1 text-center font-mono text-[10px] text-muted-foreground tabular-nums">
                        {/* Con muchas horas se muestra una etiqueta de cada dos */}
                        {serie.length <= 12 || i % 2 === 0 ? String(h.hora).padStart(2, '0') : ''}
                    </span>
                ))}
            </div>
        </div>
    );
}

export default function VentasDiarioCajas() {
    const { reporte, fecha_actual, fecha_hoy } = usePage<Props>().props;
    const [fecha, setFecha] = useState(fecha_actual);
    const [abiertas, setAbiertas] = useState<Record<number, boolean>>({});
    const [cargando, setCargando] = useState(false);
    const [exportando, setExportando] = useState(false);

    // Filtros del listado de ventas
    const [busqueda, setBusqueda] = useState('');
    const [filtroOrigen, setFiltroOrigen] = useState('');
    const [filtroEstado, setFiltroEstado] = useState('');
    const [filtroPago, setFiltroPago] = useState('');
    const [orden, setOrden] = useState<{ campo: 'hora' | 'total'; asc: boolean }>({ campo: 'hora', asc: false });
    const listadoRef = useRef<HTMLDivElement>(null);

    const g = reporte.resumen_general;
    const cajas = reporte.ventas_por_caja;
    const fueraCaja = useMemo(() => reporte.ventas_fuera_caja ?? [], [reporte.ventas_fuera_caja]);
    const comp = reporte.comparativo;
    const sumaCajas = cajas.reduce((a, c) => a + (Number(c.resumen.total_ventas) || 0), 0);
    const fueraDeCaja = Math.round((g.total_ventas - sumaCajas) * 100) / 100;
    const horas = g.por_hora ?? [];
    const pico = horas.length ? horas.reduce((a, b) => (b.total > a.total ? b : a)) : null;
    const todasAbiertas = cajas.length > 0 && cajas.every((_, i) => abiertas[i]);

    const irA = (nueva: string) => {
        if (!nueva || nueva > fecha_hoy) return;
        setFecha(nueva);
        router.get('/reportes/ventas-diario-cajas', { fecha: nueva }, { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });
    };

    // Al cambiar de día se limpian filtros y desplegables
    useEffect(() => {
        setFecha(reporte.fecha);
        setAbiertas({});
        setBusqueda('');
        setFiltroOrigen('');
        setFiltroEstado('');
        setFiltroPago('');
    }, [reporte.fecha]);

    // Atajos de teclado: ← día anterior, → día siguiente (no mientras se escribe)
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement;
            if (cargando || e.altKey || e.ctrlKey || e.metaKey || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable) return;
            if (e.key === 'ArrowLeft') irA(moverDia(reporte.fecha, -1));
            if (e.key === 'ArrowRight' && reporte.fecha < fecha_hoy) irA(moverDia(reporte.fecha, 1));
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reporte.fecha, fecha_hoy, cargando]);

    // Listado unificado: ventas de todas las cajas + las de fuera de caja
    const todas = useMemo<FilaVenta[]>(
        () => [
            ...cajas.flatMap((c) => c.detalles_ventas.map((v) => ({ ...v, origen: `${c.caja.nombre} · ${c.caja.usuario}` }))),
            ...fueraCaja.map((v) => ({ ...v, origen: FUERA })),
        ],
        [cajas, fueraCaja],
    );
    const origenes = useMemo(() => Array.from(new Set(todas.map((v) => v.origen))), [todas]);
    const estados = useMemo(() => Array.from(new Set(todas.map((v) => v.estado))).sort(), [todas]);
    const pagos = useMemo(() => Array.from(new Set(todas.map((v) => v.tipo_pago))).sort(), [todas]);

    const filtradas = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        const lista = todas.filter(
            (v) =>
                (!q || v.numero.toLowerCase().includes(q) || v.cliente.toLowerCase().includes(q) || v.registrado_por.toLowerCase().includes(q)) &&
                (!filtroOrigen || v.origen === filtroOrigen) &&
                (!filtroEstado || v.estado === filtroEstado) &&
                (!filtroPago || v.tipo_pago === filtroPago),
        );
        const dir = orden.asc ? 1 : -1;
        return lista.sort((a, b) => (orden.campo === 'total' ? (a.total - b.total) * dir : a.hora.localeCompare(b.hora) * dir));
    }, [todas, busqueda, filtroOrigen, filtroEstado, filtroPago, orden]);

    const totalFiltrado = filtradas.filter((v) => esEfectiva(v.estado)).reduce((s, v) => s + Number(v.total), 0);
    const hayFiltros = !!(busqueda || filtroOrigen || filtroEstado || filtroPago);
    const limpiarFiltros = () => {
        setBusqueda('');
        setFiltroOrigen('');
        setFiltroEstado('');
        setFiltroPago('');
    };
    const verFueraDeCaja = () => {
        limpiarFiltros();
        setFiltroOrigen(FUERA);
        listadoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const ordenarPor = (campo: 'hora' | 'total') => setOrden((o) => (o.campo === campo ? { campo, asc: !o.asc } : { campo, asc: false }));

    const descargarExcel = async () => {
        setExportando(true);
        try {
            const r = await fetch(`/reportes/ventas-diario-cajas/excel?fecha=${reporte.fecha}`, { credentials: 'include' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const url = URL.createObjectURL(await r.blob());
            const a = document.createElement('a');
            a.href = url;
            a.download = `reporte-ventas-${reporte.fecha}.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            toast.success('Excel descargado');
        } catch (e) {
            console.error(e);
            toast.error('No se pudo descargar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(false);
        }
    };

    const th = 'px-3 py-2 font-medium whitespace-nowrap';
    const td = 'px-3 py-1.5';
    const selectCls = 'h-8 rounded-md border bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring';

    const BotonOrden = ({ campo, children, className }: { campo: 'hora' | 'total'; children: ReactNode; className?: string }) => (
        <button type="button" onClick={() => ordenarPor(campo)} className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', className)}>
            {children}
            {orden.campo === campo ? orden.asc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ArrowUpDown className="h-3 w-3 opacity-50" />}
        </button>
    );

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Ventas diarias por caja', href: '#' },
            ]}
        >
            <Head title="Ventas diarias por caja" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado + navegación por día */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Ventas diarias por caja</h1>
                        <p className="text-sm text-muted-foreground first-letter:uppercase">{reporte.fecha_formato}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1">
                            <Button variant="outline" size="sm" className="h-8 w-8 p-0" onClick={() => irA(moverDia(reporte.fecha, -1))} disabled={cargando} title="Día anterior (←)" aria-label="Día anterior">
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <Input type="date" value={fecha} max={fecha_hoy} onChange={(e) => irA(e.target.value)} className="h-8 w-[9.5rem] text-sm" aria-label="Fecha" />
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 w-8 p-0"
                                onClick={() => irA(moverDia(reporte.fecha, 1))}
                                disabled={cargando || reporte.fecha >= fecha_hoy}
                                title="Día siguiente (→)"
                                aria-label="Día siguiente"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                            {reporte.fecha !== fecha_hoy && (
                                <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => irA(fecha_hoy)} disabled={cargando}>
                                    Hoy
                                </Button>
                            )}
                            {cargando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                        </div>
                        <Button variant="outline" size="sm" className="h-8" onClick={descargarExcel} disabled={exportando}>
                            {exportando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sheet className="h-3.5 w-3.5" />}
                            Excel
                        </Button>
                    </div>
                </div>

                <div className={cn('flex flex-col gap-3 transition-opacity', cargando && 'pointer-events-none opacity-60')}>
                    {/* Indicadores */}
                    <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-12">
                        <StatTile
                            label="Total vendido"
                            value={fBs(g.total_ventas)}
                            hint={
                                <span className="flex flex-col">
                                    <Delta actual={g.total_ventas} anterior={comp?.dia_anterior.total_ventas} etiqueta="vs ayer" />
                                    <Delta actual={g.total_ventas} anterior={comp?.semana_anterior.total_ventas} etiqueta="vs sem. pasada" />
                                </span>
                            }
                            icon={Wallet}
                            accent="emerald"
                            className="md:col-span-2"
                        />
                        <StatTile
                            label="Ventas"
                            value={fNum(g.cantidad_ventas)}
                            hint={<Delta actual={g.cantidad_ventas} anterior={comp?.dia_anterior.cantidad_ventas} etiqueta="vs ayer" />}
                            icon={Receipt}
                            accent="blue"
                            className="md:col-span-2"
                        />
                        <StatTile
                            label="Venta promedio"
                            value={fBs(g.ticket_promedio)}
                            hint={pico ? `Hora pico ${hh(pico.hora)} · ${fBs(pico.total)}` : undefined}
                            icon={ShoppingBag}
                            accent="violet"
                            className="md:col-span-2"
                        />
                        <StatTile
                            label="Anuladas"
                            value={<span className={g.anuladas ? 'text-red-700 dark:text-red-400' : undefined}>{fNum(g.anuladas ?? 0)}</span>}
                            hint={g.anuladas ? `${fBs(g.monto_anulado ?? 0)} fuera del total` : 'Ninguna'}
                            icon={Ban}
                            accent={g.anuladas ? 'red' : undefined}
                            className="md:col-span-2"
                        />
                        <StatTile label="Cajas abiertas" value={fNum(g.cajas_activas)} hint={`${cajas.length} turno${cajas.length !== 1 ? 's' : ''} de caja`} icon={Store} accent="cyan" className="md:col-span-2" />
                        <StatTile
                            label="Fuera de caja"
                            value={<span className={fueraDeCaja > 0 ? 'text-amber-700 dark:text-amber-400' : undefined}>{fBs(Math.max(0, fueraDeCaja))}</span>}
                            hint={
                                fueraCaja.length > 0 ? (
                                    <button type="button" onClick={verFueraDeCaja} className="font-medium text-blue-600 hover:underline dark:text-blue-400">
                                        Ver {fueraCaja.length} venta{fueraCaja.length !== 1 ? 's' : ''}
                                    </button>
                                ) : (
                                    'Todas dentro de una caja'
                                )
                            }
                            icon={AlertTriangle}
                            accent={fueraDeCaja > 0 ? 'orange' : undefined}
                            className="md:col-span-2"
                        />
                    </BentoGrid>

                    {/* Resumen del día */}
                    <BentoGrid>
                        <BentoCard
                            title="Ventas por hora"
                            description="Aprobadas y facturadas"
                            icon={Clock}
                            className="md:col-span-4"
                            aside={pico ? <CountPill>pico {hh(pico.hora)}</CountPill> : undefined}
                        >
                            <BarrasPorHora horas={horas} />
                        </BentoCard>
                        <BentoCard title="Formas de pago" icon={CreditCard} className="md:col-span-2" aside={<CountPill>{g.por_tipo_pago.length}</CountPill>}>
                            <ListaPagos pagos={g.por_tipo_pago} />
                        </BentoCard>
                        <BentoCard title="Por estado" description="Todas las ventas del día" icon={ListChecks} className="md:col-span-2">
                            {g.por_estado.length ? (
                                <ul className="divide-y text-xs">
                                    {g.por_estado.map((e) => (
                                        <li key={e.estado} className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                                            <EstadoPill estado={e.estado} cantidad={e.cantidad} />
                                            <span className="font-mono tabular-nums">{fBs(e.total)}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-xs text-muted-foreground">Sin ventas.</p>
                            )}
                        </BentoCard>
                        <BentoCard title="Productos más vendidos" icon={Trophy} className="md:col-span-2">
                            <ListaRanking filas={g.productos_top.map((p) => ({ nombre: p.nombre, detalle: `${fNum(p.cantidad)} unidades`, monto: p.monto }))} vacio="Sin ventas." />
                        </BentoCard>
                        {comp && (
                            <BentoCard title="Comparación" description="Ventas aprobadas y facturadas" icon={ArrowUpDown} className="md:col-span-2">
                                {(() => {
                                    const filas = [
                                        { etiqueta: 'Este día', fecha: reporte.fecha, total: g.total_ventas, cantidad: g.cantidad_ventas, actual: true },
                                        { etiqueta: 'Día anterior', fecha: comp.dia_anterior.fecha, total: comp.dia_anterior.total_ventas, cantidad: comp.dia_anterior.cantidad_ventas },
                                        { etiqueta: 'Semana pasada', fecha: comp.semana_anterior.fecha, total: comp.semana_anterior.total_ventas, cantidad: comp.semana_anterior.cantidad_ventas },
                                    ];
                                    const max = Math.max(...filas.map((f) => f.total), 1);
                                    return (
                                        <ul className="space-y-2 text-xs">
                                            {filas.map((f) => (
                                                <li key={f.etiqueta}>
                                                    <div className="flex items-baseline justify-between gap-2">
                                                        {f.actual ? (
                                                            <span className="font-medium">{f.etiqueta}</span>
                                                        ) : (
                                                            <button type="button" onClick={() => irA(f.fecha)} className="font-medium hover:underline" title={`Ir al ${f.fecha}`}>
                                                                {f.etiqueta} <span className="font-mono text-[10px] text-muted-foreground">{f.fecha.slice(5)}</span>
                                                            </button>
                                                        )}
                                                        <span className="font-mono tabular-nums">
                                                            {fBs(f.total)} <span className="text-muted-foreground">· {f.cantidad}</span>
                                                        </span>
                                                    </div>
                                                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                                                        <div className={cn('h-full rounded-full', f.actual ? 'bg-emerald-500' : 'bg-primary/40')} style={{ width: `${(f.total / max) * 100}%` }} />
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    );
                                })()}
                            </BentoCard>
                        )}
                    </BentoGrid>

                    {/* Desglose por caja */}
                    <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                            <h2 className="flex items-center gap-2 text-sm font-semibold">
                                Desglose por caja <CountPill>{cajas.length}</CountPill>
                            </h2>
                            {cajas.length > 1 && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 gap-1 px-2 text-xs"
                                    onClick={() => setAbiertas(todasAbiertas ? {} : Object.fromEntries(cajas.map((_, i) => [i, true])))}
                                >
                                    {todasAbiertas ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
                                    {todasAbiertas ? 'Contraer todo' : 'Expandir todo'}
                                </Button>
                            )}
                        </div>

                        {cajas.length === 0 ? (
                            <div className="px-4 py-10 text-center">
                                <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                    <Store className="h-4 w-4" />
                                </span>
                                <p className="text-sm font-medium">Ninguna caja abierta este día</p>
                                <p className="mt-1 text-xs text-muted-foreground">Elige otra fecha con las flechas (← →) o el calendario.</p>
                            </div>
                        ) : (
                            <ul className="divide-y">
                                {cajas.map((c, i) => {
                                    const abierta = !!abiertas[i];
                                    const cerrada = c.horario.estado === 'CERRADA';
                                    const participacion = g.total_ventas > 0 ? (c.resumen.total_ventas / g.total_ventas) * 100 : 0;
                                    return (
                                        <li key={`${c.caja.id}-${i}`}>
                                            <button
                                                type="button"
                                                onClick={() => setAbiertas((p) => ({ ...p, [i]: !p[i] }))}
                                                aria-expanded={abierta}
                                                className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-left hover:bg-muted/40"
                                            >
                                                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !abierta && '-rotate-90')} />
                                                <span className="min-w-0 flex-1">
                                                    <span className="flex items-center gap-2">
                                                        <span className="truncate text-sm font-semibold">{c.caja.nombre}</span>
                                                        {c.horario.apertura_fecha && c.horario.apertura_fecha < reporte.fecha && (
                                                            <span
                                                                className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                                                                title="Turno abierto un día anterior que seguía abierto este día"
                                                            >
                                                                <Clock className="h-3 w-3" />
                                                                Viene del {c.horario.apertura_fecha.slice(8, 10)}/{c.horario.apertura_fecha.slice(5, 7)}
                                                            </span>
                                                        )}
                                                                                                                {c.es_maxima && cajas.length > 1 && (
                                                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400">
                                                                <Trophy className="h-3 w-3" />
                                                                Mayor venta
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="block text-[11px] text-muted-foreground">
                                                        {c.caja.usuario}
                                                        {c.caja.ubicacion && ` · ${c.caja.ubicacion}`} ·{' '}
                                                        <span className="font-mono tabular-nums">
                                                            {horaConDia(c.horario.apertura, c.horario.apertura_fecha, reporte.fecha)}–
                                                            {c.horario.cierre ? horaConDia(c.horario.cierre, c.horario.cierre_fecha, reporte.fecha) : 'abierta'}
                                                        </span>
                                                        {c.horario.duracion && ` (${c.horario.duracion})`}
                                                    </span>
                                                </span>
                                                {/* Participación en el total del día */}
                                                <span className="hidden w-32 flex-col gap-0.5 sm:flex" title={`${participacion.toFixed(1)}% del total del día`}>
                                                    <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                                                        <span className="block h-full rounded-full bg-primary/60" style={{ width: `${Math.min(100, participacion)}%` }} />
                                                    </span>
                                                    <span className="text-right font-mono text-[10px] text-muted-foreground tabular-nums">{participacion.toFixed(1)}% del día</span>
                                                </span>
                                                <span
                                                    className={cn(
                                                        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
                                                        cerrada ? 'bg-muted/50 text-muted-foreground' : 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400',
                                                    )}
                                                >
                                                    {cerrada ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
                                                    {cerrada ? 'Cerrada' : 'Abierta'}
                                                </span>
                                                <span className="text-right">
                                                    <span className="block font-mono text-sm font-semibold tabular-nums">{fBs(c.resumen.total_ventas)}</span>
                                                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                                                        {c.resumen.cantidad_ventas} ventas · prom. {fBs(c.resumen.ticket_promedio)}
                                                    </span>
                                                </span>
                                            </button>

                                            {abierta && (
                                                <div className="space-y-3 border-t bg-muted/20 p-3">
                                                    <div className="grid gap-3 md:grid-cols-3">
                                                        <div className="rounded-lg border bg-card p-3">
                                                            <p className="mb-2 text-xs font-medium text-muted-foreground">Formas de pago</p>
                                                            <ListaPagos pagos={c.por_tipo_pago} />
                                                        </div>
                                                        <div className="rounded-lg border bg-card p-3">
                                                            <p className="mb-2 text-xs font-medium text-muted-foreground">Mejores clientes</p>
                                                            <ListaRanking filas={c.top_clientes.map((x) => ({ nombre: x.cliente, detalle: `${x.cantidad} ventas`, monto: x.total }))} vacio="Sin ventas." />
                                                        </div>
                                                        <div className="rounded-lg border bg-card p-3">
                                                            <p className="mb-2 text-xs font-medium text-muted-foreground">Productos más vendidos</p>
                                                            <ListaRanking filas={c.productos_top.map((p) => ({ nombre: p.nombre, detalle: `${fNum(p.cantidad)} unidades`, monto: p.monto }))} vacio="Sin ventas." />
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                                        <span className="text-muted-foreground">Estados:</span>
                                                        {c.por_estado.map((e) => (
                                                            <EstadoPill key={e.estado} estado={e.estado} cantidad={e.cantidad} />
                                                        ))}
                                                        <span className="ml-auto text-muted-foreground">
                                                            Monto de apertura: <span className="font-mono tabular-nums">{fBs(c.resumen.monto_apertura)}</span>
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-end">
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-7 text-xs"
                                                            onClick={() => {
                                                                limpiarFiltros();
                                                                setFiltroOrigen(`${c.caja.nombre} · ${c.caja.usuario}`);
                                                                listadoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                                            }}
                                                        >
                                                            <Receipt className="h-3.5 w-3.5" />
                                                            Ver sus {c.detalles_ventas.length} ventas
                                                        </Button>
                                                    </div>
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {cajas.length > 0 && (
                            <p className="flex items-center gap-1.5 border-t px-3 py-2 text-[11px] text-muted-foreground">
                                <Info className="h-3 w-3 shrink-0" />
                                Cada caja suma solo sus ventas aprobadas y facturadas de este día entre la apertura y el cierre (incluye turnos abiertos días antes). Las anuladas se listan pero no suman.
                            </p>
                        )}
                    </div>

                    {/* Listado unificado de ventas */}
                    <div ref={listadoRef} className="scroll-mt-4 overflow-hidden rounded-lg border bg-card shadow-xs">
                        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                            <h2 className="mr-auto flex items-center gap-2 text-sm font-semibold">
                                Ventas del día <CountPill>{hayFiltros ? `${filtradas.length}/${todas.length}` : todas.length}</CountPill>
                            </h2>
                            <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="N.º, cliente o usuario" className="h-8 w-48 pl-7 text-xs" aria-label="Buscar venta" />
                            </div>
                            <select value={filtroOrigen} onChange={(e) => setFiltroOrigen(e.target.value)} className={selectCls} aria-label="Caja">
                                <option value="">Todas las cajas</option>
                                {origenes.map((o) => (
                                    <option key={o} value={o}>
                                        {o === FUERA ? 'Fuera de caja' : o}
                                    </option>
                                ))}
                            </select>
                            <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} className={selectCls} aria-label="Estado">
                                <option value="">Todos los estados</option>
                                {estados.map((e) => (
                                    <option key={e} value={e}>
                                        {e}
                                    </option>
                                ))}
                            </select>
                            <select value={filtroPago} onChange={(e) => setFiltroPago(e.target.value)} className={selectCls} aria-label="Forma de pago">
                                <option value="">Todas las formas de pago</option>
                                {pagos.map((p) => (
                                    <option key={p} value={p}>
                                        {p}
                                    </option>
                                ))}
                            </select>
                            {hayFiltros && (
                                <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-xs" onClick={limpiarFiltros}>
                                    <X className="h-3.5 w-3.5" />
                                    Limpiar
                                </Button>
                            )}
                        </div>

                        {todas.length === 0 ? (
                            <p className="px-3 py-6 text-center text-xs text-muted-foreground">Sin ventas registradas este día.</p>
                        ) : filtradas.length === 0 ? (
                            <p className="px-3 py-6 text-center text-xs text-muted-foreground">Ninguna venta coincide con los filtros.</p>
                        ) : (
                            <div className="max-h-[28rem] overflow-auto">
                                <table className="w-full border-collapse text-xs">
                                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                        <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                            <th className={cn(th, 'text-left')}>
                                                <BotonOrden campo="hora">Hora</BotonOrden>
                                            </th>
                                            <th className={cn(th, 'text-left')}>Venta</th>
                                            <th className={cn(th, 'hidden text-left sm:table-cell')}>Cliente</th>
                                            <th className={cn(th, 'hidden text-left lg:table-cell')}>Caja</th>
                                            <th className={cn(th, 'hidden text-left md:table-cell')}>Pago</th>
                                            <th className={cn(th, 'text-left')}>Estado</th>
                                            <th className={cn(th, 'text-right')}>
                                                <BotonOrden campo="total" className="ml-auto">
                                                    Total
                                                </BotonOrden>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {filtradas.map((v) => {
                                            const anulada = esAnulada(v.estado);
                                            return (
                                                <tr key={v.id} className={cn('hover:bg-muted/40', anulada && 'text-muted-foreground')}>
                                                    <td className={cn(td, 'font-mono tabular-nums')}>{v.hora.slice(0, 5)}</td>
                                                    <td className={cn(td, 'whitespace-nowrap')}>
                                                        <a href={`/ventas/${v.id}`} target="_blank" rel="noopener noreferrer" className="font-mono font-medium text-blue-600 hover:underline dark:text-blue-400">
                                                            {v.numero}
                                                        </a>
                                                    </td>
                                                    <td className={cn(td, 'hidden max-w-[14rem] truncate sm:table-cell')} title={v.cliente}>
                                                        {v.cliente}
                                                    </td>
                                                    <td className={cn(td, 'hidden max-w-[12rem] truncate lg:table-cell')}>
                                                        {v.origen === FUERA ? (
                                                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                                                <AlertTriangle className="h-3 w-3" />
                                                                Fuera de caja · {v.registrado_por}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground">{v.origen}</span>
                                                        )}
                                                    </td>
                                                    <td className={cn(td, 'hidden md:table-cell')}>{v.tipo_pago}</td>
                                                    <td className={td}>
                                                        <EstadoPill estado={v.estado} />
                                                    </td>
                                                    <td className={cn(td, 'text-right font-mono whitespace-nowrap tabular-nums', anulada ? 'line-through' : 'font-semibold')}>{fBs(v.total)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        {filtradas.length > 0 && (
                            <div className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                                <span>Suma solo aprobadas y facturadas</span>
                                <span>
                                    {hayFiltros ? 'Total filtrado' : 'Total'}: <span className="font-mono font-semibold text-foreground tabular-nums">{fBs(totalFiltrado)}</span>
                                </span>
                            </div>
                        )}
                    </div>

                    {fueraDeCaja > 0 && (
                        <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <p className="flex-1">
                                {fBs(fueraDeCaja)} del total del día corresponden a ventas registradas fuera del horario de una caja abierta (antes de la apertura, después del cierre o en otra caja).
                            </p>
                            {fueraCaja.length > 0 && (
                                <button type="button" onClick={verFueraDeCaja} className="shrink-0 font-medium underline underline-offset-2">
                                    Ver ventas
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
