import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, CountPill, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    Ban,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    CreditCard,
    Info,
    ListChecks,
    Loader2,
    Lock,
    LockOpen,
    Package,
    Receipt,
    Sheet,
    ShoppingBag,
    Store,
    Trophy,
    Wallet,
} from 'lucide-react';
import { useState } from 'react';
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
interface DetallesCaja {
    caja: { id: number; nombre: string; ubicacion: string; usuario: string; usuario_id: number };
    es_maxima: boolean;
    horario: { apertura: string; cierre: string | null; estado: 'CERRADA' | 'ABIERTA'; duracion: string | null };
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
        };
        ventas_por_caja: DetallesCaja[];
    };
    fecha_actual: string;
    fecha_hoy: string;
    [key: string]: unknown;
}

const fBs = (v: number) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(Number(v) || 0);
const fNum = (v: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(Number(v) || 0);
const moverDia = (iso: string, dias: number) => {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + dias);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Pastilla de estado de documento: verde aprobado/facturado, rojo anulado/cancelado, ámbar resto. Siempre con texto. */
function EstadoPill({ estado, cantidad }: { estado: string; cantidad?: number }) {
    const e = estado.toLowerCase();
    const tono =
        e === 'aprobado' || e === 'facturado'
            ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400'
            : e === 'anulado' || e === 'cancelado'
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

export default function VentasDiarioCajas() {
    const { reporte, fecha_actual, fecha_hoy } = usePage<Props>().props;
    const [fecha, setFecha] = useState(fecha_actual);
    const [abiertas, setAbiertas] = useState<Record<number, boolean>>({});
    const [cargando, setCargando] = useState(false);
    const [exportando, setExportando] = useState(false);

    const g = reporte.resumen_general;
    const cajas = reporte.ventas_por_caja;
    const sumaCajas = cajas.reduce((a, c) => a + (Number(c.resumen.total_ventas) || 0), 0);
    const fueraDeCaja = Math.round((g.total_ventas - sumaCajas) * 100) / 100;

    const irA = (nueva: string) => {
        if (!nueva) return;
        setFecha(nueva);
        router.get('/reportes/ventas-diario-cajas', { fecha: nueva }, { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });
    };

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
                            <Button variant="outline" size="sm" className="h-8 w-8 p-0" onClick={() => irA(moverDia(reporte.fecha, -1))} disabled={cargando} title="Día anterior" aria-label="Día anterior">
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <Input type="date" value={fecha} max={fecha_hoy} onChange={(e) => irA(e.target.value)} className="h-8 w-[9.5rem] text-sm" aria-label="Fecha" />
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 w-8 p-0"
                                onClick={() => irA(moverDia(reporte.fecha, 1))}
                                disabled={cargando || reporte.fecha >= fecha_hoy}
                                title="Día siguiente"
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

                {/* Indicadores */}
                <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-12">
                    <StatTile label="Total vendido" value={fBs(g.total_ventas)} hint="Aprobadas y facturadas" icon={Wallet} className="md:col-span-2" />
                    <StatTile label="Ventas" value={fNum(g.cantidad_ventas)} icon={Receipt} className="md:col-span-2" />
                    <StatTile label="Ticket promedio" value={fBs(g.ticket_promedio)} icon={ShoppingBag} className="md:col-span-2" />
                    <StatTile
                        label="Anuladas"
                        value={<span className={g.anuladas ? 'text-red-700 dark:text-red-400' : undefined}>{fNum(g.anuladas ?? 0)}</span>}
                        hint={g.anuladas ? `${fBs(g.monto_anulado ?? 0)} fuera del total` : 'Ninguna'}
                        icon={Ban}
                        className="md:col-span-2"
                    />
                    <StatTile label="Cajas abiertas" value={fNum(g.cajas_activas)} icon={Store} className="md:col-span-2" />
                    <StatTile
                        label="Fuera de caja"
                        value={<span className={fueraDeCaja > 0 ? 'text-amber-700 dark:text-amber-400' : undefined}>{fBs(Math.max(0, fueraDeCaja))}</span>}
                        hint="Ventas fuera del horario de una caja abierta"
                        icon={AlertTriangle}
                        className="md:col-span-2"
                    />
                </BentoGrid>

                {/* Resumen del día */}
                <BentoGrid>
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
                </BentoGrid>

                {/* Desglose por caja */}
                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    <div className="flex items-center justify-between border-b px-3 py-2">
                        <h2 className="text-sm font-semibold">Desglose por caja</h2>
                        <CountPill>{cajas.length}</CountPill>
                    </div>

                    {cajas.length === 0 ? (
                        <div className="px-4 py-10 text-center">
                            <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                <Store className="h-4 w-4" />
                            </span>
                            <p className="text-sm font-medium">Ninguna caja abierta este día</p>
                            <p className="mt-1 text-xs text-muted-foreground">Elige otra fecha con las flechas o el calendario.</p>
                        </div>
                    ) : (
                        <ul className="divide-y">
                            {cajas.map((c, i) => {
                                const abierta = !!abiertas[i];
                                const cerrada = c.horario.estado === 'CERRADA';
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
                                                    {c.es_maxima && cajas.length > 1 && (
                                                        <span className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                            <Trophy className="h-3 w-3" />
                                                            Mayor venta
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="block text-[11px] text-muted-foreground">
                                                    {c.caja.usuario}
                                                    {c.caja.ubicacion && ` · ${c.caja.ubicacion}`} · {c.horario.apertura.slice(0, 5)}–{c.horario.cierre ? c.horario.cierre.slice(0, 5) : 'abierta'}
                                                    {c.horario.duracion && ` (${c.horario.duracion})`}
                                                </span>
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
                                                    {c.resumen.cantidad_ventas} ventas · ticket {fBs(c.resumen.ticket_promedio)}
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
                                                    <span className="ml-auto text-muted-foreground">Monto de apertura: {fBs(c.resumen.monto_apertura)}</span>
                                                </div>
                                                <div className="overflow-hidden rounded-lg border bg-card">
                                                    <div className="flex items-center justify-between border-b px-3 py-1.5">
                                                        <span className="text-xs font-medium text-muted-foreground">Ventas de la caja</span>
                                                        <CountPill>{c.detalles_ventas.length}</CountPill>
                                                    </div>
                                                    {c.detalles_ventas.length === 0 ? (
                                                        <p className="px-3 py-4 text-center text-xs text-muted-foreground">Sin ventas en el horario de esta caja.</p>
                                                    ) : (
                                                        <div className="max-h-80 overflow-auto">
                                                            <table className="w-full border-collapse text-xs">
                                                                <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                                                    <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                                                        <th className={cn(th, 'text-left')}>Hora</th>
                                                                        <th className={cn(th, 'text-left')}>Venta</th>
                                                                        <th className={cn(th, 'hidden text-left sm:table-cell')}>Cliente</th>
                                                                        <th className={cn(th, 'hidden text-left md:table-cell')}>Pago</th>
                                                                        <th className={cn(th, 'text-left')}>Estado</th>
                                                                        <th className={cn(th, 'text-right')}>Total</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody className="divide-y">
                                                                    {c.detalles_ventas.map((v) => {
                                                                        const anulada = ['anulado', 'cancelado'].includes(v.estado.toLowerCase());
                                                                        return (
                                                                            <tr key={v.id} className={cn('hover:bg-muted/40', anulada && 'text-muted-foreground')}>
                                                                                <td className={cn(td, 'font-mono tabular-nums')}>{v.hora.slice(0, 5)}</td>
                                                                                <td className={cn(td, 'whitespace-nowrap')}>
                                                                                    <a href={`/ventas/${v.id}`} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                                                                                        {v.numero}
                                                                                    </a>
                                                                                </td>
                                                                                <td className={cn(td, 'hidden max-w-[14rem] truncate sm:table-cell')}>{v.cliente}</td>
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
                            Cada caja suma solo sus ventas aprobadas y facturadas entre la apertura y el cierre. Las anuladas se listan pero no suman.
                        </p>
                    )}
                </div>

                {fueraDeCaja > 0 && (
                    <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <Package className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {fBs(fueraDeCaja)} del total del día corresponden a ventas registradas fuera del horario de una caja abierta (antes de la apertura, después del cierre o en otra caja).
                    </p>
                )}
            </div>
        </AppLayout>
    );
}
