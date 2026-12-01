import AppLayout from '@/layouts/app-layout';
import RegistrarPagoModal from '@/presentation/components/clientes/RegistrarPagoModal';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Alert, AlertDescription } from '@/presentation/components/ui/alert';
import { Badge } from '@/presentation/components/ui/badge';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import { Input } from '@/presentation/components/ui/input';
import SearchSelect from '@/presentation/components/ui/search-select'; // ✅ NUEVO
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/presentation/components/ui/select';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, router } from '@inertiajs/react';
import {
    AlertCircle,
    AlertTriangle,
    Calendar,
    CheckCheck,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    CreditCard,
    Eye,
    FileSpreadsheet,
    FileText,
    MessageCircle,
    MoreVertical,
    Phone,
    Plus,
    Printer,
    Trash2,
    XCircle,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';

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
    if (estado === 'ANULADO') return { texto: 'Anulada', clase: 'text-gray-500' };
    if (estado === 'PAGADO' || Number(cuenta.saldo_pendiente) <= 0) return { texto: 'Cobrada', clase: 'text-green-700 dark:text-green-400' };
    if (!cuenta.fecha_vencimiento) return { texto: 'Sin fecha', clase: 'text-gray-500' };

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const dias = Math.round((fechaLocal(cuenta.fecha_vencimiento).getTime() - hoy.getTime()) / 86_400_000);

    if (dias < 0) return { texto: `Vencida hace ${-dias} ${-dias === 1 ? 'día' : 'días'}`, clase: 'font-semibold text-red-600 dark:text-red-400' };
    if (dias === 0) return { texto: 'Vence hoy', clase: 'font-semibold text-amber-600 dark:text-amber-400' };
    if (dias <= 7) return { texto: `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`, clase: 'text-amber-600 dark:text-amber-400' };
    return { texto: `Vence en ${dias} días`, clase: 'text-gray-500 dark:text-gray-400' };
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
    console.log('CuentasPorCobrarIndex props:', cuentasPorCobrar);
    // Inicializar hooks con valores por defecto seguros
    const filtrosDefault: FiltrosCuentasPorCobrar = {};
    const [filtros, setFiltros] = useState<FiltrosCuentasPorCobrar>(cuentasPorCobrar?.filtros || filtrosDefault);
    const [searchInput, setSearchInput] = useState<string>(cuentasPorCobrar?.filtros?.q || '');
    const [modalDetalle, setModalDetalle] = useState<{ isOpen: boolean; cuenta?: CuentaPorCobrar }>({ isOpen: false });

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
        const ANCHO = 192; // w-48
        const ALTO = 140; // alto aproximado del menú (3 opciones)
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
                        <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Cargando...</h2>
                        <p className="text-gray-600 dark:text-gray-400">Por favor espere mientras se cargan los datos.</p>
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

    // Encabezado ordenable: muestra la flecha solo en la columna activa
    const thOrdenable = (campo: string, etiqueta: string) => {
        const activo = (filtros.sort || 'id') === campo;
        const Icono = activo && filtros.order === 'asc' ? ChevronUp : ChevronDown;
        return (
            <th className="px-2 py-2 text-left text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                <button
                    type="button"
                    onClick={() => ordenarPor(campo)}
                    className={`inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-white ${activo ? 'text-gray-900 dark:text-white' : ''}`}
                    title={`Ordenar por ${etiqueta}`}
                >
                    {etiqueta}
                    <Icono className={`h-3 w-3 ${activo ? 'opacity-100' : 'opacity-30'}`} />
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
            console.log('✅ Modal abierto con cuenta preseleccionada:', {
                cuenta_id: cuenta.id,
                cliente_id: cuenta.cliente_id,
                saldo: cuenta.saldo_pendiente,
            });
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
            console.log('✅ Cuentas cargadas para cliente:', { clienteId, cantidad: cuentasFormateadas.length, cuentas: cuentasFormateadas });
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
                toast.success(`✅ Pago de ${formatCurrency(pagoAAnular.monto)} anulado exitosamente`);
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
                toast.success(
                    `✅ Cuenta por cobrar #${cuentaAAnular.id} anulada exitosamente (Monto: ${formatCurrency(cuentaAAnular.saldo_pendiente)})`,
                );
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
                toast.success(`✅ Fecha de vencimiento actualizada a ${new Date(nuevaFechaVencimiento).toLocaleDateString('es-BO')}`);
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

    // ✅ MEJORADO: Función para obtener color y icono del estado de la cuenta
    const getEstadoBadgeInfo = (estado: string) => {
        // Normalizar a mayúscula para comparación
        const estadoNormalizado = (estado || '').toUpperCase().trim();

        const estadoMap = {
            PENDIENTE: {
                variant: 'default' as const,
                bgColor: 'bg-blue-100 dark:bg-blue-900/30',
                textColor: 'text-blue-800 dark:text-blue-200',
                borderColor: 'border-blue-300 dark:border-blue-700',
                icon: Clock,
                label: 'Pendiente',
            },
            PAGADO: {
                variant: 'default' as const,
                bgColor: 'bg-green-100 dark:bg-green-900/30',
                textColor: 'text-green-800 dark:text-green-200',
                borderColor: 'border-green-300 dark:border-green-700',
                icon: CheckCircle2,
                label: 'Pagado',
            },
            PARCIAL: {
                variant: 'default' as const,
                bgColor: 'bg-amber-100 dark:bg-amber-900/30',
                textColor: 'text-amber-800 dark:text-amber-200',
                borderColor: 'border-amber-300 dark:border-amber-700',
                icon: Clock,
                label: 'Parcial',
            },
            ANULADO: {
                variant: 'destructive' as const,
                bgColor: 'bg-red-100 dark:bg-red-900/30',
                textColor: 'text-red-800 dark:text-red-200',
                borderColor: 'border-red-300 dark:border-red-700',
                icon: XCircle,
                label: 'Anulado',
            },
        };
        return estadoMap[estadoNormalizado as keyof typeof estadoMap] || estadoMap['PENDIENTE'];
    };

    // ✅ Componente para renderizar Badge con icono mejorado
    const EstadoBadgeComponent = ({ estado }: { estado: string }) => {
        const info = getEstadoBadgeInfo(estado);
        const IconComponent = info.icon;
        // Mostrar el estado en mayúscula
        const estadoDisplay = (estado || '').toUpperCase();

        return (
            <span className={`text-xs rounded-full inline-flex items-center gap-1 px-2 py-1 ${info.bgColor} ${info.textColor} ${info.borderColor}`}>
                <IconComponent className="h-4 w-4" />
                <span>{estadoDisplay}</span>
            </span>
        );
    };

    // ✅ MEJORADO: Función para mostrar el estado del pago con iconos
    const getEstadoPagoBadgeInfo = (estado?: string) => {
        if (!estado) return null;

        const estadoMap = {
            CONFIRMADO: {
                bgColor: 'bg-green-100 dark:bg-green-900/30',
                textColor: 'text-green-800 dark:text-green-200',
                borderColor: 'border-green-300 dark:border-green-700',
                icon: CheckCheck,
                label: 'Confirmado',
            },
            PENDIENTE: {
                bgColor: 'bg-blue-100 dark:bg-blue-900/30',
                textColor: 'text-blue-800 dark:text-blue-200',
                borderColor: 'border-blue-300 dark:border-blue-700',
                icon: Clock,
                label: 'Pendiente',
            },
            ANULADO: {
                bgColor: 'bg-red-100 dark:bg-red-900/30',
                textColor: 'text-red-800 dark:text-red-200',
                borderColor: 'border-red-300 dark:border-red-700',
                icon: XCircle,
                label: 'Anulado',
            },
            RECHAZADO: {
                bgColor: 'bg-red-100 dark:bg-red-900/30',
                textColor: 'text-red-800 dark:text-red-200',
                borderColor: 'border-red-300 dark:border-red-700',
                icon: XCircle,
                label: 'Rechazado',
            },
            PROCESANDO: {
                bgColor: 'bg-amber-100 dark:bg-amber-900/30',
                textColor: 'text-amber-800 dark:text-amber-200',
                borderColor: 'border-amber-300 dark:border-amber-700',
                icon: Clock,
                label: 'Procesando',
            },
        };
        return estadoMap[estado as keyof typeof estadoMap] || null;
    };

    // ✅ Componente para renderizar Badge de pago con icono
    const EstadoPagoBadgeComponent = ({ estado }: { estado?: string }) => {
        if (!estado) return null;
        const info = getEstadoPagoBadgeInfo(estado);
        if (!info) return <Badge variant="outline">{estado}</Badge>;

        const IconComponent = info.icon;

        return (
            <span className={`inline-flex items-center gap-2 rounded-full border px-1 py-1 ${info.bgColor} ${info.textColor} ${info.borderColor}`}>
                <IconComponent className="h-4 w-4" />
                <span>{estado}</span>
            </span>
        );
    };

    // ✅ NUEVO: Función para obtener color de fila según días vencido
    const getRowColorClass = (diasVencido: number, estado: string) => {
        // Acento de estado en el borde izquierdo (sin fondos de color en toda la fila; solo las críticas llevan tinte)
        const estadoNormalizado = (estado || '').toUpperCase().trim();
        const base = 'border-l-2 hover:bg-neutral-50 dark:hover:bg-neutral-800/50';

        if (estadoNormalizado === 'PAGADO') return `${base} border-l-green-500`;
        if (estadoNormalizado === 'ANULADO') return `${base} border-l-neutral-300 dark:border-l-neutral-600`;
        if (diasVencido > 30) return `${base} border-l-red-600 bg-red-50/40 dark:bg-red-950/10`;
        if (diasVencido > 15) return `${base} border-l-orange-500`;
        if (diasVencido > 0) return `${base} border-l-yellow-500`;
        return `${base} border-l-blue-400`;
    };

    // Color, icono y texto de urgencia según días vencido
    const textoVencida = (dias: number) => `Vencida hace ${dias} ${dias === 1 ? 'día' : 'días'}`;

    const getUrgenciaInfo = (diasVencido: number) => {
        if (diasVencido > 30) {
            return {
                bgColor: 'bg-red-100 dark:bg-red-900/30',
                textColor: 'text-red-800 dark:text-red-200',
                borderColor: 'border-red-300 dark:border-red-700',
                icon: AlertTriangle,
                label: textoVencida(diasVencido),
            };
        }
        if (diasVencido > 15) {
            return {
                bgColor: 'bg-amber-100 dark:bg-amber-900/30',
                textColor: 'text-amber-800 dark:text-amber-200',
                borderColor: 'border-amber-300 dark:border-amber-700',
                icon: AlertCircle,
                label: textoVencida(diasVencido),
            };
        }
        if (diasVencido > 0) {
            return {
                bgColor: 'bg-yellow-100 dark:bg-yellow-900/30',
                textColor: 'text-yellow-800 dark:text-yellow-200',
                borderColor: 'border-yellow-300 dark:border-yellow-700',
                icon: Clock,
                label: textoVencida(diasVencido),
            };
        }
        return {
            bgColor: 'bg-green-100 dark:bg-green-900/30',
            textColor: 'text-green-800 dark:text-green-200',
            borderColor: 'border-green-300 dark:border-green-700',
            icon: CheckCircle2,
            label: 'Al día',
        };
    };

    const UrgenciaBadgeComponent = ({ diasVencido }: { diasVencido: number }) => {
        const info = getUrgenciaInfo(diasVencido);
        const IconComponent = info.icon;

        return (
            <span className={`inline-flex items-start gap-1 rounded-full px-2 py-1 text-xs ${info.bgColor} ${info.textColor} ${info.borderColor}`}>
                <IconComponent className="h-4 w-4" />
                <span>{info.label}</span>
            </span>
        );
    };

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Cuentas por Cobrar', href: '/ventas/cuentas-por-cobrar' },
            ]}
        >
            <Head title="Cuentas por Cobrar" />

            <div className="space-y-2 p-2">
                {/* Header */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-lg font-semibold tracking-tight text-gray-900 dark:text-white">Cuentas por Cobrar</h1>
                        <p className="text-xs text-gray-500 dark:text-gray-400">Gestión de deudas de clientes</p>
                    </div>
                    <Button onClick={() => router.visit('/admin/creditos/crear')} className="flex items-center gap-2">
                        <Plus className="h-4 w-4" />
                        Crear Crédito Manual
                    </Button>
                </div>

                {/* Estadísticas Rápidas */}
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4">
                    <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="rounded-md bg-neutral-100 p-2 dark:bg-neutral-800">
                            <CreditCard className="h-5 w-5 text-neutral-700 dark:text-neutral-300" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Total Pendiente</p>
                            <p className="text-xl font-semibold tabular-nums text-gray-900 dark:text-white">
                                {formatCurrency(cuentasPorCobrar.estadisticas.monto_total_pendiente)}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="rounded-md bg-neutral-100 p-2 dark:bg-neutral-800">
                            <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Vencidas</p>
                            <p className="text-xl font-semibold tabular-nums text-red-600">{formatCurrency(cuentasPorCobrar.estadisticas.monto_total_vencido)}</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="rounded-md bg-neutral-100 p-2 dark:bg-neutral-800">
                            <CreditCard className="h-5 w-5 text-neutral-700 dark:text-neutral-300" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Cuentas Vencidas</p>
                            <p className="text-xl font-semibold tabular-nums text-gray-900 dark:text-white">{cuentasPorCobrar.estadisticas.cuentas_vencidas}</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="rounded-md bg-neutral-100 p-2 dark:bg-neutral-800">
                            <CreditCard className="h-5 w-5 text-neutral-700 dark:text-neutral-300" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Promedio Días</p>
                            <p className="text-xl font-semibold tabular-nums text-gray-900 dark:text-white">{cuentasPorCobrar.estadisticas.promedio_dias_pago}</p>
                        </div>
                    </div>
                </div>

                {/* Filtros */}
                <div className="border-t border-gray-200 p-2 dark:border-neutral-800">
                    <div className="flex flex-wrap gap-2">
                        {chipsRapidos.map((chip) => (
                            <button
                                key={chip.id}
                                type="button"
                                onClick={chip.accion}
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                                    chip.activo
                                        ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900'
                                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-gray-300 dark:hover:bg-neutral-800'
                                }`}
                            >
                                {chip.etiqueta}
                            </button>
                        ))}
                    </div>

                    <div className="mt-2 mb-2 grid grid-cols-2 items-end gap-2 md:grid-cols-6">
                        {/* Un solo buscador: cliente (nombre o código), número de cuenta o venta, referencia, usuario */}
                        <div className="col-span-2 space-y-1">
                            <label className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Buscar</label>
                            <Input
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                onKeyPress={handleBusquedaEnter}
                                placeholder="Cliente, ID cuenta, ID venta, referencia, usuario..."
                                className="h-8 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                            />
                        </div>

                        {/* Cliente: selector con búsqueda (se mantiene de la versión actual) */}
                        <div className="space-y-1">
                            <label className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Cliente</label>
                            <SearchSelect
                                id="cliente"
                                label="Cliente"
                                placeholder="Seleccione un cliente"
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
                        </div>

                        <div className="space-y-1">
                            <label className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">Estado</label>
                            <Select
                                value={filtros.estado || 'all'}
                                onValueChange={(value) => handleFiltroChange('estado', value === 'all' ? '' : value)}
                            >
                                <SelectTrigger className="h-8 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-white">
                                    <SelectValue placeholder="Seleccionar estado..." />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Todos</SelectItem>
                                    {estadosDisponibles.map((estado) => (
                                        <SelectItem key={estado.valor} value={estado.valor}>
                                            {estado.etiqueta}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Rango de vencimiento */}
                        <div className="space-y-1">
                            <label className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                                <span className="inline-block h-2 w-2 rounded-full bg-blue-500"></span>
                                Vence desde
                            </label>
                            <Input
                                type="date"
                                value={filtros.fecha_vencimiento_desde || ''}
                                onChange={(e) => handleFiltroChange('fecha_vencimiento_desde', e.target.value)}
                                className="h-8 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                                <span className="inline-block h-2 w-2 rounded-full bg-green-500"></span>
                                Vence hasta
                            </label>
                            <Input
                                type="date"
                                value={filtros.fecha_vencimiento_hasta || ''}
                                onChange={(e) => handleFiltroChange('fecha_vencimiento_hasta', e.target.value)}
                                className="h-8 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                            />
                        </div>
                    </div>

                    <div className="mt-1 flex justify-between gap-3">
                        <Button onClick={limpiarFiltros} variant="outline">
                            🔄 Limpiar Filtros
                        </Button>
                        <div className="flex gap-3">
                            <Button onClick={exportarExcel} variant="outline" className="flex items-center gap-2">
                                <FileSpreadsheet className="h-4 w-4" />
                                Exportar Excel
                            </Button>
                            <Button onClick={generarReporte} variant="outline" className="flex items-center gap-2">
                                <Printer className="h-4 w-4" />
                                📄 Generar Reporte
                            </Button>
                            <Button onClick={handleBusqueda} className="bg-neutral-900 px-6 text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200">
                                🔍 Buscar
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Resumen de lo que muestra la tabla (responde a los filtros) */}
                {cuentasPorCobrar.resumen_filtrado && (
                    <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm dark:border-neutral-800 dark:bg-neutral-800/60">
                        <span className="text-gray-600 dark:text-gray-400">
                            Resultado: <strong className="text-gray-900 dark:text-white">{cuentasPorCobrar.resumen_filtrado.cuentas}</strong> cuentas
                        </span>
                        <span className="text-gray-600 dark:text-gray-400">
                            Monto original: <strong className="text-gray-900 dark:text-white">{formatCurrency(cuentasPorCobrar.resumen_filtrado.monto_original)}</strong>
                        </span>
                        <span className="text-gray-600 dark:text-gray-400">
                            Saldo pendiente: <strong className="text-gray-900 dark:text-white">{formatCurrency(cuentasPorCobrar.resumen_filtrado.saldo_pendiente)}</strong>
                        </span>
                        <span className="text-gray-600 dark:text-gray-400">
                            Vencido:{' '}
                            <strong className="text-red-600 dark:text-red-400">
                                {formatCurrency(cuentasPorCobrar.resumen_filtrado.vencido)} ({cuentasPorCobrar.resumen_filtrado.cuentas_vencidas})
                            </strong>
                        </span>
                    </div>
                )}

                {/* Antigüedad del saldo pendiente de lo filtrado */}
                {cuentasPorCobrar.resumen_filtrado?.antiguedad && (
                    <div className="mb-3 rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
                        {(() => {
                            const tramos = [
                                { clave: 'vigente', etiqueta: 'Por vencer', color: 'bg-green-500' },
                                { clave: 'd1_30', etiqueta: '1–30 días', color: 'bg-yellow-400' },
                                { clave: 'd31_60', etiqueta: '31–60 días', color: 'bg-orange-500' },
                                { clave: 'd61_90', etiqueta: '61–90 días', color: 'bg-red-500' },
                                { clave: 'd90_mas', etiqueta: 'Más de 90 días', color: 'bg-red-800' },
                            ] as const;
                            const antig = cuentasPorCobrar.resumen_filtrado!.antiguedad!;
                            const total = tramos.reduce((acc, t) => acc + Number(antig[t.clave] || 0), 0);
                            return (
                                <>
                                    <p className="mb-2 text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">Antigüedad del saldo</p>
                                    <div className="flex h-3 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-neutral-800">
                                        {tramos.map((t) => {
                                            const monto = Number(antig[t.clave] || 0);
                                            return monto > 0 ? (
                                                <div
                                                    key={t.clave}
                                                    className={t.color}
                                                    style={{ width: `${total > 0 ? (monto / total) * 100 : 0}%` }}
                                                    title={`${t.etiqueta}: ${formatCurrency(monto)}`}
                                                />
                                            ) : null;
                                        })}
                                    </div>
                                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                                        {tramos.map((t) => (
                                            <div key={t.clave} className="flex items-center gap-2">
                                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${t.color}`} />
                                                <span className="text-gray-600 dark:text-gray-400">{t.etiqueta}</span>
                                                <span className="ml-auto font-semibold text-gray-900 dark:text-white">{formatCurrency(Number(antig[t.clave] || 0))}</span>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                )}

                {/* Tabla de Cuentas por Cobrar */}
                <div>
                    <div className="overflow-y-auto overflow-x-visible rounded-lg border border-gray-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
                        <table className="min-w-full divide-y divide-gray-200 dark:divide-neutral-800">
                            <thead className="sticky top-0 z-10 border-b border-gray-200 bg-gray-50 dark:border-neutral-800 dark:bg-neutral-950/60">
                                <tr className="text-[11px] font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                                    {thOrdenable('id', 'Folio')}
                                    <th className="px-2 py-2 text-left">Venta / Ref.</th>
                                    <th className="px-2 py-2 text-left">Cliente</th>
                                    {thOrdenable('monto_original', 'Monto O.')}
                                    {thOrdenable('saldo_pendiente', 'Saldo')}
                                    {thOrdenable('created_at', 'Creación')}
                                    {thOrdenable('estado', 'Estado')}
                                    {thOrdenable('fecha_vencimiento', 'Vence')}
                                    <th className="px-2 py-2 text-center">Días vencido</th>
                                    <th className="px-2 py-2 text-right">Acciones</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200 bg-white tabular-nums dark:divide-neutral-800 dark:bg-neutral-900">
                                {cuentasPorCobrar.cuentas_por_cobrar.data.map((cuenta) => {
                                    const situacion = situacionVencimiento(cuenta);
                                    const cliente = cuenta.cliente || cuenta.venta?.cliente;
                                    return (
                                    <React.Fragment key={cuenta.id}>
                                        <tr className={`${getRowColorClass(cuenta.dias_vencido, cuenta.estado)} text-xs transition-colors duration-150`}>
                                            <td className="px-2 py-2 whitespace-nowrap text-gray-900 dark:text-white">#{cuenta.id}</td>
                                            <td className="px-2 py-2 whitespace-nowrap">
                                                {cuenta.venta_id ? (
                                                    <a
                                                        href={`/ventas/${cuenta.venta_id}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                                                        title="Ver la venta en otra pestaña"
                                                    >
                                                        {cuenta.venta?.numero || `Venta #${cuenta.venta_id}`}
                                                    </a>
                                                ) : (
                                                    <span className="text-xs text-gray-500 dark:text-gray-400">Crédito manual</span>
                                                )}
                                                {cuenta.referencia_documento && (
                                                    <div className="text-xs text-gray-500 dark:text-gray-400">{cuenta.referencia_documento}</div>
                                                )}
                                            </td>
                                            <td className="px-2 py-2 text-gray-900 dark:text-white">
                                                {cliente?.nombre || 'Sin cliente'}
                                                {cliente?.codigo_cliente && (
                                                    <div className="text-xs text-gray-500 dark:text-gray-400">{cliente.codigo_cliente}</div>
                                                )}
                                            </td>
                                            <td className="px-2 py-2 text-right whitespace-nowrap text-gray-700 dark:text-gray-300">
                                                {formatCurrency(Number(cuenta.monto_original))}
                                            </td>
                                            <td className="px-2 py-2 text-right font-semibold whitespace-nowrap text-gray-900 dark:text-white">
                                                {formatCurrency(Number(cuenta.saldo_pendiente))}
                                            </td>
                                            <td className="px-2 py-2 whitespace-nowrap text-gray-700 dark:text-gray-300">{formatDate(cuenta.created_at)}</td>
                                            <td className="px-2 py-2 text-center whitespace-nowrap">
                                                <EstadoBadgeComponent estado={cuenta.estado} />
                                            </td>
                                            <td className="px-2 py-2 whitespace-nowrap">
                                                <div className="text-gray-900 dark:text-white">{formatDate(cuenta.fecha_vencimiento)}</div>
                                                <div className={`text-xs ${situacion.clase}`}>{situacion.texto}</div>
                                            </td>
                                            <td className="px-2 py-2 text-center whitespace-nowrap">
                                                {!['ANULADO', 'PAGADO'].includes(cuenta.estado.toUpperCase()) && (
                                                    <UrgenciaBadgeComponent diasVencido={cuenta.dias_vencido} />
                                                )}
                                            </td>
                                            <td className="px-2 py-2 text-right text-sm font-medium text-center">
                                                <div className="flex justify-end space-x-1">
                                                    {cuenta.estado !== 'PAGADO' && cuenta.estado.toUpperCase() !== 'anulado'.toUpperCase() && (
                                                        <Button
                                                            size="sm"
                                                            onClick={() => handleAbrirModalPago(cuenta)}
                                                            className="bg-green-600 text-white hover:bg-green-700"
                                                        >
                                                            Abonar 💵
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() => {
                                                            setCuentaAImprimir(cuenta);
                                                            setModalImpresionOpen(true);
                                                        }}
                                                        title="Imprimir"
                                                        className="text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-neutral-800"
                                                    >
                                                        <Printer className="h-4 w-4" />
                                                    </Button>
                                                    {/* ✅ NUEVO: Menú popup con opciones adicionales */}
                                                    <div>
                                                        {/* Menú Popup (en <body>, posición fija junto al botón) */}
                                                        {menuAbiertoId === cuenta.id && menuPos && createPortal(
                                                            <div
                                                                ref={menuRef}
                                                                style={{ position: 'fixed', ...menuPos }}
                                                                className="z-[60] w-48 rounded-lg border border-gray-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-800"
                                                            >
                                                                <div className="py-1">
                                                                    {/* Opción: Ver Detalles */}
                                                                    <button
                                                                        onClick={() => {
                                                                            setModalDetalle({ isOpen: true, cuenta });
                                                                            setMenuAbiertoId(null);
                                                                        }}
                                                                        className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-neutral-800"
                                                                    >
                                                                        <Eye className="h-4 w-4" />
                                                                        Ver Detalles
                                                                    </button>

                                                                    {/* Opción: Pantalla completa de la cuenta */}
                                                                    <button
                                                                        onClick={() => {
                                                                            setMenuAbiertoId(null);
                                                                            router.visit(`/ventas/cuentas-por-cobrar/${cuenta.id}/show`);
                                                                        }}
                                                                        className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-neutral-800"
                                                                    >
                                                                        <FileText className="h-4 w-4" />
                                                                        Abrir detalle completo
                                                                    </button>

                                                                    {/* Opciones de contacto con el cliente (si tiene teléfono) */}
                                                                    {telefonoDeCuenta(cuenta) && (
                                                                        <>
                                                                            <a
                                                                                href={`tel:${telefonoDeCuenta(cuenta)}`}
                                                                                onClick={() => setMenuAbiertoId(null)}
                                                                                className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-neutral-800"
                                                                            >
                                                                                <Phone className="h-4 w-4" />
                                                                                Llamar ({telefonoDeCuenta(cuenta)})
                                                                            </a>
                                                                            <a
                                                                                href={`https://wa.me/${numeroWhatsApp(telefonoDeCuenta(cuenta))}`}
                                                                                target="_blank"
                                                                                rel="noopener noreferrer"
                                                                                onClick={() => setMenuAbiertoId(null)}
                                                                                className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-900/20"
                                                                            >
                                                                                <MessageCircle className="h-4 w-4" />
                                                                                WhatsApp
                                                                            </a>
                                                                        </>
                                                                    )}

                                                                    {/* Opción: Cambiar Fecha */}
                                                                    <button
                                                                        onClick={() => {
                                                                            setCuentaEditarFecha(cuenta);
                                                                            setNuevaFechaVencimiento(cuenta.fecha_vencimiento);
                                                                            setModalEditarFechaOpen(true);
                                                                            setMenuAbiertoId(null);
                                                                        }}
                                                                        className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-900/20"
                                                                    >
                                                                        <Calendar className="h-4 w-4" />
                                                                        Cambiar Fecha Vencimiento
                                                                    </button>

                                                                    {/* Opción: Anular - Condicional */}
                                                                    {cuenta.estado !== 'ANULADO' && (
                                                                        <button
                                                                            onClick={() => {
                                                                                setCuentaAAnular(cuenta);
                                                                                setMenuAbiertoId(null);
                                                                            }}
                                                                            className="flex w-full items-center gap-2 border-t border-gray-200 px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:border-neutral-800 dark:text-red-400 dark:hover:bg-red-900/20"
                                                                        >
                                                                            <XCircle className="h-4 w-4" />
                                                                            Anular Cuenta
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>,
                                                            document.body,
                                                        )}
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            onClick={(e) => abrirMenu(cuenta.id, e.currentTarget)}
                                                            title="Más opciones"
                                                            aria-expanded={menuAbiertoId === cuenta.id}
                                                        >
                                                            <MoreVertical className="h-4 w-4" />
                                                        </Button>
                                                    </div>
                                                    {cuenta.pagos && cuenta.pagos.length > 0 && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            onClick={() => toggleRowExpanded(cuenta.id)}
                                                            title={expandedRows.has(cuenta.id) ? 'Ocultar pagos' : 'Mostrar pagos'}
                                                        >
                                                            {expandedRows.has(cuenta.id) ? (
                                                                <ChevronUp className="h-4 w-4" />
                                                            ) : (
                                                                <ChevronDown className="h-4 w-4" />
                                                            )}
                                                        </Button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                        {expandedRows.has(cuenta.id) && cuenta.pagos && cuenta.pagos.length > 0 && (
                                            <tr className="bg-gray-50 dark:bg-neutral-800/50">
                                                <td colSpan={10} className="px-6 py-4">
                                                    <div className="space-y-2">
                                                        <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
                                                            Historial de Cobros
                                                        </h4>
                                                        <div className="space-y-2">
                                                            {cuenta.pagos.map((pago) => (
                                                                <div
                                                                    key={pago.id}
                                                                    className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900"
                                                                >
                                                                    <div className="flex-1">
                                                                        <div className="mb-1 flex items-center gap-2">
                                                                            <p>Folio: {pago.id} | </p>
                                                                            <p className="text-sm font-medium text-gray-900 dark:text-white">
                                                                                {formatCurrency(pago.monto)}
                                                                            </p>
                                                                            {/* ✅ MEJORADO: Mostrar estado del pago con icono */}
                                                                            <EstadoPagoBadgeComponent estado={pago.estado} />
                                                                        </div>
                                                                        <p className="text-xs text-gray-500 dark:text-gray-400">
                                                                            {formatDate(pago.fecha_pago)} - {pago.tipo_pago?.nombre || 'Sin tipo'}
                                                                        </p>
                                                                    </div>
                                                                    <div className="flex items-center gap-2">
                                                                        {pago.observaciones && (
                                                                            <p className="max-w-xs truncate text-xs text-gray-500 dark:text-gray-400">
                                                                                {pago.observaciones}
                                                                            </p>
                                                                        )}
                                                                        <Button
                                                                            size="sm"
                                                                            variant="ghost"
                                                                            onClick={() => {
                                                                                setPagoAImprimir(pago);
                                                                                setModalImpresionPagoOpen(true);
                                                                            }}
                                                                            className="text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-neutral-800"
                                                                            title="Imprimir pago"
                                                                        >
                                                                            <Printer className="h-4 w-4" />
                                                                        </Button>
                                                                        <Button
                                                                            size="sm"
                                                                            variant="ghost"
                                                                            onClick={() =>
                                                                                setPagoAAnular({
                                                                                    id: pago.id,
                                                                                    monto: pago.monto,
                                                                                    cuenta_id: cuenta.id,
                                                                                })
                                                                            }
                                                                            className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-900/20"
                                                                            title=""
                                                                        >
                                                                            <Trash2 className="h-4 w-4" />
                                                                        </Button>
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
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

                    {cuentasPorCobrar.cuentas_por_cobrar.data.length === 0 && (
                        <div className="py-12 text-center">
                            <CreditCard className="mx-auto h-12 w-12 text-gray-400 dark:text-gray-600" />
                            <h3 className="mt-2 text-sm font-medium text-gray-900 dark:text-white">No hay cuentas por cobrar</h3>
                            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">No se encontraron cuentas con los filtros aplicados.</p>
                        </div>
                    )}

                    {/* ✅ NUEVO: Componente de Paginación */}
                    {cuentasPorCobrar.cuentas_por_cobrar.data.length > 0 && (
                        <div className="flex items-center justify-between gap-4 border-t border-gray-200 px-6 py-4 dark:border-neutral-800">
                            {/* Info de Paginación */}
                            <div className="text-sm text-gray-600 dark:text-gray-400">
                                Mostrando{' '}
                                <span className="font-semibold text-gray-900 dark:text-white">
                                    {(cuentasPorCobrar.cuentas_por_cobrar.current_page - 1) * cuentasPorCobrar.cuentas_por_cobrar.per_page + 1}
                                </span>{' '}
                                a{' '}
                                <span className="font-semibold text-gray-900 dark:text-white">
                                    {Math.min(
                                        cuentasPorCobrar.cuentas_por_cobrar.current_page * cuentasPorCobrar.cuentas_por_cobrar.per_page,
                                        cuentasPorCobrar.cuentas_por_cobrar.total,
                                    )}
                                </span>{' '}
                                de <span className="font-semibold text-gray-900 dark:text-white">{cuentasPorCobrar.cuentas_por_cobrar.total}</span>{' '}
                                cuentas
                            </div>

                            {/* Selector de Registros por Página */}
                            <div className="flex items-center gap-2">
                                <label className="text-sm text-gray-600 dark:text-gray-400">Por página:</label>
                                <select
                                    value={filtros.per_page || cuentasPorCobrar.cuentas_por_cobrar.per_page}
                                    onChange={(e) => handleFiltroChange('per_page', e.target.value)}
                                    className="h-8 rounded-md border border-gray-300 px-2 text-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                                >
                                    <option value="25">25</option>
                                    <option value="50">50</option>
                                    <option value="100">100</option>
                                    <option value="250">250</option>
                                </select>
                            </div>

                            {/* Botones de Paginación */}
                            <div className="flex items-center gap-1">
                                {/* Primera Página */}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={cuentasPorCobrar.cuentas_por_cobrar.current_page === 1}
                                    onClick={() => router.get('/ventas/cuentas-por-cobrar', { ...filtros, page: 1 }, { preserveScroll: true })}
                                >
                                    {'<<'}
                                </Button>

                                {/* Anterior */}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={cuentasPorCobrar.cuentas_por_cobrar.current_page === 1}
                                    onClick={() =>
                                        router.get(
                                            '/ventas/cuentas-por-cobrar',
                                            { ...filtros, page: cuentasPorCobrar.cuentas_por_cobrar.current_page - 1 },
                                            { preserveScroll: true },
                                        )
                                    }
                                >
                                    {'<'}
                                </Button>

                                {/* Números de Página */}
                                <div className="flex items-center gap-1">
                                    {Array.from(
                                        {
                                            length: Math.min(5, cuentasPorCobrar.cuentas_por_cobrar.last_page),
                                        },
                                        (_, i) => {
                                            const currentPage = cuentasPorCobrar.cuentas_por_cobrar.current_page;
                                            const lastPage = cuentasPorCobrar.cuentas_por_cobrar.last_page;
                                            let pageNum;

                                            if (lastPage <= 5) {
                                                pageNum = i + 1;
                                            } else if (currentPage <= 3) {
                                                pageNum = i + 1;
                                            } else if (currentPage >= lastPage - 2) {
                                                pageNum = lastPage - 4 + i;
                                            } else {
                                                pageNum = currentPage - 2 + i;
                                            }

                                            return pageNum;
                                        },
                                    ).map((pageNum) => (
                                        <Button
                                            key={pageNum}
                                            variant={pageNum === cuentasPorCobrar.cuentas_por_cobrar.current_page ? 'default' : 'outline'}
                                            size="sm"
                                            onClick={() =>
                                                router.get('/ventas/cuentas-por-cobrar', { ...filtros, page: pageNum }, { preserveScroll: true })
                                            }
                                        >
                                            {pageNum}
                                        </Button>
                                    ))}
                                </div>

                                {/* Siguiente */}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={cuentasPorCobrar.cuentas_por_cobrar.current_page === cuentasPorCobrar.cuentas_por_cobrar.last_page}
                                    onClick={() =>
                                        router.get(
                                            '/ventas/cuentas-por-cobrar',
                                            { ...filtros, page: cuentasPorCobrar.cuentas_por_cobrar.current_page + 1 },
                                            { preserveScroll: true },
                                        )
                                    }
                                >
                                    {'>'}
                                </Button>

                                {/* Última Página */}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={cuentasPorCobrar.cuentas_por_cobrar.current_page === cuentasPorCobrar.cuentas_por_cobrar.last_page}
                                    onClick={() =>
                                        router.get(
                                            '/ventas/cuentas-por-cobrar',
                                            { ...filtros, page: cuentasPorCobrar.cuentas_por_cobrar.last_page },
                                            { preserveScroll: true },
                                        )
                                    }
                                >
                                    {'>>'}
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Modal de Detalle */}
                <Dialog open={modalDetalle.isOpen} onOpenChange={() => setModalDetalle({ isOpen: false })}>
                    <DialogContent className="max-w-2xl">
                        <DialogHeader>
                            <DialogTitle>Detalle de Cuenta por Cobrar</DialogTitle>
                        </DialogHeader>
                        {modalDetalle.cuenta && (
                            <div className="space-y-6">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Venta</label>
                                        <p className="mt-1 text-sm text-gray-900 dark:text-white">
                                            {modalDetalle.cuenta.venta?.numero || `#${modalDetalle.cuenta.venta_id}`}
                                        </p>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Cliente</label>
                                        <p className="mt-1 text-sm text-gray-900 dark:text-white">
                                            {/* ✅ CORREGIDO: Mostrar cliente directo o cliente de venta */}
                                            {modalDetalle.cuenta.cliente?.nombre || modalDetalle.cuenta.venta?.cliente?.nombre || 'Sin cliente'}
                                        </p>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Monto Original</label>
                                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                                            {formatCurrency(modalDetalle.cuenta.monto_original)}
                                        </p>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Saldo Pendiente</label>
                                        <p className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                                            {formatCurrency(modalDetalle.cuenta.saldo_pendiente)}
                                        </p>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Fecha Vencimiento</label>
                                        <p className="mt-1 text-sm text-gray-900 dark:text-white">
                                            {formatDate(modalDetalle.cuenta.fecha_vencimiento)}
                                        </p>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Estado</label>
                                        <EstadoBadgeComponent estado={modalDetalle.cuenta.estado} />
                                    </div>
                                </div>

                                {modalDetalle.cuenta.observaciones && (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Observaciones</label>
                                        <p className="mt-1 text-sm text-gray-900 dark:text-white">{modalDetalle.cuenta.observaciones}</p>
                                    </div>
                                )}

                                {modalDetalle.cuenta.pagos && modalDetalle.cuenta.pagos.length > 0 && (
                                    <div>
                                        <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Historial de Cobros</label>
                                        <div className="space-y-2">
                                            {modalDetalle.cuenta.pagos.map((pago) => (
                                                <div
                                                    key={pago.id}
                                                    className="flex items-center justify-between rounded-lg bg-gray-50 p-3 dark:bg-neutral-800"
                                                >
                                                    <div className="flex-1">
                                                        <div className="mb-1 flex items-center gap-2">
                                                            <p className="text-sm font-medium text-gray-900 dark:text-white">
                                                                {formatCurrency(pago.monto)}
                                                            </p>
                                                            {/* ✅ MEJORADO: Mostrar estado del pago con icono */}
                                                            <EstadoPagoBadgeComponent estado={pago.estado} />
                                                        </div>
                                                        <p className="text-xs text-gray-500 dark:text-gray-400">
                                                            {formatDate(pago.fecha_pago)} - {pago.tipo_pago?.nombre}
                                                        </p>
                                                    </div>
                                                    {pago.observaciones && (
                                                        <p className="max-w-xs truncate text-xs text-gray-500 dark:text-gray-400">
                                                            {pago.observaciones}
                                                        </p>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-end space-x-3">
                                    <Button variant="outline" onClick={() => setModalDetalle({ isOpen: false })}>
                                        Cerrar
                                    </Button>
                                    {modalDetalle.cuenta.estado !== 'PAGADO' && (
                                        <Button
                                            onClick={() => {
                                                setModalDetalle({ isOpen: false });
                                                handleAbrirModalPago(modalDetalle.cuenta!);
                                            }}
                                            className="bg-green-600 hover:bg-green-700"
                                        >
                                            Registrar Cobro
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                    </DialogContent>
                </Dialog>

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

                {/* Modal de confirmación para anular pago */}
                {pagoAAnular && (
                    <Dialog
                        open={!!pagoAAnular}
                        onOpenChange={() => {
                            setPagoAAnular(null);
                            setMotivoAnulacion('');
                        }}
                    >
                        <DialogContent className="max-w-md">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2 text-red-600">⚠️ Anular Pago</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4">
                                <Alert variant="destructive" className="border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/50">
                                    <AlertTriangle className="h-4 w-4" />
                                    <AlertDescription className="text-red-800 dark:text-red-200">
                                        ¿Está seguro de que desea anular este pago de <strong>{formatCurrency(pagoAAnular.monto)}</strong>?
                                        <p className="mt-2 text-xs">
                                            Esta acción no puede deshacerse. Se revertirán todos los movimientos asociados.
                                        </p>
                                    </AlertDescription>
                                </Alert>

                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-gray-900 dark:text-white">Motivo de anulación (opcional)</label>
                                    <textarea
                                        value={motivoAnulacion}
                                        onChange={(e) => setMotivoAnulacion(e.target.value)}
                                        placeholder="Ej: Pago registrado erróneamente, cliente no confirma..."
                                        className="w-full resize-none rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                                        rows={3}
                                        disabled={anulandoPago}
                                    />
                                </div>
                            </div>
                            <DialogFooter className="flex gap-3">
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        setPagoAAnular(null);
                                        setMotivoAnulacion('');
                                    }}
                                    disabled={anulandoPago}
                                    className="flex-1"
                                >
                                    Cancelar
                                </Button>
                                <Button variant="destructive" onClick={handleAnularPago} disabled={anulandoPago} className="flex-1">
                                    {anulandoPago ? '⏳ Anulando...' : '❌ Anular Pago'}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                )}

                {/* ✅ NUEVO: Modal de confirmación para anular cuenta por cobrar */}
                {cuentaAAnular && (
                    <Dialog
                        open={!!cuentaAAnular}
                        onOpenChange={() => {
                            setCuentaAAnular(null);
                            setMotivoCuentaAnulacion('');
                        }}
                    >
                        <DialogContent className="max-w-md">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2 text-red-600">⚠️ Anular Cuenta por Cobrar</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4">
                                <Alert variant="destructive" className="border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/50">
                                    <AlertTriangle className="h-4 w-4" />
                                    <AlertDescription className="text-red-800 dark:text-red-200">
                                        ¿Está seguro de que desea anular esta cuenta por cobrar?
                                        <div className="mt-2 space-y-1 text-sm">
                                            <p>
                                                <strong>Folio:</strong> #{cuentaAAnular.id}
                                            </p>
                                            <p>
                                                <strong>Cliente:</strong> {cuentaAAnular.cliente?.nombre}
                                            </p>
                                            <p>
                                                <strong>Monto a anular:</strong> {formatCurrency(cuentaAAnular.saldo_pendiente)}
                                            </p>
                                            <p className="mt-2 text-xs">
                                                Esta acción no puede deshacerse. Se revertirán todos los movimientos asociados.
                                            </p>
                                        </div>
                                    </AlertDescription>
                                </Alert>

                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-gray-900 dark:text-white">Motivo de anulación (obligatorio)</label>
                                    <textarea
                                        value={motivoCuentaAnulacion}
                                        onChange={(e) => setMotivoCuentaAnulacion(e.target.value)}
                                        placeholder="Ej: Crédito no cobrable, acuerdo con cliente, producto dañado..."
                                        className="w-full resize-none rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                                        rows={3}
                                        disabled={anulandoCuenta}
                                    />
                                </div>
                            </div>
                            <DialogFooter className="flex gap-3">
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        setCuentaAAnular(null);
                                        setMotivoCuentaAnulacion('');
                                    }}
                                    disabled={anulandoCuenta}
                                    className="flex-1"
                                >
                                    Cancelar
                                </Button>
                                <Button
                                    variant="destructive"
                                    onClick={handleAnularCuenta}
                                    disabled={anulandoCuenta || !motivoCuentaAnulacion.trim()}
                                    className="flex-1"
                                >
                                    {anulandoCuenta ? '⏳ Anulando...' : '❌ Anular Cuenta'}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                )}

                {/* Modal de Impresión - Cuenta por Cobrar */}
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

                {/* Modal de Impresión - Pago Individual */}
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

                {/* Modal para Editar Fecha de Vencimiento */}
                <Dialog open={modalEditarFechaOpen} onOpenChange={setModalEditarFechaOpen}>
                    <DialogContent className="max-w-md">
                        <DialogHeader>
                            <DialogTitle className="text-lg font-bold text-gray-900 dark:text-white">📅 Editar Fecha de Vencimiento</DialogTitle>
                        </DialogHeader>

                        {cuentaEditarFecha && (
                            <div className="space-y-6 py-4">
                                {/* Info de la cuenta */}
                                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/30 dark:bg-blue-950/20">
                                    <p className="text-sm text-gray-600 dark:text-gray-400">Cuenta por Cobrar</p>
                                    <p className="text-lg font-bold text-gray-900 dark:text-white">#{cuentaEditarFecha.id}</p>
                                    <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
                                        Cliente:{' '}
                                        <span className="font-semibold">
                                            {cuentaEditarFecha.cliente?.nombre || cuentaEditarFecha.venta?.cliente?.nombre || 'Sin cliente'}
                                        </span>
                                    </p>
                                    <p className="text-sm text-gray-700 dark:text-gray-300">
                                        Saldo:{' '}
                                        <span className="font-semibold text-amber-600">{formatCurrency(cuentaEditarFecha.saldo_pendiente)}</span>
                                    </p>
                                </div>

                                {/* Fecha actual */}
                                <div className="space-y-2">
                                    <label className="text-xs font-medium text-gray-700 dark:text-gray-400">Fecha Vencimiento Actual</label>
                                    <div className="rounded-lg bg-gray-100 p-3 dark:bg-neutral-800">
                                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                                            {new Date(cuentaEditarFecha.fecha_vencimiento).toLocaleDateString('es-BO')}
                                        </p>
                                    </div>
                                </div>

                                {/* Nueva fecha */}
                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-gray-700 dark:text-gray-300">Nueva Fecha de Vencimiento</label>
                                    <Input
                                        type="date"
                                        value={nuevaFechaVencimiento}
                                        onChange={(e) => setNuevaFechaVencimiento(e.target.value)}
                                        className="bg-white dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                                        min={new Date().toISOString().split('T')[0]}
                                    />
                                    {nuevaFechaVencimiento && (
                                        <p className="text-xs text-gray-600 dark:text-gray-400">
                                            Nueva fecha: {new Date(nuevaFechaVencimiento).toLocaleDateString('es-BO')}
                                        </p>
                                    )}
                                </div>

                                {/* Alerta */}
                                <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/30 dark:bg-amber-950/20">
                                    <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
                                    <p className="text-xs text-amber-700 dark:text-amber-300">
                                        Al cambiar la fecha, se recalcularán automáticamente los días vencidos.
                                    </p>
                                </div>
                            </div>
                        )}

                        <DialogFooter className="flex gap-2">
                            <Button
                                variant="outline"
                                onClick={() => {
                                    setModalEditarFechaOpen(false);
                                    setCuentaEditarFecha(null);
                                    setNuevaFechaVencimiento('');
                                }}
                                disabled={editandoFecha}
                            >
                                Cancelar
                            </Button>
                            <Button
                                onClick={handleGuardarFechaVencimiento}
                                disabled={!nuevaFechaVencimiento || editandoFecha}
                                className="bg-blue-600 hover:bg-blue-700"
                            >
                                {editandoFecha ? 'Guardando...' : 'Guardar Cambios'}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </div>
        </AppLayout>
    );
};

export default CuentasPorCobrarIndex;
