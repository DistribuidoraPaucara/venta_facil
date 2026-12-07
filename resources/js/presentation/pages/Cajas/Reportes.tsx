/**
 * Page: Cajas/Reportes — diferencias entre lo esperado y lo contado en los cierres.
 * Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 *
 * - Período con fechas (lo filtra el servidor).
 * - Totales: cierres con diferencia, sobrantes, faltantes, neto y usuario con más diferencias.
 * - Por usuario: cuántas diferencias tuvo y cuánto sobró/faltó.
 * - Detalle de cada cierre con diferencia (clic → detalle del cierre) y resumen diario por usuario.
 */

import AppLayout from '@/layouts/app-layout';
import { formatCurrency } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { type BreadcrumbItem } from '@/types';
import { Head, router } from '@inertiajs/react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowUpRight, ChevronRight, Download, Loader2, Scale, Search, Sigma, User } from 'lucide-react';
import { useMemo, useState } from 'react';

interface Discrepancia {
    id: number;
    caja_id: number;
    usuario: string;
    fecha: string;
    monto_apertura: number;
    monto_cierre: number;
    diferencia: number;
    observaciones?: string | null;
}

interface DatosResumen {
    fecha: string;
    usuario: string;
    total_apertura: number;
    total_ingresos: number; // Lo contado en los cierres del día (monto_real)
    total_egresos: number;
    diferencia_total: number;
}

interface Props {
    discrepancias: Discrepancia[];
    resumen_diario: DatosResumen[];
    estadisticas: {
        total_discrepancias: number;
        discrepancias_positivas: number;
        discrepancias_negativas: number;
        diferencia_total: number;
        promedio_discrepancia: number;
        usuario_con_mas_discrepancias: string;
    };
    fecha_inicio: string;
    fecha_fin: string;
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Cajas', href: '/cajas' },
    { title: 'Reportes', href: '/cajas/admin/reportes' },
];

const fecha = (iso: string) => format(parseISO(iso), 'dd/MM/yy', { locale: es });
const conSigno = (n: number) => `${n > 0.005 ? '+' : n < -0.005 ? '−' : ''}${formatCurrency(Math.abs(n))}`;

function Diferencia({ valor }: { valor: number }) {
    if (Math.abs(valor) < 0.005) return <span className="text-xs text-muted-foreground">Cuadra</span>;
    const sobrante = valor > 0;
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums',
                sobrante ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400',
            )}
        >
            {sobrante ? <ArrowUpRight className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
            {conSigno(valor)}
            <span className="font-sans font-normal">{sobrante ? 'sobrante' : 'faltante'}</span>
        </span>
    );
}

/** Campo CSV seguro (comas, comillas y saltos de línea) */
const csv = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

type Tipo = 'todas' | 'sobrantes' | 'faltantes';

export default function Reportes({ discrepancias, resumen_diario, estadisticas, fecha_inicio, fecha_fin }: Props) {
    const [busqueda, setBusqueda] = useState('');
    const [tipo, setTipo] = useState<Tipo>('todas');
    const [cargando, setCargando] = useState(false);

    const cambiarPeriodo = (inicio: string, fin: string) => {
        if (!inicio || !fin) return;
        router.get(
            '/cajas/admin/reportes',
            { fecha_inicio: inicio, fecha_fin: fin },
            { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) },
        );
    };

    // Totales en Bs (las estadísticas del servidor solo traen cantidades y el neto)
    const sobrante = discrepancias.filter((d) => d.diferencia > 0).reduce((s, d) => s + d.diferencia, 0);
    const faltante = discrepancias.filter((d) => d.diferencia < 0).reduce((s, d) => s - d.diferencia, 0);
    const neto = estadisticas.diferencia_total;

    // Diferencias por usuario (de más faltante a menos)
    const porUsuario = useMemo(() => {
        const mapa = new Map<string, { usuario: string; cantidad: number; sobrante: number; faltante: number }>();
        for (const d of discrepancias) {
            const u = mapa.get(d.usuario) ?? { usuario: d.usuario, cantidad: 0, sobrante: 0, faltante: 0 };
            u.cantidad++;
            if (d.diferencia > 0) u.sobrante += d.diferencia;
            else u.faltante -= d.diferencia;
            mapa.set(d.usuario, u);
        }
        return [...mapa.values()].sort((a, b) => b.faltante - a.faltante || b.cantidad - a.cantidad);
    }, [discrepancias]);

    const q = busqueda.trim().toLowerCase();
    const filtradas = discrepancias.filter(
        (d) =>
            (!q || d.usuario.toLowerCase().includes(q)) &&
            (tipo === 'todas' || (tipo === 'sobrantes' && d.diferencia > 0) || (tipo === 'faltantes' && d.diferencia < 0)),
    );

    const exportarCSV = () => {
        const filas = [
            ['Fecha', 'Usuario', 'Caja', 'Apertura', 'Contado', 'Diferencia', 'Tipo', 'Observaciones'],
            ...filtradas.map((d) => [
                format(parseISO(d.fecha), 'dd/MM/yyyy'),
                d.usuario,
                d.caja_id,
                d.monto_apertura.toFixed(2),
                d.monto_cierre.toFixed(2),
                d.diferencia.toFixed(2),
                d.diferencia > 0 ? 'Sobrante' : 'Faltante',
                d.observaciones || '',
            ]),
        ];
        // BOM para que Excel lea bien los acentos
        const blob = new Blob(['﻿' + filas.map((f) => f.map(csv).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `diferencias-cajas-${fecha_inicio}-a-${fecha_fin}.csv`;
        link.click();
        URL.revokeObjectURL(link.href);
    };

    const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
    const inputDenso =
        'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
    const segmento = (activo: boolean) =>
        cn(
            'flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
            activo ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
        );
    const total = estadisticas.discrepancias_positivas + estadisticas.discrepancias_negativas;
    const pctSobrantes = total > 0 ? (estadisticas.discrepancias_positivas / total) * 100 : 0;

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Reportes de Cajas" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Reportes de cajas"
                    description="Diferencias entre lo esperado y lo contado al cerrar caja"
                    actions={
                        <>
                            {cargando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Cargando" />}
                            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                Desde
                                <input type="date" value={fecha_inicio} max={fecha_fin} onChange={(e) => cambiarPeriodo(e.target.value, fecha_fin)} className={inputDenso} />
                            </label>
                            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                Hasta
                                <input type="date" value={fecha_fin} min={fecha_inicio} onChange={(e) => cambiarPeriodo(fecha_inicio, e.target.value)} className={inputDenso} />
                            </label>
                            <Button variant="outline" size="sm" onClick={exportarCSV} disabled={filtradas.length === 0}>
                                <Download className="h-4 w-4" /> CSV
                            </Button>
                        </>
                    }
                />

                {/* Totales del período */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    <StatTile
                        className="md:col-span-1"
                        label="Cierres con diferencia"
                        icon={Sigma}
                        accent="violet"
                        value={estadisticas.total_discrepancias}
                        hint={
                            <span>
                                <span className="font-mono tabular-nums">{estadisticas.discrepancias_positivas}</span> sobrantes ·{' '}
                                <span className="font-mono tabular-nums">{estadisticas.discrepancias_negativas}</span> faltantes
                            </span>
                        }
                    />
                    <StatTile className="md:col-span-1" label="Sobrantes" icon={ArrowUpRight} accent="orange" value={`+${formatCurrency(sobrante)}`} hint="Sobró dinero al contar" />
                    <StatTile className="md:col-span-1" label="Faltantes" icon={AlertTriangle} accent="red" value={`−${formatCurrency(faltante)}`} hint="Faltó dinero al contar" />
                    <StatTile
                        className="md:col-span-1"
                        label="Neto del período"
                        icon={Scale}
                        accent={neto < -0.005 ? 'red' : neto > 0.005 ? 'orange' : 'emerald'}
                        value={conSigno(neto)}
                        hint={<span className="font-mono tabular-nums">Promedio {conSigno(estadisticas.promedio_discrepancia)}</span>}
                    />
                    <StatTile
                        className="col-span-2 md:col-span-1"
                        label="Con más diferencias"
                        icon={User}
                        value={<span className="block truncate font-sans text-lg">{estadisticas.usuario_con_mas_discrepancias}</span>}
                        hint={porUsuario[0] ? `${porUsuario[0].cantidad} cierres con diferencia` : 'Sin diferencias'}
                    />
                </div>

                {/* Por usuario */}
                {porUsuario.length > 0 && (
                    <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
                            <h3 className="text-sm font-semibold tracking-tight">Diferencias por usuario</h3>
                            {/* Proporción sobrantes / faltantes (cantidad de cierres) */}
                            <div className="flex min-w-[16rem] items-center gap-2 text-[11px] text-muted-foreground">
                                <span className="font-mono tabular-nums">{estadisticas.discrepancias_positivas} sobr.</span>
                                <div className="flex h-2 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${Math.round(pctSobrantes)}% sobrantes`}>
                                    <div className="bg-amber-500" style={{ width: `${pctSobrantes}%` }} />
                                    <div className="bg-red-500" style={{ width: `${100 - pctSobrantes}%` }} />
                                </div>
                                <span className="font-mono tabular-nums">{estadisticas.discrepancias_negativas} falt.</span>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={th}>Usuario</th>
                                        <th className={cn(th, 'text-right')}>Cierres</th>
                                        <th className={cn(th, 'text-right')}>Sobrante</th>
                                        <th className={cn(th, 'text-right')}>Faltante</th>
                                        <th className={cn(th, 'text-right')}>Neto</th>
                                        <th className="w-8" />
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {porUsuario.map((u) => {
                                        const netoU = u.sobrante - u.faltante;
                                        return (
                                            <tr
                                                key={u.usuario}
                                                className={cn('cursor-pointer transition-colors hover:bg-muted/40', busqueda === u.usuario && 'bg-muted/40')}
                                                onClick={() => setBusqueda(busqueda === u.usuario ? '' : u.usuario)}
                                                title="Ver solo los cierres de este usuario"
                                            >
                                                <td className="px-3 py-1.5 font-medium whitespace-nowrap">{u.usuario}</td>
                                                <td className="px-3 py-1.5 text-right font-mono text-xs tabular-nums">{u.cantidad}</td>
                                                <td className="px-3 py-1.5 text-right font-mono text-xs text-amber-600 tabular-nums dark:text-amber-400">
                                                    {u.sobrante > 0 ? `+${formatCurrency(u.sobrante)}` : <span className="text-muted-foreground">—</span>}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono text-xs text-red-600 tabular-nums dark:text-red-400">
                                                    {u.faltante > 0 ? `−${formatCurrency(u.faltante)}` : <span className="text-muted-foreground">—</span>}
                                                </td>
                                                <td
                                                    className={cn(
                                                        'px-3 py-1.5 text-right font-mono text-xs font-semibold tabular-nums',
                                                        netoU < -0.005 ? 'text-red-600 dark:text-red-400' : netoU > 0.005 ? 'text-amber-600 dark:text-amber-400' : '',
                                                    )}
                                                >
                                                    {conSigno(netoU)}
                                                </td>
                                                <td className="px-2 py-1.5 text-muted-foreground">
                                                    <Search className="h-3.5 w-3.5" />
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Cierres con diferencia */}
                <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <h3 className="mr-1 text-sm font-semibold tracking-tight">Cierres con diferencia</h3>
                        <span className="rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground tabular-nums">{filtradas.length}</span>
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-1 rounded-md bg-muted/50 p-0.5" role="group" aria-label="Tipo de diferencia">
                                {(
                                    [
                                        ['todas', 'Todas'],
                                        ['sobrantes', 'Sobrantes'],
                                        ['faltantes', 'Faltantes'],
                                    ] as const
                                ).map(([valor, label]) => (
                                    <button key={valor} type="button" className={segmento(tipo === valor)} onClick={() => setTipo(valor)} aria-pressed={tipo === valor}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                            <div className="relative w-56">
                                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    type="search"
                                    value={busqueda}
                                    onChange={(e) => setBusqueda(e.target.value)}
                                    placeholder="Buscar usuario"
                                    className={cn(inputDenso, 'w-full pl-8')}
                                    aria-label="Buscar usuario"
                                />
                            </div>
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="min-w-full border-collapse text-[13px]">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Cierre</th>
                                    <th className={th}>Fecha</th>
                                    <th className={th}>Usuario</th>
                                    <th className={cn(th, 'text-right')}>Apertura</th>
                                    <th className={cn(th, 'text-right')}>Contado</th>
                                    <th className={th}>Diferencia</th>
                                    <th className={th}>Observaciones</th>
                                    <th className="w-8" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {filtradas.length > 0 ? (
                                    filtradas.map((d) => (
                                        <tr
                                            key={d.id}
                                            className="cursor-pointer transition-colors hover:bg-muted/40"
                                            onClick={() => router.visit(`/cajas/admin/reportes-diarios/${d.id}`)}
                                            title="Ver el detalle del cierre"
                                        >
                                            <td className="px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap">#{d.id}</td>
                                            <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap tabular-nums">{fecha(d.fecha)}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">{d.usuario}</td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                {formatCurrency(d.monto_apertura)}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums">{formatCurrency(d.monto_cierre)}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                <Diferencia valor={d.diferencia} />
                                            </td>
                                            <td className="max-w-[22rem] truncate px-3 py-1.5 text-xs text-muted-foreground" title={d.observaciones ?? ''}>
                                                {d.observaciones || '—'}
                                            </td>
                                            <td className="px-2 py-1.5 text-muted-foreground">
                                                <ChevronRight className="h-4 w-4" />
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={8} className="px-4 py-10 text-center text-sm text-muted-foreground">
                                            {discrepancias.length === 0 ? 'Todos los cierres del período cuadran' : 'No hay cierres con este filtro'}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Resumen diario por usuario */}
                <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                    <div className="flex items-center gap-2 border-b px-4 py-2.5">
                        <h3 className="text-sm font-semibold tracking-tight">Resumen diario por usuario</h3>
                        <span className="rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground tabular-nums">{resumen_diario.length}</span>
                    </div>
                    <div className="max-h-[28rem] overflow-auto">
                        <table className="min-w-full border-collapse text-[13px]">
                            <thead className="sticky top-0 border-b bg-muted">
                                <tr>
                                    <th className={th}>Fecha</th>
                                    <th className={th}>Usuario</th>
                                    <th className={cn(th, 'text-right')}>Apertura</th>
                                    <th className={cn(th, 'text-right')}>Contado</th>
                                    <th className={th}>Diferencia</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {resumen_diario.length > 0 ? (
                                    resumen_diario.map((r) => (
                                        <tr key={`${r.fecha}-${r.usuario}`} className="hover:bg-muted/40">
                                            <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap tabular-nums">{fecha(r.fecha)}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">{r.usuario}</td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                {formatCurrency(r.total_apertura)}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap text-emerald-700 tabular-nums dark:text-emerald-400">
                                                {formatCurrency(r.total_ingresos)}
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                <Diferencia valor={r.diferencia_total} />
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-10 text-center text-sm text-muted-foreground">
                                            Sin cierres en el período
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
