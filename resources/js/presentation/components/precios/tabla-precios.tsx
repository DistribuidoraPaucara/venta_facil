/**
 * Componente: TablaPreciosComponent
 * Tabla de productos con una columna editable por tipo de precio
 */

import React, { useMemo, useRef, useState } from 'react';
import { formatCurrency } from '@/lib/compras.utils';
import { History, RefreshCw } from 'lucide-react';
import type { OrdenTablaPrecios, PrecioProductoDTO, ProductoConPreciosDTO, TipoPrecioEntity } from '@/domain/entities/precios';

interface TablaPreciosProps {
    productos: ProductoConPreciosDTO[];
    tiposPrecio: TipoPrecioEntity[];
    onGuardarPrecio: (producto: ProductoConPreciosDTO, precio: PrecioProductoDTO, precioNuevo: number) => Promise<void>;
    onEliminarPrecio: (producto: ProductoConPreciosDTO, precio: PrecioProductoDTO) => Promise<void>;
    onEditarPrecio: (precio: PrecioProductoDTO) => void;
    onVerHistorial: (producto: ProductoConPreciosDTO) => void;
    onBuscarCompras?: (productoId: number) => void;
    orden?: OrdenTablaPrecios;
    direccion?: 'asc' | 'desc';
    onOrdenar?: (columna: OrdenTablaPrecios) => void;
    loading?: boolean;
}

const getMargenColor = (porcentaje: number): string => {
    if (porcentaje > 20) return 'text-emerald-600 dark:text-emerald-400';
    if (porcentaje > 10) return 'text-blue-600 dark:text-blue-400';
    if (porcentaje < 10) return 'text-red-600 dark:text-red-400';
    return 'text-slate-500 dark:text-slate-400';
};

// Estilos base de la tabla data-dense
const TH = 'sticky top-0 z-10 bg-slate-50 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800';
const TD = 'px-3 py-1.5 align-top text-[13px] text-slate-800 dark:text-slate-200';

interface CeldaPrecioProps {
    precio: PrecioProductoDTO;
    esBase: boolean;
    onGuardar: (precioNuevo: number) => Promise<void>;
    onEditarConMotivo: () => void;
    onEliminar: () => Promise<void>;
}

/**
 * Precio editable en línea: clic (o Enter con foco) para editar, Enter/salir para guardar, Esc para cancelar
 */
const CeldaPrecio: React.FC<CeldaPrecioProps> = ({ precio, esBase, onGuardar, onEditarConMotivo, onEliminar }) => {
    const [editando, setEditando] = useState(false);
    const [valor, setValor] = useState('');
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState('');
    const cancelado = useRef(false);

    const empezar = () => {
        cancelado.current = false;
        setValor(String(precio.precio_actual));
        setError('');
        setEditando(true);
    };

    const terminar = async () => {
        if (cancelado.current) return;
        const nuevo = Number(valor.replace(',', '.'));
        if (valor.trim() === '' || isNaN(nuevo) || nuevo < 0) {
            setError('Precio inválido');
            return;
        }
        if (nuevo === Number(precio.precio_actual)) {
            setEditando(false);
            return;
        }
        setGuardando(true);
        try {
            await onGuardar(nuevo);
            setError('');
            setEditando(false);
        } catch (e: any) {
            setError(e?.message || 'No se pudo guardar');
        } finally {
            setGuardando(false);
        }
    };

    const eliminar = async () => {
        if (!window.confirm(`¿Quitar el precio ${precio.tipo?.nombre ?? ''} de ${formatCurrency(precio.precio_actual)}? Quedará registrado en el historial.`)) return;
        setGuardando(true);
        setError('');
        try {
            await onEliminar();
        } catch (e: any) {
            setError(e?.message || 'No se pudo quitar');
            setGuardando(false);
        }
    };

    // Estado del precio como franja lateral fina en vez de fondo completo
    const estado = precio.requiere_revision
        ? 'before:bg-amber-400'
        : precio.actualizado_recientemente
            ? 'before:bg-emerald-400'
            : 'before:bg-transparent';

    return (
        <div
            className={`relative rounded-sm py-0.5 pl-2 pr-1 before:absolute before:inset-y-0.5 before:left-0 before:w-0.5 before:rounded-full before:content-[''] ${estado}`}
            title={precio.requiere_revision ? 'Requiere revisión: el costo cambió' : undefined}
        >
            {editando ? (
                <input
                    type="number"
                    step="0.01"
                    min="0"
                    autoFocus
                    value={valor}
                    disabled={guardando}
                    onChange={(e) => setValor(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onBlur={terminar}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') {
                            cancelado.current = true;
                            setError('');
                            setEditando(false);
                        }
                    }}
                    className="h-7 w-24 rounded-md border border-blue-500 bg-white px-2 text-right text-[13px] tabular-nums text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-60 dark:bg-slate-900 dark:text-slate-100"
                />
            ) : (
                <div className="flex items-center justify-end gap-1">
                    <button
                        type="button"
                        onClick={empezar}
                        className="rounded px-1 text-[13px] font-semibold tabular-nums text-slate-900 hover:bg-blue-50 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:text-slate-100 dark:hover:bg-slate-800"
                        title="Clic para editar"
                    >
                        {formatCurrency(precio.precio_actual)}
                    </button>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500" title="Unidad a la que aplica este precio">
                        {precio.unidad_medida ?? 'sin unidad'}
                    </span>
                    {precio.posible_duplicado && (
                        <span
                            className="rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
                            title="Posible duplicado: otro precio activo de este producto y tipo tiene la misma unidad (o sin unidad) o el mismo valor. Revisa si debes desactivar uno"
                        >
                            ⚠ duplicado
                        </span>
                    )}
                    <button
                        type="button"
                        tabIndex={-1}
                        onClick={onEditarConMotivo}
                        className="text-xs text-slate-400 hover:text-blue-600 dark:text-slate-500 dark:hover:text-blue-400"
                        title="Editar indicando el motivo"
                    >
                        ✎
                    </button>
                    <button
                        type="button"
                        tabIndex={-1}
                        onClick={eliminar}
                        disabled={guardando}
                        className="text-xs text-slate-400 hover:text-red-600 dark:text-slate-500 dark:hover:text-red-400"
                        title="Quitar este precio"
                    >
                        🗑
                    </button>
                </div>
            )}
            {!esBase && (
                <div className={`text-right text-[10px] tabular-nums ${getMargenColor(precio.porcentaje_ganancia)}`}>
                    {formatCurrency(precio.margen_ganancia)} · {precio.porcentaje_ganancia.toFixed(1)}%
                </div>
            )}
            {guardando && <div className="text-right text-[10px] text-blue-600 dark:text-blue-400">Guardando...</div>}
            {error && <div className="text-right text-[10px] text-red-600 dark:text-red-400">{error}</div>}
        </div>
    );
};

export const TablaPreciosComponent: React.FC<TablaPreciosProps> = ({
    productos,
    tiposPrecio,
    onGuardarPrecio,
    onEliminarPrecio,
    onEditarPrecio,
    onVerHistorial,
    onBuscarCompras,
    orden,
    direccion = 'asc',
    onOrdenar,
    loading = false,
}) => {
    // Columnas: tipos activos de la empresa más cualquier tipo que traigan los productos y no esté en la lista
    const columnas = useMemo(() => {
        const mapa = new Map<number, { id: number; nombre: string; color: string; esBase: boolean; orden: number }>();
        tiposPrecio.forEach((t) =>
            mapa.set(Number(t.id), { id: Number(t.id), nombre: t.nombre, color: t.color, esBase: t.es_precio_base || t.codigo === 'COSTO', orden: t.orden ?? 0 })
        );
        productos.forEach((p) =>
            p.precios.forEach((pr) => {
                const id = Number(pr.tipo_precio_id);
                if (!mapa.has(id) && pr.tipo) {
                    mapa.set(id, { id, nombre: pr.tipo.nombre, color: pr.tipo.color, esBase: pr.tipo.codigo === 'COSTO', orden: 999 });
                }
            })
        );
        return [...mapa.values()].sort((a, b) => a.orden - b.orden || a.id - b.id);
    }, [tiposPrecio, productos]);

    // Encabezado clicable: ordena por la columna y alterna asc/desc
    const encabezado = (columna: OrdenTablaPrecios, texto: string) => {
        const activa = orden === columna;
        return (
            <th className={`${TH} text-left`}>
                <button
                    type="button"
                    onClick={() => onOrdenar?.(columna)}
                    disabled={!onOrdenar}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 disabled:cursor-default"
                    title={`Ordenar por ${texto.toLowerCase()}`}
                >
                    {texto}
                    <span className={activa ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600'}>
                        {activa ? (direccion === 'asc' ? '▲' : '▼') : '↕'}
                    </span>
                </button>
            </th>
        );
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center rounded-md border border-slate-200 bg-white p-10 dark:border-slate-800 dark:bg-slate-900">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600 dark:border-slate-700 dark:border-t-blue-400" />
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Cargando precios...</p>
            </div>
        );
    }

    if (productos.length === 0) {
        return (
            <div className="rounded-md border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
                <p className="text-sm text-slate-500 dark:text-slate-400">No se encontraron productos con precios</p>
            </div>
        );
    }

    return (
        // Sin overflow propio: el scroll lo maneja el contenedor principal (SidebarInset),
        // así el thead sticky se pega a ese scroll y no aparece una segunda barra interna.
        <div className="rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div>
                <table className="w-full border-collapse">
                    <thead>
                        <tr>
                            {encabezado('id', 'ID')}
                            {encabezado('nombre', 'Producto')}
                            {/* {encabezado('categoria', 'Categoría')} */}
                            <th className={`${TH} text-left whitespace-nowrap`}>Códigos de barra</th>
                            {columnas.map((c) => (
                                <th key={c.id} className={`${TH} text-right whitespace-nowrap`}>
                                    <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ backgroundColor: c.color || '#94a3b8' }} />
                                    {c.nombre}
                                </th>
                            ))}
                            <th className={`${TH} text-center`}>Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {productos.map((producto) => (
                            <tr
                                key={producto.id}
                                className={`group transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                                    producto.tiene_diferencia_costo_en_compra
                                        ? 'bg-red-50/60 dark:bg-red-950/20 shadow-[inset_2px_0_0_0_#ef4444]'
                                        : producto.costo_cambio_reciente
                                        ? 'bg-amber-50/60 dark:bg-amber-950/20 shadow-[inset_2px_0_0_0_#f59e0b]'
                                        : ''
                                }`}
                            >
                                <td className={`${TD} tabular-nums`}>
                                    <a
                                        href={`/productos/${producto.id}/edit`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                                        title="Editar producto en otra pestaña"
                                    >
                                        #{producto.id} ↗
                                    </a>
                                </td>
                                <td className={TD}>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-medium text-slate-900 dark:text-slate-100">{producto.nombre}</span>
                                        {producto.tiene_diferencia_costo_en_compra && (
                                            <span
                                                className="inline-flex items-center rounded px-1.5 py-px text-[10px] font-semibold bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200"
                                                title="El precio de costo actual difiere de algún precio unitario en las compras"
                                            >
                                                ⛔ Diferencia de costo en compra
                                            </span>
                                        )}
                                        {producto.costo_cambio_reciente && !producto.tiene_diferencia_costo_en_compra && (
                                            <span className="inline-flex items-center rounded px-1.5 py-px text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                                                ⚠ Costo actualizado
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">SKU: {producto.sku || 'N/A'}</div>
                                    <div
                                        className="text-[11px] text-slate-400 dark:text-slate-500"
                                        title="Los precios no tienen empresa propia: pertenecen a su producto"
                                    >
                                        Empresa: {producto.empresa ?? `#${producto.empresa_id ?? '—'}`}
                                    </div>
                                </td>
                                {/* <td className={TD}>
                                    {producto.categoria?.nombre || 'Sin categoría'}
                                </td> */}
                                <td className={`${TD} font-mono text-[11px] text-slate-600 dark:text-slate-300`}>
                                    {producto.codigos_barra?.length ? (
                                        producto.codigos_barra.map((codigo) => <div key={codigo}>{codigo}</div>)
                                    ) : (
                                        <span className="text-slate-300 dark:text-slate-600">—</span>
                                    )}
                                </td>
                                {columnas.map((c) => {
                                    const precios = producto.precios
                                        .filter((p) => Number(p.tipo_precio_id) === c.id)
                                        .sort((a, b) => Number(a.id) - Number(b.id));
                                    return (
                                        <td key={c.id} className="px-2 py-1 text-right align-top">
                                            {precios.length === 0 ? (
                                                <span className="text-slate-300 dark:text-slate-600">—</span>
                                            ) : (
                                                <div className="space-y-0.5">
                                                    {precios.map((precio) => (
                                                        <CeldaPrecio
                                                            key={precio.id}
                                                            precio={precio}
                                                            esBase={c.esBase}
                                                            onGuardar={(nuevo) => onGuardarPrecio(producto, precio, nuevo)}
                                                            onEditarConMotivo={() => onEditarPrecio(precio)}
                                                            onEliminar={() => onEliminarPrecio(producto, precio)}
                                                        />
                                                    ))}
                                                </div>
                                            )}
                                        </td>
                                    );
                                })}
                                <td className="px-3 py-1.5 align-top">
                                    <div className="flex items-center justify-center gap-1">
                                        {onBuscarCompras && (
                                            <button
                                                type="button"
                                                onClick={() => onBuscarCompras(Number(producto.id))}
                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-purple-50 hover:text-purple-700 dark:text-slate-400 dark:hover:bg-purple-950/40 dark:hover:text-purple-300 transition-colors"
                                                title="Buscar compras con diferencia de costo (actualizar precios)"
                                                aria-label="Actualizar precios desde compras"
                                            >
                                                <RefreshCw className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => onVerHistorial(producto)}
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                                            title="Ver historial de todos los precios del producto"
                                            aria-label="Ver historial de precios"
                                        >
                                            <History className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};
