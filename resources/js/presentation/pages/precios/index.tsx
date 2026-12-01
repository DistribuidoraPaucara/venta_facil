/**
 * Página: Gestión de Precios
 * Permite revisar y actualizar precios de venta según cambios en compras
 * Arquitectura: DDD (Domain-Driven Design)
 */

import React, { useEffect, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import AppLayout from '@/layouts/app-layout';
import { TablaPreciosComponent } from '@/presentation/components/precios/tabla-precios';
import { ModalActualizarPrecioComponent } from '@/presentation/components/precios/modal-actualizar-precio';
import { ModalComprasDiferenciaCostoComponent } from '@/presentation/components/precios/modal-compras-diferencia-costo';
import { ModalHistorialPrecioComponent } from '@/presentation/components/precios/modal-historial-precio';
import { PaginacionPreciosComponent } from '@/presentation/components/precios/paginacion-precios';
import { usePrecios } from '@/application/hooks/use-precios';
import type { FiltrosPrecio, OrdenTablaPrecios, PrecioProductoDTO, ProductoConPreciosDTO, TipoPrecioEntity } from '@/domain/entities/precios';

interface PreciosIndexProps {
    tipos_precio: TipoPrecioEntity[];
}

// Clases reutilizadas: controles compactos, bordes finos, foco consistente
const CONTROL =
    'h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 ' +
    'focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 ' +
    'dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-400';

const LABEL = 'mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400';

const CARD = 'rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';

export default function PreciosIndex({ tipos_precio }: PreciosIndexProps) {
    console.log('Renderizando PreciosIndex', tipos_precio);
    // Hook personalizado para gestión de precios
    const [estado, acciones] = usePrecios();

    // Estados locales para filtros y UI
    const [filtros, setFiltros] = useState<FiltrosPrecio>({});
    const [showModal, setShowModal] = useState(false);
    const [precioSeleccionado, setPrecioSeleccionado] = useState<PrecioProductoDTO | null>(null);
    const [soloConCambioCosto, setSoloConCambioCosto] = useState(false);
    const [showModalCompras, setShowModalCompras] = useState(false);
    const [historialDe, setHistorialDe] = useState<ProductoConPreciosDTO | null>(null);

    // Cargar precios al montar el componente
    useEffect(() => {
        acciones.obtenerPrecios(filtros);
    }, []);

    // Manejar búsqueda
    const handleBuscar = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        acciones.obtenerPrecios(filtros, 1); // Volver a la página 1 al buscar
        // Dejar el texto seleccionado: el siguiente código escaneado o tecleado lo reemplaza
        (e.currentTarget.querySelector('input[type="text"]') as HTMLInputElement | null)?.select();
    };

    // Manejar limpiar filtros
    const handleLimpiarFiltros = () => {
        setFiltros({});
        acciones.obtenerPrecios({}, 1);
    };

    // Manejar cambio de página
    const handleChangePage = (page: number) => {
        acciones.obtenerPrecios(filtros, page);
    };

    // Ordenar por columna: primer clic asc, el siguiente sobre la misma columna alterna asc/desc
    const handleOrdenar = (columna: OrdenTablaPrecios) => {
        const direccion: 'asc' | 'desc' = filtros.orden === columna && filtros.direccion === 'asc' ? 'desc' : 'asc';
        const nuevos = { ...filtros, orden: columna, direccion };
        setFiltros(nuevos);
        acciones.obtenerPrecios(nuevos, 1);
    };

    // Manejar editar precio
    const handleEditarPrecio = (precio: PrecioProductoDTO) => {
        setPrecioSeleccionado(precio);
        setShowModal(true);
    };

    // Manejar ver historial (el modal carga sus propios datos)
    const handleVerHistorial = (producto: ProductoConPreciosDTO) => {
        setHistorialDe(producto);
    };

    // Manejar guardar precio desde el modal (con motivo): actualiza solo la fila, sin recargar ni perder filtros
    const handleGuardarPrecio = async (precioNuevo: number, motivo: string) => {
        if (!precioSeleccionado) return;
        const producto = estado.precios?.data.find(p => p.precios.some(pr => pr.id === precioSeleccionado.id));
        if (!producto) return;
        await acciones.actualizarPrecioEnLinea(producto.id, precioSeleccionado.id, precioNuevo, motivo);
    };

    // Edición rápida en la celda de la tabla
    const handleGuardarPrecioEnLinea = (producto: ProductoConPreciosDTO, precio: PrecioProductoDTO, precioNuevo: number) =>
        acciones.actualizarPrecioEnLinea(producto.id, precio.id, precioNuevo, 'Edición rápida en tabla de precios');

    const handleEliminarPrecioEnLinea = (producto: ProductoConPreciosDTO, precio: PrecioProductoDTO) =>
        acciones.eliminarPrecioEnLinea(producto.id, precio.id);

    // Manejar búsqueda de compras con diferencia de costo
    const handleBuscarCompras = async (productoId: number) => {
        await acciones.obtenerComprasConDiferenciaCosto(productoId);
        setShowModalCompras(true);
    };

    // Manejar cierre del modal de compras
    const handleCerrarModalCompras = () => {
        setShowModalCompras(false);
        acciones.limpiarComprasSeleccionadas();
    };

    // ✅ NUEVO: Manejar actualización de precios desde el modal
    const handleActualizarPreciosModal = async (precios: Array<{ precio_id: number; precio_nuevo: number; porcentaje_ganancia?: number; motivo: string }>) => {
        try {
            console.log('💾 Página Precios - handleActualizarPreciosModal iniciado con:', precios.length, 'precios');
            await acciones.actualizarLote(precios);
            console.log('💾 Página Precios - Actualización completada, recargar lista');
            // Recargar precios después de actualizar
            await acciones.obtenerPrecios(filtros);
        } catch (error) {
            console.error('❌ Error actualizando precios:', error);
            throw error;
        }
    };

    // Filtrar productos según filtros activos
    const productosFiltered = estado.precios?.data
        ? estado.precios.data.filter(p => {
            let cumpleCambio = true;
            let cumpleDiferencia = true;

            if (soloConCambioCosto) {
                cumpleCambio = p.costo_cambio_reciente || p.precios.some(pr => pr.requiere_revision);
            }

            if (estado.soloConDiferenciaCosto) {
                cumpleDiferencia = p.tiene_diferencia_costo_en_compra;
            }

            return cumpleCambio && cumpleDiferencia;
        })
        : [];

    // Indicadores resumen (bento): calculados sobre la página actual de datos
    const datosPagina = estado.precios?.data ?? [];
    const conRevision = datosPagina.filter(p => p.costo_cambio_reciente || p.precios.some(pr => pr.requiere_revision)).length;
    const conDiferencia = datosPagina.filter(p => p.tiene_diferencia_costo_en_compra).length;

    // Log cuando cambia el filtro de diferencia de costo
    useEffect(() => {
        if (estado.soloConDiferenciaCosto) {
            console.log('🔍 Filtro de diferencia de costo ACTIVADO');
            console.log('📊 Productos con diferencia:', productosFiltered.length);
        } else {
            console.log('🔍 Filtro de diferencia de costo DESACTIVADO');
            console.log('📊 Total de productos:', estado.precios?.data?.length || 0);
        }
    }, [estado.soloConDiferenciaCosto, productosFiltered]);

    return (
        <AppLayout>
            <Head title="Gestionar Precios" />

            <div className="min-h-full bg-slate-50 dark:bg-slate-950">
                <div className="mx-auto max-w-7xl space-y-3 px-3 py-3 sm:px-4">
                    {/* Header compacto */}
                    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                        <div className="min-w-0">
                            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">Gestionar Precios</h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Revisa y actualiza precios de venta según cambios en costo de compras aprobadas
                            </p>
                        </div>
                        {estado.precios && (
                            <span className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-1 text-xs tabular-nums text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                                {estado.total} registros
                            </span>
                        )}
                    </header>

                    {/* Bento: indicadores resumen */}
                    {estado.precios && (
                        <section className="grid grid-cols-2 gap-2 md:grid-cols-4" aria-label="Resumen de precios">
                            <div className={`${CARD} col-span-2 flex items-center justify-between p-3 md:col-span-1`}>
                                <div>
                                    <p className={LABEL}>Total productos</p>
                                    <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{estado.total}</p>
                                </div>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500">pág. {estado.currentPage}/{estado.lastPage}</span>
                            </div>
                            <div className={`${CARD} p-3`}>
                                <p className={LABEL}>En esta página</p>
                                <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{productosFiltered.length}</p>
                            </div>
                            <div className={`${CARD} p-3`}>
                                <p className={LABEL}>Requieren revisión</p>
                                <p className={`text-xl font-semibold tabular-nums ${conRevision > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
                                    {conRevision}
                                </p>
                            </div>
                            <div className={`${CARD} p-3`}>
                                <p className={LABEL}>Dif. de costo</p>
                                <p className={`text-xl font-semibold tabular-nums ${conDiferencia > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                                    {conDiferencia}
                                </p>
                            </div>
                        </section>
                    )}

                    {/* Barra de filtros */}
                    <div className={`${CARD} p-3`}>
                        <form onSubmit={handleBuscar} className="grid grid-cols-1 items-end gap-2 md:grid-cols-12">
                            {/* Búsqueda */}
                            <div className="md:col-span-6">
                                <label htmlFor="buscar-producto" className={LABEL}>
                                    Buscar producto
                                </label>
                                <input
                                    id="buscar-producto"
                                    type="text"
                                    value={filtros.q || ''}
                                    onChange={(e) =>
                                        setFiltros(prev => ({ ...prev, q: e.target.value }))
                                    }
                                    placeholder="ID, código de barras, SKU o nombre (Enter)"
                                    autoFocus
                                    onFocus={(e) => e.target.select()}
                                    className={CONTROL}
                                />
                            </div>

                            {/* Filtro por tipo de precio */}
                            <div className="md:col-span-3">
                                <label htmlFor="tipo-precio" className={LABEL}>
                                    Tipo de precio
                                </label>
                                <select
                                    id="tipo-precio"
                                    value={filtros.sin_precios ? 'sin_precios' : filtros.tipo_precio_id || ''}
                                    onChange={(e) => {
                                        const valor = e.target.value;
                                        setFiltros(prev => ({
                                            ...prev,
                                            sin_precios: valor === 'sin_precios' ? true : undefined,
                                            tipo_precio_id: valor && valor !== 'sin_precios' ? parseInt(valor) : undefined,
                                        }));
                                    }}
                                    className={CONTROL}
                                >
                                    <option value="">Todos los tipos</option>
                                    <option value="sin_precios">⚠ Sin precios registrados</option>
                                    {tipos_precio.map((tipo) => (
                                        <option key={tipo.id} value={tipo.id}>
                                            {tipo.nombre}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Botones de acción */}
                            <div className="flex gap-2 md:col-span-3">
                                <button
                                    type="submit"
                                    disabled={estado.loading}
                                    className="h-8 flex-1 rounded-md bg-blue-600 px-3 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                                >
                                    Buscar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleLimpiarFiltros}
                                    disabled={estado.loading}
                                    className="h-8 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                    Limpiar
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* Mensajes de error */}
                    {estado.error && (
                        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                            {estado.error}
                        </div>
                    )}

                    {/* Tabla de Precios */}
                    {estado.precios && (
                        <>
                            <TablaPreciosComponent
                                productos={productosFiltered}
                                tiposPrecio={tipos_precio}
                                onGuardarPrecio={handleGuardarPrecioEnLinea}
                                onEliminarPrecio={handleEliminarPrecioEnLinea}
                                onEditarPrecio={handleEditarPrecio}
                                onVerHistorial={handleVerHistorial}
                                onBuscarCompras={handleBuscarCompras}
                                orden={filtros.orden}
                                direccion={filtros.direccion}
                                onOrdenar={handleOrdenar}
                                loading={estado.loading}
                            />

                            {/* Paginación */}
                            <PaginacionPreciosComponent
                                currentPage={estado.currentPage}
                                lastPage={estado.lastPage}
                                total={estado.total}
                                perPage={estado.perPage}
                                loading={estado.loading}
                                onPageChange={handleChangePage}
                            />
                        </>
                    )}
                </div>

                {/* Modal de Edición */}
                <ModalActualizarPrecioComponent
                    precio={precioSeleccionado}
                    isOpen={showModal}
                    loading={estado.loading}
                    onClose={() => {
                        setShowModal(false);
                        setPrecioSeleccionado(null);
                    }}
                    onGuardar={handleGuardarPrecio}
                />

                {/* Modal de Historial de Precio */}
                <ModalHistorialPrecioComponent
                    producto={historialDe}
                    isOpen={historialDe !== null}
                    onClose={() => setHistorialDe(null)}
                />

                {/* Modal de Compras con Diferencia de Costo */}
                <ModalComprasDiferenciaCostoComponent
                    isOpen={showModalCompras}
                    onClose={handleCerrarModalCompras}
                    producto={estado.productoComprasSeleccionado}
                    precioActual={estado.precios?.data
                        .find(p => p.id === estado.productoComprasSeleccionado?.id)
                        ?.precios.find(pr => pr.tipo.codigo === 'COSTO')?.precio_actual || null}
                    precioCostoNuevo={estado.precioCostoNuevo} // ✅ NUEVO: Pasar nuevo precio de costo
                    compras={estado.comprasConDiferencia}
                    loading={estado.loadingCompras}
                    onActualizarPrecios={handleActualizarPreciosModal} // ✅ NUEVO: Callback para actualizar precios
                />
            </div>
        </AppLayout>
    );
}
