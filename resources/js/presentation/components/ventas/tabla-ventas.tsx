/**
 * Tabla del listado de ventas (va dentro de una BentoCard en pages/ventas/Index): filas compactas, estado con chip
 * (color + icono + texto), total en esmeralda, detalle de entrega desplegable y paginación al pie.
 * Solo se ordena por las columnas que acepta el backend (VentaService::listar: id, total, created_at…).
 */
import type { Pagination } from '@/domain/entities/shared';
import type { FiltrosVentas, Venta } from '@/domain/entities/ventas';
import ventasService from '@/infrastructure/services/ventas.service';
import { cn, formatCurrencyWith2Decimals, formatDate } from '@/lib/utils';
import { estadoCompraUI } from '@/presentation/components/compras/estado-compra';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Link } from '@inertiajs/react';
import {
    Ban,
    Banknote,
    Calendar,
    CheckCheck,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronsUpDown,
    ChevronUp,
    Clock,
    CreditCard,
    Eye,
    FileText,
    Landmark,
    Layers,
    MapPin,
    Package,
    Plus,
    Printer,
    QrCode,
    Receipt,
    Scale,
    Truck,
    type LucideIcon,
} from 'lucide-react';
import React, { useState, type ReactNode } from 'react';
import { toast } from 'react-toastify';
import AnularVentaModal from './AnularVentaModal';
import { ConfirmacionesModal } from './ConfirmacionesModal';
import EstadoVentaBadge from './EstadoVentaBadge';

interface TablaVentasProps {
    ventas: Pagination<Venta>;
    filtros?: FiltrosVentas;
    onVentaDeleted?: (ventaId: number | string) => void;
}

// Icono por tipo de pago (antes eran emojis)
const ICONO_PAGO: Record<string, LucideIcon> = {
    EFECTIVO: Banknote,
    TRANSFERENCIA: Landmark,
    'TRANSFERENCIA/QR': QrCode,
    QR: QrCode,
    TARJETA: CreditCard,
    CHEQUE: FileText,
    DEPOSITO: Landmark,
    MIXTO: Layers,
    CREDITO: Clock,
};

const th = 'h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide whitespace-nowrap text-muted-foreground';
const td = 'px-2 py-1.5 align-top';
const botonIcono = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground';
const botonPagina =
    'inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-input px-2 font-mono text-xs tabular-nums transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-40';

export default function TablaVentas({ ventas, filtros }: TablaVentasProps) {
    const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
    const [anularModal, setAnularModal] = useState<{ isOpen: boolean; venta?: Venta }>({ isOpen: false });
    const [isAnulando, setIsAnulando] = useState(false);
    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; venta?: Venta }>({ isOpen: false });
    // Modal de confirmaciones de entrega (ver todas)
    const [showConfirmacionesModal, setShowConfirmacionesModal] = useState(false);
    const [selectedVentaForConfirmaciones, setSelectedVentaForConfirmaciones] = useState<Venta | null>(null);

    const toggleRowExpanded = (ventaId: number) => {
        const newExpanded = new Set(expandedRows);
        if (newExpanded.has(ventaId)) {
            newExpanded.delete(ventaId);
        } else {
            newExpanded.add(ventaId);
        }
        setExpandedRows(newExpanded);
    };

    const openAnularModal = (venta: Venta) => {
        setAnularModal({ isOpen: true, venta });
    };

    const closeAnularModal = () => {
        setAnularModal({ isOpen: false });
    };

    const handleAnularVenta = async (motivo?: string) => {
        if (!anularModal.venta) return;

        setIsAnulando(true);
        try {
            const response = await fetch(`/ventas/${anularModal.venta.id}/anular`, {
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
            closeAnularModal();

            // Recargar la página
            setTimeout(() => window.location.reload(), 1000);
        } catch (error) {
            console.error('Error al anular la venta:', error);
            toast.error('Error al anular la venta');
        } finally {
            setIsAnulando(false);
        }
    };

    // Primer clic ascendente, segundo descendente (como antes)
    const handleSort = (field: string) => {
        const currentSortDir = filtros?.sort_by === field && filtros?.sort_order === 'asc' ? 'desc' : 'asc';
        ventasService.sort(field, currentSortDir);
    };

    const ThOrdenable = ({ field, align = 'left', className, children }: { field: string; align?: 'left' | 'right'; className?: string; children: ReactNode }) => {
        const activo = filtros?.sort_by === field;
        const Icono = !activo ? ChevronsUpDown : filtros?.sort_order === 'asc' ? ChevronUp : ChevronDown;
        return (
            <th className={cn(th, 'p-0', className)} aria-sort={activo ? (filtros?.sort_order === 'asc' ? 'ascending' : 'descending') : undefined}>
                <button
                    type="button"
                    onClick={() => handleSort(field)}
                    title="Clic para ordenar (otro clic invierte el orden)"
                    className={cn('flex h-8 w-full items-center gap-1 px-2 uppercase transition-colors hover:text-foreground', align === 'right' && 'justify-end', activo && 'text-foreground')}
                >
                    {children}
                    <Icono className={cn('h-3 w-3', !activo && 'opacity-40')} />
                </button>
            </th>
        );
    };

    if (!ventas.data || ventas.data.length === 0) {
        return (
            <div className="px-6 py-12 text-center">
                <Receipt className="mx-auto h-7 w-7 text-muted-foreground" />
                <h3 className="mt-2 text-sm font-medium">No hay ventas</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                    {Object.keys(filtros || {}).length > 0 ? 'No se encontraron ventas con los filtros aplicados.' : 'Comienza creando tu primera venta.'}
                </p>
                <Button asChild size="sm" className="mt-4 h-8 gap-1.5">
                    <Link href="/ventas/create">
                        <Plus className="h-3.5 w-3.5" /> Nueva venta
                    </Link>
                </Button>
            </div>
        );
    }

    // Páginas visibles (hasta 5 alrededor de la actual)
    const paginas = (() => {
        const maxButtons = 5;
        let startPage = Math.max(1, ventas.current_page - Math.floor(maxButtons / 2));
        const endPage = Math.min(ventas.last_page, startPage + maxButtons - 1);
        if (endPage - startPage < maxButtons - 1) startPage = Math.max(1, endPage - maxButtons + 1);
        return Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i);
    })();

    return (
        <div>
            <div className="max-h-[70vh] overflow-auto">
                <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 border-b bg-card">
                        <tr>
                            <ThOrdenable field="id">Folio</ThOrdenable>
                            <th className={th}>Estado</th>
                            <th className={th}>Cliente</th>
                            <ThOrdenable field="total" align="right" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                                Total
                            </ThOrdenable>
                            <th className={th}>Pago</th>
                            <th className={th}>Creada por</th>
                            <ThOrdenable field="created_at">Creada</ThOrdenable>
                            <th className={cn(th, 'text-right')}>
                                <span className="sr-only">Acciones</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y tabular-nums">
                        {ventas.data.map((venta) => {
                            const codigoEstado = venta.estado_documento?.codigo || 'PENDIENTE';
                            const ui = estadoCompraUI(codigoEstado);
                            const IconoEstado = ui.icon;
                            const anulada = codigoEstado === 'ANULADO';
                            const IconoPago = ICONO_PAGO[(venta.tipoPago?.codigo || '').toUpperCase()] ?? CreditCard;
                            const expandida = expandedRows.has(Number(venta.id));
                            const total = typeof venta.total === 'string' ? parseFloat(venta.total) : venta.total;
                            return (
                                <React.Fragment key={venta.id}>
                                    <tr className={cn('transition-colors hover:bg-muted/40', anulada && 'text-muted-foreground')}>
                                        <td className={cn(td, 'whitespace-nowrap')}>
                                            <Link href={ventasService.showUrl(venta.id)} className="font-mono text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">
                                                #{venta.id}
                                            </Link>
                                            {venta.numero && <div className="font-mono text-[11px] text-muted-foreground">{venta.numero}</div>}
                                        </td>
                                        <td className={cn(td, 'whitespace-nowrap')}>
                                            <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium', ui.className)}>
                                                <IconoEstado className="h-3 w-3" />
                                                {venta.estado_documento?.nombre || codigoEstado.charAt(0) + codigoEstado.slice(1).toLowerCase()}
                                            </span>
                                            {venta.requiere_envio && (
                                                <span className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground" title="Venta con entrega">
                                                    <Truck className="h-3 w-3" /> Entrega
                                                </span>
                                            )}
                                        </td>
                                        <td className={cn(td, 'max-w-56')}>
                                            <div className="truncate font-medium" title={venta.cliente?.nombre || undefined}>
                                                {venta.cliente?.nombre || <span className="text-muted-foreground">Sin cliente</span>}
                                            </div>
                                        </td>
                                        <td className={cn(td, 'bg-emerald-500/5 text-right font-mono font-semibold whitespace-nowrap')}>
                                            <span className={anulada ? 'line-through' : 'text-emerald-700 dark:text-emerald-400'}>
                                                {formatCurrencyWith2Decimals(total, venta.moneda?.codigo)}
                                            </span>
                                        </td>
                                        <td className={cn(td, 'whitespace-nowrap')}>
                                            {venta.tipoPago ? (
                                                <span className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px]">
                                                    <IconoPago className="h-3 w-3 text-muted-foreground" />
                                                    {venta.tipoPago.nombre}
                                                </span>
                                            ) : (
                                                <span className="text-muted-foreground">—</span>
                                            )}
                                        </td>
                                        <td className={cn(td, 'max-w-32')}>
                                            <div className="truncate text-xs text-muted-foreground" title={venta.usuario?.name || 'Sin usuario'}>
                                                {venta.usuario?.name || 'Sin usuario'}
                                            </div>
                                        </td>
                                        <td className={cn(td, 'whitespace-nowrap')}>
                                            {venta.created_at ? (
                                                <>
                                                    <div className="text-xs">
                                                        {new Date(venta.created_at).toLocaleDateString('es-BO', { day: 'numeric', month: 'short', year: 'numeric' })}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {new Date(venta.created_at).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })}
                                                    </div>
                                                </>
                                            ) : (
                                                <span className="text-muted-foreground">—</span>
                                            )}
                                        </td>
                                        <td className="px-2 py-1 align-top">
                                            <div className="flex items-center justify-end gap-0.5">
                                                <Link href={ventasService.showUrl(venta.id)} className={botonIcono} title="Ver venta" aria-label={`Ver venta #${venta.id}`}>
                                                    <Eye className="h-3.5 w-3.5" />
                                                </Link>
                                                <button
                                                    type="button"
                                                    onClick={() => setOutputModal({ isOpen: true, venta })}
                                                    className={botonIcono}
                                                    title="Imprimir / exportar"
                                                    aria-label={`Imprimir venta #${venta.id}`}
                                                >
                                                    <Printer className="h-3.5 w-3.5" />
                                                </button>
                                                {/* Detalle de entrega: solo si requiere envío */}
                                                {venta.requiere_envio && (
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleRowExpanded(Number(venta.id))}
                                                        className={cn(botonIcono, expandida && 'bg-accent text-accent-foreground')}
                                                        title={expandida ? 'Ocultar detalle de entrega' : 'Ver detalle de entrega'}
                                                        aria-expanded={expandida}
                                                    >
                                                        {expandida ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                                    </button>
                                                )}
                                                {/* Anular: solo si está aprobada */}
                                                {codigoEstado === 'APROBADO' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openAnularModal(venta)}
                                                        className={cn(botonIcono, 'hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400')}
                                                        title="Anular venta"
                                                        aria-label={`Anular venta #${venta.id}`}
                                                    >
                                                        <Ban className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>

                                    {/* Detalle de entrega */}
                                    {venta.requiere_envio && expandida && (
                                        <tr className="bg-muted/30">
                                            <td colSpan={8} className="px-3 py-2">
                                                <div className="grid gap-3 rounded-md border bg-card p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                                                    {/* Entrega asignada */}
                                                    <div className="min-w-0">
                                                        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                                            <Truck className="h-3.5 w-3.5" /> Entrega asignada
                                                        </p>
                                                        {venta.entrega ? (
                                                            <dl className="space-y-0.5">
                                                                <div className="flex gap-1.5">
                                                                    <dt className="text-muted-foreground">Folio</dt>
                                                                    <dd className="font-mono">#{venta.entrega.id}</dd>
                                                                </div>
                                                                {venta.entrega.chofer && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Chofer</dt>
                                                                        <dd className="truncate">{venta.entrega.chofer.name || venta.entrega.chofer.nombre}</dd>
                                                                    </div>
                                                                )}
                                                                {venta.entrega.entregador && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Entregador</dt>
                                                                        <dd className="truncate">{venta.entrega.entregador.name || venta.entrega.entregador.nombre}</dd>
                                                                    </div>
                                                                )}
                                                                {venta.entrega.vehiculo && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Vehículo</dt>
                                                                        <dd>
                                                                            <span className="font-mono">{venta.entrega.vehiculo.placa}</span> ({venta.entrega.vehiculo.marca})
                                                                        </dd>
                                                                    </div>
                                                                )}
                                                                {venta.entrega.fecha_programada && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Programada</dt>
                                                                        <dd>{formatDate(String(venta.entrega.fecha_programada))}</dd>
                                                                    </div>
                                                                )}
                                                            </dl>
                                                        ) : (
                                                            <p className="text-amber-700 dark:text-amber-400">Sin entrega asignada</p>
                                                        )}
                                                    </div>

                                                    {/* Dirección */}
                                                    <div className="min-w-0">
                                                        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                                            <MapPin className="h-3.5 w-3.5" /> Dirección de entrega
                                                        </p>
                                                        {venta.direccionCliente?.localidad || venta.direccionCliente?.referencias || venta.direccionCliente?.observaciones ? (
                                                            <dl className="space-y-0.5">
                                                                {venta.direccionCliente?.localidad && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Localidad</dt>
                                                                        <dd className="truncate">{venta.direccionCliente.localidad}</dd>
                                                                    </div>
                                                                )}
                                                                {venta.direccionCliente?.referencias && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Referencias</dt>
                                                                        <dd className="truncate" title={venta.direccionCliente.referencias}>
                                                                            {venta.direccionCliente.referencias}
                                                                        </dd>
                                                                    </div>
                                                                )}
                                                                {venta.direccionCliente?.observaciones && (
                                                                    <div className="flex gap-1.5">
                                                                        <dt className="text-muted-foreground">Obs.</dt>
                                                                        <dd className="truncate" title={venta.direccionCliente.observaciones}>
                                                                            {venta.direccionCliente.observaciones}
                                                                        </dd>
                                                                    </div>
                                                                )}
                                                            </dl>
                                                        ) : (
                                                            <p className="text-muted-foreground">Sin datos de dirección</p>
                                                        )}
                                                    </div>

                                                    {/* Estado logístico, fecha prometida y peso */}
                                                    <div className="min-w-0 space-y-1.5">
                                                        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                                            <Package className="h-3.5 w-3.5" /> Estado logístico
                                                        </p>
                                                        <EstadoVentaBadge estado={venta.estado_logistico || 'SIN_ENTREGA'} tamaño="xs" conIcono={true} mostrarLabel={true} />
                                                        {venta.fecha_entrega_comprometida && (
                                                            <p className="flex items-center gap-1.5">
                                                                <Calendar className="h-3 w-3 text-muted-foreground" />
                                                                <span className="text-muted-foreground">Prometida</span> {formatDate(String(venta.fecha_entrega_comprometida))}
                                                            </p>
                                                        )}
                                                        {venta.peso_total_estimado && (
                                                            <p className="flex items-center gap-1.5">
                                                                <Scale className="h-3 w-3 text-muted-foreground" />
                                                                <span className="text-muted-foreground">Peso</span>
                                                                <span className="font-mono">{Number(venta.peso_total_estimado).toFixed(2)} kg</span>
                                                            </p>
                                                        )}
                                                    </div>

                                                    {/* Confirmaciones de entrega */}
                                                    {venta.entregaConfirmacion && (
                                                        <div className="flex items-start lg:justify-end">
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                className="h-7 gap-1.5 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                                                                onClick={() => {
                                                                    setSelectedVentaForConfirmaciones(venta);
                                                                    setShowConfirmacionesModal(true);
                                                                }}
                                                            >
                                                                <CheckCheck className="h-3.5 w-3.5" /> Ver confirmaciones
                                                            </Button>
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Pie: total, por página y paginación */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-2">
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                        Mostrando {ventas.from}–{ventas.to} de {ventas.total} ventas
                    </span>
                    <label className="flex items-center gap-1.5">
                        Por página
                        <select
                            value={filtros?.per_page || 15}
                            onChange={(e) => ventasService.changePerPage(Number(e.target.value))}
                            className="h-7 rounded-md border border-input bg-transparent px-1.5 text-xs text-foreground shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30"
                        >
                            {[10, 15, 25, 50, 200].map((n) => (
                                <option key={n} value={n}>
                                    {n}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>

                {ventas.last_page > 1 && (
                    <nav aria-label="Paginación" className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => ventasService.goToPage(ventas.current_page - 1)}
                            disabled={ventas.current_page <= 1}
                            className={botonPagina}
                            title="Página anterior"
                            aria-label="Página anterior"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        {paginas.map((pageNum) => (
                            <button
                                key={pageNum}
                                type="button"
                                onClick={() => ventasService.goToPage(pageNum)}
                                aria-current={pageNum === ventas.current_page ? 'page' : undefined}
                                className={cn(botonPagina, pageNum === ventas.current_page && 'border-transparent bg-primary text-primary-foreground hover:bg-primary')}
                            >
                                {pageNum}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() => ventasService.goToPage(ventas.current_page + 1)}
                            disabled={ventas.current_page >= ventas.last_page}
                            className={botonPagina}
                            title="Página siguiente"
                            aria-label="Página siguiente"
                        >
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <span className="ml-1 text-xs text-muted-foreground tabular-nums">
                            de {ventas.last_page}
                        </span>
                    </nav>
                )}
            </div>

            {/* Modal de anulación */}
            <AnularVentaModal
                isOpen={anularModal.isOpen}
                onClose={closeAnularModal}
                ventaNumero={anularModal.venta?.numero || ''}
                onConfirm={handleAnularVenta}
                isLoading={isAnulando}
            />

            {/* Modal de exportación/impresión */}
            <OutputSelectionModal
                isOpen={outputModal.isOpen}
                onClose={() => setOutputModal({ isOpen: false })}
                documentoId={outputModal.venta?.id || ''}
                tipoDocumento="venta"
                documentoInfo={{
                    numero: outputModal.venta?.numero,
                    fecha: outputModal.venta?.fecha ? new Date(outputModal.venta.fecha).toLocaleDateString('es-ES') : undefined,
                    monto: outputModal.venta?.total,
                }}
            />

            {/* Modal de confirmaciones de entrega (ver todas) */}
            {selectedVentaForConfirmaciones && (
                <ConfirmacionesModal
                    open={showConfirmacionesModal}
                    onOpenChange={setShowConfirmacionesModal}
                    confirmaciones={selectedVentaForConfirmaciones.confirmaciones || []}
                    venta={selectedVentaForConfirmaciones}
                />
            )}
        </div>
    );
}
