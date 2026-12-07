/**
 * Detalle de una venta. Estilo Enterprise Minimal + Bento + Data-Dense:
 * encabezado con estado, tarjetas de cliente / datos / resumen de pago, tabla de productos y confirmación de entrega.
 * Toda la lógica (anular, imprimir, confirmaciones, estado logístico, mapa) es la misma de antes.
 */
import { useAuth } from '@/application/hooks/use-auth';
import type { VentaShow } from '@/domain/entities/ventas';
import AppLayout from '@/layouts/app-layout';
import { cn, formatCurrencyWith2Decimals } from '@/lib/utils';
import { BentoCard, BentoGrid, CountPill, PageHeader } from '@/presentation/components/bento/bento-ui';
import { estadoCompraUI } from '@/presentation/components/compras/estado-compra';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/presentation/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/presentation/components/ui/dropdown-menu';
import ActualizarEstadoLogisticoModal from '@/presentation/components/ventas/ActualizarEstadoLogisticoModal';
import AnularVentaModal from '@/presentation/components/ventas/AnularVentaModal';
import { ConfirmacionesModal } from '@/presentation/components/ventas/ConfirmacionesModal';
import RegistrarConfirmacionModal from '@/presentation/components/ventas/RegistrarConfirmacionModal';
import { UbicacionesMultiplesModal } from '@/presentation/pages/logistica/entregas/components/UbicacionesMultiplesModal';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, usePage } from '@inertiajs/react';
import {
    Ban,
    Camera,
    CheckCheck,
    ClipboardList,
    CreditCard,
    FileText,
    ImageIcon,
    MapPin,
    MessageCircle,
    MoreHorizontal,
    Package,
    PackagePlus,
    Pencil,
    Printer,
    Receipt,
    RotateCcw,
    StickyNote,
    Truck,
    User,
    Wallet,
    X,
    type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'react-toastify';

interface PageProps extends InertiaPageProps {
    venta: VentaShow;
}

// Campos que el backend envía y que no están en los tipos del dominio
interface ImagenProducto {
    url: string;
    es_principal?: boolean;
}
interface ProductoExtra {
    es_combo?: boolean;
    combo_items?: ComboItem[];
    imagenes?: ImagenProducto[];
    sku?: string | null;
    marca?: { nombre?: string } | null;
    unidad?: { nombre?: string } | null;
    precio_venta?: number;
}
interface ComboItem {
    producto_id?: number;
    cantidad?: number;
    precio_unitario?: number;
    producto?: { id?: number; nombre?: string; sku?: string | null; precio_venta?: number; imagenes?: ImagenProducto[] };
}
interface DetalleExtra {
    almacen?: { nombre?: string } | null;
    tipo_precio_nombre?: string | null;
}
interface PagoDesglose {
    tipo_pago_nombre?: string;
    monto?: number;
}
interface ProductoDevuelto {
    producto_nombre?: string;
    cantidad?: number;
    subtotal?: number;
}
interface Confirmacion {
    tipo_confirmacion?: string;
    confirmado_por?: { name?: string } | null;
    confirmado_en?: string | null;
    desglose_pagos?: string | PagoDesglose[] | null;
    productos_devueltos?: string | ProductoDevuelto[] | null;
    fotos?: string | string[] | null;
    firma_digital_url?: string | null;
    foto_comprobante?: string | null;
    observaciones_logistica?: string | null;
    total_dinero_recibido?: number | string | null;
    monto_pendiente?: number | string | null;
}
interface CuentaPorCobrarVenta {
    id: number;
    estado: string;
    monto_original: number | string;
    saldo_pendiente: number | string;
    fecha_vencimiento?: string | null;
    dias_vencido?: number;
    observaciones?: string | null;
}

/** Acepta un arreglo o un JSON en texto; cualquier otra cosa → []. */
function lista<T>(valor: unknown): T[] {
    if (Array.isArray(valor)) return valor as T[];
    if (typeof valor === 'string' && valor) {
        try {
            const p = JSON.parse(valor);
            return Array.isArray(p) ? (p as T[]) : [];
        } catch {
            return [];
        }
    }
    return [];
}

const fechaHora = (v?: string | null) =>
    v ? new Date(v).toLocaleString('es-BO', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fechaCorta = (v?: string | null) => (v ? new Date(v).toLocaleDateString('es-BO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const cantidadTxt = (n: unknown) => {
    const x = Number(n);
    return Number.isFinite(x) ? (x % 1 === 0 ? String(x) : x.toFixed(2)) : String(n ?? '');
};

const ESTADO_CXC: Record<string, { label: string; className: string }> = {
    PAGADO: { label: 'Pagado', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
    PARCIAL: { label: 'Pago parcial', className: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400' },
    PENDIENTE: { label: 'Pendiente', className: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400' },
    VENCIDO: { label: 'Vencido', className: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400' },
    ANULADO: { label: 'Anulado', className: 'border-border bg-muted text-muted-foreground' },
};

function Chip({ className, icon: Icono, children, style }: { className?: string; icon?: LucideIcon; children: ReactNode; style?: React.CSSProperties }) {
    return (
        <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium', className)} style={style}>
            {Icono && <Icono className="h-3 w-3" />}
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

function FilaMonto({ etiqueta, children, className }: { etiqueta: ReactNode; children: ReactNode; className?: string }) {
    return (
        <div className={cn('flex items-baseline justify-between gap-3 text-sm', className)}>
            <span className="text-muted-foreground">{etiqueta}</span>
            <span className="font-mono tabular-nums">{children}</span>
        </div>
    );
}

const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide whitespace-nowrap text-muted-foreground';
const vacio = <span className="text-muted-foreground">—</span>;

export default function VentaShow() {
    const { venta } = usePage<PageProps>().props;
    const { can } = useAuth();
    const [imagenCargada, setImagenCargada] = useState(true);
    const [anularModal, setAnularModal] = useState<{ isOpen: boolean }>({ isOpen: false });
    const [isAnulando, setIsAnulando] = useState(false);
    const [outputModal, setOutputModal] = useState(false);
    // Modo de reporte del modal de impresión ('' = venta, 'entrega' = reporte de entrega)
    const [modoReporte, setModoReporte] = useState<string>('');
    const [showMapaUbicacion, setShowMapaUbicacion] = useState(false);
    const [showConfirmacionesModal, setShowConfirmacionesModal] = useState(false);
    const [showImagenModal, setShowImagenModal] = useState(false);
    const [showRegistrarConfirmacionModal, setShowRegistrarConfirmacionModal] = useState(false);
    const [showActualizarEstadoModal, setShowActualizarEstadoModal] = useState(false);

    const moneda = venta.moneda?.codigo;
    const dinero = (v: unknown) => formatCurrencyWith2Decimals(Number(v) || 0, moneda);

    const codigoEstado = venta.estado_documento?.codigo || 'PENDIENTE';
    const esAprobada = venta.estado_documento?.nombre?.toLowerCase() === 'aprobada' || codigoEstado === 'APROBADO';
    const anulada = codigoEstado === 'ANULADO';
    const uiEstado = estadoCompraUI(codigoEstado);

    const confirmaciones = (venta.confirmaciones ?? []) as unknown as Confirmacion[];
    const ultimaConfirmacion = confirmaciones.length > 0 ? confirmaciones[confirmaciones.length - 1] : null;
    const confirmacionEntrega = (ultimaConfirmacion ?? (venta.entregaConfirmacion as unknown as Confirmacion | undefined)) || null;

    const cxc = (venta as unknown as { cuenta_por_cobrar?: CuentaPorCobrarVenta | null }).cuenta_por_cobrar ?? null;
    const extra = venta as unknown as { transferencia_monto?: number | string; transferencia_tipo?: string; canal_origen?: string };
    const transferencia = Number(extra.transferencia_monto) || 0;
    const montoPagado = Number(venta.monto_pagado ?? 0);
    const cambio = montoPagado - Number(venta.total);
    const logistica = venta.estado_logistica;

    const handleAnularVenta = async (motivo?: string) => {
        setIsAnulando(true);
        try {
            const response = await fetch(`/ventas/${venta.id}/anular`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({ motivo }),
            });

            const data = await response.json();

            if (!response.ok) {
                toast.error(data.message || 'Error al anular la venta');
                return;
            }

            toast.success('Venta anulada exitosamente');
            setAnularModal({ isOpen: false });

            // Recargar la página
            setTimeout(() => window.location.reload(), 1000);
        } catch (error) {
            console.error('Error al anular venta:', error);
            toast.error('Error al anular la venta');
        } finally {
            setIsAnulando(false);
        }
    };

    const abrirImpresion = (modo: string) => {
        setModoReporte(modo);
        setOutputModal(true);
    };

    // Evidencias y desgloses de la confirmación de entrega
    const pagosEntrega = lista<PagoDesglose>(confirmacionEntrega?.desglose_pagos);
    const devueltos = lista<ProductoDevuelto>(confirmacionEntrega?.productos_devueltos);
    const fotos = lista<string>(confirmacionEntrega?.fotos);
    const evidencias: { src: string; etiqueta: string; className: string }[] = [
        ...fotos.map((src, i) => ({ src, etiqueta: `Foto ${i + 1}`, className: 'bg-black/60' })),
        ...(confirmacionEntrega?.firma_digital_url ? [{ src: confirmacionEntrega.firma_digital_url, etiqueta: 'Firma', className: 'bg-blue-600/80' }] : []),
        ...(confirmacionEntrega?.foto_comprobante ? [{ src: confirmacionEntrega.foto_comprobante, etiqueta: 'Comprobante', className: 'bg-emerald-600/80' }] : []),
    ];
    const entregaCompleta = confirmacionEntrega?.tipo_confirmacion === 'COMPLETA';

    const totalProductos = venta.detalles.reduce((s, d) => s + (Number(d.subtotal) || 0), 0);

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: `Venta ${venta.id}`, href: '#' },
            ]}
        >
            <Head title={`Venta ${venta.id}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="flex flex-wrap items-center gap-2">
                            Venta #{venta.id}
                            <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-xs font-normal text-muted-foreground">{venta.numero}</span>
                            <Chip className={uiEstado.className} icon={uiEstado.icon}>
                                {venta.estado_documento?.nombre || codigoEstado}
                            </Chip>
                            {logistica && (
                                <Chip
                                    icon={Truck}
                                    className="font-normal"
                                    style={{ backgroundColor: `${logistica.color}1a`, borderColor: `${logistica.color}66`, color: logistica.color }}
                                >
                                    {logistica.nombre}
                                </Chip>
                            )}
                        </span>
                    }
                    description={`Registrada el ${fechaHora(venta.created_at)} por ${venta.usuario?.name ?? '—'}`}
                    actions={
                        <>
                            <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => abrirImpresion('')}>
                                <Printer className="h-3.5 w-3.5" /> Imprimir
                            </Button>
                            {can('ventas.update') && !esAprobada && !anulada && (
                                <Button asChild size="sm" className="h-8 gap-1.5">
                                    <Link href={`/ventas/${venta.id}/edit`}>
                                        <Pencil className="h-3.5 w-3.5" /> Editar
                                    </Link>
                                </Button>
                            )}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="outline" size="sm" className="h-8 gap-1.5" aria-label="Más acciones">
                                        <MoreHorizontal className="h-3.5 w-3.5" /> Acciones
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-60 p-1">
                                    {venta.requiere_envio && venta.direccion_cliente && (
                                        <DropdownMenuItem className="h-8 text-sm" onClick={() => setShowMapaUbicacion(true)}>
                                            <MapPin className="h-3.5 w-3.5" /> Ver ubicación
                                        </DropdownMenuItem>
                                    )}
                                    {can('ventas.update') && esAprobada && (
                                        <DropdownMenuItem className="h-8 text-sm" onClick={() => setShowRegistrarConfirmacionModal(true)}>
                                            <PackagePlus className="h-3.5 w-3.5" /> Registrar confirmación
                                        </DropdownMenuItem>
                                    )}
                                    {confirmaciones.length > 0 && (
                                        <DropdownMenuItem className="h-8 text-sm" onClick={() => setShowConfirmacionesModal(true)}>
                                            <CheckCheck className="h-3.5 w-3.5" /> Ver confirmaciones
                                        </DropdownMenuItem>
                                    )}
                                    {venta.entregaConfirmacion && (
                                        <DropdownMenuItem className="h-8 text-sm" onClick={() => abrirImpresion('entrega')}>
                                            <FileText className="h-3.5 w-3.5" /> Reporte de entrega
                                        </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem className="h-8 text-sm" onClick={() => setShowActualizarEstadoModal(true)}>
                                        <Truck className="h-3.5 w-3.5" /> Actualizar estado logístico
                                    </DropdownMenuItem>
                                    {can('ventas.update') && esAprobada && (
                                        <>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem
                                                className="h-8 text-sm text-red-600 focus:bg-red-500/10 focus:text-red-600 dark:text-red-400"
                                                onClick={() => setAnularModal({ isOpen: true })}
                                                disabled={isAnulando}
                                            >
                                                <Ban className="h-3.5 w-3.5 text-current" /> {isAnulando ? 'Anulando…' : 'Anular venta'}
                                            </DropdownMenuItem>
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </>
                    }
                />

                {anulada && (
                    <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-700 dark:text-red-400">
                        <Ban className="h-4 w-4 shrink-0" /> Venta anulada: no suma en caja ni en reportes.
                    </div>
                )}

                <BentoGrid>
                    {/* Cliente */}
                    <BentoCard title="Cliente" icon={User} accent="cyan" className="md:col-span-2" bodyClassName="p-4">
                        <div className="flex items-start gap-3">
                            <button
                                type="button"
                                onClick={() => venta.cliente?.foto_perfil && setShowImagenModal(true)}
                                className={cn(
                                    'flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted',
                                    venta.cliente?.foto_perfil ? 'cursor-zoom-in hover:opacity-80' : 'cursor-default',
                                )}
                                title={venta.cliente?.foto_perfil ? 'Ver foto' : undefined}
                            >
                                {venta.cliente?.foto_perfil && typeof venta.cliente.foto_perfil === 'string' && imagenCargada ? (
                                    <img
                                        src={`/storage/${venta.cliente.foto_perfil}`}
                                        alt={venta.cliente.nombre}
                                        className="h-full w-full object-cover"
                                        onError={() => setImagenCargada(false)}
                                    />
                                ) : (
                                    <User className="h-5 w-5 text-muted-foreground" />
                                )}
                            </button>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold" title={venta.cliente?.nombre}>
                                    {venta.cliente?.nombre || 'Sin cliente'}
                                </p>
                                {venta.cliente?.nit && <p className="font-mono text-xs text-muted-foreground">NIT {venta.cliente.nit}</p>}
                                {venta.cliente?.telefono && (
                                    <a
                                        href={`https://wa.me/${venta.cliente.telefono.replace(/\D/g, '')}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title="Abrir en WhatsApp"
                                        className="mt-0.5 inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline dark:text-emerald-400"
                                    >
                                        <MessageCircle className="h-3 w-3" /> {venta.cliente.telefono}
                                    </a>
                                )}
                            </div>
                        </div>
                        {venta.direccion_cliente && (
                            <div className="mt-3 border-t pt-3 text-xs">
                                <p className="flex items-start gap-1.5">
                                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                    <span className="min-w-0">{venta.direccion_cliente.direccion || 'Sin dirección'}</span>
                                </p>
                                {venta.direccion_cliente.latitud && venta.direccion_cliente.longitud && (
                                    <button type="button" onClick={() => setShowMapaUbicacion(true)} className="mt-1 text-blue-600 hover:underline dark:text-blue-400">
                                        Ver en el mapa
                                    </button>
                                )}
                            </div>
                        )}
                    </BentoCard>

                    {/* Datos de la venta */}
                    <BentoCard title="Datos de la venta" icon={ClipboardList} accent="blue" className="md:col-span-2">
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                            <Dato etiqueta="Vendedor">{venta.usuario?.name || vacio}</Dato>
                            {venta.preventista && <Dato etiqueta="Preventista">{venta.preventista.name}</Dato>}
                            <Dato etiqueta="Fecha">{fechaCorta(venta.fecha || venta.created_at)}</Dato>
                            <Dato etiqueta="Tipo de pago">{venta.tipo_pago?.nombre || vacio}</Dato>
                            <Dato etiqueta="Entrega">{venta.requiere_envio ? 'Envío a domicilio' : 'Retiro en local'}</Dato>
                            {venta.proforma && (
                                <Dato etiqueta="Proforma">
                                    <Link href={`/proformas/${venta.proforma.id}`} className="font-mono text-blue-600 hover:underline dark:text-blue-400">
                                        #{venta.proforma.id}
                                    </Link>
                                </Dato>
                            )}
                            {venta.entrega && (
                                <Dato etiqueta="Entrega asignada">
                                    <Link href={`/logistica/entregas/${venta.entrega.id}`} className="font-mono text-blue-600 hover:underline dark:text-blue-400">
                                        #{venta.entrega.id}
                                    </Link>
                                </Dato>
                            )}
                            {venta.fecha_entrega_comprometida && (
                                <Dato etiqueta="Entrega comprometida">
                                    {fechaCorta(String(venta.fecha_entrega_comprometida))}
                                    {venta.hora_entrega_comprometida && <span className="text-muted-foreground"> · {venta.hora_entrega_comprometida.substring(0, 5)}</span>}
                                </Dato>
                            )}
                            {extra.canal_origen && <Dato etiqueta="Canal">{extra.canal_origen}</Dato>}
                        </dl>
                    </BentoCard>

                    {/* Resumen de pago */}
                    <BentoCard title="Resumen de pago" icon={Wallet} accent="emerald" className="md:col-span-2" bodyClassName="flex flex-col gap-1.5 p-4">
                        <FilaMonto etiqueta="Subtotal">{dinero(venta.subtotal)}</FilaMonto>
                        {Number(venta.descuento) > 0 && (
                            <FilaMonto etiqueta="Descuento">
                                <span className="text-red-600 dark:text-red-400">−{dinero(venta.descuento)}</span>
                            </FilaMonto>
                        )}
                        <div className="mt-1 flex items-baseline justify-between border-t pt-2">
                            <span className="text-sm font-medium">Total</span>
                            <span className={cn('font-mono text-xl font-semibold tabular-nums', anulada ? 'text-muted-foreground line-through' : 'text-emerald-700 dark:text-emerald-400')}>
                                {dinero(venta.total)}
                            </span>
                        </div>

                        {venta.detalles_pago_venta && venta.detalles_pago_venta.length > 0 && (
                            <div className="mt-1 space-y-1 border-t pt-2">
                                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Pagos</p>
                                {venta.detalles_pago_venta.map((d) => (
                                    <FilaMonto key={d.id} etiqueta={d.tipo_pago?.nombre || '—'}>
                                        {dinero(d.monto)}
                                    </FilaMonto>
                                ))}
                            </div>
                        )}

                        {montoPagado > 0 && <FilaMonto etiqueta="Monto pagado">{dinero(montoPagado)}</FilaMonto>}
                        {cambio > 0.01 && (
                            <FilaMonto etiqueta="Cambio (efectivo)">
                                <span className="text-amber-700 dark:text-amber-400">{dinero(cambio)}</span>
                            </FilaMonto>
                        )}
                        {/* Transferencia: efectivo que pasa por caja, no suma al total */}
                        {transferencia > 0 && (
                            <div className="flex items-baseline justify-between gap-3 rounded-md border border-blue-500/20 bg-blue-500/5 px-2 py-1 text-xs text-blue-700 dark:text-blue-300">
                                <span>{extra.transferencia_tipo === 'SALIDA' ? 'Transferencia: sale de caja' : 'Transferencia: entra a caja'}</span>
                                <span className="font-mono font-semibold tabular-nums">
                                    {extra.transferencia_tipo === 'SALIDA' ? '−' : '+'}
                                    {dinero(transferencia)}
                                </span>
                            </div>
                        )}

                        {/* Cuenta por cobrar (venta a crédito) */}
                        {cxc && (
                            <div className="mt-1 rounded-md border border-blue-500/25 bg-blue-500/5 p-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1.5 text-xs font-medium">
                                        <CreditCard className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" /> Cuenta por cobrar
                                    </span>
                                    {(() => {
                                        const e = ESTADO_CXC[cxc.estado?.toUpperCase()] ?? ESTADO_CXC.PENDIENTE;
                                        return <Chip className={e.className}>{e.label}</Chip>;
                                    })()}
                                </div>
                                <div className="mt-1.5 space-y-0.5">
                                    <FilaMonto etiqueta="Saldo" className="text-xs">
                                        <span className={cn('font-semibold', Number(cxc.saldo_pendiente) > 0 ? 'text-blue-700 dark:text-blue-400' : 'text-emerald-700 dark:text-emerald-400')}>
                                            {dinero(cxc.saldo_pendiente)}
                                        </span>
                                        <span className="text-muted-foreground"> / {dinero(cxc.monto_original)}</span>
                                    </FilaMonto>
                                    {cxc.fecha_vencimiento && (
                                        <FilaMonto etiqueta="Vence" className="text-xs">
                                            <span className={cn('font-sans', (cxc.dias_vencido ?? 0) > 0 && 'font-semibold text-red-600 dark:text-red-400')}>
                                                {fechaCorta(cxc.fecha_vencimiento)}
                                                {(cxc.dias_vencido ?? 0) > 0 && ` · ${cxc.dias_vencido} d vencida`}
                                            </span>
                                        </FilaMonto>
                                    )}
                                </div>
                                <Link href={`/ventas/cuentas-por-cobrar/${cxc.id}/show`} className="mt-1.5 inline-block text-xs text-blue-600 hover:underline dark:text-blue-400">
                                    Ver cuenta y cobros →
                                </Link>
                            </div>
                        )}
                    </BentoCard>

                    {/* Observaciones */}
                    {venta.observaciones && (
                        <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm md:col-span-6">
                            <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <div className="min-w-0">
                                <p className="text-[11px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">Observaciones</p>
                                <p className="break-words whitespace-pre-wrap">{venta.observaciones}</p>
                            </div>
                        </div>
                    )}

                    {/* Productos */}
                    <BentoCard title="Productos" icon={Package} accent="violet" aside={<CountPill>{venta.detalles.length}</CountPill>} bodyClassName="p-0">
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="border-b">
                                    <tr>
                                        <th className={cn(th, 'w-12')}>
                                            <span className="sr-only">Imagen</span>
                                        </th>
                                        <th className={th}>Producto</th>
                                        <th className={th}>Código</th>
                                        <th className={th}>Marca</th>
                                        <th className={th}>Unidad</th>
                                        <th className={cn(th, 'bg-violet-500/10 text-right text-violet-700 dark:text-violet-300')}>Cant.</th>
                                        <th className={cn(th, 'bg-violet-500/10 text-right text-violet-700 dark:text-violet-300')}>P. unit.</th>
                                        <th className={cn(th, 'bg-violet-500/10 text-right text-violet-700 dark:text-violet-300')}>Subtotal</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y tabular-nums">
                                    {venta.detalles.map((detalle) => {
                                        const producto = detalle.producto as unknown as ProductoExtra & { nombre: string };
                                        const extraDet = detalle as unknown as DetalleExtra;
                                        const esCombo = producto?.es_combo === true;
                                        const comboItems = producto?.combo_items || [];
                                        const imagenes = producto?.imagenes || [];
                                        const imagen = imagenes.find((img) => img.es_principal) || imagenes[0];
                                        return (
                                            <FragmentoDetalle key={detalle.id}>
                                                <tr className="hover:bg-muted/40">
                                                    <td className="px-3 py-1.5">
                                                        <Miniatura src={imagen?.url} alt={producto?.nombre} />
                                                    </td>
                                                    <td className="px-3 py-1.5">
                                                        <div className="flex items-center gap-1.5 font-medium">
                                                            {producto?.nombre}
                                                            {esCombo && <Chip className="border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300">Combo</Chip>}
                                                        </div>
                                                        <div className="text-[11px] text-muted-foreground">
                                                            <span className="font-mono">#{detalle.producto_id}</span>
                                                            {extraDet.tipo_precio_nombre && ` · ${extraDet.tipo_precio_nombre}`}
                                                            {extraDet.almacen?.nombre && ` · desde ${extraDet.almacen.nombre}`}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-xs">{producto?.sku || vacio}</td>
                                                    <td className="px-3 py-1.5 text-xs">{producto?.marca?.nombre || vacio}</td>
                                                    <td className="px-3 py-1.5 text-xs">{producto?.unidad?.nombre || vacio}</td>
                                                    <td className="bg-violet-500/5 px-3 py-1.5 text-right font-mono">{cantidadTxt(detalle.cantidad)}</td>
                                                    <td className="bg-violet-500/5 px-3 py-1.5 text-right font-mono whitespace-nowrap">{dinero(detalle.precio_unitario)}</td>
                                                    <td className="bg-violet-500/5 px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap">{dinero(detalle.subtotal)}</td>
                                                </tr>

                                                {/* Componentes del combo */}
                                                {esCombo &&
                                                    comboItems.map((item, idx) => {
                                                        const cantidadTotal = (item.cantidad || 0) * (Number(detalle.cantidad) || 1);
                                                        // Si precio_unitario es 0 o falta, se usa el precio de venta del producto
                                                        const precioUnitario = item.precio_unitario && item.precio_unitario > 0 ? item.precio_unitario : item.producto?.precio_venta || 0;
                                                        const imgs = item.producto?.imagenes || [];
                                                        const img = imgs.find((i) => i.es_principal) || imgs[0];
                                                        return (
                                                            <tr key={`${detalle.id}-item-${idx}`} className="bg-muted/30 text-xs text-muted-foreground">
                                                                <td className="px-3 py-1 pl-5">
                                                                    <Miniatura src={img?.url} alt={item.producto?.nombre} pequena />
                                                                </td>
                                                                <td className="px-3 py-1">
                                                                    <span className="mr-1 text-muted-foreground/60">└</span>
                                                                    <span className="text-foreground">{item.producto?.nombre ?? `Producto #${item.producto_id}`}</span>
                                                                </td>
                                                                <td className="px-3 py-1 font-mono">{item.producto?.sku || '—'}</td>
                                                                <td colSpan={2} />
                                                                <td className="px-3 py-1 text-right font-mono">{cantidadTxt(cantidadTotal)}</td>
                                                                <td className="px-3 py-1 text-right font-mono whitespace-nowrap">{dinero(precioUnitario)}</td>
                                                                <td className="px-3 py-1 text-right font-mono whitespace-nowrap">{dinero(cantidadTotal * precioUnitario)}</td>
                                                            </tr>
                                                        );
                                                    })}
                                            </FragmentoDetalle>
                                        );
                                    })}
                                </tbody>
                                <tfoot className="border-t">
                                    <tr>
                                        <td colSpan={7} className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase">
                                            Total productos
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono font-semibold whitespace-nowrap text-emerald-700 tabular-nums dark:text-emerald-400">
                                            {dinero(totalProductos)}
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </BentoCard>

                    {/* Confirmación de entrega */}
                    {confirmacionEntrega && (
                        <BentoCard
                            title="Confirmación de entrega"
                            icon={CheckCheck}
                            accent="orange"
                            aside={
                                <>
                                    {confirmacionEntrega.tipo_confirmacion && (
                                        <Chip
                                            className={
                                                entregaCompleta
                                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                                    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                            }
                                        >
                                            {confirmacionEntrega.tipo_confirmacion}
                                        </Chip>
                                    )}
                                    {confirmaciones.length > 1 && (
                                        <button type="button" onClick={() => setShowConfirmacionesModal(true)} className="text-xs text-blue-600 hover:underline dark:text-blue-400">
                                            Ver las {confirmaciones.length}
                                        </button>
                                    )}
                                </>
                            }
                        >
                            <div className="space-y-4">
                                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
                                    <Dato etiqueta="Confirmado por">{confirmacionEntrega.confirmado_por?.name || vacio}</Dato>
                                    <Dato etiqueta="Registrada">{fechaHora(confirmacionEntrega.confirmado_en)}</Dato>
                                    {confirmacionEntrega.total_dinero_recibido != null && Number(confirmacionEntrega.total_dinero_recibido) > 0 && (
                                        <Dato etiqueta="Dinero recibido">
                                            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{dinero(confirmacionEntrega.total_dinero_recibido)}</span>
                                        </Dato>
                                    )}
                                    {confirmacionEntrega.monto_pendiente != null && Number(confirmacionEntrega.monto_pendiente) > 0 && (
                                        <Dato etiqueta="Saldo pendiente en entrega">
                                            <span className="font-mono font-semibold text-orange-700 dark:text-orange-400">{dinero(confirmacionEntrega.monto_pendiente)}</span>
                                        </Dato>
                                    )}
                                </dl>

                                {pagosEntrega.length > 0 && (
                                    <div>
                                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                            <Receipt className="h-3.5 w-3.5" /> Desglose de pagos
                                        </p>
                                        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                                            {pagosEntrega.map((p, i) => (
                                                <div key={i} className="flex items-center justify-between rounded-md border bg-muted/30 px-2.5 py-1.5 text-sm">
                                                    <span className="text-muted-foreground">{p.tipo_pago_nombre || 'Desconocido'}</span>
                                                    <span className="font-mono font-semibold tabular-nums">{dinero(p.monto)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {devueltos.length > 0 && (
                                    <div>
                                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-orange-700 dark:text-orange-400">
                                            <RotateCcw className="h-3.5 w-3.5" /> Productos devueltos ({devueltos.length})
                                        </p>
                                        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                                            {devueltos.map((p, i) => (
                                                <div key={i} className="flex items-center justify-between gap-2 rounded-md border border-orange-500/25 bg-orange-500/5 px-2.5 py-1.5">
                                                    <div className="min-w-0">
                                                        <p className="truncate text-sm font-medium">{p.producto_nombre || 'Producto desconocido'}</p>
                                                        <p className="text-[11px] text-muted-foreground">Cantidad: {cantidadTxt(p.cantidad)}</p>
                                                    </div>
                                                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">{dinero(p.subtotal)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {evidencias.length > 0 && (
                                    <div>
                                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                            <Camera className="h-3.5 w-3.5" /> Evidencia ({evidencias.length})
                                        </p>
                                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                                            {evidencias.map((ev, i) => (
                                                <button
                                                    key={`${ev.etiqueta}-${i}`}
                                                    type="button"
                                                    onClick={() => window.open(ev.src, '_blank')}
                                                    className="group relative overflow-hidden rounded-md border bg-muted"
                                                    title={`Abrir ${ev.etiqueta.toLowerCase()}`}
                                                >
                                                    <img src={ev.src} alt={ev.etiqueta} className="h-28 w-full object-cover transition-transform group-hover:scale-105" />
                                                    <span className={cn('absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-white', ev.className)}>{ev.etiqueta}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {confirmacionEntrega.observaciones_logistica && (
                                    <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                                        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Observaciones</p>
                                        <p className="whitespace-pre-wrap">{confirmacionEntrega.observaciones_logistica}</p>
                                    </div>
                                )}
                            </div>
                        </BentoCard>
                    )}
                </BentoGrid>
            </div>

            {/* Modal de anulación */}
            <AnularVentaModal
                isOpen={anularModal.isOpen}
                onClose={() => setAnularModal({ isOpen: false })}
                ventaNumero={venta.numero}
                onConfirm={handleAnularVenta}
                isLoading={isAnulando}
            />

            {/* Modal de exportación/impresión */}
            <OutputSelectionModal
                isOpen={outputModal}
                onClose={() => {
                    setOutputModal(false);
                    setModoReporte('');
                }}
                documentoId={venta.id}
                tipoDocumento="venta"
                documentoInfo={{
                    numero: venta.numero,
                    fecha: venta.fecha ? new Date(venta.fecha).toLocaleDateString('es-ES') : undefined,
                    monto: venta.total,
                }}
                modoReporte={modoReporte}
            />

            {/* Mapa con la ubicación de entrega */}
            <UbicacionesMultiplesModal
                isOpen={showMapaUbicacion}
                onClose={() => setShowMapaUbicacion(false)}
                ubicaciones={
                    venta.direccion_cliente?.latitud && venta.direccion_cliente?.longitud
                        ? [
                              {
                                  id: venta.direccion_cliente.id,
                                  venta_id: venta.id,
                                  venta_numero: venta.numero,
                                  cliente_nombre: venta.cliente?.nombre || 'Cliente desconocido',
                                  cliente_telefono: venta.cliente?.telefono,
                                  cliente_foto: venta.cliente?.foto_perfil ? `/storage/${venta.cliente.foto_perfil}` : undefined,
                                  direccion: venta.direccion_cliente.direccion || 'Sin dirección',
                                  observaciones: venta.direccion_cliente.observaciones,
                                  latitud: venta.direccion_cliente.latitud,
                                  longitud: venta.direccion_cliente.longitud,
                                  estado: venta.estado_documento?.nombre,
                                  tipo_entrega: venta.confirmacion_entrega?.tipo_entrega || 'COMPLETA',
                                  confirmacion_entrega: venta.confirmacion_entrega
                                      ? {
                                            tipo_confirmacion: venta.confirmacion_entrega.tipo_confirmacion,
                                            total_dinero_recibido: venta.confirmacion_entrega.total_dinero_recibido,
                                            monto_pendiente: venta.confirmacion_entrega.monto_pendiente,
                                            confirmado_en: venta.confirmacion_entrega.confirmado_en,
                                        }
                                      : undefined,
                              },
                          ]
                        : []
                }
                titulo={`Ubicación de Entrega - Venta ${venta.numero}`}
            />

            {/* Confirmaciones de entrega (ver todas) */}
            <ConfirmacionesModal
                open={showConfirmacionesModal}
                onOpenChange={setShowConfirmacionesModal}
                confirmaciones={venta.confirmaciones}
                venta={venta}
                onConfirmacionDeleted={() => window.location.reload()}
            />

            {/* Registrar confirmación de entrega */}
            <RegistrarConfirmacionModal
                isOpen={showRegistrarConfirmacionModal}
                ventaId={venta.id}
                ventaNumero={venta.numero}
                entregaId={venta.entrega?.id}
                politicaPago={venta.tipo_pago?.codigo || ''}
                detalles={venta.detalles}
                onClose={() => setShowRegistrarConfirmacionModal(false)}
                onSuccess={() => {
                    // Recargar la página para mostrar la nueva confirmación
                    setTimeout(() => window.location.reload(), 500);
                }}
            />

            {/* Foto del cliente ampliada */}
            <Dialog open={showImagenModal} onOpenChange={setShowImagenModal}>
                <DialogContent className="h-screen w-screen max-w-full rounded-none border-0 p-0 [&>button]:hidden">
                    <DialogTitle className="sr-only">Foto de {venta.cliente?.nombre}</DialogTitle>
                    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black">
                        {venta.cliente?.foto_perfil && (
                            <img src={`/storage/${venta.cliente.foto_perfil}`} alt={venta.cliente.nombre} className="max-h-full max-w-full object-contain" />
                        )}
                        <div className="absolute top-4 right-4 left-4 flex items-center justify-between">
                            <div className="rounded-md bg-black/70 px-3 py-2 text-white">
                                <p className="text-sm font-semibold">{venta.cliente?.nombre}</p>
                                {venta.cliente?.telefono && <p className="text-xs opacity-90">{venta.cliente.telefono}</p>}
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowImagenModal(false)}
                                className="rounded-full bg-black/70 p-2 text-white transition-colors hover:bg-black"
                                title="Cerrar"
                                aria-label="Cerrar"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Actualizar estado logístico */}
            <ActualizarEstadoLogisticoModal
                isOpen={showActualizarEstadoModal}
                onClose={() => setShowActualizarEstadoModal(false)}
                venta={venta}
                onSuccess={() => {
                    setShowActualizarEstadoModal(false);
                    setTimeout(() => window.location.reload(), 500);
                }}
            />
        </AppLayout>
    );
}

/** Agrupa la fila del producto y las de sus componentes (combo) sin agregar nodos al DOM. */
function FragmentoDetalle({ children }: { children: ReactNode }) {
    return <>{children}</>;
}

/** Miniatura del producto; clic abre la imagen en otra pestaña. */
function Miniatura({ src, alt, pequena }: { src?: string; alt?: string; pequena?: boolean }) {
    const tam = pequena ? 'h-7 w-7' : 'h-9 w-9';
    if (!src) {
        return (
            <span className={cn('flex items-center justify-center rounded-md border bg-muted text-muted-foreground', tam)}>
                <ImageIcon className="h-3.5 w-3.5" />
            </span>
        );
    }
    return (
        <button type="button" onClick={() => window.open(src, '_blank')} className={cn('block overflow-hidden rounded-md border bg-muted hover:opacity-80', tam)} title="Ver imagen">
            <img src={src} alt={alt} className="h-full w-full object-cover" />
        </button>
    );
}
