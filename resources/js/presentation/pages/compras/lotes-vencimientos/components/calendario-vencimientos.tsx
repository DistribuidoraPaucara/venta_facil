/**
 * Calendario de vencimientos (lotes + cuentas por cobrar).
 * Estilo: Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 *  - Celdas neutras; el color solo indica estado y siempre va con punto + texto.
 *  - Franja de KPIs del mes, leyenda y vista agenda en móvil.
 */
import React, { useMemo, useState } from 'react';
import { router } from '@inertiajs/react';
import {
    addMonths,
    eachDayOfInterval,
    endOfMonth,
    endOfWeek,
    format,
    isSameMonth,
    isToday,
    isWeekend,
    parse,
    startOfMonth,
    startOfWeek,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Clock, ExternalLink, ImageOff, Layers, Trash2, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BentoCard, CountPill, KpiStrip, MiniKpi as Kpi } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';

export interface LoteCalendario {
    id: number;
    producto_id: number;
    producto_nombre: string | null;
    sku: string | null;
    imagen_url: string | null;
    lote: string;
    almacen: string | null;
    cantidad: number;
    fecha_vencimiento: string;
    estado_vencimiento: 'VIGENTE' | 'PROXIMO_VENCER' | 'VENCIDO' | 'CRITICO' | 'SIN_VENCIMIENTO';
}

export interface CuentaCalendario {
    id: number;
    cliente_nombre: string;
    saldo_pendiente: number;
    fecha_vencimiento: string;
    referencia_documento: string | null;
    estado: string;
    vencida: boolean;
}

interface Props {
    lotes: LoteCalendario[];
    cuentas?: CuentaCalendario[]; // cuentas por cobrar que vencen en el mes (opcional)
    mes: string; // YYYY-MM
    filtros?: Record<string, string | undefined>;
    ruta?: string; // página que recarga el calendario al cambiar de mes
    onDarDeBaja?: (id: number, lote: string, onDone?: () => void) => void;
    className?: string;
}

type EstadoLote = LoteCalendario['estado_vencimiento'];

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MAX_POR_DIA = 4;

/** Estado → etiqueta + colores (punto, borde izquierdo, badge). Nunca solo color: siempre con texto. */
const ESTADOS: Record<EstadoLote, { label: string; dot: string; border: string; badge: string }> = {
    VENCIDO: {
        label: 'Vencido',
        dot: 'bg-red-500',
        border: 'border-l-red-500',
        badge: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400',
    },
    CRITICO: {
        label: 'Crítico',
        dot: 'bg-orange-500',
        border: 'border-l-orange-500',
        badge: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-400',
    },
    PROXIMO_VENCER: {
        label: 'Próximo',
        dot: 'bg-amber-400',
        border: 'border-l-amber-400',
        badge: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400',
    },
    VIGENTE: {
        label: 'Vigente',
        dot: 'bg-emerald-500',
        border: 'border-l-emerald-500',
        badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400',
    },
    SIN_VENCIMIENTO: {
        label: 'Sin venc.',
        dot: 'bg-muted-foreground/40',
        border: 'border-l-border',
        badge: 'border-border bg-muted/50 text-muted-foreground',
    },
};

const ESTILO_CUENTA = {
    vencida: { label: 'CxC vencida', dot: 'bg-red-500', border: 'border-l-red-500', text: 'text-red-700 dark:text-red-400' },
    pendiente: { label: 'CxC por vencer', dot: 'bg-blue-500', border: 'border-l-blue-500', text: 'text-blue-700 dark:text-blue-400' },
};
const estiloCuenta = (c: CuentaCalendario) => (c.vencida ? ESTILO_CUENTA.vencida : ESTILO_CUENTA.pendiente);

// Severidad para ordenar: lo más urgente primero
const PRIORIDAD: Record<EstadoLote, number> = { VENCIDO: 0, CRITICO: 1, PROXIMO_VENCER: 2, VIGENTE: 3, SIN_VENCIMIENTO: 4 };

const formatBs = (monto: number) =>
    `Bs. ${monto.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatCant = (n: number) => Number(n).toLocaleString('es-BO', { maximumFractionDigits: 2 });

// Evita que el modal se cierre al hacer clic en el toast de confirmación (se renderiza fuera del modal)
export const ignorarClicEnToast = (e: Event) => {
    if ((e.target as HTMLElement | null)?.closest('[data-toast-confirmacion]')) {
        e.preventDefault();
    }
};

function ImagenProducto({ url, alt, className }: { url: string | null; alt: string; className: string }) {
    const [error, setError] = useState(false);

    if (!url || error) {
        return (
            <div className={cn(className, 'flex items-center justify-center bg-muted text-muted-foreground')}>
                <ImageOff className="h-1/2 w-1/2" />
            </div>
        );
    }

    return <img src={url} alt={alt} loading="lazy" onError={() => setError(true)} className={cn(className, 'object-cover')} />;
}

/** Fila compacta dentro de una celda del calendario. */
function ChipLote({ l }: { l: LoteCalendario }) {
    const e = ESTADOS[l.estado_vencimiento];
    return (
        <div
            className="flex items-center gap-1 rounded-sm px-1 py-px text-[10px] leading-4 hover:bg-muted"
            title={`#${l.producto_id} · ${l.producto_nombre ?? ''} · Lote ${l.lote} · ${formatCant(l.cantidad)} u. · ${e.label}`}
        >
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', e.dot)} />
            <ImagenProducto url={l.imagen_url} alt={l.producto_nombre ?? ''} className="h-5 w-5 shrink-0 rounded-sm" />
            <span className="min-w-0 flex-1 truncate">{l.producto_nombre ?? l.sku ?? '-'}</span>
            <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{formatCant(l.cantidad)}</span>
        </div>
    );
}

function ChipCuenta({ c }: { c: CuentaCalendario }) {
    const e = estiloCuenta(c);
    return (
        <div
            className="flex items-center gap-1 rounded-sm px-1 py-px text-[10px] leading-4 hover:bg-muted"
            title={`${c.cliente_nombre} · ${formatBs(c.saldo_pendiente)} · ${e.label}`}
        >
            <Wallet className={cn('h-2.5 w-2.5 shrink-0', e.text)} />
            <span className="min-w-0 flex-1 truncate">{c.cliente_nombre}</span>
            <span className={cn('shrink-0 font-mono tabular-nums', e.text)}>{Math.round(c.saldo_pendiente).toLocaleString('es-BO')}</span>
        </div>
    );
}

export default function CalendarioVencimientos({ lotes, cuentas, mes, filtros = {}, ruta = '/compras/lotes-vencimientos', onDarDeBaja, className }: Props) {
    const [diaSeleccionado, setDiaSeleccionado] = useState<string | null>(null);

    const fechaMes = useMemo(() => parse(mes, 'yyyy-MM', new Date()), [mes]);

    const dias = useMemo(
        () =>
            eachDayOfInterval({
                start: startOfWeek(startOfMonth(fechaMes), { weekStartsOn: 1 }),
                end: endOfWeek(endOfMonth(fechaMes), { weekStartsOn: 1 }),
            }),
        [fechaMes],
    );

    // Agrupar por fecha usando la cadena YYYY-MM-DD (evita desfases de zona horaria), lo más urgente primero
    const lotesPorDia = useMemo(() => {
        const mapa: Record<string, LoteCalendario[]> = {};
        lotes.forEach((l) => {
            (mapa[l.fecha_vencimiento] ??= []).push(l);
        });
        Object.values(mapa).forEach((arr) => arr.sort((a, b) => PRIORIDAD[a.estado_vencimiento] - PRIORIDAD[b.estado_vencimiento]));
        return mapa;
    }, [lotes]);

    const cuentasPorDia = useMemo(() => {
        const mapa: Record<string, CuentaCalendario[]> = {};
        (cuentas ?? []).forEach((c) => {
            (mapa[c.fecha_vencimiento] ??= []).push(c);
        });
        Object.values(mapa).forEach((arr) => arr.sort((a, b) => Number(b.vencida) - Number(a.vencida) || b.saldo_pendiente - a.saldo_pendiente));
        return mapa;
    }, [cuentas]);

    // KPIs del mes
    const resumen = useMemo(() => {
        const porEstado: Record<EstadoLote, number> = { VENCIDO: 0, CRITICO: 0, PROXIMO_VENCER: 0, VIGENTE: 0, SIN_VENCIMIENTO: 0 };
        lotes.forEach((l) => porEstado[l.estado_vencimiento]++);
        const lista = cuentas ?? [];
        return {
            porEstado,
            unidades: lotes.reduce((s, l) => s + Number(l.cantidad || 0), 0),
            cuentas: lista.length,
            cuentasVencidas: lista.filter((c) => c.vencida).length,
            montoCuentas: lista.reduce((s, c) => s + c.saldo_pendiente, 0),
        };
    }, [lotes, cuentas]);

    const cambiarMes = (delta: number) => irAMes(format(addMonths(fechaMes, delta), 'yyyy-MM'));

    const irAMes = (nuevoMes: string) => {
        const params: Record<string, string> = { mes: nuevoMes };
        Object.entries(filtros).forEach(([k, v]) => {
            if (v) params[k] = v;
        });
        router.get(ruta, params, {
            preserveState: true,
            preserveScroll: true,
            only: ['calendario', 'mesCalendario', ...(cuentas ? ['cuentasCalendario'] : [])],
        });
    };

    const lotesDelDia = diaSeleccionado ? lotesPorDia[diaSeleccionado] ?? [] : [];
    const cuentasDelDia = diaSeleccionado ? cuentasPorDia[diaSeleccionado] ?? [] : [];
    const totalMes = lotes.length + (cuentas?.length ?? 0);
    const esMesActual = format(new Date(), 'yyyy-MM') === mes;

    // Días del mes con eventos (vista agenda en móvil)
    const diasConEventos = dias.filter((d) => {
        const k = format(d, 'yyyy-MM-dd');
        return isSameMonth(d, fechaMes) && ((lotesPorDia[k]?.length ?? 0) + (cuentasPorDia[k]?.length ?? 0) > 0);
    });

    return (
        <BentoCard
            icon={CalendarDays}
            accent="blue"
            title="Calendario de vencimientos"
            aside={
                <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => cambiarMes(-1)} aria-label="Mes anterior">
                        <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <span className="min-w-28 text-center text-sm font-medium capitalize">{format(fechaMes, 'MMMM yyyy', { locale: es })}</span>
                    <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => cambiarMes(1)} aria-label="Mes siguiente">
                        <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={esMesActual} onClick={() => irAMes(format(new Date(), 'yyyy-MM'))}>
                        Hoy
                    </Button>
                </div>
            }
            className={cn('md:col-span-6', className)}
            bodyClassName="p-0"
        >
            {/* Franja de KPIs */}
            <KpiStrip className={cuentas ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}>
                <Kpi icon={Layers} label="Lotes del mes" value={lotes.length} hint={`${formatCant(resumen.unidades)} u.`} />
                <Kpi icon={AlertTriangle} label="Vencidos" value={resumen.porEstado.VENCIDO} tone={resumen.porEstado.VENCIDO ? 'text-red-600 dark:text-red-400' : undefined} />
                <Kpi icon={AlertTriangle} label="Críticos" value={resumen.porEstado.CRITICO} tone={resumen.porEstado.CRITICO ? 'text-orange-600 dark:text-orange-400' : undefined} />
                <Kpi icon={Clock} label="Próximos" value={resumen.porEstado.PROXIMO_VENCER} tone={resumen.porEstado.PROXIMO_VENCER ? 'text-amber-600 dark:text-amber-400' : undefined} />
                {cuentas && (
                    <Kpi
                        icon={Wallet}
                        label="Cuentas por cobrar"
                        value={formatBs(resumen.montoCuentas)}
                        hint={`${resumen.cuentas} cuenta${resumen.cuentas !== 1 ? 's' : ''} · ${resumen.cuentasVencidas} vencida${resumen.cuentasVencidas !== 1 ? 's' : ''}`}
                        tone={resumen.cuentasVencidas ? 'text-red-600 dark:text-red-400' : 'text-blue-700 dark:text-blue-400'}
                    />
                )}
            </KpiStrip>

            {/* Leyenda */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-[11px] text-muted-foreground">
                {(['VENCIDO', 'CRITICO', 'PROXIMO_VENCER', 'VIGENTE'] as EstadoLote[]).map((k) => (
                    <span key={k} className="flex items-center gap-1">
                        <span className={cn('h-1.5 w-1.5 rounded-full', ESTADOS[k].dot)} />
                        {ESTADOS[k].label}
                    </span>
                ))}
                {cuentas && (
                    <>
                        <span className="flex items-center gap-1">
                            <Wallet className="h-3 w-3 text-blue-600 dark:text-blue-400" /> CxC por vencer
                        </span>
                        <span className="flex items-center gap-1">
                            <Wallet className="h-3 w-3 text-red-600 dark:text-red-400" /> CxC vencida
                        </span>
                    </>
                )}
            </div>

            {/* Grilla mensual (escritorio) */}
            <div className="hidden md:block">
                <div className="grid grid-cols-7 border-b bg-muted/40">
                    {DIAS_SEMANA.map((d) => (
                        <div key={d} className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                            {d}
                        </div>
                    ))}
                </div>
                <div className="grid grid-cols-7 [&>*:nth-child(7n)]:border-r-0">
                    {dias.map((dia) => {
                        const clave = format(dia, 'yyyy-MM-dd');
                        const delDia = lotesPorDia[clave] ?? [];
                        const cuentasDia = cuentasPorDia[clave] ?? [];
                        const totalDia = delDia.length + cuentasDia.length;
                        const lotesVisibles = delDia.slice(0, MAX_POR_DIA);
                        const cuentasVisibles = cuentasDia.slice(0, MAX_POR_DIA - lotesVisibles.length);
                        const esDelMes = isSameMonth(dia, fechaMes);
                        const hoy = isToday(dia);
                        const hayVencido = delDia.some((l) => l.estado_vencimiento === 'VENCIDO') || cuentasDia.some((c) => c.vencida);

                        return (
                            <button
                                type="button"
                                key={clave}
                                disabled={totalDia === 0}
                                onClick={() => setDiaSeleccionado(clave)}
                                className={cn(
                                    'flex min-h-24 flex-col gap-0.5 border-r border-b p-1 text-left align-top outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                                    !esDelMes && 'bg-muted/30 text-muted-foreground/60',
                                    esDelMes && isWeekend(dia) && 'bg-muted/15',
                                    totalDia > 0 ? 'cursor-pointer hover:bg-muted/50' : 'cursor-default',
                                    hoy && 'bg-blue-500/5',
                                )}
                            >
                                <div className="flex items-center justify-between px-0.5">
                                    <span
                                        className={cn(
                                            'flex h-5 min-w-5 items-center justify-center rounded font-mono text-[11px] tabular-nums',
                                            hoy ? 'bg-blue-600 px-1 font-semibold text-white' : esDelMes ? 'text-foreground' : '',
                                        )}
                                    >
                                        {format(dia, 'd')}
                                    </span>
                                    {totalDia > 0 && (
                                        <span
                                            className={cn(
                                                'rounded px-1 font-mono text-[10px] tabular-nums',
                                                hayVencido ? 'bg-red-500/10 text-red-700 dark:text-red-400' : 'bg-muted text-muted-foreground',
                                            )}
                                        >
                                            {totalDia}
                                        </span>
                                    )}
                                </div>

                                {lotesVisibles.map((l) => (
                                    <ChipLote key={l.id} l={l} />
                                ))}
                                {cuentasVisibles.map((c) => (
                                    <ChipCuenta key={`cxc-${c.id}`} c={c} />
                                ))}

                                {totalDia > MAX_POR_DIA && (
                                    <span className="px-1 text-[10px] font-medium text-muted-foreground">+{totalDia - MAX_POR_DIA} más</span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Agenda (móvil) */}
            <div className="divide-y md:hidden">
                {diasConEventos.length === 0 && (
                    <p className="px-4 py-6 text-center text-sm text-muted-foreground">Sin vencimientos este mes</p>
                )}
                {diasConEventos.map((dia) => {
                    const clave = format(dia, 'yyyy-MM-dd');
                    const delDia = lotesPorDia[clave] ?? [];
                    const cuentasDia = cuentasPorDia[clave] ?? [];
                    return (
                        <button
                            type="button"
                            key={clave}
                            onClick={() => setDiaSeleccionado(clave)}
                            className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-muted/50"
                        >
                            <div className={cn('w-10 shrink-0 text-center', isToday(dia) && 'text-blue-600 dark:text-blue-400')}>
                                <div className="font-mono text-lg font-semibold leading-none tabular-nums">{format(dia, 'd')}</div>
                                <div className="text-[10px] uppercase text-muted-foreground">{format(dia, 'EEE', { locale: es })}</div>
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                                {delDia.slice(0, 3).map((l) => (
                                    <ChipLote key={l.id} l={l} />
                                ))}
                                {cuentasDia.slice(0, 2).map((c) => (
                                    <ChipCuenta key={`cxc-${c.id}`} c={c} />
                                ))}
                            </div>
                            <CountPill>{delDia.length + cuentasDia.length}</CountPill>
                        </button>
                    );
                })}
            </div>

            {totalMes === 0 && (
                <p className="hidden border-t px-4 py-2 text-center text-xs text-muted-foreground md:block">Sin vencimientos registrados en este mes</p>
            )}

            {/* Detalle del día */}
            <Dialog open={diaSeleccionado !== null} onOpenChange={(open) => !open && setDiaSeleccionado(null)}>
                <DialogContent className="w-[95vw] gap-3 sm:max-w-4xl" onInteractOutside={ignorarClicEnToast}>
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-base capitalize">
                            <CalendarDays className="h-4 w-4 text-muted-foreground" />
                            {diaSeleccionado && format(parse(diaSeleccionado, 'yyyy-MM-dd', new Date()), "EEEE d 'de' MMMM yyyy", { locale: es })}
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                            {lotesDelDia.length} lote{lotesDelDia.length !== 1 ? 's' : ''}
                            {cuentas && ` · ${cuentasDelDia.length} cuenta${cuentasDelDia.length !== 1 ? 's' : ''} por cobrar`}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="max-h-[70vh] space-y-3 overflow-y-auto">
                        {cuentasDelDia.length > 0 && (
                            <section className="overflow-hidden rounded-lg border">
                                <header className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs font-medium">
                                    <Wallet className="h-3.5 w-3.5 text-muted-foreground" />
                                    Cuentas por cobrar
                                    <CountPill>{cuentasDelDia.length}</CountPill>
                                    <span className="ml-auto font-mono tabular-nums">{formatBs(cuentasDelDia.reduce((s, c) => s + c.saldo_pendiente, 0))}</span>
                                </header>
                                <div className="divide-y">
                                    {cuentasDelDia.map((c) => {
                                        const e = estiloCuenta(c);
                                        return (
                                            <div key={`cxc-${c.id}`} className={cn('flex items-center gap-3 border-l-2 px-3 py-1.5 text-sm', e.border)}>
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate font-medium">{c.cliente_nombre}</div>
                                                    <a
                                                        href={`/ventas/cuentas-por-cobrar/${c.id}/show`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="Ver cuenta por cobrar (nueva pestaña)"
                                                        className="inline-flex items-center gap-0.5 font-mono text-xs text-blue-600 hover:underline dark:text-blue-400"
                                                    >
                                                        {c.referencia_documento ?? `#${c.id}`}
                                                        <ExternalLink className="h-3 w-3" />
                                                    </a>
                                                </div>
                                                <span className={cn('rounded border px-1.5 py-px text-[10px] font-medium', c.vencida ? ESTADOS.VENCIDO.badge : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-400')}>
                                                    {c.vencida ? 'Vencida' : c.estado}
                                                </span>
                                                <span className="w-28 shrink-0 text-right font-mono font-semibold tabular-nums">{formatBs(c.saldo_pendiente)}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        )}

                        {lotesDelDia.length > 0 && (
                            <section className="overflow-hidden rounded-lg border">
                                <header className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs font-medium">
                                    <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                                    Lotes
                                    <CountPill>{lotesDelDia.length}</CountPill>
                                    <span className="ml-auto font-mono tabular-nums text-muted-foreground">
                                        {formatCant(lotesDelDia.reduce((s, l) => s + Number(l.cantidad || 0), 0))} u.
                                    </span>
                                </header>
                                <div className="divide-y">
                                    {lotesDelDia.map((l) => {
                                        const e = ESTADOS[l.estado_vencimiento];
                                        return (
                                            <div key={l.id} className={cn('flex items-center gap-3 border-l-2 px-3 py-1.5', e.border)}>
                                                <ImagenProducto url={l.imagen_url} alt={l.producto_nombre ?? ''} className="h-10 w-10 shrink-0 rounded-md border" />
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate text-sm font-medium">{l.producto_nombre ?? 'Producto no encontrado'}</div>
                                                    <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                                                        <a
                                                            href={`/productos/${l.producto_id}/edit`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title="Editar producto (nueva pestaña)"
                                                            className="inline-flex items-center gap-0.5 font-mono text-blue-600 hover:underline dark:text-blue-400"
                                                        >
                                                            #{l.producto_id}
                                                            <ExternalLink className="h-3 w-3" />
                                                        </a>
                                                        <span>SKU <span className="font-mono text-foreground">{l.sku ?? '-'}</span></span>
                                                        <span className="break-all">Lote <span className="font-mono text-foreground">{l.lote}</span></span>
                                                        {l.almacen && <span>{l.almacen}</span>}
                                                    </div>
                                                </div>
                                                <span className={cn('rounded border px-1.5 py-px text-[10px] font-medium', e.badge)}>{e.label}</span>
                                                <span className="w-16 shrink-0 text-right font-mono text-sm font-semibold tabular-nums">{formatCant(l.cantidad)}</span>
                                                {onDarDeBaja && (
                                                    <Button
                                                        size="icon"
                                                        variant="ghost"
                                                        title="Dar de baja"
                                                        aria-label="Dar de baja"
                                                        className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40"
                                                        onClick={() => onDarDeBaja(l.id, l.lote)}
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </BentoCard>
    );
}
