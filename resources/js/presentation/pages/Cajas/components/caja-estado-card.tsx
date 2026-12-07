/**
 * Component: CajaEstadoCard
 * Indicadores de la caja del día — Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 *
 * - Sin caja: estado vacío con acción para abrir.
 * - Abierta: efectivo a contar (dato principal), transferencias, total esperado y el detalle del día.
 * - Cerrada: resultado del cierre (esperado / contado / diferencia) y su estado (PENDIENTE / CONSOLIDADA / RECHAZADA).
 * Las acciones (cerrar, registrar egreso/ingreso, consolidar) viven en el encabezado de la página.
 */

import type { AperturaCaja, DesgloseMovimientos, DesgloseOperacion, DetallePagoDesglosado } from '@/domain/entities/cajas';
import { formatCurrency, formatTime } from '@/lib/cajas.utils';
import EstadoCierreBadge from '@/presentation/components/cajas/EstadoCierreBadge';
import { BentoCard, STAT_ACCENTS, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { cn } from '@/lib/utils';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Banknote, CheckCircle2, Coins, Info, Lock, QrCode, Sigma, Wallet } from 'lucide-react';

interface Cierre {
    id: number;
    estado?: string;
    observaciones_rechazo?: string;
    requiere_reapertura?: boolean;
    diferencia: number;
    monto_esperado: number;
    monto_real: number;
}

interface Props {
    cajaAbiertaHoy: AperturaCaja | null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    datosActualizados?: any; // Datos del servidor (incluye efectivoEsperado ya calculado)
    desgloseIngresos?: DesgloseOperacion[];
    desgloseEgresos?: DesgloseOperacion[];
    desgloseMovimientos?: DesgloseMovimientos | null;
    detallesPagoDesglosado?: DetallePagoDesglosado[]; // Cobrado en ventas por medio de pago (Efectivo / QR)
    onAbrirClick: () => void;
    onCorregirClick?: () => void;
    cierreDatos?: Cierre | null;
    esVistaAdmin?: boolean;
}

/** Monto en Bs. con fuente monoespaciada para que las cifras se alineen */
const Monto = ({ valor, className }: { valor: number; className?: string }) => (
    <span className={cn('font-mono tabular-nums', className)}>{formatCurrency(valor)}</span>
);

export function CajaEstadoCard({
    cajaAbiertaHoy,
    datosActualizados,
    desgloseIngresos = [],
    desgloseEgresos = [],
    desgloseMovimientos = null,
    detallesPagoDesglosado = [],
    onAbrirClick,
    onCorregirClick,
    cierreDatos,
    esVistaAdmin = false,
}: Props) {
    // Sin caja abierta
    if (!cajaAbiertaHoy) {
        return (
            <BentoCard title="Caja del día" icon={Wallet} bodyClassName="flex flex-col items-center gap-3 py-10 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground">
                    <Wallet className="h-5 w-5" />
                </span>
                <div>
                    <p className="text-sm font-medium">{esVistaAdmin ? 'Este usuario no tiene una caja abierta' : 'No tienes una caja abierta'}</p>
                    <p className="text-xs text-muted-foreground">Abre una caja para registrar ventas, egresos e ingresos.</p>
                </div>
                {!esVistaAdmin && (
                    <Button size="sm" onClick={onAbrirClick}>
                        <Wallet className="h-4 w-4" /> Abrir caja
                    </Button>
                )}
            </BentoCard>
        );
    }

    // Cálculos del servidor (no se duplican aquí)
    const totalEgresos = Number(datosActualizados?.totalEgresos || 0);
    const apertura = Number(datosActualizados?.apertura || cajaAbiertaHoy.monto_apertura || 0);
    const vueltos = Number(datosActualizados?.sumatorialVueltos || 0);
    const anulaciones = Number(datosActualizados?.sumatorialAnulaciones || 0);
    const ventasCredito = Number(datosActualizados?.ventasCreditoTotales || 0);
    const totalVentas = Number(datosActualizados?.totalDetallesPago || 0) + ventasCredito;
    const cobradoPor = (codigo: string) =>
        detallesPagoDesglosado.filter((d) => String(d.codigo ?? d.tipo).toUpperCase() === codigo).reduce((s, d) => s + Number(d.total || 0), 0);
    const ventasEfectivo = cobradoPor('EFECTIVO');
    const ventasQr = cobradoPor('TRANSFERENCIA/QR');
    const otrosIngresos = desgloseIngresos.filter((i) => !/^venta$/i.test(i.nombre) && i.codigo?.toUpperCase() !== 'VENTA');
    const efectivoEnCaja = desgloseMovimientos?.totales.efectivo;
    const transferencias = desgloseMovimientos?.totales.transferencia ?? 0;
    const totalEsperado = Number(datosActualizados?.efectivoEsperado || 0);
    const cierre = cajaAbiertaHoy.cierre;
    const efectivoNegativo = (efectivoEnCaja ?? 0) < -0.005;

    return (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            {/* Dato principal: lo que tiene que haber en el cajón */}
            <div
                className={cn(
                    'relative flex flex-col justify-between gap-2 overflow-hidden rounded-lg border bg-card px-4 py-3 pl-5 shadow-xs md:col-span-2 md:row-span-2',
                    'before:absolute before:inset-y-0 before:left-0 before:w-1.5',
                    efectivoNegativo
                        ? 'border-red-300 bg-red-500/5 before:bg-red-500 dark:border-red-900/60'
                        : 'bg-gradient-to-br from-emerald-500/10 via-card to-card before:bg-emerald-500',
                )}
            >
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                        <span className={cn('flex h-7 w-7 items-center justify-center rounded-md', efectivoNegativo ? STAT_ACCENTS.red.chip : STAT_ACCENTS.emerald.chip)}>
                            <Banknote className="h-4 w-4" />
                        </span>
                        Efectivo a contar en caja
                    </span>
                    {cierre ? <span>al cierre</span> : <span>en este momento</span>}
                </div>
                <div
                    className={cn(
                        'font-mono text-4xl font-semibold tracking-tight tabular-nums',
                        efectivoNegativo ? 'text-red-600 dark:text-red-400' : STAT_ACCENTS.emerald.text,
                    )}
                >
                    {formatCurrency(efectivoEnCaja ?? totalEsperado)}
                </div>
                {desgloseMovimientos && (
                    <dl className="grid grid-cols-3 gap-2 border-t pt-2 text-[11px]">
                        <div>
                            <dt className="text-muted-foreground">Apertura</dt>
                            <dd className="font-mono text-xs tabular-nums">{formatCurrency(apertura)}</dd>
                        </div>
                        <div>
                            <dt className="text-muted-foreground">+ Entradas efectivo</dt>
                            <dd className={cn('font-mono text-xs font-medium tabular-nums', STAT_ACCENTS.emerald.text)}>
                                +{formatCurrency(Math.abs(desgloseMovimientos.entradas.efectivo))}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-muted-foreground">− Salidas efectivo</dt>
                            <dd className={cn('font-mono text-xs font-medium tabular-nums', STAT_ACCENTS.rose.text)}>
                                −{formatCurrency(Math.abs(desgloseMovimientos.salidas.efectivo))}
                            </dd>
                        </div>
                    </dl>
                )}
                {efectivoNegativo && (
                    <p className="flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5" /> El efectivo está en negativo: revisa los egresos registrados.
                    </p>
                )}
            </div>

            <StatTile className="md:col-span-1" label="Transferencias / QR" accent="cyan" icon={QrCode} value={formatCurrency(transferencias)} hint="Saldo por medios digitales" />
            <StatTile className="md:col-span-1" label="Total esperado" accent={totalEsperado < -0.005 ? 'red' : 'violet'} icon={Sigma} value={formatCurrency(totalEsperado)} hint="Efectivo + transferencias" />

            <StatTile
                className="md:col-span-1"
                label="Ventas"
                accent="blue"
                icon={ArrowDownLeft}
                value={formatCurrency(totalVentas)}
                hint={
                    <span className="font-mono tabular-nums">
                        Ef. <span className={STAT_ACCENTS.emerald.text}>{formatCurrency(ventasEfectivo)}</span> · QR{' '}
                        <span className={STAT_ACCENTS.cyan.text}>{formatCurrency(ventasQr)}</span>
                        {ventasCredito > 0 && ` · Créd. ${formatCurrency(ventasCredito)}`}
                    </span>
                }
            />
            <StatTile
                className="md:col-span-1"
                label="Egresos"
                accent="rose"
                icon={ArrowUpRight}
                value={formatCurrency(totalEgresos)}
                hint={
                    desgloseEgresos.length > 0 ? (
                        <span className="block truncate" title={desgloseEgresos.map((e) => `${e.nombre}: ${formatCurrency(e.total)}`).join(' · ')}>
                            {desgloseEgresos.map((e) => e.nombre).join(' · ')}
                        </span>
                    ) : (
                        'Sin egresos'
                    )
                }
            />

            {/* Fila de referencia: datos secundarios en una sola línea */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border bg-muted/30 px-4 py-2 text-xs md:col-span-4">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Coins className="h-3.5 w-3.5 text-orange-500" /> Vueltos entregados{' '}
                    <Monto valor={vueltos} className={cn('font-medium', STAT_ACCENTS.orange.text)} />
                    <span className="text-[11px]">(salen del efectivo)</span>
                </span>
                {otrosIngresos.length > 0 && (
                    <span className="text-muted-foreground">
                        Otros ingresos{' '}
                        {otrosIngresos.map((i, idx) => (
                            <span key={i.nombre}>
                                {idx > 0 && ' · '}
                                {i.nombre} <Monto valor={Number(i.total)} className="text-foreground" />
                            </span>
                        ))}
                    </span>
                )}
                {anulaciones > 0 && (
                    <span className="flex items-center gap-1.5 text-muted-foreground" title="Referencial: no cambia el efectivo esperado">
                        <Info className="h-3.5 w-3.5" /> Ventas anuladas <Monto valor={anulaciones} className="text-foreground" />
                    </span>
                )}
            </div>

            {/* Resultado del cierre */}
            {cierre && (
                <BentoCard
                    title="Cierre de caja"
                    description={`Cerrada a las ${formatTime(cierre.created_at)}`}
                    icon={Lock}
                    aside={cierreDatos?.estado && <EstadoCierreBadge estado={cierreDatos.estado as never} size="sm" />}
                    className="md:col-span-4"
                    bodyClassName="grid gap-3 p-3"
                >
                    <dl className="grid grid-cols-3 gap-3 text-sm">
                        <div>
                            <dt className="text-xs text-muted-foreground">Esperado</dt>
                            <dd className="font-mono tabular-nums">{formatCurrency(Number(cierre.monto_esperado ?? cierreDatos?.monto_esperado ?? 0))}</dd>
                        </div>
                        <div>
                            <dt className="text-xs text-muted-foreground">Contado</dt>
                            <dd className="font-mono tabular-nums">{formatCurrency(Number(cierre.monto_real ?? cierreDatos?.monto_real ?? 0))}</dd>
                        </div>
                        <div>
                            <dt className="text-xs text-muted-foreground">Diferencia</dt>
                            <dd
                                className={cn(
                                    'font-mono font-semibold tabular-nums',
                                    cierre.diferencia > 0 && 'text-green-700 dark:text-green-400',
                                    cierre.diferencia < 0 && 'text-red-700 dark:text-red-400',
                                )}
                            >
                                {cierre.diferencia > 0 ? '+' : ''}
                                {formatCurrency(Number(cierre.diferencia || 0))}
                                <span className="ml-1 font-sans text-[11px] font-normal text-muted-foreground">
                                    {cierre.diferencia > 0 ? 'sobrante' : cierre.diferencia < 0 ? 'faltante' : 'cuadra'}
                                </span>
                            </dd>
                        </div>
                    </dl>

                    {cierreDatos?.estado === 'RECHAZADA' && cierreDatos.observaciones_rechazo && (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm dark:border-red-900/60 dark:bg-red-950/40">
                            <p className="flex items-center gap-1.5 text-xs font-semibold text-red-800 dark:text-red-300">
                                <AlertTriangle className="h-3.5 w-3.5" /> Motivo del rechazo
                                {cierreDatos.requiere_reapertura && <span className="font-normal">· requiere reapertura</span>}
                            </p>
                            <p className="mt-0.5 text-red-700 dark:text-red-200">{cierreDatos.observaciones_rechazo}</p>
                            {onCorregirClick && (
                                <Button size="sm" variant="outline" className="mt-2" onClick={onCorregirClick}>
                                    Corregir cierre
                                </Button>
                            )}
                        </div>
                    )}
                    {cierreDatos?.estado === 'CONSOLIDADA' && (
                        <p className="flex items-center gap-1.5 text-xs font-medium text-green-700 dark:text-green-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Cierre consolidado y aprobado
                        </p>
                    )}
                </BentoCard>
            )}
        </div>
    );
}
