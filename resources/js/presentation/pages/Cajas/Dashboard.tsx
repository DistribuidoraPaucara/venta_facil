/**
 * Page: Cajas/Dashboard — control de cajas de la empresa (admin).
 * Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 *
 * - Resumen del día (todos los turnos abiertos + cerrados hoy) con los colores identificativos de Caja.
 * - Tabla de turnos: abiertas (incluidas las de días anteriores) y cerradas hoy sin consolidar.
 * - Clic en un turno: abierto → caja del usuario; cerrado → detalle del cierre.
 */

import AppLayout from '@/layouts/app-layout';
import { formatCurrency } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import EstadoCierreBadge from '@/presentation/components/cajas/EstadoCierreBadge';
import { Button } from '@/presentation/components/ui/button';
import { type BreadcrumbItem } from '@/types';
import { Head, Link, router } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowDownLeft,
    ArrowUpRight,
    Banknote,
    CheckCircle2,
    ChevronRight,
    Clock,
    Download,
    History,
    LockOpen,
    Search,
    Users,
    Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';

interface Caja {
    id: number;
    user_id: number;
    nombre: string;
    usuario: { id: number; name: string };
    cierres_pendientes?: number;
}

type EstadoCodigo = 'PENDIENTE' | 'CONSOLIDADA' | 'RECHAZADA' | 'CORREGIDA';

interface Apertura {
    id: number;
    caja_id: number;
    user_id: number;
    monto_apertura: number;
    ingresos: number;
    egresos: number;
    efectivo_esperado: number;
    fecha: string;
    created_at: string;
    cierre?: {
        id: number;
        monto_real: number;
        diferencia: number;
        fecha_cierre: string;
        estado?: string;
        estado_codigo?: EstadoCodigo | null;
        created_at?: string;
    } | null;
}

interface ResumenDiarioTotal {
    total_montos_apertura: number;
    total_ingresos: number;
    total_egresos: number;
    efectivo_esperado: number;
    turnos_count: number;
    turnos_abiertos: number;
    turnos_cerrados: number;
}

interface Props {
    cajas: Caja[];
    aperturas_hoy: Apertura[];
    resumen_diario_total?: ResumenDiarioTotal;
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Cajas', href: '/cajas' },
    { title: 'Control de cajas', href: '/cajas/admin/dashboard' },
];

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false });

/** Días completos desde la apertura (0 = hoy) */
const diasDesde = (iso: string) => {
    const d = new Date(iso);
    d.setHours(0, 0, 0, 0);
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((hoy.getTime() - d.getTime()) / 86_400_000);
};

function Diferencia({ valor }: { valor: number }) {
    if (Math.abs(valor) < 0.005) {
        return (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3 w-3" /> Cuadra
            </span>
        );
    }
    const sobrante = valor > 0;
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums',
                sobrante ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400',
            )}
            title={sobrante ? 'Sobrante' : 'Faltante'}
        >
            {sobrante ? <ArrowUpRight className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
            {sobrante ? '+' : '−'}
            {formatCurrency(Math.abs(valor))}
        </span>
    );
}

type FiltroEstado = 'todos' | 'abiertos' | 'atrasados' | 'cerrados';

export default function Dashboard({ cajas, aperturas_hoy, resumen_diario_total }: Props) {
    const [busqueda, setBusqueda] = useState('');
    const [filtro, setFiltro] = useState<FiltroEstado>('todos');

    const cajaPorId = useMemo(() => new Map(cajas.map((c) => [c.id, c])), [cajas]);
    const pendientesConsolidar = cajas.reduce((s, c) => s + (c.cierres_pendientes || 0), 0);

    const turnos = useMemo(
        () =>
            aperturas_hoy.map((a) => {
                const caja = cajaPorId.get(a.caja_id);
                const dias = a.cierre ? 0 : diasDesde(a.fecha);
                return { ...a, caja, dias, atrasado: !a.cierre && dias > 0 };
            }),
        [aperturas_hoy, cajaPorId],
    );

    const conteo = {
        todos: turnos.length,
        abiertos: turnos.filter((t) => !t.cierre).length,
        atrasados: turnos.filter((t) => t.atrasado).length,
        cerrados: turnos.filter((t) => t.cierre).length,
    };

    const q = busqueda.trim().toLowerCase();
    const visibles = turnos.filter((t) => {
        if (filtro === 'abiertos' && t.cierre) return false;
        if (filtro === 'atrasados' && !t.atrasado) return false;
        if (filtro === 'cerrados' && !t.cierre) return false;
        if (!q) return true;
        return (
            String(t.id).includes(q.replace('#', '')) ||
            (t.cierre && String(t.cierre.id).includes(q.replace('#', ''))) ||
            t.caja?.usuario?.name.toLowerCase().includes(q) ||
            t.caja?.nombre.toLowerCase().includes(q)
        );
    });

    const abrirTurno = (t: Apertura) =>
        router.visit(t.cierre ? `/cajas/admin/reportes-diarios/${t.cierre.id}` : `/cajas/user/${t.user_id}`);

    const r = resumen_diario_total;
    const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
    const segmento = (activo: boolean) =>
        cn(
            'flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
            activo ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
        );

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Control de Cajas" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Control de cajas"
                    description="Turnos abiertos y cerrados hoy de todas las cajas de la empresa"
                    actions={
                        <>
                            <Button variant="outline" size="sm" asChild>
                                <a href="/cajas/admin/reporte-excel">
                                    <Download className="h-4 w-4" /> Reporte Excel
                                </a>
                            </Button>
                            <Button variant="outline" size="sm" asChild>
                                <Link href="/cajas/admin/reportes-diarios">
                                    <History className="h-4 w-4" /> Historial de cierres
                                </Link>
                            </Button>
                        </>
                    }
                />

                {/* Resumen del día */}
                {r && (
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                        <StatTile
                            className="md:col-span-1"
                            label="Turnos del día"
                            icon={Users}
                            accent="violet"
                            value={r.turnos_count}
                            hint={
                                <span>
                                    <span className="font-mono tabular-nums">{r.turnos_abiertos}</span> abiertos ·{' '}
                                    <span className="font-mono tabular-nums">{r.turnos_cerrados}</span> cerrados
                                </span>
                            }
                        />
                        <StatTile
                            className="md:col-span-1"
                            label="Monto de apertura"
                            icon={Wallet}
                            value={formatCurrency(r.total_montos_apertura)}
                            hint="Primer turno de cada caja"
                        />
                        <StatTile className="md:col-span-1" label="Ingresos" icon={ArrowDownLeft} accent="blue" value={`+${formatCurrency(r.total_ingresos)}`} hint="Ventas, pagos y otros ingresos" />
                        <StatTile className="md:col-span-1" label="Egresos" icon={ArrowUpRight} accent="rose" value={`−${formatCurrency(r.total_egresos)}`} hint="Gastos y salidas de caja" />
                        <StatTile
                            className="col-span-2 md:col-span-1"
                            label="Efectivo esperado"
                            icon={Banknote}
                            accent={r.efectivo_esperado < -0.005 ? 'red' : 'emerald'}
                            value={formatCurrency(r.efectivo_esperado)}
                            hint="Apertura + ingresos − egresos"
                        />
                    </div>
                )}

                {/* Avisos que requieren acción */}
                {(conteo.atrasados > 0 || pendientesConsolidar > 0) && (
                    <div className="flex flex-wrap gap-2">
                        {conteo.atrasados > 0 && (
                            <button
                                type="button"
                                onClick={() => setFiltro('atrasados')}
                                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                            >
                                <AlertTriangle className="h-3.5 w-3.5" />
                                {conteo.atrasados} {conteo.atrasados === 1 ? 'caja abierta' : 'cajas abiertas'} desde días anteriores
                            </button>
                        )}
                        {pendientesConsolidar > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs text-muted-foreground">
                                <Clock className="h-3.5 w-3.5 text-amber-500" />
                                <span className="font-mono font-medium text-foreground tabular-nums">{pendientesConsolidar}</span>
                                {pendientesConsolidar === 1 ? 'cierre pendiente' : 'cierres pendientes'} de consolidar
                            </span>
                        )}
                    </div>
                )}

                {/* Turnos */}
                <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
                        <div className="flex items-center gap-1 rounded-md bg-muted/50 p-0.5" role="group" aria-label="Estado del turno">
                            {(
                                [
                                    ['todos', 'Todos'],
                                    ['abiertos', 'Abiertos'],
                                    ['atrasados', 'De días anteriores'],
                                    ['cerrados', 'Cerrados hoy'],
                                ] as const
                            ).map(([valor, label]) => (
                                <button key={valor} type="button" className={segmento(filtro === valor)} onClick={() => setFiltro(valor)} aria-pressed={filtro === valor}>
                                    {label}
                                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{conteo[valor]}</span>
                                </button>
                            ))}
                        </div>
                        <div className="relative w-full sm:w-64">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busqueda}
                                onChange={(e) => setBusqueda(e.target.value)}
                                placeholder="Usuario, caja o N° de apertura"
                                className="h-8 w-full rounded-md border border-input bg-transparent pr-2 pl-8 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                                aria-label="Buscar turnos"
                            />
                        </div>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-full border-collapse text-[13px]">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Turno</th>
                                    <th className={th}>Usuario / Caja</th>
                                    <th className={th}>Apertura</th>
                                    <th className={th}>Cierre</th>
                                    <th className={cn(th, 'text-right')}>Inicial</th>
                                    <th className={cn(th, 'text-right')}>Ingresos</th>
                                    <th className={cn(th, 'text-right')}>Egresos</th>
                                    <th className={cn(th, 'text-right')}>Esperado</th>
                                    <th className={cn(th, 'text-right')}>Contado</th>
                                    <th className={th}>Diferencia</th>
                                    <th className={th}>Estado</th>
                                    <th className="w-8" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {visibles.map((t) => (
                                    <tr
                                        key={t.id}
                                        className="cursor-pointer transition-colors hover:bg-muted/40"
                                        onClick={() => abrirTurno(t)}
                                        title={t.cierre ? 'Ver el detalle del cierre' : 'Ver la caja del usuario'}
                                    >
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                            <span className="font-mono text-xs font-medium">#{t.id}</span>
                                            {t.cierre && <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">Cierre #{t.cierre.id}</span>}
                                        </td>
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                            <span className="font-medium">{t.caja?.usuario?.name ?? '—'}</span>
                                            {t.caja?.nombre && <span className="ml-1.5 text-xs text-muted-foreground">{t.caja.nombre}</span>}
                                        </td>
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                            <span className="font-mono text-xs tabular-nums">{hora(t.fecha)}</span>
                                            {t.atrasado && (
                                                <span
                                                    className="ml-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400"
                                                    title={new Date(t.fecha).toLocaleDateString('es-BO')}
                                                >
                                                    <AlertTriangle className="h-3 w-3" />
                                                    hace {t.dias} {t.dias === 1 ? 'día' : 'días'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                            {t.cierre ? hora(t.cierre.fecha_cierre) : '—'}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap tabular-nums">{formatCurrency(Number(t.monto_apertura))}</td>
                                        <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap text-blue-700 tabular-nums dark:text-blue-400">
                                            +{formatCurrency(Number(t.ingresos))}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap text-rose-700 tabular-nums dark:text-rose-400">
                                            −{formatCurrency(Number(t.egresos))}
                                        </td>
                                        <td
                                            className={cn(
                                                'px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums',
                                                Number(t.efectivo_esperado) < -0.005 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400',
                                            )}
                                            title={Number(t.efectivo_esperado) < -0.005 ? 'Efectivo en negativo: revisar egresos' : undefined}
                                        >
                                            {Number(t.efectivo_esperado) < -0.005 && <AlertTriangle className="mr-1 inline h-3 w-3" />}
                                            {formatCurrency(Number(t.efectivo_esperado))}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                                            {t.cierre ? formatCurrency(Number(t.cierre.monto_real)) : <span className="text-muted-foreground">—</span>}
                                        </td>
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                            {t.cierre ? <Diferencia valor={Number(t.cierre.diferencia)} /> : <span className="text-muted-foreground">—</span>}
                                        </td>
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                            {t.cierre ? (
                                                t.cierre.estado_codigo ? (
                                                    <EstadoCierreBadge estado={t.cierre.estado_codigo} size="sm" />
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">{t.cierre.estado ?? 'Cerrada'}</span>
                                                )
                                            ) : (
                                                <span
                                                    className={cn(
                                                        'inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium',
                                                        t.atrasado
                                                            ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                                                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
                                                    )}
                                                >
                                                    <LockOpen className="h-3 w-3" /> Abierta
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-2 py-1.5 text-muted-foreground">
                                            <ChevronRight className="h-4 w-4" />
                                        </td>
                                    </tr>
                                ))}
                                {visibles.length === 0 && (
                                    <tr>
                                        <td colSpan={12} className="px-4 py-10 text-center">
                                            <p className="text-sm text-muted-foreground">
                                                {turnos.length === 0 ? 'No hay turnos registrados hoy' : 'No hay turnos con este filtro'}
                                            </p>
                                            {turnos.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setFiltro('todos');
                                                        setBusqueda('');
                                                    }}
                                                    className="mt-2 text-xs font-medium underline underline-offset-2"
                                                >
                                                    Ver todos
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </AppLayout>
    );
}
