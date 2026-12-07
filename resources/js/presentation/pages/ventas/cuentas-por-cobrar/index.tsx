/**
 * Cuentas por cobrar (ventas a crédito y créditos manuales): KPIs, filtros, resultado filtrado con antigüedad,
 * tabla con cobros desplegables y modales de cobro, anulación, impresión y cambio de vencimiento.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, Field, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import RegistrarPagoModal from '@/presentation/components/clientes/RegistrarPagoModal';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import SearchSelect from '@/presentation/components/ui/search-select';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, router } from '@inertiajs/react';
import {
    AlertCircle,
    AlertTriangle,
    Ban,
    Banknote,
    BarChart3,
    Calendar,
    CalendarX,
    CheckCheck,
    CheckCircle2,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    ChevronUp,
    ChevronsUpDown,
    CircleDashed,
    Clock,
    CreditCard,
    ExternalLink,
    Eye,
    FileSpreadsheet,
    Loader2,
    MessageCircle,
    MoreHorizontal,
    Phone,
    Plus,
    Printer,
    Receipt,
    RotateCcw,
    Search,
    Timer,
    Trash2,
    Wallet,
    XCircle,
    type LucideIcon,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';

const inputDenso =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const botonPagina =
    'inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-input px-2 font-mono text-xs tabular-nums transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-40';

// Helper functions
const formatCurrency = (amount: number): string => {
    return new Intl.NumberFormat('es-BO', {
        style: 'currency',
        currency: 'BOB',
        minimumFractionDigits: 2,
    }).format(amount);
};

// Las fechas sin hora ("2026-11-04" o "2026-11-04T00:00:00.000000Z") se leen como fecha local:
// con new Date() se toman como UTC y en Bolivia (UTC−4) saldrían un día antes.
const fechaLocal = (date: string): Date => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]00:00:00(?:\.0+)?Z?)?$/.exec(date);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(date);
};

const formatDate = (date?: string | null): string => {
    if (!date) return '—';
    return fechaLocal(date).toLocaleDateString('es-BO');
};

// Situación del vencimiento en lenguaje simple (pagadas y anuladas no muestran urgencia)
const situacionVencimiento = (cuenta: { estado: string; saldo_pendiente: number; fecha_vencimiento: string }): { texto: string; clase: string } => {
    const estado = (cuenta.estado || '').toUpperCase();
    if (estado === 'ANULADO') return { texto: 'Anulada', clase: 'text-muted-foreground' };
    if (estado === 'PAGADO' || Number(cuenta.saldo_pendiente) <= 0) return { texto: 'Cobrada', clase: 'text-emerald-700 dark:text-emerald-400' };
    if (!cuenta.fecha_vencimiento) return { texto: 'Sin fecha', clase: 'text-muted-foreground' };

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const dias = Math.round((fechaLocal(cuenta.fecha_vencimiento).getTime() - hoy.getTime()) / 86_400_000);

    if (dias < 0) return { texto: `Vencida hace ${-dias} ${-dias === 1 ? 'día' : 'días'}`, clase: 'font-semibold text-red-600 dark:text-red-400' };
    if (dias === 0) return { texto: 'Vence hoy', clase: 'font-semibold text-amber-700 dark:text-amber-400' };
    if (dias <= 7) return { texto: `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`, clase: 'text-amber-700 dark:text-amber-400' };
    return { texto: `Vence en ${dias} días`, clase: 'text-muted-foreground' };
};

interface Cliente {
    id: number;
    nombre: string;
    codigo_cliente: string;
    telefono?: string | null;
}

interface Venta {
    id: number;
    numero: string;
    cliente?: Cliente;
}

interface Pago {
    id: number;
    monto: number;
    fecha_pago: string;
    tipo_pago?: { nombre: string };
    observaciones?: string;
    estado?: string; // ✅ NUEVO: Estado del pago
}

interface CuentaPorCobrar {
    id: number;
    venta_id: number;
    cliente_id: number;
    monto_original: number;
    saldo_pendiente: number;
    referencia_documento?: string;
    created_at?: string;
    fecha_vencimiento: string;
    dias_vencido: number;
    estado: string;
    observaciones?: string;
    venta?: Venta;
    cliente?: Cliente; // ✅ NUEVO: Cliente directo para créditos manuales
    pagos?: Pago[];
}

interface FiltrosCuentasPorCobrar {
    estado?: string;
    cliente_id?: number | string;
    q?: string;
    fecha_vencimiento_desde?: string;
    fecha_vencimiento_hasta?: string;
    solo_vencidas?: boolean;
    sort?: string;
    order?: 'asc' | 'desc';
    per_page?: string | number;
    page?: number;
}

interface TipoPago {
    id: number;
    nombre: string;
    codigo: string;
}

interface CuentasPorCobrarIndexResponse {
    cuentas_por_cobrar: {
        data: CuentaPorCobrar[];
        current_page: number;
        last_page: number;
        per_page: number;
        total: number;
    };
    filtros: FiltrosCuentasPorCobrar;
    estadisticas: {
        monto_total_pendiente: number;
        cuentas_vencidas: number;
        monto_total_vencido: number;
        total_mes: number;
        promedio_dias_pago: number;
    };
    resumen_filtrado?: {
        cuentas: number;
        monto_original: number;
        saldo_pendiente: number;
        vencido: number;
        cuentas_vencidas: number;
        antiguedad?: {
            vigente: number;
            d1_30: number;
            d31_60: number;
            d61_90: number;
            d90_mas: number;
        };
    };
    datosParaFiltros: {
        clientes: Cliente[];
    };
    tipos_pago: TipoPago[];
}

interface Props extends InertiaPageProps {
    cuentasPorCobrar: CuentasPorCobrarIndexResponse;
}

const CuentasPorCobrarIndex: React.FC<Props> = ({ cuentasPorCobrar }) => {
    // Inicializar hooks con valores por defecto seguros
    const filtrosDefault: FiltrosCuentasPorCobrar = {};
    const [filtros, setFiltros] = useState<FiltrosCuentasPorCobrar>(cuentasPorCobrar?.filtros || filtrosDefault);
    const [searchInput, setSearchInput] = useState<string>(cuentasPorCobrar?.filtros?.q || '');

    // Estados para el modal de pago
    const [mostrarModalPago, setMostrarModalPago] = useState(false);
    const [cuentaSeleccionadaPago, setCuentaSeleccionadaPago] = useState<CuentaPorCobrar | null>(null);
    const [cuentasDelCliente, setCuentasDelCliente] = useState<any[]>([]);

    // Estados para expandir/contraer filas de pagos
    const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

    const toggleRowExpanded = (cuentaId: number) => {
        const newExpandedRows = new Set(expandedRows);
        if (newExpandedRows.has(cuentaId)) {
            newExpandedRows.delete(cuentaId);
        } else {
            newExpandedRows.add(cuentaId);
        }
        setExpandedRows(newExpandedRows);
    };

    // ✅ NUEVO: Estado para controlar el menú popup
    const [menuAbiertoId, setMenuAbiertoId] = useState<number | null>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const menuBotonRef = useRef<HTMLButtonElement | null>(null);
    // El menú se dibuja en <body> con posición fija: dentro de la tabla (que tiene scroll) quedaba cortado en las últimas filas
    const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

    const abrirMenu = (cuentaId: number, boton: HTMLButtonElement) => {
        if (menuAbiertoId === cuentaId) {
            setMenuAbiertoId(null);
            return;
        }
        menuBotonRef.current = boton;
        const rect = boton.getBoundingClientRect();
        const ANCHO = 224; // w-56
        const ALTO = 260; // alto aproximado del menú con todas las opciones
        const haciaArriba = window.innerHeight - rect.bottom < ALTO + 8 && rect.top > ALTO + 8;
        setMenuPos({
            // hacia arriba se ancla por abajo, así queda pegado al botón aunque el menú tenga menos opciones
            ...(haciaArriba ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
            left: Math.max(8, Math.min(rect.right - ANCHO, window.innerWidth - ANCHO - 8)),
        });
        setMenuAbiertoId(cuentaId);
    };

    // ✅ NUEVO: Cerrar menú al hacer click fuera, con Esc, o al hacer scroll / cambiar el tamaño (la posición quedaría desfasada)
    useEffect(() => {
        if (menuAbiertoId === null) return;

        const cerrar = () => setMenuAbiertoId(null);
        const handleClickOutside = (event: MouseEvent) => {
            const objetivo = event.target as Node;
            if (menuRef.current?.contains(objetivo) || menuBotonRef.current?.contains(objetivo)) return;
            cerrar();
        };
        const handleEsc = (event: KeyboardEvent) => event.key === 'Escape' && cerrar();

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEsc);
        window.addEventListener('scroll', cerrar, true);
        window.addEventListener('resize', cerrar);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEsc);
            window.removeEventListener('scroll', cerrar, true);
            window.removeEventListener('resize', cerrar);
        };
    }, [menuAbiertoId]);

    // Estados para anular pagos
    const [pagoAAnular, setPagoAAnular] = useState<{ id: number; monto: number; cuenta_id: number } | null>(null);
    const [motivoAnulacion, setMotivoAnulacion] = useState('');
    const [anulandoPago, setAnulandoPago] = useState(false);

    // ✅ NUEVO: Estados para anular cuentas por cobrar
    const [cuentaAAnular, setCuentaAAnular] = useState<CuentaPorCobrar | null>(null);
    const [motivoCuentaAnulacion, setMotivoCuentaAnulacion] = useState('');
    const [anulandoCuenta, setAnulandoCuenta] = useState(false);

    // Estados para modal de impresión
    const [modalImpresionOpen, setModalImpresionOpen] = useState(false);
    const [cuentaAImprimir, setCuentaAImprimir] = useState<CuentaPorCobrar | null>(null);

    // Estados para modal de impresión de pago individual
    const [modalImpresionPagoOpen, setModalImpresionPagoOpen] = useState(false);
    const [pagoAImprimir, setPagoAImprimir] = useState<Pago | null>(null);

    // Estados para modal de editar fecha de vencimiento
    const [modalEditarFechaOpen, setModalEditarFechaOpen] = useState(false);
    const [cuentaEditarFecha, setCuentaEditarFecha] = useState<CuentaPorCobrar | null>(null);
    const [nuevaFechaVencimiento, setNuevaFechaVencimiento] = useState('');
    const [editandoFecha, setEditandoFecha] = useState(false);

    // ✅ Array de estados disponibles para filtrado (VENCIDO se calcula por fechas, no es un estado real)
    const estadosDisponibles = [
        { valor: 'PENDIENTE', etiqueta: 'Pendiente' },
        { valor: 'PAGADO', etiqueta: 'Pagado' },
        { valor: 'PARCIAL', etiqueta: 'Parcial' },
        { valor: 'ANULADO', etiqueta: 'Anulado' },
    ];

    // Validación defensiva para evitar errores si cuentasPorCobrar es undefined
    if (!cuentasPorCobrar || !cuentasPorCobrar.filtros) {
        return (
            <AppLayout>
                <div className="flex min-h-screen items-center justify-center">
                    <div className="text-center">
                        <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                        <p className="mt-2 text-sm text-muted-foreground">Cargando cuentas por cobrar…</p>
                    </div>
                </div>
            </AppLayout>
        );
    }

    const handleFiltroChange = (field: keyof FiltrosCuentasPorCobrar, value: string | number | boolean) => {
        const nuevosFiltros = { ...filtros, [field]: value };
        setFiltros(nuevosFiltros);

        // Aplicar filtros inmediatamente
        router.get('/ventas/cuentas-por-cobrar', nuevosFiltros as Record<string, string | number | boolean | undefined>, {
            preserveState: true,
            preserveScroll: true,
        });
    };

    const handleBusqueda = () => {
        handleFiltroChange('q', searchInput);
    };

    const handleBusquedaEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            handleBusqueda();
        }
    };

    const limpiarFiltros = () => {
        const filtrosVacios: FiltrosCuentasPorCobrar = {};
        setFiltros(filtrosVacios);
        router.get('/ventas/cuentas-por-cobrar');
    };

    // Filtros rápidos: fusionan cambios en los filtros actuales y vuelven a consultar
    const aplicarFiltrosRapidos = (cambios: Partial<FiltrosCuentasPorCobrar>, quitar: (keyof FiltrosCuentasPorCobrar)[] = []) => {
        const nuevosFiltros: FiltrosCuentasPorCobrar = { ...filtros, ...cambios };
        quitar.forEach((clave) => delete nuevosFiltros[clave]);
        setFiltros(nuevosFiltros);
        router.get('/ventas/cuentas-por-cobrar', nuevosFiltros as Record<string, string | number | boolean | undefined>, {
            preserveState: true,
            preserveScroll: true,
        });
    };

    const fechaISO = (fecha: Date) => {
        const y = fecha.getFullYear();
        const m = String(fecha.getMonth() + 1).padStart(2, '0');
        const d = String(fecha.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    };

    const hoyISO = fechaISO(new Date());
    const en7DiasISO = fechaISO(new Date(Date.now() + 7 * 86400000));
    const chipsRapidos = [
        {
            id: 'todas',
            etiqueta: 'Todas',
            activo: !filtros.solo_vencidas && !filtros.estado && !filtros.fecha_vencimiento_desde && !filtros.fecha_vencimiento_hasta,
            accion: () => aplicarFiltrosRapidos({}, ['solo_vencidas', 'estado', 'fecha_vencimiento_desde', 'fecha_vencimiento_hasta']),
        },
        {
            id: 'vencidas',
            etiqueta: 'Vencidas',
            activo: Boolean(filtros.solo_vencidas),
            accion: () => aplicarFiltrosRapidos({ solo_vencidas: !filtros.solo_vencidas }, filtros.solo_vencidas ? ['solo_vencidas'] : []),
        },
        {
            id: 'semana',
            etiqueta: 'Vencen en 7 días',
            activo: filtros.fecha_vencimiento_desde === hoyISO && filtros.fecha_vencimiento_hasta === en7DiasISO,
            accion: () =>
                filtros.fecha_vencimiento_desde === hoyISO && filtros.fecha_vencimiento_hasta === en7DiasISO
                    ? aplicarFiltrosRapidos({}, ['fecha_vencimiento_desde', 'fecha_vencimiento_hasta'])
                    : aplicarFiltrosRapidos({ fecha_vencimiento_desde: hoyISO, fecha_vencimiento_hasta: en7DiasISO }),
        },
        {
            id: 'pendientes',
            etiqueta: 'Pendientes',
            activo: String(filtros.estado || '').toUpperCase() === 'PENDIENTE',
            accion: () =>
                String(filtros.estado || '').toUpperCase() === 'PENDIENTE'
                    ? aplicarFiltrosRapidos({}, ['estado'])
                    : aplicarFiltrosRapidos({ estado: 'PENDIENTE' }),
        },
        {
            id: 'parciales',
            etiqueta: 'Parciales',
            activo: String(filtros.estado || '').toUpperCase() === 'PARCIAL',
            accion: () =>
                String(filtros.estado || '').toUpperCase() === 'PARCIAL'
                    ? aplicarFiltrosRapidos({}, ['estado'])
                    : aplicarFiltrosRapidos({ estado: 'PARCIAL' }),
        },
    ];

    // Teléfono de contacto de la cuenta (cliente directo o cliente de la venta)
    const telefonoDeCuenta = (cuenta: CuentaPorCobrar) => (cuenta.cliente?.telefono || cuenta.venta?.cliente?.telefono || '').trim();

    // Número para WhatsApp: solo dígitos, con código de Bolivia (591) si son 8 dígitos locales
    const numeroWhatsApp = (telefono: string) => {
        const digitos = telefono.replace(/\D/g, '');
        return digitos.length === 8 ? `591${digitos}` : digitos;
    };

    // Ordenar desde el encabezado: primer clic descendente, segundo clic ascendente
    const ordenarPor = (campo: string) => {
        const esActual = (filtros.sort || 'id') === campo;
        const order: 'asc' | 'desc' = esActual && (filtros.order || 'desc') === 'desc' ? 'asc' : 'desc';
        const nuevosFiltros = { ...filtros, sort: campo, order };
        setFiltros(nuevosFiltros);
        router.get('/ventas/cuentas-por-cobrar', nuevosFiltros as Record<string, string | number | boolean | undefined>, {
            preserveState: true,
            preserveScroll: true,
        });
    };

    // Encabezado ordenable: ↕ tenue; la activa, flecha según la dirección
    const thOrdenable = (campo: string, etiqueta: string, align: 'left' | 'right' = 'left', extra = '') => {
        const activo = (filtros.sort || 'id') === campo;
        const Icono = !activo ? ChevronsUpDown : filtros.order === 'asc' ? ChevronUp : ChevronDown;
        return (
            <th
                className={cn('h-8 p-0 text-[11px] font-medium uppercase tracking-wide whitespace-nowrap text-muted-foreground', extra)}
                aria-sort={activo ? (filtros.order === 'asc' ? 'ascending' : 'descending') : undefined}
            >
                <button
                    type="button"
                    onClick={() => ordenarPor(campo)}
                    className={cn('flex h-8 w-full items-center gap-1 px-2 uppercase transition-colors hover:text-foreground', align === 'right' && 'justify-end', activo && 'text-foreground')}
                    title={`Ordenar por ${etiqueta.toLowerCase()} (otro clic invierte)`}
                >
                    {etiqueta}
                    <Icono className={cn('h-3 w-3', !activo && 'opacity-40')} />
                </button>
            </th>
        );
    };

    // Parámetros de la consulta con los filtros ya aplicados (incluye el texto de búsqueda escrito aunque no se haya pulsado "Buscar")
    const parametrosFiltrados = () => {
        const params = new URLSearchParams();
        Object.entries({ ...filtros, q: searchInput.trim() }).forEach(([clave, valor]) => {
            if (valor !== undefined && valor !== null && valor !== '' && valor !== false) {
                params.append(clave, String(valor));
            }
        });
        return params.toString();
    };

    // Reporte PDF con los filtros y el orden de la lista (sin paginar)
    const generarReporte = () => {
        window.open(`/ventas/cuentas-por-cobrar/reporte?${parametrosFiltrados()}`, '_blank');
    };

    // Descarga Excel (.xlsx) con los mismos filtros y orden de la tabla
    const exportarExcel = () => {
        window.location.href = `/ventas/cuentas-por-cobrar/exportar-excel?${parametrosFiltrados()}`;
    };

    const handleAbrirModalPago =(cuenta: CuentaPorCobrar) => {
        // Cargar cuentas del cliente ANTES de abrir el modal
        cargarCuentasDelCliente(cuenta.cliente_id);

        // Esperar un tick para asegurar que cuentasDelCliente se actualice antes de abrir
        setTimeout(() => {
            setCuentaSeleccionadaPago(cuenta);
            setMostrarModalPago(true);
        }, 50);
    };

    const cargarCuentasDelCliente = async (clienteId?: number) => {
        if (!clienteId) return;
        try {
            // Filtrar cuentas pendientes del cliente actual de los datos que ya tenemos
            // Incluir todas las cuentas del cliente, no solo las pendientes
            const cuentasPendientes = cuentasPorCobrar.cuentas_por_cobrar.data.filter((c) => c.cliente_id === clienteId);
            const cuentasFormateadas = cuentasPendientes.map((c) => ({
                id: c.id,
                venta_id: c.venta_id,
                numero_venta: c.venta?.numero || `#${c.venta_id}`,
                referencia_documento: (c as any).referencia_documento || '',
                fecha_venta: c.venta?.numero || '',
                monto_original: c.monto_original,
                saldo_pendiente: c.saldo_pendiente,
                fecha_vencimiento: c.fecha_vencimiento,
                dias_vencido: c.dias_vencido,
                estado: c.estado,
            }));
            setCuentasDelCliente(cuentasFormateadas);
        } catch (error) {
            console.error('Error cargando cuentas del cliente:', error);
        }
    };

    const handlePagoRegistrado = () => {
        // Recargar la página para actualizar los datos
        router.get('/ventas/cuentas-por-cobrar');
    };

    const handleAnularPago = async () => {
        if (!pagoAAnular) return;

        try {
            setAnulandoPago(true);
            const response = await fetch(`/ventas/cuentas-por-cobrar/${pagoAAnular.cuenta_id}/anular-pago/${pagoAAnular.id}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    motivo: motivoAnulacion,
                }),
            });

            const data = await response.json();

            if (data.success) {
                toast.success(`Cobro de ${formatCurrency(Number(pagoAAnular.monto))} anulado`);
                setPagoAAnular(null);
                setMotivoAnulacion('');
                router.get('/ventas/cuentas-por-cobrar');
            } else {
                toast.error(data.message || 'Error al anular el pago');
            }
        } catch (error) {
            console.error('Error anulando pago:', error);
            toast.error('Error al anular el pago');
        } finally {
            setAnulandoPago(false);
        }
    };

    // ✅ NUEVO: Anular cuenta por cobrar completa
    const handleAnularCuenta = async () => {
        if (!cuentaAAnular) return;

        try {
            setAnulandoCuenta(true);
            const response = await fetch(`/ventas/cuentas-por-cobrar/${cuentaAAnular.id}/anular`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    motivo: motivoCuentaAnulacion,
                }),
            });

            const data = await response.json();

            if (data.success) {
                toast.success(`Cuenta por cobrar #${cuentaAAnular.id} anulada`);
                setCuentaAAnular(null);
                setMotivoCuentaAnulacion('');
                router.get('/ventas/cuentas-por-cobrar');
            } else {
                toast.error(data.message || 'Error al anular la cuenta');
            }
        } catch (error) {
            console.error('Error anulando cuenta:', error);
            toast.error('Error al anular la cuenta');
        } finally {
            setAnulandoCuenta(false);
        }
    };

    // ✅ NUEVO: Guardar nueva fecha de vencimiento
    const handleGuardarFechaVencimiento = async () => {
        if (!cuentaEditarFecha || !nuevaFechaVencimiento) return;

        try {
            setEditandoFecha(true);
            const response = await fetch(`/ventas/cuentas-por-cobrar/${cuentaEditarFecha.id}/actualizar-fecha-vencimiento`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    fecha_vencimiento: nuevaFechaVencimiento,
                }),
            });

            const data = await response.json();

            if (data.success) {
                toast.success(`Fecha de vencimiento actualizada al ${formatDate(nuevaFechaVencimiento)}`);
                setModalEditarFechaOpen(false);
                setCuentaEditarFecha(null);
                setNuevaFechaVencimiento('');
                router.get('/ventas/cuentas-por-cobrar');
            } else {
                toast.error(data.message || 'Error al actualizar la fecha');
            }
        } catch (error) {
            console.error('Error actualizando fecha:', error);
            toast.error('Error al actualizar la fecha de vencimiento');
        } finally {
            setEditandoFecha(false);
        }
    };

    // Estado de la cuenta: color + icono + texto (nunca solo color)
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

    const EstadoBadgeComponent = ({ estado }: { estado: string }) => {
        const info = ESTADO_CUENTA[(estado || '').toUpperCase().trim()] ?? ESTADO_CUENTA.PENDIENTE;
        const Icono = info.icon;
        return (
            <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium', info.className)}>
                <Icono className="h-3 w-3" />
                {info.label}
            </span>
        );
    };

    // Estado de un pago (cobro)
    const ESTADO_PAGO: Record<string, { icon: LucideIcon; className: string }> = {
        CONFIRMADO: { icon: CheckCheck, className: 'text-emerald-700 dark:text-emerald-400' },
        PENDIENTE: { icon: Clock, className: 'text-blue-700 dark:text-blue-400' },
        PROCESANDO: { icon: Clock, className: 'text-amber-700 dark:text-amber-400' },
        ANULADO: { icon: XCircle, className: 'text-red-600 dark:text-red-400' },
        RECHAZADO: { icon: XCircle, className: 'text-red-600 dark:text-red-400' },
    };

    const EstadoPagoBadgeComponent = ({ estado }: { estado?: string }) => {
        if (!estado) return null;
        const info = ESTADO_PAGO[estado.toUpperCase()];
        const Icono = info?.icon;
        return (
            <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium', info?.className ?? 'text-muted-foreground')}>
                {Icono && <Icono className="h-3 w-3" />}
                {estado.charAt(0) + estado.slice(1).toLowerCase()}
            </span>
        );
    };

    // Acento de urgencia en el borde izquierdo de la fila (sin pintar la fila entera; solo las críticas llevan tinte)
    const getRowColorClass = (diasVencido: number, estado: string) => {
        const e = (estado || '').toUpperCase().trim();
        const base = 'border-l-2 transition-colors hover:bg-muted/40';
        if (e === 'PAGADO') return cn(base, 'border-l-emerald-500');
        if (e === 'ANULADO') return cn(base, 'border-l-border text-muted-foreground');
        if (diasVencido > 30) return cn(base, 'border-l-red-600 bg-red-500/5');
        if (diasVencido > 15) return cn(base, 'border-l-orange-500');
        if (diasVencido > 0) return cn(base, 'border-l-amber-400');
        return cn(base, 'border-l-blue-400');
    };

    // Días vencido: chip de urgencia (rojo > 30, naranja > 15, ámbar > 0, verde al día)
    const UrgenciaBadgeComponent = ({ diasVencido }: { diasVencido: number }) => {
        const info =
            diasVencido > 30
                ? { icon: AlertTriangle, className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300' }
                : diasVencido > 15
                  ? { icon: AlertCircle, className: 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-300' }
                  : diasVencido > 0
                    ? { icon: Clock, className: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300' }
                    : { icon: CheckCircle2, className: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300' };
        const Icono = info.icon;
        return (
            <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums', info.className)}>
                <Icono className="h-3 w-3" />
                {diasVencido > 0 ? `${diasVencido} d` : 'Al día'}
            </span>
        );
    };

    const estaCerrada = (cuenta: CuentaPorCobrar) => ['PAGADO', 'ANULADO'].includes((cuenta.estado || '').toUpperCase());

    const paginacion = cuentasPorCobrar.cuentas_por_cobrar;
    const desde = paginacion.total > 0 ? (paginacion.current_page - 1) * paginacion.per_page + 1 : 0;
    const hasta = Math.min(paginacion.current_page * paginacion.per_page, paginacion.total);
    const irAPagina = (page: number) => router.get('/ventas/cuentas-por-cobrar', { ...filtros, page } as Record<string, string | number | boolean | undefined>, { preserveScroll: true });
    const paginas = Array.from({ length: Math.min(5, paginacion.last_page) }, (_, i) => {
        const actual = paginacion.current_page;
        const ultima = paginacion.last_page;
        if (ultima <= 5 || actual <= 3) return i + 1;
        if (actual >= ultima - 2) return ultima - 4 + i;
        return actual - 2 + i;
    });
    const hayFiltros = Object.entries(filtros).some(([k, v]) => !['sort', 'order', 'per_page', 'page'].includes(k) && v !== undefined && v !== '' && v !== false);

    const TRAMOS = [
        { clave: 'vigente', etiqueta: 'Por vencer', color: 'bg-emerald-500' },
        { clave: 'd1_30', etiqueta: '1–30 días', color: 'bg-amber-400' },
        { clave: 'd31_60', etiqueta: '31–60 días', color: 'bg-orange-500' },
        { clave: 'd61_90', etiqueta: '61–90 días', color: 'bg-red-500' },
        { clave: 'd90_mas', etiqueta: 'Más de 90', color: 'bg-red-800' },
    ] as const;
    const resumen = cuentasPorCobrar.resumen_filtrado;
    const antiguedad = resumen?.antiguedad;
    const totalAntiguedad = antiguedad ? TRAMOS.reduce((acc, t) => acc + Number(antiguedad[t.clave] || 0), 0) : 0;

    const itemMenu = 'flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground';
    const th = 'h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
    const textarea =
        'w-full resize-none rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50 dark:bg-input/30';

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Cuentas por Cobrar', href: '/ventas/cuentas-por-cobrar' },
            ]}
        >
            <Head title="Cuentas por Cobrar" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Cuentas por cobrar"
                    description="Lo que te deben los clientes por ventas a crédito y créditos manuales."
                    actions={
                        <Button size="sm" className="h-8 gap-1.5" onClick={() => router.visit('/admin/creditos/crear')}>
                            <Plus className="h-3.5 w-3.5" /> Crear crédito manual
                        </Button>
                    }
                />

                {/* KPIs (de todas las cuentas, no dependen de los filtros) */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <StatTile
                        className="md:col-span-1"
                        label="Total por cobrar"
                        value={formatCurrency(cuentasPorCobrar.estadisticas.monto_total_pendiente)}
                        icon={Wallet}
                        accent="blue"
                    />
                    <StatTile className="md:col-span-1" label="Monto vencido" value={formatCurrency(cuentasPorCobrar.estadisticas.monto_total_vencido)} icon={AlertTriangle} accent="red" />
                    <StatTile className="md:col-span-1" label="Cuentas vencidas" value={cuentasPorCobrar.estadisticas.cuentas_vencidas} icon={CalendarX} accent="orange" />
                    <StatTile
                        className="md:col-span-1"
                        label="Promedio de días de pago"
                        value={cuentasPorCobrar.estadisticas.promedio_dias_pago}
                        hint="días desde la venta hasta el cobro"
                        icon={Timer}
                        accent="violet"
                    />
                </div>

                {/* Filtros */}
                <div className="space-y-2.5 rounded-lg border bg-card p-2.5 shadow-xs">
                    <div role="tablist" aria-label="Filtros rápidos" className="flex flex-wrap items-center gap-1.5">
                        {chipsRapidos.map((chip) => (
                            <button
                                key={chip.id}
                                type="button"
                                role="tab"
                                aria-selected={chip.activo}
                                onClick={chip.accion}
                                className={cn(
                                    'inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium transition-colors',
                                    chip.activo
                                        ? chip.id === 'vencidas'
                                            ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                                            : 'border-transparent bg-primary text-primary-foreground'
                                        : 'border-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                                )}
                            >
                                {chip.etiqueta}
                            </button>
                        ))}
                    </div>

                    <div className="grid grid-cols-1 items-end gap-2.5 border-t pt-2.5 sm:grid-cols-2 lg:grid-cols-6">
                        {/* Un solo buscador: cliente (nombre o código), número de cuenta o venta, referencia, usuario */}
                        <Field label="Buscar" htmlFor="cxc_q" className="lg:col-span-2">
                            <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    id="cxc_q"
                                    type="search"
                                    value={searchInput}
                                    onChange={(e) => setSearchInput(e.target.value)}
                                    onKeyDown={handleBusquedaEnter}
                                    placeholder="Cliente, ID de cuenta o venta, referencia… · Enter busca"
                                    className={cn(inputDenso, 'pl-8')}
                                />
                            </div>
                        </Field>

                        <Field label="Cliente" htmlFor="cliente">
                            <SearchSelect
                                id="cliente"
                                size="sm"
                                placeholder="Todos los clientes"
                                value={filtros.cliente_id || ''}
                                options={cuentasPorCobrar.datosParaFiltros.clientes.map((cliente) => ({
                                    value: cliente.id,
                                    label: cliente.nombre,
                                    description: cliente.codigo_cliente,
                                }))}
                                onChange={(value) => handleFiltroChange('cliente_id', value)}
                                allowClear={true}
                                emptyText="No se encontraron clientes"
                                searchPlaceholder="Buscar clientes..."
                            />
                        </Field>

                        <Field label="Estado" htmlFor="cxc_estado">
                            <select id="cxc_estado" value={filtros.estado || ''} onChange={(e) => handleFiltroChange('estado', e.target.value)} className={inputDenso}>
                                <option value="">Todos</option>
                                {estadosDisponibles.map((estado) => (
                                    <option key={estado.valor} value={estado.valor}>
                                        {estado.etiqueta}
                                    </option>
                                ))}
                            </select>
                        </Field>

                        <Field label="Vence desde" htmlFor="cxc_desde">
                            <input
                                id="cxc_desde"
                                type="date"
                                value={filtros.fecha_vencimiento_desde || ''}
                                onChange={(e) => handleFiltroChange('fecha_vencimiento_desde', e.target.value)}
                                className={inputDenso}
                            />
                        </Field>

                        <Field label="Vence hasta" htmlFor="cxc_hasta">
                            <input
                                id="cxc_hasta"
                                type="date"
                                value={filtros.fecha_vencimiento_hasta || ''}
                                onChange={(e) => handleFiltroChange('fecha_vencimiento_hasta', e.target.value)}
                                className={inputDenso}
                            />
                        </Field>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                        <div>
                            {hayFiltros && (
                                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5" onClick={limpiarFiltros}>
                                    <RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros
                                </Button>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={exportarExcel} title="Descarga en Excel lo que muestra la tabla">
                                <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={generarReporte} title="Reporte PDF de lo que muestra la tabla">
                                <Printer className="h-3.5 w-3.5" /> Reporte PDF
                            </Button>
                            <Button type="button" size="sm" className="h-8 gap-1.5" onClick={handleBusqueda}>
                                <Search className="h-3.5 w-3.5" /> Buscar
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Resultado de los filtros: totales + antigüedad del saldo */}
                {resumen && (
                    <BentoCard title="Resultado de los filtros" icon={BarChart3} accent="cyan" bodyClassName="space-y-3 p-3">
                        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {[
                                { k: 'Cuentas', v: resumen.cuentas, clase: '' },
                                { k: 'Monto original', v: formatCurrency(resumen.monto_original), clase: '' },
                                { k: 'Saldo por cobrar', v: formatCurrency(resumen.saldo_pendiente), clase: 'text-blue-700 dark:text-blue-400' },
                                { k: `Vencido (${resumen.cuentas_vencidas})`, v: formatCurrency(resumen.vencido), clase: 'text-red-600 dark:text-red-400' },
                            ].map((d) => (
                                <div key={d.k}>
                                    <dt className="text-xs text-muted-foreground">{d.k}</dt>
                                    <dd className={cn('font-mono text-base font-semibold tabular-nums', d.clase)}>{d.v}</dd>
                                </div>
                            ))}
                        </dl>

                        {antiguedad && totalAntiguedad > 0 && (
                            <div className="border-t pt-3">
                                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Antigüedad del saldo</p>
                                <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                                    {TRAMOS.map((t) => {
                                        const monto = Number(antiguedad[t.clave] || 0);
                                        return monto > 0 ? (
                                            <div key={t.clave} className={t.color} style={{ width: `${(monto / totalAntiguedad) * 100}%` }} title={`${t.etiqueta}: ${formatCurrency(monto)}`} />
                                        ) : null;
                                    })}
                                </div>
                                <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-5">
                                    {TRAMOS.map((t) => (
                                        <div key={t.clave} className="flex items-center gap-1.5">
                                            <span className={cn('h-2 w-2 shrink-0 rounded-full', t.color)} />
                                            <span className="text-muted-foreground">{t.etiqueta}</span>
                                            <span className="ml-auto font-mono font-medium tabular-nums">{formatCurrency(Number(antiguedad[t.clave] || 0))}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </BentoCard>
                )}

                {/* Tabla de cuentas */}
                <BentoCard
                    title="Cuentas"
                    icon={CreditCard}
                    accent="blue"
                    bodyClassName="p-0"
                    aside={<span className="text-xs text-muted-foreground tabular-nums">{paginacion.total > 0 ? `${desde}–${hasta} de ${paginacion.total}` : 'Sin resultados'}</span>}
                >
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="sticky top-0 z-10 border-b bg-card">
                                <tr>
                                    {thOrdenable('id', 'Folio')}
                                    <th className={th}>Venta / Ref.</th>
                                    <th className={th}>Cliente</th>
                                    {thOrdenable('monto_original', 'Monto orig.', 'right')}
                                    {thOrdenable('saldo_pendiente', 'Saldo', 'right', 'bg-blue-500/10 text-blue-700 dark:text-blue-300')}
                                    {thOrdenable('created_at', 'Creación')}
                                    {thOrdenable('estado', 'Estado')}
                                    {thOrdenable('fecha_vencimiento', 'Vence')}
                                    <th className={cn(th, 'text-center')}>Vencido</th>
                                    <th className={cn(th, 'text-right')}>
                                        <span className="sr-only">Acciones</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y tabular-nums">
                                {paginacion.data.length === 0 && (
                                    <tr>
                                        <td colSpan={10} className="px-3 py-12 text-center">
                                            <CreditCard className="mx-auto h-7 w-7 text-muted-foreground" />
                                            <p className="mt-2 text-sm font-medium">No hay cuentas por cobrar</p>
                                            <p className="mt-0.5 text-xs text-muted-foreground">No se encontraron cuentas con los filtros aplicados.</p>
                                        </td>
                                    </tr>
                                )}
                                {paginacion.data.map((cuenta) => {
                                    const situacion = situacionVencimiento(cuenta);
                                    const cliente = cuenta.cliente || cuenta.venta?.cliente;
                                    const cerrada = estaCerrada(cuenta);
                                    const anulada = (cuenta.estado || '').toUpperCase() === 'ANULADO';
                                    const pagos = cuenta.pagos ?? [];
                                    const expandida = expandedRows.has(cuenta.id);
                                    return (
                                        <React.Fragment key={cuenta.id}>
                                            <tr className={getRowColorClass(cuenta.dias_vencido, cuenta.estado)}>
                                                <td className="px-2 py-1.5 align-top whitespace-nowrap">
                                                    <a
                                                        href={`/ventas/cuentas-por-cobrar/${cuenta.id}/show`}
                                                        className="font-mono text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                                        title="Abrir el detalle de la cuenta"
                                                    >
                                                        #{cuenta.id}
                                                    </a>
                                                </td>
                                                <td className="px-2 py-1.5 align-top whitespace-nowrap">
                                                    {cuenta.venta_id ? (
                                                        <a
                                                            href={`/ventas/${cuenta.venta_id}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                                            title="Ver la venta en otra pestaña"
                                                        >
                                                            {cuenta.venta?.numero || `Venta #${cuenta.venta_id}`}
                                                            <ExternalLink className="h-3 w-3" />
                                                        </a>
                                                    ) : (
                                                        <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px] text-muted-foreground">Crédito manual</span>
                                                    )}
                                                    {cuenta.referencia_documento && <div className="mt-0.5 text-[11px] text-muted-foreground">{cuenta.referencia_documento}</div>}
                                                </td>
                                                <td className="max-w-56 px-2 py-1.5 align-top">
                                                    <div className="truncate font-medium" title={cliente?.nombre}>
                                                        {cliente?.nombre || <span className="text-muted-foreground">Sin cliente</span>}
                                                    </div>
                                                    {cliente?.codigo_cliente && <div className="font-mono text-[11px] text-muted-foreground">{cliente.codigo_cliente}</div>}
                                                </td>
                                                <td className="px-2 py-1.5 text-right align-top font-mono text-xs whitespace-nowrap text-muted-foreground">
                                                    {formatCurrency(Number(cuenta.monto_original))}
                                                </td>
                                                <td className="bg-blue-500/5 px-2 py-1.5 text-right align-top font-mono font-semibold whitespace-nowrap">
                                                    <span className={Number(cuenta.saldo_pendiente) > 0 && !anulada ? 'text-blue-700 dark:text-blue-400' : 'text-muted-foreground'}>
                                                        {formatCurrency(Number(cuenta.saldo_pendiente))}
                                                    </span>
                                                </td>
                                                <td className="px-2 py-1.5 align-top text-xs whitespace-nowrap text-muted-foreground">{formatDate(cuenta.created_at)}</td>
                                                <td className="px-2 py-1.5 align-top whitespace-nowrap">
                                                    <EstadoBadgeComponent estado={cuenta.estado} />
                                                </td>
                                                <td className="px-2 py-1.5 align-top whitespace-nowrap">
                                                    <div className="text-xs">{formatDate(cuenta.fecha_vencimiento)}</div>
                                                    <div className={cn('text-[11px]', situacion.clase)}>{situacion.texto}</div>
                                                </td>
                                                <td className="px-2 py-1.5 text-center align-top whitespace-nowrap">
                                                    {!cerrada ? <UrgenciaBadgeComponent diasVencido={cuenta.dias_vencido} /> : <span className="text-muted-foreground">—</span>}
                                                </td>
                                                <td className="px-2 py-1 align-top">
                                                    <div className="flex items-center justify-end gap-1">
                                                        {!cerrada && (
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                onClick={() => handleAbrirModalPago(cuenta)}
                                                                className="h-7 gap-1 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                                                            >
                                                                <Banknote className="h-3.5 w-3.5" /> Abonar
                                                            </Button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setCuentaAImprimir(cuenta);
                                                                setModalImpresionOpen(true);
                                                            }}
                                                            title="Imprimir"
                                                            aria-label={`Imprimir cuenta #${cuenta.id}`}
                                                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                                        >
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </button>
                                                        {pagos.length > 0 && (
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleRowExpanded(cuenta.id)}
                                                                title={expandida ? 'Ocultar cobros' : 'Ver cobros'}
                                                                aria-expanded={expandida}
                                                                className={cn(
                                                                    'inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                                                                    expandida && 'bg-accent text-accent-foreground',
                                                                )}
                                                            >
                                                                {pagos.length}
                                                                {expandida ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={(e) => abrirMenu(cuenta.id, e.currentTarget)}
                                                            title="Más opciones"
                                                            aria-label={`Más opciones de la cuenta #${cuenta.id}`}
                                                            aria-haspopup="menu"
                                                            aria-expanded={menuAbiertoId === cuenta.id}
                                                            className={cn(
                                                                'inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                                                                menuAbiertoId === cuenta.id && 'bg-accent text-accent-foreground',
                                                            )}
                                                        >
                                                            <MoreHorizontal className="h-4 w-4" />
                                                        </button>

                                                        {/* Menú (en <body>, posición fija junto al botón) */}
                                                        {menuAbiertoId === cuenta.id &&
                                                            menuPos &&
                                                            createPortal(
                                                                <div
                                                                    ref={menuRef}
                                                                    role="menu"
                                                                    style={{ position: 'fixed', ...menuPos }}
                                                                    className="z-[60] w-56 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setMenuAbiertoId(null);
                                                                            router.visit(`/ventas/cuentas-por-cobrar/${cuenta.id}/show`);
                                                                        }}
                                                                        className={itemMenu}
                                                                    >
                                                                        <Eye className="h-3.5 w-3.5 text-muted-foreground" /> Ver detalle
                                                                    </button>

                                                                    {/* Contacto con el cliente (si tiene teléfono) */}
                                                                    {telefonoDeCuenta(cuenta) && (
                                                                        <>
                                                                            <div className="-mx-1 my-1 h-px bg-border" />
                                                                            <a href={`tel:${telefonoDeCuenta(cuenta)}`} onClick={() => setMenuAbiertoId(null)} className={itemMenu}>
                                                                                <Phone className="h-3.5 w-3.5 text-muted-foreground" /> Llamar
                                                                                <span className="ml-auto font-mono text-[11px] text-muted-foreground">{telefonoDeCuenta(cuenta)}</span>
                                                                            </a>
                                                                            <a
                                                                                href={`https://wa.me/${numeroWhatsApp(telefonoDeCuenta(cuenta))}`}
                                                                                target="_blank"
                                                                                rel="noopener noreferrer"
                                                                                onClick={() => setMenuAbiertoId(null)}
                                                                                className={cn(itemMenu, 'text-emerald-700 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-400')}
                                                                            >
                                                                                <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                                                                            </a>
                                                                        </>
                                                                    )}

                                                                    {!cerrada && (
                                                                        <>
                                                                            <div className="-mx-1 my-1 h-px bg-border" />
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setCuentaEditarFecha(cuenta);
                                                                                    setNuevaFechaVencimiento(String(cuenta.fecha_vencimiento || '').slice(0, 10));
                                                                                    setModalEditarFechaOpen(true);
                                                                                    setMenuAbiertoId(null);
                                                                                }}
                                                                                className={itemMenu}
                                                                            >
                                                                                <Calendar className="h-3.5 w-3.5 text-muted-foreground" /> Cambiar vencimiento
                                                                            </button>
                                                                        </>
                                                                    )}

                                                                    {!anulada && (
                                                                        <>
                                                                            <div className="-mx-1 my-1 h-px bg-border" />
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setCuentaAAnular(cuenta);
                                                                                    setMenuAbiertoId(null);
                                                                                }}
                                                                                className={cn(itemMenu, 'text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400')}
                                                                            >
                                                                                <Ban className="h-3.5 w-3.5" /> Anular cuenta
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                </div>,
                                                                document.body,
                                                            )}
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Historial de cobros de la cuenta */}
                                            {expandida && pagos.length > 0 && (
                                                <tr className="bg-muted/30">
                                                    <td colSpan={10} className="px-3 py-2">
                                                        <div className="overflow-hidden rounded-md border bg-card">
                                                            <div className="flex items-center gap-1.5 border-b px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                                                <Receipt className="h-3.5 w-3.5" /> Cobros de la cuenta #{cuenta.id}
                                                            </div>
                                                            <table className="w-full text-xs">
                                                                <tbody className="divide-y">
                                                                    {pagos.map((pago) => {
                                                                        const pagoAnulado = (pago.estado || '').toUpperCase() === 'ANULADO';
                                                                        return (
                                                                            <tr key={pago.id} className={pagoAnulado ? 'text-muted-foreground' : ''}>
                                                                                <td className="w-20 px-3 py-1.5 font-mono text-muted-foreground">#{pago.id}</td>
                                                                                <td className="w-24 px-3 py-1.5 whitespace-nowrap">{formatDate(pago.fecha_pago)}</td>
                                                                                <td className={cn('w-32 px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap', !pagoAnulado && 'text-emerald-700 dark:text-emerald-400', pagoAnulado && 'line-through')}>
                                                                                    {formatCurrency(Number(pago.monto))}
                                                                                </td>
                                                                                <td className="px-3 py-1.5 whitespace-nowrap">{pago.tipo_pago?.nombre || 'Sin tipo'}</td>
                                                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                                                    <EstadoPagoBadgeComponent estado={pago.estado} />
                                                                                </td>
                                                                                <td className="max-w-xs truncate px-3 py-1.5 text-muted-foreground" title={pago.observaciones}>
                                                                                    {pago.observaciones}
                                                                                </td>
                                                                                <td className="w-20 px-2 py-1 text-right whitespace-nowrap">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => {
                                                                                            setPagoAImprimir(pago);
                                                                                            setModalImpresionPagoOpen(true);
                                                                                        }}
                                                                                        title="Imprimir cobro"
                                                                                        aria-label={`Imprimir cobro #${pago.id}`}
                                                                                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                                                                    >
                                                                                        <Printer className="h-3.5 w-3.5" />
                                                                                    </button>
                                                                                    {!pagoAnulado && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => setPagoAAnular({ id: pago.id, monto: pago.monto, cuenta_id: cuenta.id })}
                                                                                            title="Anular cobro"
                                                                                            aria-label={`Anular cobro #${pago.id}`}
                                                                                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-red-500/10 hover:text-red-600"
                                                                                        >
                                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                                        </button>
                                                                                    )}
                                                                                </td>
                                                                            </tr>
                                                                        );
                                                                    })}
                                                                </tbody>
                                                            </table>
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

                    {/* Paginación */}
                    {paginacion.data.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-2">
                            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                                <span className="tabular-nums">
                                    Mostrando {desde}–{hasta} de {paginacion.total} cuentas
                                </span>
                                <label className="flex items-center gap-1.5">
                                    Por página
                                    <select
                                        value={filtros.per_page || paginacion.per_page}
                                        onChange={(e) => handleFiltroChange('per_page', e.target.value)}
                                        className="h-7 rounded-md border border-input bg-transparent px-1.5 text-xs text-foreground shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30"
                                    >
                                        {[25, 50, 100, 250].map((n) => (
                                            <option key={n} value={n}>
                                                {n}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            {paginacion.last_page > 1 && (
                                <nav aria-label="Paginación" className="flex items-center gap-1">
                                    {[
                                        { icono: ChevronsLeft, pagina: 1, titulo: 'Primera página', deshabilitado: paginacion.current_page === 1 },
                                        { icono: ChevronLeft, pagina: paginacion.current_page - 1, titulo: 'Página anterior', deshabilitado: paginacion.current_page === 1 },
                                    ].map(({ icono: Icono, pagina, titulo, deshabilitado }) => (
                                        <button key={titulo} type="button" title={titulo} aria-label={titulo} disabled={deshabilitado} onClick={() => irAPagina(pagina)} className={botonPagina}>
                                            <Icono className="h-3.5 w-3.5" />
                                        </button>
                                    ))}
                                    {paginas.map((n) => (
                                        <button
                                            key={n}
                                            type="button"
                                            onClick={() => irAPagina(n)}
                                            aria-current={n === paginacion.current_page ? 'page' : undefined}
                                            className={cn(botonPagina, n === paginacion.current_page && 'border-transparent bg-primary text-primary-foreground hover:bg-primary')}
                                        >
                                            {n}
                                        </button>
                                    ))}
                                    {[
                                        { icono: ChevronRight, pagina: paginacion.current_page + 1, titulo: 'Página siguiente' },
                                        { icono: ChevronsRight, pagina: paginacion.last_page, titulo: 'Última página' },
                                    ].map(({ icono: Icono, pagina, titulo }) => (
                                        <button
                                            key={titulo}
                                            type="button"
                                            title={titulo}
                                            aria-label={titulo}
                                            disabled={paginacion.current_page === paginacion.last_page}
                                            onClick={() => irAPagina(pagina)}
                                            className={botonPagina}
                                        >
                                            <Icono className="h-3.5 w-3.5" />
                                        </button>
                                    ))}
                                </nav>
                            )}
                        </div>
                    )}
                </BentoCard>

                {/* Modal para Registrar Pago */}
                <RegistrarPagoModal
                    show={mostrarModalPago}
                    onHide={() => {
                        setMostrarModalPago(false);
                        setCuentaSeleccionadaPago(null);
                    }}
                    clienteId={cuentaSeleccionadaPago?.cliente_id || 0}
                    cuentaPorCobrar={cuentaSeleccionadaPago || undefined}
                    onPagoRegistrado={handlePagoRegistrado}
                    tipo="ventas"
                    tipos_pago={cuentasPorCobrar?.tipos_pago || []}
                />

                {/* Confirmación: anular un cobro */}
                {pagoAAnular && (
                    <Dialog
                        open={!!pagoAAnular}
                        onOpenChange={() => {
                            if (anulandoPago) return;
                            setPagoAAnular(null);
                            setMotivoAnulacion('');
                        }}
                    >
                        <DialogContent className="sm:max-w-md">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2 text-base">
                                    <Ban className="h-4 w-4 text-red-600 dark:text-red-400" /> Anular cobro
                                </DialogTitle>
                                <DialogDescription>
                                    Se anula el cobro de <strong className="font-mono text-foreground">{formatCurrency(Number(pagoAAnular.monto))}</strong> y ese monto vuelve al saldo de la
                                    cuenta. No se puede deshacer.
                                </DialogDescription>
                            </DialogHeader>
                            <Field label="Motivo (opcional)" htmlFor="motivo_pago">
                                <textarea
                                    id="motivo_pago"
                                    value={motivoAnulacion}
                                    onChange={(e) => setMotivoAnulacion(e.target.value)}
                                    placeholder="Ej: cobro registrado por error"
                                    className={textarea}
                                    rows={3}
                                    disabled={anulandoPago}
                                />
                            </Field>
                            <DialogFooter className="border-t pt-3">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8"
                                    onClick={() => {
                                        setPagoAAnular(null);
                                        setMotivoAnulacion('');
                                    }}
                                    disabled={anulandoPago}
                                >
                                    Cancelar
                                </Button>
                                <Button type="button" variant="destructive" size="sm" className="h-8 gap-1.5" onClick={handleAnularPago} disabled={anulandoPago}>
                                    {anulandoPago ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                                    {anulandoPago ? 'Anulando…' : 'Anular cobro'}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                )}

                {/* Confirmación: anular la cuenta completa */}
                {cuentaAAnular && (
                    <Dialog
                        open={!!cuentaAAnular}
                        onOpenChange={() => {
                            if (anulandoCuenta) return;
                            setCuentaAAnular(null);
                            setMotivoCuentaAnulacion('');
                        }}
                    >
                        <DialogContent className="sm:max-w-md">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2 text-base">
                                    <Ban className="h-4 w-4 text-red-600 dark:text-red-400" /> Anular cuenta por cobrar #{cuentaAAnular.id}
                                </DialogTitle>
                                <DialogDescription>La cuenta deja de cobrarse y se revierten sus movimientos. No se puede deshacer.</DialogDescription>
                            </DialogHeader>
                            <dl className="divide-y rounded-md border text-sm">
                                <div className="flex justify-between gap-3 px-3 py-1.5">
                                    <dt className="text-xs text-muted-foreground">Cliente</dt>
                                    <dd className="truncate font-medium">{cuentaAAnular.cliente?.nombre || cuentaAAnular.venta?.cliente?.nombre || 'Sin cliente'}</dd>
                                </div>
                                <div className="flex justify-between gap-3 px-3 py-1.5">
                                    <dt className="text-xs text-muted-foreground">Saldo que se anula</dt>
                                    <dd className="font-mono font-semibold text-red-600 tabular-nums dark:text-red-400">{formatCurrency(Number(cuentaAAnular.saldo_pendiente))}</dd>
                                </div>
                            </dl>
                            <Field label="Motivo" htmlFor="motivo_cuenta" required>
                                <textarea
                                    id="motivo_cuenta"
                                    value={motivoCuentaAnulacion}
                                    onChange={(e) => setMotivoCuentaAnulacion(e.target.value)}
                                    placeholder="Ej: crédito incobrable, acuerdo con el cliente…"
                                    className={textarea}
                                    rows={3}
                                    disabled={anulandoCuenta}
                                />
                            </Field>
                            <DialogFooter className="border-t pt-3">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8"
                                    onClick={() => {
                                        setCuentaAAnular(null);
                                        setMotivoCuentaAnulacion('');
                                    }}
                                    disabled={anulandoCuenta}
                                >
                                    Cancelar
                                </Button>
                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="sm"
                                    className="h-8 gap-1.5"
                                    onClick={handleAnularCuenta}
                                    disabled={anulandoCuenta || !motivoCuentaAnulacion.trim()}
                                >
                                    {anulandoCuenta ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                                    {anulandoCuenta ? 'Anulando…' : 'Anular cuenta'}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                )}

                {/* Impresión: cuenta por cobrar */}
                {cuentaAImprimir && (
                    <OutputSelectionModal
                        isOpen={modalImpresionOpen}
                        onClose={() => {
                            setModalImpresionOpen(false);
                            setCuentaAImprimir(null);
                        }}
                        documentoId={cuentaAImprimir.id}
                        tipoDocumento="cuenta-por-cobrar"
                        documentoInfo={{
                            numero: `Cuenta #${cuentaAImprimir.id}`,
                            fecha: formatDate(cuentaAImprimir.fecha_vencimiento),
                            monto: cuentaAImprimir.saldo_pendiente,
                        }}
                    />
                )}

                {/* Impresión: un cobro */}
                {pagoAImprimir && (
                    <OutputSelectionModal
                        isOpen={modalImpresionPagoOpen}
                        onClose={() => {
                            setModalImpresionPagoOpen(false);
                            setPagoAImprimir(null);
                        }}
                        documentoId={pagoAImprimir.id}
                        tipoDocumento="pago"
                        documentoInfo={{
                            numero: `Pago #${pagoAImprimir.id}`,
                            fecha: formatDate(pagoAImprimir.fecha_pago),
                            monto: pagoAImprimir.monto,
                        }}
                    />
                )}

                {/* Cambiar fecha de vencimiento */}
                <Dialog open={modalEditarFechaOpen} onOpenChange={(abierto) => !editandoFecha && setModalEditarFechaOpen(abierto)}>
                    <DialogContent className="sm:max-w-md">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 text-base">
                                <Calendar className="h-4 w-4 text-muted-foreground" /> Cambiar fecha de vencimiento
                            </DialogTitle>
                            <DialogDescription>Los días vencidos se recalculan con la nueva fecha.</DialogDescription>
                        </DialogHeader>

                        {cuentaEditarFecha && (
                            <div className="space-y-3">
                                <dl className="divide-y rounded-md border text-sm">
                                    <div className="flex justify-between gap-3 px-3 py-1.5">
                                        <dt className="text-xs text-muted-foreground">Cuenta</dt>
                                        <dd className="font-mono">#{cuentaEditarFecha.id}</dd>
                                    </div>
                                    <div className="flex justify-between gap-3 px-3 py-1.5">
                                        <dt className="text-xs text-muted-foreground">Cliente</dt>
                                        <dd className="truncate font-medium">{cuentaEditarFecha.cliente?.nombre || cuentaEditarFecha.venta?.cliente?.nombre || 'Sin cliente'}</dd>
                                    </div>
                                    <div className="flex justify-between gap-3 px-3 py-1.5">
                                        <dt className="text-xs text-muted-foreground">Saldo</dt>
                                        <dd className="font-mono font-semibold text-blue-700 tabular-nums dark:text-blue-400">{formatCurrency(Number(cuentaEditarFecha.saldo_pendiente))}</dd>
                                    </div>
                                    <div className="flex justify-between gap-3 px-3 py-1.5">
                                        <dt className="text-xs text-muted-foreground">Vence actualmente</dt>
                                        <dd>{formatDate(cuentaEditarFecha.fecha_vencimiento)}</dd>
                                    </div>
                                </dl>

                                <Field label="Nueva fecha de vencimiento" htmlFor="nueva_fecha" required>
                                    <input
                                        id="nueva_fecha"
                                        type="date"
                                        value={nuevaFechaVencimiento}
                                        onChange={(e) => setNuevaFechaVencimiento(e.target.value)}
                                        className={inputDenso}
                                        min={hoyISO}
                                    />
                                </Field>
                            </div>
                        )}

                        <DialogFooter className="border-t pt-3">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8"
                                onClick={() => {
                                    setModalEditarFechaOpen(false);
                                    setCuentaEditarFecha(null);
                                    setNuevaFechaVencimiento('');
                                }}
                                disabled={editandoFecha}
                            >
                                Cancelar
                            </Button>
                            <Button type="button" size="sm" className="h-8 gap-1.5" onClick={handleGuardarFechaVencimiento} disabled={!nuevaFechaVencimiento || editandoFecha}>
                                {editandoFecha && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                {editandoFecha ? 'Guardando…' : 'Guardar fecha'}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </div>
        </AppLayout>
    );
};

export default CuentasPorCobrarIndex;
