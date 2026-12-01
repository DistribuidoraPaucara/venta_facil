/**
 * Componente: Stock por Almacén y Productos Más Movidos
 * Mejorado con soporte para productos fraccionados
 *
 * Renderiza tabla de stock_productos y productos con mayor movimiento
 * Con visualización expandible de conversiones para productos fraccionados
 */

import { useState, useMemo, useEffect } from 'react';
import React from 'react';
import type { StockPorAlmacen, ProductoMasMovido } from '@/domain/entities/dashboard-inventario';
import FiltrosStock, { type FiltrosState, RANGOS_STOCK } from './FiltrosStock';
import { ImprimirStockButton } from '../impresion/ImprimirStockButton';

interface StockYProductosProps {
    almacenes: Array<{ id: number; nombre: string }>; // Almacenes de la empresa (para el filtro)
    productosMasMovidos: ProductoMasMovido[];
}

export default function StockYProductos({
    almacenes,
    productosMasMovidos,
}: StockYProductosProps) {

    const [filtros, setFiltros] = useState<FiltrosState>({
        busqueda: '',
        almacenId: '',
        rangoStock: 'todos',
        ordenamiento: 'producto',  // ✅ CHANGED (2026-02-11): Ordenar alfabético por nombre de producto
    });

    // Estado para datos filtrados del backend
    // El listado se carga solo vía API paginada (el dashboard ya no envía el inventario completo)
    const [stockFiltradoApi, setStockFiltradoApi] = useState<StockPorAlmacen[]>([]);
    const [cargando, setCargando] = useState(true);

    // ✅ NUEVO (2026-09-09): Estado de paginación
    const [paginacion, setPaginacion] = useState({
        current_page: 1,
        per_page: 20,
        total: 0,
        last_page: 1,
        from: 0,
        to: 0,
    });

    // Estado para filas expandidas (mostrar conversiones)
    const [expandedRows, setExpandedRows] = useState<Set<number | string>>(new Set());

    // Estado para diálogo de confirmación de eliminación
    const [loteParaEliminar, setLoteParaEliminar] = useState<{
        stockProductoId: number;
        lote: string;
        producteName: string;
    } | null>(null);
    const [eliminando, setEliminando] = useState(false);

    // Columnas Disponible/Reservado inician ocultas
    const [mostrarDisponibleReservado, setMostrarDisponibleReservado] = useState(false);
    // Columnas: expandir, ID, Producto, Unidades, SKU, Almacenes, Stock, [Disponible, Reservado], Lote, Vencimiento
    const totalColumnas = mostrarDisponibleReservado ? 11 : 9;

    // Clic en la fila: abrir productos/{producto}/edit en otra pestaña
    // (ignora clics en botones/enlaces/inputs, p. ej. el botón de expandir, y cuando se selecciona texto)
    const abrirEdicionProducto = (e: React.MouseEvent, productoId: number) => {
        if ((e.target as HTMLElement).closest('button, a, input, select, label')) return;
        if (window.getSelection()?.toString()) return;
        window.open(`/productos/${productoId}/edit`, '_blank', 'noopener,noreferrer');
    };


    // ✅ NUEVO (2026-09-09): Reset paginación cuando cambien filtros
    useEffect(() => {
        setPaginacion((prev) => ({
            ...prev,
            current_page: 1,
        }));
    }, [filtros]);

    // Llamar al API cuando cambien los filtros o paginación
    useEffect(() => {
        const obtenerStockFiltrado = async () => {
            try {
                setCargando(true);

                const params = new URLSearchParams();
                if (filtros.busqueda) params.append('busqueda', filtros.busqueda);
                if (filtros.almacenId) params.append('almacen_id', filtros.almacenId);
                params.append('rango_stock', filtros.rangoStock);
                params.append('ordenamiento', filtros.ordenamiento);
                if (filtros.soloConStock) params.append('solo_con_stock', 'true');
                params.append('agrupar', 'producto'); // Una fila por producto con el stock de cada almacén
                // ✅ NUEVO (2026-09-09): Agregar parámetros de paginación
                params.append('page', paginacion.current_page.toString());
                params.append('per_page', paginacion.per_page.toString());

                const response = await fetch(`/api/inventario/stock-filtrado?${params.toString()}`);

                if (!response.ok) {
                    throw new Error(`Error ${response.status}: ${response.statusText}`);
                }

                const json = await response.json();

                if (json.success) {
                    setStockFiltradoApi(json.data);
                    // ✅ NUEVO (2026-09-09): Actualizar metadatos de paginación
                    setPaginacion({
                        current_page: json.current_page || 1,
                        per_page: json.per_page || 50,
                        total: json.total || 0,
                        last_page: json.last_page || 1,
                        from: json.from || 0,
                        to: json.to || 0,
                    });
                } else {
                    console.error('Error en respuesta API:', json.message);
                    setStockFiltradoApi([]);
                }
            } catch (error) {
                console.error('Error al obtener stock filtrado:', error);
                setStockFiltradoApi([]);
            } finally {
                setCargando(false);
            }
        };

        // Ejecutar inmediatamente (sin debounce) ya que la búsqueda requiere Enter o Botón
        obtenerStockFiltrado();
    }, [filtros, paginacion.current_page, paginacion.per_page]);

    // Alias para mantener el nombre stockFiltrado en el resto del código
    const stockFiltrado = stockFiltradoApi;

    // La impresión sigue usando filas producto+almacén: se "desagrupa" cada producto
    const filasParaImprimir = useMemo(
        () => stockFiltrado.flatMap((p) => p.almacenes ?? [p]),
        [stockFiltrado],
    );

    // Función para obtener el token CSRF
    const getCsrfToken = () => {
        const token = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content');
        return token || '';
    };

    // Función para eliminar un lote (stock_producto)
    const eliminarLote = async (stockProductoId: number) => {
        try {
            setEliminando(true);
            const response = await fetch(`/api/stock/productos/${stockProductoId}`, {
                method: 'DELETE',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': getCsrfToken(),
                },
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.message || `Error ${response.status}`);
            }

            // Recargar datos después de eliminar
            const params = new URLSearchParams();
            if (filtros.busqueda) params.append('busqueda', filtros.busqueda);
            if (filtros.almacenId) params.append('almacen_id', filtros.almacenId);
            params.append('rango_stock', filtros.rangoStock);
            params.append('ordenamiento', filtros.ordenamiento);
            if (filtros.soloConStock) params.append('solo_con_stock', 'true');
            params.append('agrupar', 'producto');
            params.append('page', paginacion.current_page.toString());
            params.append('per_page', paginacion.per_page.toString());

            const reloadResponse = await fetch(`/api/inventario/stock-filtrado?${params.toString()}`);
            if (reloadResponse.ok) {
                const json = await reloadResponse.json();
                if (json.success) {
                    setStockFiltradoApi(json.data);
                }
            }

            // Mostrar mensaje de éxito
            const evento = new CustomEvent('notification', {
                detail: {
                    type: 'success',
                    message: `Lote "${loteParaEliminar?.lote}" eliminado correctamente`,
                },
            });
            window.dispatchEvent(evento);
        } catch (error) {
            console.error('Error eliminando lote:', error);
            const evento = new CustomEvent('notification', {
                detail: {
                    type: 'error',
                    message: error instanceof Error ? error.message : 'Error al eliminar lote',
                },
            });
            window.dispatchEvent(evento);
        } finally {
            setEliminando(false);
            setLoteParaEliminar(null);
        }
    };

    // Toggle para expandir/colapsar filas
    const toggleRow = (stockIdOrKey: number | string) => {
        const newExpanded = new Set(expandedRows);
        if (newExpanded.has(stockIdOrKey)) {
            newExpanded.delete(stockIdOrKey);
        } else {
            newExpanded.add(stockIdOrKey);
        }
        setExpandedRows(newExpanded);
    };

    // Función helper para formatear cantidades con 2 decimales
    const formatCantidad = (valor: number | string): string => {
        const num = typeof valor === 'string' ? parseFloat(valor) : valor;
        return isNaN(num) ? '0.00' : num.toFixed(2);
    };

    return (
        <div className="flex flex-col gap-3">
            {/* Filtros */}
            <FiltrosStock almacenes={almacenes} onFiltrosChange={setFiltros} />

            {/* Tabla de Stock por Producto y Almacén */}
            <div className="rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-2 py-1 dark:border-slate-800">
                    <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Stock de Productos por Almacén
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Inventario detallado con soporte para productos fraccionados
                        </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                        <p className="text-xs font-medium tabular-nums text-slate-700 dark:text-slate-300">
                            {/* ✅ NUEVO (2026-09-09): Mostrar información de paginación */}
                            {paginacion.total > 0 ? `${paginacion.from} - ${paginacion.to} de ${paginacion.total}` : '0 registros'}
                        </p>
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 select-none">
                            <input
                                type="checkbox"
                                className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600"
                                    checked={mostrarDisponibleReservado}
                                    onChange={(e) => setMostrarDisponibleReservado(e.target.checked)}
                                />
                                Mostrar disponible / reservado
                            </label>
                            <ImprimirStockButton
                                stock={filasParaImprimir}
                                almacenFiltro={
                                    filtros.almacenId
                                        ? almacenes.find((a) => a.id === parseInt(filtros.almacenId))?.nombre
                                        : undefined
                                }
                                busquedaFiltro={filtros.busqueda || undefined}
                                rangoStockFiltro={filtros.rangoStock !== 'todos' ? filtros.rangoStock : undefined}
                                ordenamientoFiltro={filtros.ordenamiento}
                                soloConStockFiltro={filtros.soloConStock}
                                filtrosCompletos={filtros}
                            />
                    </div>
                </div>
                {cargando ? (
                    <div className="p-8 text-center">
                        <div className="flex justify-center items-center gap-2">
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-slate-200 border-t-blue-600 dark:border-slate-700 dark:border-t-blue-400"></div>
                            <p className="text-slate-500 dark:text-slate-400 text-xs">
                                Filtrando datos...
                            </p>
                        </div>
                    </div>
                ) : stockFiltrado.length === 0 ? (
                    <div className="p-8 text-center">
                        <p className="text-slate-500 dark:text-slate-400 text-xs">
                            No hay registros que coincidan con los filtros seleccionados
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse">
                            <thead className="bg-slate-50 dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800">
                                <tr>
                                    <th className="px-1 py-1 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap w-12">
                                        {/* Columna para expandir */}
                                    </th>
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        ID
                                    </th>
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Producto
                                    </th>
                                    {/* unidades */}
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Unidades
                                    </th>
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        SKU
                                    </th>
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Almacenes
                                    </th>
                                    <th className="px-2 py-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Stock total
                                    </th>
                                    {mostrarDisponibleReservado && (
                                        <>
                                            <th className="px-2 py-1.5 text-right text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                                Disponible
                                            </th>
                                            <th className="px-2 py-1.5 text-right text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                                Reservado
                                            </th>
                                        </>
                                    )}
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Lote
                                    </th>
                                    <th className="px-2 py-1.5 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Vencimiento
                                    </th>
                                    {/* <th className="px-6 py-3 text-right text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Valor Total
                                    </th> */}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {stockFiltrado.map((stock) => {
                                    // Clave única por producto + almacén
                                    const uniqueKey = `${stock.producto_id}-${stock.almacen_id}`;
                                    const cantidadTotal = parseFloat(String(stock.cantidad || 0));
                                    const cantidadDisponible = parseFloat(String(stock.cantidad_disponible || 0));
                                    const cantidadReservada = parseFloat(String(stock.cantidad_reservada || 0));
                                    const precioVenta = parseFloat(String(stock.precio_venta || 0));
                                    const valorTotal = cantidadTotal * precioVenta;
                                    const isExpanded = expandedRows.has(uniqueKey);

                                    // Lotes reales (con ID de stock_productos), ordenados por almacén.
                                    // Los productos sin stock traen lotes "virtuales" sin ID que no se muestran.
                                    const lotesReales = (stock.detalles_lotes ?? [])
                                        .filter((l) => typeof l.id === 'number' && l.id > 0)
                                        .sort((a, b) => (a.almacen_nombre ?? '').localeCompare(b.almacen_nombre ?? ''));
                                    const tieneLotes = lotesReales.length > 0;
                                    const tieneMultiplesLotes = lotesReales.length > 1;
                                    const stockIds = lotesReales.map((l) => l.id);

                                    // Stock por almacén (respuesta agrupada); si no viene agrupada, la propia fila
                                    const almacenesFila = stock.almacenes ?? [stock];
                                    const almacenesConStock = almacenesFila.filter((a) => parseFloat(String(a.cantidad || 0)) > 0);

                                    // Conversiones del primer detalle (para compatibilidad)
                                    const primeraConversion = stock.detalles_lotes?.[0]?.conversiones || [];
                                    const hasFractionedInfo = stock.es_fraccionado && primeraConversion.length > 0;

                                    return (
                                        <React.Fragment key={uniqueKey}>
                                            {/* Fila principal */}
                                            <tr
                                                className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer text-[13px]"
                                                title="Abrir edición del producto en otra pestaña"
                                                onClick={(e) => abrirEdicionProducto(e, stock.producto_id)}
                                            >
                                                <td className="px-1 py-1 whitespace-nowrap text-left">
                                                    {(hasFractionedInfo || tieneMultiplesLotes) && (
                                                        <button
                                                            onClick={() => toggleRow(uniqueKey)}
                                                            className="inline-flex items-center justify-center w-6 h-6 rounded hover:bg-slate-300 dark:hover:bg-slate-600 transition text-slate-600 dark:text-slate-400"
                                                            title={isExpanded ? 'Colapsar' : 'Expandir detalles'}
                                                        >
                                                            <svg
                                                                className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-90' : ''
                                                                    }`}
                                                                fill="none"
                                                                stroke="currentColor"
                                                                viewBox="0 0 24 24"
                                                            >
                                                                <path
                                                                    strokeLinecap="round"
                                                                    strokeLinejoin="round"
                                                                    strokeWidth={2}
                                                                    d="M9 5l7 7-7 7"
                                                                />
                                                            </svg>
                                                        </button>
                                                    )}
                                                </td>
                                                <td className="px-1 py-1 whitespace-nowrap text-sm text-slate-900 dark:text-slate-100 font-medium text-left">
                                                    {/* IDs de stock_productos (uno por lote) */}
                                                    {stockIds.length === 0 ? (
                                                        <span className="text-slate-400">-</span>
                                                    ) : (
                                                        <span title={`stock_productos: ${stockIds.map((id) => `#${id}`).join(', ')}`}>
                                                            {stockIds.slice(0, 2).map((id) => `#${id}`).join(', ')}
                                                            {stockIds.length > 2 && (
                                                                <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">
                                                                    +{stockIds.length - 2}
                                                                </span>
                                                            )}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-1 py-1 whitespace-nowrap">
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-2">
                                                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                                                {stock.producto_nombre}
                                                                <br />
                                                                {stock.es_fraccionado && (
                                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300 border border-purple-300 dark:border-purple-700">
                                                                        Fraccionado
                                                                    </span>
                                                                )}
                                                            </p>

                                                        </div>
                                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                                            {stock.producto_codigo_barra && (
                                                                <>#{stock.producto_codigo_barra}</>
                                                            )}
                                                        </p>
                                                        {/* {stock.producto_sku && (
                                                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                                                sku: {stock.producto_sku}
                                                            </p>
                                                        )} */}

                                                    </div>
                                                </td>
                                                {/* unidades */}
                                                <td className="text-left px-2 py-1.5 whitespace-nowrap">
                                                    <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                                                        {stock.unidad_medida_nombre}
                                                    </span>
                                                </td>
                                                <td className="px-2 py-1.5 whitespace-nowrap">
                                                    <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300">
                                                        {stock.producto_sku || '-'}
                                                    </span>
                                                </td>
                                                <td className="px-2 py-1.5">
                                                    {/* Stock en cada almacén; los almacenes en 0 no se listan */}
                                                    {almacenesConStock.length === 0 ? (
                                                        <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                                                            Sin stock
                                                        </span>
                                                    ) : (
                                                        <div className="flex flex-wrap gap-1">
                                                            {almacenesConStock.map((a) => (
                                                                <span
                                                                    key={a.almacen_id}
                                                                    className="inline-flex items-center gap-1 whitespace-nowrap px-1.5 py-px rounded text-[11px] font-medium bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300"
                                                                >
                                                                    {a.almacen_nombre}:
                                                                    <b className="text-blue-700 dark:text-blue-300">{formatCantidad(a.cantidad)}</b>
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-2 py-1.5 whitespace-nowrap text-left">
                                                    <span className="inline-flex items-center px-2 py-px rounded text-xs font-semibold tabular-nums bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                                                        {formatCantidad(cantidadTotal)}
                                                    </span>
                                                </td>
                                                {mostrarDisponibleReservado && (
                                                    <>
                                                        <td className="px-2 py-1.5 whitespace-nowrap text-right">
                                                            <span className="inline-flex items-center px-2 py-px rounded text-xs font-semibold tabular-nums bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                                                                {formatCantidad(cantidadDisponible)}
                                                            </span>
                                                        </td>
                                                        <td className="px-2 py-1.5 whitespace-nowrap text-right">
                                                            <span className="inline-flex items-center px-2 py-px rounded text-xs font-semibold tabular-nums bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200">
                                                                {formatCantidad(cantidadReservada)}
                                                            </span>
                                                        </td>
                                                    </>
                                                )}
                                                <td className="px-2 py-1.5 whitespace-nowrap">
                                                    {tieneMultiplesLotes ? (
                                                        <span className="inline-flex items-center px-1.5 py-px rounded text-[11px] font-semibold bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300">
                                                            {lotesReales.length} lotes
                                                        </span>
                                                    ) : (
                                                        <span className="text-sm text-slate-700 dark:text-slate-300 font-medium">
                                                            {tieneLotes ? lotesReales[0].lote : '-'}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-2 py-1.5 whitespace-nowrap">
                                                    <span className={`text-sm font-medium ${stock.fecha_vencimiento_proximo
                                                            ? 'text-slate-700 dark:text-slate-300'
                                                            : 'text-slate-400 dark:text-slate-500'
                                                        }`}>
                                                        {stock.fecha_vencimiento_proximo ? stock.fecha_vencimiento_proximo : '-'}
                                                    </span>
                                                </td>
                                                {/* <td className="px-6 py-4 whitespace-nowrap text-right">
                                                    <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200">
                                                        Bs{valorTotal.toFixed(2)}
                                                    </span>
                                                </td> */}
                                            </tr>

                                            {/* Fila expandible: detalles por lote y conversiones */}
                                            {isExpanded && (tieneMultiplesLotes || hasFractionedInfo) && (
                                                <tr className="bg-slate-50 dark:bg-slate-700/50">
                                                    <td colSpan={totalColumnas} className="px-2 py-1.5">
                                                        <div className="space-y-6">
                                                            {/* Detalles por Lote */}
                                                            {tieneMultiplesLotes && (
                                                                <div>
                                                                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                                                                        📦 Detalles por Lote y Almacén
                                                                    </h4>
                                                                    <div className="overflow-x-auto">
                                                                        <table className="min-w-full text-xs border border-slate-200 dark:border-slate-800 rounded-md">
                                                                            <thead className="bg-slate-200 dark:bg-slate-600">
                                                                                <tr>
                                                                                    <th className="px-2 py-1 text-left font-medium">ID</th>
                                                                                    <th className="px-2 py-1 text-left font-medium">Almacén</th>
                                                                                    <th className="px-2 py-1 text-left font-medium">Lote</th>
                                                                                    <th className="px-2 py-1 text-left font-medium">Vencimiento</th>
                                                                                    <th className="px-2 py-1 text-right font-medium">Cantidad</th>
                                                                                    {mostrarDisponibleReservado && (
                                                                                        <>
                                                                                            <th className="px-2 py-1 text-right font-medium">Disponible</th>
                                                                                            <th className="px-2 py-1 text-right font-medium">Reservado</th>
                                                                                        </>
                                                                                    )}
                                                                                    <th className="px-2 py-1 text-center font-medium">Acciones</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                                                                {lotesReales.map((lote, idx) => (
                                                                                    <tr key={lote.id ?? idx} className="hover:bg-slate-100 dark:hover:bg-slate-600">
                                                                                        {/* ID del lote */}
                                                                                        <td className="px-2 py-1 font-medium text-slate-900 dark:text-white">
                                                                                            {lote.id}
                                                                                        </td>
                                                                                        <td className="px-2 py-1 text-slate-700 dark:text-slate-300">
                                                                                            {lote.almacen_nombre ?? stock.almacen_nombre}
                                                                                        </td>
                                                                                        <td className="px-2 py-1 font-medium text-slate-900 dark:text-white">
                                                                                            {lote.lote}
                                                                                        </td>
                                                                                        <td className="px-2 py-1 text-slate-700 dark:text-slate-300">
                                                                                            {lote.fecha_vencimiento ? (
                                                                                                <span className={lote.fecha_vencimiento === stock.fecha_vencimiento_proximo ? 'text-orange-600 dark:text-orange-400 font-semibold' : ''}>
                                                                                                    {lote.fecha_vencimiento}
                                                                                                </span>
                                                                                            ) : (
                                                                                                <span className="text-slate-400">-</span>
                                                                                            )}
                                                                                        </td>
                                                                                        <td className="px-2 py-1 text-right text-slate-900 dark:text-white font-medium">
                                                                                            {formatCantidad(lote.cantidad)}
                                                                                        </td>
                                                                                        {mostrarDisponibleReservado && (
                                                                                            <>
                                                                                                <td className="px-2 py-1 text-right text-green-700 dark:text-green-400">
                                                                                                    {formatCantidad(lote.cantidad_disponible)}
                                                                                                </td>
                                                                                                <td className="px-2 py-1 text-right text-yellow-700 dark:text-yellow-400">
                                                                                                    {formatCantidad(lote.cantidad_reservada)}
                                                                                                </td>
                                                                                            </>
                                                                                        )}
                                                                                        <td className="px-2 py-1 text-center">
                                                                                            <button
                                                                                                onClick={() =>
                                                                                                    setLoteParaEliminar({
                                                                                                        stockProductoId: lote.id,
                                                                                                        lote: lote.lote,
                                                                                                        producteName: stock.producto_nombre,
                                                                                                    })
                                                                                                }
                                                                                                className="inline-flex items-center justify-center w-6 h-6 rounded bg-red-100 text-red-600 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50 transition"
                                                                                                title="Eliminar lote"
                                                                                            >
                                                                                                <svg
                                                                                                    className="w-4 h-4"
                                                                                                    fill="currentColor"
                                                                                                    viewBox="0 0 20 20"
                                                                                                >
                                                                                                    <path
                                                                                                        fillRule="evenodd"
                                                                                                        d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                                                                                                        clipRule="evenodd"
                                                                                                    />
                                                                                                </svg>
                                                                                            </button>
                                                                                        </td>
                                                                                    </tr>
                                                                                ))}
                                                                            </tbody>
                                                                        </table>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Conversiones de Unidades */}
                                                            {hasFractionedInfo && (
                                                                <div>
                                                                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                                                        Conversiones de Unidades
                                                                    </h4>
                                                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-2">
                                                                        {/* Unidad base */}
                                                                        <div className="p-1 rounded-lg border-2 border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20">
                                                                            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">
                                                                                Unidad Base ({stock.unidad_medida_nombre})
                                                                            </p>
                                                                            <p className="text-lg font-bold text-blue-700 dark:text-blue-400">
                                                                                {formatCantidad(cantidadTotal)}
                                                                            </p>
                                                                            <p className="text-xs text-slate-600 dark:text-slate-400">
                                                                                Disponible: {formatCantidad(cantidadDisponible)}
                                                                            </p>
                                                                        </div>

                                                                        {/* Conversiones */}
                                                                        {primeraConversion?.map((conv) => (
                                                                            <div
                                                                                key={conv.id}
                                                                                className="p-1 rounded-lg border-2 border-orange-200 dark:border-orange-700 bg-orange-50 dark:bg-orange-900/20"
                                                                            >
                                                                                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">
                                                                                    {conv.unidad_destino_nombre}
                                                                                    <span className="text-orange-600 dark:text-orange-400">
                                                                                        (÷ {formatCantidad(conv.factor_conversion)})
                                                                                    </span>
                                                                                </p>
                                                                                <p className="text-lg font-bold text-orange-700 dark:text-orange-400">
                                                                                    {/* Sobre el stock total (todos los almacenes), no solo el primer lote */}
                                                                                    {formatCantidad(cantidadTotal * conv.factor_conversion)}
                                                                                </p>
                                                                                <p className="text-xs text-slate-600 dark:text-slate-400">
                                                                                    Disponible:{' '}
                                                                                    {formatCantidad(cantidadDisponible * conv.factor_conversion)}
                                                                                </p>
                                                                            </div>
                                                                        ))}
                                                                    </div>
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
                )}

                {/* ✅ NUEVO (2026-09-09): Controles de Paginación */}
                {paginacion.total > 0 && (
                    <div className="border-t border-slate-200 dark:border-slate-800 px-2 py-1">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                            {/* Selector de items por página */}
                            <div className="flex items-center gap-2">
                                <label htmlFor="per_page" className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                    Mostrar:
                                </label>
                                <select
                                    id="per_page"
                                    value={paginacion.per_page}
                                    onChange={(e) => {
                                        setPaginacion((prev) => ({
                                            ...prev,
                                            per_page: parseInt(e.target.value),
                                            current_page: 1, // Reset a primera página
                                        }));
                                    }}
                                    className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                >
                                    <option value={20}>20</option>
                                    <option value={25}>25</option>
                                    <option value={50}>50</option>
                                    <option value={100}>100</option>
                                    <option value={250}>250</option>
                                </select>
                            </div>

                            {/* Botones de navegación */}
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() =>
                                        setPaginacion((prev) => ({
                                            ...prev,
                                            current_page: Math.max(1, prev.current_page - 1),
                                        }))
                                    }
                                    disabled={paginacion.current_page === 1 || cargando}
                                    className="h-7 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                    ← Anterior
                                </button>

                                {/* Indicador de página */}
                                <div className="px-2 text-xs font-medium tabular-nums text-slate-700 dark:text-slate-300">
                                    Página <span className="font-semibold">{paginacion.current_page}</span> de{' '}
                                    <span className="font-semibold">{paginacion.last_page}</span>
                                </div>

                                <button
                                    onClick={() =>
                                        setPaginacion((prev) => ({
                                            ...prev,
                                            current_page: Math.min(prev.last_page, prev.current_page + 1),
                                        }))
                                    }
                                    disabled={paginacion.current_page === paginacion.last_page || cargando}
                                    className="h-7 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                    Siguiente →
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Productos Más Movidos */}
            {/* <div className="bg-white dark:bg-slate-800 shadow-sm rounded-lg">
                <div className="p-6 border-b border-slate-200 dark:border-slate-700">
                    <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">
                        Productos Más Movidos (Este Mes)
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        Top 10 productos con mayor cantidad de movimientos
                    </p>
                </div>
                {productosMasMovidos.length === 0 ? (
                    <div className="p-6 text-center">
                        <p className="text-slate-500 dark:text-slate-400 text-sm">
                            No hay movimientos registrados
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse">
                            <thead className="bg-slate-50 dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800">
                                <tr>
                                    <th className="px-6 py-3 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Producto
                                    </th>
                                    <th className="px-6 py-3 text-right text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                                        Total Movimientos
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                {productosMasMovidos.map((producto, index) => (
                                    <tr
                                        key={index}
                                        className="hover:bg-slate-50 dark:hover:bg-slate-700 transition"
                                    >
                                        <td className="px-6 py-4">
                                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                                {producto.nombre_producto}
                                            </p>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-right">
                                            <span className="inline-flex items-center px-2 py-px rounded text-xs font-semibold tabular-nums bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                                                {producto.total_movimientos}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div> */}

            {/* Diálogo de Confirmación para Eliminar Lote */}
            {loteParaEliminar && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white dark:bg-slate-800 rounded-lg shadow-lg max-w-md w-full p-6">
                        <div className="flex items-center justify-center w-12 h-12 mx-auto bg-red-100 rounded-full dark:bg-red-900/30 mb-4">
                            <svg
                                className="w-6 h-6 text-red-600 dark:text-red-400"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M12 8v4m0 4v.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                                />
                            </svg>
                        </div>

                        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 text-center mb-2">
                            ¿Eliminar lote?
                        </h3>

                        <p className="text-sm text-slate-600 dark:text-slate-400 text-center mb-4">
                            ¿Estás seguro de que deseas eliminar el lote <strong>{loteParaEliminar.lote}</strong> del
                            producto <strong>{loteParaEliminar.producteName}</strong>?
                        </p>

                        <p className="text-xs text-orange-600 dark:text-orange-400 text-center mb-6 bg-orange-50 dark:bg-orange-900/20 p-2 rounded">
                            ⚠️ Esta acción se ejecutará incluso si el lote tiene movimientos asociados.
                        </p>

                        <div className="flex gap-3">
                            <button
                                onClick={() => setLoteParaEliminar(null)}
                                disabled={eliminando}
                                className="flex-1 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-200 rounded-lg hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600 disabled:opacity-50 transition"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={() => eliminarLote(loteParaEliminar.stockProductoId)}
                                disabled={eliminando}
                                className="flex-1 px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-800 disabled:opacity-50 flex items-center justify-center gap-2 transition"
                            >
                                {eliminando ? (
                                    <>
                                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                                        Eliminando...
                                    </>
                                ) : (
                                    <>
                                        <svg
                                            className="w-4 h-4"
                                            fill="currentColor"
                                            viewBox="0 0 20 20"
                                        >
                                            <path
                                                fillRule="evenodd"
                                                d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                                                clipRule="evenodd"
                                            />
                                        </svg>
                                        Eliminar
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
