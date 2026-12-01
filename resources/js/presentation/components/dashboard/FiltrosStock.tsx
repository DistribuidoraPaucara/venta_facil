/**
 * Componente: Filtros de Stock
 *
 * Permite filtrar la tabla de stock por producto, almacén, rango de cantidad y ordenamiento
 */

import { useState } from 'react';

interface Almacen {
    id: number;
    nombre: string;
}

interface FiltrosStockProps {
    almacenes: Almacen[];
    onFiltrosChange: (filtros: FiltrosState) => void;
}

export interface FiltrosState {
    busqueda: string;
    almacenId: string;
    rangoStock: string; // 'todos', 'bajo', 'normal', 'alto'
    ordenamiento: string; // 'cantidad-asc', 'cantidad-desc', 'producto', 'almacen'
    soloConStock: boolean; // Mostrar solo productos con stock >= 1
}

const RANGOS_STOCK = {
    todos: { label: 'Todos', min: 0, max: Infinity },
    cero: { label: 'Sin Stock (0)', min: 0, max: 0 },
    bajo: { label: 'Stock Bajo (< 10)', min: 0, max: 10 },
    normal: { label: 'Stock Normal (10-100)', min: 10, max: 100 },
    alto: { label: 'Stock Alto (> 100)', min: 100, max: Infinity },
};

export default function FiltrosStock({ almacenes, onFiltrosChange }: FiltrosStockProps) {
    // Estado local para edición (no envía al padre inmediatamente)
    const [busquedaLocal, setBusquedaLocal] = useState('');

    // Estado de filtros aplicados (se envía al padre)
    const [filtros, setFiltros] = useState<FiltrosState>({
        busqueda: '',
        almacenId: '',
        rangoStock: 'todos',
        ordenamiento: 'cantidad-desc',
        soloConStock: false,
    });

    // Selects (almacén, rango, orden) y "solo con stock" inician ocultos
    const [mostrarMasFiltros, setMostrarMasFiltros] = useState(false);
    const masFiltrosActivos = [
        filtros.almacenId !== '',
        filtros.rangoStock !== 'todos',
        filtros.ordenamiento !== 'cantidad-desc',
        filtros.soloConStock,
    ].filter(Boolean).length;

    // Aplica los filtros cuando se presiona Buscar o Enter
    const aplicarBusqueda = () => {
        const filtrosActualizados = { ...filtros, busqueda: busquedaLocal };
        setFiltros(filtrosActualizados);
        onFiltrosChange(filtrosActualizados);
    };

    // Aplica cambios en select inmediatamente (almacén, rango, ordenamiento)
    const handleFiltroChange = (nuevos: Partial<FiltrosState>) => {
        const filtrosActualizados = { ...filtros, ...nuevos };
        setFiltros(filtrosActualizados);
        onFiltrosChange(filtrosActualizados);
    };

    // Maneja Enter en el input de búsqueda
    const handleKeyPress = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            aplicarBusqueda();
        }
    };

    const limpiarFiltros = () => {
        const filtrosLimpios: FiltrosState = {
            busqueda: '',
            almacenId: '',
            rangoStock: 'todos',
            ordenamiento: 'cantidad-desc',
            soloConStock: false,
        };
        setBusquedaLocal('');
        setFiltros(filtrosLimpios);
        onFiltrosChange(filtrosLimpios);
    };

    return (
        <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Filtros
                </h3>
                {(filtros.busqueda || filtros.almacenId || filtros.rangoStock !== 'todos' || filtros.ordenamiento !== 'cantidad-desc' || filtros.soloConStock) && (
                    <button
                        onClick={limpiarFiltros}
                        className="h-7 rounded-md px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors"
                    >
                        Limpiar filtros
                    </button>
                )}
            </div>

            {/* ✅ NUEVO (2026-09-09): Reorganizar layout con búsqueda en fila completa */}
            <div className="space-y-2">
                {/* Búsqueda por Producto - ANCHO COMPLETO */}
                <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Buscar Producto (ID, SKU o Nombre)
                    </label>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            placeholder="Presiona Enter para buscar..."
                            value={busquedaLocal}
                            onChange={(e) => setBusquedaLocal(e.target.value)}
                            onKeyPress={handleKeyPress}
                            className="h-8 flex-1 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                        />
                        <button
                            onClick={aplicarBusqueda}
                            className="h-8 whitespace-nowrap rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                        >
                            🔍 Buscar
                        </button>
                    </div>
                </div>

                {/* Botón para mostrar/ocultar los filtros restantes */}
                <button
                    type="button"
                    onClick={() => setMostrarMasFiltros((v) => !v)}
                    aria-expanded={mostrarMasFiltros}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
                >
                    <svg
                        className={`w-3.5 h-3.5 transition-transform ${mostrarMasFiltros ? 'rotate-90' : ''}`}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                    >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                    {mostrarMasFiltros ? 'Ocultar filtros' : 'Más filtros'}
                    {masFiltrosActivos > 0 && (
                        <span className="rounded bg-blue-600 px-1.5 py-px text-[11px] text-white">
                            {masFiltrosActivos} activo{masFiltrosActivos !== 1 ? 's' : ''}
                        </span>
                    )}
                </button>

                {/* Filtros restantes */}
                <div className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 ${mostrarMasFiltros ? '' : 'hidden'}`}>
                    {/* Filtro por Almacén */}
                    <div>
                        <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Almacén
                        </label>
                        <select
                            value={filtros.almacenId}
                            onChange={(e) => handleFiltroChange({ almacenId: e.target.value })}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                            <option value="">Todos los almacenes</option>
                            {almacenes.map((almacen) => (
                                <option key={almacen.id} value={String(almacen.id)}>
                                    {almacen.nombre}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Rango de Stock */}
                    <div>
                        <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Rango de Stock
                        </label>
                        <select
                            value={filtros.rangoStock}
                            onChange={(e) => handleFiltroChange({ rangoStock: e.target.value })}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                            {Object.entries(RANGOS_STOCK).map(([key, value]) => (
                                <option key={key} value={key}>
                                    {value.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Ordenamiento */}
                    <div>
                        <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Ordenar por
                        </label>
                        <select
                            value={filtros.ordenamiento}
                            onChange={(e) => handleFiltroChange({ ordenamiento: e.target.value })}
                            className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                            <option value="cantidad-desc">Cantidad (Mayor a Menor)</option>
                            <option value="cantidad-asc">Cantidad (Menor a Mayor)</option>
                            <option value="producto">Producto (A-Z)</option>
                            <option value="almacen">Almacén (A-Z)</option>
                        </select>
                    </div>

                    {/* Toggle: Solo con Stock */}
                    <div className="flex items-end">
                        <label className="flex h-8 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                            <input
                                type="checkbox"
                                checked={filtros.soloConStock}
                                onChange={(e) => handleFiltroChange({ soloConStock: e.target.checked })}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-1 focus:ring-blue-500 cursor-pointer dark:border-slate-600"
                            />
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                Solo con stock
                            </span>
                        </label>
                    </div>
                </div>
            </div>
        </div>
    );
}

export { RANGOS_STOCK };
