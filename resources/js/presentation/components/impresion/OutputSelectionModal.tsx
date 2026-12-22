import { Fragment, useEffect, useRef, useState } from 'react';
import { Dialog, Transition } from '@headlessui/react';
import { AlertTriangle, ExternalLink, FileSpreadsheet, FileText, Image as ImageIcon, Loader2, Printer, Receipt, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NotificationService } from '@/infrastructure/services/notification.service';
import { imprimirTicketHtml } from '@/presentation/components/impresion/imprimirTicket';

export type TipoDocumento =
    | 'venta'
    | 'proforma'
    | 'compra'
    | 'pago'
    | 'caja'
    | 'inventario'
    | 'entrega'
    | 'movimiento'
    | 'cuenta-por-cobrar'
    | 'cuenta-por-pagar'
    | 'stock'
    | 'ajuste'
    | 'merma'
    | 'reporte-productos-vendidos'
    | 'prestamo-cliente'
    | 'devoluciones-cliente'
    | 'prestamo-proveedor'
    | 'devoluciones-proveedor'
    | 'prestamo-evento'
    | 'devoluciones-evento'
    | 'prestamos-vendidos'
    | 'compras-prestables'
    | 'control-vencimientos'
    | 'egreso'
    | 'ingreso';

interface FormatoConfig {
    formato: string;
    nombre: string;
    descripcion?: string;
}

interface OutputSelectionModalProps {
    isOpen: boolean;
    onClose: () => void;
    documentoId: number | string;
    tipoDocumento: TipoDocumento;
    documentoInfo?: {
        numero?: string;
        fecha?: string;
        monto?: number;
    };
    printType?: 'cierre' | 'movimientos';
    // ✅ NUEVO (2026-06-02): Modo de reporte especial (ej: 'entrega') que filtra formatos disponibles
    modoReporte?: string;
    // ✅ NUEVO (2026-07-24): Parámetros adicionales para la impresión (ej: desglose de pagos)
    printParams?: Record<string, any>;
}

type Accion = 'imprimir' | 'excel' | 'pdf' | 'imagen' | null;

// Configuración de formatos por tipo de documento (solo para impresión)
const FORMATO_CONFIG: Record<TipoDocumento, FormatoConfig[]> = {
    venta: [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    proforma: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
        { formato: 'TICKET_80', nombre: 'Ticket 80mm', descripcion: 'Impresora térmica 80mm' },
    ],
    compra: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar carta' },
        { formato: 'TICKET_80', nombre: 'Ticket 80mm', descripcion: 'Impresora térmica 80mm' },
    ],
    pago: [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    caja: [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    inventario: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
        { formato: 'TICKET_80', nombre: 'Ticket 80mm', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
    ],
    ajuste: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    merma: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
        { formato: 'TICKET_80', nombre: 'Ticket 80mm', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
    ],
    entrega: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
        // { formato: 'B1', nombre: 'Hoja Grande (B1)', descripcion: 'Formato B1 - 707mm × 1000mm' },
        { formato: 'TICKET_80', nombre: 'Ticket 80mm', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
    ],
    movimiento: [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'cuenta-por-cobrar': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'cuenta-por-pagar': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    stock: [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
        { formato: 'TICKET_80', nombre: 'Ticket 80mm', descripcion: 'Impresora térmica 80mm' },
        // { formato: 'TICKET_58', nombre: 'Ticket 58mm', descripcion: 'Impresora térmica 58mm' },
    ],
    'reporte-productos-vendidos': [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'prestamo-cliente': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'devoluciones-cliente': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'prestamo-proveedor': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'devoluciones-proveedor': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'prestamo-evento': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'devoluciones-evento': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'prestamos-vendidos': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'compras-prestables': [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    'control-vencimientos': [
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    egreso: [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
    ingreso: [
        { formato: 'TICKET_80', nombre: 'Ticket 80mm (Default)', descripcion: 'Impresora térmica 80mm' },
        { formato: 'A4', nombre: 'Hoja Completa (A4)', descripcion: 'Formato estándar A4' },
    ],
};

interface Impresora {
    name: string;
    isDefault: boolean;
}

export function OutputSelectionModal({
    isOpen,
    onClose,
    documentoId,
    tipoDocumento,
    documentoInfo = {},
    printType = undefined,
    modoReporte = undefined,
    printParams = {},
}: OutputSelectionModalProps) {
    const [accion, setAccion] = useState<Accion>(null);
    const [formatoSeleccionado, setFormatoSeleccionado] = useState<string>('');
    const [impresoras, setImpresoras] = useState<Impresora[]>([]);
    const [impresoraSeleccionada, setImpresoraSeleccionada] = useState<string>('');
    const [loading, setLoading] = useState(false);
    const botonPrincipalRef = useRef<HTMLButtonElement>(null);
    // Vista de impresión de respaldo cuando la impresión directa del ticket falla
    const [urlRespaldo, setUrlRespaldo] = useState<string | null>(null);

    // ✅ NUEVO: Función para formatear fecha ISO a formato legible
    const formatearFecha = (fechaISO?: string): string | undefined => {
        if (!fechaISO) return undefined;
        try {
            const fecha = new Date(fechaISO);
            return fecha.toLocaleDateString('es-ES', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
            });
        } catch {
            return fechaISO; // Si falla, devolver la fecha original
        }
    };

    // ✅ NUEVO (2026-06-02): Filtrar formatos según modo de reporte
    const todosLosFormatos = FORMATO_CONFIG[tipoDocumento];
    const formatosDisponibles = modoReporte === 'entrega'
        ? todosLosFormatos?.filter(f => ['A4', 'TICKET_80'].includes(f.formato))
        : todosLosFormatos;
    const formatoDefault = formatosDisponibles?.[0]?.formato || 'TICKET_80';

    // ✅ DEBUG: Log cuando se abre el modal
    useEffect(() => {
        if (isOpen) {
            console.log('🖨️ [OutputSelectionModal] Modal abierto:', {
                documentoId: documentoId,
                tipoDocumento: tipoDocumento,
                printType: printType,
                documentoInfo: documentoInfo,
            });
        }
    }, [isOpen, documentoId, tipoDocumento]);

    // Cargar impresoras disponibles al abrir (solo navegadores con API propietaria; si no, diálogo del navegador)
    useEffect(() => {
        if (isOpen) cargarImpresorasDisponibles();
    }, [isOpen]);

    const cargarImpresorasDisponibles = async () => {
        try {
            // Usar Print API del navegador si está disponible
            if ('getPrinters' in navigator) {
                // API propietaria de algunos navegadores (no estándar)
                const printers = await (navigator as any).getPrinters();
                setImpresoras(printers || []);
                if (printers && printers.length > 0) {
                    const defaultPrinter = printers.find((p: Impresora) => p.isDefault);
                    setImpresoraSeleccionada(defaultPrinter?.name || printers[0].name);
                }
            } else {
                // Fallback: Sin impresoras específicas, usaremos el diálogo de impresión del navegador
                /* NotificationService.info(
                    'Se abrirá el diálogo de impresión del navegador para seleccionar impresora'
                ); */
            }
        } catch (error) {
            console.error('Error cargando impresoras:', error);
            NotificationService.warning(
                'No se pudieron cargar las impresoras. Se usará el diálogo de impresión del navegador'
            );
        }
    };

    const construirURL = (formato: string, accionURL: 'download' | 'stream' = 'stream', tipo: 'imprimir' | 'excel' | 'pdf' | 'imagen' = 'imprimir') => {
        let url: string;
        let rutaBase: string;

        if (tipoDocumento === 'caja') {
            // Para cajas, usar el tipo de impresión para determinar la ruta
            if (printType === 'cierre') {
                rutaBase = `/cajas/${documentoId}/cierre`;
            } else if (printType === 'movimientos') {
                rutaBase = `/cajas/${documentoId}/movimientos`;
            } else {
                // Por defecto usar movimientos
                rutaBase = `/cajas/${documentoId}/movimientos`;
            }
        } else if (tipoDocumento === 'movimiento') {
            // Para movimientos individuales
            rutaBase = `/cajas/movimiento/${documentoId}`;
        } else if (tipoDocumento === 'entrega') {
            // Para entregas, usar la ruta API específica
            rutaBase = `/api/entregas/${documentoId}`;
        } else if (tipoDocumento === 'pago') {
            // Para pagos
            rutaBase = `/compras/pagos/${documentoId}`;
        } else if (tipoDocumento === 'cuenta-por-cobrar') {
            // ✅ NUEVO (2026-06-27): Para cuentas por cobrar - usar endpoint dedicado
            rutaBase = `/ventas/cuentas-por-cobrar/${documentoId}`;
        } else if (tipoDocumento === 'cuenta-por-pagar') {
            // ✅ CORREGIDO (2026-06-27): Para cuentas por pagar - incluir prefijo /compras
            rutaBase = `/compras/cuentas-por-pagar/${documentoId}`;
        } else if (tipoDocumento === 'stock') {
            // Para stock - no requiere documentoId
            rutaBase = '/stock';
        } else if (tipoDocumento === 'ajuste') {
            // Para ajustes - no requiere documentoId (se envían desde sesión)
            rutaBase = '/inventario/ajuste';
        } else if (tipoDocumento === 'merma') {
            // Para mermas
            rutaBase = `/inventario/mermas/${documentoId}`;
        } else if (tipoDocumento === 'prestamo-cliente') {
            // Para préstamos de cliente
            rutaBase = `/prestamos/clientes/${documentoId}`;
        } else if (tipoDocumento === 'prestamo-proveedor') {
            // Para préstamos a proveedor
            rutaBase = `/prestamos/proveedores/${documentoId}`;
        } else if (tipoDocumento === 'prestamo-evento') {
            // Para préstamos a evento
            rutaBase = `/prestamos/eventos/${documentoId}`;
        } else if (tipoDocumento === 'devoluciones-evento') {
            // Para devoluciones de evento (imprime el préstamo evento)
            rutaBase = `/prestamos/eventos/${documentoId}`;
        } else if (tipoDocumento === 'devoluciones-proveedor') {
            // Para devoluciones de proveedor (imprime el préstamo proveedor)
            rutaBase = `/prestamos/proveedores/${documentoId}`;
        } else if (tipoDocumento === 'prestamos-vendidos') {
            // Para ventas de prestables
            rutaBase = `/api/prestamos-vendidos/${documentoId}`;
        } else if (tipoDocumento === 'compras-prestables') {
            // Para compras de prestables
            rutaBase = `/api/compras-prestables/${documentoId}`;
        } else if (tipoDocumento === 'control-vencimientos') {
            // Para control de vencimientos - no requiere documentoId
            rutaBase = '/inventario/control-vencimientos';
        } else {
            rutaBase = `/${tipoDocumento}s/${documentoId}`;
        }

        if (tipo === 'excel') {
            if (tipoDocumento === 'entrega') {
                url = `${rutaBase}/exportar-excel`;
            } else if (tipoDocumento === 'pago') {
                // Para pagos
                url = `${rutaBase}/exportar-excel`;
            } else if (tipoDocumento === 'caja') {
                // Para cajas (cierre y movimientos)
                url = `${rutaBase}/exportar-excel`;
            } else if (tipoDocumento === 'cuenta-por-cobrar' || tipoDocumento === 'cuenta-por-pagar') {
                // Para cuentas por cobrar/pagar
                url = `${rutaBase}/exportar-excel`;
            } else if (tipoDocumento === 'stock') {
                // Para stock
                url = `${rutaBase}/exportar-excel`;
            } else {
                url = `${rutaBase}/exportar-excel`;
            }
        } else if (tipo === 'pdf') {
            if (tipoDocumento === 'entrega') {
                url = `${rutaBase}/descargar?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'pago') {
                // Para pagos
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'caja') {
                // Para cajas (cierre y movimientos)
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'cuenta-por-cobrar') {
                // ✅ CORREGIDO (2026-06-27): Para cuentas por cobrar - usar endpoint correcto
                // ✅ NUEVO (2026-07-24): Agregar parámetros de desglose de pagos si existen
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
                if (printParams?.efectivo !== undefined || printParams?.transferencia !== undefined) {
                    url += `&efectivo=${printParams.efectivo ?? 0}&transferencia=${printParams.transferencia ?? 0}`;
                }
            } else if (tipoDocumento === 'cuenta-por-pagar') {
                // ✅ CORREGIDO (2026-06-27): Para cuentas por pagar - usar endpoint correcto
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'stock') {
                // Para stock
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'ajuste') {
                // Para ajustes - incluir ajuste_id si es positivo (impresión histórica)
                if (documentoId && documentoId > 0) {
                    url = `${rutaBase}/imprimir?formato=${formato}&accion=download&ajuste_id=${documentoId}`;
                } else {
                    url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
                }
            } else if (tipoDocumento === 'merma') {
                // Para mermas
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'proforma') {
                // ✅ Para proformas INDIVIDUALES - rutaBase ya incluye el ID
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'reporte-productos-vendidos') {
                // Para reporte de productos vendidos - obtener filtros de la URL actual
                const params = new URLSearchParams(window.location.search);
                const queryString = params.toString();
                url = `/ventas/reporte-productos-vendidos/imprimir?${queryString}&formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'prestamo-cliente') {
                // Para préstamos de cliente
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'devoluciones-cliente') {
                // Para devoluciones de cliente
                url = `/prestamos/clientes/${documentoId}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'prestamo-proveedor') {
                // Para préstamos a proveedor
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'prestamo-evento') {
                // Para préstamos a evento
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'devoluciones-evento') {
                // Para devoluciones de evento
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'devoluciones-proveedor') {
                // Para devoluciones de proveedor
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'prestamos-vendidos') {
                // Para ventas de prestables
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'compras-prestables') {
                // Para compras de prestables
                url = `${rutaBase}/imprimir?formato=${formato}&accion=download`;
            } else if (tipoDocumento === 'control-vencimientos') {
                // Para control de vencimientos - obtener filtros de la URL actual
                const params = new URLSearchParams(window.location.search);
                const queryString = params.toString();
                url = `/inventario/control-vencimientos/imprimir?${queryString}&formato=${formato}&accion=download`;
            } else {
                url = `${rutaBase}/exportar-pdf?formato=${formato}`;
            }
        } else if (tipo === 'imagen') {
            // Para descargar como imagen (JPEG/PNG/WEBP)
            // ✅ Usar endpoint API directamente para cada tipo de documento
            if (tipoDocumento === 'proforma') {
                url = `/api/proformas/${documentoId}/descargar-imagen?formato=jpeg&dpi=150&quality=85`;
            } else {
                // Otros documentos no soportan descargar como imagen por ahora
                url = `/api/${tipoDocumento}s/${documentoId}/descargar-imagen?formato=jpeg`;
            }
        } else {
            // Para imprimir
            if (tipoDocumento === 'entrega') {
                url = `${rutaBase}/descargar?formato=${formato}&accion=stream`;
            } else if (tipoDocumento === 'caja') {
                // ✅ NUEVO (2026-06-27): Para cajas (cierre y movimientos)
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'pago') {
                // Para pagos
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'venta') {
                // Para ventas
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
                // ✅ NUEVO (2026-06-02): Agregar parámetro tipoReporte si estamos en modo de reporte de entrega
                if (modoReporte === 'entrega') {
                    url += `&tipoReporte=entrega`;
                }
            } else if (tipoDocumento === 'compra') {
                // Para compras - usar nuevo endpoint HTML-based
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'cuenta-por-cobrar') {
                // ✅ CORREGIDO (2026-06-27): Para cuentas por cobrar - usar endpoint correcto con query params
                // ✅ NUEVO (2026-07-24): Agregar parámetros de desglose de pagos si existen
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
                if (printParams?.efectivo !== undefined || printParams?.transferencia !== undefined) {
                    url += `&efectivo=${printParams.efectivo ?? 0}&transferencia=${printParams.transferencia ?? 0}`;
                }
            } else if (tipoDocumento === 'cuenta-por-pagar') {
                // ✅ CORREGIDO (2026-06-27): Para cuentas por pagar - usar endpoint correcto con query params
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'stock') {
                // Para stock
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'ajuste') {
                // Para ajustes - incluir ajuste_id si es positivo (impresión histórica)
                if (documentoId && documentoId > 0) {
                    url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}&ajuste_id=${documentoId}`;
                } else {
                    url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
                }
            } else if (tipoDocumento === 'merma') {
                // Para mermas
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'proforma') {
                // ✅ Para proformas INDIVIDUALES - rutaBase ya incluye el ID
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'reporte-productos-vendidos') {
                // Para reporte de productos vendidos - obtener filtros de la URL actual
                const params = new URLSearchParams(window.location.search);
                const queryString = params.toString();
                url = `/ventas/reporte-productos-vendidos/imprimir?${queryString}&formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'prestamo-cliente') {
                // Para préstamos de cliente
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'devoluciones-cliente') {
                // Para devoluciones de cliente
                url = `/prestamos/clientes/${documentoId}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'prestamo-proveedor') {
                // Para préstamos a proveedor
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'prestamo-evento') {
                // Para préstamos a evento
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'devoluciones-evento') {
                // Para devoluciones de evento
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'devoluciones-proveedor') {
                // Para devoluciones de proveedor
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'prestamos-vendidos') {
                // Para ventas de prestables
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'compras-prestables') {
                // Para compras de prestables
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            } else if (tipoDocumento === 'control-vencimientos') {
                // Para control de vencimientos - obtener filtros de la URL actual
                const params = new URLSearchParams(window.location.search);
                const queryString = params.toString();
                url = `/inventario/control-vencimientos/imprimir?${queryString}&formato=${formato}&accion=${accionURL}`;
            } else {
                url = `${rutaBase}/imprimir?formato=${formato}&accion=${accionURL}`;
            }
        }

        return url;
    };

    const handleImprimir = async () => {
        const formato = formatoSeleccionado || formatoDefault;
        setLoading(true);
        setUrlRespaldo(null);

        const url = construirURL(formato, 'stream', 'imprimir');

        // Ticket 80 mm: impresión directa a la impresora predeterminada (igual que al crear una venta).
        // Con Chrome en --kiosk-printing no aparece diálogo; si no, sale el diálogo con la predeterminada (Enter imprime).
        if (formato === 'TICKET_80') {
            const urlHtml = new URL(url, window.location.origin);
            urlHtml.searchParams.set('accion', 'html');
            try {
                await imprimirTicketHtml(urlHtml.pathname + urlHtml.search);
                NotificationService.success('Ticket enviado a la impresora');
                handleClose();
            } catch (error) {
                // El documento no tiene versión HTML o falló la carga: se ofrece la vista de impresión de siempre
                // (un enlace, porque abrir una pestaña fuera del clic lo bloquea el navegador).
                console.error('[OutputSelectionModal] Impresión directa falló:', error);
                setUrlRespaldo(url);
                NotificationService.warning('No se pudo imprimir directo. Abre la vista de impresión.');
            } finally {
                setLoading(false);
            }
            return;
        }

        try {
            window.open(url, '_blank');
            NotificationService.success('Documento enviado a impresión');
            handleClose();
        } catch (error) {
            NotificationService.error('Error al imprimir el documento');
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const handleExcel = async () => {
        setLoading(true);

        try {
            const url = construirURL('', 'download', 'excel');
            window.location.href = url;
            NotificationService.success('Descargando archivo Excel');
            handleClose();
        } catch (error) {
            NotificationService.error('Error al generar Excel');
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const handlePDF = async () => {
        const formato = formatoSeleccionado || formatoDefault;
        setLoading(true);

        try {
            const url = construirURL(formato, 'download', 'pdf');
            window.location.href = url;
            NotificationService.success('Descargando archivo PDF');
            handleClose();
        } catch (error) {
            NotificationService.error('Error al generar PDF');
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const handleImagen = async () => {
        setLoading(true);

        try {
            const url = construirURL('', 'download', 'imagen');
            console.log('🖼️ [OutputSelectionModal] Descargando como imagen:', {
                documentoId: documentoId,
                tipoDocumento: tipoDocumento,
                urlGenerada: url,
            });
            window.location.href = url;
            NotificationService.success('Descargando imagen del documento');
            handleClose();
        } catch (error) {
            NotificationService.error('Error al descargar como imagen');
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const handleClose = () => {
        setAccion(null);
        setUrlRespaldo(null);
        setFormatoSeleccionado('');
        setImpresoras([]);
        setImpresoraSeleccionada('');
        onClose();
    };

    const formatoActual = formatoSeleccionado || formatoDefault;
    const nombreFormato = (f: FormatoConfig) => f.nombre.replace(/\s*\(Default\)/i, '');
    const formatoActualNombre = formatosDisponibles?.find((f) => f.formato === formatoActual);

    // Acciones disponibles: un clic ejecuta (el formato elegido arriba aplica a Imprimir y PDF)
    const acciones: Array<{ id: Exclude<Accion, null>; titulo: string; detalle: string; icon: LucideIcon; chip: string; run: () => void }> = [
        {
            id: 'imprimir',
            titulo: 'Imprimir',
            detalle:
                formatoActual === 'TICKET_80'
                    ? 'Directo a la impresora'
                    : formatoActualNombre
                      ? nombreFormato(formatoActualNombre)
                      : 'Vista de impresión',
            icon: Printer,
            chip: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
            run: handleImprimir,
        },
        {
            id: 'pdf',
            titulo: 'Descargar PDF',
            detalle: formatoActualNombre ? nombreFormato(formatoActualNombre) : 'Documento PDF',
            icon: FileText,
            chip: 'bg-red-500/10 text-red-600 dark:text-red-400',
            run: handlePDF,
        },
        {
            id: 'excel',
            titulo: 'Descargar Excel',
            detalle: 'Datos, documentos y totales',
            icon: FileSpreadsheet,
            chip: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
            run: handleExcel,
        },
        ...(tipoDocumento === 'proforma'
            ? [
                  {
                      id: 'imagen' as const,
                      titulo: 'Descargar imagen',
                      detalle: 'JPEG 80mm para compartir',
                      icon: ImageIcon,
                      chip: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
                      run: handleImagen,
                  },
              ]
            : []),
    ];

    const ejecutar = (a: (typeof acciones)[number]) => {
        if (loading) return;
        setAccion(a.id);
        a.run();
    };

    const fechaLegible = formatearFecha(documentoInfo?.fecha);
    const hayInfo = !!(documentoInfo?.numero || documentoInfo?.fecha || documentoInfo?.monto !== undefined);

    return (
        <Transition appear show={isOpen} as={Fragment}>
            <Dialog as="div" className="relative z-50" onClose={handleClose} initialFocus={botonPrincipalRef}>
                <Transition.Child
                    as={Fragment}
                    enter="ease-out duration-200"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-150"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                >
                    <div className="fixed inset-0 bg-black/40" />
                </Transition.Child>

                <div className="fixed inset-0 overflow-y-auto">
                    <div className="flex min-h-full items-center justify-center p-4">
                        <Transition.Child
                            as={Fragment}
                            enter="ease-out duration-200"
                            enterFrom="opacity-0 scale-95"
                            enterTo="opacity-100 scale-100"
                            leave="ease-in duration-150"
                            leaveFrom="opacity-100 scale-100"
                            leaveTo="opacity-0 scale-95"
                        >
                            <Dialog.Panel className="w-full max-w-md overflow-hidden rounded-lg border border-t-2 border-t-blue-500 bg-card text-left text-card-foreground shadow-lg">
                                {/* Encabezado */}
                                <header className="flex items-start justify-between gap-3 border-b px-4 py-2.5">
                                    <div className="flex min-w-0 items-start gap-2.5">
                                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
                                            <Printer className="h-3.5 w-3.5" />
                                        </span>
                                        <div className="min-w-0">
                                            <Dialog.Title className="text-sm font-semibold leading-6 tracking-tight">Exportar documento</Dialog.Title>
                                            {hayInfo && (
                                                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                                    {documentoInfo.numero && <span className="font-mono text-foreground">{documentoInfo.numero}</span>}
                                                    {documentoInfo.numero && fechaLegible && <span aria-hidden>·</span>}
                                                    {fechaLegible && <span className="font-mono tabular-nums">{fechaLegible}</span>}
                                                    {documentoInfo.monto !== undefined && (
                                                        <>
                                                            <span aria-hidden>·</span>
                                                            <span className="font-mono font-medium tabular-nums text-foreground">
                                                                Bs. {Number(documentoInfo.monto).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </span>
                                                        </>
                                                    )}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleClose}
                                        aria-label="Cerrar"
                                        className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </header>

                                <div className="space-y-3 p-4">
                                    {/* Formato (aplica a Imprimir y PDF) */}
                                    {formatosDisponibles?.length > 0 && (
                                        <section>
                                            <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Formato</h3>
                                            <div role="radiogroup" aria-label="Formato" className={cn('grid gap-2', formatosDisponibles.length > 1 && 'grid-cols-2')}>
                                                {formatosDisponibles.map((f) => {
                                                    const activo = formatoActual === f.formato;
                                                    const Icono = f.formato.startsWith('TICKET') ? Receipt : FileText;
                                                    return (
                                                        <button
                                                            key={f.formato}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={activo}
                                                            onClick={() => setFormatoSeleccionado(f.formato)}
                                                            className={cn(
                                                                'flex items-start gap-2 rounded-md border px-2.5 py-2 text-left transition',
                                                                activo ? 'border-blue-500 bg-blue-500/5 ring-1 ring-blue-500' : 'hover:bg-muted/50',
                                                            )}
                                                        >
                                                            <Icono className={cn('mt-0.5 h-4 w-4 shrink-0', activo ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground')} />
                                                            <span className="min-w-0">
                                                                <span className="flex items-center gap-1.5 text-sm font-medium">
                                                                    {nombreFormato(f)}
                                                                    {f.formato === formatoDefault && (
                                                                        <span className="rounded border bg-muted/50 px-1 text-[10px] font-normal text-muted-foreground">pred.</span>
                                                                    )}
                                                                </span>
                                                                {f.descripcion && <span className="block truncate text-xs text-muted-foreground">{f.descripcion}</span>}
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}

                                    {/* Impresora (solo si el navegador expone la lista) */}
                                    {impresoras.length > 0 && (
                                        <section>
                                            <label htmlFor="impresora" className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                                Impresora
                                            </label>
                                            <select
                                                id="impresora"
                                                value={impresoraSeleccionada}
                                                onChange={(e) => setImpresoraSeleccionada(e.target.value)}
                                                className="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                                            >
                                                {impresoras.map((printer) => (
                                                    <option key={printer.name} value={printer.name}>
                                                        {printer.name}
                                                        {printer.isDefault ? ' (predeterminada)' : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        </section>
                                    )}

                                    {/* Respaldo si la impresión directa del ticket falló */}
                                    {urlRespaldo && (
                                        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                            <div className="min-w-0 flex-1">
                                                No se pudo imprimir directo en la impresora.{' '}
                                                <a
                                                    href={urlRespaldo}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    onClick={handleClose}
                                                    className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2"
                                                >
                                                    Abrir vista de impresión
                                                    <ExternalLink className="h-3 w-3" />
                                                </a>
                                            </div>
                                        </div>
                                    )}

                                    {/* Acciones: un clic ejecuta */}
                                    <section>
                                        <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Acción</h3>
                                        <div className="grid grid-cols-2 gap-2">
                                            {acciones.map((a, i) => {
                                                const Icono = a.icon;
                                                const procesando = loading && accion === a.id;
                                                return (
                                                    <button
                                                        key={a.id}
                                                        type="button"
                                                        ref={i === 0 ? botonPrincipalRef : undefined}
                                                        disabled={loading}
                                                        onClick={() => ejecutar(a)}
                                                        className={cn(
                                                            'flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left outline-none transition hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60',
                                                            i === 0 && 'border-blue-500/40',
                                                        )}
                                                    >
                                                        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', a.chip)}>
                                                            {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icono className="h-4 w-4" />}
                                                        </span>
                                                        <span className="min-w-0">
                                                            <span className="block text-sm font-medium">{procesando ? 'Procesando…' : a.titulo}</span>
                                                            <span className="block truncate text-xs text-muted-foreground">{a.detalle}</span>
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </section>
                                </div>

                                <footer className="flex items-center justify-between border-t bg-muted/30 px-4 py-1.5 text-[11px] text-muted-foreground">
                                    <span>
                                        <kbd className="rounded border bg-background px-1 font-mono">Enter</kbd> imprime
                                    </span>
                                    <span>
                                        <kbd className="rounded border bg-background px-1 font-mono">Esc</kbd> cierra
                                    </span>
                                </footer>
                            </Dialog.Panel>
                        </Transition.Child>
                    </div>
                </div>
            </Dialog>
        </Transition>
    );
}
