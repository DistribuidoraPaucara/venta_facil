/**
 * Page: Cajas/Index
 *
 * Responsabilidades:
 * ✅ Renderizar página principal de gestión de cajas
 * ✅ Orquestar componentes sub-módulos
 * ✅ Gestionar estado de modales
 * ✅ Pasar datos de cierre a componentes
 *
 * Arquitectura:
 * - Types: Domain entities from /domain/entities/cajas.ts
 * - Utils: Formatting functions from /lib/cajas.utils.tsx
 * - Hook: Business logic from /application/hooks/use-cajas.ts
 * - Components: Sub-components from ./components/
 */

import { Head, Link, router } from '@inertiajs/react';
import { useState, useEffect } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import AppLayout from '@/layouts/app-layout';
import AperturaCajaModal from '@/presentation/components/AperturaCajaModal';
import CierreCajaModal from '@/presentation/components/CierreCajaModal';
import { OutputSelectionModal, type TipoDocumento } from '@/presentation/components/impresion/OutputSelectionModal';
import { CajaEstadoCard, MovimientosDelDiaTable } from './components';
import { useCajas } from '@/application/hooks/use-cajas';
import { useAuth } from '@/application/hooks/use-auth';
import { formatCurrency, formatTime } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, History, List, Lock, Printer, RefreshCw } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
} from '@/presentation/components/ui/alert-dialog';
import type { AperturaCaja, AperturaHistorico, CajasIndexProps } from '@/domain/entities/cajas';



const REFRESCO_MS = 2 * 60 * 1000; // Recarga automática de los totales de la caja

// Monto en bolivianos, igual que el resto de la caja (decimales solo si los tiene)
const bs = (monto: unknown) => formatCurrency(Number(monto || 0));

/** true si la caja se abrió antes de hoy (comparando solo la fecha) */
const esDeDiaAnterior = (fecha: string) => {
    const f = new Date(fecha);
    const hoy = new Date();
    return new Date(f.getFullYear(), f.getMonth(), f.getDate()) < new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
};

/** Estado de la caja en una etiqueta compacta (color solo para estado, siempre con texto) */
function EstadoCajaBadge({ caja }: { caja: AperturaCaja }) {
    const base = 'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium';
    if (caja.cierre) {
        return (
            <span className={base}>
                <Lock className="h-3 w-3" /> Cerrada {formatTime(caja.cierre.created_at)}
            </span>
        );
    }
    if (esDeDiaAnterior(caja.fecha)) {
        const dia = new Date(caja.fecha).toLocaleDateString('es-BO', { weekday: 'short', day: 'numeric', month: 'short' });
        return (
            <span className={cn(base, 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300')}>
                <AlertTriangle className="h-3 w-3" /> Abierta desde {dia}, {formatTime(caja.fecha)}
            </span>
        );
    }
    return (
        <span className={base}>
            <span className="h-1.5 w-1.5 rounded-full bg-green-500" aria-hidden /> Abierta hoy {formatTime(caja.fecha)}
        </span>
    );
}

export default function Index(props: CajasIndexProps) {
    const {
        showAperturaModal,
        showCierreModal,
        handleAbrirModal,
        handleCerrarModalApertura,
        handleAbrirCierreModal,
        handleCerrarModalCierre,
        cajaAbiertaHoy,
        cajas
    } = useCajas(props);

    const [isConsolidating, setIsConsolidating] = useState(false);
    const [showConsolidateDialog, setShowConsolidateDialog] = useState(false);
    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; printType?: 'cierre' | 'movimientos'; movimientoId?: number }>({ isOpen: false });

    // Totales al día: si se vende en otra pestaña o caja, aquí quedaban viejos hasta recargar la página.
    // Se recargan solo los datos de la caja (no catálogos ni historial) con el botón o cada REFRESCO_MS.
    const [actualizando, setActualizando] = useState(false);
    const [ultimaActualizacion, setUltimaActualizacion] = useState(() => new Date());
    const hayModalAbierto = showAperturaModal || showCierreModal || showConsolidateDialog || outputModal.isOpen;
    const actualizarDatos = () => {
        if (actualizando) return;
        setActualizando(true);
        router.reload({
            except: ['cajas', 'historicoAperturas', 'historialFiltro'],
            onSuccess: () => setUltimaActualizacion(new Date()),
            onFinish: () => setActualizando(false),
        });
    };
    useEffect(() => {
        const id = window.setInterval(() => {
            // No recargar con un modal abierto (se perdería lo que se está escribiendo) ni con la pestaña oculta
            if (!hayModalAbierto && document.visibilityState === 'visible') actualizarDatos();
        }, REFRESCO_MS);
        return () => window.clearInterval(id);
    }, [hayModalAbierto, actualizando]);

    const { movimientosHoy, totalMovimientos, esVistaAdmin = false, usuarioDestino, historicoAperturas } = props;
    const { can } = useAuth();
    // El propio cajero opera su caja abierta (el admin solo la ve y consolida)
    const puedeOperar = !esVistaAdmin && Boolean(cajaAbiertaHoy) && !cajaAbiertaHoy?.cierre;

    // ✅ Título dinámico según contexto
    const titulo = esVistaAdmin ? `Caja de ${usuarioDestino?.name}` : 'Gestión de Cajas';

    // Cajas CERRADAS con estado PENDIENTE (listas para consolidar) y su cantidad
    const cierresPendientesDetalle: AperturaHistorico[] = (historicoAperturas ?? []).filter(
        (a) => a.estado === 'Cerrada' && a.estado_cierre === 'PENDIENTE',
    );
    const cierresPendientes = cierresPendientesDetalle.length;

    // Totales de los cierres pendientes (diálogo de consolidación), calculados una sola vez
    const totalesPendientes = cierresPendientesDetalle.reduce(
        (t, c) => ({
            real: t.real + Number(c.monto_real || 0),
            esperado: t.esperado + Number(c.monto_esperado || 0),
            diferencia: t.diferencia + Number(c.diferencia || 0),
        }),
        { real: 0, esperado: 0, diferencia: 0 },
    );

    // ✅ NUEVO: Función para consolidar la caja del usuario
    const handleConsolidarCaja = () => {
        setShowConsolidateDialog(true);
    };

    // ✅ NUEVO: Confirmar consolidación con toast mejorado
    const confirmConsolidar = async () => {
        if (!usuarioDestino?.id) {
            toast.error('Error: Usuario no encontrado');
            return;
        }

        setShowConsolidateDialog(false);
        setIsConsolidating(true);

        const loadingToast = toast.loading('Consolidando cajas...');

        router.post(
            `/cajas/admin/cajas/${usuarioDestino.id}/consolidar`,
            {},
            {
                onSuccess: (page) => {
                    toast.dismiss(loadingToast);
                    setIsConsolidating(false);

                    // Obtener el mensaje desde flash (Inertia lo proporciona en page.props.flash)
                    const successMessage = (page?.props?.flash as { success?: string } | undefined)?.success ||
                        `✅ Cajas consolidadas exitosamente\n${cierresPendientes} cierre(s) consolidado(s)`;

                    toast.success(successMessage, {
                        duration: 5000,
                        icon: '✅',
                    });
                },
                onError: (errors: Record<string, string>) => {
                    toast.dismiss(loadingToast);
                    setIsConsolidating(false);

                    let errorMessage = 'Error desconocido al consolidar';

                    // Si hay respuesta del servidor con mensaje específico
                    if (errors?.cierre) {
                        errorMessage = errors.cierre;
                    } else if (errors?.message) {
                        errorMessage = errors.message;
                    } else if (Object.keys(errors).length > 0) {
                        errorMessage = Object.values(errors).join(', ');
                    }

                    console.error('Error consolidando cajas:', errorMessage);
                    toast.error(`❌ Error al consolidar:\n${errorMessage}`, {
                        duration: 5000,
                        icon: '❌',
                    });
                }
            }
        );
    };

    return (
        <AppLayout breadcrumbs={[
                { title: esVistaAdmin ? `Caja de ${usuarioDestino?.name ?? ''}` : 'Mi caja', href: '/cajas' },
            ]}>
            <Head title={titulo} />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={esVistaAdmin ? `Caja de ${usuarioDestino?.name ?? ''}` : 'Mi caja'}
                    description={
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {esVistaAdmin && usuarioDestino?.email && <span>{usuarioDestino.email} ·</span>}
                            {cajaAbiertaHoy ? (
                                <>
                                    <span className="font-medium text-foreground">{cajaAbiertaHoy.caja?.nombre}</span>
                                    <EstadoCajaBadge caja={cajaAbiertaHoy} />
                                </>
                            ) : (
                                <span>Sin caja abierta</span>
                            )}
                        </span>
                    }
                    actions={
                        <>
                            {puedeOperar && can('ingresos.create') && (
                                <Button variant="outline" size="sm" asChild>
                                    <Link href="/ingresos/create?volver=cajas">
                                        <ArrowDownLeft className="h-4 w-4 text-green-600 dark:text-green-400" /> Ingreso
                                    </Link>
                                </Button>
                            )}
                            {puedeOperar && can('egresos.create') && (
                                <Button variant="outline" size="sm" asChild>
                                    <Link href="/egresos/create?volver=cajas">
                                        <ArrowUpRight className="h-4 w-4 text-red-600 dark:text-red-400" /> Egreso
                                    </Link>
                                </Button>
                            )}
                            {puedeOperar && (
                                <Button variant="destructive" size="sm" onClick={handleAbrirCierreModal}>
                                    <Lock className="h-4 w-4" /> Cerrar caja
                                </Button>
                            )}
                            {esVistaAdmin && cierresPendientes > 0 && (
                                <Button size="sm" onClick={handleConsolidarCaja} disabled={isConsolidating}>
                                    <CheckCircle2 className="h-4 w-4" />
                                    {isConsolidating ? 'Consolidando…' : `Consolidar (${cierresPendientes})`}
                                </Button>
                            )}
                        </>
                    }
                />

                <div className="space-y-3">
                    {/* Caja de un día anterior: hay que cerrarla para empezar la de hoy */}
                    {cajaAbiertaHoy && !cajaAbiertaHoy.cierre && esDeDiaAnterior(cajaAbiertaHoy.fecha) && (
                        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            Esta caja es de un día anterior: ciérrala para empezar la caja de hoy.
                        </div>
                    )}

                    <CajaEstadoCard
                        cajaAbiertaHoy={cajaAbiertaHoy}
                        datosActualizados={props.datosResumen}
                        desgloseIngresos={props.desgloseIngresos}
                        desgloseEgresos={props.desgloseEgresos}
                        desgloseMovimientos={props.desgloseMovimientos}
                        detallesPagoDesglosado={props.detallesPagoDesglosado}
                        onAbrirClick={handleAbrirModal}
                        cierreDatos={cajaAbiertaHoy?.cierre || undefined}
                        esVistaAdmin={esVistaAdmin}
                    />

                    {/* Movimientos del día + acceso al historial (Reportes Diarios, filtrado por este usuario) */}
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-2 py-1.5 shadow-xs">
                            <div className="flex items-center gap-1 rounded-md bg-muted/50 p-0.5">
                                <span className="flex h-7 items-center gap-1.5 rounded bg-background px-2.5 text-xs font-medium text-foreground shadow-xs">
                                    <List className="h-3.5 w-3.5" /> Movimientos del día
                                    {totalMovimientos > 0 && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{totalMovimientos}</span>}
                                </span>
                                <Link
                                    href={`/cajas/admin/reportes-diarios${usuarioDestino?.id ? `?usuario_id=${usuarioDestino.id}` : ''}`}
                                    className="flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                                    title="Ver los cierres anteriores en Reportes Diarios"
                                >
                                    <History className="h-3.5 w-3.5" /> Historial de cajas
                                    <ArrowUpRight className="h-3 w-3" />
                                </Link>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <span className="hidden text-[11px] text-muted-foreground sm:inline" title="Se actualiza sola cada 2 minutos">
                                    Actualizado <span className="font-mono tabular-nums">{ultimaActualizacion.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })}</span>
                                </span>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    onClick={actualizarDatos}
                                    disabled={actualizando}
                                    title="Traer los totales y movimientos más recientes"
                                >
                                    <RefreshCw className={cn('h-3.5 w-3.5', actualizando && 'animate-spin')} />
                                    <span className="hidden sm:inline">{actualizando ? 'Actualizando…' : 'Actualizar'}</span>
                                </Button>
                                {cajaAbiertaHoy && movimientosHoy && movimientosHoy.length > 0 && (
                                    <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setOutputModal({ isOpen: true, printType: 'movimientos' })}>
                                        <Printer className="h-3.5 w-3.5" /> Movimientos
                                    </Button>
                                )}
                                {cajaAbiertaHoy?.cierre && (
                                    <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setOutputModal({ isOpen: true, printType: 'cierre' })}>
                                        <Printer className="h-3.5 w-3.5" /> Cierre
                                    </Button>
                                )}
                            </div>
                        </div>

                            <MovimientosDelDiaTable
                                cajaAbiertaHoy={cajaAbiertaHoy}
                                movimientosHoy={movimientosHoy}
                                ventasPorTipoPago={props.ventasPorTipoPago}
                                ventasPorEstado={props.ventasPorEstado}
                                pagosPorTipoPago={props.pagosPorTipoPago}
                                gastosPorTipoPago={props.gastosPorTipoPago}
                                ventasTotales={props.ventasTotales}
                                ventasAnuladas={props.ventasAnuladas}
                                ventasCredito={props.ventasCredito}
                                sumatorialCompras={props.sumatorialCompras}
                                sumatorialDevoluciones={props.datosResumen?.sumatorialDevoluciones || 0}
                                sumatorialServicio={props.datosResumen?.sumatorialServicio || 0}
                                detallesPagoDesglosado={props.detallesPagoDesglosado}
                                totalDetallesPago={props.totalDetallesPago}
                                cargandoDatos={false}
                            />
                    </div>
                </div>
            </div>

            {/* Modales */}
            <AperturaCajaModal
                show={showAperturaModal}
                onClose={handleCerrarModalApertura}
                cajas={cajas}
                cajaUsuarioId={cajas && cajas.length > 0 ? cajas[0].id : undefined}
            />

            <CierreCajaModal
                show={showCierreModal}
                onClose={handleCerrarModalCierre}
                cajaAbierta={cajaAbiertaHoy}
            />


            {/* ✅ NUEVO: Diálogo de confirmación para consolidación - Mejorado */}
            <AlertDialog open={showConsolidateDialog} onOpenChange={setShowConsolidateDialog}>
                <AlertDialogContent className="max-w-2xl max-h-96 overflow-y-auto">
                    <AlertDialogTitle className="text-base font-semibold">
                        ✅ Consolidar Cajas de {usuarioDestino?.name}
                    </AlertDialogTitle>

                    <AlertDialogDescription className="sr-only">
                        Diálogo de confirmación para consolidar cajas cerradas con estado pendiente
                    </AlertDialogDescription>

                    <div className="space-y-3">
                        {/* Información del usuario objetivo y consolidador */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-md p-2.5">
                                <p className="text-xs text-blue-600 dark:text-blue-400 font-semibold mb-1">👤 Caja de Usuario</p>
                                <p className="text-sm text-blue-800 dark:text-blue-300">
                                    {usuarioDestino?.name}
                                </p>
                                <p className="text-xs text-blue-600 dark:text-blue-400">
                                    {usuarioDestino?.email}
                                </p>
                            </div>
                            <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-700 rounded-md p-2.5">
                                <p className="text-xs text-purple-600 dark:text-purple-400 font-semibold mb-1">✅ Consolidado por</p>
                                <p className="text-sm text-purple-800 dark:text-purple-300">
                                    Admin (Tú)
                                </p>
                                <p className="text-xs text-purple-600 dark:text-purple-400">
                                    {new Date().toLocaleDateString('es-BO')} {new Date().toLocaleTimeString('es-BO')}
                                </p>
                            </div>
                        </div>

                        {/* Resumen de cierres */}
                        <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-700 rounded-md p-2.5">
                            <p className="text-sm font-semibold text-yellow-800 dark:text-yellow-300">
                                🔒 Cajas Cerradas Pendiente de Consolidación:
                            </p>
                            <p className="text-sm text-yellow-700 dark:text-yellow-200 mt-1">
                                Se aprobarán <strong>{cierresPendientes}</strong> caja(s) cerrada(s) con estado PENDIENTE
                            </p>
                        </div>

                        {/* Detalle de cada cierre pendiente - Mejorado */}
                        {cierresPendientesDetalle.length > 0 && (
                            <div className="space-y-2">
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                    📋 Detalles de cierres pendientes:
                                </p>
                                <div className="space-y-2 max-h-52 overflow-y-auto">
                                    {cierresPendientesDetalle.map((cierre) => (
                                        <div
                                            key={cierre.id}
                                            className="bg-slate-50 dark:bg-slate-700 rounded p-3 text-xs space-y-2 border-l-4 border-yellow-400"
                                        >
                                            {/* Encabezado: Caja y ID */}
                                            <div className="flex justify-between items-start">
                                                <div>
                                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                        {cierre.caja_nombre}
                                                    </span>
                                                    <span className="text-slate-500 dark:text-slate-400 ml-2">
                                                        (Apertura #{cierre.id})
                                                    </span>
                                                </div>
                                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200">
                                                    ⏳ Pendiente
                                                </span>
                                            </div>

                                            {/* Fechas de apertura y cierre */}
                                            <div className="grid grid-cols-2 gap-2 text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                                <div>
                                                    <span className="font-medium">📅 Abierta:</span> {new Date(cierre.fecha_apertura).toLocaleDateString('es-BO', {
                                                        month: 'short',
                                                        day: 'numeric',
                                                        hour: '2-digit',
                                                        minute: '2-digit'
                                                    })}
                                                </div>
                                                <div>
                                                    <span className="font-medium">🕐 Cerrada:</span> {cierre.fecha_cierre ? new Date(cierre.fecha_cierre).toLocaleDateString('es-BO', {
                                                        month: 'short',
                                                        day: 'numeric',
                                                        hour: '2-digit',
                                                        minute: '2-digit'
                                                    }) : '-'}
                                                </div>
                                            </div>

                                            {/* Montos */}
                                            <div className="grid grid-cols-3 gap-2">
                                                <div className="bg-white dark:bg-slate-600 rounded p-1">
                                                    <p className="text-slate-600 dark:text-slate-300">💰 Real</p>
                                                    <p className="font-semibold">{bs(cierre.monto_real)}</p>
                                                </div>
                                                <div className="bg-white dark:bg-slate-600 rounded p-1">
                                                    <p className="text-slate-600 dark:text-slate-300">📊 Esperado</p>
                                                    <p className="font-semibold">{bs(cierre.monto_esperado)}</p>
                                                </div>
                                                <div className={`rounded p-1 ${Number(cierre.diferencia) > 0
                                                    ? 'bg-green-100 dark:bg-green-900'
                                                    : Number(cierre.diferencia) < 0
                                                        ? 'bg-red-100 dark:bg-red-900'
                                                        : 'bg-blue-100 dark:bg-blue-900'
                                                    }`}>
                                                    <p className="text-slate-600 dark:text-slate-300">Δ Diferencia</p>
                                                    <p className={`font-semibold ${Number(cierre.diferencia) > 0
                                                        ? 'text-green-700 dark:text-green-300'
                                                        : Number(cierre.diferencia) < 0
                                                            ? 'text-red-700 dark:text-red-300'
                                                            : 'text-blue-700 dark:text-blue-300'
                                                        }`}>
                                                        {Number(cierre.diferencia) > 0 ? '+' : ''}{bs(cierre.diferencia)}
                                                    </p>
                                                </div>
                                            </div>

                                            {/* Observaciones si existen */}
                                            {cierre.observaciones_cierre && (
                                                <div className="bg-white dark:bg-slate-600 rounded p-2 border-l-2 border-blue-400">
                                                    <p className="text-slate-600 dark:text-slate-300 font-medium">📝 Notas:</p>
                                                    <p className="text-slate-700 dark:text-slate-200">{cierre.observaciones_cierre}</p>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Resumen de totales */}
                        {cierresPendientesDetalle.length > 0 && (
                            <div className="bg-slate-100 dark:bg-slate-700 rounded-md p-2.5">
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                                    📊 Resumen Total
                                </p>
                                <div className="grid grid-cols-4 gap-2 text-xs">
                                    <div className="text-center">
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Cajas</p>
                                        <p className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{cierresPendientesDetalle.length}</p>
                                    </div>
                                    <div className="text-center">
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Real</p>
                                        <p className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{bs(totalesPendientes.real)}</p>
                                    </div>
                                    <div className="text-center">
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Esperado</p>
                                        <p className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{bs(totalesPendientes.esperado)}</p>
                                    </div>
                                    <div className="text-center">
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Δ Total</p>
                                        <p className={`font-bold ${totalesPendientes.diferencia > 0
                                            ? 'text-green-600'
                                            : totalesPendientes.diferencia < 0
                                                ? 'text-red-600'
                                                : 'text-slate-900 dark:text-slate-100'
                                            }`}>
                                            {totalesPendientes.diferencia > 0 ? '+' : ''}{bs(totalesPendientes.diferencia)}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Advertencia */}
                        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-md p-2.5">
                            <p className="text-xs font-semibold text-red-800 dark:text-red-300">
                                ⚠️ Advertencia:
                            </p>
                            <p className="text-xs text-red-700 dark:text-red-200 mt-1">
                                Esta acción aprobará automáticamente todos los cierres pendientes. No se puede deshacer.
                            </p>
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-3">
                        <AlertDialogCancel disabled={isConsolidating}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmConsolidar}
                            disabled={isConsolidating}
                            className="bg-green-600 hover:bg-green-700 disabled:opacity-50"
                        >
                            {isConsolidating ? '⏳ Consolidando...' : '✅ Consolidar'}
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog>

            {/* ✅ Modal de selección de formato/acción para impresión */}
            {cajaAbiertaHoy && (
                <OutputSelectionModal
                    isOpen={outputModal.isOpen}
                    onClose={() => setOutputModal({ isOpen: false })}
                    documentoId={outputModal.movimientoId || cajaAbiertaHoy.id}
                    tipoDocumento={outputModal.movimientoId ? ('movimiento' as TipoDocumento) : ('caja' as TipoDocumento)}
                    printType={outputModal.printType}
                    documentoInfo={outputModal.movimientoId ? {
                        numero: `Movimiento #${outputModal.movimientoId}`,
                        fecha: new Date().toLocaleDateString('es-ES'),
                    } : undefined}
                />
            )}

            {/* ✅ NUEVO: Toaster para notificaciones */}
            <Toaster
                position="top-right"
                reverseOrder={false}
                gutter={8}
            />
        </AppLayout>
    );
}
