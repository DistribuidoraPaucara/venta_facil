/**
 * Component: HistorialAperturasTable
 *
 * Responsabilidades:
 * ✅ Mostrar historial de cajas abiertas y cerradas
 * ✅ Filtrar por rango de fechas
 * ✅ Mostrar estado de cada caja (Abierta/Cerrada)
 * ✅ Mostrar diferencia entre monto esperado y real
 * ✅ Indicadores visuales de discrepancias
 * ✅ Acordeón expandible para ver movimientos de cada período
 */

import React, { useState, useMemo } from 'react';
import { router } from '@inertiajs/react';
import { formatCurrency, toNumber, formatDateTime } from '@/lib/cajas.utils';
import { Calendar, ChevronDown, ChevronRight, Loader, Printer } from 'lucide-react';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import type { AperturaHistorico, MovimientoCaja } from '@/domain/entities/cajas';

interface Props {
    historicoAperturas: AperturaHistorico[];
    // Rango que filtró el servidor (sin rango llegan solo las últimas 50 aperturas)
    historialFiltro?: { desde: string | null; hasta: string | null };
}

// Día local (YYYY-MM-DD) de una fecha ISO: cortar el ISO en UTC pasaba al día siguiente lo abierto después de las 20:00
const diaLocal = (iso: string) => new Date(iso).toLocaleDateString('en-CA');

// Diferencia de un cierre: sobrante (+), faltante (-) o cuadra
const describirDiferencia = (diferencia: number | string | null) => {
    if (diferencia === null || diferencia === undefined) return null;
    const d = toNumber(diferencia);
    if (Math.abs(d) < 0.005) return { texto: 'Cuadra', clase: 'text-green-600 dark:text-green-400' };
    return d > 0
        ? { texto: `Sobrante +${formatCurrency(d)}`, clase: 'text-amber-600 dark:text-amber-400 font-semibold' }
        : { texto: `Faltante -${formatCurrency(Math.abs(d))}`, clase: 'text-red-600 dark:text-red-400 font-semibold' };
};

interface MovimientosData {
    movimientos: MovimientoCaja[];
    total: number;
    count: number;
}

export function HistorialAperturasTable({ historicoAperturas, historialFiltro }: Props) {
    const [filtroFechaInicio, setFiltroFechaInicio] = useState<string>(historialFiltro?.desde ?? '');
    const [filtroFechaFin, setFiltroFechaFin] = useState<string>(historialFiltro?.hasta ?? '');
    const [cargandoRango, setCargandoRango] = useState(false);

    // Las fechas se piden al servidor: así se puede consultar cualquier período, no solo las últimas 50 aperturas
    const cambiarRango = (desde: string, hasta: string) => {
        setFiltroFechaInicio(desde);
        setFiltroFechaFin(hasta);
        setCargandoRango(true);
        router.reload({
            only: ['historicoAperturas', 'historialFiltro'],
            data: { historial_desde: desde || undefined, historial_hasta: hasta || undefined },
            onFinish: () => setCargandoRango(false),
        });
    };
    const [filtroCaja, setFiltroCaja] = useState<string>('');
    const [filtroVentas, setFiltroVentas] = useState<string>(''); // ✅ NUEVO: Filtro por estado de ventas
    const [filtroMovimientosVentas, setFiltroMovimientosVentas] = useState<Record<number, string>>({}); // ✅ NUEVO: Filtro de ventas en movimientos por apertura
    const [expandedAperturaId, setExpandedAperturaId] = useState<number | null>(null);
    const [movimientosLoading, setMovimientosLoading] = useState<number | null>(null);
    const [movimientosCached, setMovimientosCached] = useState<Record<number, MovimientosData>>({});
    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; aperturaId?: number; printType?: 'cierre' | 'movimientos' }>({ isOpen: false });

    // Obtener cajas únicas para el filtro
    const cajasUnicas = useMemo(() => {
        return Array.from(new Set(historicoAperturas.map(a => a.caja_nombre)));
    }, [historicoAperturas]);

    // ✅ NUEVO: Función para filtrar movimientos por estado de venta
    const getMovimientosFiltrados = (aperturaId: number, movimientos: MovimientoCaja[]) => {
        const filtro = filtroMovimientosVentas[aperturaId] || '';

        if (!filtro) return movimientos;

        return movimientos.filter(mov => {
            if (!mov.venta || !mov.venta.estado_documento) return true;

            const codigo = mov.venta.estado_documento.codigo?.toUpperCase();

            if (filtro === 'aprobadas' && (codigo === 'APROBADO' || codigo === 'APROBADA')) {
                return true;
            }
            if (filtro === 'anuladas' && (codigo === 'ANULADO' || codigo === 'ANULADA')) {
                return true;
            }

            return !filtro;
        });
    };

    // Filtrar aperturas
    const aperturasFiltradas = useMemo(() => {
        return historicoAperturas.filter(apertura => {
            // Fechas (el servidor ya filtró; esto cubre el instante mientras llega la respuesta)
            if (filtroFechaInicio && diaLocal(apertura.fecha_apertura) < filtroFechaInicio) return false;
            if (filtroFechaFin && diaLocal(apertura.fecha_apertura) > filtroFechaFin) return false;

            // Filtro por caja
            if (filtroCaja && apertura.caja_nombre !== filtroCaja) return false;

            // ✅ NUEVO: Filtro por estado de ventas
            if (filtroVentas === 'aprobadas' && apertura.vendidas_aprobadas === 0) return false;
            if (filtroVentas === 'anuladas' && apertura.vendidas_anuladas === 0) return false;

            return true;
        });
    }, [historicoAperturas, filtroFechaInicio, filtroFechaFin, filtroCaja, filtroVentas]);

    // Calcular estadísticas del filtro
    const stats = useMemo(() => {
        const cerradas = aperturasFiltradas.filter(a => a.estado === 'Cerrada');
        const diferencias = cerradas.map(a => toNumber(a.diferencia));
        return {
            total: aperturasFiltradas.length,
            abiertas: aperturasFiltradas.length - cerradas.length,
            cerradas: cerradas.length,
            conDiscrepancia: diferencias.filter(d => Math.abs(d) >= 0.005).length,
            // Acumulado del período: lo que sobró y lo que faltó en los cierres, y el neto
            sobrante: diferencias.filter(d => d > 0).reduce((s, d) => s + d, 0),
            faltante: diferencias.filter(d => d < 0).reduce((s, d) => s + Math.abs(d), 0),
            neto: diferencias.reduce((s, d) => s + d, 0),
        };
    }, [aperturasFiltradas]);

    const getEstadoBadge = (estado: string) => {
        if (estado === 'Abierta') {
            return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300">
                🔓 Abierta
            </span>;
        }
        return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300">
            🔒 Cerrada
        </span>;
    };

    // ✅ NUEVO: Badge para estado de venta en movimientos
    const getEstadoVentaBadge = (mov: MovimientoCaja) => {
        if (!mov.venta || !mov.venta.estado_documento) {
            return null;
        }

        const codigo = mov.venta.estado_documento.codigo?.toUpperCase();

        if (codigo === 'APROBADO' || codigo === 'APROBADA') {
            return (
                <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                    ✅ {mov.venta.estado_documento.nombre}
                </span>
            );
        } else if (codigo === 'ANULADO' || codigo === 'ANULADA') {
            return (
                <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300">
                    ❌ {mov.venta.estado_documento.nombre}
                </span>
            );
        }

        return (
            <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300">
                ⚪ {mov.venta.estado_documento.nombre}
            </span>
        );
    };

    // ✅ NUEVO: Badge para el estado del cierre
    const getEstadoCierreBadge = (estadoCierre: string | null) => {
        if (!estadoCierre) {
            return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300">
                ⚪ Sin estado
            </span>;
        }

        switch (estadoCierre.toUpperCase()) {
            case 'PENDIENTE':
                return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300">
                    ⏳ Pendiente de Consolidación
                </span>;
            case 'CONSOLIDADA':
                return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300">
                    ✅ Consolidada
                </span>;
            case 'RECHAZADA':
                return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300">
                    ❌ Rechazada
                </span>;
            case 'CORREGIDA':
                return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300">
                    🔧 Corregida
                </span>;
            default:
                return <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300">
                    {estadoCierre}
                </span>;
        }
    };

    const cargarMovimientos = async (aperturaId: number) => {
        // Si ya está cargado, solo expandir/contraer
        if (movimientosCached[aperturaId]) {
            setExpandedAperturaId(expandedAperturaId === aperturaId ? null : aperturaId);
            return;
        }

        setMovimientosLoading(aperturaId);
        try {
            const response = await fetch(`/cajas/apertura/${aperturaId}/movimientos`);

            if (!response.ok) {
                throw new Error(`Error ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();

            setMovimientosCached({
                ...movimientosCached,
                [aperturaId]: data,
            });
            setExpandedAperturaId(aperturaId);
        } catch (error) {
            console.error('Error cargando movimientos:', error);
            // Aquí puedes agregar notificación al usuario si lo deseas
        } finally {
            setMovimientosLoading(null);
        }
    };

    if (!historicoAperturas || historicoAperturas.length === 0) {
        return (
            <div className="overflow-hidden rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="p-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                        📋 Historial de Cajas Abiertas y Cerradas
                    </h3>
                    <div className="flex flex-col items-center justify-center py-12">
                        <div className="text-4xl mb-2 opacity-50">📦</div>
                        <p className="text-lg font-medium text-slate-900 dark:text-slate-100 mb-2">
                            Aún no hay historial de aperturas
                        </p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                            El historial aparecerá aquí cuando se abran cajas
                        </p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="p-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                    📋 Historial de Cajas Abiertas y Cerradas
                </h3>

                {/* Filtros */}
                <div className="mb-6 grid grid-cols-1 md:grid-cols-5 gap-4">
                    <div>
                        <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                            <Calendar className="w-4 h-4 inline mr-2" />
                            Desde
                        </label>
                        <input
                            type="date"
                            value={filtroFechaInicio}
                            onChange={(e) => cambiarRango(e.target.value, filtroFechaFin)}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                    </div>

                    <div>
                        <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                            <Calendar className="w-4 h-4 inline mr-2" />
                            Hasta
                        </label>
                        <input
                            type="date"
                            value={filtroFechaFin}
                            onChange={(e) => cambiarRango(filtroFechaInicio, e.target.value)}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                    </div>

                    <div>
                        <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                            Caja
                        </label>
                        <select
                            value={filtroCaja}
                            onChange={(e) => setFiltroCaja(e.target.value)}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                            <option value="">Todas las cajas</option>
                            {cajasUnicas.map(caja => (
                                <option key={caja} value={caja}>{caja}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                            Ventas
                        </label>
                        <select
                            value={filtroVentas}
                            onChange={(e) => setFiltroVentas(e.target.value)}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                            <option value="">Todas</option>
                            <option value="aprobadas">Solo Aprobadas</option>
                            <option value="anuladas">Solo Anuladas</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                            &nbsp;
                        </label>
                        <button
                            onClick={() => {
                                if (filtroFechaInicio || filtroFechaFin) cambiarRango('', '');
                                setFiltroCaja('');
                                setFiltroVentas('');
                            }}
                            className="h-8 w-full px-2.5 text-xs bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-200 dark:hover:bg-slate-600 transition"
                        >
                            Limpiar filtros
                        </button>
                    </div>
                </div>

                {/* Resumen de filtros */}
                <div className="mb-6 grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-blue-50 dark:bg-blue-900/20 rounded-md p-2.5">
                        <p className="text-xs text-blue-600 dark:text-blue-400 mb-1">Total</p>
                        <p className="text-base font-semibold tabular-nums text-blue-900 dark:text-blue-100">{stats.total}</p>
                    </div>
                    <div className="bg-green-50 dark:bg-green-900/20 rounded-md p-2.5">
                        <p className="text-xs text-green-600 dark:text-green-400 mb-1">Abiertas</p>
                        <p className="text-base font-semibold tabular-nums text-green-900 dark:text-green-100">{stats.abiertas}</p>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-700/20 rounded-md p-2.5">
                        <p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Cerradas</p>
                        <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{stats.cerradas}</p>
                    </div>
                    <div className={`rounded-md p-2.5 ${stats.conDiscrepancia > 0 ? 'bg-red-50 dark:bg-red-900/20' : 'bg-green-50 dark:bg-green-900/20'}`}>
                        <p className={`text-xs mb-1 ${stats.conDiscrepancia > 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>
                            Con discrepancia
                        </p>
                        <p className={`text-base font-semibold tabular-nums ${stats.conDiscrepancia > 0 ? 'text-red-900 dark:text-red-100' : 'text-green-900 dark:text-green-100'}`}>
                            {stats.conDiscrepancia}
                        </p>
                    </div>
                </div>

                {/* Sobrantes y faltantes acumulados en los cierres del período */}
                {stats.cerradas > 0 && (
                    <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div className="rounded-md bg-amber-50 p-2.5 dark:bg-amber-900/20">
                            <p className="mb-1 text-xs text-amber-700 dark:text-amber-400">Sobrantes</p>
                            <p className="text-base font-semibold tabular-nums text-amber-800 dark:text-amber-200">+{formatCurrency(stats.sobrante)}</p>
                        </div>
                        <div className="rounded-md bg-red-50 p-2.5 dark:bg-red-900/20">
                            <p className="mb-1 text-xs text-red-600 dark:text-red-400">Faltantes</p>
                            <p className="text-base font-semibold tabular-nums text-red-800 dark:text-red-200">-{formatCurrency(stats.faltante)}</p>
                        </div>
                        <div className="rounded-md bg-slate-50 p-2.5 dark:bg-slate-700/30">
                            <p className="mb-1 text-xs text-slate-600 dark:text-slate-400">Neto del período</p>
                            <p className={`text-base font-semibold tabular-nums ${stats.neto < 0 ? 'text-red-700 dark:text-red-300' : stats.neto > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-green-700 dark:text-green-300'}`}>
                                {stats.neto > 0 ? '+' : stats.neto < 0 ? '-' : ''}{formatCurrency(Math.abs(stats.neto))}
                            </p>
                        </div>
                    </div>
                )}

                {cargandoRango && <p className="mb-4 text-sm text-muted-foreground">Cargando el período…</p>}
                {!filtroFechaInicio && !filtroFechaFin && historicoAperturas.length >= 50 && (
                    <p className="mb-4 text-xs text-muted-foreground">Se muestran las últimas 50 aperturas. Elige un rango de fechas para ver períodos anteriores.</p>
                )}

                {/* Tabla */}
                <div className="overflow-x-auto">
                    <table className="min-w-full border-collapse text-[13px]">
                        <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                                <th className="w-10"></th>
                                <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                    Caja
                                </th>
                                <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                    Fechas
                                </th>
                                <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                    Monto Apertura
                                </th>
                                <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                    Ventas
                                </th>
                                <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                    Estado
                                </th>
                                <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                    Acciones
                                </th>
                            </tr>
                        </thead>
                        <tbody className="bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                            {aperturasFiltradas.map((apertura) => (
                                <React.Fragment key={apertura.id}>
                                    <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                                        <td
                                            className="w-10 px-2 py-1.5 text-right cursor-pointer"
                                            onClick={() => cargarMovimientos(apertura.id)}
                                        >
                                            {movimientosLoading === apertura.id ? (
                                                <Loader className="w-4 h-4 inline animate-spin text-indigo-600" />
                                            ) : (
                                                expandedAperturaId === apertura.id ? (
                                                    <ChevronDown className="w-4 h-4 text-indigo-600 hover:text-indigo-700" />
                                                ) : (
                                                    <ChevronRight className="w-4 h-4 text-slate-400 hover:text-slate-600" />
                                                )
                                            )}
                                        </td>
                                        <td className="px-2 py-1.5 whitespace-nowrap text-[13px] font-medium text-slate-900 dark:text-slate-100">
                                            #{apertura.id} | {apertura.caja_nombre}
                                        </td>
                                        <td className="px-2 py-1.5 whitespace-nowrap text-[13px] text-slate-700 dark:text-slate-300">
                                            Apertura: {formatDateTime(apertura.fecha_apertura)}
                                            <br />
                                            Cierre: {apertura.fecha_cierre != null ? formatDateTime(apertura.fecha_cierre) : '-'}
                                        </td>
                                        <td className="px-2 py-1.5 whitespace-nowrap text-left text-[13px] text-slate-700 dark:text-slate-300">
                                            <strong>Apertura:</strong> {apertura.monto_apertura != null ? formatCurrency(toNumber(apertura.monto_apertura)) : '-'}
                                            <br />
                                            <strong>Esperado:</strong> {apertura.monto_esperado != null ? formatCurrency(toNumber(apertura.monto_esperado)) : '-'}
                                            <br />
                                            <strong>Diferencia:</strong>{' '}
                                            {(() => {
                                                const d = describirDiferencia(apertura.diferencia);
                                                return d ? <span className={d.clase}>{d.texto}</span> : '-';
                                            })()}
                                            <br />
                                            <strong>Monto Real:</strong> {apertura.monto_real != null ? formatCurrency(toNumber(apertura.monto_real)) : '-'}
                                        </td>
                                        <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                            <div className="space-y-1">
                                                <div className="inline-block bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 px-1.5 py-px rounded text-[11px] font-medium">
                                                    ✅ Aprobadas: {apertura.vendidas_aprobadas || 0}
                                                </div>
                                                <br />
                                                <div className="inline-block bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300 px-1.5 py-px rounded text-[11px] font-medium">
                                                    ❌ Anuladas: {apertura.vendidas_anuladas || 0}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                            {getEstadoBadge(apertura.estado)}
                                            {/* <br />
                                            {apertura.estado_cierre ? getEstadoCierreBadge(apertura.estado_cierre) : '-'} */}
                                        </td>
                                        <td className="px-2 py-1.5 whitespace-nowrap text-center">
                                            {apertura.estado === 'Cerrada' && apertura.id && (
                                                <button
                                                    onClick={() => setOutputModal({ isOpen: true, aperturaId: apertura.id, printType: 'cierre' })}
                                                    className="inline-flex items-center p-2 text-slate-600 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors"
                                                    title="Imprimir cierre de caja"
                                                >
                                                    <Printer className="h-4 w-4" /> Imprimir Cierre
                                                </button>
                                            )}
                                            {apertura.estado !== 'Cerrada' && (
                                                <span className="text-xs text-slate-400 dark:text-slate-500">Sin cierre</span>
                                            )}
                                        </td>
                                    </tr>

                                    {/* Fila expandible con movimientos */}
                                    {expandedAperturaId === apertura.id && movimientosCached[apertura.id] && (
                                        <tr className="bg-indigo-50 dark:bg-indigo-900/10 border-l-4 border-l-indigo-600">
                                            <td colSpan={11} className="px-2 py-1.5">
                                                <div className="space-y-4">
                                                    <div>
                                                        <div className="flex items-center justify-between mb-4">
                                                            <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                                                                📊 Movimientos del período ({movimientosCached[apertura.id]?.count || 0})
                                                            </h4>
                                                            <button
                                                                onClick={() => setOutputModal({ isOpen: true, aperturaId: apertura.id, printType: 'movimientos' })}
                                                                className="inline-flex items-center p-2 text-slate-600 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors"
                                                                title="Imprimir movimientos"
                                                            >
                                                                <Printer className="h-4 w-4 mr-2" />
                                                                <span className="text-sm font-medium">Imprimir Movimientos</span>
                                                            </button>
                                                        </div>

                                                        {/* ✅ NUEVO: Filtro de estado de venta en movimientos */}
                                                        <div className="mb-4 flex gap-2">
                                                            <button
                                                                onClick={() => setFiltroMovimientosVentas({ ...filtroMovimientosVentas, [apertura.id]: '' })}
                                                                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                                                                    !filtroMovimientosVentas[apertura.id] || filtroMovimientosVentas[apertura.id] === ''
                                                                        ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                                                                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300 hover:bg-slate-300'
                                                                }`}
                                                            >
                                                                📋 Todas
                                                            </button>
                                                            <button
                                                                onClick={() => setFiltroMovimientosVentas({ ...filtroMovimientosVentas, [apertura.id]: 'aprobadas' })}
                                                                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                                                                    filtroMovimientosVentas[apertura.id] === 'aprobadas'
                                                                        ? 'bg-green-600 text-white dark:bg-green-500'
                                                                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300 hover:bg-slate-300'
                                                                }`}
                                                            >
                                                                ✅ Aprobadas
                                                            </button>
                                                            <button
                                                                onClick={() => setFiltroMovimientosVentas({ ...filtroMovimientosVentas, [apertura.id]: 'anuladas' })}
                                                                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                                                                    filtroMovimientosVentas[apertura.id] === 'anuladas'
                                                                        ? 'bg-red-600 text-white dark:bg-red-500'
                                                                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300 hover:bg-slate-300'
                                                                }`}
                                                            >
                                                                ❌ Anuladas
                                                            </button>
                                                        </div>

                                                        {movimientosCached[apertura.id]?.movimientos.length ? (
                                                            <div className="overflow-x-auto">
                                                                <table className="min-w-full border-collapse text-[13px]">
                                                                    <thead className="bg-indigo-100 dark:bg-indigo-900/30">
                                                                        <tr>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Fecha/Hora</th>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Tipo</th>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Documento</th>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Descripción</th>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Cliente</th>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Detalles de Pago</th>
                                                                            <th className="px-2 py-1 text-left text-xs font-medium text-slate-700 dark:text-slate-300">Estado Venta</th>
                                                                            <th className="px-2 py-1 text-right text-xs font-medium text-slate-700 dark:text-slate-300">Monto</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody className="divide-y divide-indigo-200 dark:divide-indigo-800">
                                                                        {getMovimientosFiltrados(apertura.id, movimientosCached[apertura.id]?.movimientos || []).map((mov: MovimientoCaja) => (
                                                                            <tr key={mov.id} className="hover:bg-indigo-100 dark:hover:bg-indigo-800/30">
                                                                                <td className="px-2 py-1 text-xs text-slate-700 dark:text-slate-300">
                                                                                    {formatDateTime(mov.fecha)}
                                                                                </td>
                                                                                <td className="px-2 py-1 text-xs">
                                                                                    <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300">
                                                                                        {mov.tipo_operacion.nombre}
                                                                                    </span>
                                                                                </td>
                                                                                <td className="px-2 py-1 text-xs text-slate-700 dark:text-slate-300">
                                                                                    {mov.numero_documento}
                                                                                </td>
                                                                                <td className="px-2 py-1 text-xs text-slate-700 dark:text-slate-300">
                                                                                    {mov.observaciones}
                                                                                </td>
                                                                                <td className="px-2 py-1 text-xs text-slate-700 dark:text-slate-300">
                                                                                    {mov.venta?.cliente?.nombre || 'Sin cliente'}
                                                                                </td>
                                                                                <td className="px-2 py-1 text-xs">
                                                                                    {mov.venta?.detallesPagoVenta && mov.venta.detallesPagoVenta.length > 0 ? (
                                                                                        <div className="space-y-1">
                                                                                            {mov.venta.detallesPagoVenta.map((detalle: any, idx: number) => (
                                                                                                <div key={idx} className="flex items-center gap-2">
                                                                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                                                                                        {detalle.tipoPago?.nombre || 'Sin tipo'}
                                                                                                    </span>
                                                                                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                                                        {formatCurrency(detalle.monto)}
                                                                                                    </span>
                                                                                                </div>
                                                                                            ))}
                                                                                        </div>
                                                                                    ) : (
                                                                                        <span className="text-slate-500 dark:text-slate-400">-</span>
                                                                                    )}
                                                                                </td>
                                                                                <td className="px-2 py-1 text-xs">
                                                                                    {getEstadoVentaBadge(mov)}
                                                                                </td>
                                                                                <td className="px-2 py-1 text-right text-xs font-semibold">
                                                                                    <span className={toNumber(mov.monto) > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                                                                                        {toNumber(mov.monto) > 0 ? '+' : '-'}{formatCurrency(Math.abs(toNumber(mov.monto)))}
                                                                                    </span>
                                                                                </td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            </div>
                                                        ) : (
                                                            <p className="text-slate-500 dark:text-slate-400 text-sm">No hay movimientos en este período</p>
                                                        )}

                                                        {/* Resumen de movimientos */}
                                                        <div className="mt-4 pt-4 border-t border-indigo-200 dark:border-indigo-800">
                                                            {(() => {
                                                                const movimientosFiltrados = getMovimientosFiltrados(apertura.id, movimientosCached[apertura.id]?.movimientos || []);
                                                                const totalFiltrado = movimientosFiltrados.reduce((sum, mov) => sum + toNumber(mov.monto), 0);
                                                                return (
                                                                    <div className="grid grid-cols-3 gap-4">
                                                                        <div>
                                                                            <p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Movimientos Mostrados</p>
                                                                            <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                                                                {movimientosFiltrados.length} / {movimientosCached[apertura.id]?.count || 0}
                                                                            </p>
                                                                        </div>
                                                                        <div>
                                                                            <p className="text-xs text-slate-600 dark:text-slate-400 mb-1">Suma Total</p>
                                                                            <p className={`text-base font-semibold tabular-nums ${totalFiltrado > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                                                                {formatCurrency(totalFiltrado)}
                                                                            </p>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })()}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>

                {aperturasFiltradas.length === 0 && (
                    <div className="text-center py-8">
                        <p className="text-slate-500 dark:text-slate-400">
                            No hay registros que coincidan con los filtros seleccionados
                        </p>
                    </div>
                )}
            </div>

            {/* Modal de Exportación/Impresión */}
            <OutputSelectionModal
                isOpen={outputModal.isOpen}
                onClose={() => setOutputModal({ isOpen: false })}
                documentoId={outputModal.aperturaId?.toString() || ''}
                tipoDocumento="caja"
                documentoInfo={{}}
                printType={outputModal.printType}
            />
        </div>
    );
}
