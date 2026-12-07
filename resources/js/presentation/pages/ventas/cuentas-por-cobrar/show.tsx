/**
 * Detalle de una cuenta por cobrar (crédito): saldo, datos del cliente, avance de cobro, cobros realizados y productos de la venta.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui), con los mismos colores que el listado:
 * azul = saldo/datos, esmeralda = cobros, violeta = productos.
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import RegistrarPagoModal from '@/presentation/components/clientes/RegistrarPagoModal';
import { Button } from '@/presentation/components/ui/button';
import { Head, router } from '@inertiajs/react';
import {
    AlertTriangle,
    Banknote,
    CalendarClock,
    CheckCheck,
    CheckCircle2,
    CircleDashed,
    Clock,
    CreditCard,
    ExternalLink,
    MessageCircle,
    Package,
    PackageOpen,
    Phone,
    Printer,
    Receipt,
    TrendingUp,
    Wallet,
    XCircle,
    type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

interface PagoDetalle {
    id: number;
    monto: number | string;
    fecha_pago: string;
    estado?: string | null;
    observaciones?: string | null;
    tipo_pago?: { nombre?: string | null } | null;
    tipoPago?: { nombre?: string | null } | null;
    usuario?: { name?: string | null } | null;
}

interface DetalleVenta {
    id: number;
    cantidad: number | string;
    precio_unitario: number | string;
    descuento?: number | string | null;
    subtotal: number | string;
    producto?: { nombre?: string | null; sku?: string | null } | null;
}

interface CuentaDetalle {
    id: number;
    estado: string;
    monto_original: number | string;
    monto_pagado?: number | string | null;
    saldo_pendiente: number | string;
    fecha_vencimiento: string;
    created_at?: string | null;
    referencia_documento?: string | null;
    observaciones?: string | null;
    dias_vencido?: number | null;
    cliente?: { id: number; nombre: string; codigo_cliente?: string | null; telefono?: string | null } | null;
    venta?: {
        id: number;
        numero?: string | null;
        cliente?: { id: number; nombre: string } | null;
        detalles?: DetalleVenta[];
    } | null;
    pagos?: PagoDetalle[];
}

interface TipoPagoOpcion {
    id: number;
    nombre: string;
    codigo: string;
}

interface Props {
    cuenta: CuentaDetalle;
    tipos_pago?: TipoPagoOpcion[];
}

const numero = (valor: number | string | null | undefined) => Number(valor ?? 0);

const formatoMoneda = (valor: number | string | null | undefined) =>
    new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB', minimumFractionDigits: 2 }).format(numero(valor));

// Las fechas sin hora ("2026-11-24" o "2026-11-24T00:00:00.000000Z") se leen como fecha local:
// con new Date() se toman como UTC y en Bolivia (UTC−4) salían un día antes.
const fechaLocal = (fecha: string): Date => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]00:00:00(?:\.0+)?Z?)?$/.exec(fecha);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(fecha);
};

const formatoFecha = (fecha?: string | null) => (fecha ? fechaLocal(fecha).toLocaleDateString('es-BO') : '—');

// Estado de la cuenta: mismo chip que el listado (color + icono + texto)
const ESTADO_CUENTA: Record<string, { icon: LucideIcon; label: string; className: string }> = {
    PENDIENTE: { icon: Clock, label: 'Pendiente', className: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300' },
    PARCIAL: { icon: CircleDashed, label: 'Parcial', className: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300' },
    PAGADO: {
        icon: CheckCircle2,
        label: 'Pagado',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
    },
    ANULADO: { icon: XCircle, label: 'Anulado', className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300' },
};

const ESTADO_PAGO: Record<string, { icon: LucideIcon; className: string }> = {
    CONFIRMADO: { icon: CheckCheck, className: 'text-emerald-700 dark:text-emerald-400' },
    PENDIENTE: { icon: Clock, className: 'text-blue-700 dark:text-blue-400' },
    PROCESANDO: { icon: Clock, className: 'text-amber-700 dark:text-amber-400' },
    ANULADO: { icon: XCircle, className: 'text-red-600 dark:text-red-400' },
    RECHAZADO: { icon: XCircle, className: 'text-red-600 dark:text-red-400' },
};

function Chip({ className, icon: Icono, children }: { className: string; icon: LucideIcon; children: ReactNode }) {
    return (
        <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium', className)}>
            <Icono className="h-3 w-3" />
            {children}
        </span>
    );
}

function Dato({ etiqueta, children, className }: { etiqueta: string; children: ReactNode; className?: string }) {
    return (
        <div className={cn('min-w-0', className)}>
            <dt className="text-xs font-medium text-muted-foreground">{etiqueta}</dt>
            <dd className="mt-0.5 truncate text-sm">{children}</dd>
        </div>
    );
}

const th = 'h-8 px-3 text-[11px] font-medium uppercase tracking-wide whitespace-nowrap text-muted-foreground';
const vacio = <span className="text-muted-foreground">—</span>;

export default function CuentaPorCobrarShow({ cuenta, tipos_pago = [] }: Props) {
    const [mostrarModalPago, setMostrarModalPago] = useState(false);

    const estado = (cuenta.estado || '').toUpperCase();
    const saldo = numero(cuenta.saldo_pendiente);
    const cerrada = estado === 'PAGADO' || estado === 'ANULADO';
    const puedeAbonar = !cerrada && saldo > 0;

    // Formato que espera el modal de pago (mismo que usa la lista)
    const cuentaParaPago = {
        id: cuenta.id,
        venta_id: cuenta.venta?.id,
        numero_venta: cuenta.venta?.numero ?? undefined,
        referencia_documento: cuenta.referencia_documento ?? undefined,
        monto_original: numero(cuenta.monto_original),
        saldo_pendiente: saldo,
        fecha_vencimiento: cuenta.fecha_vencimiento,
        dias_vencido: cuenta.dias_vencido ?? 0,
        estado: cuenta.estado,
    };
    const montoOriginal = numero(cuenta.monto_original);
    const pagado = cuenta.monto_pagado !== undefined && cuenta.monto_pagado !== null ? numero(cuenta.monto_pagado) : montoOriginal - saldo;
    const progreso = montoOriginal > 0 ? Math.min(100, Math.max(0, (pagado / montoOriginal) * 100)) : 0;

    const diasVencido = cuenta.dias_vencido ?? 0;
    const vencida = !cerrada && saldo > 0 && diasVencido > 0;
    const clienteNombre = cuenta.cliente?.nombre ?? cuenta.venta?.cliente?.nombre ?? 'Sin cliente';
    const clienteTelefono = (cuenta.cliente?.telefono ?? '').trim();
    const whatsapp = (() => {
        const digitos = clienteTelefono.replace(/\D/g, '');
        return digitos.length === 8 ? `591${digitos}` : digitos;
    })();
    const detalles = cuenta.venta?.detalles ?? [];
    const pagos = cuenta.pagos ?? [];
    const pagosValidos = pagos.filter((p) => (p.estado || '').toUpperCase() !== 'ANULADO');
    const ultimoCobro = pagosValidos.reduce<string | null>((max, p) => (!max || p.fecha_pago > max ? p.fecha_pago : max), null);
    const totalProductos = detalles.reduce((acc, d) => acc + numero(d.subtotal), 0);

    // Situación del vencimiento en lenguaje simple
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const diasParaVencer = cuenta.fecha_vencimiento ? Math.round((fechaLocal(cuenta.fecha_vencimiento).getTime() - hoy.getTime()) / 86_400_000) : null;
    const situacion =
        estado === 'ANULADO'
            ? 'Cuenta anulada'
            : cerrada || saldo <= 0
              ? 'Cobrada'
              : diasParaVencer === null
                ? 'Sin fecha'
                : diasParaVencer < 0
                  ? `Vencida hace ${-diasParaVencer} ${diasParaVencer === -1 ? 'día' : 'días'}`
                  : diasParaVencer === 0
                    ? 'Vence hoy'
                    : `Vence en ${diasParaVencer} ${diasParaVencer === 1 ? 'día' : 'días'}`;

    const infoEstado = ESTADO_CUENTA[estado] ?? ESTADO_CUENTA.PENDIENTE;

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Cuentas por Cobrar', href: '/ventas/cuentas-por-cobrar' },
                { title: `Cuenta #${cuenta.id}`, href: `/ventas/cuentas-por-cobrar/${cuenta.id}/show` },
            ]}
        >
            <Head title={`Cuenta #${cuenta.id}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="flex flex-wrap items-center gap-2">
                            Cuenta por cobrar #{cuenta.id}
                            <Chip className={infoEstado.className} icon={infoEstado.icon}>
                                {infoEstado.label}
                            </Chip>
                            {vencida && (
                                <Chip className={ESTADO_CUENTA.ANULADO.className} icon={AlertTriangle}>
                                    Vencida hace {diasVencido} {diasVencido === 1 ? 'día' : 'días'}
                                </Chip>
                            )}
                        </span>
                    }
                    description={
                        <>
                            {clienteNombre}
                            {cuenta.venta ? ` · Venta ${cuenta.venta.numero ?? `#${cuenta.venta.id}`}` : ' · Crédito manual'}
                            {cuenta.referencia_documento ? ` · Ref. ${cuenta.referencia_documento}` : ''}
                        </>
                    }
                    actions={
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5"
                                onClick={() => window.open(`/ventas/cuentas-por-cobrar/${cuenta.id}/imprimir`, '_blank')}
                            >
                                <Printer className="h-3.5 w-3.5" /> Imprimir
                            </Button>
                            {puedeAbonar && (
                                <Button type="button" size="sm" className="h-8 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setMostrarModalPago(true)}>
                                    <Banknote className="h-3.5 w-3.5" /> Abonar
                                </Button>
                            )}
                        </>
                    }
                />

                {/* KPIs de la cuenta */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Monto original" value={formatoMoneda(montoOriginal)} icon={CreditCard} />
                    <StatTile className="md:col-span-1" label="Cobrado" value={formatoMoneda(pagado)} hint={`${pagosValidos.length} cobro(s)`} icon={Receipt} accent="emerald" />
                    <StatTile
                        className="md:col-span-1"
                        label="Saldo pendiente"
                        value={formatoMoneda(saldo)}
                        hint={estado === 'ANULADO' ? 'cuenta anulada' : undefined}
                        icon={Wallet}
                        accent={vencida ? 'red' : 'blue'}
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Vencimiento"
                        value={formatoFecha(cuenta.fecha_vencimiento)}
                        hint={situacion}
                        icon={CalendarClock}
                        accent={vencida ? 'orange' : 'violet'}
                    />
                </div>

                <BentoGrid>
                    {/* Datos de la cuenta y del cliente */}
                    <BentoCard title="Datos de la cuenta" icon={CreditCard} accent="blue" className="md:col-span-4">
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
                            <Dato etiqueta="Cliente">
                                <span className="font-medium">{clienteNombre}</span>
                                {cuenta.cliente?.codigo_cliente && <span className="ml-1 font-mono text-xs text-muted-foreground">{cuenta.cliente.codigo_cliente}</span>}
                            </Dato>
                            <Dato etiqueta="Teléfono">
                                {clienteTelefono ? (
                                    <span className="inline-flex items-center gap-2">
                                        <a href={`tel:${clienteTelefono}`} className="inline-flex items-center gap-1 font-mono text-blue-600 hover:underline dark:text-blue-400">
                                            <Phone className="h-3 w-3" /> {clienteTelefono}
                                        </a>
                                        <a
                                            href={`https://wa.me/${whatsapp}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                                        >
                                            <MessageCircle className="h-3 w-3" /> WhatsApp
                                        </a>
                                    </span>
                                ) : (
                                    vacio
                                )}
                            </Dato>
                            <Dato etiqueta="Origen">
                                {cuenta.venta ? (
                                    <a
                                        href={`/ventas/${cuenta.venta.id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title="Ver la venta en otra pestaña"
                                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                        Venta {cuenta.venta.numero ?? `#${cuenta.venta.id}`}
                                        <ExternalLink className="h-3 w-3" />
                                    </a>
                                ) : (
                                    <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 text-xs text-muted-foreground">Crédito manual</span>
                                )}
                            </Dato>
                            <Dato etiqueta="Referencia">{cuenta.referencia_documento || vacio}</Dato>
                            <Dato etiqueta="Creada">{formatoFecha(cuenta.created_at)}</Dato>
                            <Dato etiqueta="Situación">
                                <span className={cn(vencida && 'font-medium text-red-600 dark:text-red-400', !vencida && cerrada && 'text-muted-foreground')}>{situacion}</span>
                            </Dato>
                            {cuenta.observaciones && (
                                <div className="sm:col-span-2 xl:col-span-3">
                                    <dt className="text-xs font-medium text-muted-foreground">Observaciones</dt>
                                    <dd className="mt-1 rounded-md border bg-muted/30 px-3 py-2 text-sm whitespace-pre-line">{cuenta.observaciones}</dd>
                                </div>
                            )}
                        </dl>
                    </BentoCard>

                    {/* Avance de cobro */}
                    <BentoCard title="Avance de cobro" icon={TrendingUp} accent="emerald" className="md:col-span-2" bodyClassName="flex flex-col justify-between gap-3 p-4">
                        <div>
                            <div className="flex items-baseline justify-between">
                                <span className="font-mono text-3xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{progreso.toFixed(0)}%</span>
                                <span className="text-xs text-muted-foreground">cobrado</span>
                            </div>
                            <div
                                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
                                role="progressbar"
                                aria-valuenow={Math.round(progreso)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label="Avance de cobro"
                            >
                                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progreso}%` }} />
                            </div>
                        </div>
                        <dl className="space-y-1.5 text-sm">
                            <div className="flex justify-between gap-3">
                                <dt className="text-xs text-muted-foreground">Cobrado</dt>
                                <dd className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatoMoneda(pagado)}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-xs text-muted-foreground">Falta cobrar</dt>
                                <dd className={cn('font-mono font-semibold tabular-nums', saldo > 0 && estado !== 'ANULADO' ? 'text-blue-700 dark:text-blue-400' : 'text-muted-foreground')}>
                                    {formatoMoneda(saldo)}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-xs text-muted-foreground">Último cobro</dt>
                                <dd className="tabular-nums">{ultimoCobro ? formatoFecha(ultimoCobro) : vacio}</dd>
                            </div>
                        </dl>
                    </BentoCard>

                    {/* Cobros */}
                    <BentoCard title="Cobros" icon={Receipt} accent="emerald" aside={<CountPill>{pagos.length}</CountPill>} bodyClassName="p-0">
                        {pagos.length === 0 ? (
                            <div className="px-4 py-8 text-center">
                                <Clock className="mx-auto h-6 w-6 text-muted-foreground" />
                                <p className="mt-1 text-sm text-muted-foreground">Aún no hay cobros registrados.</p>
                                {puedeAbonar && (
                                    <Button type="button" size="sm" className="mt-3 h-8 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setMostrarModalPago(true)}>
                                        <Banknote className="h-3.5 w-3.5" /> Registrar el primer cobro
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="border-b">
                                        <tr>
                                            <th className={cn(th, 'text-left')}>Folio</th>
                                            <th className={cn(th, 'text-left')}>Fecha</th>
                                            <th className={cn(th, 'text-left')}>Tipo de pago</th>
                                            <th className={cn(th, 'text-left')}>Registró</th>
                                            <th className={cn(th, 'bg-emerald-500/10 text-right text-emerald-700 dark:text-emerald-300')}>Monto</th>
                                            <th className={cn(th, 'text-left')}>Estado</th>
                                            <th className={cn(th, 'text-left')}>Observaciones</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {pagos.map((pago) => {
                                            const estadoPago = (pago.estado || 'CONFIRMADO').toUpperCase();
                                            const anulado = estadoPago === 'ANULADO';
                                            const info = ESTADO_PAGO[estadoPago];
                                            const IconoPago = info?.icon;
                                            return (
                                                <tr key={pago.id} className={cn('hover:bg-muted/40', anulado && 'text-muted-foreground')}>
                                                    <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">#{pago.id}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{formatoFecha(pago.fecha_pago)}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">{(pago.tipoPago ?? pago.tipo_pago)?.nombre || 'Sin tipo'}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap text-xs text-muted-foreground">{pago.usuario?.name || '—'}</td>
                                                    <td
                                                        className={cn(
                                                            'bg-emerald-500/5 px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums',
                                                            anulado ? 'line-through' : 'text-emerald-700 dark:text-emerald-400',
                                                        )}
                                                    >
                                                        {formatoMoneda(pago.monto)}
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium', info?.className ?? 'text-muted-foreground')}>
                                                            {IconoPago && <IconoPago className="h-3 w-3" />}
                                                            {estadoPago.charAt(0) + estadoPago.slice(1).toLowerCase()}
                                                        </span>
                                                    </td>
                                                    <td className="max-w-xs truncate px-3 py-1.5 text-xs text-muted-foreground" title={pago.observaciones ?? undefined}>
                                                        {pago.observaciones || '—'}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </BentoCard>

                    {/* Productos de la venta */}
                    {cuenta.venta && (
                        <BentoCard title="Productos de la venta" icon={Package} accent="violet" aside={<CountPill>{detalles.length}</CountPill>} bodyClassName="p-0">
                            {detalles.length === 0 ? (
                                <div className="px-4 py-8 text-center">
                                    <PackageOpen className="mx-auto h-6 w-6 text-muted-foreground" />
                                    <p className="mt-1 text-sm text-muted-foreground">La venta no tiene productos registrados.</p>
                                </div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead className="border-b">
                                            <tr>
                                                <th className={cn(th, 'text-left')}>Producto</th>
                                                <th className={cn(th, 'text-right')}>Cantidad</th>
                                                <th className={cn(th, 'bg-violet-500/10 text-right text-violet-700 dark:text-violet-300')}>P. unitario</th>
                                                <th className={cn(th, 'bg-violet-500/10 text-right text-violet-700 dark:text-violet-300')}>Descuento</th>
                                                <th className={cn(th, 'bg-violet-500/10 text-right text-violet-700 dark:text-violet-300')}>Subtotal</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {detalles.map((d) => (
                                                <tr key={d.id} className="hover:bg-muted/40">
                                                    <td className="px-3 py-1.5">
                                                        <div className="font-medium">{d.producto?.nombre ?? <span className="text-muted-foreground">Producto eliminado</span>}</div>
                                                        {d.producto?.sku && <div className="font-mono text-[11px] text-muted-foreground">{d.producto.sku}</div>}
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{numero(d.cantidad)}</td>
                                                    <td className="bg-violet-500/5 px-3 py-1.5 text-right font-mono whitespace-nowrap tabular-nums">{formatoMoneda(d.precio_unitario)}</td>
                                                    <td className="bg-violet-500/5 px-3 py-1.5 text-right font-mono whitespace-nowrap tabular-nums">
                                                        {numero(d.descuento) > 0 ? <span className="text-emerald-700 dark:text-emerald-400">−{formatoMoneda(d.descuento)}</span> : vacio}
                                                    </td>
                                                    <td className="bg-violet-500/5 px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{formatoMoneda(d.subtotal)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot className="border-t">
                                            <tr>
                                                <td colSpan={4} className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                                                    Total de la venta
                                                </td>
                                                <td className="bg-violet-500/10 px-3 py-2 text-right font-mono text-sm font-semibold whitespace-nowrap tabular-nums text-violet-700 dark:text-violet-300">
                                                    {formatoMoneda(totalProductos)}
                                                </td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            )}
                        </BentoCard>
                    )}
                </BentoGrid>
            </div>

            <RegistrarPagoModal
                show={mostrarModalPago}
                onHide={() => setMostrarModalPago(false)}
                clienteId={cuenta.cliente?.id ?? cuenta.venta?.cliente?.id ?? 0}
                cuentaPorCobrar={cuentaParaPago}
                onPagoRegistrado={() => router.reload({ only: ['cuenta'] })}
                tipo="ventas"
                tipos_pago={tipos_pago}
            />
        </AppLayout>
    );
}
