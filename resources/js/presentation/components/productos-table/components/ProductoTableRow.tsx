import type { Producto } from '@/domain/entities/ventas';
import { obtenerNombreConUnidad } from '@/infrastructure/helpers/nombre-dinamico-unidad.helper';
import { validarStockDisponible } from '@/infrastructure/helpers/validar-stock-conversion.helper';
import { formatCurrency, formatCurrencyMinimalDecimals } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/presentation/components/ui/tooltip';
import { CopyPlus, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { codigosDeProveedores, costoNetoLinea, type DetalleProducto } from '../types';
import ComboExpandedRows, { stockComponenteEnAlmacen } from './ComboExpandedRows';
import FamiliaFraccionamientoSelect from './FamiliaFraccionamientoSelect';

interface ProductoTableRowProps {
    detalle: DetalleProducto;
    index: number;
    tipo: 'compra' | 'venta';
    readOnly?: boolean;
    editingField: { index: number; field: string; value: string } | null;
    setEditingField: (value: { index: number; field: string; value: string } | null) => void;
    manuallySelectedTipoPrecio?: Record<number, boolean>;
    selectedTipoPrecio: Record<string, string | number>;
    setSelectedTipoPrecio: (
        value: Record<string, string | number> | ((prev: Record<string, string | number>) => Record<string, string | number>),
    ) => void;
    expandedCombos: Record<number, boolean>;
    setExpandedCombos: (value: Record<number, boolean>) => void;
    tieneDiferencia: boolean;
    esAumento: boolean;
    subtotalEditable?: boolean; // Ventas: escribir el subtotal calcula la cantidad
    es_farmacia?: boolean;
    /** Empresa con "Vender sin stock": cualquier producto se vende aunque no alcance el stock */
    vende_sin_stock?: boolean;
    default_tipo_precio_id?: number | string;
    comboItemsMap: Record<number, any[]>;
    setComboItemsMap: (value: any) => void;
    onUpdateDetail: (index: number, field: string, value: any) => void;
    onUpdateDetailMultiple?: (index: number, updates: Record<string, any>) => void;
    onRemoveDetail: (index: number) => void;
    onManualTipoPrecioChange?: (index: number) => void;
    onAbrirModalCascada: (index: number, detalle: DetalleProducto) => void;
    onComboItemsChange?: (detailIndex: number, items: any[]) => void;
    onMedicamentoInfo?: (producto: any) => void;
    calcularPrecioPorUnidad?: (precio: number, unidadId: number, conversiones: any[]) => number;
    formatearPrecioVenta?: (precio: number) => string;
    normalizeDateForInput?: (fecha: string | null) => string;
    onUpdateDetailUnidadConPrecio?: (index: number, unidadId: number, precio: number) => void;
    proformaConvertida?: boolean;
    /** Columnas visibles de la tabla (para que el panel del combo ocupe toda la fila) */
    totalColumnas?: number;
    // Compras: columnas de precios de venta (una por tipo) y los precios registrados de esta línea por tipo
    tiposPrecioVenta?: Array<{ tipo_precio_id: number; nombre: string; porcentaje_ganancia?: number }>; // porcentaje_ganancia: por defecto del tipo
    preciosVentaPorTipo?: Record<number, { id: number; precio: number; tipo_precio_id: number; nombre: string }>;
    // Ventas: transferencia de caja, editada en la fila del servicio (es_servicio)
    transferencia?: { monto: number | null; tipo: 'ENTRADA' | 'SALIDA' | null };
    onTransferenciaChange?: (cambios: { monto?: number | null; tipo?: 'ENTRADA' | 'SALIDA' | null }) => void;
    transferenciaError?: string;
    // Ventas: almacenes elegibles por línea (selector solo si hay más de uno) y duplicar línea (ej. para venderlo frío)
    almacenesVenta?: Array<{ id: number; nombre: string }>;
    proveedorId?: number | null; // Compras: proveedor de la compra (su código de catálogo del producto)
    onDuplicarLinea?: (index: number) => void;
    // Ventas: select con los padres e hijos del producto para cambiar el producto de esta línea
    onCambiarProductoLinea?: (index: number, producto: Producto) => void;
    alertaAlmacenPrecio?: (detalle: DetalleProducto) => string | null; // aviso si el precio de la línea no tiene almacén asociado
}

export default function ProductoTableRow({
    detalle,
    index,
    tipo,
    readOnly = false,
    editingField,
    setEditingField,
    manuallySelectedTipoPrecio,
    selectedTipoPrecio,
    setSelectedTipoPrecio,
    expandedCombos,
    setExpandedCombos,
    tieneDiferencia,
    esAumento,
    subtotalEditable = false,
    es_farmacia = false,
    vende_sin_stock = false,
    default_tipo_precio_id,
    comboItemsMap,
    setComboItemsMap,
    onUpdateDetail,
    onUpdateDetailMultiple,
    onRemoveDetail,
    onManualTipoPrecioChange,
    onAbrirModalCascada,
    onComboItemsChange,
    onMedicamentoInfo,
    calcularPrecioPorUnidad = (precio) => precio,
    formatearPrecioVenta = (precio) => precio.toString(),
    normalizeDateForInput = (fecha) => fecha || '',
    onUpdateDetailUnidadConPrecio,
    proformaConvertida = false,
    totalColumnas = 8,
    tiposPrecioVenta = [],
    preciosVentaPorTipo = {},
    transferencia,
    onTransferenciaChange,
    transferenciaError,
    almacenesVenta = [],
    proveedorId = null,
    onDuplicarLinea,
    onCambiarProductoLinea,
    alertaAlmacenPrecio,
}: ProductoTableRowProps) {
    const productoInfo = detalle.producto as any;
    // Servicio (es_servicio, ej. comisión de transferencias): cantidad fija en 1 y precio escrito a mano en la venta
    const esServicio = Boolean(productoInfo?.es_servicio);
    const [validacionError, setValidacionError] = useState<string | null>(null);

    // Ventas: el precio de la línea descuenta de un almacén que el producto no tiene asociado
    const alertaAlmacen = tipo === 'venta' && alertaAlmacenPrecio ? alertaAlmacenPrecio(detalle) : null;

    // Ventas: familia de fraccionamiento precargada con la búsqueda (padres e hijos del producto)
    // Los IDs de la familia se resuelven con el diccionario de objetos completos que viene con el producto
    const familiaDict: Record<string, Producto> = productoInfo?.familia_productos ?? {};
    // Toda la familia conectada desde este producto (padres, hijos, nietos...), sin el producto actual
    const idActual = String(productoInfo?.id ?? detalle.producto_id);
    const idsFamilia = new Set<string>([idActual]);
    const pendientes = [idActual];
    while (pendientes.length > 0) {
        const nodo = familiaDict[pendientes.shift()!] ?? (String(productoInfo?.id) === idActual ? productoInfo : undefined);
        for (const id of [...(nodo?.familia_fraccionamiento?.padres ?? []), ...(nodo?.familia_fraccionamiento?.hijos ?? [])]) {
            const clave = String(id);
            if (!idsFamilia.has(clave)) {
                idsFamilia.add(clave);
                pendientes.push(clave);
            }
        }
    }
    const relacionados: Producto[] = [...idsFamilia]
        .filter((id) => id !== idActual)
        .map((id) => familiaDict[id])
        .filter(Boolean);
    // Padres e hijos directos se agrupan aparte; el resto de la familia (ej. la unidad desde el padre) va en "Otros"
    const idsPadresDirectos = new Set((productoInfo?.familia_fraccionamiento?.padres ?? []).map(String));
    const idsHijosDirectos = new Set((productoInfo?.familia_fraccionamiento?.hijos ?? []).map(String));
    const familiaPadres = relacionados.filter((p) => idsPadresDirectos.has(String(p.id)));
    const familiaHijos = relacionados.filter((p) => idsHijosDirectos.has(String(p.id)));
    const familiaOtros = relacionados.filter((p) => !idsPadresDirectos.has(String(p.id)) && !idsHijosDirectos.has(String(p.id)));
    // Fraccionados: el select siempre se muestra (sin relaciones queda deshabilitado); el resto solo si tienen familia
    const puedeCambiarProducto =
        tipo === 'venta' &&
        !readOnly &&
        !esServicio &&
        !productoInfo?.es_combo &&
        (productoInfo?.es_fraccionado || relacionados.length > 0) &&
        !!onCambiarProductoLinea;

    console.log('ProductoTableRow - productoInfo:', productoInfo);
    console.log('📊 [ProductoTableRow] Detalle cantidad:', {
        cantidad: detalle.cantidad,
        unidad_medida_id: detalle.unidad_medida_id,
        unidad_venta_id: detalle.unidad_venta_id,
    });
    console.log(
        `🔍 [ProductoTableRow] selectedTipoPrecio para producto ${detalle.producto_id}: ${selectedTipoPrecio[detalle.linea_id ?? detalle.producto_id]} (completo: ${JSON.stringify(selectedTipoPrecio)})`,
    );
    const esCombo = productoInfo && productoInfo.es_combo;
    const precioCosto = detalle.precio_costo || productoInfo?.precio_costo || 0;

    // Compras: un precio de venta que el producto no tiene (o en 0) arranca con el % por defecto del tipo de precio y
    // queda editado (se crea al aprobar). Una sola vez por tipo: si el usuario lo borra, no se vuelve a poner
    const defectosAplicados = useRef(new Set<string>());
    useEffect(() => {
        if (tipo !== 'compra' || readOnly) return;
        const nuevos = { ...(detalle.precios_nuevos || {}) };
        let cambio = false;
        for (const tp of tiposPrecioVenta) {
            const clave = String(tp.tipo_precio_id);
            const precioReg = preciosVentaPorTipo[tp.tipo_precio_id];
            const sinPrecio = !precioReg || precioReg.precio <= 0;
            if (!sinPrecio || !tp.porcentaje_ganancia || nuevos[clave] || defectosAplicados.current.has(clave)) continue;
            defectosAplicados.current.add(clave);
            nuevos[clave] = { precio_id: precioReg?.id ?? null, porcentaje: Number(tp.porcentaje_ganancia) };
            cambio = true;
        }
        if (cambio) onUpdateDetail(index, 'precios_nuevos', nuevos);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tipo, readOnly, tiposPrecioVenta, preciosVentaPorTipo]);

    // Stock disponible expresado en la unidad de venta (para fraccionados se convierte desde la unidad base)
    let stockDisponible =
        (productoInfo as any)?.stock_disponible_calc ?? (productoInfo as any)?.stock_disponible ?? (productoInfo as any)?.stock ?? 0;
    // Ventas con varios almacenes de venta (ej. SALA, FRIO): el disponible es el del almacén del precio elegido
    // (cambiar el precio cambia el almacén de la línea)
    const eligeAlmacen = tipo === 'venta' && almacenesVenta.length > 1;
    const almacenLinea = almacenesVenta.find((a) => Number(a.id) === Number(detalle.almacen_id));
    if (eligeAlmacen && detalle.almacen_id && productoInfo?.stock_por_almacen) {
        stockDisponible = Number(productoInfo.stock_por_almacen[detalle.almacen_id] ?? 0);
    }
    let unidadDisplay = productoInfo?.unidad?.codigo || 'UN';
    if (detalle.es_fraccionado && detalle.conversiones && detalle.conversiones.length > 0) {
        const unidadVenta = detalle.unidad_venta_id || detalle.unidad_medida_id;
        if (unidadVenta !== detalle.unidad_medida_id) {
            const conversion = detalle.conversiones.find((c: any) => c.unidad_destino_id === unidadVenta && c.activo) as any;
            if (conversion) {
                stockDisponible = stockDisponible * conversion.factor_conversion;
                unidadDisplay = conversion.unidad_destino?.codigo || conversion.unidad_destino?.nombre || '';
            }
        }
    }
    // Combos: no tienen stock propio. El disponible es cuántos combos se pueden armar con el stock de sus componentes
    // en el almacén de la línea
    // (misma regla que ComboStockService::calcularCapacidadCombos: mínimo de stock ÷ cantidad por combo),
    // contando los obligatorios y los opcionales elegidos
    if (esCombo) {
        const itemsCombo: any[] = productoInfo?.combo_items || (detalle as any)?.combo_items || [];
        const itemsDelMapa: any[] | undefined = comboItemsMap[productoInfo?.id];
        const idsElegidos = new Set(((detalle as any)?.combo_items_seleccionados || []).map((i: any) => i.id));
        const capacidades = itemsCombo
            .map((item) => {
                const delMapa = itemsDelMapa?.find((i) => i.id === item.id);
                const cantidad = Number(delMapa?.cantidad ?? item.cantidad) || 0;
                const incluido = item.es_obligatorio === true || (delMapa?._isChecked ?? idsElegidos.has(item.id));
                return { cantidad, incluido, stock: stockComponenteEnAlmacen(item, detalle.almacen_id) };
            })
            .filter((i) => i.incluido && i.cantidad > 0)
            .map((i) => Math.floor(Math.max(0, i.stock) / i.cantidad));
        if (capacidades.length > 0) {
            stockDisponible = Math.min(...capacidades);
            unidadDisplay = 'combos';
        }
    }
    // En ventas el disponible se descuenta en vivo con la cantidad ingresada (no aplica a proformas ya convertidas: su stock está reservado)
    // Misma regla que el backend (Producto::puedeVenderseSinStock): empresa con "Vender sin stock" (todos los productos),
    // o farmacia con el producto marcado. Servicios (es_servicio) no manejan stock, en cualquier empresa
    const permiteVentaSinStock = Boolean(
        vende_sin_stock || (es_farmacia && productoInfo?.permite_venta_sin_stock) || (productoInfo as any)?.es_servicio,
    );
    const validarStockVenta = tipo === 'venta' && !proformaConvertida && !permiteVentaSinStock;
    const stockRestante = stockDisponible - Number(detalle.cantidad || 0);
    // Código del producto: código de barras si tiene; si no, el SKU (o el código interno); null si no hay ninguno
    const codigoBarrasProducto = productoInfo?.codigo_barras || productoInfo?.codigos_barras?.[0] || productoInfo?.codigosBarra?.[0]?.codigo;
    const skuProducto = productoInfo?.sku || productoInfo?.codigo;
    const codigoProducto = codigoBarrasProducto ? (
        <span className="font-mono text-xs font-semibold text-foreground/80" title="Código de barras">
            {codigoBarrasProducto}
        </span>
    ) : skuProducto ? (
        <span className="items-center rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground" title="SKU">
            {skuProducto}
        </span>
    ) : null;

    // Cantidades de stock sin decimales innecesarios (máx. 2): 10 → "10", 2.5 → "2.5"
    const formatearCantidad = (valor: number) => String(Number(valor.toFixed(2)));

    // Mostrar en inputs solo los decimales necesarios (máx. 4): 3.333333 → "3.3333", 14.1000 → "14.1"
    const mostrarDecimales = (valor: number | string | null | undefined) => String(Number(Number(valor || 0).toFixed(4)));

    // Compras: montos a 2 decimales como en la nota del proveedor. Solo es visual: el cálculo usa el valor exacto,
    // que se ve al entrar al campo
    const mostrarDosDecimales = (valor: number | string | null | undefined) => Number(valor || 0).toFixed(2);

    // Al entrar al campo: el valor exacto (máx. 4 decimales) sin bajar de 2: 405.6 → "405.60", 20.278 → "20.278"
    const mostrarAlEditar = (valor: number | string | null | undefined) => {
        const exacto = mostrarDecimales(valor);
        return (exacto.split('.')[1]?.length ?? 0) >= 2 ? exacto : mostrarDosDecimales(valor);
    };

    // Compras: el costo que queda al aprobar, ya con el descuento de la línea
    const costoNeto = costoNetoLinea(detalle);

    // Aplica una cantidad a la línea. En ventas valida el stock: si no alcanza, muestra el error y no cambia la línea
    const aplicarCantidad = (num: number) => {
        // ✅ FIJO (2026-09-09): Validar stock solo en modo VENTA, no en COMPRA
        // En COMPRA, no validamos stock porque la compra AUMENTA el stock
        if (tipo === 'venta' && !permiteVentaSinStock && detalle.es_fraccionado && (detalle.conversiones?.length || 0) > 0) {
            const stockBase =
                (productoInfo as any)?.stock_disponible_calc ?? (productoInfo as any)?.stock_disponible ?? (productoInfo as any)?.stock ?? 0;

            const validacion = validarStockDisponible(
                num,
                stockBase,
                detalle.unidad_venta_id || detalle.unidad_medida_id,
                detalle.unidad_medida_id,
                detalle.conversiones,
                productoInfo?.nombre,
            );

            if (!validacion.esValido) {
                setValidacionError(validacion.mensaje);
                console.warn(`⚠️ [STOCK VALIDATION] ${validacion.mensaje}`);
                // NO actualizar si excede el stock
                return;
            } else {
                setValidacionError(null);
            }
        } else if (validarStockVenta) {
            // Productos no fraccionados: no permitir vender más que el disponible
            if (num > stockDisponible + 0.000001) {
                setValidacionError(`Solo hay ${formatearCantidad(stockDisponible)} ${unidadDisplay} disponibles`);
                return;
            }
            setValidacionError(null);
        }

        onUpdateDetail(index, 'cantidad', num);
    };

    // Ventas: escribir el subtotal calcula la cantidad = (subtotal + descuento) ÷ precio.
    // Sin "fraccionado" ni "permite cantidad decimal" solo se vende por unidades completas (el backend rechaza decimales)
    const aplicarSubtotalVenta = (subtotal: number) => {
        const precio = Number(detalle.precio_unitario) || 0;
        if (subtotal <= 0 || precio <= 0) {
            setValidacionError(null);
            return;
        }

        const cantidad = (subtotal + (Number(detalle.descuento) || 0)) / precio;
        if (detalle.es_fraccionado || (productoInfo as any)?.permite_cantidad_decimal) {
            aplicarCantidad(Number(cantidad.toFixed(6)));
            return;
        }

        const unidades = Math.round(cantidad);
        if (unidades < 1 || Math.abs(cantidad - unidades) > 0.0001) {
            setValidacionError(`Este producto no permite cantidad decimal: el subtotal debe ser múltiplo de Bs ${mostrarDosDecimales(precio)}`);
            return;
        }
        aplicarCantidad(unidades);
    };

    // ID del producto: abre su edición en otra pestaña (no se pierde la venta en curso)
    const enlaceProducto = (
        <a
            href={`/productos/${detalle.producto_id}/edit`}
            target="_blank"
            rel="noopener noreferrer"
            title="Editar producto en otra pestaña"
            tabIndex={-1} // El Tab de la fila solo recorre los campos
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-foreground hover:underline"
        >
            #{detalle.producto_id}
            <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 3h7v7m0-7L10 14M5 5h4M5 5v14h14v-4" />
            </svg>
        </a>
    );

    const content = (
        <tr
            key={detalle.producto_id}
            // Navegación con teclado (ProductosTable): fila del documento y su producto
            data-linea={index}
            data-producto-id={detalle.producto_id}
            className={`hover:bg-muted/40 ${
                tipo === 'compra' && tieneDiferencia && esAumento
                    ? 'bg-amber-50 px-2 py-2 dark:bg-amber-950/10'
                    : tipo === 'compra' && tieneDiferencia && !esAumento
                      ? 'bg-green-50 px-2 py-2 dark:bg-green-950/10'
                      : ''
            }`}
        >
            {/* ID (en compras va encima del nombre, en la columna Producto) */}
            {tipo !== 'compra' && <td className="items-start px-2 py-2 whitespace-nowrap">{enlaceProducto}</td>}

            {/* Código / SKU (en compras va debajo del nombre, en la columna Producto) */}
            {tipo !== 'compra' && (
                <td className="items-left px-2 py-2 whitespace-nowrap">
                    {codigoProducto ?? <span className="text-xs text-muted-foreground/60">-</span>}
                </td>
            )}

            {/* Producto Nombre */}
            <td className="items-start px-2 py-2">
                {tipo === 'compra' && <div className="mb-1">{enlaceProducto}</div>}

                {/* ✨ MEJORADO (2026-09-07): Nombre dinámico según unidad de venta con nombre personalizado */}
                {(() => {
                    const unidadActualVenta = detalle.unidad_venta_id || detalle.unidad_medida_id;
                    // ✅ Usar conversiones del detalle (pueden venir de diferentes fuentes)
                    const conversiones = detalle.conversiones || productoInfo?.conversiones;

                    console.log(
                        `🏷️ [obtenerNombreConUnidad] unidadVentaId=${unidadActualVenta}, unidadBaseId=${detalle.unidad_medida_id}, es_fraccionado=${detalle.es_fraccionado}, conversiones=${conversiones?.length || 0}`,
                    );

                    const nombreDinamico =
                        detalle.es_fraccionado && conversiones && conversiones.length > 0
                            ? obtenerNombreConUnidad(
                                  productoInfo?.nombre || 'Producto no encontrado',
                                  unidadActualVenta,
                                  detalle.unidad_medida_id,
                                  conversiones,
                              )
                            : productoInfo?.nombre || 'Producto no encontrado';

                    console.log(`🏷️ [obtenerNombreConUnidad RESULTADO] nombre final: "${nombreDinamico}"`);

                    // Ventas con familia de fraccionamiento: solo el select (su primera opción es el producto actual)
                    if (puedeCambiarProducto && onCambiarProductoLinea) {
                        return (
                            <FamiliaFraccionamientoSelect
                                nombreActual={nombreDinamico}
                                padres={familiaPadres}
                                hijos={familiaHijos}
                                otros={familiaOtros}
                                onSeleccionar={(producto) => onCambiarProductoLinea(index, { ...producto, familia_productos: familiaDict })}
                            />
                        );
                    }

                    // Marca y categoría se muestran en un tooltip sobre el nombre
                    const marca = typeof productoInfo?.marca === 'string' ? productoInfo.marca : productoInfo?.marca?.nombre;
                    const categoria = typeof productoInfo?.categoria === 'string' ? productoInfo.categoria : productoInfo?.categoria?.nombre;

                    const nombre = (
                        <div
                            className={`items-start text-sm font-medium text-foreground ${
                                marca || categoria
                                    ? 'cursor-help decoration-muted-foreground decoration-dotted underline-offset-2 hover:underline'
                                    : ''
                            }`}
                        >
                            {/* ✅ Mostrar nombre personalizado con icono 📦 si es fraccionado */}
                            {detalle.es_fraccionado && (
                                <span className="mr-1 text-base" title="Producto fraccionado">
                                    📦
                                </span>
                            )}
                            {nombreDinamico}
                        </div>
                    );

                    if (!marca && !categoria) return nombre;

                    return (
                        <Tooltip>
                            <TooltipTrigger asChild>{nombre}</TooltipTrigger>
                            <TooltipContent side="top" align="start">
                                <div className="space-y-0.5">
                                    {marca && (
                                        <div>
                                            <span className="opacity-75">Marca:</span> <span className="font-semibold uppercase">{marca}</span>
                                        </div>
                                    )}
                                    {categoria && (
                                        <div>
                                            <span className="opacity-75">Categoría:</span> <span className="font-semibold">{categoria}</span>
                                        </div>
                                    )}
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    );
                })()}

                {/* Ventas: aviso de precio sin almacén asociado */}
                {alertaAlmacen && (
                    <div
                        className="mt-1 flex items-start gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"
                        title={alertaAlmacen}
                    >
                        <span>⚠</span>
                        <span>Sin almacén asociado para este precio</span>
                    </div>
                )}

                {/* Compras: código de barras / SKU debajo del nombre */}
                {tipo === 'compra' && codigoProducto && <div className="mt-1">{codigoProducto}</div>}

                {/* Compras: códigos del producto en el catálogo de sus proveedores (el de la compra primero, resaltado) */}
                {tipo === 'compra' &&
                    codigosDeProveedores(productoInfo, proveedorId).map((cod) => (
                        <div
                            key={`${cod.proveedor}-${cod.codigo}`}
                            className={`mt-0.5 text-xs ${cod.esDelProveedor ? 'font-medium text-foreground' : 'text-muted-foreground'}`}
                            title={
                                cod.esDelProveedor ? 'Código en el catálogo del proveedor de la compra' : 'Código en el catálogo de otro proveedor'
                            }
                        >
                            🏷️ <span className="font-mono font-semibold">{cod.codigo}</span> <span className="opacity-80">· {cod.proveedor}</span>
                        </div>
                    ))}

                <div className="text-left text-xs text-muted-foreground">
                    {(() => {
                        const tieneDataMedicamentos = (productoInfo as any)?.principio_activo || (productoInfo as any)?.uso_de_medicacion;
                        const mostrarMedicamentos = es_farmacia && tieneDataMedicamentos;
                        return (
                            mostrarMedicamentos && (
                                <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                                    {(productoInfo as any)?.principio_activo && <div>💊 P.A.: {(productoInfo as any).principio_activo}</div>}
                                    {(productoInfo as any)?.uso_de_medicacion && <div>📋 Uso: {(productoInfo as any).uso_de_medicacion}</div>}
                                </div>
                            )
                        );
                    })()}
                </div>

                {/* Transferencia de caja: vive en la misma fila del servicio (la comisión va en PRECIO) */}
                {esServicio && tipo === 'venta' && onTransferenciaChange && (
                    <div className="mt-2 rounded-md border border-dashed border-input bg-muted/30 p-2">
                        <div className="mb-1 text-[11px] font-semibold text-muted-foreground">
                            Transferencia (efectivo por caja, no suma al total)
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <select
                                disabled={readOnly}
                                value={transferencia?.tipo ?? ''}
                                onChange={(e) => onTransferenciaChange({ tipo: (e.target.value || null) as 'ENTRADA' | 'SALIDA' | null })}
                                className="h-7 rounded-md border border-input bg-transparent px-1.5 text-xs disabled:opacity-50 dark:bg-input/30"
                            >
                                <option value="">Sin transferencia</option>
                                <option value="SALIDA">Cliente transfirió → sale de caja</option>
                                <option value="ENTRADA">Cliente pagó efectivo → entra a caja</option>
                            </select>
                            <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                disabled={readOnly}
                                value={transferencia?.monto ?? ''}
                                placeholder="Monto Bs"
                                onChange={(e) => onTransferenciaChange({ monto: e.target.value === '' ? null : Number(e.target.value) })}
                                className="h-7 w-24 rounded-md border border-input bg-transparent px-1.5 font-mono text-xs disabled:opacity-50 dark:bg-input/30"
                            />
                        </div>
                        {transferenciaError && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{transferenciaError}</p>}
                    </div>
                )}
            </td>

            {/* Cantidad (el stock disponible se muestra debajo, recalculado en vivo: en ventas resta, en compras suma) */}
            <td className="px-2 py-2">
                <div>
                    <input
                        type="text"
                        inputMode="decimal"
                        data-campo="cantidad"
                        disabled={readOnly || (tipo === 'venta' && esServicio)}
                        value={editingField?.index === index && editingField?.field === 'cantidad' ? editingField.value : detalle.cantidad.toString()}
                        placeholder="0.00"
                        onFocus={() => {
                            setEditingField({
                                index,
                                field: 'cantidad',
                                value: detalle.cantidad.toString(),
                            });
                        }}
                        onChange={(e) => {
                            const valor = e.target.value;
                            setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                            if (valor === '' || /^\d*\.?\d*$/.test(valor)) {
                                const num = valor === '' ? 0 : parseFloat(valor);
                                if (num >= 0) {
                                    aplicarCantidad(num);
                                }
                            }
                        }}
                        onBlur={() => {
                            setEditingField(null);
                            setValidacionError(null);
                        }}
                        // Ancho propio como el resto de inputs de la fila (sin w-* el navegador le daba ~20 caracteres)
                        className={`h-8 w-24 rounded-md border bg-transparent px-2 text-right font-mono text-xs font-semibold tabular-nums focus:ring-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 ${
                            validacionError
                                ? 'border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-500 dark:border-red-600 dark:bg-red-950/30'
                                : 'border-input focus-visible:ring-ring/50'
                        }`}
                    />
                    {/* ✅ NUEVO (2026-09-07): Mostrar error de validación de stock */}
                    {validacionError && <div className="text-xs text-red-600 dark:text-red-400">⚠️ {validacionError}</div>}
                    {/* Compras: stock resultante (la compra suma al disponible actual) */}
                    {tipo === 'compra' && (
                        <div
                            className={`mt-0.5 text-xs font-semibold ${
                                stockDisponible <= 0 ? 'text-orange-600 dark:text-orange-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                            title="Stock disponible después de registrar esta compra"
                        >
                            {formatearCantidad(stockDisponible + Number(detalle.cantidad || 0))} {unidadDisplay}{' '}
                            <span className="font-normal opacity-75">
                                ({stockDisponible <= 0 ? 'sin stock' : `hay ${formatearCantidad(stockDisponible)}`})
                            </span>
                        </div>
                    )}
                </div>
            </td>

            {/* Ventas: disponible en una columna propia (en vivo, restando la cantidad de la línea) */}
            {tipo === 'venta' && !proformaConvertida && (
                <td className="px-2 py-2 text-center">
                    {validarStockVenta ? (
                        <div
                            className="flex flex-col items-center gap-0.5"
                            title={
                                eligeAlmacen && !esCombo
                                    ? `Total en almacenes de venta: ${formatearCantidad(
                                          almacenesVenta.reduce((t, a) => t + Number(productoInfo?.stock_por_almacen?.[a.id] ?? 0), 0),
                                      )} ${unidadDisplay}\n${almacenesVenta
                                          .map((a) => `${a.nombre}: ${formatearCantidad(Number(productoInfo?.stock_por_almacen?.[a.id] ?? 0))}`)
                                          .join('\n')}`
                                    : undefined
                            }
                        >
                            <span
                                className={`min-w-[2.75rem] rounded px-1.5 py-0.5 font-mono text-xs leading-4 font-bold text-white ${
                                    stockDisponible <= 0 || stockRestante < 0 ? 'bg-red-600' : stockRestante < 5 ? 'bg-orange-500' : 'bg-emerald-600'
                                }`}
                            >
                                {stockDisponible <= 0 ? 0 : formatearCantidad(Math.max(0, stockRestante))}
                            </span>
                            {/* Almacén del precio elegido (si hay varios) y total del almacén, en una sola línea */}
                            <span
                                className="max-w-[9rem] truncate text-[10px] leading-3 text-muted-foreground uppercase"
                                title={
                                    esCombo
                                        ? 'Combos que se pueden armar con el stock de los componentes'
                                        : eligeAlmacen && almacenLinea
                                          ? almacenLinea.nombre
                                          : undefined
                                }
                            >
                                {eligeAlmacen && almacenLinea && !esCombo && <span className="font-semibold">{almacenLinea.nombre} · </span>}
                                {stockDisponible <= 0 ? 'sin stock' : `de ${formatearCantidad(stockDisponible)} ${unidadDisplay}`}
                            </span>
                        </div>
                    ) : (
                        <span className="text-xs text-muted-foreground/60">—</span>
                    )}
                </td>
            )}

            {/* Unidad */}
            {/* <td className="items-left px-2 py-2">
                <span className="font-small text-xs text-foreground/80 uppercase">
                    {detalle.unidad_medida_nombre || productoInfo?.unidad?.codigo || 'UN'}
                </span>
            </td> */}

            {/* Precio Unitario (Compra) */}
            {tipo === 'compra' && (
                <>
                    <td className="bg-violet-500/5 px-2 py-2">
                        {/* Si el precio difiere del costo registrado, el detalle se muestra en un tooltip */}
                        <Tooltip open={tieneDiferencia ? undefined : false}>
                            <TooltipTrigger asChild>
                                <span className="inline-block">
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        disabled={readOnly}
                                        value={
                                            editingField?.index === index && editingField?.field === 'precio_unitario'
                                                ? editingField.value
                                                : mostrarDosDecimales(detalle.precio_unitario)
                                        }
                                        placeholder="0.0000"
                                        onFocus={() => {
                                            setEditingField({
                                                index,
                                                field: 'precio_unitario',
                                                value: mostrarAlEditar(detalle.precio_unitario),
                                            });
                                        }}
                                        onChange={(e) => {
                                            const valor = e.target.value.replace(',', '.');
                                            setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                                            if (valor === '' || /^\d*\.?\d*$/.test(valor)) {
                                                const num = valor === '' ? 0 : parseFloat(valor);
                                                if (num >= 0) {
                                                    onUpdateDetail(index, 'precio_unitario', num);
                                                }
                                            }
                                        }}
                                        onBlur={() => {
                                            setEditingField(null);
                                        }}
                                        className={`h-8 w-28 rounded-md border bg-transparent px-2 font-mono text-xs font-semibold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 ${
                                            tieneDiferencia
                                                ? esAumento
                                                    ? 'border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-amber-900/20'
                                                    : 'border-green-400 bg-green-50 dark:border-green-600 dark:bg-green-900/20'
                                                : 'border-input'
                                        }`}
                                    />
                                </span>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                                <div className="space-y-0.5">
                                    <div className="font-semibold">
                                        {esAumento ? '↑ Aumento' : '↓ Disminución'}:{' '}
                                        {formatCurrencyMinimalDecimals(Math.abs(costoNeto - precioCosto))}
                                    </div>
                                    <div className="opacity-75">Costo registrado: {formatCurrencyMinimalDecimals(precioCosto)}</div>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                        {/* Costo registrado. Al aprobar la compra, el costo pasa a ser el neto de esta línea
                            (backend: procesarCompraAprobada) */}
                        <div
                            className="mt-0.5 text-xs text-muted-foreground"
                            title="Costo registrado actualmente. Al aprobar la compra se actualiza con el costo neto (precio menos el descuento de la línea)"
                        >
                            Reg. <span className="font-mono font-semibold">{precioCosto > 0 ? formatCurrencyMinimalDecimals(precioCosto) : '-'}</span>
                        </div>
                    </td>

                    {/* Total Bs. (cantidad × precio, antes del descuento). Al escribirlo se despeja el precio unitario:
                        así se copia el importe de la nota aunque su precio impreso esté redondeado */}
                    <td className="bg-violet-500/5 px-2 py-2">
                        <input
                            type="text"
                            inputMode="decimal"
                            disabled={readOnly}
                            value={
                                editingField?.index === index && editingField?.field === 'importe'
                                    ? editingField.value
                                    : mostrarDosDecimales(Number(detalle.cantidad || 0) * Number(detalle.precio_unitario || 0))
                            }
                            placeholder="0.00"
                            title="Total de la línea antes del descuento. Al escribirlo se calcula el precio unitario"
                            onFocus={() => {
                                setEditingField({
                                    index,
                                    field: 'importe',
                                    value: mostrarAlEditar(Number(detalle.cantidad || 0) * Number(detalle.precio_unitario || 0)),
                                });
                            }}
                            onChange={(e) => {
                                const valor = e.target.value.replace(',', '.');
                                setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                                const cantidad = Number(detalle.cantidad || 0);
                                if (cantidad > 0 && (valor === '' || /^\d*\.?\d*$/.test(valor))) {
                                    onUpdateDetail(index, 'precio_unitario', (parseFloat(valor) || 0) / cantidad);
                                }
                            }}
                            onBlur={() => setEditingField(null)}
                            className="h-8 w-28 rounded-md border border-input bg-transparent px-2 font-mono text-xs font-semibold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                        />
                    </td>
                </>
            )}

            {/* Precio Venta - Con selector de precios para fraccionados */}
            {tipo === 'venta' && (
                <td className="font-small px-2 py-2 text-center text-xs">
                    {(() => {
                        const precios = detalle.producto?.precios || [];
                        // Unidades que son otro producto (conversión con producto destino, ej. paquete 2125 → unidad 209):
                        // sus precios se venden desde ese producto, así que no se ofrecen aquí
                        const unidadesConProductoPropio = new Set(
                            (productoInfo?.conversiones || [])
                                .filter((c: any) => c.producto_destino_id && c.activo !== false)
                                .map((c: any) => Number(c.unidad_destino_id)),
                        );
                        const preciosVenta = precios.filter((p) => {
                            const nombre = (p.nombre || '').toLowerCase();
                            return (
                                !nombre.includes('costo') &&
                                !nombre.includes('cost') &&
                                !(p.unidad_medida_id && unidadesConProductoPropio.has(Number(p.unidad_medida_id)))
                            );
                        });

                        // Servicio: la comisión se escribe directo en el precio (no depende de tipos de precio ni de stock)
                        if (esServicio) {
                            // Mismo patrón que el subtotal: mientras se escribe se muestra el texto tal cual (permite borrar y escribir de nuevo)
                            return (
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    disabled={readOnly}
                                    value={
                                        editingField?.index === index && editingField?.field === 'precio_servicio'
                                            ? editingField.value
                                            : (detalle.precio_unitario ?? '').toString()
                                    }
                                    placeholder="0.00"
                                    title="Monto de la comisión del servicio"
                                    onFocus={() => setEditingField({ index, field: 'precio_servicio', value: String(detalle.precio_unitario ?? '') })}
                                    onChange={(e) => {
                                        const valor = e.target.value.replace(',', '.');
                                        setEditingField({ index, field: 'precio_servicio', value: valor });
                                        if (valor === '' || /^\d*\.?\d*$/.test(valor)) {
                                            onUpdateDetail(index, 'precio_unitario', valor === '' ? 0 : parseFloat(valor) || 0);
                                        }
                                    }}
                                    onBlur={() => setEditingField(null)}
                                    className="h-8 w-28 rounded-md border border-input bg-transparent px-2 font-mono text-xs font-semibold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                                />
                            );
                        }

                        // ✅ Si solo hay un tipo de precio, mostrar solo lectura
                        if (preciosVenta.length <= 1) {
                            return <span className="font-semibold text-foreground">{formatearPrecioVenta(detalle.precio_unitario)}</span>;
                        }

                        // ✅ Si hay múltiples precios, mostrar selector
                        // Clave de la línea: linea_id (ventas, permite el mismo producto en dos líneas) o producto_id
                        const productoId = detalle.linea_id ?? detalle.producto_id;
                        const unidadActualDeVenta = detalle.unidad_venta_id || detalle.unidad_medida_id;

                        let valorInicial = '';
                        if (selectedTipoPrecio[productoId] !== undefined) {
                            const tipoPrecioSeleccionado = selectedTipoPrecio[productoId];
                            // ✅ FIJO: Parsear el valor guardado que puede ser "tipo_id_unidad_id"
                            const partesGuardadas = String(tipoPrecioSeleccionado).split('_');
                            const tipoPrecioIdGuardado = parseInt(partesGuardadas[0]);
                            const unidadIdGuardada = partesGuardadas[1] ? parseInt(partesGuardadas[1]) : null;

                            // ✅ Buscar el precio usando el tipo_precio_id y unidad guardados
                            const precioSeleccionado = preciosVenta.find(
                                (p: any) =>
                                    String(p.tipo_precio_id) === String(tipoPrecioIdGuardado) &&
                                    (unidadIdGuardada === null || Number(p.unidad_medida_id) === unidadIdGuardada),
                            );

                            if (precioSeleccionado?.unidad_medida_id) {
                                valorInicial = `${tipoPrecioIdGuardado}_${precioSeleccionado.unidad_medida_id}`;
                            } else {
                                valorInicial = String(tipoPrecioIdGuardado);
                            }
                        } else if (detalle.tipo_precio_id === null) {
                            valorInicial = 'otros';
                        } else if (detalle.tipo_precio_id) {
                            // Mismo formato que el value de las opciones: "tipo_unidad" si ese precio tiene unidad (también la base,
                            // ej. paquete "10_9"), si no "tipo". Antes la unidad base daba "10" y no coincidía con ninguna opción.
                            const precioDeLinea = preciosVenta.find(
                                (p: any) =>
                                    String(p.tipo_precio_id) === String(detalle.tipo_precio_id) &&
                                    Number(p.unidad_medida_id) === Number(unidadActualDeVenta),
                            );
                            const debeMostrarUnidad =
                                !!precioDeLinea?.unidad_medida_id || (unidadActualDeVenta && unidadActualDeVenta !== detalle.unidad_medida_id);
                            valorInicial = debeMostrarUnidad ? `${detalle.tipo_precio_id}_${unidadActualDeVenta}` : String(detalle.tipo_precio_id);
                        } else if (detalle.tipo_precio_id_recomendado) {
                            valorInicial = String(detalle.tipo_precio_id_recomendado);
                        } else if (default_tipo_precio_id) {
                            valorInicial = String(default_tipo_precio_id);
                        }

                        return (
                            <select
                                disabled={readOnly}
                                // ✅ FIJO (2026-09-09): Usar selectedTipoPrecio como fuente de verdad para sincronización inmediata
                                // Si está guardado en selectedTipoPrecio, usarlo directamente; sino usar valorInicial calculado
                                value={selectedTipoPrecio[productoId] !== undefined ? String(selectedTipoPrecio[productoId]) : valorInicial}
                                onChange={(e) => {
                                    const valorSeleccionado = e.target.value;
                                    console.log(`🔄 [ProductoTableRow onChange] Seleccionó precio:`, {
                                        producto_id: detalle.producto_id,
                                        valorSeleccionado,
                                        preciosDisponibles: preciosVenta.map((p) => ({
                                            id: p.id,
                                            tipo_precio_id: p.tipo_precio_id,
                                            unidad_medida_id: p.unidad_medida_id,
                                            precio: p.precio,
                                            nombre: p.nombre,
                                        })),
                                    });

                                    if (valorSeleccionado === 'otros') {
                                        if (onManualTipoPrecioChange) {
                                            onManualTipoPrecioChange(detalle.producto_id);
                                        }
                                        setSelectedTipoPrecio((prev) => ({
                                            ...prev,
                                            [productoId]: 'otros',
                                        }));
                                        onUpdateDetail(index, 'tipo_precio_id', null);
                                        onUpdateDetail(index, 'tipo_precio_nombre', null);
                                        return;
                                    }

                                    const partes = valorSeleccionado.split('_');
                                    const tipoPrecioIdSeleccionado = parseInt(partes[0]);
                                    const unidadMedidaIdSeleccionada = partes[1] ? parseInt(partes[1]) : null;

                                    // ✅ FIJO (2026-09-09): Cuando unidadMedidaIdSeleccionada es null, buscar ESPECÍFICAMENTE el precio sin unidad
                                    const precioSeleccionado = preciosVenta.find(
                                        (p) =>
                                            String(p.tipo_precio_id) === String(tipoPrecioIdSeleccionado) &&
                                            (unidadMedidaIdSeleccionada === null
                                                ? p.unidad_medida_id === null // Si buscamos sin unidad, debe ser ESPECÍFICAMENTE sin unidad
                                                : Number(p.unidad_medida_id) === unidadMedidaIdSeleccionada),
                                    );

                                    console.log(`🔍 [ProductoTableRow] Búsqueda de precio:`, {
                                        tipoPrecioIdSeleccionado,
                                        unidadMedidaIdSeleccionada,
                                        precioEncontrado: precioSeleccionado
                                            ? {
                                                  id: precioSeleccionado.id,
                                                  tipo_precio_id: precioSeleccionado.tipo_precio_id,
                                                  unidad_medida_id: precioSeleccionado.unidad_medida_id,
                                                  precio: precioSeleccionado.precio,
                                              }
                                            : 'NO ENCONTRADO',
                                    });

                                    if (precioSeleccionado) {
                                        if (onManualTipoPrecioChange) {
                                            onManualTipoPrecioChange(detalle.producto_id);
                                        }
                                        setSelectedTipoPrecio((prev) => ({
                                            ...prev,
                                            [productoId]: valorSeleccionado,
                                        }));
                                        setEditingField(null);

                                        const unidadNueva = precioSeleccionado.unidad_medida_id || detalle.unidad_medida_id;
                                        const precioNuevo = precioSeleccionado.precio || 0;
                                        let unidadNombreNueva = productoInfo?.unidad?.nombre || 'Unidad';
                                        if (unidadNueva && unidadNueva !== detalle.unidad_medida_id) {
                                            const conversionNueva = productoInfo?.conversiones?.find((c: any) => c.unidad_destino_id === unidadNueva);
                                            if (conversionNueva?.nombre_cuando_se_vende_como) {
                                                unidadNombreNueva = conversionNueva.nombre_cuando_se_vende_como;
                                            } else if (conversionNueva?.unidad_destino?.nombre) {
                                                unidadNombreNueva = conversionNueva.unidad_destino.nombre;
                                            }
                                        }

                                        // ✅ Actualizar TODOS los campos en UNA sola llamada para evitar problema de closure
                                        if (onUpdateDetailMultiple) {
                                            onUpdateDetailMultiple(index, {
                                                tipo_precio_id: precioSeleccionado.tipo_precio_id,
                                                tipo_precio_nombre: precioSeleccionado.nombre || '',
                                                precio_unitario: precioNuevo,
                                                unidad_venta_id: unidadNueva,
                                                unidad_medida_nombre: unidadNombreNueva,
                                            });
                                        } else {
                                            // Fallback si no hay onUpdateDetailMultiple
                                            onUpdateDetail(index, 'tipo_precio_id', precioSeleccionado.tipo_precio_id);
                                            onUpdateDetail(index, 'tipo_precio_nombre', precioSeleccionado.nombre || '');
                                            onUpdateDetail(index, 'precio_unitario', precioNuevo);
                                            onUpdateDetail(index, 'unidad_venta_id', unidadNueva);
                                            onUpdateDetail(index, 'unidad_medida_nombre', unidadNombreNueva);
                                        }
                                    }
                                }}
                                className="h-7 w-full rounded-md border border-input bg-transparent px-1.5 text-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                            >
                                {!valorInicial && <option value="">Seleccionar precio</option>}
                                {preciosVenta.map((precio) => {
                                    const precioFormato = (precio.precio || 0).toLocaleString('es-BO', {
                                        style: 'currency',
                                        currency: 'BOB',
                                        minimumFractionDigits: precio.precio % 1 === 0 ? 0 : 2,
                                        maximumFractionDigits: 6,
                                    });

                                    let unidadNombre = 'Unidad';
                                    if (precio.unidad_medida_id) {
                                        const conversion = productoInfo?.conversiones?.find(
                                            (c: any) => c.unidad_destino_id === precio.unidad_medida_id,
                                        );
                                        if (conversion?.unidad_destino_nombre) {
                                            unidadNombre = conversion.unidad_destino_nombre;
                                        } else {
                                            unidadNombre = productoInfo?.unidad?.nombre || 'Unidad';
                                        }
                                    } else {
                                        unidadNombre = productoInfo?.unidad?.nombre || 'Unidad Base';
                                    }

                                    const nombreConUnidad = detalle.es_fraccionado
                                        ? `${precio.nombre || `Tipo ${precio.tipo_precio_id}`} - ${unidadNombre}`
                                        : precio.nombre || `Tipo ${precio.tipo_precio_id}`;

                                    const optionValue = precio.unidad_medida_id
                                        ? `${precio.tipo_precio_id}_${precio.unidad_medida_id}`
                                        : String(precio.tipo_precio_id);

                                    return (
                                        <option className="text-xs" key={precio.id || optionValue} value={optionValue}>
                                            {nombreConUnidad} - {precioFormato}
                                        </option>
                                    );
                                })}
                                <option value="otros" className="text-xs">
                                    ➕ OTROS (Precio Personalizado)
                                </option>
                            </select>
                        );
                    })()}
                    {/* El almacén de la línea lo decide el tipo de precio (ej. FRIO → almacén FRIO); se ve en "Quedan X en ..." */}
                </td>
            )}
            {/* Descuento de la línea, en monto (Bs). El costo del producto se calcula ya con este descuento */}
            {tipo === 'compra' && (
                <td className="bg-violet-500/5 px-2 py-2 text-center">
                    {(() => {
                        const importe = Number(detalle.cantidad || 0) * Number(detalle.precio_unitario || 0);
                        const descuento = Number(detalle.descuento || 0);
                        const excede = descuento > importe + 0.0001;
                        return (
                            <>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    disabled={readOnly}
                                    value={
                                        editingField?.index === index && editingField?.field === 'descuento'
                                            ? editingField.value
                                            : descuento === 0
                                              ? ''
                                              : mostrarDosDecimales(descuento)
                                    }
                                    placeholder="0"
                                    title="Descuento de toda la línea, en monto"
                                    onFocus={() => {
                                        setEditingField({ index, field: 'descuento', value: descuento === 0 ? '' : mostrarAlEditar(descuento) });
                                    }}
                                    onChange={(e) => {
                                        const valor = e.target.value.replace(',', '.');
                                        setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                                        if (valor === '' || /^\d*\.?\d*$/.test(valor)) {
                                            onUpdateDetail(index, 'descuento', valor === '' ? 0 : parseFloat(valor) || 0);
                                        }
                                    }}
                                    onBlur={() => setEditingField(null)}
                                    className={`h-8 w-24 rounded-md border bg-transparent px-2 font-mono text-xs font-semibold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 ${
                                        excede
                                            ? 'border-red-500 bg-red-50 dark:border-red-600 dark:bg-red-900/20'
                                            : descuento > 0
                                              ? 'border-green-400 bg-green-50 dark:border-green-600 dark:bg-green-900/20'
                                              : 'border-input'
                                    }`}
                                />
                                {excede && (
                                    <div className="mt-0.5 text-xs font-semibold text-red-600 dark:text-red-400">
                                        Supera {formatCurrency(importe)}
                                    </div>
                                )}
                            </>
                        );
                    })()}
                </td>
            )}
            {/* Subtotal ("Total a cobrar" en compras, ya con descuento): en compras es editable y completa el precio unitario */}
            <td className="items-left px-2 py-2">
                {tipo === 'compra' ? (
                    <Tooltip>
                        {/* El trigger es un span para que el tooltip funcione aunque el input esté deshabilitado */}
                        <TooltipTrigger asChild>
                            <span className="inline-block">
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    disabled={readOnly}
                                    value={
                                        editingField?.index === index && editingField?.field === 'subtotal'
                                            ? editingField.value
                                            : mostrarDosDecimales(detalle.subtotal)
                                    }
                                    placeholder="0.00"
                                    onFocus={() => {
                                        setEditingField({ index, field: 'subtotal', value: mostrarAlEditar(detalle.subtotal) });
                                    }}
                                    onChange={(e) => {
                                        const valor = e.target.value.replace(',', '.');
                                        setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                                        if (valor === '' || /^\d*\.?\d*$/.test(valor)) {
                                            onUpdateDetail(index, 'subtotal', valor === '' ? 0 : parseFloat(valor) || 0);
                                        }
                                    }}
                                    onBlur={() => setEditingField(null)}
                                    className="h-8 w-28 rounded-md border border-input bg-transparent px-2 font-mono text-xs font-bold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                                />
                            </span>
                        </TooltipTrigger>
                        {/* Precio de costo ya registrado en precios_producto */}
                        <TooltipContent side="top">
                            {precioCosto > 0 ? (
                                <div className="space-y-0.5">
                                    <div className="font-semibold">Costo registrado</div>
                                    <div>
                                        {formatCurrencyMinimalDecimals(precioCosto)} c/u
                                        {Number(detalle.cantidad) > 0 && (
                                            <> · {formatCurrencyMinimalDecimals(precioCosto * Number(detalle.cantidad))} total</>
                                        )}
                                    </div>
                                    <div className="opacity-75">Ingrese el total a cobrar para calcular el precio unitario</div>
                                </div>
                            ) : (
                                <div className="space-y-0.5">
                                    <div className="font-semibold">Sin precio registrado</div>
                                    <div className="opacity-75">Ingrese el total a cobrar para calcular el precio unitario</div>
                                </div>
                            )}
                        </TooltipContent>
                    </Tooltip>
                ) : subtotalEditable && tipo === 'venta' && !esServicio ? (
                    <input
                        type="text"
                        inputMode="decimal"
                        disabled={readOnly}
                        value={
                            editingField?.index === index && editingField?.field === 'subtotal'
                                ? editingField.value
                                : mostrarDosDecimales(detalle.subtotal)
                        }
                        placeholder="0.00"
                        title="Escriba el monto y la cantidad se calcula sola"
                        onFocus={() => {
                            setValidacionError(null);
                            setEditingField({ index, field: 'subtotal', value: mostrarAlEditar(detalle.subtotal) });
                        }}
                        onChange={(e) => {
                            const valor = e.target.value.replace(',', '.');
                            setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                            if (valor === '' || /^\d*\.?\d*$/.test(valor)) {
                                aplicarSubtotalVenta(parseFloat(valor) || 0);
                            }
                        }}
                        // El aviso se mantiene al salir: explica por qué el campo volvió al valor anterior
                        onBlur={() => setEditingField(null)}
                        className="h-8 w-28 rounded-md border border-input bg-transparent px-2 font-mono text-xs font-bold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                    />
                ) : (
                    <span className="text-sm font-semibold text-foreground">{formatCurrencyMinimalDecimals(detalle.subtotal)}</span>
                )}
            </td>

            {tipo === 'compra' && (
                <>
                    {/* Lote */}
                    <td className="bg-amber-500/5 px-2 py-2">
                        <input
                            type="text"
                            disabled={readOnly}
                            value={detalle.lote || ''}
                            placeholder="LOT-001"
                            onChange={(e) => {
                                onUpdateDetail(index, 'lote', e.target.value);
                            }}
                            className="h-8 w-28 rounded-md border border-input bg-transparent px-2 text-xs font-semibold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                        />
                    </td>

                    {/* Fecha Vencimiento */}
                    <td className="bg-amber-500/5 px-2 py-2">
                        <input
                            type="date"
                            disabled={readOnly}
                            value={normalizeDateForInput(detalle.fecha_vencimiento)}
                            onChange={(e) => {
                                onUpdateDetail(index, 'fecha_vencimiento', e.target.value);
                            }}
                            className="h-8 w-32 rounded-md border border-input bg-transparent px-2 text-xs font-semibold tabular-nums focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                        />
                    </td>
                </>
            )}

            {/* Compras: por cada tipo de precio de venta, 3 columnas: precio (nuevo y debajo el registrado), % ganancia y ganancia Bs.
                La ganancia se aplica sobre el nuevo costo (neto del descuento de la línea) */}
            {tipo === 'compra' &&
                tiposPrecioVenta.map((tp) => {
                    // Sin precio registrado en esta unidad (o en 0): se puede cargar y se crea/actualiza al aprobar la compra
                    const precioReg = preciosVentaPorTipo[tp.tipo_precio_id];
                    const sinPrecio = !precioReg || precioReg.precio <= 0;

                    const clave = String(tp.tipo_precio_id);
                    const costoNuevo = costoNeto;
                    const porcentajeReg = !sinPrecio && precioCosto > 0 ? ((precioReg.precio - precioCosto) / precioCosto) * 100 : null;
                    const montoReg = !sinPrecio && precioCosto > 0 ? precioReg.precio - precioCosto : null;
                    const editado = detalle.precios_nuevos?.[clave];

                    // Lo editado manda: precio directo, ganancia en Bs (precio = costo + monto) o % (precio = costo × (1 + %)).
                    // Sin editar, se sugiere con el % registrado (o el % por defecto del tipo si no tiene precio)
                    const porcentajeSugerido = porcentajeReg ?? (sinPrecio && tp.porcentaje_ganancia ? Number(tp.porcentaje_ganancia) : null);
                    let porcentaje: number | null = porcentajeSugerido;
                    let monto: number | null = porcentajeSugerido != null ? (costoNuevo * porcentajeSugerido) / 100 : null;
                    if (editado?.precio != null) {
                        monto = editado.precio - costoNuevo;
                        porcentaje = costoNuevo > 0 ? (monto / costoNuevo) * 100 : null;
                    } else if (editado?.monto != null) {
                        monto = editado.monto;
                        porcentaje = costoNuevo > 0 ? (editado.monto / costoNuevo) * 100 : null;
                    } else if (editado?.porcentaje != null) {
                        porcentaje = editado.porcentaje;
                        monto = (costoNuevo * editado.porcentaje) / 100;
                    }
                    const precioNuevo =
                        editado?.precio != null
                            ? editado.precio
                            : monto != null && costoNuevo > 0
                              ? Math.round((costoNuevo + monto) * 100) / 100
                              : null;

                    const actualizarGanancia = (tipoGanancia: 'precio' | 'porcentaje' | 'monto', valor: string) => {
                        const nuevos = { ...(detalle.precios_nuevos || {}) };
                        if (valor === '' || valor === '-') {
                            delete nuevos[clave];
                        } else {
                            nuevos[clave] = { precio_id: precioReg?.id ?? null, [tipoGanancia]: parseFloat(valor) || 0 };
                        }
                        onUpdateDetail(index, 'precios_nuevos', Object.keys(nuevos).length > 0 ? nuevos : undefined);
                    };

                    // Inputs de precio, % y ganancia Bs, precargados con el valor vigente: el editado, el derivado de otro, o el sugerido
                    // con el % registrado. Solo se guarda si se editó (borde azul); borrar el valor vuelve a la sugerencia
                    const inputGanancia = (tipoGanancia: 'precio' | 'porcentaje' | 'monto', valor: number | null, sufijo: string, titulo: string) => {
                        const campo = `precio_venta_${tipoGanancia}_${tp.tipo_precio_id}`;
                        const valorMostrado = valor != null ? mostrarDecimales(valor.toFixed(2)) : '';
                        return (
                            <div className="flex items-center gap-1">
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    disabled={readOnly}
                                    value={editingField?.index === index && editingField?.field === campo ? editingField.value : valorMostrado}
                                    placeholder={sufijo}
                                    title={titulo}
                                    onFocus={() => setEditingField({ index, field: campo, value: valorMostrado })}
                                    onChange={(e) => {
                                        const valor = e.target.value.replace(',', '.');
                                        setEditingField((prev) => (prev && prev.index === index ? { ...prev, value: valor } : prev));
                                        if (/^-?\d*\.?\d*$/.test(valor)) {
                                            actualizarGanancia(tipoGanancia, valor);
                                        }
                                    }}
                                    onBlur={() => setEditingField(null)}
                                    className={`${tipoGanancia === 'precio' ? 'w-20' : 'w-16'} h-7 rounded-md border bg-transparent px-2 text-right font-mono text-xs font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 ${
                                        editado ? 'border-foreground/40 bg-muted/60' : 'border-input'
                                    }`}
                                />
                                <span className="text-xs text-muted-foreground">{sufijo}</span>
                            </div>
                        );
                    };

                    return (
                        <Fragment key={tp.tipo_precio_id}>
                            {/* Precio de venta: nuevo (editable; al editarlo se recalcula la ganancia) y debajo el registrado */}
                            <td className="bg-cyan-500/5 px-2 py-2 whitespace-nowrap">
                                {inputGanancia(
                                    'precio',
                                    precioNuevo,
                                    'Bs',
                                    editado
                                        ? 'Nuevo precio de venta: se aplicará al aprobar la compra'
                                        : sinPrecio
                                          ? `Sin ${tp.nombre} en esta unidad: escriba el precio, % o ganancia y se registrará al aprobar la compra`
                                          : 'Sugerido con la ganancia registrada. No se guarda si no lo edita (ni la ganancia)',
                                )}
                                {sinPrecio ? (
                                    <div
                                        className="mt-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
                                        title="El producto no tiene este precio en la unidad de la compra (o está en 0). Se registrará al aprobar"
                                    >
                                        Sin precio
                                    </div>
                                ) : (
                                    <div className="mt-0.5 text-xs text-muted-foreground" title="Precio registrado actualmente">
                                        Reg. <span className="font-mono font-semibold">{formatCurrencyMinimalDecimals(precioReg.precio)}</span>
                                    </div>
                                )}
                            </td>
                            {/* % de ganancia (al editarlo se recalcula la ganancia en Bs) */}
                            <td className="bg-cyan-500/5 px-2 py-2 whitespace-nowrap">
                                {inputGanancia(
                                    'porcentaje',
                                    porcentaje,
                                    '%',
                                    `% de ganancia sobre el precio de compra${porcentajeReg != null ? ` (registrado: ${mostrarDecimales(porcentajeReg.toFixed(2))}%)` : ''}. Borrar = no cambiar este precio`,
                                )}
                            </td>
                            {/* Ganancia en Bs (precio = compra + ganancia; al editarla se recalcula el %) */}
                            <td className="bg-cyan-500/5 px-2 py-2 whitespace-nowrap">
                                {inputGanancia(
                                    'monto',
                                    monto,
                                    'Bs',
                                    `Ganancia en Bs sobre el precio de compra${montoReg != null ? ` (registrada: ${mostrarDecimales(montoReg.toFixed(2))} Bs)` : ''}. Borrar = no cambiar este precio`,
                                )}
                            </td>
                        </Fragment>
                    );
                })}

            {/* Categoría */}
            {/* <td className="items-start px-2 py-2 text-center">
                <span className="font-small text-xs text-foreground/80">
                    {typeof productoInfo?.categoria === 'string' ? productoInfo.categoria : productoInfo?.categoria?.nombre || '-'}
                </span>
            </td> */}

            {/* Marca */}
            {/* <td className="items-left px-2 py-2">
                <span className="font-small text-xs text-foreground/80 uppercase">
                    {typeof productoInfo?.marca === 'string' ? productoInfo.marca : productoInfo?.marca?.nombre || '-'}
                </span>
            </td> */}

            {/* Acciones */}
            <td className="items-start px-2 py-2 text-center">
                <div className="flex items-center justify-center gap-1">
                    {/* Botón expandir/contraer combo */}
                    {detalle.producto && (detalle.producto as any).es_combo && (
                        <button
                            type="button"
                            tabIndex={-1}
                            onClick={() =>
                                setExpandedCombos((prev) => ({
                                    ...prev,
                                    [index]: !prev[index],
                                }))
                            }
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            title={expandedCombos[index] ? 'Ocultar componentes' : 'Mostrar componentes'}
                        >
                            <svg
                                className={`h-4 w-4 transition-transform ${expandedCombos[index] ? 'rotate-180' : ''}`}
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                            </svg>
                        </button>
                    )}

                    {/* Botón modal cascada para compras */}
                    {tipo === 'compra' && tieneDiferencia && (
                        <button
                            type="button"
                            disabled={readOnly}
                            tabIndex={-1}
                            onClick={() => onAbrirModalCascada(index, detalle)}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            title="Editar cascada de precios"
                        >
                            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                />
                            </svg>
                        </button>
                    )}

                    {/* Otra línea del mismo producto (ej. 2 fríos y 1 natural: cada línea con su precio y almacén) */}
                    {tipo === 'venta' && onDuplicarLinea && !esCombo && (
                        <button
                            type="button"
                            disabled={readOnly}
                            tabIndex={-1}
                            onClick={() => onDuplicarLinea(index)}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            title="Agregar otra línea de este producto (ej. para venderlo frío)"
                        >
                            <CopyPlus className="h-4 w-4" />
                        </button>
                    )}

                    {/* Botón eliminar */}
                    <button
                        type="button"
                        disabled={readOnly}
                        tabIndex={-1}
                        onClick={() => onRemoveDetail(index)}
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        title="Eliminar producto"
                        aria-label="Eliminar producto"
                    >
                        <Trash2 className="h-4 w-4" />
                    </button>
                </div>
            </td>
        </tr>
    );

    // Si es combo expandido, incluir las filas del combo
    if (esCombo && expandedCombos[index]) {
        return (
            <Fragment key={`combo-${index}`}>
                {content}
                <ComboExpandedRows
                    detalle={detalle}
                    index={index}
                    tipo={tipo}
                    readOnly={readOnly}
                    comboItemsMap={comboItemsMap}
                    totalColumnas={totalColumnas}
                    setComboItemsMap={setComboItemsMap}
                    onComboItemsChange={onComboItemsChange}
                />
            </Fragment>
        );
    }

    return content;
}
