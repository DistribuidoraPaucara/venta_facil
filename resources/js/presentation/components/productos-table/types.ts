import type { Producto } from '@/domain/entities/ventas';

// ✅ Tipos generales de ProductosTable (2026-03-28: Refactorización)
export interface DetalleProducto {
    id?: number | string;
    numero?: number | string; // ✅ NUEVO: Número de línea o identificador
    producto_id: number | string;
    // Identificador de la línea (ventas): permite dos líneas del mismo producto, ej. 2 fríos y 1 natural.
    // Sin él (compras, proformas) la tabla usa producto_id como siempre.
    linea_id?: string;
    almacen_id?: number | null; // Ventas: almacén del que descuenta la línea (ej. REFRIGERADOR para precio FRIO)
    cantidad: number;
    precio_unitario: number;
    descuento: number;
    subtotal: number;
    lote?: string;
    fecha_vencimiento?: string;
    precio_costo?: number; // ✅ NUEVO: Precio de costo registrado
    // Compras: precio de venta editado por tipo de precio (clave: tipo_precio_id): precio directo, % o ganancia en Bs;
    // se guarda con la línea (detalle_compras.precios_venta) y se aplica al aprobar la compra
    precios_nuevos?: Record<string, { precio_id: number | null; precio?: number; porcentaje?: number; monto?: number }>; // precio_id null = precio nuevo
    unidad_venta_id?: number | string; // ✅ NUEVO: Unidad de venta para productos fraccionados
    conversiones?: Array<{
        unidad_destino_id: number | string;
        unidad_destino_nombre?: string;
        factor_conversion: number;
    }>; // ✅ NUEVO: Conversiones disponibles
    es_fraccionado?: boolean; // ✅ NUEVO: Indica si el producto es fraccionado
    unidad_medida_id?: number | string; // ✅ NUEVO: Unidad base del producto
    unidad_medida_nombre?: string; // ✅ NUEVO: Nombre de la unidad base
    tipo_precio_id?: number | string | null; // ✅ MODIFICADO: Permite null cuando cliente es GENERAL
    tipo_precio_nombre?: string | null; // ✅ MODIFICADO: Permite null cuando cliente es GENERAL
    tipo_precio_id_recomendado?: number | string | null; // ✅ NUEVO: ID de tipo de precio recomendado del backend
    tipo_precio_nombre_recomendado?: string | null; // ✅ NUEVO: Nombre de tipo de precio recomendado del backend
    producto?: {
        id: number | string;
        nombre: string;
        codigo?: string;
        codigo_barras?: string;
        precio_venta?: number;
        precio_compra?: number;
        precio_costo?: number; // ✅ NUEVO: Precio de costo
        peso?: number; // ✅ NUEVO: Peso del producto en kg
        es_fraccionado?: boolean;
        sku?: string; // ✅ NUEVO 2026-03-06
        marca?: { id?: number; nombre?: string } | null; // ✅ NUEVO 2026-03-06: Mantener como objeto
        unidad?: { id?: number; codigo?: string; nombre?: string } | null; // ✅ NUEVO 2026-03-06: Mantener como objeto
        conversiones?: Array<{
            unidad_destino_id: number | string;
            unidad_destino_nombre?: string;
            factor_conversion: number;
        }>;
        // ✅ NUEVO: Incluir precios disponibles para selección de tipo de precio
        precios?: Array<{
            id: number | string;
            tipo_precio_id: number | string;
            nombre: string;
            precio: number;
        }>;
    };
}

export interface ProductosTableProps {
    productos: Producto[]; // Ahora solo para referencia de IDs (podría no usarse)
    detalles: DetalleProducto[];
    onAddProduct: (producto: Producto) => void;
    onCambiarProductoLinea?: (index: number, producto: Producto) => void; // Ventas: cambia el producto de una línea (fraccionado ↔ padre/hijo)
    alertaAlmacenPrecio?: (detalle: DetalleProducto) => string | null; // Ventas: aviso si el precio de la línea no tiene almacén asociado al producto
    onUpdateDetail: (index: number, field: keyof DetalleProducto, value: number | string) => void;
    onUpdateDetailMultiple?: (index: number, updates: Record<string, number | string | null>) => void; // ✅ NUEVO (2026-07-03): Actualizar múltiples campos de una sola vez
    onRemoveDetail: (index: number) => void;
    onTotalsChange: (detalles: DetalleProducto[]) => void;
    tipo: 'compra' | 'venta';
    errors?: Record<string, string>;
    showLoteFields?: boolean; // Para mostrar campos de lote y fecha de vencimiento en compras
    almacen_id?: number; // ✅ NUEVO: Almacén para búsqueda API
    proveedor_id?: number | null; // Compras: proveedor de la compra (para mostrar su código de catálogo de cada producto)
    almacenesVenta?: Array<{ id: number; nombre: string }>; // Ventas: almacenes elegibles por línea (selector solo si hay más de uno)
    subtotalEditable?: boolean; // Ventas: escribir el subtotal calcula la cantidad
    onDuplicarLinea?: (index: number) => void; // Ventas: otra línea del mismo producto (ej. para venderlo frío)
    // Ventas: transferencia de caja. Se edita en la fila del servicio (es_servicio) y el estado vive en la venta
    transferencia?: { monto: number | null; tipo: 'ENTRADA' | 'SALIDA' | null };
    onTransferenciaChange?: (cambios: { monto?: number | null; tipo?: 'ENTRADA' | 'SALIDA' | null }) => void;
    transferenciaError?: string;
    cliente_id?: number | null; // ✅ NUEVO: Cliente para filtrar tipos_precio (LICORERIA vs VENTA)
    isClienteGeneral?: boolean; // ✅ NUEVO: Indicar si es cliente GENERAL para seleccionar tipo de precio LICORERIA
    manuallySelectedTipoPrecio?: Record<number, boolean>; // ✅ NUEVO: Track cuáles fueron selecciones manuales del usuario (clave: producto_id)
    isCalculatingPrices?: boolean; // ✅ NUEVO: Mostrar indicador de carga al calcular precios
    readOnly?: boolean; // ✅ NUEVO: Deshabilitar edición de detalles (para APROBADO+)
    onUpdateDetailUnidadConPrecio?: (index: number, unidadId: number, precio: number) => void; // ✅ NUEVO: Actualizar unidad y precio juntos
    onManualTipoPrecioChange?: (productoId: number) => void; // ✅ REFACTORIZADO (2026-07-03): Notificar cuando usuario selecciona manualmente un tipo de precio (recibe producto_id)
    onComboItemsChange?: (detailIndex: number, items: any[]) => void; // ✅ NUEVO: Notificar cuando cambian los items opcionales del combo
    default_tipo_precio_id?: number | string; // ✅ NUEVO: ID del tipo de precio por defecto (fallback cuando no hay tipo asignado)
    carritoCalculado?: any; // ✅ NUEVO (2026-02-17): Datos de rangos aplicados para actualizar precios automáticamente
    onDetallesActualizados?: (detalles: DetalleProducto[]) => void; // ✅ NUEVO (2026-02-17): Callback cuando se actualizan detalles por cambios de rangos
    es_farmacia?: boolean; // ✅ NUEVO: Indicador para mostrar/ocultar campos de medicamentos en sugerencias
    permitirProductosSinStock?: boolean; // ✅ NUEVO (2026-05-26): Permitir productos sin stock en proformas
    vende_sin_stock?: boolean; // Empresa con "Vender sin stock": no limita la cantidad al stock (queda en negativo)
}

/**
 * Compras: costo real por unidad, después del descuento de la línea (igual que DetalleCompra::costoNeto).
 */
export function costoNetoLinea(detalle: Pick<DetalleProducto, 'cantidad' | 'precio_unitario' | 'descuento'>): number {
    const precio = Number(detalle.precio_unitario) || 0;
    const cantidad = Number(detalle.cantidad) || 0;
    const descuento = Number(detalle.descuento) || 0;
    return cantidad > 0 ? precio - descuento / cantidad : precio;
}

/**
 * Compras: códigos del producto en el catálogo de sus proveedores, con el nombre del proveedor.
 * Primero el del proveedor de la compra (esDelProveedor); después los demás.
 */
export function codigosDeProveedores(
    producto: { proveedores_producto?: Array<{ proveedor_id: number; proveedor_nombre?: string | null; codigo_proveedor: string | null }> } | null | undefined,
    proveedorId?: number | null,
): Array<{ codigo: string; proveedor: string; esDelProveedor: boolean }> {
    return (producto?.proveedores_producto ?? [])
        .filter((p) => p.codigo_proveedor)
        .map((p) => ({
            codigo: p.codigo_proveedor!,
            proveedor: p.proveedor_nombre ?? `Proveedor #${p.proveedor_id}`,
            esDelProveedor: !!proveedorId && Number(p.proveedor_id) === Number(proveedorId),
        }))
        .sort((a, b) => Number(b.esDelProveedor) - Number(a.esDelProveedor));
}
