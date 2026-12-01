import { useCajaWarning } from '@/application/hooks/use-caja-warning';
import AppLayout from '@/layouts/app-layout';
import { AlertSinCaja } from '@/presentation/components/cajas/alert-sin-caja';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Importar componentes y hooks adicionales
import { useClienteSearch } from '@/infrastructure/hooks/use-api-search';
import ProductosTable, { DetalleProducto } from '@/presentation/components/ProductosTable';
import EntregaSearchSelector from '@/presentation/components/entregas/EntregaSearchSelector';
import QrCobroModal from '@/presentation/components/ventas/QrCobroModal';
import InputSearch from '@/presentation/components/ui/input-search';
import ModalCrearCliente from '@/presentation/components/ui/modal-crear-cliente';
// import { imprimirPdfSilencioso } from '@/presentation/components/impresion/imprimirPdfSilencioso'; // Desactivado por ahora
import SearchSelect, { SelectOption } from '@/presentation/components/ui/search-select';

// Importar servicios adicionales
import { usePrecioRangoCarrito } from '@/application/hooks/use-precio-rango-carrito';
import { NotificationService } from '@/infrastructure/services/notification.service';

// Importar tipos del domain y servicio
import type { Cliente } from '@/domain/entities/clientes';
import type { TipoDocumento } from '@/domain/entities/tipos-documento';
import type { TipoPago } from '@/domain/entities/tipos-pago';
import type { DetalleVentaFormData, EstadoDocumento, Moneda, Producto, Venta } from '@/domain/entities/ventas';

import {
    abrirPantallaPrestamoEnNuevaVentana,
    calcularPrestamesParaVenta,
    tieneProductosPrestables,
} from '@/infrastructure/helpers/prestables.helper';
import ventasService from '@/infrastructure/services/ventas.service';
import { formatCurrencyMinimalDecimals } from '@/lib/utils';

interface TipoPrecio {
    id: number;
    codigo: string;
    nombre: string;
    almacen_id?: number | null; // Almacén del que descuenta este precio (ej. FRIO → REFRIGERADOR)
}

interface PageProps extends InertiaPageProps {
    clientes: Cliente[];
    productos: Producto[]; // ✅ Ahora array vacío (búsqueda via API)
    almacenes: Array<{ id: number; nombre: string }>; // ✅ NUEVO: Lista de almacenes
    monedas: Moneda[];
    estados_documento: EstadoDocumento[];
    tipos_pago: TipoPago[];
    tipos_documento: TipoDocumento[];
    tipos_precio: TipoPrecio[]; // ✅ NUEVO: Tipos de precio para asignar por defecto
    almacen_id_empresa: number; // ✅ NUEVO: Almacén de la empresa principal
    almacenes_venta?: Array<{ id: number; nombre: string }>; // Almacenes elegibles por línea (ej. SALA y REFRIGERADOR)
    es_farmacia: boolean; // ✅ NUEVO: Indicador para mostrar/ocultar campos de medicamentos
    auth: {
        user: {
            id: number;
            name: string;
        };
    };
    venta?: Venta;
}

// Clave única por intento de venta: si la petición se repite (doble clic, reintento de red),
// el backend devuelve la venta ya creada en vez de crear otra.
function generarIdempotencyKey(): string {
    const cripto = globalThis.crypto as Crypto | undefined;
    if (cripto?.randomUUID) return cripto.randomUUID();
    return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export default function VentaForm() {
    const {
        clientes,
        productos,
        monedas,
        estados_documento,
        tipos_pago,
        tipos_documento,
        tipos_precio,
        almacen_id_empresa,
        almacenes_venta = [],
        es_farmacia,
        logistica_envios,
        auth,
        venta,
    } = usePage<PageProps>().props;
    const isEditing = Boolean(venta);
    const isFarmacia = Boolean(es_farmacia);
    const { shouldShowBanner } = useCajaWarning();

    // ✅ DEBUG: Detectar cambios en es_farmacia y logistica_envios
    useEffect(() => {
        // Si cambió el valor, recarga la página para obtener datos frescos
        console.warn('⚠️ Si cambiaste es_farmacia o logistica_envios en Empresa, necesitas refrescar los datos');
    }, [es_farmacia, logistica_envios]);

    // Validaciones defensivas para evitar errores usando useMemo
    const clientesSeguro = useMemo(() => clientes || [], [clientes]);
    const productosSeguro = useMemo(() => productos || [], [productos]);
    const monedasSeguro = useMemo(() => monedas || [], [monedas]);
    const estadosSeguro = useMemo(() => estados_documento || [], [estados_documento]);
    const tiposPagoSeguro = useMemo(() => tipos_pago || [], [tipos_pago]);
    const tiposDocumentoSeguro = useMemo(() => tipos_documento || [], [tipos_documento]);

    // ✅ Obtener el ID del documento Recibo (REC) por defecto
    const tipoDocumentoReciboId = useMemo(() => {
        const recibo = tiposDocumentoSeguro.find((doc) => doc.codigo === 'REC' || doc.nombre === 'Recibo');
        return recibo?.id || 3; // Fallback a 3 si no se encuentra
    }, [tiposDocumentoSeguro]);

    // ✅ Obtener el ID del estado APROBADO por defecto
    const estadoDocumentoAprobadoId = useMemo(() => {
        const aprobado = estadosSeguro.find((estado) => estado.codigo === 'APROBADO');
        return aprobado?.id || estadosSeguro[0]?.id || 0; // Fallback al primer estado
    }, [estadosSeguro]);

    // Mapeo de iconos para tipos de pago
    const getIconoEmoji = (icono?: string): string => {
        return (
            {
                Banknote: '💵',
                Send: '📤',
                CreditCard: '💳',
                DollarSign: '💰',
            }[icono || ''] || '💰'
        );
    };

    // Opciones para SearchSelect
    const tiposPagoOptions: SelectOption[] = useMemo(
        () =>
            tiposPagoSeguro.map((tipo) => ({
                value: tipo.id,
                label: `${getIconoEmoji(tipo.icono)} ${tipo.nombre}`,
                description: tipo.codigo,
            })),
        [tiposPagoSeguro],
    );

    const [detallesWithProducts, setDetallesWithProducts] = useState<DetalleProducto[]>([]);
    const [stockValido, setStockValido] = useState(true);

    // ✅ NUEVO: Estados para direcciones del cliente
    const [direccionesDisponibles, setDireccionesDisponibles] = useState<
        Array<{
            id: number;
            direccion: string;
            localidad?: string;
            es_principal?: boolean;
            activa?: boolean;
        }>
    >([]);
    const [cargandoDirecciones, setCargandoDirecciones] = useState(false);

    // ✅ NUEVO: Estados para preventistas
    interface Preventista {
        id: number;
        name: string;
    }
    const [preventistas, setPrevenstitas] = useState<Preventista[]>([]);
    const [cargandoPrevenstitas, setCargandoPrevenstitas] = useState(true);

    // ✅ NUEVO: Estados para entregas disponibles
    interface Entrega {
        id: number;
        numero_entrega: string;
        estado?: string;
        chofer?: { name: string };
        vehiculo?: { placa: string };
    }

    // Estados para validación de caja abierta
    interface CajaInfo {
        tiene_caja_abierta: boolean;
        es_de_hoy?: boolean;
        dias_atras?: number;
        caja_nombre?: string;
        usuario_caja?: string;
        mensaje?: string;
    }

    // ✅ OPTIMIZADO: Inicializar como caja abierta (asunción optimista)
    // La pantalla se abre inmediatamente sin mostrar error de caja
    // Si la verificación dice que no hay caja, se actualiza y muestra el error
    const [cajaInfo, setCajaInfo] = useState<CajaInfo>({ tiene_caja_abierta: true });
    const [cargandoCaja, setCargandoCaja] = useState(false);

    // ✅ NUEVO: Estado para modal de confirmación de limpieza
    const [showClearDraftConfirm, setShowClearDraftConfirm] = useState(false);

    // ✅ NUEVO: Rastrear qué tipos de precio han sido seleccionados manualmente por el usuario
    const [manuallySelectedTipoPrecio, setManuallySelectedTipoPrecio] = useState<Record<number, boolean>>({});

    // ✅ NUEVO: Rastrear items seleccionados en combos por cada detalle
    const [comboItemsMap, setComboItemsMap] = useState<Record<number, any[]>>({});

    // ✅ NUEVO: Obtener ID del tipo de precio LICORERIA desde props
    const tipoPrecioLicoreriId = useMemo(() => {
        const licoreria = tipos_precio?.find((tp) => tp.codigo === 'LICORERIA' || tp.nombre?.toUpperCase() === 'LICORERIA');
        return licoreria?.id || null;
    }, [tipos_precio]);

    // Verificar si hay caja abierta (de cualquier día) - en background sin bloquear render
    useEffect(() => {
        const verificarCaja = async () => {
            try {
                const controller = new AbortController();
                // Timeout de 5 segundos para no esperar indefinidamente
                const timeoutId = setTimeout(() => controller.abort(), 5000);

                const response = await fetch('/ventas/check-caja-abierta', {
                    signal: controller.signal,
                });

                clearTimeout(timeoutId);
                const data = await response.json();
                setCajaInfo(data);
            } catch (error) {
                console.error('❌ Error verificando caja (Ventas):', error);
                // Si hay error, permitir acceso (mejor UX que bloquear)
                setCajaInfo({ tiene_caja_abierta: true });
            }
        };

        verificarCaja();
    }, []);

    // ✅ NUEVO: Cargar preventistas al montar el componente
    useEffect(() => {
        const cargarPrevenstitas = async () => {
            try {
                const response = await fetch('/api/preventistas');
                const data = await response.json();
                if (data.success && Array.isArray(data.preventistas)) {
                    setPrevenstitas(data.preventistas);
                } else {
                    console.warn('⚠️ Respuesta de preventistas inválida:', data);
                    setPrevenstitas([]);
                }
            } catch (error) {
                console.error('❌ Error al cargar preventistas:', error);
                setPrevenstitas([]);
            } finally {
                setCargandoPrevenstitas(false);
            }
        };

        cargarPrevenstitas();
    }, []);

    // ✅ NUEVO: Entrega search is now handled by EntregaSearchSelector component (backend search)

    // Hook para calcular carrito con precios por rango
    const precioRango = usePrecioRangoCarrito(500); // Debounce de 500ms

    // Estado para InputSearch de cliente
    const [clienteValue, setClienteValue] = useState<string | number | null>(null);
    const [clienteDisplay, setClienteDisplay] = useState<string>('');
    const [clienteSeleccionado, setClienteSeleccionado] = useState<Cliente | null>(null); // ✅ NUEVO: Guardar cliente completo

    // Hook para búsqueda de clientes
    const { search: searchClientes } = useClienteSearch();

    // Estado para el modal de crear cliente
    const [showCreateClienteModal, setShowCreateClienteModal] = useState(false);
    const [clienteSearchQuery, setClienteSearchQuery] = useState('');

    // Farmacia: pestaña abierta al enviar la venta (se llena con la impresión cuando la venta se crea)
    const ventanaImpresionRef = useRef<Window | null>(null);

    // ✅ NUEVO: Estado para manejar el cargando al guardar venta
    const [isSubmitting, setIsSubmitting] = useState(false);
    // Bloqueo síncrono: evita que dos clics/Enter pasen antes de que isSubmitting cambie
    const submitLockRef = useRef(false);
    // Misma clave para todos los reintentos de un mismo intento; se renueva tras guardar con éxito
    const idempotencyKeyRef = useRef<string>(generarIdempotencyKey());

    const { data, setData, processing, errors, reset } = useForm({
        numero: venta?.numero || '', // Solo para edición, se genera automáticamente para nuevas ventas
        fecha: venta?.fecha || new Date().toISOString().split('T')[0],
        subtotal: venta?.subtotal || 0,
        descuento: venta?.descuento || 0,
        impuesto: venta?.impuesto || 0,
        total: venta?.total || 0,
        observaciones: venta?.observaciones || '',
        cliente_id: venta?.cliente_id || 0,
        usuario_id: auth?.user?.id || 0,
        estado_documento_id: venta?.estado_documento_id || estadoDocumentoAprobadoId, // ✅ MODIFICADO: Usa APROBADO por defecto
        moneda_id: venta?.moneda_id || 1, // Solo para edición, se establece automáticamente a BOB para nuevas ventas
        proforma_id: venta?.proforma_id || undefined,
        tipo_pago_id: venta?.tipo_pago_id || 1, // EFECTIVO por defecto
        tipo_documento_id: venta?.tipo_documento_id || tipoDocumentoReciboId, // ✅ MODIFICADO: Usa Recibo (REC) por defecto dinámicamente
        almacen_id: venta?.almacen_id || almacen_id_empresa, // ✅ MODIFICADO: Usa almacén de la empresa
        requiere_envio: venta?.requiere_envio || false,
        canal_origen: venta?.canal_origen || 'PRESENCIAL',
        estado_logistico: venta?.estado_logistico || undefined,
        // ✅ NUEVO: Campo para logística de envíos
        empresa_logistica_id: (venta?.empresa_logistica_id ? Number(venta.empresa_logistica_id) : null) as number | null,
        // ✅ NUEVO: Campos de pago y auditoría
        monto_pagado_inicial: venta?.monto_pagado_inicial || 0,
        referencia_pago: venta?.referencia_pago || '',
        // ✅ NUEVO: Política de pago por defecto ANTICIPADO_100 para ventas directas
        politica_pago: venta?.politica_pago || 'ANTICIPADO_100',
        // ✅ NUEVO: Estado de pago por defecto PAGADO (consistente con proformas)
        estado_pago: venta?.estado_pago || 'PAGADO',
        // ✅ NUEVO: Dirección del cliente para envío
        direccion_cliente_id: (venta?.direccion_cliente_id ? Number(venta.direccion_cliente_id) : null) as number | null,
        // ✅ NUEVO: Preventista (User con rol de preventista)
        preventista_id: (venta?.preventista_id ? Number(venta.preventista_id) : null) as number | null,
        // ✅ NUEVO: Entrega (para asignar venta a una entrega existente)
        entrega_id: (venta?.entrega_id ? Number(venta.entrega_id) : null) as number | null,
        // Servicio de transferencias: efectivo que pasa por caja (no suma al total). Solo al crear una venta.
        transferencia_monto: null as number | null,
        // Por defecto: cliente transfirió → sale de caja (solo al crear; en edición no se cambia)
        transferencia_tipo: (isEditing ? null : 'SALIDA') as 'ENTRADA' | 'SALIDA' | null,
    });

    // ✅ NUEVO: Filtrar tipos de pago disponibles basados en capacidad de crédito del cliente
    const tiposPagoDisponibles: SelectOption[] = useMemo(() => {
        // Usar clienteSeleccionado que tiene los datos completos del cliente
        if (!clienteSeleccionado) {
            return tiposPagoOptions; // Si no hay cliente, mostrar todos los tipos de pago
        }
        const puedeUsarCredito = clienteSeleccionado?.puede_tener_credito || false;
        console.log('💳 [tiposPagoDisponibles] Cliente seleccionado:', clienteSeleccionado.nombre, 'puede_tener_credito:', puedeUsarCredito);

        const disponibles = tiposPagoOptions.filter((option) => {
            const tipoPago = tiposPagoSeguro.find((t) => t.id === option.value);
            // Si es CREDITO, solo mostrar si el cliente puede tener crédito
            if (tipoPago?.codigo === 'CREDITO') {
                console.log('💳 [tiposPagoDisponibles] Evaluando CREDITO - puedeUsarCredito:', puedeUsarCredito, 'Resultado:', puedeUsarCredito);
                return puedeUsarCredito;
            }
            // Los demás tipos de pago siempre están disponibles
            return true;
        });
        console.log('💳 [tiposPagoDisponibles] Tipos de pago disponibles:', disponibles.map(d => d.label));
        return disponibles;
    }, [tiposPagoOptions, tiposPagoSeguro, clienteSeleccionado]);

    // ✅ NUEVO (2026-04-21): Estado para múltiples pagos por venta
    interface Pago {
        id: string;
        tipo_pago_id: number;
        monto: number;
        tipo_pago_nombre?: string;
    }
    const [pagos, setPagos] = useState<Pago[]>([]);

    // ✅ NUEVO (2026-05-02): Estados para desglose de pago (Efectivo + Transferencia/QR)
    const [montoEfectivo, setMontoEfectivo] = useState<number | ''>('');
    const [montoTransferencia, setMontoTransferencia] = useState<number | ''>('');

    // ✅ NUEVO: Modal de QR de cobro (ayuda visual, no confirma el pago solo)
    const [showQrCobroModal, setShowQrCobroModal] = useState(false);

    // ✅ NUEVO (2026-05-03): Auto-seleccionar tipo de pago y actualizar monto_pagado_inicial basado en montos de pago
    // ✅ CORREGIDO (2026-09-04): Ahora aplica a TODAS las empresas, no solo farmacias
    useEffect(() => {
        const efectivo = Number(montoEfectivo) || 0;
        const transferencia = Number(montoTransferencia) || 0;
        const totalPagado = efectivo + transferencia;

        let tipoPagoIdAutomatico: number = 1; // ✅ DEFECTO: EFECTIVO (1)

        if (efectivo > 0 && transferencia > 0) {
            // Ambos montos: MIXTO (id=4)
            tipoPagoIdAutomatico = 4;
        } else if (efectivo > 0) {
            // Solo efectivo: EFECTIVO (id=1)
            tipoPagoIdAutomatico = 1;
        } else if (transferencia > 0) {
            // Solo transferencia: TRANSFERENCIA/QR (id=2)
            tipoPagoIdAutomatico = 2;
        }

        // Actualizar tipo de pago si hay cambio
        if (tipoPagoIdAutomatico !== data.tipo_pago_id) {
            setData('tipo_pago_id', tipoPagoIdAutomatico);

            console.log('💳 [VentaForm] Tipo de pago detectado automáticamente:', {
                efectivo,
                transferencia,
                tipo_pago_id: tipoPagoIdAutomatico,
                tipo_pago_nombre:
                    tipoPagoIdAutomatico === 1
                        ? 'EFECTIVO'
                        : tipoPagoIdAutomatico === 2
                          ? 'TRANSFERENCIA/QR'
                          : tipoPagoIdAutomatico === 4
                            ? 'MIXTO'
                            : 'OTRO',
            });
        }

        // ✅ NUEVO (2026-05-03): Actualizar monto_pagado_inicial con la suma de pagos desglosados
        if (totalPagado > 0) {
            setData('monto_pagado_inicial', totalPagado);

            console.log('💰 [VentaForm] Monto pagado (desglose) actualizado:', {
                efectivo,
                transferencia,
                total_pagado: totalPagado,
                cambio: totalPagado - data.total,
            });
        } else if (totalPagado === 0 && data.monto_pagado_inicial > 0) {
            // Si ambos inputs se vacían, resetear monto_pagado_inicial a 0
            setData('monto_pagado_inicial', 0);

            console.log('💰 [VentaForm] Monto pagado reseteado (inputs vacíos)');
        }
    }, [isFarmacia, montoEfectivo, montoTransferencia, data.monto_pagado_inicial]);

    // La transferencia de caja solo aplica con un producto de servicio en el carrito: si se quita, limpiarla
    useEffect(() => {
        if (isEditing) return;
        const hayServicio = detallesWithProducts.some(
            (d) =>
                Boolean((d.producto as any)?.es_servicio) ||
                Boolean((productosSeguro.find((p) => p.id === d.producto_id) as any)?.es_servicio),
        );
        if (!hayServicio && (data.transferencia_monto || data.transferencia_tipo !== 'SALIDA')) {
            setData('transferencia_monto', null);
            setData('transferencia_tipo', 'SALIDA');
        }
    }, [detallesWithProducts, productosSeguro]);

    useEffect(() => {}, [data.requiere_envio, data.direccion_cliente_id]);

    // ✅ NUEVO: Guardar automáticamente en localStorage con debounce
    const debounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        if (isEditing) return; // No guardar si estamos editando una venta existente

        if (debounceTimeoutRef.current) {
            clearTimeout(debounceTimeoutRef.current);
        }

        debounceTimeoutRef.current = setTimeout(() => {
            try {
                const datosAGuardar = {
                    data,
                    detallesWithProducts,
                    clienteValue,
                    clienteDisplay,
                    clienteSeleccionado,
                    manuallySelectedTipoPrecio,
                };
                localStorage.setItem('venta-create-draft', JSON.stringify(datosAGuardar));
                // console.log('✅ Venta guardada en localStorage');
            } catch (error) {
                console.error('❌ Error guardando venta en localStorage:', error);
            }
        }, 1000); // Debounce de 1 segundo

        return () => {
            if (debounceTimeoutRef.current) {
                clearTimeout(debounceTimeoutRef.current);
            }
        };
    }, [data, detallesWithProducts, clienteValue, clienteDisplay, clienteSeleccionado, manuallySelectedTipoPrecio, isEditing]);

    // ✅ NUEVO: Restaurar datos del localStorage al cargar
    useEffect(() => {
        if (isEditing) return; // No restaurar si estamos editando una venta existente

        const datosGuardados = localStorage.getItem('venta-create-draft');
        if (datosGuardados) {
            try {
                const parsed = JSON.parse(datosGuardados);
                // Restaurar datos del formulario
                if (parsed.data) {
                    // usuario_id y almacen_id no se restauran: deben venir de la sesión actual y de la empresa
                    // (un borrador antiguo puede traer un usuario o almacén que ya no existe)
                    const camposNoRestaurables = ['usuario_id', 'almacen_id'];
                    Object.keys(parsed.data).forEach((key: string) => {
                        if (camposNoRestaurables.includes(key)) return;
                        setData(key as any, parsed.data[key]);
                    });
                }

                // Restaurar detalles
                if (parsed.detallesWithProducts && parsed.detallesWithProducts.length > 0) {
                    setDetallesWithProducts(parsed.detallesWithProducts);
                }

                // Restaurar cliente
                if (parsed.clienteValue !== null) {
                    setClienteValue(parsed.clienteValue);
                }
                if (parsed.clienteDisplay) {
                    setClienteDisplay(parsed.clienteDisplay);
                }
                if (parsed.clienteSeleccionado) {
                    setClienteSeleccionado(parsed.clienteSeleccionado);
                }

                // Restaurar selecciones manuales de tipo de precio
                if (parsed.manuallySelectedTipoPrecio) {
                    setManuallySelectedTipoPrecio(parsed.manuallySelectedTipoPrecio);
                }

                NotificationService.success('✅ Venta restaurada desde borrador anterior');
            } catch (error) {
                console.error('❌ Error restaurando venta desde localStorage:', error);
            }
        }
    }, []); // Solo ejecutar al montar el componente

    // Inicializar detalles con productos y combo items map
    useEffect(() => {
        if (venta?.detalles) {
            setDetallesWithProducts(
                venta.detalles.map((d) => ({
                    id: d.id,
                    producto_id: d.producto_id,
                    cantidad: d.cantidad,
                    precio_unitario: d.precio_unitario,
                    descuento: d.descuento || 0,
                    subtotal: d.subtotal,
                    producto: d.producto,
                })),
            );

            // ✅ NUEVO: Inicializar comboItemsMap desde combo_items_seleccionados guardados
            const nuevoComboMap: Record<number, any[]> = {};
            venta.detalles.forEach((d, index) => {
                if ((d.producto as any)?.es_combo && d.combo_items_seleccionados?.length) {
                    // Convertir combo_items_seleccionados de vuelta al formato de combo_items para el mapa
                    const comboItemsDelDB = d.combo_items_seleccionados.map((item: any) => ({
                        id: item.combo_item_id,
                        producto_id: item.producto_id,
                        cantidad: item.cantidad,
                        incluido: item.incluido !== false,
                    }));
                    nuevoComboMap[index] = comboItemsDelDB;

                    /* console.log(`📦 [Inicializar venta] Combo desde DB (index ${index}):`, {
                        producto_id: d.producto_id,
                        items: comboItemsDelDB
                    }); */
                }
            });

            if (Object.keys(nuevoComboMap).length > 0) {
                setComboItemsMap(nuevoComboMap);
            }
        }
    }, [venta]);

    // Sincronizar el estado del InputSearch con los datos del formulario
    useEffect(() => {
        if (data.cliente_id !== clienteValue) {
            setClienteValue(data.cliente_id);
        }
    }, [data.cliente_id, clienteValue]);

    // Inicializar el display del cliente cuando se carga la venta existente
    useEffect(() => {
        if (venta?.cliente && !clienteDisplay) {
            setClienteDisplay(venta.cliente.nombre + (venta.cliente.nit ? ` (${venta.cliente.nit})` : ''));
            setClienteValue(venta.cliente.id);
            setClienteSeleccionado(venta.cliente);
        }
    }, [venta?.cliente, clienteDisplay]);

    // ✅ NUEVO: Cargar direcciones del cliente cuando se selecciona
    // Se carga SIEMPRE (independientemente de requiere_envio) para poder auto-seleccionar
    useEffect(() => {
        if (data.cliente_id && data.cliente_id !== 0 && typeof data.cliente_id === 'number') {
            setCargandoDirecciones(true);
            const cargarDirecciones = async () => {
                try {
                    const response = await fetch(`/api/clientes/${data.cliente_id}`, {
                        headers: {
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                    });
                    if (response.ok) {
                        const result = await response.json();
                        if (result.success && result.data?.direcciones) {
                            const direccionesActivas = result.data.direcciones.filter((d: any) => d.activa !== false);
                            console.log('📍 [DIRECCIONES CARGADAS] Estructura completa:', direccionesActivas);
                            console.log('📍 [DIRECCIONES] Primera dirección keys:', Object.keys(direccionesActivas[0] || {}));
                            direccionesActivas.forEach((dir: any, idx: number) => {
                                console.log(`📍 Dirección ${idx + 1}:`, {
                                    id: dir.id,
                                    direccion: dir.direccion,
                                    localidad: dir.localidad,
                                    localidad_nombre: typeof dir.localidad === 'object' ? dir.localidad?.nombre : dir.localidad,
                                    observaciones: dir.observaciones,
                                    es_principal: dir.es_principal,
                                    activa: dir.activa,
                                    keys: Object.keys(dir),
                                });
                            });
                            setDireccionesDisponibles(direccionesActivas);

                            // ✅ MEJORADO: Auto-seleccionar dirección automáticamente
                            if (!data.direccion_cliente_id && direccionesActivas.length > 0) {
                                // Prioridad 1: Seleccionar la dirección principal
                                const direccionPrincipal = direccionesActivas.find((d: any) => d.es_principal);
                                if (direccionPrincipal) {
                                    console.log('✅ Auto-seleccionando dirección principal:', direccionPrincipal);
                                    setData('direccion_cliente_id', direccionPrincipal.id);
                                } else if (direccionesActivas.length === 1) {
                                    // Prioridad 2: Si solo hay una, seleccionarla
                                    const unica = direccionesActivas[0];
                                    console.log('✅ Auto-seleccionando única dirección:', unica);
                                    setData('direccion_cliente_id', unica.id);
                                }
                            }
                        } else {
                            setDireccionesDisponibles([]);
                        }
                    }
                } catch (error) {
                    console.error('❌ Error cargando direcciones:', error);
                    setDireccionesDisponibles([]);
                } finally {
                    setCargandoDirecciones(false);
                }
            };
            cargarDirecciones();
        } else {
            setDireccionesDisponibles([]);
        }
    }, [data.cliente_id]);

    // ✅ NUEVO: Cargar datos completos del cliente cuando se selecciona
    useEffect(() => {
        // ✅ VALIDACIÓN: Solo hacer fetch si cliente_id es un número válido
        if (data.cliente_id && data.cliente_id !== 0 && typeof data.cliente_id === 'number') {
            const cargarClienteCompleto = async () => {
                try {
                    const response = await fetch(`/api/clientes/${data.cliente_id}`, {
                        headers: {
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                    });
                    if (response.ok) {
                        const result = await response.json();
                        if (result.success && result.data) {
                            setClienteSeleccionado(result.data);
                        }
                    }
                } catch (error) {
                    console.error('Error cargando cliente:', error);
                }
            };
            cargarClienteCompleto();
        }
    }, [data.cliente_id]);

    // ✅ NUEVO: Buscar y seleccionar automáticamente cliente GENERAL al cargar el componente
    useEffect(() => {
        // console.group('🔍 [useEffect] Buscando cliente GENERAL automáticamente');

        // Solo al cargar por primera vez y sin edición
        if (isEditing) {
            console.log('❌ Modo edición activo - Saltando selección automática');
            console.groupEnd();
            return;
        }

        if (data.cliente_id && data.cliente_id !== 0) {
            console.log('❌ Cliente ya seleccionado (ID:', data.cliente_id, ') - No cambiar');
            console.groupEnd();
            return;
        }

        if (!clientesSeguro || clientesSeguro.length === 0) {
            console.log('❌ No hay clientes disponibles', { clientesSeguro });
            console.groupEnd();
            return;
        }

        /* console.log('📋 Clientes disponibles:', {
            cantidad: clientesSeguro.length,
            clientes: clientesSeguro.map((c: Cliente) => ({
                id: c.id,
                nombre: c.nombre,
                codigo_cliente: c.codigo_cliente
            }))
        }); */

        // Buscar cliente con código_cliente === 'GENERAL'
        const clienteGeneral = clientesSeguro.find((c: Cliente) => c.codigo_cliente === 'GENERAL');

        if (clienteGeneral) {
            setData('cliente_id', clienteGeneral.id);
            setClienteValue(clienteGeneral.id);
            setClienteDisplay(clienteGeneral.nombre + (clienteGeneral.nit ? ` (${clienteGeneral.nit})` : ''));
            setClienteSeleccionado(clienteGeneral);
        } else {
            console.log('❌ Cliente GENERAL NO ENCONTRADO en la lista de clientes');
            console.log(
                '   Códigos disponibles:',
                clientesSeguro.map((c: Cliente) => c.codigo_cliente),
            );
        }

        console.groupEnd();
    }, [isEditing, clientesSeguro.length]); // Ejecutar cuando clientes se cargan o cambia edición

    // ✅ NUEVO: Sincronizar política de pago cuando se selecciona tipo de pago CREDITO
    useEffect(() => {
        // Acceder directamente a tipos_pago desde props sin usar tiposPagoSeguro para evitar problemas de dependencias
        const tiposDisponibles = tipos_pago || [];
        const tipoPagoSeleccionado = tiposDisponibles.find((t: any) => t.id === data.tipo_pago_id);

        if (tipoPagoSeleccionado?.codigo === 'CREDITO') {
            // Si es CREDITO, cambiar política de pago a CREDITO
            setData('politica_pago', 'CREDITO');
            // console.log(`💳 Tipo de pago CREDITO seleccionado - Política de pago actualizada a CREDITO`);
        } else if (data.politica_pago === 'CREDITO') {
            // Si no es CREDITO pero la política era CREDITO, revertir a ANTICIPADO_100
            setData('politica_pago', 'ANTICIPADO_100');
            // console.log(`💵 Tipo de pago no-CREDITO seleccionado - Política de pago revertida a ANTICIPADO_100`);
        }
    }, [data.tipo_pago_id]);

    // Función para manejar la creación de cliente
    const handleCreateCliente = (searchQuery: string) => {
        setClienteSearchQuery(searchQuery);
        setShowCreateClienteModal(true);
    };

    // Función para manejar cuando se crea un cliente exitosamente
    const handleClienteCreated = (cliente: Cliente) => {
        // Actualizar el valor del cliente en el formulario
        setData('cliente_id', cliente.id);

        // Actualizar el estado del InputSearch
        setClienteValue(cliente.id);
        setClienteDisplay(cliente.nombre + (cliente.telefono ? ` (${cliente.telefono})` : ''));

        // Crear una descripción completa del cliente para mostrar en la notificación
        const descripcionCliente = [
            cliente.nombre,
            cliente.nit ? `NIT/CI: ${cliente.nit}` : '',
            cliente.telefono ? `Tel: ${cliente.telefono}` : '',
            cliente.email ? `Email: ${cliente.email}` : '',
        ]
            .filter(Boolean)
            .join(' • ');

        // Mostrar notificación detallada del cliente creado y seleccionado
        try {
            NotificationService.success(`✅ Cliente creado y seleccionado: ${descripcionCliente}`);
        } catch (error) {
            console.error('Error en NotificationService:', error);
            // Fallback: mostrar mensaje básico
        }

        // Limpiar la query de búsqueda ya que ahora tenemos el cliente seleccionado
        setClienteSearchQuery('');
    };

    // Almacén del que descuenta un tipo de precio (ej. FRIO → REFRIGERADOR); si no tiene o no es de venta, el de la empresa
    const almacenDeTipoPrecio = (tipoPrecioId: number | string | null | undefined): number => {
        const almacenTipo = tipos_precio?.find((tp) => Number(tp.id) === Number(tipoPrecioId))?.almacen_id;
        return almacenTipo && almacenes_venta.some((a) => Number(a.id) === Number(almacenTipo)) ? Number(almacenTipo) : almacen_id_empresa;
    };

    // Alerta de una línea: el precio elegido descuenta de un almacén que el producto no tiene (ni stock ni registro).
    // stock_por_almacen trae todos los almacenes con registro (aunque estén en 0): si no aparece, no hay asociación.
    const alertaAlmacenPrecio = (d: DetalleProducto): string | null => {
        const producto: any = d.producto;
        if (!d.tipo_precio_id || !producto || producto.es_servicio || producto.es_combo) return null;
        const almacenTipo = tipos_precio?.find((tp) => Number(tp.id) === Number(d.tipo_precio_id))?.almacen_id;
        if (!almacenTipo) return null;
        if (Object.prototype.hasOwnProperty.call(producto.stock_por_almacen || {}, String(almacenTipo))) return null;
        const nombreAlmacen = almacenes_venta.find((a) => Number(a.id) === Number(almacenTipo))?.nombre ?? `#${almacenTipo}`;
        return `Este precio descuenta de ${nombreAlmacen}, pero el producto no tiene stock ni registro en ese almacén`;
    };

    const nuevaLineaId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // Montos a centavos: con cantidades decimales (0.090909 × 110 = 9.99999) la línea se ve 10.00 pero el total sumaba 54.99999
    const aCentavos = (monto: number) => Math.round((Number(monto) || 0) * 100) / 100;

    // Otra línea del mismo producto (ej. 2 fríos y 1 natural). Si el producto tiene un precio que descuenta de otro
    // almacén (FRIO → REFRIGERADOR), la nueva línea queda con ese precio; si no, copia la línea con cantidad 1.
    const duplicarLinea = (index: number) => {
        const original = detallesWithProducts[index];
        if (!original) return;

        const almacenOriginal = original.almacen_id ?? almacen_id_empresa;
        const unidadLinea = Number(original.unidad_venta_id ?? original.unidad_medida_id);
        const precioOtroAlmacen = ((original.producto as any)?.precios || []).find(
            (p: any) =>
                p.tipo_precio_id &&
                !/cost/i.test(p.nombre || '') &&
                almacenDeTipoPrecio(p.tipo_precio_id) !== almacenOriginal &&
                (p.unidad_medida_id == null || Number(p.unidad_medida_id) === unidadLinea),
        );

        const precio = precioOtroAlmacen ? Number(precioOtroAlmacen.precio) || 0 : Number(original.precio_unitario) || 0;
        const nueva: DetalleProducto = {
            ...original,
            linea_id: nuevaLineaId(),
            cantidad: 1,
            descuento: 0,
            precio_unitario: precio,
            subtotal: precio,
            ...(precioOtroAlmacen
                ? {
                      tipo_precio_id: precioOtroAlmacen.tipo_precio_id,
                      tipo_precio_nombre: precioOtroAlmacen.nombre || '',
                      almacen_id: almacenDeTipoPrecio(precioOtroAlmacen.tipo_precio_id),
                  }
                : { almacen_id: almacenOriginal }),
        };

        const newDetalles = [...detallesWithProducts.slice(0, index + 1), nueva, ...detallesWithProducts.slice(index + 1)];
        setDetallesWithProducts(newDetalles);
        calculateTotals(newDetalles);
        calculatePeso(newDetalles);
    };

    // reemplazarIndex: cambia el producto de esa línea (ej. fraccionado → su padre/hijo) en la misma fila, sin sumar
    const addProductToDetail = (producto: Producto, reemplazarIndex?: number) => {
        // Verificar si el producto ya está en los detalles. Con varias líneas del mismo producto (ej. una fría),
        // volver a escanearlo suma a la línea del almacén de la empresa (la natural)
        const existingDetail =
            reemplazarIndex !== undefined
                ? undefined
                : (detallesWithProducts.find((d) => d.producto_id === producto.id && (d.almacen_id ?? almacen_id_empresa) === almacen_id_empresa) ??
                  detallesWithProducts.find((d) => d.producto_id === producto.id));

        if (existingDetail) {
            // ✅ NUEVO: En lugar de rechazar, incrementar la cantidad
            const updatedDetalles = detallesWithProducts.map((d) => {
                if (d === existingDetail) {
                    const newCantidad = d.cantidad + 1;
                    const newSubtotal = aCentavos(newCantidad * d.precio_unitario - d.descuento);
                    return {
                        ...d,
                        cantidad: newCantidad,
                        subtotal: newSubtotal,
                        // ✅ NUEVO: Preservar información de conversiones y unidad_venta_id
                        es_fraccionado: d.es_fraccionado || (producto as any).es_fraccionado || false,
                        conversiones: d.conversiones || (producto as any).conversiones || [],
                        unidad_venta_id: d.unidad_venta_id, // ✅ PRESERVADO: Mantener la unidad_venta_id actual
                    };
                }
                return d;
            });

            setDetallesWithProducts(updatedDetalles);

            // ✅ DESHABILITADO (2026-09-09): Comentar calcularCarritoDebounced - no está haciendo nada útil
            // Recalcular precios según rangos con la nueva cantidad
            // ✅ MODIFICADO (2026-09-06): Ahora aplica para TODOS los clientes, incluido CLIENTE GENERAL
            // ✅ NUEVO (2026-07-03): EXCLUIR productos con tipo_precio_id === null (OTROS)
            // precioRango.calcularCarritoDebounced(
            //     updatedDetalles
            //         .filter((d) => d.tipo_precio_id !== null) // ✅ EXCLUIR productos con OTROS
            //         .map((d) => ({
            //             producto_id: d.producto_id,
            //             cantidad: d.cantidad,
            //             tipo_precio_id: d.tipo_precio_id,
            //         })),
            // );

            calculateTotals(updatedDetalles);
            calculatePeso(updatedDetalles);

            // Mostrar notificación de incremento
            // NotificationService.success(`✅ ${producto.nombre} - Cantidad: ${existingDetail.cantidad + 1}`);
            return;
        }

        // ✅ NUEVO: Determinar unidad_venta_id inicial - SIEMPRE usar la unidad base del producto
        const conversiones = (producto as any).conversiones || [];
        const esProductoFraccionado = (producto as any).es_fraccionado && conversiones.length > 0;

        // Precios propios del producto: se excluyen las unidades que son OTRO producto (conversión con producto destino).
        // Ej. CJTE 1003 tenía su precio en la unidad de CIGARRILLO (1855): ese precio se vende desde el cigarrillo,
        // si se usara, la línea de CJTE quedaba en CIGARRILLO
        const unidadesDeOtroProducto = new Set<number>(
            conversiones.filter((c: any) => c.producto_destino_id && c.activo !== false).map((c: any) => Number(c.unidad_destino_id)),
        );
        const preciosPropios: any[] = ((producto as any).precios || []).filter(
            (p: any) => !(p.unidad_medida_id && unidadesDeOtroProducto.has(Number(p.unidad_medida_id))),
        );

        // ✅ MODIFICADO (2026-02-17): Usar tipo_precio_id que viene del backend PRIMERO
        // El backend devuelve tipo_precio_id_recomendado basado en el código VENTA
        const tipoPrecioBaseId = (producto as any).tipo_precio_id_recomendado || tipoPrecioLicoreriId;

        // Sin stock en el almacén de ese precio pero sí en otro de venta (ej. sala en 0 y FRIO con stock):
        // la línea entra con el precio que descuenta del almacén que tiene stock
        const stockPorAlmacen = (producto as any).stock_por_almacen || {};
        const almacenBase = almacenDeTipoPrecio(tipoPrecioBaseId);
        const precioConStock =
            !(producto as any).es_combo && !(Number(stockPorAlmacen[almacenBase]) > 0)
                ? preciosPropios.find(
                      (p: any) =>
                          p.tipo_precio_id &&
                          Number(p.precio) > 0 &&
                          !/cost/i.test(p.nombre || '') &&
                          almacenDeTipoPrecio(p.tipo_precio_id) !== almacenBase &&
                          Number(stockPorAlmacen[almacenDeTipoPrecio(p.tipo_precio_id)]) > 0,
                  )
                : undefined;

        const tipoPrecioIdRecomendado = precioConStock?.tipo_precio_id ?? tipoPrecioBaseId;
        const tipoPrecioNombreRecomendado = precioConStock?.nombre ?? ((producto as any).tipo_precio_nombre_recomendado || 'LICORERIA');

        // ✅ CORREGIDO (2026-09-06): Buscar precio recomendado PRIORIZANDO:
        // - Para productos fraccionados: la unidad DESTINO (la fraccionada)
        // - Para productos normales: la unidad base
        const unidadBaseProducto = (producto as any).unidad_medida_id;

        let unidadBuscada = unidadBaseProducto;

        // Si es fraccionado, priorizar la unidad destino (la unidad fraccionada)...
        // ...salvo que la conversión tenga producto destino: esa unidad es otro producto con su propio ID
        // (ej. 2125 paquete → 209 unidad), así que este producto se vende en su propia unidad y con su propio precio.
        if (esProductoFraccionado && conversiones.length > 0) {
            const conversionPrincipal = conversiones.find((c: any) => c.es_conversion_principal);
            const conversion = conversionPrincipal || conversiones[0];
            if (conversion?.unidad_destino_id && !conversion.producto_destino_id) {
                unidadBuscada = conversion.unidad_destino_id;
            }
        }

        const precioRecomendado = preciosPropios.find((p: any) =>
            p.tipo_precio_id === tipoPrecioIdRecomendado &&
            p.unidad_medida_id === unidadBuscada
        ) || preciosPropios.find((p: any) =>
            p.tipo_precio_id === tipoPrecioIdRecomendado // Fallback: cualquier precio propio del tipo recomendado
        );

        // ✅ NUEVO (2026-09-06): Determinar unidad_venta_id inicial basándose en el precio recomendado
        // Si el precio recomendado tiene unidad_medida_id, usarla. Si no, usar unidad_medida_id del producto
        // ⚠️ Solo si esa unidad es válida para el producto (su unidad base o una conversión activa):
        // un precio guardado con una unidad vieja (ej. "Unidad" en un producto que ahora es "CAJETILLA")
        // hacía que el backend rechazara la venta por "No existe conversión configurada".
        const unidadPrecio = precioRecomendado?.unidad_medida_id;
        const unidadPrecioValida =
            !!unidadPrecio &&
            (unidadPrecio === unidadBaseProducto ||
                conversiones.some((c: any) => c.unidad_destino_id === unidadPrecio && c.activo !== false));
        const unidadVentaInicial = unidadPrecioValida ? unidadPrecio : unidadBaseProducto;

        // ✅ IMPORTANTE: Siempre iniciar con cantidad=1, sin conversión automática
        // La conversión ocurre solo cuando el usuario cambia el tipo de precio manualmente
        const cantidadInicial = 1;

        // ✅ CORREGIDO (2026-09-06): Usar el precio del objeto encontrado, no buscar sin unidad
        const precioUnitarioInicial = precioRecomendado?.precio || producto.precio_venta || 0;

        const newDetail: DetalleProducto = {
            producto_id: producto.id,
            linea_id: nuevaLineaId(),
            almacen_id: almacenDeTipoPrecio(tipoPrecioIdRecomendado),
            cantidad: cantidadInicial, // ✅ CORREGIDO: Usar cantidad convertida según unidad inicial
            precio_unitario: precioUnitarioInicial,
            descuento: 0,
            subtotal: precioUnitarioInicial,
            producto: producto,
            // ✅ NUEVO: Información de conversiones para productos fraccionados
            es_fraccionado: (producto as any).es_fraccionado || false,
            unidad_medida_id: (producto as any).unidad_medida_id,
            unidad_medida_nombre: (producto as any).unidad_medida_nombre,
            conversiones: (producto as any).conversiones || [],
            unidad_venta_id: unidadVentaInicial, // ✅ MODIFICADO: Usa primera conversión si es fraccionado
            // ✅ MODIFICADO: Usar tipo_precio_id que viene del backend
            tipo_precio_id: tipoPrecioIdRecomendado,
            tipo_precio_nombre: tipoPrecioNombreRecomendado,
            // ✅ CRÍTICO: Pasar propiedades de tipo_precio recomendado para que ProductosTable pueda usarlas en el select inicial
            tipo_precio_id_recomendado: (producto as any).tipo_precio_id_recomendado,
            tipo_precio_nombre_recomendado: (producto as any).tipo_precio_nombre_recomendado,
        };

        // ✅ MODIFICADO: Agregar el producto al INICIO de la lista, no al final (o reemplazar la línea indicada)
        const newDetalles =
            reemplazarIndex === undefined
                ? [newDetail, ...detallesWithProducts]
                : detallesWithProducts.map((d, i) => (i === reemplazarIndex ? newDetail : d));
        setDetallesWithProducts(newDetalles);

        // ✅ NUEVO (2026-07-03): Limpiar manuallySelectedTipoPrecio del nuevo producto para que use el tipo de precio por defecto
        // Esto asegura que respete la regla: GENERAL → LICORERIA, OTRO CLIENTE → VENTA
        // ✅ REFACTORIZADO (2026-07-03): Usar producto_id en lugar de índice
        setManuallySelectedTipoPrecio((prev) => {
            const updated = { ...prev };
            delete updated[producto.id]; // Limpiar la entrada del nuevo producto por su producto_id
            return updated;
        });

        // ✅ DESHABILITADO (2026-09-09): Comentar calcularCarritoDebounced - no está haciendo nada útil
        // 🔑 NUEVO: Calcular precios según rangos
        // ✅ MODIFICADO (2026-09-06): Ahora aplica para TODOS los clientes, incluido CLIENTE GENERAL
        // ✅ NUEVO (2026-07-03): EXCLUIR productos con tipo_precio_id === null (OTROS/Precio Personalizado)
        // precioRango.calcularCarritoDebounced(
        //     newDetalles
        //         .filter((d) => d.tipo_precio_id !== null) // ✅ EXCLUIR productos con OTROS
        //         .map((d) => ({
        //             producto_id: d.producto_id,
        //             cantidad: d.cantidad,
        //             tipo_precio_id: d.tipo_precio_id,
        //         })),
        // );

        calculateTotals(newDetalles);
        calculatePeso(newDetalles);
    };

    // ✅ NUEVO: Método para cambiar unidad y precio juntos (sin separar)
    const updateDetailUnidadConPrecio = (index: number, unidadDestinoId: number, nuevoPrecio: number) => {
        const updatedDetalles = [...detallesWithProducts];

        // Actualizar ambos campos a la vez
        updatedDetalles[index] = {
            ...updatedDetalles[index],
            unidad_venta_id: unidadDestinoId,
            precio_unitario: nuevoPrecio,
            // Recalcular subtotal con el nuevo precio
            subtotal: aCentavos(updatedDetalles[index].cantidad * nuevoPrecio - (updatedDetalles[index].descuento || 0)),
        };

        console.log(`🔄 [updateDetailUnidadConPrecio] Detalle #${index}:`, {
            unidad_venta_id: unidadDestinoId,
            precio_unitario: nuevoPrecio,
            subtotal: updatedDetalles[index].subtotal,
        });

        setDetallesWithProducts(updatedDetalles);
        calculateTotals(updatedDetalles);
        calculatePeso(updatedDetalles);
    };

    // ✅ CRÍTICO (2026-07-03): Función para actualizar múltiples campos de un detalle de una sola vez
    // Esto evita el problema de "stale closure" donde cada updateDetail usa estado anterior
    const updateDetailMultiple = (index: number, updates: Record<string, number | string | null>) => {
        const updatedDetalles = [...detallesWithProducts];

        // Campos que deben ser convertidos a número
        const numericFields = ['cantidad', 'precio_unitario', 'descuento', 'tipo_precio_id', 'unidad_venta_id', 'subtotal'];

        // Aplicar todos los cambios al detalle
        Object.entries(updates).forEach(([field, value]) => {
            if (numericFields.includes(field)) {
                // Para campos numéricos, convertir a número
                const numericValue = typeof value === 'string' ? parseFloat(value) || 0 : value === null ? null : value;
                (updatedDetalles[index] as any)[field] = numericValue;
            } else {
                // Para campos de cadena, mantenerlos como están
                (updatedDetalles[index] as any)[field] = value;
            }
        });

        // El precio manda: al elegir un tipo de precio la línea pasa a su almacén (FRIO → REFRIGERADOR, natural → sala)
        if (updates.tipo_precio_id !== undefined && updates.tipo_precio_id !== null && updates.almacen_id === undefined) {
            updatedDetalles[index].almacen_id = almacenDeTipoPrecio(updates.tipo_precio_id);
        }

        // Recalcular subtotal si cambió alguno de sus componentes (incluido un valor 0, que antes no recalculaba)
        if (updates.cantidad !== undefined || updates.precio_unitario !== undefined || updates.descuento !== undefined) {
            const cantidad =
                updates.cantidad !== undefined
                    ? typeof updates.cantidad === 'string'
                        ? parseFloat(updates.cantidad)
                        : updates.cantidad
                    : updatedDetalles[index].cantidad;
            const precio =
                updates.precio_unitario !== undefined
                    ? typeof updates.precio_unitario === 'string'
                        ? parseFloat(updates.precio_unitario)
                        : updates.precio_unitario
                    : updatedDetalles[index].precio_unitario;
            const descuento =
                updates.descuento !== undefined
                    ? typeof updates.descuento === 'string'
                        ? parseFloat(updates.descuento)
                        : updates.descuento
                    : updatedDetalles[index].descuento;

            updatedDetalles[index].subtotal = aCentavos(Number(cantidad) * Number(precio) - Number(descuento));
        }

        /* console.log(`💰 [updateDetailMultiple] Actualizando detalle #${index} con:`, {
            updates,
            resultado: {
                precio_unitario: updatedDetalles[index].precio_unitario,
                tipo_precio_id: updatedDetalles[index].tipo_precio_id,
                tipo_precio_nombre: updatedDetalles[index].tipo_precio_nombre
            }
        }); */

        setDetallesWithProducts(updatedDetalles);
        calculateTotals(updatedDetalles);
        calculatePeso(updatedDetalles);
    };

    const updateDetail = (index: number, field: keyof DetalleVentaFormData, value: number | string) => {
        const updatedDetalles = [...detallesWithProducts];
        const numericValue = typeof value === 'string' ? parseFloat(value) || 0 : value;
        updatedDetalles[index] = { ...updatedDetalles[index], [field]: numericValue };

        // ✨ NUEVO (2026-09-08): Cuando cambia unidad_venta_id, buscar precio correcto automáticamente
        if (field === 'unidad_venta_id') {
            const productoInfo = updatedDetalles[index].producto as any;
            const nuevaUnidadVentaId = numericValue;

            // Buscar el precio que corresponde a esta unidad de venta
            let precioEncontrado: number | null = null;

            if (productoInfo?.precios && Array.isArray(productoInfo.precios)) {
                const precioPorUnidad = productoInfo.precios.find(
                    (p: any) => p.unidad_medida_id === nuevaUnidadVentaId && p.activo
                );
                precioEncontrado = precioPorUnidad ? Number(precioPorUnidad.precio) : null;
            }

            if (precioEncontrado !== null) {
                console.log(`💰 [updateDetail] Precio encontrado para unidad ${nuevaUnidadVentaId}: ${precioEncontrado}`);
                // Usar updateDetailUnidadConPrecio para actualizar ambos campos correctamente
                updateDetailUnidadConPrecio(index, nuevaUnidadVentaId, precioEncontrado);
                return; // Salir temprano, updateDetailUnidadConPrecio maneja todo
            } else {
                console.warn(`⚠️ [updateDetail] No se encontró precio para unidad ${nuevaUnidadVentaId}`);
            }
        }

        // Recalcular subtotal del detalle
        if (field === 'cantidad' || field === 'precio_unitario' || field === 'descuento') {
            const cantidad = field === 'cantidad' ? numericValue : updatedDetalles[index].cantidad;
            const precio = field === 'precio_unitario' ? numericValue : updatedDetalles[index].precio_unitario;
            const descuento = field === 'descuento' ? numericValue : updatedDetalles[index].descuento;

            updatedDetalles[index].subtotal = aCentavos(Number(cantidad) * Number(precio) - Number(descuento));
        }

        // ✅ DEBUG: Loguear cambios en detalles
        /* if (field === 'unidad_venta_id') {
            console.log(`🔄 [updateDetail] Cambio de unidad_venta_id para detalle #${index}:`, {
                anterior: detallesWithProducts[index].unidad_venta_id,
                nuevo: numericValue,
                precio_unitario: updatedDetalles[index].precio_unitario,
                es_fraccionado: (updatedDetalles[index] as any).es_fraccionado,
                detalle_antes: detallesWithProducts[index],
                detalle_despues: updatedDetalles[index]
            });
        } */

        // ✅ CRÍTICO: Log del estado actual antes de actualizar
        if (field === 'precio_unitario') {
            console.log(`💰 [updateDetail] ANTES - Precio #${index}:`, {
                precio_anterior: detallesWithProducts[index].precio_unitario,
                precio_nuevo: numericValue,
                tipo_precio_id: updatedDetalles[index].tipo_precio_id,
                tipo_precio_nombre: updatedDetalles[index].tipo_precio_nombre,
                detalles_array: detallesWithProducts.map((d, i) => (i === index ? '🎯 THIS' : '✓')),
            });
        }

        setDetallesWithProducts(updatedDetalles);

        // ✅ CRÍTICO: Log del estado después de actualizar
        if (field === 'precio_unitario') {
            console.log(`💰 [updateDetail] DESPUÉS - Precio #${index}:`, {
                precio_guardado: updatedDetalles[index].precio_unitario,
                tipo_precio_id: updatedDetalles[index].tipo_precio_id,
                tipo_precio_nombre: updatedDetalles[index].tipo_precio_nombre,
            });
        }

        console.log(`📊 [updateDetail] Estado ANTES de setDetallesWithProducts, detalle #${index}:`, {
            field,
            valor_nuevo: numericValue,
            unidad_venta_id: updatedDetalles[index].unidad_venta_id,
            es_fraccionado: (updatedDetalles[index] as any).es_fraccionado,
            all_detalles: updatedDetalles,
        });

        console.log(`📊 [updateDetail] Estado DESPUÉS de setDetallesWithProducts, detalle #${index}:`, {
            field,
            valor_nuevo: numericValue,
            unidad_venta_id_guardado: updatedDetalles[index].unidad_venta_id,
        });

        // ✅ MODIFICADO: Si cambió la cantidad O unidad de venta, recalcular precios por rango
        // PERO: No recalcular si cambió precio_unitario (es cambio manual del usuario)
        // y tampoco si cambió unidad_venta_id (el usuario está seleccionando otra unidad)
        const esProductoFraccionado = (updatedDetalles[index] as any).es_fraccionado;
        const esUnidadOPrecioFraccionado = esProductoFraccionado && (field === 'unidad_venta_id' || field === 'precio_unitario');

        if (field === 'cantidad' && !esUnidadOPrecioFraccionado) {
            console.log(`📊 [updateDetail] Recalculando rango para cantidad de producto ${updatedDetalles[index].producto_id}`);
            // ✅ DESHABILITADO (2026-09-09): Comentar calcularCarritoDebounced - no está haciendo nada útil
            // ✅ MODIFICADO (2026-09-06): Ahora aplica para TODOS los clientes, incluido CLIENTE GENERAL
            // ✅ NUEVO (2026-07-03): EXCLUIR productos con tipo_precio_id === null (OTROS)
            // precioRango.calcularCarritoDebounced(
            //     updatedDetalles
            //         .filter((d) => d.tipo_precio_id !== null) // ✅ EXCLUIR productos con OTROS
            //         .map((d) => ({
            //             producto_id: d.producto_id,
            //             cantidad: d.cantidad,
            //             tipo_precio_id: d.tipo_precio_id,
            //         })),
            // );
        }

        calculateTotals(updatedDetalles);
        calculatePeso(updatedDetalles);
    };

    const removeDetail = (index: number) => {
        const updatedDetalles = detallesWithProducts.filter((_, i) => i !== index);
        setDetallesWithProducts(updatedDetalles);

        // ✅ NUEVO: Limpiar el estado de selección manual para el índice removido
        setManuallySelectedTipoPrecio((prev) => {
            const updated = { ...prev };
            delete updated[index];
            return updated;
        });

        // ✅ DESHABILITADO (2026-09-09): Comentar calcularCarritoDebounced - no está haciendo nada útil
        // 🔑 NUEVO: Recalcular rangos cuando se elimina un producto
        // ✅ MODIFICADO (2026-09-06): Ahora aplica para TODOS los clientes, incluido CLIENTE GENERAL
        // ✅ NUEVO (2026-07-03): EXCLUIR productos con tipo_precio_id === null (OTROS)
        // if (updatedDetalles.length > 0) {
        //     precioRango.calcularCarritoDebounced(
        //         updatedDetalles
        //             .filter((d) => d.tipo_precio_id !== null) // ✅ EXCLUIR productos con OTROS
        //             .map((d) => ({
        //                 producto_id: d.producto_id,
        //                 cantidad: d.cantidad,
        //                 tipo_precio_id: d.tipo_precio_id,
        //             })),
        //     );
        // }

        calculateTotals(updatedDetalles);
        calculatePeso(updatedDetalles);
    };

    // ✅ MEMOIZADO: Callbacks para ProductosTable (evitar re-renders infinitos)
    // ✅ REFACTORIZADO (2026-07-03): Recibir producto_id en lugar de index
    const handleManualTipoPrecioChange = useCallback((productoId: number) => {
        setManuallySelectedTipoPrecio((prev) => ({
            ...prev,
            [productoId]: true,
        }));
    }, []);

    const handleComboItemsChange = useCallback((detailIndex: number, items: any[]) => {
        setComboItemsMap((prev) => ({
            ...prev,
            [detailIndex]: items,
        }));
        console.log(`🔄 [create.tsx] Items del combo actualizado (índice ${detailIndex}):`, items);
    }, []);

    const handleDetallesActualizados = useCallback((nuevosDetalles: DetalleProducto[]) => {
        console.log('🔄 [create.tsx] ProductosTable notificó cambios en detalles por rangos');
        setDetallesWithProducts(nuevosDetalles);
        calculateTotals(nuevosDetalles);
        calculatePeso(nuevosDetalles);
    }, []);

    const calculateTotals = (detalles: DetalleProducto[]) => {
        // ✅ SIMPLIFICADO: Usar directamente el subtotal ya calculado en cada detalle
        let subtotal = 0;

        detalles.forEach((detalle) => {
            subtotal += detalle.subtotal || 0;
        });

        const descuentoGeneral = data.descuento || 0;
        // Por ahora no se suma impuesto al total
        const total = aCentavos(subtotal - descuentoGeneral);

        setData((prev) => ({
            ...prev,
            subtotal: aCentavos(subtotal),
            total: total,
        }));
    };

    /**
     * ✅ NUEVO: Calcular peso total de la venta
     * Fórmula: pesoTotal = Σ(cantidad × peso_producto)
     * Mismo patrón que calculateTotals()
     */
    const calculatePeso = (detalles: DetalleProducto[]) => {
        let pesoTotal = 0;

        // 🔑 Iterar cada detalle y sumar: cantidad * peso_producto
        detalles.forEach((detalle) => {
            const peso = detalle.producto?.peso || 0; // Peso del producto en kg
            const cantidad = detalle.cantidad || 0; // Cantidad vendida

            // Sumar: cantidad × peso
            pesoTotal += Number(cantidad) * Number(peso);
        });

        setData((prev) => ({
            ...prev,
            peso_total_estimado: pesoTotal,
        }));
    };

    // ✅ NUEVO: Función para limpiar manualmente el borrador de localStorage
    const limpiarBorrador = () => {
        setShowClearDraftConfirm(true); // Mostrar modal de confirmación
    };

    // ✅ NUEVO: Función para confirmar limpieza
    const confirmarLimpiarBorrador = () => {
        setShowClearDraftConfirm(false);

        try {
            localStorage.removeItem('venta-create-draft');
            // Resetear estados
            reset();
            setDetallesWithProducts([]);
            setClienteSeleccionado(null);
            setClienteValue(null);
            setClienteDisplay('');
            setManuallySelectedTipoPrecio({});

            // ✅ NUEVO: Seleccionar automáticamente cliente GENERAL después de limpiar
            const clienteGeneral = clientesSeguro.find((c: Cliente) => c.codigo_cliente === 'GENERAL');
            if (clienteGeneral) {
                setData('cliente_id', clienteGeneral.id);
                setClienteValue(clienteGeneral.id);
                setClienteDisplay(clienteGeneral.nombre + (clienteGeneral.nit ? ` (${clienteGeneral.nit})` : ''));
                setClienteSeleccionado(clienteGeneral);
            }

            NotificationService.success('Borrador de venta eliminado');
        } catch (error) {
            console.error('Error limpiando borrador:', error);
            NotificationService.error('Error al limpiar el borrador');
        }
    };

    // ✅ NUEVO (2026-05-08): Verificar si es farmacia y todos los productos permiten venta sin stock
    const puedeVenderSinStock = (): boolean => {
        if (!es_farmacia) return false;

        // Si es farmacia, verificar que TODOS los productos permitan venta sin stock
        return detallesWithProducts.every((detalle) => (detalle.producto as any)?.permite_venta_sin_stock === true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        // Si ya hay un envío en curso (validación o guardado), ignorar el nuevo intento
        if (submitLockRef.current) return;
        submitLockRef.current = true;
        // Farmacia: abrir la pestaña ya con el clic del usuario (los navegadores bloquean window.open tras un await)
        if (!isEditing && isFarmacia) {
            ventanaImpresionRef.current = window.open('about:blank', '_blank');
        }
        try {
            await procesarEnvioVenta();
        } finally {
            // Si la venta no llegó a crearse (cancelada o con error), la pestaña queda sin usar: se cierra
            ventanaImpresionRef.current?.close();
            ventanaImpresionRef.current = null;
            submitLockRef.current = false;
        }
    };

    const procesarEnvioVenta = async () => {
        // ✅ NUEVO: Permitir stock insuficiente para créditos O farmacias con productos sin stock
        const tipoPagoSeleccionado = tipos_pago?.find((t: any) => t.id === data.tipo_pago_id);
        const isCreditoPayment = tipoPagoSeleccionado?.codigo === 'CREDITO';
        const permiteSinStockFarmacia = puedeVenderSinStock(); // ✅ NUEVO (2026-05-08)

        // Validar stock antes de continuar (SOLO si NO es crédito Y NO es farmacia con productos sin stock)
        if (!stockValido && !isCreditoPayment && !permiteSinStockFarmacia) {
            NotificationService.error('No se puede proceder con la venta debido a stock insuficiente');
            return;
        }

        // Validar usando el servicio
        const dataToValidate = {
            ...data,
            detalles: detallesWithProducts.map((d) => ({
                id: d.id,
                producto_id: d.producto_id,
                cantidad: d.cantidad,
                precio_unitario: d.precio_unitario,
                descuento: d.descuento,
                subtotal: d.subtotal,
                // Almacén de la línea (el del precio elegido): el stock se valida contra ese almacén
                almacen_id: d.almacen_id,
            })),
        };
        const validationErrors = await ventasService.validateData(dataToValidate);
        if (validationErrors.length > 0) {
            validationErrors.forEach((error) => NotificationService.error(error));
            return;
        }

        // ✅ CORREGIDO (2026-09-04): Crear venta directamente sin modal de vista previa
        await handleConfirmSubmit();
    };

    const handleConfirmSubmit = async () => {
        // ✅ NUEVO: Prevenir múltiples clicks estableciendo loading state
        setIsSubmitting(true);

        // ✅ NUEVO: Verificar si el tipo de pago seleccionado es CREDITO y ajustar política de pago
        const tipoPagoSeleccionado = tipos_pago?.find((t: any) => t.id === data.tipo_pago_id);
        const politicaPagoFinal = tipoPagoSeleccionado?.codigo === 'CREDITO' ? 'CREDITO' : (data.politica_pago ?? 'ANTICIPADO_100');

        console.log(`🔍 handleConfirmSubmit - Verificación de tipo de pago:`, {
            tipo_pago_id: data.tipo_pago_id,
            tipoPagoSeleccionado: tipoPagoSeleccionado?.nombre,
            codigoTipoPago: tipoPagoSeleccionado?.codigo,
            politicaPagoOriginal: data.politica_pago,
            politicaPagoFinal,
        });

        const submitData = {
            ...data,
            // ✅ IMPORTANTE: Asegurar que estos campos se envíen explícitamente
            requiere_envio: data.requiere_envio ?? false,
            direccion_cliente_id: data.requiere_envio ? (data.direccion_cliente_id ?? null) : null,
            tipo_pago_id: data.tipo_pago_id ?? 1, // ✅ NUEVO: Tipo de pago seleccionado
            politica_pago: politicaPagoFinal, // ✅ MODIFICADO: Usar politica_pago calculada
            estado_pago: data.estado_pago ?? 'PAGADO',
            preventista_id: data.preventista_id ?? null, // ✅ ASEGURAR: Null si no está seleccionado
            idempotency_key: idempotencyKeyRef.current, // Evita duplicar la venta si la petición se repite
            detalles: detallesWithProducts.map((d, detailIndex) => {
                // ✅ MODIFICADO: Usar siempre d.precio_unitario (ya contiene valor editado manualmente o del tipo de precio)
                // NO usar precioRango para no sobrescribir ediciones manuales
                const precioFinal = d.precio_unitario;
                const subtotalFinal = aCentavos(Number(d.cantidad) * Number(precioFinal) - Number(d.descuento));

                const detalle: any = {
                    id: d.id,
                    producto_id: d.producto_id,
                    cantidad: d.cantidad,
                    precio_unitario: precioFinal,
                    descuento: d.descuento,
                    subtotal: subtotalFinal,
                    // ✅ NUEVO: Enviar información de fraccionado para que backend calcule correctamente
                    es_fraccionado: d.es_fraccionado || false,
                    unidad_venta_id: d.unidad_venta_id || undefined,
                    // ✅ NUEVO: Enviar tipo de precio seleccionado para guardar en BD
                    tipo_precio_id: d.tipo_precio_id || undefined,
                    tipo_precio_nombre: d.tipo_precio_nombre || undefined,
                    // Almacén del que descuenta la línea (ej. REFRIGERADOR para fríos); sin él, el de la empresa
                    almacen_id: d.almacen_id || undefined,
                };

                // ✅ NUEVO: Si es combo, agregar items seleccionados
                if ((d.producto as any)?.es_combo) {
                    const comboItems = comboItemsMap[detailIndex] || (d.producto as any).combo_items || [];
                    // ✅ IMPORTANTE: Incluir cantidad de cada item para que aparezca en impresión
                    detalle.combo_items_seleccionados = comboItems.map((item: any) => ({
                        combo_item_id: item.id,
                        producto_id: item.producto_id,
                        cantidad: item.cantidad || 0, // ✅ NUEVO: Incluir cantidad del item
                        precio_unitario: item.precio_unitario || item.producto?.precio_venta || 0, // ✅ NUEVO (2026-06-02): Precio del componente
                        incluido: item.incluido !== false, // true si está incluido, false si está excluido
                    }));

                    console.log(`📦 [handleConfirmSubmit] Combo ${d.producto?.nombre}:`, {
                        producto_id: d.producto_id,
                        cantidad_combo: d.cantidad,
                        total_items: comboItems.length,
                        items_incluidos: comboItems.filter((i: any) => i.incluido !== false).length,
                        items_almacenados: comboItems.map((i: any) => ({
                            id: i.id,
                            producto_id: i.producto_id,
                            cantidad: i.cantidad,
                            incluido: i.incluido,
                        })),
                        detalles_enviados: detalle.combo_items_seleccionados,
                    });
                }

                return detalle;
            }),
        };

        // ✅ NUEVO (2026-05-03): Preparar pagos con desglose de Efectivo + Transferencia
        // ✅ CORREGIDO (2026-09-04): Ahora se aplica a TODAS las empresas, no solo farmacias
        const pagosAEnviar = [];

        // Desglose de Efectivo + Transferencia (para TODAS las empresas)
        const efectivo = Number(montoEfectivo) || 0;
        const transferencia = Number(montoTransferencia) || 0;

        if (efectivo > 0) {
            pagosAEnviar.push({
                tipo_pago_id: 1, // EFECTIVO
                monto: efectivo,
            });
        }

        if (transferencia > 0) {
            pagosAEnviar.push({
                tipo_pago_id: 2, // TRANSFERENCIA/QR
                monto: transferencia,
            });
        }

        console.log('💳 [VentaForm] Pagos desglosados a enviar:', {
            cantidad_formas_pago: pagosAEnviar.length,
            detalle_pagos: pagosAEnviar.map((p) => ({
                tipo_pago_id: p.tipo_pago_id,
                tipo_pago: p.tipo_pago_id === 1 ? 'EFECTIVO' : p.tipo_pago_id === 2 ? 'TRANSFERENCIA/QR' : 'OTRO',
                monto: p.monto,
            })),
            total_pagado: pagosAEnviar.reduce((sum, p) => sum + p.monto, 0),
        });

        // Fallback: si no hay desglose, usar monto único con tipo_pago_id seleccionado
        if (pagosAEnviar.length === 0) {
            const montoPagado = Number(data.monto_pagado_inicial) || 0;

            if (montoPagado > 0 && data.tipo_pago_id) {
                pagosAEnviar.push({
                    tipo_pago_id: data.tipo_pago_id,
                    monto: montoPagado,
                });

                console.log('💳 [VentaForm] Pago único (FALLBACK) a enviar:', {
                    tipo_pago_id: data.tipo_pago_id,
                    tipo_pago_nombre:
                        data.tipo_pago_id === 1
                            ? 'EFECTIVO'
                            : data.tipo_pago_id === 2
                              ? 'TRANSFERENCIA/QR'
                              : data.tipo_pago_id === 3
                                ? 'CRÉDITO'
                                : data.tipo_pago_id === 4
                                  ? 'MIXTO'
                                  : 'OTRO',
                    monto: montoPagado,
                });
            }
        }

        if (pagosAEnviar.length > 0) {
            (submitData as any).pagos = pagosAEnviar;
        }

        try {
            const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content');
            const method = isEditing && venta ? 'PUT' : 'POST';
            const url = isEditing && venta ? `/ventas/${venta.id}` : '/ventas';

            console.log('🚚 [VentaForm] Estado final antes de enviar:', {
                requiere_envio: submitData.requiere_envio,
                direccion_cliente_id: submitData.direccion_cliente_id,
                cliente_id: submitData.cliente_id,
                entrega_id: submitData.entrega_id,
                politica_pago: submitData.politica_pago,
            });

            // ✅ NUEVO: Log detallado de lo que se envía al backend
            const requestBody = JSON.stringify(submitData);
            console.group(`📤 PETICIÓN AL BACKEND - ${method} ${url}`);
            console.log('Datos enviados (objeto):', submitData);
            console.log(
                'Detalles:',
                submitData.detalles.map((d, i) => ({
                    index: i,
                    producto_id: d.producto_id,
                    cantidad: d.cantidad,
                    precio_unitario: d.precio_unitario,
                    descuento: d.descuento,
                    subtotal: d.subtotal,
                    es_fraccionado: d.es_fraccionado,
                    unidad_venta_id: d.unidad_venta_id,
                })),
            );
            console.log('Totales:', {
                subtotal: submitData.subtotal,
                descuento: submitData.descuento,
                impuesto: submitData.impuesto,
                total: submitData.total,
            });
            console.log('JSON a enviar:', requestBody);
            console.groupEnd();

            const response = await fetch(url, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': csrfToken || '',
                    'X-Requested-With': 'XMLHttpRequest',
                    Accept: 'application/json',
                },
                body: requestBody,
            });

            const result = await response.json();

            // ✅ NUEVO: Log de la respuesta del backend
            console.group(`📥 RESPUESTA DEL BACKEND - Status: ${response.status}`);
            console.log('Respuesta completa:', result);
            console.groupEnd();

            if (result.success && result.data?.id) {
                // ✅ ÉXITO: Mostrar notificación, limpiar formulario y mostrar modal de salida
                const ventaId = result.data.id;
                const mensaje = isEditing ? 'Venta actualizada exitosamente' : 'Venta creada exitosamente';

                console.group(`✅ VENTA CREADA EXITOSAMENTE`);
                console.log('ID:', result.data.id);
                console.log('Número:', result.data.numero);
                console.log('Total:', result.data.total);
                console.log('Datos completos:', result.data);
                console.groupEnd();

                NotificationService.success(mensaje);

                // ✅ NUEVO: Limpiar localStorage después de envío exitoso
                localStorage.removeItem('venta-create-draft');
                console.log('✅ Borrador de venta eliminado del localStorage');

                // La venta ya existe: el próximo formulario necesita una clave nueva
                idempotencyKeyRef.current = generarIdempotencyKey();

                // ✅ Limpiar todo el formulario y estados
                reset(); // Limpiar datos del formulario
                setDetallesWithProducts([]); // Limpiar detalles de productos
                setClienteSeleccionado(null); // Limpiar cliente seleccionado
                setClienteValue(null); // Limpiar valor del cliente
                setClienteDisplay(''); // Limpiar display del cliente
                precioRango.reset(); // Limpiar estado del carrito de precios
                setMontoEfectivo(''); // Limpiar monto efectivo
                setMontoTransferencia(''); // Limpiar monto transferencia
                setPagos([]);

                // Impresión automática del ticket al crear la venta: desactivada por ahora (no imprime directo a la impresora)
                // if (!isEditing) {
                //     imprimirPdfSilencioso(`/ventas/${ventaId}/imprimir?formato=TICKET_80&accion=stream`);
                // }

                // ✅ Farmacia: la impresión se abre directo en la pestaña preparada al enviar (solo al crear, no al editar)
                if (!isEditing && isFarmacia) {
                    const urlImpresion = `/ventas/${ventaId}/imprimir?formato=TICKET_80&accion=stream`;
                    const pestana = ventanaImpresionRef.current;
                    ventanaImpresionRef.current = null;
                    if (pestana && !pestana.closed) {
                        pestana.location.href = urlImpresion;
                    } else {
                        window.open(urlImpresion, '_blank');
                    }
                }

                // ✅ NUEVO: Seleccionar automáticamente cliente GENERAL después de limpiar
                const clienteGeneral = clientesSeguro.find((c: Cliente) => c.codigo_cliente === 'GENERAL');
                if (clienteGeneral) {
                    setData('cliente_id', clienteGeneral.id);
                    setClienteValue(clienteGeneral.id);
                    setClienteDisplay(clienteGeneral.nombre + (clienteGeneral.nit ? ` (${clienteGeneral.nit})` : ''));
                    setClienteSeleccionado(clienteGeneral);
                }

                // ✅ NUEVO (2026-09-10): Focus automático en el input de búsqueda de productos
                setTimeout(() => {
                    document.getElementById('product-search-input')?.focus();
                }, 0);

                // ✅ NUEVO (2026-07-16): Detectar si hay prestables y abrir pantalla de préstamo
                (async () => {
                    try {
                        // Obtener detalles completos de la venta (incluyendo prestables)
                        const ventaCompleta = await fetch(`/api/ventas/${ventaId}`, {
                            headers: {
                                'Content-Type': 'application/json',
                                Accept: 'application/json',
                            },
                        }).then((res) => res.json());

                        if (ventaCompleta.success && ventaCompleta.data?.detalles) {
                            // Verificar si hay productos con prestables
                            if (tieneProductosPrestables(ventaCompleta.data.detalles)) {
                                console.log('✅ Detectados productos con prestables, abriendo pantalla de préstamo...');

                                // Calcular prestables para la venta
                                const prestables = calcularPrestamesParaVenta(ventaCompleta.data.detalles);

                                // Obtener código del cliente para determinar tipo de préstamo
                                const clienteCodigo = ventaCompleta.data.cliente?.codigo;

                                // ✅ DEBUG: Mostrar información del cliente
                                console.group('%c👥 CLIENTE INFORMACIÓN', 'color: #9c27b0; font-weight: bold; font-size: 12px');
                                console.log('ID:', ventaCompleta.data.cliente_id);
                                console.log('Nombre:', ventaCompleta.data.cliente?.nombre);
                                console.log('Código:', clienteCodigo);
                                console.log('Es EVENTO:', clienteCodigo === 'EVENTO');
                                console.groupEnd();

                                // Abrir pantalla de préstamo en nueva ventana
                                abrirPantallaPrestamoEnNuevaVentana(
                                    ventaCompleta.data.cliente_id,
                                    clienteCodigo,
                                    ventaId,
                                    prestables,
                                    ventaCompleta.data.direccion_cliente_id,
                                );
                            }
                        }
                    } catch (error) {
                        console.error('⚠️ Error al detectar prestables:', error);
                        // No fallar el flujo si hay error al obtener detalles de prestables
                    }
                })();
            } else {
                // ❌ ERROR: Mostrar mensaje y mantener formulario
                const errorMessage = result.message || 'Error al procesar la venta';

                // ✅ NUEVO: Log detallado del error del backend
                console.group(`❌ ERROR AL CREAR VENTA`);
                console.log('Status HTTP:', response.status, response.statusText);
                console.log('Mensaje:', result.message);
                console.log('Errores detallados:');
                if (result.errors) {
                    Object.entries(result.errors).forEach(([campo, mensajes]) => {
                        console.log(`  ${campo}:`, mensajes);
                    });
                }

                // ✅ NUEVO: Mostrar información de debug si está disponible
                if (result.debug) {
                    console.group('🔍 INFORMACIÓN DE DEBUG DEL BACKEND');
                    console.log('Detalles enviados:', result.debug.detalles_enviados);
                    console.log('Subtotal enviado:', result.debug.subtotal_enviado);
                    console.log('Total enviado:', result.debug.total_enviado);
                    console.groupEnd();
                }

                console.log('Respuesta completa:', result);
                console.groupEnd();

                // ✅ MEJORADO: Extraer mensajes específicos de los errores y mostrar en toast
                if (result.errors && Object.keys(result.errors).length > 0) {
                    // Si hay errores específicos por campo, mostrar el primero de cada campo
                    let primemerError = null;
                    Object.entries(result.errors).forEach(([campo, mensajes]: [string, any]) => {
                        if (Array.isArray(mensajes) && mensajes.length > 0) {
                            const mensaje = mensajes[0]; // Tomar el primer mensaje del campo
                            if (!primemerError) {
                                primemerError = mensaje;
                            }
                            // Log cada error
                            console.log(`❌ ${campo}:`, mensaje);
                        }
                    });

                    // Mostrar el primer error específico en el toast
                    if (primemerError) {
                        NotificationService.error(primemerError);
                    } else {
                        NotificationService.error(errorMessage);
                    }
                } else {
                    NotificationService.error(errorMessage);
                }
            }
        } catch (error) {
            console.error('❌ Error en la petición:', {
                error: error,
                mensaje: error instanceof Error ? error.message : 'Error desconocido',
                stack: error instanceof Error ? error.stack : undefined,
            });
            NotificationService.error('Error al procesar la venta. Intente nuevamente.');
        } finally {
            // ✅ NUEVO: Permitir volver a hacer click después de completar la petición
            setIsSubmitting(false);
        }
    };

    // ✅ MODIFICADO: Obtener entidades relacionadas - usar clienteSeleccionado si está cargado
    const selectedCliente = clienteSeleccionado || clientesSeguro.find((c) => c.id === data.cliente_id);
    const selectedClienteForModal = selectedCliente
        ? {
              id: selectedCliente.id,
              nombre: selectedCliente.nombre,
              nit: selectedCliente.nit || undefined,
              telefono: selectedCliente.telefono || undefined,
              email: selectedCliente.email || undefined,
              direccion: selectedCliente.direccion || undefined,
          }
        : undefined;
    const selectedMoneda = monedasSeguro.find((m) => m.id === data.moneda_id);
    const selectedEstado = estadosSeguro.find((e) => e.id === data.estado_documento_id);

    // Mostrar alert si no hay caja abierta
    if (!cargandoCaja && !cajaInfo?.tiene_caja_abierta) {
        return (
            <AppLayout
                breadcrumbs={[
                    { title: 'Ventas', href: '/ventas' },
                    { title: 'Nueva venta', href: '#' },
                ]}
            >
                <Head title="Nueva venta" />
                <div className="space-y-4 p-6">
                    <div className="rounded-lg border border-red-500 bg-red-50 p-4 dark:bg-red-900/20">
                        <h3 className="text-lg font-semibold text-red-700 dark:text-red-400">🚫 Caja Cerrada</h3>
                        <p className="mt-2 text-red-600 dark:text-red-300">
                            No puedes crear una venta sin una caja abierta. Por favor, abre una caja primero desde el módulo de Cajas.
                        </p>
                    </div>
                    <Link
                        href="/cajas"
                        className="inline-block rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-800"
                    >
                        Ir a Cajas
                    </Link>
                </div>
            </AppLayout>
        );
    }

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: isEditing ? 'Editar venta' : 'Nueva venta', href: '#' },
            ]}
        >
            <Head title={isEditing ? 'Editar venta' : 'Nueva venta'} />

            <form onSubmit={handleSubmit} className="space-y-2 px-2 py-2">
                {/* Indicador de verificación de caja */}
                {cargandoCaja && (
                    <div className="rounded-lg border border-blue-300 bg-blue-50 p-4 dark:bg-blue-900/20">
                        <div className="flex items-center gap-2 text-blue-700 dark:text-blue-300">
                            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-400 border-t-transparent"></span>
                            Verificando estado de caja...
                        </div>
                    </div>
                )}

                {/* Banner de advertencia - caja sin abrir */}
                {shouldShowBanner && (
                    <div className="mb-4">
                        <AlertSinCaja onAbrir={() => router.visit('/cajas')} onVerCajas={() => router.visit('/cajas')} />
                    </div>
                )}

                {/* Información básica */}
                <div className="rounded-lg border border-neutral-200 bg-white p-3 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 items-start">
                        {/* Campo número oculto - se genera automáticamente */}
                        <input type="hidden" value={data.numero} onChange={(e) => setData('numero', e.target.value)} />
                        {/* Campo moneda oculto - se establece automáticamente a BOB */}
                        <input type="hidden" value={data.moneda_id} onChange={(e) => setData('moneda_id', Number(e.target.value))} />

                        <div>
                            <InputSearch
                                id="cliente_search"
                                label="Cliente"
                                value={clienteValue}
                                displayValue={clienteDisplay}
                                onSearch={searchClientes}
                                onChange={(value, option) => {
                                    setData('cliente_id', value || 0);
                                    setClienteValue(value);
                                    if (option) {
                                        setClienteDisplay(option.label);
                                    } else {
                                        setClienteDisplay('');
                                    }
                                }}
                                placeholder="Buscar cliente por nombre, NIT/CI o teléfono..."
                                emptyText="No se encontraron clientes"
                                error={errors.cliente_id}
                                required={true}
                                allowScanner={false}
                                showCreateButton={true}
                                buscarAlEnfocar={true}
                                onCreateClick={handleCreateCliente}
                                createButtonText="Crear Cliente"
                                showCreateIconButton={true}
                                createIconButtonTitle="Crear nuevo cliente"
                                className="w-full"
                            />
                            {errors.cliente_id && <p className="mt-1 text-sm text-red-600">{errors.cliente_id}</p>}
                            {selectedCliente && (
                                <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                                    {selectedCliente.telefono && <span>📱 {selectedCliente.telefono}</span>}
                                    {selectedCliente.nit && (
                                        <span>
                                            {selectedCliente.telefono ? ' • ' : ''}NIT: {selectedCliente.nit}
                                        </span>
                                    )}
                                    {selectedCliente.email && (
                                        <span>
                                            {selectedCliente.telefono || selectedCliente.nit ? ' • ' : ''}Email: {selectedCliente.email}
                                        </span>
                                    )}
                                </p>
                            )}
                        </div>

                        {/* ✅ NUEVO: Selector de tipo de pago con validación de crédito */}
                        {clienteSeleccionado && (
                            <div>
                                <SearchSelect
                                    label="Tipo de Pago"
                                    placeholder="Seleccionar tipo de pago"
                                    value={data.tipo_pago_id || ''}
                                    options={tiposPagoDisponibles}
                                    onChange={(value) => setData('tipo_pago_id', value ? Number(value) : 0)}
                                    required
                                    error={errors.tipo_pago_id}
                                    searchPlaceholder="Buscar tipo de pago..."
                                    emptyText="No se encontraron tipos de pago"
                                />
                                {/* Mostrar advertencia si el cliente no puede usar crédito y se intentó seleccionar */}
                                {!clienteSeleccionado?.puede_tener_credito && data.tipo_pago_id === tiposPagoSeguro.find((t) => t.codigo === 'CREDITO')?.id && (
                                    <p className="mt-2 text-sm text-yellow-600 dark:text-yellow-400">
                                        ⚠️ Este cliente no tiene habilitado crédito. Selecciona otro tipo de pago.
                                    </p>
                                )}
                                {clienteSeleccionado?.puede_tener_credito && (
                                    <p className="mt-2 text-xs text-green-600 dark:text-green-400">
                                        ✓ Este cliente puede usar crédito
                                    </p>
                                )}
                            </div>
                        )}

                        {/* ✅ REFACTORIZADO (2026-07-03): Toggle Switch elegante en lugar de dos botones */}
                        {logistica_envios && (
                            <div className="flex flex-col justify-end gap-2">
                                {/* <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                                    🚚 Requiere Envío
                                </label> */}
                                <div className="flex items-center gap-3">
                                    {/* Toggle Switch */}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const nuevoValor = !data.requiere_envio;
                                            console.log('🚚 [VentaForm] Requiere envío:', nuevoValor);
                                            setData('requiere_envio', nuevoValor);
                                            if (!nuevoValor) {
                                                setData('direccion_cliente_id', null);
                                            }
                                        }}
                                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
                                            data.requiere_envio ? 'bg-green-500 dark:bg-green-600' : 'bg-neutral-300 dark:bg-neutral-600'
                                        }`}
                                    >
                                        <span
                                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-200 ${
                                                data.requiere_envio ? 'translate-x-6' : 'translate-x-1'
                                            }`}
                                        />
                                    </button>
                                    {/* Etiqueta descriptiva */}
                                    <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                                        {data.requiere_envio ? '✅ Sí, requiere envío' : '❌ No requiere envío'}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Sección de Envío - Solo visible si logistica_envios = true Y requiere_envio = true */}
                    {logistica_envios && data.requiere_envio && (
                        <div className="mt-2 border-t border-neutral-200 pt-2 dark:border-neutral-800">
                            <h3 className="text-md mb-2 font-medium text-neutral-900 dark:text-white">🚚 Detalles de Envío</h3>

                            {/* Campos de envío */}
                            <div className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950/40">
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    {/* ✅ NUEVO: Selector de política de pago para envíos - Moderno */}
                                    <div>
                                        {/* <label className="mb-3 block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">💳 Política de Pago</label> */}
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-1">
                                            <button
                                                type="button"
                                                onClick={() => setData('politica_pago', 'CONTRA_ENTREGA')}
                                                className={`rounded-lg border-2 p-2 text-left transition-all duration-200 ${
                                                    data.politica_pago === 'CONTRA_ENTREGA'
                                                        ? 'border-neutral-900 bg-neutral-100 shadow-sm dark:border-neutral-100 dark:bg-neutral-800'
                                                        : 'border-neutral-300 bg-white hover:border-neutral-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-neutral-500'
                                                }`}
                                            >
                                                <div
                                                    className={`text-2xl ${data.politica_pago === 'CONTRA_ENTREGA' ? 'text-blue-600 dark:text-blue-400' : 'text-neutral-500 dark:text-neutral-400'}`}
                                                >
                                                    <p
                                                        className={`text-sm font-semibold ${data.politica_pago === 'CONTRA_ENTREGA' ? 'text-blue-700 dark:text-blue-300' : 'text-neutral-900 dark:text-neutral-100'}`}
                                                    >
                                                        🚚 Contra Entrega
                                                    </p>
                                                    <p
                                                        className={`text-xs ${data.politica_pago === 'CONTRA_ENTREGA' ? 'text-blue-600 dark:text-blue-400' : 'text-neutral-500 dark:text-neutral-400'}`}
                                                    >
                                                        Pago al recibir
                                                    </p>
                                                </div>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setData('politica_pago', 'ANTICIPADO_100')}
                                                className={`rounded-lg border-2 p-2 text-left transition-all duration-200 ${
                                                    data.politica_pago === 'ANTICIPADO_100'
                                                        ? 'border-neutral-900 bg-neutral-100 shadow-sm dark:border-neutral-100 dark:bg-neutral-800'
                                                        : 'border-neutral-300 bg-white hover:border-neutral-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-neutral-500'
                                                }`}
                                            >
                                                <p
                                                    className={`text-sm font-semibold ${data.politica_pago === 'ANTICIPADO_100' ? 'text-green-700 dark:text-green-300' : 'text-neutral-900 dark:text-neutral-100'}`}
                                                >
                                                    ⚡Anticipado 100%
                                                </p>
                                                <p
                                                    className={`text-xs ${data.politica_pago === 'ANTICIPADO_100' ? 'text-green-600 dark:text-green-400' : 'text-neutral-500 dark:text-neutral-400'}`}
                                                >
                                                    Antes de enviar
                                                </p>
                                            </button>
                                        </div>
                                    </div>

                                    {/* ✅ NUEVO: Campo de Logística de Envíos - mostrar solo si logistica_envios (prop global) = true */}
                                    {(() => {
                                        const mostrar = logistica_envios;
                                        return (
                                            mostrar && (
                                                <div className="grid grid-cols-1 gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:grid-cols-1 dark:border-neutral-800 dark:bg-neutral-950/40">
                                                    {/* ✅ NUEVO: Selector de Preventista */}
                                                    <div className="dark:border-green-800">
                                                        <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                                                            👤 Preventista (Opcional)
                                                        </label>
                                                        {cargandoPrevenstitas ? (
                                                            <div className="flex items-center gap-2 text-green-600 dark:text-green-400">
                                                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-green-600 border-t-transparent"></div>
                                                                <span className="text-sm">Cargando preventistas...</span>
                                                            </div>
                                                        ) : preventistas.length > 0 ? (
                                                            <select
                                                                value={data.preventista_id || ''}
                                                                onChange={(e) =>
                                                                    setData('preventista_id', e.target.value ? Number(e.target.value) : null)
                                                                }
                                                                className="w-full rounded-md border border-neutral-300 h-8 px-2 text-xs shadow-sm focus:border-neutral-500 focus:ring-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                                                            >
                                                                <option value="">-- Selecciona un preventista --</option>
                                                                {preventistas.map((prev) => (
                                                                    <option key={prev.id} value={prev.id}>
                                                                        {prev.name}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <p className="text-sm text-amber-600 dark:text-amber-400">
                                                                ⚠️ No hay preventistas disponibles
                                                            </p>
                                                        )}
                                                    </div>

                                                    {/* ✅ NUEVO: Selector de Entrega con Búsqueda */}
                                                    <div className="dark:border-green-800">
                                                        <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                                                            🚚 Asignar a Entrega (Opcional)
                                                        </label>
                                                        <EntregaSearchSelector
                                                            value={data.entrega_id}
                                                            onValueChange={(value) => setData('entrega_id', value ? Number(value) : null)}
                                                        />
                                                    </div>
                                                </div>
                                            )
                                        );
                                    })()}

                                    {/* ✅ NUEVO: Card de información del cliente */}
                                    {clienteSeleccionado && (
                                        <div className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950/40">
                                            {/* Selector de direcciones */}
                                            <div className="dark:border-amber-800">
                                                <label className="mb-2 block text-sm font-semibold text-neutral-900 dark:text-white">
                                                    📍 Direcciones Disponibles
                                                </label>
                                                {cargandoDirecciones ? (
                                                    <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                                                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-amber-600 border-t-transparent"></div>
                                                        <span className="text-sm">Cargando direcciones...</span>
                                                    </div>
                                                ) : direccionesDisponibles.length > 0 ? (
                                                    <div className="space-y-2">
                                                        {direccionesDisponibles.map((dir) => (
                                                            <button
                                                                key={dir.id}
                                                                type="button"
                                                                onClick={() => setData('direccion_cliente_id', dir.id)}
                                                                className={`w-full rounded-lg border-2 px-3 py-3 text-left transition-all ${
                                                                    data.direccion_cliente_id === dir.id
                                                                        ? 'border-neutral-900 bg-neutral-100 shadow-sm dark:border-neutral-100 dark:bg-neutral-800'
                                                                        : 'border-neutral-300 bg-white hover:border-blue-400 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-blue-500'
                                                                }`}
                                                            >
                                                                {/* Observaciones como dato principal */}
                                                                {dir.observaciones ? (
                                                                    <>
                                                                        <div className="flex items-center justify-between">
                                                                            <p className="text-sm font-semibold text-neutral-900 uppercase dark:text-white">
                                                                                🏷️ {dir.observaciones}
                                                                            </p>
                                                                            {dir.es_principal && (
                                                                                <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-800 dark:text-green-100">
                                                                                    Principal
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {/* <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                                                                            📮 {dir.direccion}
                                                                        </p> */}
                                                                        {dir.localidad && (
                                                                            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-500">
                                                                                🏘️{' '}
                                                                                {typeof dir.localidad === 'string'
                                                                                    ? dir.localidad
                                                                                    : dir.localidad?.nombre}
                                                                            </p>
                                                                        )}
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <div className="flex items-center justify-between">
                                                                            <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                                                                                📮 {dir.direccion}
                                                                            </p>
                                                                            {dir.es_principal && (
                                                                                <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-800 dark:text-green-100">
                                                                                    Principal
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {dir.localidad && (
                                                                            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                                                                                🏘️{' '}
                                                                                {typeof dir.localidad === 'string'
                                                                                    ? dir.localidad
                                                                                    : dir.localidad?.nombre}
                                                                            </p>
                                                                        )}
                                                                    </>
                                                                )}
                                                                {data.direccion_cliente_id === dir.id && (
                                                                    <div className="mt-2 flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                                                                        ✅ Seleccionada
                                                                    </div>
                                                                )}
                                                            </button>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="rounded bg-amber-100 p-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
                                                        ⚠️ El cliente no tiene direcciones registradas. Completa la dirección manualmente a
                                                        continuación.
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                    <ProductosTable
                        productos={productosSeguro}
                        detalles={detallesWithProducts}
                        onAddProduct={addProductToDetail}
                        onCambiarProductoLinea={(index, producto) => addProductToDetail(producto, index)}
                        alertaAlmacenPrecio={alertaAlmacenPrecio}
                        transferencia={{ monto: data.transferencia_monto, tipo: data.transferencia_tipo }}
                        onTransferenciaChange={(cambios) => {
                            if (cambios.monto !== undefined) setData('transferencia_monto', cambios.monto);
                            if (cambios.tipo !== undefined) setData('transferencia_tipo', cambios.tipo);
                        }}
                        transferenciaError={(errors.transferencia_monto || errors.transferencia_tipo) as string | undefined}
                        onUpdateDetail={updateDetail}
                        onUpdateDetailMultiple={updateDetailMultiple} // ✅ NUEVO (2026-07-03): Actualizar múltiples campos de una sola vez
                        onRemoveDetail={removeDetail}
                        onTotalsChange={calculateTotals}
                        tipo="venta"
                        errors={errors}
                        showLoteFields={false}
                        almacen_id={almacen_id_empresa} // ✅ MODIFICADO: Pasar almacén de la empresa
                        almacenesVenta={almacenes_venta}
                        subtotalEditable
                        onDuplicarLinea={duplicarLinea}
                        cliente_id={clienteSeleccionado?.id || null} // ✅ NUEVO: Pasar cliente para filtrar tipos_precio
                        isClienteGeneral={clienteSeleccionado?.codigo_cliente === 'GENERAL'} // ✅ NUEVO: Indicar si es cliente GENERAL para seleccionar tipo de precio
                        manuallySelectedTipoPrecio={manuallySelectedTipoPrecio} // ✅ NUEVO: Pasar estado de selecciones manuales
                        isCalculatingPrices={precioRango.loading} // ✅ NUEVO: Mostrar indicador de carga
                        onUpdateDetailUnidadConPrecio={updateDetailUnidadConPrecio} // ✅ NUEVO: Actualizar unidad y precio juntos
                        onManualTipoPrecioChange={handleManualTipoPrecioChange} // ✅ MEMOIZADO
                        onComboItemsChange={handleComboItemsChange} // ✅ MEMOIZADO
                        carritoCalculado={precioRango.carritoCalculado} // ✅ NUEVO (2026-02-17): Pasar datos de rangos al componente
                        onDetallesActualizados={handleDetallesActualizados} // ✅ MEMOIZADO
                        es_farmacia={es_farmacia} // ✅ NUEVO: Indicador para mostrar/ocultar campos de medicamentos
                    />
                </div>
                {/* Totales */}
                {detallesWithProducts.length > 0 && (
                    <div className="rounded-lg border border-neutral-200 bg-white p-3 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            {/* Descuento general */}
                            <div>
                                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Descuento general</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={data.descuento === 0 && data.descuento.toString() === '0' ? '' : data.descuento}
                                    onChange={(e) => {
                                        const valor = e.target.value;
                                        const descuento = valor === '' ? 0 : parseFloat(valor);
                                        if (!isNaN(descuento) && descuento >= 0) {
                                            setData('descuento', descuento);
                                            setData('total', data.subtotal - descuento);
                                        }
                                    }}
                                    className="w-full h-8 rounded-md border border-neutral-300 px-2 text-right text-xs tabular-nums shadow-sm focus:border-blue-500 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                                    placeholder="0.00"
                                />
                            </div>

                            {/* Desglose de Pagos: Efectivo */}
                            <div>
                                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Efectivo</label>
                                <div className="flex items-center gap-2">
                                    <span className="text-sm text-neutral-600 dark:text-neutral-400">Bs.</span>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={montoEfectivo}
                                        onChange={(e) => {
                                            const valor = e.target.value;
                                            setMontoEfectivo(valor === '' ? '' : parseFloat(valor) || 0);
                                        }}
                                        disabled={isSubmitting}
                                        className="flex-1 [appearance:textfield] h-8 rounded-md border border-neutral-300 px-2 text-right text-xs tabular-nums shadow-sm focus:border-blue-500 focus:ring-blue-500 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white [&::-webkit-inner-spin-button]:[appearance:none] [&::-webkit-outer-spin-button]:[appearance:none]"
                                        placeholder="0.00"
                                    />
                                </div>
                            </div>

                            {/* Desglose de Pagos: Transferencia/QR */}
                            <div>
                                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Transferencia/QR</label>
                                <div className="flex items-center gap-2">
                                    <span className="text-sm text-neutral-600 dark:text-neutral-400">Bs.</span>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={montoTransferencia}
                                        onChange={(e) => {
                                            const valor = e.target.value;
                                            setMontoTransferencia(valor === '' ? '' : parseFloat(valor) || 0);
                                        }}
                                        disabled={isSubmitting}
                                        className="flex-1 [appearance:textfield] h-8 rounded-md border border-neutral-300 px-2 text-right text-xs tabular-nums shadow-sm focus:border-blue-500 focus:ring-blue-500 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white [&::-webkit-inner-spin-button]:[appearance:none] [&::-webkit-outer-spin-button]:[appearance:none]"
                                        placeholder="0.00"
                                    />
                                </div>
                                {/* ✅ NUEVO: Generar QR para mostrarle al cliente (ayuda visual, no confirma el pago solo) */}
                                {/* <button
                                    type="button"
                                    onClick={() => setShowQrCobroModal(true)}
                                    disabled={(Number(montoTransferencia) || data.total) <= 0}
                                    className="mt-1 w-full rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-blue-900/20 dark:text-blue-300 dark:hover:bg-blue-900/40"
                                >
                                    📱 Generar QR
                                </button> */}
                            </div>
                        </div>

                        {/* ✅ MEJORADO (2026-09-07): Resumen completo de la transacción con cálculo automático de cambio */}
                        <div className="space-y-2 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-950/40">
                            {/* Descuento */}
                            {data.descuento > 0 && (
                                <>
                                    <div className="flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-400">
                                        <span>Subtotal:</span>
                                        <span className="font-medium">
                                            {formatCurrencyMinimalDecimals(data.subtotal)}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="text-red-600 dark:text-red-400">Descuento:</span>
                                        <span className="font-medium text-red-600 dark:text-red-400">
                                            -{formatCurrencyMinimalDecimals(data.descuento)}
                                        </span>
                                    </div>
                                </>
                            )}

                            {/* Total (Siempre visible) */}
                            <div className="flex items-center justify-between border-t border-neutral-200 py-2 dark:border-neutral-800">
                                <span className="text-sm font-bold text-neutral-900 dark:text-white">Total a Pagar:</span>
                                <span className="text-xl font-bold text-neutral-900 dark:text-white">
                                    {formatCurrencyMinimalDecimals(data.total)}
                                </span>
                            </div>

                            {/* Monto Pagado y Cambio */}
                            {(() => {
                                const montoPagado = Number(data.monto_pagado_inicial) || 0;
                                const diferencia = montoPagado - data.total;
                                const tieneDeuda = montoPagado < data.total && montoPagado > 0;
                                const tieneCambio = diferencia > 0;
                                const esPagoExacto = Math.abs(diferencia) < 0.01;

                                if (montoPagado === 0) {
                                    return (
                                        <div className="flex items-center justify-between pt-2 text-xs text-neutral-500 dark:text-neutral-400">
                                            <span>Monto Pagado:</span>
                                            <span className="font-medium">Bs. 0.00</span>
                                        </div>
                                    );
                                }

                                return (
                                    <>
                                        {/* Monto Pagado */}
                                        <div className="flex items-center justify-between text-sm dark:text-neutral-300">
                                            <span className="text-neutral-700 dark:text-neutral-300">Monto Pagado:</span>
                                            <span className="font-medium text-neutral-900 dark:text-white">
                                                {formatCurrencyMinimalDecimals(montoPagado)}
                                            </span>
                                        </div>

                                        {/* Cambio / Deuda / Pago Exacto */}
                                        <div
                                            className={`flex items-center justify-between rounded p-2 text-sm font-bold ${
                                                tieneDeuda
                                                    ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                                                    : esPagoExacto
                                                      ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                                                      : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                                            }`}
                                        >
                                            <span className="flex items-center gap-1">
                                                {tieneDeuda && '⚠️'}
                                                {esPagoExacto && '✅'}
                                                {tieneCambio && '💵'}
                                                {tieneDeuda ? 'Falta:' : esPagoExacto ? 'Pago Exacto' : 'Cambio:'}
                                            </span>
                                            <span className="text-right">
                                                {tieneDeuda
                                                    ? formatCurrencyMinimalDecimals(Math.abs(diferencia))
                                                    : esPagoExacto
                                                      ? 'Bs. 0.00'
                                                      : formatCurrencyMinimalDecimals(diferencia)}
                                            </span>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                )}

                {/* Acciones */}
                <div className="sticky bottom-0 z-10 -mx-2 flex items-center justify-end gap-2 border-t border-neutral-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/90">
                    <Link
                        href="/ventas"
                        className="inline-flex items-center rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800"
                    >
                        Cancelar
                    </Link>

                    {/* ✅ NUEVO: Botón para limpiar borrador manualmente */}
                    <button
                        type="button"
                        onClick={limpiarBorrador}
                        className="inline-flex items-center rounded-md border border-neutral-300 bg-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-300 focus:ring-2 focus:ring-neutral-500 focus:ring-offset-2 focus:outline-none dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600 dark:focus:ring-offset-neutral-900"
                        title="Limpiar el borrador de venta guardado en localStorage"
                    >
                        🗑️ Limpiar
                    </button>

                    {/* ✅ NUEVO: Botón para refrescar datos desde el servidor */}
                    {/* <button
                        type="button"
                        onClick={refrescarDatos}
                        className="inline-flex items-center px-4 py-2 text-sm font-medium text-neutral-700 bg-blue-100 border border-blue-300 rounded-md hover:bg-blue-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-600 dark:hover:bg-blue-900/50 dark:focus:ring-offset-neutral-900 transition-colors"
                        title="Refrescar datos desde el servidor (si cambió es_farmacia en Empresa)"
                    >
                        🔄 Refrescar datos
                    </button> */}

                    {/* ✅ NUEVO: Permitir CREDITO incluso con stock insuficiente */}
                    {(() => {
                        const tipoPagoSeleccionado = tipos_pago?.find((t: any) => t.id === data.tipo_pago_id);
                        const isCreditoPayment = tipoPagoSeleccionado?.codigo === 'CREDITO';
                        const buttonDisabled = isSubmitting || detallesWithProducts.length === 0 || (!isCreditoPayment && !stockValido);

                        return (
                            <button
                                type="submit"
                                disabled={buttonDisabled}
                                className={`inline-flex items-center rounded-md border border-transparent px-4 py-2 text-sm font-medium text-white transition-colors focus:ring-2 focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:focus:ring-offset-neutral-900 ${
                                    !stockValido && !isCreditoPayment
                                        ? 'bg-red-600 hover:bg-red-700 focus:ring-red-500'
                                        : 'bg-neutral-900 hover:bg-neutral-800 focus:ring-neutral-500 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200'
                                }`}
                            >
                                {isSubmitting
                                    ? 'Guardando...'
                                    : !stockValido && !isCreditoPayment
                                      ? 'Stock insuficiente'
                                      : isEditing
                                        ? 'Actualizar venta'
                                        : 'Crear venta'}
                            </button>
                        );
                    })()}
                </div>
            </form>

            {/* Modal de QR de cobro (ayuda visual, no confirma el pago solo) */}
            <QrCobroModal
                isOpen={showQrCobroModal}
                onClose={() => setShowQrCobroModal(false)}
                monto={Number(montoTransferencia) || data.total}
                monedaId={Number(data.moneda_id)}
            />

            {/* Modal para crear cliente */}
            <ModalCrearCliente
                isOpen={showCreateClienteModal}
                onClose={() => setShowCreateClienteModal(false)}
                onClienteCreated={handleClienteCreated}
                searchQuery={clienteSearchQuery}
            />

            {/* ✅ NUEVO: Modal de confirmación para limpiar borrador */}
            {showClearDraftConfirm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/60">
                    <div className="bg-white dark:bg-neutral-800 rounded-lg shadow-lg max-w-sm w-full mx-4 p-6">
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-12 h-12 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center">
                                <span className="text-2xl">⚠️</span>
                            </div>
                            <h3 className="text-lg font-semibold text-neutral-900 dark:text-white">
                                ¿Limpiar borrador?
                            </h3>
                        </div>

                        <p className="text-neutral-600 dark:text-neutral-400 mb-6">
                            Se eliminará el borrador guardado en localStorage. <strong>Esta acción no se puede deshacer.</strong>
                        </p>

                        <div className="flex gap-3 justify-end">
                            <button
                                onClick={() => setShowClearDraftConfirm(false)}
                                className="px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors font-medium"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={confirmarLimpiarBorrador}
                                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors font-medium"
                            >
                                🗑️ Limpiar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AppLayout>
    );
}
