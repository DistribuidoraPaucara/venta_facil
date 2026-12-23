import { preciosService } from '@/application/services/precios.service';
import type { Producto } from '@/domain/entities/ventas';
import { ModalComprasDiferenciaCostoComponent } from '@/presentation/components/precios/modal-compras-diferencia-costo';
import { enfocarCampo, ID_BUSCADOR_PRODUCTOS } from '@/presentation/hooks/use-atajos-documento';
import { Eye, EyeOff, Loader2, PackageOpen } from 'lucide-react';
import { Fragment, useCallback, useEffect, useState } from 'react';
import FarmaciaMedicamentoModal from './components/FarmaciaMedicamentoModal';
import ProductSearchBar from './components/ProductSearchBar';
import ProductoTableRow from './components/ProductoTableRow';
import { costoNetoLinea, DetalleProducto, ProductosTableProps } from './types';

export interface PrecioVentaRegistrado {
    id: number;
    precio: number;
    tipo_precio_id: number;
    nombre: string;
}

/** Nombre corto del tipo de precio para encabezados: "Precio de Venta" → "Pr. Venta", "Precio Mayorista" → "Pr. Mayorista" */
export function abreviarTipoPrecio(nombre: string): string {
    return nombre.replace(/^precio\s+(de\s+)?/i, 'Pr. ');
}

/**
 * ¿Es el precio de costo? Mismo criterio que el backend (ProductoController::mapearProductos):
 * código COSTO, o "COSTO" en el nombre del tipo de precio o del precio.
 */
export function esPrecioCosto(p: any): boolean {
    const codigo = p?.tipo_precio?.codigo ?? p?.tipo?.codigo ?? '';
    const nombreTipo = p?.tipo_precio?.nombre ?? p?.tipo?.nombre ?? '';
    return codigo === 'COSTO' || /costo/i.test(nombreTipo) || /costo/i.test(p?.nombre ?? '');
}

/**
 * Precios de venta registrados de una línea de compra, por tipo de precio (sin COSTO).
 * Solo los de la unidad base del producto: los de otras unidades (fraccionados) se siguen editando en el modal de cascada.
 */
export function obtenerPreciosVentaPorTipo(detalle: DetalleProducto, productoInfo: any): Record<number, PrecioVentaRegistrado> {
    const precios: any[] = productoInfo?.precios || [];
    const unidadBase = detalle.unidad_medida_id ?? productoInfo?.unidad_medida_id ?? productoInfo?.unidad?.id;
    const resultado: Record<number, PrecioVentaRegistrado> = {};

    for (const p of precios) {
        if (!p.tipo_precio_id || esPrecioCosto(p)) continue;
        const esUnidadBase = p.unidad_medida_id == null || unidadBase == null || Number(p.unidad_medida_id) === Number(unidadBase);
        if (!esUnidadBase || resultado[p.tipo_precio_id]) continue;
        resultado[p.tipo_precio_id] = {
            id: p.id,
            precio: Number(p.precio) || 0,
            tipo_precio_id: p.tipo_precio_id,
            nombre: p.tipo_precio?.nombre || p.nombre || 'Precio',
        };
    }
    return resultado;
}

// ✅ HELPER FUNCTION: Normalizar fechas para inputs type="date"
const normalizeDateForInput = (date: string | null | undefined): string => {
    if (!date) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
    return date.slice(0, 10);
};

// ✅ HELPER FUNCTION: Validar si un precio corresponde a algún tipo de precio registrado
const validarTipoPrecio = (producto: any, precioUnitario: number): { tipo_precio_id: number | null; tipo_precio_nombre: string | null } => {
    if (!producto || !precioUnitario) {
        return { tipo_precio_id: null, tipo_precio_nombre: null };
    }

    // Si el producto tiene precios disponibles, buscar coincidencia exacta
    const precios = producto.precios || producto.precios_venta || [];
    if (Array.isArray(precios)) {
        const precioCoincidet = precios.find(
            (p: any) => Math.abs(p.precio - precioUnitario) < 0.01, // Permitir pequeña tolerancia por decimales
        );

        if (precioCoincidet) {
            return {
                tipo_precio_id: precioCoincidet.tipo_precio_id,
                tipo_precio_nombre: precioCoincidet.nombre || precioCoincidet.tipo_precio_nombre,
            };
        }
    }

    // Si no hay coincidencia, retornar null (representa "OTROS")
    console.log('📌 [validarTipoPrecio] Precio personalizado detectado:', {
        producto: producto.nombre,
        precio: precioUnitario,
    });
    return { tipo_precio_id: null, tipo_precio_nombre: null };
};

export default function ProductosTable({
    productos,
    detalles,
    onAddProduct,
    onCambiarProductoLinea,
    alertaAlmacenPrecio,
    onUpdateDetail,
    onUpdateDetailMultiple,
    onRemoveDetail,
    almacen_id,
    proveedor_id = null,
    cliente_id,
    isClienteGeneral = false,
    manuallySelectedTipoPrecio = {},
    isCalculatingPrices = false,
    readOnly = false,
    tipo = 'compra',
    onUpdateDetailUnidadConPrecio,
    onManualTipoPrecioChange,
    onComboItemsChange,
    default_tipo_precio_id,
    carritoCalculado,
    onDetallesActualizados,
    es_farmacia = false,
    permitirProductosSinStock = false, // ✅ NUEVO (2026-05-26): Permitir productos sin stock
    vende_sin_stock = false,
    proformaConvertida = false, // ✅ NUEVO (2026-05-29): Ocultar disponibilidad si está convertida
    almacenesVenta = [],
    subtotalEditable = false,
    onDuplicarLinea,
    transferencia,
    onTransferenciaChange,
    transferenciaError,
}: ProductosTableProps) {
    // ✅ DEBUG (2026-05-26): Verificar que permitirProductosSinStock llegue correctamente
    // console.log('📦 [ProductosTable] permitirProductosSinStock recibido:', permitirProductosSinStock);

    // ✅ Estados para edición de campos
    const [editingField, setEditingField] = useState<{ index: number; field: string; value: string } | null>(null);

    // ✅ Estado para tipos de precio seleccionados (clave: linea_id si la línea lo tiene, si no producto_id)
    const [selectedTipoPrecio, setSelectedTipoPrecio] = useState<Record<string, string | number>>({});

    // ✅ Compras: mostrar u ocultar las columnas de precios de venta por tipo (los valores editados se conservan al ocultar)
    const [mostrarPreciosVenta, setMostrarPreciosVenta] = useState(true);

    // ✅ Estado para combos expandidos
    const [expandedCombos, setExpandedCombos] = useState<Record<number, boolean>>({});

    // ✅ Estado para items de combos
    const [comboItemsMap, setComboItemsMap] = useState<Record<number, Array<any>>>({});

    // ✅ Estado para modal de medicamentos (farmacia)
    const [farmaciaProdutoSeleccionado, setFarmaciaProdutoSeleccionado] = useState<Producto | null>(null);

    // ✅ Estado para modal de cascada de precios
    const [modalCascadaState, setModalCascadaState] = useState<{
        isOpen: boolean;
        productoId: number | null;
        precioActual: number | null;
        precioCostoNuevo: number | null;
        detalleIndex: number | null;
        productoData: any;
    }>({
        isOpen: false,
        productoId: null,
        precioActual: null,
        precioCostoNuevo: null,
        detalleIndex: null,
        productoData: null,
    });

    // ✅ useEffect: Auto-expand combos recién agregados
    useEffect(() => {
        if (detalles.length === 0) return;

        const ultimoDetalle = detalles[detalles.length - 1];
        const ultimoIndice = detalles.length - 1;
        const comboId = ultimoDetalle?.producto?.id;

        if (ultimoDetalle?.producto && (ultimoDetalle.producto as any).es_combo && comboId) {
            const tieneComponentes = ((ultimoDetalle.producto as any).combo_items?.length || 0) > 0;

            if (tieneComponentes && !expandedCombos[ultimoIndice]) {
                setExpandedCombos((prev) => ({
                    ...prev,
                    [ultimoIndice]: true,
                }));

                const comboItems = ((ultimoDetalle.producto as any).combo_items || []).map((item: any) => ({
                    ...item,
                    incluido: item.es_obligatorio === true,
                }));

                /* console.log('📦 [ProductosTable] Combo agregado:', {
                    combo_id: comboId,
                    combo_nombre: ultimoDetalle.producto?.nombre,
                    items_cantidad: comboItems.length,
                    items_detalles: comboItems.map((i: any) => ({
                        id: i.id,
                        producto_id: i.producto_id,
                        cantidad: i.cantidad,
                        es_obligatorio: i.es_obligatorio
                    }))
                }); */

                setComboItemsMap((prev) => ({
                    ...prev,
                    [comboId]: comboItems,
                }));
            }
        }

        // ✅ Inicializar select de tipo de precio (PRIORIDAD del backend)
        // ✅ REFACTORIZADO (2026-07-03): Usar producto_id como clave en lugar de index
        const claveUltimo = ultimoDetalle.linea_id ?? ultimoDetalle.producto_id;
        if (tipo === 'venta' && !selectedTipoPrecio[claveUltimo]) {
            // 1️⃣ PRIORIDAD: Si el detalle YA viene con tipo_precio_id del backend, usarlo
            if (ultimoDetalle.tipo_precio_id) {
                // ✅ FIJO (2026-09-09): Si es fraccionado y la unidad_venta_id es diferente de unidad_medida_id,
                // incluir la unidad en el valor para evitar conflictos con múltiples precios del mismo tipo
                let valorTipoPrecio = String(ultimoDetalle.tipo_precio_id);
                // El valor debe coincidir con el de la opción del select: lleva "_unidad" cuando el precio tiene unidad
                // (también si es la unidad del propio producto, ej. paquete "10_9")
                const tienePrecioConUnidad = ((ultimoDetalle as any).producto?.precios || []).some(
                    (p: any) =>
                        String(p.tipo_precio_id) === String(ultimoDetalle.tipo_precio_id) &&
                        Number(p.unidad_medida_id) === Number(ultimoDetalle.unidad_venta_id),
                );
                // También en productos no fraccionados: sin coincidencia el select mostraba su primera opción, no el precio de la línea
                if (ultimoDetalle.unidad_venta_id && (ultimoDetalle.unidad_venta_id !== ultimoDetalle.unidad_medida_id || tienePrecioConUnidad)) {
                    valorTipoPrecio = `${ultimoDetalle.tipo_precio_id}_${ultimoDetalle.unidad_venta_id}`;
                }
                console.log(`✅ [ProductosTable] Inicializando selectedTipoPrecio con backend: ${valorTipoPrecio}`);
                setSelectedTipoPrecio((prev) => ({
                    ...prev,
                    [claveUltimo]: valorTipoPrecio,
                }));
            }
            // 2️⃣ Si no, usar el recomendado
            else if (ultimoDetalle.tipo_precio_id_recomendado) {
                console.log(`ℹ️ [ProductosTable] Inicializando selectedTipoPrecio con recomendado: ${ultimoDetalle.tipo_precio_id_recomendado}`);
                setSelectedTipoPrecio((prev) => ({
                    ...prev,
                    [claveUltimo]: String(ultimoDetalle.tipo_precio_id_recomendado),
                }));
                // ✅ IMPORTANTE: Sincronizar el detalle con el valor del selector
                if (onUpdateDetail) {
                    const lastIndex = detalles.length - 1;
                    onUpdateDetail(lastIndex, 'tipo_precio_id', ultimoDetalle.tipo_precio_id_recomendado);
                }
            }
            // 3️⃣ Si no hay nada, buscar un precio de venta
            else {
                const precios = ultimoDetalle.producto?.precios || [];
                const preciosVenta = precios.filter((p) => {
                    const nombre = (p.nombre || '').toLowerCase();
                    return !nombre.includes('costo') && !nombre.includes('cost');
                });

                const precioVenta = preciosVenta.find((p) => (p.nombre || '').toLowerCase().includes('venta')) || preciosVenta[0];

                if (precioVenta) {
                    console.log(`ℹ️ [ProductosTable] Inicializando selectedTipoPrecio con preciosVenta: ${precioVenta.tipo_precio_id}`);
                    setSelectedTipoPrecio((prev) => ({
                        ...prev,
                        [claveUltimo]: String(precioVenta.tipo_precio_id),
                    }));
                }
            }
        }
    }, [detalles.length, tipo]);

    // ✅ useEffect: Expandir combos pre-existentes del backend
    useEffect(() => {
        if (detalles.length === 0) return;

        const newExpandedCombos: Record<number, boolean> = { ...expandedCombos };
        const newComboItemsMap: Record<number, Array<any>> = { ...comboItemsMap };
        let hasChanges = false;

        detalles.forEach((detalle, index) => {
            const producto = detalle.producto as any;
            if (!producto) return;

            const esCombo = producto.es_combo === true;
            const comboItems = producto.combo_items || [];
            const tieneComponentes = comboItems.length > 0;
            const deberiaEstarExpandido = (detalle as any).expanded === true || tieneComponentes;

            if (esCombo && tieneComponentes) {
                const comboId = producto.id;

                if (!expandedCombos[index] && deberiaEstarExpandido) {
                    newExpandedCombos[index] = true;
                    hasChanges = true;

                    if (!comboItemsMap[comboId]) {
                        const comboItemsSeleccionados = (detalle as any).combo_items_seleccionados || [];
                        const inicializados = comboItems.map((item: any) => {
                            // ✅ Buscar si está en combo_items_seleccionados
                            const estaSeleccionado = comboItemsSeleccionados.some((s: any) => s.id === item.id);
                            // ✅ IMPORTANTE: Los obligatorios SIEMPRE están incluidos
                            const debeEstarIncluido = item.es_obligatorio === true || estaSeleccionado;

                            return {
                                ...item,
                                _isChecked: debeEstarIncluido,
                                incluido: debeEstarIncluido,
                            };
                        });

                        // console.log(`📦 [ProductosTable] Inicializando combo ${comboId}: ${inicializados.filter((i: any) => i._isChecked).length} items checked (obligatorios + seleccionados)`, inicializados);
                        newComboItemsMap[comboId] = inicializados;
                    }
                }
            }
        });

        if (hasChanges) {
            setExpandedCombos(newExpandedCombos);
            setComboItemsMap(newComboItemsMap);
        }
    }, [detalles.length]); // ✅ FIJO: Solo usar detalles.length para evitar re-renders infinitos

    // ✅ useEffect: Actualizar precios cuando cambian los rangos
    useEffect(() => {
        if (!carritoCalculado || detalles.length === 0) {
            return;
        }

        const detallesActualizados = detalles.map((detalle, index) => {
            const detalleRango = carritoCalculado?.detalles?.find((dr: any) => dr.producto_id === detalle.producto_id);

            // ✅ CRÍTICO: No actualizar si:
            // 1. El usuario seleccionó "OTROS" (tipo_precio_id === null)
            // 2. El usuario cambió el tipo_precio_id manualmente
            // 3. El rango sugiere cambiar el precio pero el usuario ya seleccionó manual
            // ✅ REFACTORIZADO (2026-07-03): Usar producto_id en lugar de index
            const tieneOtrosSeleccionado = detalle.tipo_precio_id === null;

            if (
                detalleRango &&
                detalleRango.tipo_precio_nombre !== null &&
                detalleRango.tipo_precio_nombre !== detalle.tipo_precio_nombre &&
                !manuallySelectedTipoPrecio[detalle.producto_id] &&
                !tieneOtrosSeleccionado // ✅ NUEVO: No tocar si tiene "OTROS" seleccionado
            ) {
                const nuevoSubtotal = detalleRango.cantidad * (detalleRango.precio_unitario || detalle.precio_unitario);

                return {
                    ...detalle,
                    tipo_precio_id: detalleRango.tipo_precio_id,
                    tipo_precio_nombre: detalleRango.tipo_precio_nombre,
                    precio_unitario: detalleRango.precio_unitario ?? detalle.precio_unitario,
                    subtotal: nuevoSubtotal,
                };
            }

            return detalle;
        });

        const huboCambios = detallesActualizados.some((det, idx) => JSON.stringify(det) !== JSON.stringify(detalles[idx]));

        if (huboCambios && onDetallesActualizados) {
            onDetallesActualizados(detallesActualizados);
        }

        // ✅ NUEVO (2026-09-07): Actualizar selectedTipoPrecio cuando el carrito calcula rangos
        // Esto sincroniza el select con el tipo de precio que el backend eligió según la cantidad
        if (carritoCalculado?.detalles && Array.isArray(carritoCalculado.detalles)) {
            const nuevosTipoPrecio = { ...selectedTipoPrecio };
            let huboActualizacionSelect = false;

            carritoCalculado.detalles.forEach((detalle: any) => {
                if (detalle.tipo_precio_id && detalle.producto_id) {
                    const tipoPrecioActual = selectedTipoPrecio[detalle.producto_id];
                    const nuevoTipoPrecio = String(detalle.tipo_precio_id);

                    // Solo actualizar si cambió
                    if (tipoPrecioActual !== nuevoTipoPrecio) {
                        nuevosTipoPrecio[detalle.producto_id] = nuevoTipoPrecio;
                        huboActualizacionSelect = true;
                        console.log(
                            `🔄 [Actualizar Select] Producto ${detalle.producto_id}: tipo_precio cambia de "${tipoPrecioActual}" a "${nuevoTipoPrecio}"`,
                        );
                    }
                }
            });

            // Actualizar estado solo si hubo cambios
            if (huboActualizacionSelect) {
                setSelectedTipoPrecio(nuevosTipoPrecio);
                console.log('✅ [Actualizar Select] Estado selectedTipoPrecio sincronizado con rangos');
            }
        }
    }, [carritoCalculado, detalles, manuallySelectedTipoPrecio, onDetallesActualizados]);

    // ✅ Handlers para modal de cascada
    const handleGuardarPreciosModal = useCallback(
        async (
            preciosCambiados: Array<{
                precio_id: number;
                precio_nuevo: number;
                porcentaje_ganancia: number;
                motivo: string;
            }>,
        ) => {
            return await preciosService.actualizarLote(preciosCambiados);
        },
        [],
    );

    const handlePreciosActualizados = useCallback(() => {
        setModalCascadaState((prev) => ({ ...prev, isOpen: false }));
    }, []);

    const handleCerrarModalCascada = useCallback(() => {
        setModalCascadaState((prev) => ({ ...prev, isOpen: false }));
    }, []);

    const handleAbrirModalCascada = useCallback((index: number, detalle: DetalleProducto) => {
        setModalCascadaState({
            isOpen: true,
            productoId: typeof detalle.producto_id === 'string' ? parseInt(detalle.producto_id) : detalle.producto_id,
            // Costo actual = el registrado en precios_producto; nuevo = el costo neto de la línea en la compra
            precioActual: detalle.precio_costo || (detalle.producto as any)?.precio_costo || null,
            precioCostoNuevo: costoNetoLinea(detalle) || null,
            detalleIndex: index,
            productoData: detalle.producto || { id: detalle.producto_id, nombre: 'Producto' },
        });
    }, []);

    // ✅ Helper functions
    const calcularPrecioPorUnidad = (precioBase: number, unidadDestinoId: number | string | undefined, conversiones?: Array<any>): number => {
        if (!unidadDestinoId || !conversiones || conversiones.length === 0) {
            return precioBase;
        }

        const conversion = conversiones.find((c) => c.unidad_destino_id === unidadDestinoId);
        if (!conversion || conversion.factor_conversion === 0) {
            return precioBase;
        }

        return precioBase / conversion.factor_conversion;
    };

    const formatearPrecioVenta = (precio: number): string => {
        const parteDecimal = precio % 1;
        if (parteDecimal === 0) {
            return Math.floor(precio).toString();
        }
        // ✅ Hasta 6 decimales para productos fraccionados (0.008 en lugar de 0.01), sin ceros sobrantes
        // pero con mínimo 2 decimales como los montos: 1.5 → "1.50", 1.25 → "1.25", 0.008 → "0.008"
        const [entero, decimales = ''] = precio.toFixed(6).split('.');
        const sinCerosFinales = decimales.replace(/0+$/, '').padEnd(2, '0');
        return `${entero}.${sinCerosFinales}`;
    };

    // ✅ Handler para actualizar detalle (con lógica de combos)
    // Compras: columnas de precios de venta = todos los tipos de precio que tengan los productos de la compra, en cualquier
    // unidad (un producto sin ese precio en la unidad de compra lo puede cargar ahí y se crea al aprobar)
    const tiposPrecioVenta: Array<{ tipo_precio_id: number; nombre: string; porcentaje_ganancia?: number }> =
        tipo === 'compra'
            ? Object.values(
                  detalles.reduce<Record<number, { tipo_precio_id: number; nombre: string; porcentaje_ganancia?: number }>>((acc, detalle) => {
                      const productoInfo: any = detalle.producto || productos.find((p) => p.id === detalle.producto_id);
                      for (const p of (productoInfo?.precios || []) as any[]) {
                          if (!p.tipo_precio_id || esPrecioCosto(p)) continue;
                          acc[p.tipo_precio_id] ??= {
                              tipo_precio_id: p.tipo_precio_id,
                              nombre: p.tipo_precio?.nombre || p.nombre || 'Precio',
                              porcentaje_ganancia: Number(p.tipo_precio?.porcentaje_ganancia) || undefined,
                          };
                      }
                      return acc;
                  }, {}),
              ).sort((a, b) => a.tipo_precio_id - b.tipo_precio_id)
            : [];
    // Columnas de precios de venta realmente visibles (ocultas = lista vacía: no se renderizan en cabecera ni en filas)
    const tiposPrecioVentaVisibles = mostrarPreciosVenta ? tiposPrecioVenta : [];
    // Columnas visibles (debe coincidir con el <thead>): el panel de componentes del combo ocupa toda la fila
    const totalColumnas =
        tipo === 'compra'
            ? 9 + tiposPrecioVentaVisibles.length * 3 // Producto, Cant., Precio U., Subtotal, Desc., Total, Lote, Venc., Acciones
            : 7 + (proformaConvertida ? 0 : 1); // ID, Código, Producto, Cantidad, [Disp.], Precio, Subtotal, Acciones

    /**
     * Teclado dentro de la tabla de líneas:
     * - Enter / Esc: vuelve al buscador (para agregar el siguiente producto)
     * - ↑ / ↓: mismo campo en la línea de arriba / abajo (desde la primera, ↑ vuelve al buscador)
     * - Ctrl+Supr: quita la línea
     */
    const alTeclearEnTabla = (e: React.KeyboardEvent<HTMLTableElement>) => {
        const el = e.target as HTMLElement;
        if (el.tagName !== 'INPUT' && el.tagName !== 'SELECT') return;
        const fila = el.closest('tr[data-linea]') as HTMLTableRowElement | null;
        if (!fila) return;

        if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            enfocarCampo(ID_BUSCADOR_PRODUCTOS);
            return;
        }
        if (e.key === 'Delete' && e.ctrlKey && !readOnly) {
            e.preventDefault();
            // Primero sale del campo: su onBlur limpia la edición en curso. Si no, el valor a medio escribir
            // quedaba pegado a la línea que pasa a ocupar ese lugar (mostraba otra cantidad)
            el.blur();
            onRemoveDetail(Number(fila.dataset.linea));
            setTimeout(() => enfocarCampo(ID_BUSCADOR_PRODUCTOS), 0);
            return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            // Fechas y números usan las flechas para cambiar su valor
            if (el.tagName === 'SELECT' || ['date', 'number'].includes((el as HTMLInputElement).type)) return;
            const filas = Array.from(e.currentTarget.querySelectorAll<HTMLTableRowElement>('tr[data-linea]'));
            const destino = filas.indexOf(fila) + (e.key === 'ArrowDown' ? 1 : -1);
            if (destino < 0) {
                e.preventDefault();
                enfocarCampo(ID_BUSCADOR_PRODUCTOS);
                return;
            }
            const columna = (el.closest('td') as HTMLTableCellElement | null)?.cellIndex ?? -1;
            const campo = filas[destino]?.cells[columna]?.querySelector<HTMLInputElement>('input:not([disabled]):not([type=hidden])');
            if (campo) {
                e.preventDefault();
                campo.focus();
                campo.select();
            }
        }
    };

    const handleUpdateDetail = (index: number, field: keyof DetalleProducto, value: number | string) => {
        // ✅ NUEVO: Si se actualiza precio_unitario, validar si corresponde a un tipo de precio
        // ✅ IMPORTANTE (2026-06-15): En modo COMPRA, permitir edición libre del precio sin validaciones de tipos de precios
        if (field === 'precio_unitario' && tipo === 'venta') {
            const precioUnitario = typeof value === 'string' ? parseFloat(value) : value;
            const detalle = detalles[index];
            const producto = detalle?.producto;

            // Validar si el precio corresponde a un tipo de precio registrado
            const { tipo_precio_id, tipo_precio_nombre } = validarTipoPrecio(producto, precioUnitario);

            // Si no hay coincidencia de tipo de precio, limpiar estos campos (marcará como "OTROS")
            if (tipo_precio_id === null) {
                console.log('📌 [handleUpdateDetail] Precio personalizado - Marcando como "OTROS"', {
                    detalle_index: index,
                    producto: producto?.nombre,
                    precio_nuevo: precioUnitario,
                    accion: 'Limpiando tipo_precio_id y tipo_precio_nombre para que se muestren como "OTROS"',
                });

                // ✅ CRÍTICO (2026-07-03): Actualizar el detalle con el nuevo precio y limpiar tipo_precio
                // Hacer esto en UNA SOLA actualización de estado para evitar "stale closure"
                if (onUpdateDetailMultiple) {
                    // Usar la nueva función para consolidar múltiples actualizaciones
                    onUpdateDetailMultiple(index, {
                        precio_unitario: value,
                        tipo_precio_id: null,
                        tipo_precio_nombre: null,
                    });
                } else {
                    // Fallback: si no está disponible, hacer las llamadas individuales
                    onUpdateDetail(index, field, value);
                    onUpdateDetail(index, 'tipo_precio_id', null);
                    onUpdateDetail(index, 'tipo_precio_nombre', null);
                }
                return;
            } else {
                /* console.log('✅ [handleUpdateDetail] Precio coincide con tipo de precio registrado', {
                    detalle_index: index,
                    producto: producto?.nombre,
                    precio_nuevo: precioUnitario,
                    tipo_precio_id: tipo_precio_id,
                    tipo_precio_nombre: tipo_precio_nombre
                }); */
            }
        }

        if (field === 'cantidad' && detalles[index]?.producto && (detalles[index].producto as any).es_combo) {
            const cantidadAnterior = detalles[index].cantidad;
            const cantidadNueva = typeof value === 'number' ? value : parseInt(value as string, 10);

            if (!isNaN(cantidadNueva) && cantidadAnterior !== cantidadNueva) {
                const comboId = (detalles[index].producto as any)?.id;
                const itemsActualesDelMapa = comboId ? comboItemsMap[comboId] : null;
                const comboItems = ((detalles[index].producto as any).combo_items || []) as Array<any>;

                // ✅ REFACTORIZADO (2026-03-28): Solo guardar cantidades ORIGINALES, no multiplicadas
                // El backend será responsable de multiplicar por cantidad de combos
                const comboItemsActualizados = comboItems.map((item) => {
                    // Buscar este item en el mapa usando ID
                    const itemDelMapa = itemsActualesDelMapa?.find((im: any) => im.id === item.id);

                    // Obtener estado de incluido (si existe en el mapa, preservar; si no, usar default)
                    const incluido = itemDelMapa?.incluido !== undefined ? itemDelMapa.incluido : item.es_obligatorio !== false;

                    // ✅ IMPORTANTE: Guardar SIEMPRE la cantidad ORIGINAL del combo, no la multiplicada
                    // La multiplicación ocurre en el backend cuando se expande el combo
                    return {
                        ...item,
                        cantidad: item.cantidad, // ✅ CANTIDAD ORIGINAL (ej: 10 o 1, no 30 o 3)
                        incluido: incluido,
                    };
                });

                console.log('📦 [handleUpdateDetail] Combo items actualizados:', {
                    combo_id: comboId,
                    campo: field,
                    valor: value,
                    items_original: comboItems.map((i: any) => ({ id: i.id, cantidad: i.cantidad })),
                    items_actualizado: comboItemsActualizados.map((i: any) => ({ id: i.id, cantidad: i.cantidad })),
                });

                if (comboId) {
                    setComboItemsMap((prev) => ({
                        ...prev,
                        [comboId]: comboItemsActualizados,
                    }));
                    // ✅ IMPORTANTE: Notificar al padre (create.tsx) sobre los cambios en items del combo
                    onComboItemsChange?.(index, comboItemsActualizados);
                }

                onUpdateDetail(index, field, value);
                return;
            }
        }

        onUpdateDetail(index, field, value);
    };

    return (
        <div>
            {/* Buscador de productos */}
            <ProductSearchBar
                tipo={tipo}
                almacen_id={almacen_id}
                proveedor_id={proveedor_id}
                cliente_id={cliente_id}
                isClienteGeneral={isClienteGeneral}
                readOnly={readOnly}
                es_farmacia={es_farmacia}
                permitirProductosSinStock={permitirProductosSinStock}
                vende_sin_stock={vende_sin_stock}
                almacenesVenta={almacenesVenta}
                onProductSelected={onAddProduct}
                onMedicamentoInfo={setFarmaciaProdutoSeleccionado}
                cantidadesEnDocumento={detalles.reduce<Record<number, number>>((acc, d) => {
                    acc[d.producto_id] = (acc[d.producto_id] ?? 0) + Number(d.cantidad || 0);
                    return acc;
                }, {})}
            />

            {/* Lista de productos agregados */}
            {detalles.length > 0 ? (
                <>
                    {tipo === 'compra' && tiposPrecioVenta.length > 0 && (
                        <div className="mb-1 flex justify-end">
                            <button
                                type="button"
                                onClick={() => setMostrarPreciosVenta((v) => !v)}
                                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-input px-2 text-xs font-medium text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground dark:bg-input/30"
                                title={mostrarPreciosVenta ? 'Ocultar columnas de precios de venta' : 'Mostrar columnas de precios de venta'}
                            >
                                {mostrarPreciosVenta ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                {mostrarPreciosVenta ? 'Ocultar precios de venta' : 'Mostrar precios de venta'}
                            </button>
                        </div>
                    )}
                    <div className="relative w-full overflow-x-auto rounded-md border">
                        {/* Indicador de carga */}
                        {isCalculatingPrices && (
                            <div className="absolute top-0 right-0 z-10 flex items-center gap-1.5 rounded-bl-md border-b border-l bg-card px-2.5 py-1 text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                <span className="text-xs">Actualizando precios…</span>
                            </div>
                        )}

                        {/* Tabla de productos */}
                        {/* Compras: modo compacto (celdas y inputs más chicos) para que entren más columnas en pantalla.
                        Celdas alineadas arriba: así todos los inputs quedan en la misma línea aunque alguno tenga texto debajo (ej. el stock).
                        Los selectores de descendientes tienen más especificidad que las clases de cada input, así no hay que tocarlos uno por uno */}
                        {/* Ventas: filas compactas (py-1). Compras ya tiene su modo compacto */}
                        <table
                            data-detalles-tabla
                            onKeyDown={alTeclearEnTabla}
                            className={`min-w-full divide-y ${
                                tipo === 'compra'
                                    ? '[&_input]:h-7 [&_input]:rounded-md [&_input]:px-1.5 [&_input]:py-0 [&_input]:text-xs [&_input:not([type=date])]:max-w-[5.5rem] [&_input[type=date]]:w-[7.5rem] [&_td]:px-1.5 [&_td]:py-1 [&_td]:align-top [&_th]:px-1.5 [&_th]:py-1.5 [&_th]:whitespace-nowrap'
                                    : '[&_td]:py-1'
                            }`}
                        >
                            <thead className="bg-muted/40">
                                <tr>
                                    {/* En compras, el ID va encima del nombre del producto */}
                                    {tipo !== 'compra' && (
                                        <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                            ID
                                        </th>
                                    )}
                                    {/* En compras, el código / SKU se muestra debajo del nombre del producto */}
                                    {tipo !== 'compra' && (
                                        <th
                                            className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
                                            title="Código de barras; si no tiene, el SKU"
                                        >
                                            Código/SKU
                                        </th>
                                    )}
                                    <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                        Producto
                                    </th>
                                    {/* El disponible se muestra dentro de la columna Cantidad (se recalcula al escribir) */}
                                    <th
                                        className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
                                        title={tipo === 'compra' ? 'Cantidad y stock que quedará después de la compra' : undefined}
                                    >
                                        {tipo === 'compra' ? 'Cant./Stock' : 'Cantidad'}
                                    </th>
                                    {/* Ventas: disponible en su propia columna (no en proformas ya convertidas) */}
                                    {tipo === 'venta' && !proformaConvertida && (
                                        <th className="h-8 px-2 text-center text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                            Disp.
                                        </th>
                                    )}
                                    {/* <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground">PRECIO</th> */}
                                    {tipo === 'compra' && (
                                        <>
                                            <th
                                                className="h-8 bg-violet-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-violet-700 uppercase dark:text-violet-300"
                                                title="Precio unitario de compra, antes del descuento. Debajo, el costo registrado actualmente"
                                            >
                                                Precio U.
                                            </th>
                                            <th
                                                className="h-8 bg-violet-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-violet-700 uppercase dark:text-violet-300"
                                                title="Total de la línea antes del descuento (cantidad × precio). Al escribirlo se calcula el precio unitario"
                                            >
                                                Subtotal
                                            </th>
                                            <th
                                                className="h-8 bg-violet-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-violet-700 uppercase dark:text-violet-300"
                                                title="Descuento de la línea en monto Bs (no en %): se resta del subtotal (cantidad × precio)"
                                            >
                                                Descuento
                                            </th>
                                        </>
                                    )}
                                    {tipo === 'venta' && (
                                        <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                            Precio
                                        </th>
                                    )}
                                    <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                        {tipo === 'compra' ? 'Total a cobrar' : 'Subtotal'}
                                    </th>
                                    {/* Compras: costo registrado y una columna por tipo de precio de venta (% editable sobre el nuevo costo) */}
                                    {tipo === 'compra' && (
                                        <>
                                            <th className="h-8 bg-amber-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-amber-700 uppercase dark:text-amber-300">
                                                Lote
                                            </th>
                                            <th
                                                className="h-8 bg-amber-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-amber-700 uppercase dark:text-amber-300"
                                                title="Fecha de vencimiento"
                                            >
                                                Venc.
                                            </th>
                                            {/* Por cada tipo de precio: precio (nuevo y debajo el registrado), % ganancia y ganancia Bs */}
                                            {tiposPrecioVentaVisibles.map((tp) => (
                                                <Fragment key={tp.tipo_precio_id}>
                                                    <th
                                                        className="h-8 bg-cyan-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-cyan-700 uppercase dark:text-cyan-300"
                                                        title={`Nuevo ${tp.nombre} (editable). Debajo, el precio registrado actualmente`}
                                                    >
                                                        {abreviarTipoPrecio(tp.nombre)}
                                                    </th>
                                                    <th
                                                        className="h-8 bg-cyan-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-cyan-700 uppercase dark:text-cyan-300"
                                                        title={`% de ganancia de ${tp.nombre} sobre el precio de compra`}
                                                    >
                                                        % Gan.
                                                        <div className="text-[10px] font-semibold normal-case opacity-75">
                                                            {abreviarTipoPrecio(tp.nombre)}
                                                        </div>
                                                    </th>
                                                    <th
                                                        className="h-8 bg-cyan-500/10 px-2 text-left text-[11px] font-medium tracking-wide text-cyan-700 uppercase dark:text-cyan-300"
                                                        title={`Ganancia de ${tp.nombre} en Bs sobre el precio de compra`}
                                                    >
                                                        Gan. Bs
                                                        <div className="text-[10px] font-semibold normal-case opacity-75">
                                                            {abreviarTipoPrecio(tp.nombre)}
                                                        </div>
                                                    </th>
                                                </Fragment>
                                            ))}
                                        </>
                                    )}
                                    {/* <th className="px-2 py-2 text-center text-xs font-bold text-neutral-700 dark:text-neutral-200 uppercase">
                                    Cat.
                                </th> */}
                                    {/* <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Marca</th> */}
                                    <th className="h-8 px-2 text-center text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                        <span className="sr-only">Acciones</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y text-xs tabular-nums">
                                {detalles.map((detalle, index) => {
                                    const productoInfo = detalle.producto || productos.find((p) => p.id === detalle.producto_id);
                                    const precioCosto = detalle.precio_costo || productoInfo?.precio_costo || 0;
                                    const costoNeto = costoNetoLinea(detalle);
                                    const tieneDiferencia = tipo === 'compra' && precioCosto > 0 && Math.abs(costoNeto - precioCosto) > 0.01;
                                    const esAumento = precioCosto > 0 && costoNeto > precioCosto;

                                    return (
                                        <ProductoTableRow
                                            key={detalle.linea_id ?? `${detalle.producto_id}-${index}`}
                                            detalle={detalle}
                                            index={index}
                                            tipo={tipo}
                                            readOnly={readOnly}
                                            editingField={editingField}
                                            setEditingField={setEditingField}
                                            manuallySelectedTipoPrecio={manuallySelectedTipoPrecio}
                                            selectedTipoPrecio={selectedTipoPrecio}
                                            setSelectedTipoPrecio={setSelectedTipoPrecio}
                                            almacenesVenta={almacenesVenta}
                                            subtotalEditable={subtotalEditable}
                                            proveedorId={proveedor_id}
                                            onDuplicarLinea={onDuplicarLinea}
                                            onCambiarProductoLinea={onCambiarProductoLinea}
                                            alertaAlmacenPrecio={alertaAlmacenPrecio}
                                            transferencia={transferencia}
                                            onTransferenciaChange={onTransferenciaChange}
                                            transferenciaError={transferenciaError}
                                            expandedCombos={expandedCombos}
                                            setExpandedCombos={setExpandedCombos}
                                            tieneDiferencia={tieneDiferencia}
                                            esAumento={esAumento}
                                            es_farmacia={es_farmacia}
                                            vende_sin_stock={vende_sin_stock}
                                            default_tipo_precio_id={default_tipo_precio_id}
                                            comboItemsMap={comboItemsMap}
                                            setComboItemsMap={setComboItemsMap}
                                            onUpdateDetail={handleUpdateDetail}
                                            onUpdateDetailMultiple={onUpdateDetailMultiple}
                                            onRemoveDetail={onRemoveDetail}
                                            onManualTipoPrecioChange={onManualTipoPrecioChange}
                                            onAbrirModalCascada={handleAbrirModalCascada}
                                            onComboItemsChange={onComboItemsChange}
                                            onMedicamentoInfo={setFarmaciaProdutoSeleccionado}
                                            calcularPrecioPorUnidad={calcularPrecioPorUnidad}
                                            formatearPrecioVenta={formatearPrecioVenta}
                                            normalizeDateForInput={normalizeDateForInput}
                                            onUpdateDetailUnidadConPrecio={onUpdateDetailUnidadConPrecio}
                                            proformaConvertida={proformaConvertida}
                                            totalColumnas={totalColumnas}
                                            tiposPrecioVenta={tiposPrecioVentaVisibles}
                                            preciosVentaPorTipo={tipo === 'compra' ? obtenerPreciosVentaPorTipo(detalle, productoInfo) : undefined}
                                        />
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </>
            ) : (
                <div className="flex flex-col items-center justify-center rounded-md border border-dashed py-6 text-center">
                    <PackageOpen className="h-8 w-8 text-muted-foreground/60" />
                    <p className="mt-1.5 text-sm font-medium">Sin productos</p>
                    <p className="text-xs text-muted-foreground">Busca un producto arriba o escanea su código para agregarlo</p>
                </div>
            )}

            {/* Modal de cascada de precios */}
            <ModalComprasDiferenciaCostoComponent
                isOpen={modalCascadaState.isOpen}
                onClose={handleCerrarModalCascada}
                producto={modalCascadaState.productoData}
                precioActual={modalCascadaState.precioActual}
                precioCostoNuevo={modalCascadaState.precioCostoNuevo}
                onActualizarPrecios={handleGuardarPreciosModal}
                onSuccess={handlePreciosActualizados}
            />

            {/* Modal de información de medicamentos */}
            <FarmaciaMedicamentoModal producto={farmaciaProdutoSeleccionado} onClose={() => setFarmaciaProdutoSeleccionado(null)} />
        </div>
    );
}
