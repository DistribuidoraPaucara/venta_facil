import { formatCurrency as formatearMonto } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { STAT_ACCENTS, type StatAccent } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal, type TipoDocumento } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Textarea } from '@/presentation/components/ui/textarea';
import { useForm } from '@inertiajs/react';
import {
    AlertTriangle,
    Banknote,
    CheckCircle2,
    Info,
    Loader2,
    Lock,
    OctagonAlert,
    QrCode,
    Receipt,
    Sigma,
    TrendingDown,
    TrendingUp,
    Wallet,
    type LucideIcon,
} from 'lucide-react';
import React, { Fragment, useState } from 'react';
import toast from 'react-hot-toast';

interface AperturaCaja {
    id: number;
    caja_id: number;
    user_id: number;
    fecha: string;
    monto_apertura: number;
    observaciones?: string;
    caja: {
        id: number;
        nombre: string;
        ubicacion: string;
    };
}

interface DatosCierre {
    apertura_id: number;
    caja_nombre: string;
    fecha_apertura: string;
    fecha_cierre: string;
    sumatoria_ventas_total: number;
    sumatoria_ventas_efectivo: number;
    sumatoria_ventas_credito: number;
    sumatoria_ventas_anuladas: number;
    sumatoria_gastos: number;
    monto_pagos_creditos: number;
    movimientos_agrupados: Array<{ tipo: string; total: number; cantidad: number }>; // ← ACTUALIZADO
    movimientos_por_tipo_pago: Record<string, { cantidad: number; total: number }>;
    detalles_pagos_venta_por_tipo?: Record<string, { codigo: string; cantidad: number; total: number }>; // ✅ NUEVO: Pagos desde detalles_pago_venta
    ventas_por_tipo_pago: Record<string, { cantidad: number; total: number }>;
    ventas_por_estado: Array<{ estado: string; count: number; total: number }>;
    pagos_credito_por_tipo_pago: Array<{ tipo: string; cantidad: number; total: number }>;
    gastos_por_tipo_pago: Array<{ tipo: string; cantidad: number; total: number }>;
    efectivo_esperado: {
        apertura: number;
        ventas_efectivo: number;
        pagos_credito: number;
        gastos: number;
        vueltos?: number;
        efectivo?: number;
        otros_medios?: Array<{ tipo: string; total: number }>;
        total: number;
    };
    rango_ventas_ids: { minId: number | null; maxId: number | null; totalVentas: number };
    rango_creditos: { minId: number | null; maxId: number | null; totalCreditos: number; montoCreditos: number };
    rango_pagos: { minId: number | null; maxId: number | null; totalPagos: number; montoPagos: number };
    total_ingresos: number;
    total_egresos: number;
}

interface Props {
    show: boolean;
    onClose: () => void;
    cajaAbierta: AperturaCaja | null;
    // El efectivo esperado lo calcula el servidor (datos-cierre); no se recibe por props
}

type Formato = (monto: number) => string;

function GrupoResumen({ titulo }: { titulo: string }) {
    return <div className="px-3 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{titulo}</div>;
}

function FilaResumen({
    concepto,
    cantidad,
    monto,
    signo,
    subtotal = false,
    formato,
}: {
    concepto: string;
    cantidad?: number;
    monto: number;
    signo?: '+' | '-';
    subtotal?: boolean;
    formato: Formato;
}) {
    const color = signo === '+' ? STAT_ACCENTS.emerald.text : signo === '-' ? STAT_ACCENTS.rose.text : 'text-muted-foreground';
    return (
        <div
            className={cn(
                'flex items-baseline justify-between gap-3 px-3 py-1',
                subtotal && 'mx-3 mt-0.5 border-t px-0 pt-1.5 font-semibold',
                !signo && 'text-muted-foreground',
            )}
        >
            <span className="min-w-0 truncate first-letter:uppercase">
                {concepto}
                {cantidad !== undefined && <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">×{cantidad}</span>}
            </span>
            <span className={cn('shrink-0 font-mono tabular-nums', color)}>
                {signo === '-' ? '−' : (signo ?? '')}
                {formato(monto)}
            </span>
        </div>
    );
}

// Sobrante naranja, faltante rojo, cuadra verde: siempre con signo o icono, no solo color
function CeldaDiferencia({ valor, formato }: { valor: number | null; formato: Formato }) {
    if (valor === null) return <span className="text-xs text-muted-foreground">—</span>;
    if (Math.abs(valor) < 0.01)
        return (
            <span className={cn('inline-flex items-center gap-1 text-xs font-medium', STAT_ACCENTS.emerald.text)}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Cuadra
            </span>
        );
    return (
        <span className={cn('font-mono text-xs font-semibold tabular-nums', valor > 0 ? STAT_ACCENTS.orange.text : STAT_ACCENTS.red.text)}>
            {valor > 0 ? '+' : '−'}
            {formato(Math.abs(valor))}
        </span>
    );
}

function ResultadoCelda({ etiqueta, valor, icono: Icono, accent }: { etiqueta: string; valor: string; icono: LucideIcon; accent?: StatAccent }) {
    const a = accent ? STAT_ACCENTS[accent] : null;
    return (
        <div className="min-w-0 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium">{etiqueta}</span>
                <span className={cn('flex h-5 w-5 items-center justify-center rounded', a?.chip ?? 'bg-muted')}>
                    <Icono className="h-3 w-3" />
                </span>
            </div>
            <div className={cn('truncate font-mono text-base font-semibold tabular-nums sm:text-lg', a?.text)} title={valor}>
                {valor}
            </div>
        </div>
    );
}

export default function CierreCajaModal({ show, onClose, cajaAbierta }: Props) {
    const { data, setData, errors, reset } = useForm({
        monto_real: '',
        observaciones: '',
        fecha_cierre: new Date().toISOString().split('T')[0],
    });

    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; aperturaId?: number }>({ isOpen: false });
    const [datosCierre, setDatosCierre] = useState<DatosCierre | null>(null);
    const [cargandoDatos, setCargandoDatos] = useState(false);

    // ✅ NUEVO (2026-10-29): Conteo separado por medio de pago.
    // El efectivo se cuenta en el cajón; los otros medios (QR, etc.) se precargan con lo registrado para confirmarlos.
    const [efectivoContado, setEfectivoContado] = useState('');
    const [otrosContados, setOtrosContados] = useState<Record<string, string>>({});
    const [confirmaDiferencia, setConfirmaDiferencia] = useState(false);
    const [totalReescrito, setTotalReescrito] = useState('');
    const [enviando, setEnviando] = useState(false);

    React.useEffect(() => {
        const otros = datosCierre?.efectivo_esperado?.otros_medios ?? [];
        setOtrosContados(Object.fromEntries(otros.map((m) => [m.tipo, Number(m.total).toFixed(2)])));
    }, [datosCierre]);

    const montoOtros = Object.values(otrosContados).reduce((s, v) => s + (parseFloat(v) || 0), 0);
    const montoReal = efectivoContado !== '' ? (parseFloat(efectivoContado) || 0) + montoOtros : null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (enviando) return;
        setEnviando(true);

        try {
            // ✅ Usar fetch directamente (no Inertia) para evitar redirección
            const response = await fetch('/cajas/cerrar', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    monto_real: montoReal,
                    observaciones: data.observaciones,
                    fecha_cierre: data.fecha_cierre,
                    conteo: [
                        { tipo: 'Efectivo', monto: parseFloat(efectivoContado) || 0 },
                        ...Object.entries(otrosContados).map(([tipo, monto]) => ({ tipo, monto: parseFloat(monto) || 0 })),
                    ],
                }),
            });

            const result = await response.json();

            if (result.success) {
                toast.success('Caja cerrada exitosamente');

                // ✅ Abrir OutputSelectionModal INMEDIATAMENTE
                if (cajaAbierta?.id) {
                    setOutputModal({ isOpen: true, aperturaId: cajaAbierta.id });
                    reset();
                    setEfectivoContado('');
                    setConfirmaDiferencia(false);
                    setTotalReescrito('');
                } else {
                    reset();
                    setEfectivoContado('');
                    setConfirmaDiferencia(false);
                    setTotalReescrito('');
                    onClose();
                }
            } else {
                console.error('❌ Error en respuesta:', result);
                toast.error(result.message || 'Error al cerrar la caja');
            }
        } catch (error) {
            console.error('❌ [CierreCajaModal] Error en petición:', error);
            toast.error('Error al cerrar la caja. Intenta nuevamente.');
        } finally {
            setEnviando(false);
        }
    };

    // Mismo formato que el resto de la caja (decimales solo si el monto los tiene)
    const formatCurrency = (amount: number) => formatearMonto(amount);

    // Nota: Los cálculos ahora vienen del servidor (CierreCajaService)
    // Los métodos locales han sido eliminados para evitar duplicación de lógica

    // ✅ NUEVO: Cargar datos desde el servidor (CierreCajaService)
    React.useEffect(() => {
        if (show && cajaAbierta?.id) {
            setCargandoDatos(true);

            fetch(`/cajas/${cajaAbierta.id}/datos-cierre`)
                .then((res) => {
                    return res.json();
                })
                .then((result) => {
                    if (result.success && result.data) {
                        setDatosCierre(result.data);
                    }
                })
                .catch((err) => {
                    console.error('❌ [CierreCajaModal] Error cargando datos de cierre:', err);
                })
                .finally(() => {
                    setCargandoDatos(false);
                });
        }
    }, [show, cajaAbierta?.id]);

    // Usar datos del servidor si están disponibles, si no usar valores por defecto
    const efectivoEsperado = datosCierre?.efectivo_esperado || {
        apertura: cajaAbierta?.monto_apertura || 0,
        ventas_efectivo: 0,
        pagos_credito: 0,
        gastos: 0,
        total: cajaAbierta?.monto_apertura || 0,
    };

    // ✅ REFACTORIZADO (2026-06-20): Usar desgloses dinámicos en lugar de valores hardcodeados
    // Esto permite que nuevos tipos como DEVOLUCION-INGRESO se incluyan automáticamente
    const desgloseIngresos = datosCierre?.desglose_ingresos || [];
    const desgloseEgresos = datosCierre?.desglose_egresos || [];

    // Calcular dinámicamente sumando todos los tipos desde los desgloses
    const ingresos = desgloseIngresos.reduce((sum: number, ingreso: { total?: number }) => sum + (ingreso.total || 0), 0);
    const egresos = desgloseEgresos.reduce((sum: number, egreso: { total?: number }) => sum + (egreso.total || 0), 0);
    const apertura = datosCierre?.apertura || cajaAbierta?.monto_apertura || 0;

    // Total esperado = el que calcula el servidor (CierreCajaService: efectivo + otros medios), el mismo que
    // usa al guardar el cierre. No restar vueltos aquí: el ingreso "Venta" ya es el total de cada venta,
    // neto de vuelto, y restarlo de nuevo dejaba el total por debajo justo en el monto de los vueltos.
    const totalEsperadoMejorado = efectivoEsperado.total ?? apertura + ingresos - egresos;
    const vueltos = efectivoEsperado.vueltos ?? 0; // Solo informativo en el resumen
    const esperadoEfectivo = efectivoEsperado.efectivo;
    const esperadoOtrosMedios = efectivoEsperado.otros_medios ?? [];

    // Mantener referencias a valores individuales para compatibilidad con templates
    const ventasCredito = datosCierre?.sumatoria_ventas_credito || 0;
    const pagosDeCredito = datosCierre?.monto_pagos_creditos || 0;
    const serviciosTotales = datosCierre?.sumatoria_servicio || 0;
    const devolucionesTotales = datosCierre?.sumatoria_devoluciones || 0;

    const ventasAnuladas = datosCierre?.sumatoria_ventas_anuladas || 0;

    const diferencia = montoReal !== null ? Math.round((montoReal - totalEsperadoMejorado) * 100) / 100 : 0;
    const diferenciaEfectivo =
        efectivoContado !== '' && esperadoEfectivo !== undefined
            ? Math.round(((parseFloat(efectivoContado) || 0) - esperadoEfectivo) * 100) / 100
            : null;

    // ✅ NUEVO (2026-10-29): Protección contra errores de digitación
    // Una diferencia mayor a Bs. 50 o al 10% del esperado exige revisar, confirmar y explicar
    const diferenciaGrande = montoReal !== null && Math.abs(diferencia) > Math.max(50, Math.abs(totalEsperadoMejorado) * 0.1);
    // Si lo contado es 3 veces o más (o un tercio o menos) del esperado, casi seguro es un error al escribir:
    // un cero de más, la coma en otro lugar o un monto pegado. Se pide volver a escribir el total.
    // Base mínima de Bs 100 para que un esperado cero o negativo no deje pasar montos absurdos
    const proporcion = montoReal !== null ? montoReal / Math.max(Math.abs(totalEsperadoMejorado), 100) : null;
    const posibleErrorDigitacion = diferenciaGrande && proporcion !== null && (proporcion >= 3 || proporcion <= 1 / 3);
    // Sugerencia: el monto contado dividido o multiplicado por 10/100/1000 que queda cerca del esperado
    const montoSugerido =
        posibleErrorDigitacion && montoReal !== null
            ? [10, 100, 1000, 0.1, 0.01, 0.001]
                  .map((f) => Math.round((montoReal / f) * 100) / 100)
                  .find((m) => Math.abs(m - totalEsperadoMejorado) <= Math.max(50, totalEsperadoMejorado * 0.1))
            : undefined;
    const totalReescritoOk =
        !posibleErrorDigitacion || (montoReal !== null && totalReescrito !== '' && Math.abs((parseFloat(totalReescrito) || 0) - montoReal) < 0.01);
    const puedeCerrar = montoReal !== null && (!diferenciaGrande || (confirmaDiferencia && data.observaciones.trim() !== '' && totalReescritoOk));

    // Pagos de ventas por tipo (solo Efectivo y Transferencia/QR; el crédito va en su propia fila)
    const pagosPorTipo = Object.entries(datosCierre?.detalles_pagos_venta_por_tipo || {}).filter(([tipo]) =>
        ['EFECTIVO', 'TRANSFERENCIA / QR', 'TRANSFERENCIA/QR'].includes(tipo.toUpperCase()),
    );

    const rangoVentas = datosCierre?.rango_ventas_ids
        ? {
              minId: datosCierre.rango_ventas_ids.minId,
              maxId: datosCierre.rango_ventas_ids.maxId,
              totalVentas: datosCierre.rango_ventas_ids.totalVentas,
          }
        : null;

    // Guard check: only render if cajaAbierta exists (after hooks are declared)
    if (!cajaAbierta) return null;

    // Qué falta para poder cerrar (se muestra junto al botón)
    const motivoBloqueo =
        montoReal === null
            ? 'Escribe el efectivo contado'
            : diferenciaGrande && !totalReescritoOk
              ? 'Vuelve a escribir el total contado'
              : diferenciaGrande && !confirmaDiferencia
                ? 'Confirma la diferencia'
                : diferenciaGrande && data.observaciones.trim() === ''
                  ? 'Explica la diferencia en Observaciones'
                  : null;

    const fechaApertura = new Date(cajaAbierta.fecha);
    const cuadra = montoReal !== null && Math.abs(diferencia) < 0.01;

    return (
        <Fragment>
            <Dialog open={show && !outputModal.isOpen} onOpenChange={onClose}>
                <DialogContent className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
                    <DialogHeader className="border-b px-5 py-4 text-left">
                        <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
                            <div className="flex min-w-0 items-center gap-3">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted">
                                    <Lock className="h-4 w-4" />
                                </span>
                                <div className="min-w-0">
                                    <DialogTitle className="truncate text-base">Cerrar caja · {cajaAbierta.caja.nombre}</DialogTitle>
                                    <DialogDescription className="text-xs">
                                        Abierta el {fechaApertura.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' })}{' '}
                                        a las {fechaApertura.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })} · Cuenta el dinero y
                                        registra el cierre.
                                    </DialogDescription>
                                </div>
                            </div>
                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                Fecha de cierre
                                <Input
                                    type="date"
                                    value={data.fecha_cierre}
                                    onChange={(e) => setData('fecha_cierre', e.target.value)}
                                    max={new Date().toISOString().split('T')[0]}
                                    className="h-8 w-36 md:text-sm!"
                                />
                            </label>
                        </div>
                    </DialogHeader>

                    {cargandoDatos ? (
                        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" /> Cargando datos del turno…
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                            <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                                {/* ── Resumen del turno ── */}
                                <section className="flex flex-col self-start rounded-lg border bg-card shadow-xs">
                                    <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
                                        <h4 className="flex items-center gap-2 text-sm font-semibold">
                                            <Receipt className="h-4 w-4 text-muted-foreground" /> Resumen del turno
                                        </h4>
                                        {rangoVentas && rangoVentas.totalVentas > 0 && (
                                            <span className="rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground">
                                                #{rangoVentas.minId}–#{rangoVentas.maxId} · {rangoVentas.totalVentas} ventas
                                            </span>
                                        )}
                                    </header>
                                    <div className="py-1 text-sm">
                                        <GrupoResumen titulo="Ingresos" />
                                        <FilaResumen concepto="Monto inicial" monto={cajaAbierta.monto_apertura} signo="+" formato={formatCurrency} />
                                        {pagosPorTipo.map(([tipo, datos]) => (
                                            <FilaResumen
                                                key={tipo}
                                                concepto={`Ventas · ${tipo.toLowerCase()}`}
                                                cantidad={datos.cantidad}
                                                monto={datos.total}
                                                signo="+"
                                                formato={formatCurrency}
                                            />
                                        ))}
                                        <FilaResumen concepto="Cobros de créditos" monto={pagosDeCredito} signo="+" formato={formatCurrency} />
                                        {serviciosTotales > 0 && (
                                            <FilaResumen concepto="Servicios" monto={serviciosTotales} signo="+" formato={formatCurrency} />
                                        )}
                                        <FilaResumen concepto="Total ingresos" monto={ingresos} signo="+" formato={formatCurrency} subtotal />

                                        <GrupoResumen titulo="Egresos" />
                                        {devolucionesTotales > 0 && (
                                            <FilaResumen
                                                concepto="Devoluciones de productos"
                                                monto={devolucionesTotales}
                                                signo="-"
                                                formato={formatCurrency}
                                            />
                                        )}
                                        <FilaResumen concepto="Total egresos" monto={egresos} signo="-" formato={formatCurrency} subtotal />

                                        <GrupoResumen titulo="Referencia · no afecta la caja" />
                                        <FilaResumen concepto="Ventas anuladas" monto={ventasAnuladas} formato={formatCurrency} />
                                        {vueltos > 0 && <FilaResumen concepto="Vueltos (ya descontados)" monto={vueltos} formato={formatCurrency} />}
                                        <FilaResumen concepto="Ventas a crédito" monto={ventasCredito} formato={formatCurrency} />
                                    </div>
                                    <footer
                                        className={cn(
                                            'relative flex items-center justify-between gap-2 border-t px-3 py-2.5 before:absolute before:inset-y-0 before:left-0 before:w-1',
                                            totalEsperadoMejorado < -0.005 ? STAT_ACCENTS.red.bar : STAT_ACCENTS.violet.bar,
                                        )}
                                    >
                                        <span className="flex items-center gap-2 text-sm font-semibold">
                                            <Sigma className="h-4 w-4 text-muted-foreground" /> Total esperado
                                        </span>
                                        <span
                                            className={cn(
                                                'font-mono text-lg font-semibold tabular-nums',
                                                totalEsperadoMejorado < -0.005 ? STAT_ACCENTS.red.text : STAT_ACCENTS.violet.text,
                                            )}
                                        >
                                            {formatCurrency(totalEsperadoMejorado)}
                                        </span>
                                    </footer>
                                </section>

                                {/* ── Arqueo ── */}
                                <div className="flex min-w-0 flex-col gap-4">
                                    <section className="rounded-lg border bg-card shadow-xs">
                                        <header className="border-b px-3 py-2">
                                            <h4 className="flex items-center gap-2 text-sm font-semibold">
                                                <Wallet className="h-4 w-4 text-muted-foreground" /> Arqueo de caja
                                            </h4>
                                        </header>

                                        {/* Efectivo: lo único que se cuenta a mano */}
                                        <div
                                            className={cn(
                                                'relative border-b p-3 before:absolute before:inset-y-0 before:left-0 before:w-1',
                                                STAT_ACCENTS.emerald.bar,
                                            )}
                                        >
                                            <div className="flex flex-wrap items-end justify-between gap-3">
                                                <div className="min-w-0 space-y-1">
                                                    <Label htmlFor="efectivo_contado" className="flex items-center gap-2 text-sm font-semibold">
                                                        <span
                                                            className={cn(
                                                                'flex h-6 w-6 items-center justify-center rounded-md',
                                                                STAT_ACCENTS.emerald.chip,
                                                            )}
                                                        >
                                                            <Banknote className="h-3.5 w-3.5" />
                                                        </span>
                                                        Efectivo en el cajón <span className="text-red-600">*</span>
                                                    </Label>
                                                    <p className="text-xs text-muted-foreground">Solo billetes y monedas.</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        Esperado:{' '}
                                                        <span className="font-mono font-medium text-foreground tabular-nums">
                                                            {esperadoEfectivo !== undefined ? formatCurrency(esperadoEfectivo) : '—'}
                                                        </span>
                                                    </p>
                                                </div>
                                                <div className="flex flex-col items-end gap-1">
                                                    <div className="relative">
                                                        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                                                            Bs
                                                        </span>
                                                        <Input
                                                            id="efectivo_contado"
                                                            type="number"
                                                            step="0.01"
                                                            min="0"
                                                            inputMode="decimal"
                                                            value={efectivoContado}
                                                            onChange={(e) => {
                                                                setEfectivoContado(e.target.value);
                                                                setConfirmaDiferencia(false);
                                                                setTotalReescrito('');
                                                            }}
                                                            placeholder="0.00"
                                                            autoFocus
                                                            className="h-11 w-52 pl-9 text-right font-mono text-lg! font-semibold tabular-nums"
                                                        />
                                                    </div>
                                                    <CeldaDiferencia valor={diferenciaEfectivo} formato={formatCurrency} />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Otros medios: precargados con lo registrado */}
                                        {Object.keys(otrosContados).length > 0 && (
                                            <div className="p-3">
                                                <p className="mb-2 text-xs text-muted-foreground">
                                                    Otros medios: vienen con lo registrado. Corrígelos solo si no coinciden.
                                                </p>
                                                <div className="space-y-2">
                                                    {Object.keys(otrosContados).map((tipo) => {
                                                        const esperado = esperadoOtrosMedios.find((m) => m.tipo === tipo)?.total ?? 0;
                                                        const contado = otrosContados[tipo];
                                                        return (
                                                            <div key={tipo} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3">
                                                                <Label htmlFor={`conteo_${tipo}`} className="flex min-w-0 items-center gap-2 text-sm">
                                                                    <span
                                                                        className={cn(
                                                                            'flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                                                                            STAT_ACCENTS.cyan.chip,
                                                                        )}
                                                                    >
                                                                        <QrCode className="h-3.5 w-3.5" />
                                                                    </span>
                                                                    <span className="truncate">{tipo}</span>
                                                                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                                                        {formatCurrency(esperado)}
                                                                    </span>
                                                                </Label>
                                                                <Input
                                                                    id={`conteo_${tipo}`}
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0"
                                                                    inputMode="decimal"
                                                                    value={contado}
                                                                    onChange={(e) => {
                                                                        setOtrosContados((actual) => ({ ...actual, [tipo]: e.target.value }));
                                                                        setConfirmaDiferencia(false);
                                                                        setTotalReescrito('');
                                                                    }}
                                                                    className="h-8 w-36 text-right font-mono tabular-nums md:text-sm!"
                                                                />
                                                                <span className="w-24 text-right">
                                                                    <CeldaDiferencia
                                                                        valor={
                                                                            contado === ''
                                                                                ? null
                                                                                : Math.round(((parseFloat(contado) || 0) - esperado) * 100) / 100
                                                                        }
                                                                        formato={formatCurrency}
                                                                    />
                                                                </span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </section>

                                    {/* Resultado */}
                                    <div className="grid grid-cols-3 divide-x overflow-hidden rounded-lg border bg-card shadow-xs">
                                        <ResultadoCelda
                                            etiqueta="Esperado"
                                            icono={Sigma}
                                            accent={totalEsperadoMejorado < -0.005 ? 'red' : 'violet'}
                                            valor={formatCurrency(totalEsperadoMejorado)}
                                        />
                                        <ResultadoCelda
                                            etiqueta="Contado"
                                            icono={Wallet}
                                            accent="emerald"
                                            valor={montoReal !== null ? formatCurrency(montoReal) : '—'}
                                        />
                                        <ResultadoCelda
                                            etiqueta={
                                                montoReal === null ? 'Diferencia' : cuadra ? 'Cuadra' : diferencia > 0 ? 'Sobrante' : 'Faltante'
                                            }
                                            icono={montoReal === null || cuadra ? CheckCircle2 : diferencia > 0 ? TrendingUp : TrendingDown}
                                            accent={montoReal === null ? undefined : cuadra ? 'emerald' : diferencia > 0 ? 'orange' : 'red'}
                                            valor={
                                                montoReal === null
                                                    ? '—'
                                                    : cuadra
                                                      ? formatCurrency(0)
                                                      : `${diferencia > 0 ? '+' : '−'}${formatCurrency(Math.abs(diferencia))}`
                                            }
                                        />
                                    </div>
                                    {errors.monto_real && <p className="text-sm text-red-600 dark:text-red-400">{errors.monto_real}</p>}

                                    {/* Diferencia grande / posible error al escribir */}
                                    {diferenciaGrande && montoReal !== null && (
                                        <div
                                            role="alert"
                                            className={cn(
                                                'space-y-3 rounded-lg border p-3 text-sm',
                                                posibleErrorDigitacion
                                                    ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                                                    : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300',
                                            )}
                                        >
                                            <p className="flex items-start gap-2 font-semibold">
                                                {posibleErrorDigitacion ? (
                                                    <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" />
                                                ) : (
                                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                                )}
                                                <span>
                                                    {posibleErrorDigitacion
                                                        ? '¿Escribiste bien el monto? Lo contado no se parece a lo esperado.'
                                                        : 'La diferencia es grande. Revisa que hayas escrito bien los montos.'}
                                                    {totalEsperadoMejorado > 0 && (
                                                        <span className="ml-1 font-normal opacity-80">
                                                            (
                                                            {Math.round((Math.abs(diferencia) / totalEsperadoMejorado) * 100).toLocaleString('es-BO')}
                                                            % del esperado)
                                                        </span>
                                                    )}
                                                </span>
                                            </p>

                                            {posibleErrorDigitacion && (
                                                <>
                                                    <p className="pl-6">
                                                        {totalEsperadoMejorado > 0 && proporcion !== null ? (
                                                            <>
                                                                Contaste{' '}
                                                                <strong>
                                                                    {proporcion >= 3
                                                                        ? `${Math.round(proporcion).toLocaleString('es-BO')} veces más`
                                                                        : `${Math.round(1 / (proporcion || 1)).toLocaleString('es-BO')} veces menos`}
                                                                </strong>{' '}
                                                                de lo esperado.
                                                            </>
                                                        ) : (
                                                            'El monto contado está muy lejos de lo esperado.'
                                                        )}{' '}
                                                        Suele pasar por un cero de más, la coma en otro lugar o un número pegado.
                                                        {montoSugerido !== undefined && (
                                                            <>
                                                                {' '}
                                                                ¿Quisiste escribir{' '}
                                                                <strong className="font-mono">{formatCurrency(montoSugerido)}</strong>?
                                                            </>
                                                        )}
                                                    </p>
                                                    <div className="flex flex-wrap items-center gap-2 pl-6">
                                                        <Label htmlFor="total_reescrito" className="text-current">
                                                            Si es correcto, vuelve a escribir el total:
                                                        </Label>
                                                        <Input
                                                            id="total_reescrito"
                                                            type="number"
                                                            step="0.01"
                                                            min="0"
                                                            inputMode="decimal"
                                                            autoComplete="off"
                                                            value={totalReescrito}
                                                            onChange={(e) => setTotalReescrito(e.target.value)}
                                                            onPaste={(e) => e.preventDefault()}
                                                            placeholder="Total contado"
                                                            aria-invalid={totalReescrito !== '' && !totalReescritoOk}
                                                            className="h-8 w-40 bg-background text-right font-mono text-foreground tabular-nums md:text-sm!"
                                                        />
                                                        {totalReescrito !== '' &&
                                                            (totalReescritoOk ? (
                                                                <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                                                                    <CheckCircle2 className="h-3.5 w-3.5" /> Coincide
                                                                </span>
                                                            ) : (
                                                                <span className="text-xs">No coincide con {formatCurrency(montoReal)}</span>
                                                            ))}
                                                    </div>
                                                </>
                                            )}

                                            <label className="flex items-start gap-2 pl-6">
                                                <input
                                                    type="checkbox"
                                                    checked={confirmaDiferencia}
                                                    onChange={(e) => setConfirmaDiferencia(e.target.checked)}
                                                    className="mt-0.5 accent-current"
                                                />
                                                Confirmo que los montos son correctos y explico el motivo en Observaciones.
                                            </label>
                                        </div>
                                    )}

                                    <div className="space-y-1.5">
                                        <Label htmlFor="observaciones" className="text-sm">
                                            Observaciones{' '}
                                            {diferenciaGrande ? (
                                                <span className="text-red-600">* explica la diferencia</span>
                                            ) : (
                                                <span className="font-normal text-muted-foreground">(opcional)</span>
                                            )}
                                        </Label>
                                        <Textarea
                                            id="observaciones"
                                            value={data.observaciones}
                                            onChange={(e) => setData('observaciones', e.target.value)}
                                            placeholder={montoReal !== null && !cuadra ? 'Motivo de la diferencia…' : 'Notas sobre el cierre…'}
                                            rows={2}
                                            className="md:text-sm!"
                                        />
                                        {errors.observaciones && <p className="text-sm text-red-600 dark:text-red-400">{errors.observaciones}</p>}
                                    </div>
                                </div>
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-5 py-3">
                                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    {motivoBloqueo ? (
                                        <>
                                            <Info className="h-3.5 w-3.5" /> {motivoBloqueo}
                                        </>
                                    ) : (
                                        <>
                                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> Listo para cerrar
                                        </>
                                    )}
                                </p>
                                <div className="flex gap-2">
                                    <Button type="button" variant="outline" onClick={onClose} disabled={enviando}>
                                        Cancelar
                                    </Button>
                                    <Button type="submit" disabled={enviando || !puedeCerrar} className="gap-2">
                                        {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                                        {enviando ? 'Cerrando…' : 'Cerrar caja'}
                                    </Button>
                                </div>
                            </div>
                        </form>
                    )}
                </DialogContent>
            </Dialog>

            {/* Modal de selección de salida (impresión/PDF) */}
            {outputModal.isOpen && outputModal.aperturaId && (
                <OutputSelectionModal
                    isOpen={outputModal.isOpen}
                    onClose={() => {
                        setOutputModal({ isOpen: false });
                        // Pequeño delay para permitir que se complete la descarga antes de recargar
                        setTimeout(() => {
                            window.location.href = '/cajas';
                        }, 500);
                    }}
                    documentoId={outputModal.aperturaId}
                    tipoDocumento={'caja' as TipoDocumento}
                    printType="cierre"
                />
            )}
        </Fragment>
    );
}
