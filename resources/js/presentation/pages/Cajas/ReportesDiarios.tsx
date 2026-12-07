/**
 * Page: Cajas/ReportesDiarios — historial de cierres de caja.
 * Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 *
 * - Filtros: búsqueda (folio, N° de apertura o usuario), rango de fechas, usuario y solo con diferencia.
 * - Los totales de arriba respetan los filtros (los calcula el servidor sobre el mismo resultado).
 * - Por cierre: ver detalle, imprimir y descargar PDF.
 */

import AppLayout from '@/layouts/app-layout';
import { formatCurrency } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import EstadoCierreBadge from '@/presentation/components/cajas/EstadoCierreBadge';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/presentation/components/ui/dropdown-menu';
import { type BreadcrumbItem } from '@/types';
import { Head, Link, router } from '@inertiajs/react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowUpRight,
    Banknote,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Download,
    Eye,
    Loader2,
    MessageSquare,
    MoreVertical,
    Printer,
    Scale,
    Search,
    Sigma,
    X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';

interface CierreDiarioGeneral {
    id: number;
    apertura_caja_id: number;
    usuario_id: number;
    fecha_ejecucion: string;
    fecha_apertura: string | null;
    fecha_cierre: string | null;
    total_monto_esperado: number;
    total_monto_real: number;
    total_diferencias: number;
    observaciones?: string | null;
    estado?: 'PENDIENTE' | 'CONSOLIDADA' | 'RECHAZADA' | 'CORREGIDA' | null;
    usuario: { id: number; name: string };
    caja?: { id: number; nombre: string };
}

interface Usuario {
    id: number;
    name: string;
}

interface Filtros {
    busqueda?: string | null;
    desde?: string | null;
    hasta?: string | null;
    usuario_id?: string | null;
    solo_discrepancias?: boolean;
}

interface Props {
    puedeVerTodos?: boolean; // Admin: cierres de todos; cajero: solo los suyos (lo aplica el servidor)
    cierres: {
        data: CierreDiarioGeneral[];
        total: number;
        per_page: number;
        current_page: number;
        last_page: number;
        from: number | null;
        to: number | null;
        prev_page_url: string | null;
        next_page_url: string | null;
    };
    estadisticas: {
        total_cierres: number;
        cierres_con_discrepancias: number;
        total_monto_esperado: number;
        total_monto_procesado: number;
        total_sobrante: number;
        total_faltante: number;
        total_neto: number;
    };
    usuarios: Usuario[];
    filtros: Filtros;
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Cajas', href: '/cajas' },
    { title: 'Reportes diarios', href: '/cajas/admin/reportes-diarios' },
];

const fechaHora = (iso: string | null) => (iso ? format(parseISO(iso), 'dd/MM/yy HH:mm', { locale: es }) : '—');

/** Diferencia de un cierre: cuadra / sobrante / faltante, siempre con icono y signo */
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
            <span className="font-sans font-normal">{sobrante ? 'sobrante' : 'faltante'}</span>
        </span>
    );
}

export default function ReportesDiarios({ puedeVerTodos = false, cierres, estadisticas, usuarios, filtros }: Props) {
    const [busqueda, setBusqueda] = useState(filtros.busqueda || '');
    const [cargando, setCargando] = useState(false);
    const [cierreSeleccionado, setCierreSeleccionado] = useState<CierreDiarioGeneral | null>(null);

    const actuales: Filtros = {
        busqueda: filtros.busqueda || '',
        desde: filtros.desde || '',
        hasta: filtros.hasta || '',
        usuario_id: filtros.usuario_id ? String(filtros.usuario_id) : '',
        solo_discrepancias: Boolean(filtros.solo_discrepancias),
    };

    // Cada cambio de filtro consulta al servidor (los totales dependen de él)
    const filtrar = (cambios: Partial<Filtros>) => {
        const f = { ...actuales, ...cambios };
        const params: Record<string, string> = {};
        if (f.busqueda?.trim()) params.busqueda = f.busqueda.trim();
        if (f.desde) params.desde = f.desde;
        if (f.hasta) params.hasta = f.hasta;
        if (f.usuario_id) params.usuario_id = f.usuario_id;
        if (f.solo_discrepancias) params.solo_discrepancias = '1';
        router.get('/cajas/admin/reportes-diarios', params, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
            onStart: () => setCargando(true),
            onFinish: () => setCargando(false),
        });
    };

    const buscar = (e: FormEvent) => {
        e.preventDefault();
        filtrar({ busqueda });
    };

    const hayFiltros = Boolean(actuales.busqueda || actuales.desde || actuales.hasta || (puedeVerTodos && actuales.usuario_id) || actuales.solo_discrepancias);
    const limpiar = () => {
        setBusqueda('');
        filtrar({ busqueda: '', desde: '', hasta: '', usuario_id: '', solo_discrepancias: false });
    };

    const irA = (url: string | null) => url && router.get(url, {}, { preserveState: true, preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });

    const usuarioFiltrado = usuarios.find((u) => String(u.id) === actuales.usuario_id);
    const inputDenso =
        'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
    const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
    const e = estadisticas;

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Reportes Diarios de Cajas" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Historial de cierres de caja"
                    description={!puedeVerTodos ? 'Tus cierres de caja' : usuarioFiltrado ? `Cierres de ${usuarioFiltrado.name}` : 'Cierres de todas las cajas de la empresa'}
                    actions={
                        <Button variant="outline" size="sm" asChild>
                            <Link href="/cajas">
                                <ArrowLeft className="h-4 w-4" /> Volver a mi caja
                            </Link>
                        </Button>
                    }
                />

                {/* Totales del resultado filtrado */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile
                        className="md:col-span-1"
                        label="Cierres"
                        icon={Sigma}
                        accent="violet"
                        value={e.total_cierres}
                        hint={
                            e.cierres_con_discrepancias > 0 ? (
                                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                    <AlertTriangle className="h-3 w-3" /> {e.cierres_con_discrepancias} con diferencia
                                </span>
                            ) : (
                                'Todos cuadran'
                            )
                        }
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Contado"
                        icon={Banknote}
                        accent="emerald"
                        value={formatCurrency(e.total_monto_procesado)}
                        hint={<span className="font-mono tabular-nums">Esperado {formatCurrency(e.total_monto_esperado)}</span>}
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Sobrantes / Faltantes"
                        icon={Scale}
                        accent={e.total_faltante > 0 ? 'red' : 'cyan'}
                        value={
                            <span className="flex items-baseline gap-2 text-xl">
                                <span className="text-amber-600 dark:text-amber-400">+{formatCurrency(e.total_sobrante)}</span>
                                <span className="text-red-600 dark:text-red-400">−{formatCurrency(e.total_faltante)}</span>
                            </span>
                        }
                        hint="Suma de las diferencias de cada cierre"
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Neto del período"
                        icon={Scale}
                        accent={e.total_neto < -0.005 ? 'red' : e.total_neto > 0.005 ? 'orange' : 'emerald'}
                        value={`${e.total_neto > 0.005 ? '+' : e.total_neto < -0.005 ? '−' : ''}${formatCurrency(Math.abs(e.total_neto))}`}
                        hint={e.total_neto < -0.005 ? 'Faltó dinero' : e.total_neto > 0.005 ? 'Sobró dinero' : 'Sin diferencia'}
                    />
                </div>

                <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                    {/* Filtros */}
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <form onSubmit={buscar} className="relative min-w-[14rem] flex-1">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busqueda}
                                onChange={(ev) => setBusqueda(ev.target.value)}
                                placeholder={puedeVerTodos ? 'Folio, N° de apertura o usuario · Enter para buscar' : 'Folio o N° de apertura · Enter para buscar'}
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar cierres"
                            />
                        </form>
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            Desde
                            <input type="date" value={actuales.desde || ''} onChange={(ev) => filtrar({ desde: ev.target.value })} className={inputDenso} />
                        </label>
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            Hasta
                            <input type="date" value={actuales.hasta || ''} onChange={(ev) => filtrar({ hasta: ev.target.value })} className={inputDenso} />
                        </label>
                        {puedeVerTodos && (
                            <select value={actuales.usuario_id || ''} onChange={(ev) => filtrar({ usuario_id: ev.target.value })} className={inputDenso} aria-label="Usuario">
                                <option value="">Todos los usuarios</option>
                                {usuarios.map((u) => (
                                    <option key={u.id} value={u.id}>
                                        {u.name}
                                    </option>
                                ))}
                            </select>
                        )}
                        <button
                            type="button"
                            aria-pressed={actuales.solo_discrepancias}
                            onClick={() => filtrar({ solo_discrepancias: !actuales.solo_discrepancias })}
                            className={cn(
                                'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                                actuales.solo_discrepancias
                                    ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                        >
                            <AlertTriangle className="h-3.5 w-3.5" /> Solo con diferencia
                        </button>
                        {hayFiltros && (
                            <button
                                type="button"
                                onClick={limpiar}
                                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" /> Limpiar
                            </button>
                        )}
                        {cargando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Cargando" />}
                    </div>

                    {/* Tabla */}
                    <div className={cn('overflow-x-auto transition-opacity', cargando && 'opacity-60')}>
                        <table className="min-w-full border-collapse text-[13px]">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Folio</th>
                                    <th className={th}>{puedeVerTodos ? 'Usuario / Caja' : 'Caja'}</th>
                                    <th className={th}>Apertura</th>
                                    <th className={th}>Cierre</th>
                                    <th className={cn(th, 'text-right')}>Esperado</th>
                                    <th className={cn(th, 'text-right')}>Contado</th>
                                    <th className={th}>Diferencia</th>
                                    <th className={th}>Estado</th>
                                    <th className="w-10" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {cierres.data.length > 0 ? (
                                    cierres.data.map((cierre) => (
                                        <tr
                                            key={cierre.id}
                                            className="cursor-pointer transition-colors hover:bg-muted/40"
                                            onClick={() => router.visit(`/cajas/admin/reportes-diarios/${cierre.id}`)}
                                        >
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                <span className="font-mono text-xs font-medium">#{cierre.id}</span>
                                                <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">Apert. #{cierre.apertura_caja_id}</span>
                                                {cierre.observaciones && (
                                                    <span title={cierre.observaciones} aria-label={`Observaciones: ${cierre.observaciones}`}>
                                                        <MessageSquare className="ml-1.5 inline h-3 w-3 text-muted-foreground" />
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                {puedeVerTodos && <span className="mr-1.5 font-medium">{cierre.usuario.name}</span>}
                                                {cierre.caja?.nombre && <span className={cn(puedeVerTodos ? 'text-xs text-muted-foreground' : 'font-medium')}>{cierre.caja.nombre}</span>}
                                            </td>
                                            <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap tabular-nums">{fechaHora(cierre.fecha_apertura)}</td>
                                            <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                {fechaHora(cierre.fecha_cierre)}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                {formatCurrency(Number(cierre.total_monto_esperado))}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
                                                {formatCurrency(Number(cierre.total_monto_real))}
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                <Diferencia valor={Number(cierre.total_diferencias)} />
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                {cierre.estado ? <EstadoCierreBadge estado={cierre.estado} size="sm" /> : <span className="text-muted-foreground">—</span>}
                                            </td>
                                            <td className="px-2 py-1 text-right" onClick={(ev) => ev.stopPropagation()}>
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Acciones">
                                                            <MoreVertical className="h-4 w-4" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end">
                                                        <DropdownMenuItem onClick={() => router.visit(`/cajas/admin/reportes-diarios/${cierre.id}`)}>
                                                            <Eye className="h-4 w-4" /> Ver detalle
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem onClick={() => setCierreSeleccionado(cierre)}>
                                                            <Printer className="h-4 w-4" /> Imprimir
                                                        </DropdownMenuItem>
                                                        <DropdownMenuItem
                                                            onClick={() => {
                                                                window.location.href = `/cajas/admin/reportes-diarios/${cierre.id}/descargar?formato=A4`;
                                                            }}
                                                        >
                                                            <Download className="h-4 w-4" /> Descargar PDF
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={9} className="px-4 py-10 text-center">
                                            <p className="text-sm text-muted-foreground">No hay cierres con estos filtros</p>
                                            {hayFiltros && (
                                                <button type="button" onClick={limpiar} className="mt-2 text-xs font-medium underline underline-offset-2">
                                                    Limpiar filtros
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Paginación */}
                    {cierres.total > 0 && (
                        <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <span>
                                <span className="font-mono tabular-nums">
                                    {cierres.from}–{cierres.to}
                                </span>{' '}
                                de <span className="font-mono font-medium text-foreground tabular-nums">{cierres.total}</span>
                            </span>
                            {cierres.last_page > 1 && (
                                <div className="flex items-center gap-1">
                                    <Button variant="outline" size="icon" className="h-7 w-7" disabled={!cierres.prev_page_url} onClick={() => irA(cierres.prev_page_url)} aria-label="Página anterior">
                                        <ChevronLeft className="h-4 w-4" />
                                    </Button>
                                    <span className="px-2 font-mono tabular-nums">
                                        {cierres.current_page} / {cierres.last_page}
                                    </span>
                                    <Button variant="outline" size="icon" className="h-7 w-7" disabled={!cierres.next_page_url} onClick={() => irA(cierres.next_page_url)} aria-label="Página siguiente">
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Modal de impresión */}
            {cierreSeleccionado && (
                <OutputSelectionModal
                    isOpen
                    onClose={() => setCierreSeleccionado(null)}
                    documentoId={cierreSeleccionado.apertura_caja_id}
                    tipoDocumento="caja"
                    printType="cierre"
                    documentoInfo={{
                        numero: `Cierre #${cierreSeleccionado.id}`,
                        fecha: format(parseISO(cierreSeleccionado.fecha_ejecucion), 'dd/MM/yyyy HH:mm', { locale: es }),
                    }}
                />
            )}
        </AppLayout>
    );
}
