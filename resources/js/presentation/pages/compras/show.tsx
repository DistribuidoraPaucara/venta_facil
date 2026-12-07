/**
 * Detalle de una compra (solo lectura): datos, resumen de pago, cuenta por pagar y productos.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui), con los mismos acentos que Nueva compra:
 * azul = datos, esmeralda = pago, violeta = productos.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Head, Link, usePage } from '@inertiajs/react';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { useAuth } from '@/application/hooks/use-auth';
import { BentoCard, BentoGrid, CountPill, PageHeader } from '@/presentation/components/bento/bento-ui';
import { ESTADO_COMPRA_UI, EstadoCompraChip } from '@/presentation/components/compras/estado-compra';
import { Button } from '@/presentation/components/ui/button';
import { PrintableContent } from '@/presentation/components/Export/PrintableContent';
import {
    AlertTriangle,
    Ban,
    Barcode,
    CheckCircle2,
    Clock,
    Copy,
    CreditCard,
    ExternalLink,
    FileText,
    Loader2,
    Package,
    PackageOpen,
    Pencil,
    Printer,
    Wallet,
} from 'lucide-react';
import { duplicarCompra } from '@/presentation/components/compras/duplicar-compra';
import { toast } from 'react-toastify';
import AnularCompraModal from '@/presentation/components/compras/AnularCompraModal';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';

// Importar tipos del domain
import type { Compra, DetalleCompra } from '@/domain/entities/compras';

interface PageProps extends InertiaPageProps {
    compra: Compra;
}

// ✅ NUEVO 2026-03-24: Formateador de números que muestra decimales solo cuando existen
const formatDecimal = (value: number | string | null | undefined): string => {
    if (value === null || value === undefined) return '0';

    const num = typeof value === 'string' ? parseFloat(value) : value;
    if (isNaN(num)) return '0';

    // Convertir a string con suficientes decimales
    const str = num.toString();

    // Si es un número entero o no tiene decimales significativos
    if (!str.includes('.') || /\.0+$/.test(str)) {
        return Math.round(num).toString();
    }

    // Si tiene decimales, eliminar ceros al final
    return parseFloat(num.toFixed(10)).toString();
};

// ✅ NUEVO 2026-03-24: Formateador de moneda inteligente (sin decimales innecesarios)
const formatCurrencySmartDecimal = (value: number | string | null | undefined, symbol: string = '$'): string => {
    if (value === null || value === undefined) return symbol + '0';

    const num = typeof value === 'string' ? parseFloat(value) : value;
    if (isNaN(num)) return symbol + '0';

    // Formatear el número quitando decimales innecesarios
    const formatted = formatDecimal(num);

    // Formatear como número con separadores de miles
    const parts = formatted.split('.');
    const intPart = parts[0];
    const decPart = parts[1];

    const formattedInt = parseFloat(intPart).toLocaleString('es-ES');

    if (decPart) {
        return symbol + formattedInt + ',' + decPart;
    }

    return symbol + formattedInt;
};

/**
 * Fecha en hora LOCAL. Una fecha sola ('2026-12-29', como el vencimiento) new Date() la toma como medianoche
 * UTC y en Bolivia (UTC−4) se mostraba el día anterior: se arma con año/mes/día locales. Si trae hora
 * ('2026-10-21T04:00:00Z'), new Date() ya la convierte bien a la hora local.
 */
const fechaLocal = (valor?: string | null): Date | null => {
    if (!valor) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(valor);
};

const formatearFecha = (valor?: string | null, opciones: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' }) => {
    const fecha = fechaLocal(valor);
    return fecha ? fecha.toLocaleDateString('es-ES', opciones) : '-';
};

// Días desde hoy hasta la fecha (negativo = ya pasó)
const diasHasta = (valor?: string | null): number | null => {
    const fecha = fechaLocal(valor);
    if (!fecha) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((fecha.getTime() - hoy.getTime()) / 86_400_000);
};

/** Dato compacto: etiqueta xs + valor. */
function Dato({ etiqueta, className, children }: { etiqueta: string; className?: string; children: ReactNode }) {
    return (
        <div className={cn('min-w-0', className)}>
            <dt className="text-xs font-medium text-muted-foreground">{etiqueta}</dt>
            <dd className="mt-0.5 truncate text-sm">{children}</dd>
        </div>
    );
}

/** Fila clave/valor del resumen. */
function Fila({ etiqueta, children, className }: { etiqueta: ReactNode; children: ReactNode; className?: string }) {
    return (
        <div className={cn('flex items-baseline justify-between gap-3', className)}>
            <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
            <dd className="font-mono text-sm tabular-nums">{children}</dd>
        </div>
    );
}

const vacio = <span className="text-muted-foreground">—</span>;

// Encabezados de tabla: neutros, y con tinte por grupo (importes = violeta, lote/vencimiento = ámbar) como en Nueva compra
const th = 'h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
const thImporte = 'bg-violet-500/10 text-violet-700 dark:text-violet-300';
const thLote = 'bg-amber-500/10 text-amber-700 dark:text-amber-300';

export default function CompraShow() {
    const { props } = usePage<PageProps>();
    const { can } = useAuth();
    const compra = props.compra;
    const printableRef = useRef<HTMLDivElement>(null);
    const [mostrarModalAnular, setMostrarModalAnular] = useState(false);
    const [isAnulando, setIsAnulando] = useState(false);
    const [outputModal, setOutputModal] = useState(false);
    const [duplicando, setDuplicando] = useState(false);

    const simbolo = compra.moneda?.simbolo || 'Bs';
    const dinero = (valor: number | string | null | undefined) => formatCurrencySmartDecimal(valor, `${simbolo} `);
    const detalles: DetalleCompra[] = compra.detalles || [];
    const codigoEstado = compra.estado_documento?.codigo;

    // Verificar si la compra está APROBADA
    const esAprobada = codigoEstado === 'APROBADO';
    const esBorrador = codigoEstado === 'BORRADOR';
    // Editable solo en BORRADOR o PENDIENTE (el backend rechaza editar facturadas, anuladas y canceladas)
    const puedeEditar = can('compras.update') && !esAprobada && !['FACTURADO', 'ANULADO', 'CANCELADO'].includes(codigoEstado ?? '');

    const descuentoLineas = detalles.reduce((sum, d) => sum + (Number(d.descuento) || 0), 0);

    // Cuenta por pagar (si la compra es a crédito y está aprobada)
    const cuenta = compra.cuenta_por_pagar ?? null;
    const pagadoCuenta = cuenta ? Number(cuenta.monto_original) - Number(cuenta.saldo_pendiente) : 0;
    const diasVencimiento = cuenta ? diasHasta(String(cuenta.fecha_vencimiento).slice(0, 10)) : null;
    const vencida = !!cuenta && cuenta.estado !== 'PAGADO' && diasVencimiento !== null && diasVencimiento < 0;

    // Qué le falta a un borrador para poder aprobarse
    const sinPrecio = detalles.filter((d) => Number(d.precio_unitario) <= 0).length;
    const pendientesBorrador = [
        !compra.proveedor ? 'elegir el proveedor' : null,
        sinPrecio > 0 ? `completar ${sinPrecio} precio(s)` : null,
        detalles.length === 0 ? 'agregar productos' : null,
    ].filter(Boolean) as string[];

    const handleAnularCompra = async (motivo?: string) => {
        setIsAnulando(true);
        try {
            const response = await fetch(`/compras/${compra.id}/anular`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({ motivo }),
            });

            const data = await response.json();

            if (!response.ok) {
                toast.error(data.message || 'Error al anular la compra');
                return;
            }

            toast.success('Compra anulada exitosamente');
            setMostrarModalAnular(false);

            // Recargar la página
            setTimeout(() => window.location.reload(), 1000);
        } catch (error) {
            console.error('Error al anular compra:', error);
            toast.error('Error al anular la compra');
        } finally {
            setIsAnulando(false);
        }
    };

    const creada = compra.created_at
        ? new Date(compra.created_at).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        : null;

    return (
        <AppLayout breadcrumbs={[
            { title: 'Compras', href: '/compras' },
            { title: `Compra #${compra.id}`, href: '#' }
        ]}>
            <Head title={`Compra #${compra.id}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="flex flex-wrap items-center gap-2">
                            Compra #{compra.id}
                            <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">{compra.numero}</span>
                            <EstadoCompraChip codigo={codigoEstado} nombre={compra.estado_documento?.nombre ?? 'Sin estado'} />
                        </span>
                    }
                    description={
                        <>
                            {creada ? `Creada el ${creada}` : 'Fecha de creación no disponible'}
                            {compra.usuario?.name ? ` por ${compra.usuario.name}` : ''}
                        </>
                    }
                    actions={
                        <>
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setOutputModal(true)} title="Exportar o imprimir el documento">
                                <Printer className="h-3.5 w-3.5" /> Imprimir / Exportar
                            </Button>

                            {/* Duplicar: compra nueva en borrador con los mismos productos, cantidades y precios */}
                            {can('compras.store') && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5"
                                    disabled={duplicando}
                                    title="Crear una compra nueva en borrador con los mismos productos, cantidades y precios"
                                    onClick={() => {
                                        setDuplicando(true);
                                        duplicarCompra(compra.id, () => setDuplicando(false));
                                    }}
                                >
                                    {duplicando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
                                    {duplicando ? 'Duplicando…' : 'Duplicar'}
                                </Button>
                            )}

                            {/* Anular: solo si está aprobada (revierte stock y cuenta por pagar) */}
                            {can('compras.update') && esAprobada && (
                                <Button type="button" variant="destructive" size="sm" className="h-8 gap-1.5" disabled={isAnulando} onClick={() => setMostrarModalAnular(true)}>
                                    {isAnulando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                                    {isAnulando ? 'Anulando…' : 'Anular'}
                                </Button>
                            )}

                            {/* Editar: mientras no esté aprobada ni anulada */}
                            {puedeEditar && (
                                <Button asChild size="sm" className="h-8 gap-1.5">
                                    <Link href={`/compras/${compra.id}/edit`}>
                                        <Pencil className="h-3.5 w-3.5" /> Editar
                                    </Link>
                                </Button>
                            )}
                        </>
                    }
                />

                {/* Aviso de borrador: qué falta para aprobarla (no mueve stock hasta aprobarse) */}
                {esBorrador && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-900/60 dark:bg-amber-950/30">
                        <div className="flex items-start gap-2 text-sm text-amber-900 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <p>
                                <span className="font-medium">Borrador: todavía no entró stock ni se registró el pago.</span>{' '}
                                <span className="text-amber-800 dark:text-amber-300">
                                    {pendientesBorrador.length > 0 ? `Antes de aprobarla falta ${pendientesBorrador.join(', ')}.` : 'Está lista para aprobarse.'}
                                </span>
                            </p>
                        </div>
                        {puedeEditar && (
                            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 border-amber-300 bg-transparent text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-900/40">
                                <Link href={`/compras/${compra.id}/edit`}>
                                    <Pencil className="h-3.5 w-3.5" />
                                    {pendientesBorrador.length > 0 ? 'Completar y aprobar' : 'Revisar y aprobar'}
                                </Link>
                            </Button>
                        )}
                    </div>
                )}

                <BentoGrid>
                    {/* Datos de la compra */}
                    <BentoCard title="Datos de la compra" icon={FileText} accent="blue" className="md:col-span-4">
                        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
                            <Dato etiqueta="Fecha de compra">{formatearFecha(compra.fecha, { year: 'numeric', month: 'long', day: 'numeric' })}</Dato>

                            <Dato etiqueta="Proveedor">
                                {compra.proveedor ? (
                                    // Abre la edición del proveedor en otra pestaña
                                    <a
                                        href={`/proveedores/${compra.proveedor.id}/edit`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title="Editar proveedor en otra pestaña"
                                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                        {compra.proveedor.nombre}
                                        <ExternalLink className="h-3 w-3" />
                                    </a>
                                ) : (
                                    <span className="font-medium text-amber-700 dark:text-amber-400">Sin proveedor</span>
                                )}
                            </Dato>

                            <Dato etiqueta="Almacén de destino">{compra.almacen?.nombre ?? vacio}</Dato>

                            <Dato etiqueta="Tipo de pago">
                                {compra.tipo_pago?.nombre ?? <span className="text-muted-foreground">Sin tipo de pago</span>}
                                <span className="text-muted-foreground"> · {compra.moneda?.nombre ?? simbolo}</span>
                            </Dato>

                            <Dato etiqueta="N° de factura o recibo">
                                {compra.numero_factura ? (
                                    <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-xs">{compra.numero_factura}</span>
                                ) : (
                                    <span className="text-muted-foreground">Sin factura</span>
                                )}
                            </Dato>

                            <Dato etiqueta="Registrado por">{compra.usuario?.name || <span className="text-muted-foreground">No especificado</span>}</Dato>

                            {compra.observaciones && (
                                <div className="sm:col-span-2 xl:col-span-3">
                                    <dt className="text-xs font-medium text-muted-foreground">Observaciones</dt>
                                    <dd className="mt-1 whitespace-pre-line rounded-md border bg-muted/30 px-3 py-2 text-sm">{compra.observaciones}</dd>
                                </div>
                            )}
                        </dl>
                    </BentoCard>

                    {/* Resumen de pago */}
                    <BentoCard title="Resumen de pago" icon={Wallet} accent="emerald" className="md:col-span-2">
                        <dl className="space-y-1.5">
                            <Fila etiqueta="Productos">{detalles.length}</Fila>
                            {/* Suma de descuentos por producto (ya restados del subtotal) */}
                            {descuentoLineas > 0 && (
                                <>
                                    <Fila etiqueta="Importe bruto">{dinero(Number(compra.subtotal) + descuentoLineas)}</Fila>
                                    <Fila etiqueta="Desc. por productos">
                                        <span className="text-emerald-700 dark:text-emerald-400">−{dinero(descuentoLineas)}</span>
                                    </Fila>
                                </>
                            )}
                            <Fila etiqueta="Subtotal">{dinero(compra.subtotal)}</Fila>
                            {Number(compra.descuento) > 0 && (
                                <Fila etiqueta="Descuento general">
                                    <span className="text-emerald-700 dark:text-emerald-400">−{dinero(compra.descuento)}</span>
                                </Fila>
                            )}
                            {Number(compra.impuesto) > 0 && <Fila etiqueta="Impuesto">+{dinero(compra.impuesto)}</Fila>}

                            <div className="!mt-3 flex items-baseline justify-between gap-3 rounded-md bg-emerald-500/10 px-3 py-2">
                                <dt className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">Total</dt>
                                <dd className="font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{dinero(compra.total)}</dd>
                            </div>

                            {sinPrecio > 0 && (
                                <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                                    <AlertTriangle className="h-3.5 w-3.5" /> {sinPrecio} producto(s) sin precio: el total todavía no es el real.
                                </p>
                            )}

                            {/* Desglose del pago al contado: efectivo y transferencia/QR */}
                            {(compra.pagos_desglose?.length ?? 0) > 0 && (
                                <div className="!mt-3 space-y-1.5 border-t pt-3">
                                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Pagado</p>
                                    {compra.pagos_desglose!.map((pago) => (
                                        <Fila key={String(pago.tipo_pago_id)} etiqueta={pago.codigo === 'EFECTIVO' ? 'Efectivo' : pago.codigo === 'TRANSFERENCIA/QR' ? 'Transferencia/QR' : 'Otro'}>
                                            {dinero(pago.monto)}
                                        </Fila>
                                    ))}
                                </div>
                            )}

                            {/* Cuenta por pagar (compra a crédito aprobada) */}
                            {cuenta && (
                                <div className="!mt-3 space-y-1.5 rounded-md border border-amber-200 bg-amber-500/5 p-3 dark:border-amber-900/60">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                            <CreditCard className="h-3.5 w-3.5" /> Cuenta por pagar
                                        </span>
                                        <span
                                            className={cn(
                                                'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
                                                cuenta.estado === 'PAGADO'
                                                    ? ESTADO_COMPRA_UI.APROBADO.className
                                                    : vencida
                                                      ? ESTADO_COMPRA_UI.ANULADO.className
                                                      : ESTADO_COMPRA_UI.PENDIENTE.className,
                                            )}
                                        >
                                            {cuenta.estado === 'PAGADO' ? <CheckCircle2 className="h-3 w-3" /> : vencida ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                                            {cuenta.estado === 'PAGADO' ? 'Pagada' : vencida ? 'Vencida' : cuenta.estado === 'PARCIAL' ? 'Pago parcial' : 'Pendiente'}
                                        </span>
                                    </div>
                                    <Fila etiqueta="Pagado">{dinero(pagadoCuenta)}</Fila>
                                    <Fila etiqueta={<span className="font-medium text-foreground">Saldo</span>}>
                                        <span className="font-semibold">{dinero(cuenta.saldo_pendiente)}</span>
                                    </Fila>
                                    <div className="flex items-baseline justify-between gap-3">
                                        <dt className="text-xs text-muted-foreground">Vence</dt>
                                        <dd className={cn('text-right text-sm', vencida && 'font-medium text-red-600 dark:text-red-400')}>
                                            {formatearFecha(cuenta.fecha_vencimiento)}
                                            {diasVencimiento !== null && cuenta.estado !== 'PAGADO' && (
                                                <span className="ml-1 text-xs">
                                                    ({diasVencimiento < 0 ? `hace ${Math.abs(diasVencimiento)} día(s)` : diasVencimiento === 0 ? 'hoy' : `en ${diasVencimiento} día(s)`})
                                                </span>
                                            )}
                                        </dd>
                                    </div>
                                    <Link
                                        href={`/compras/cuentas-por-pagar/${cuenta.id}/show`}
                                        className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                        {cuenta.estado === 'PAGADO' ? 'Ver pagos' : 'Registrar pago / ver pagos'}
                                        <ExternalLink className="h-3 w-3" />
                                    </Link>
                                </div>
                            )}

                            {/* A crédito pero todavía sin aprobar: avisar cuándo se crea la cuenta */}
                            {!cuenta && compra.tipo_pago?.es_credito && !esAprobada && (
                                <p className="!mt-3 text-xs text-amber-700 dark:text-amber-400">
                                    Compra a crédito: la cuenta por pagar se crea al aprobarla
                                    {compra.fecha_vencimiento_credito ? ` (vencerá el ${formatearFecha(compra.fecha_vencimiento_credito)})` : ''}.
                                </p>
                            )}
                        </dl>
                    </BentoCard>

                    {/* Productos */}
                    <BentoCard title="Productos" icon={Package} accent="violet" aside={<CountPill>{detalles.length}</CountPill>} bodyClassName="p-0">
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="border-b">
                                    <tr>
                                        <th className={cn(th, 'text-left')}>ID</th>
                                        <th className={cn(th, 'text-left')}>Producto</th>
                                        <th className={cn(th, 'text-right')}>Cantidad</th>
                                        <th className={cn(th, thImporte, 'text-right')}>Precio unit.</th>
                                        <th className={cn(th, thImporte, 'text-right')}>Importe</th>
                                        <th className={cn(th, thImporte, 'text-right')}>Descuento</th>
                                        <th className={cn(th, thImporte, 'text-right')}>Subtotal</th>
                                        <th className={cn(th, thLote, 'text-center')}>Lote</th>
                                        <th className={cn(th, thLote, 'text-center')}>Vencimiento</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {detalles.length === 0 && (
                                        <tr>
                                            <td colSpan={9} className="px-3 py-10 text-center">
                                                <PackageOpen className="mx-auto h-6 w-6 text-muted-foreground" />
                                                <p className="mt-1 text-sm text-muted-foreground">Esta compra no tiene productos.</p>
                                            </td>
                                        </tr>
                                    )}
                                    {detalles.map((detalle) => {
                                        const producto = detalle.producto as { nombre?: string; sku?: string | null; codigos_barra?: { id: number; codigo: string; es_principal?: boolean }[] } | undefined;
                                        const codigos: { id: number; codigo: string; es_principal?: boolean }[] = [...(producto?.codigos_barra ?? [])].sort(
                                            (a, b) => Number(!!b.es_principal) - Number(!!a.es_principal),
                                        );
                                        const [principal, ...otros] = codigos;
                                        const sinPrecioFila = Number(detalle.precio_unitario) <= 0;
                                        const dias = diasHasta(detalle.fecha_vencimiento);

                                        return (
                                            <tr key={detalle.id} className={sinPrecioFila ? 'bg-amber-500/5' : 'hover:bg-muted/40'}>
                                                <td className="px-3 py-1.5 align-top">
                                                    {/* Abre la edición del producto en otra pestaña */}
                                                    <a
                                                        href={`/productos/${detalle.producto_id}/edit`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="Editar producto en otra pestaña"
                                                        className="inline-flex items-center gap-1 font-mono text-xs text-blue-600 hover:underline dark:text-blue-400"
                                                    >
                                                        #{detalle.producto_id}
                                                        <ExternalLink className="h-3 w-3" />
                                                    </a>
                                                </td>
                                                <td className="px-3 py-1.5 align-top">
                                                    <div className="font-medium">{producto?.nombre ?? `Producto #${detalle.producto_id}`}</div>
                                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[11px] text-muted-foreground">
                                                        {producto?.sku && <span>{producto.sku}</span>}
                                                        {principal && (
                                                            <span className="inline-flex items-center gap-1">
                                                                <Barcode className="h-3 w-3" />
                                                                {principal.codigo}
                                                                {otros.length > 0 && (
                                                                    <span
                                                                        title={`Otros códigos de barras:\n${otros.map((c) => c.codigo).join('\n')}`}
                                                                        className="cursor-help rounded border bg-muted/50 px-1 font-sans"
                                                                    >
                                                                        +{otros.length}
                                                                    </span>
                                                                )}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="whitespace-nowrap px-3 py-1.5 text-right align-top font-mono tabular-nums">
                                                    {formatDecimal(detalle.cantidad)}
                                                    {detalle.unidad?.nombre && <span className="ml-1 font-sans text-xs text-muted-foreground">{detalle.unidad.nombre}</span>}
                                                </td>
                                                <td className="whitespace-nowrap bg-violet-500/5 px-3 py-1.5 text-right align-top font-mono tabular-nums">
                                                    {sinPrecioFila ? (
                                                        <span className="font-sans text-xs font-medium text-amber-700 dark:text-amber-400">Sin precio</span>
                                                    ) : (
                                                        dinero(detalle.precio_unitario)
                                                    )}
                                                </td>
                                                {/* Importe de la línea antes del descuento (cantidad × precio) */}
                                                <td className="whitespace-nowrap bg-violet-500/5 px-3 py-1.5 text-right align-top font-mono tabular-nums">
                                                    {dinero(Number(detalle.subtotal) + Number(detalle.descuento || 0))}
                                                </td>
                                                <td className="whitespace-nowrap bg-violet-500/5 px-3 py-1.5 text-right align-top font-mono tabular-nums">
                                                    {Number(detalle.descuento) > 0 ? (
                                                        <span className="text-emerald-700 dark:text-emerald-400">−{dinero(detalle.descuento)}</span>
                                                    ) : (
                                                        vacio
                                                    )}
                                                </td>
                                                {/* Subtotal de la línea (ya con descuento) */}
                                                <td className="whitespace-nowrap bg-violet-500/5 px-3 py-1.5 text-right align-top font-mono font-semibold tabular-nums">
                                                    {dinero(detalle.subtotal)}
                                                </td>
                                                <td className="bg-amber-500/5 px-3 py-1.5 text-center align-top">
                                                    {detalle.lote ? <span className="rounded border bg-background px-1.5 py-0.5 font-mono text-xs">{detalle.lote}</span> : vacio}
                                                </td>
                                                <td className="whitespace-nowrap bg-amber-500/5 px-3 py-1.5 text-center align-top">
                                                    {dias === null ? (
                                                        vacio
                                                    ) : (
                                                        <>
                                                            <div className="font-mono text-xs tabular-nums">{formatearFecha(detalle.fecha_vencimiento)}</div>
                                                            <div
                                                                className={cn(
                                                                    'text-[11px]',
                                                                    dias < 0
                                                                        ? 'font-medium text-red-600 dark:text-red-400'
                                                                        : dias <= 30
                                                                          ? 'font-medium text-amber-700 dark:text-amber-400'
                                                                          : 'text-muted-foreground',
                                                                )}
                                                            >
                                                                {dias < 0 ? `vencido hace ${Math.abs(dias)} día(s)` : dias === 0 ? 'vence hoy' : `vence en ${dias} día(s)`}
                                                            </div>
                                                        </>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                {detalles.length > 0 && (
                                    <tfoot className="border-t">
                                        <tr>
                                            <td colSpan={6} className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                                                Total de la compra
                                            </td>
                                            <td className="whitespace-nowrap bg-emerald-500/10 px-3 py-2 text-right font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                                {dinero(compra.total)}
                                            </td>
                                            <td colSpan={2} />
                                        </tr>
                                    </tfoot>
                                )}
                            </table>
                        </div>
                    </BentoCard>
                </BentoGrid>
            </div>

            {/* Contenido para impresión (oculto visualmente pero disponible en DOM) */}
            <div className="absolute -left-full -top-full opacity-0 pointer-events-none print:block print:relative print:left-0 print:top-0 print:opacity-100 print:pointer-events-auto">
                <PrintableContent
                    ref={printableRef}
                    compra={compra}
                    title={`Compra ${compra.numero}`}
                />
            </div>

            {/* Modal de anulación */}
            <AnularCompraModal
                isOpen={mostrarModalAnular}
                onClose={() => setMostrarModalAnular(false)}
                compraNumero={compra.numero}
                onConfirm={handleAnularCompra}
                isLoading={isAnulando}
            />

            {/* Modal de exportación/impresión */}
            <OutputSelectionModal
                isOpen={outputModal}
                onClose={() => setOutputModal(false)}
                documentoId={compra.id}
                tipoDocumento="compra"
                documentoInfo={{
                    numero: compra.numero,
                    fecha: compra.fecha ? formatearFecha(compra.fecha) : undefined,
                    monto: compra.total,
                }}
            />
        </AppLayout>
    );
}
