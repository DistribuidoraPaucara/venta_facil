/**
 * Barra de filtros del stock (una sola línea, densa): búsqueda con Enter, almacén, rango,
 * orden y "solo con stock". La búsqueda se aplica al presionar Enter; los selects, al cambiar.
 * Estilo Enterprise Minimal + Bento + Data-Dense.
 */
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Search, X } from 'lucide-react';

interface Almacen {
    id: number;
    nombre: string;
}

export interface FiltrosState {
    busqueda: string;
    almacenId: string;
    rangoStock: string; // 'todos' | 'cero' | 'bajo' | 'normal' | 'alto'
    ordenamiento: string; // 'cantidad-asc' | 'cantidad-desc' | 'producto' | 'almacen'
    soloConStock: boolean; // Mostrar solo productos con stock >= 1
}

export const FILTROS_INICIALES: FiltrosState = {
    busqueda: '',
    almacenId: '',
    rangoStock: 'todos',
    ordenamiento: 'producto',
    soloConStock: false,
};

const RANGOS_STOCK = {
    todos: { label: 'Cualquier cantidad', min: 0, max: Infinity },
    cero: { label: 'Sin stock (0)', min: 0, max: 0 },
    bajo: { label: 'Bajo (< 10)', min: 0, max: 10 },
    normal: { label: 'Normal (10–100)', min: 10, max: 100 },
    alto: { label: 'Alto (> 100)', min: 100, max: Infinity },
};

interface FiltrosStockProps {
    almacenes: Almacen[];
    onFiltrosChange: (filtros: FiltrosState) => void;
    /** Contenido extra a la derecha (opciones de columnas, imprimir…) */
    acciones?: ReactNode;
}

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';

export default function FiltrosStock({ almacenes, onFiltrosChange, acciones }: FiltrosStockProps) {
    // Lo que se escribe no se aplica hasta presionar Enter
    const [busquedaLocal, setBusquedaLocal] = useState('');
    const [filtros, setFiltros] = useState<FiltrosState>(FILTROS_INICIALES);

    const aplicar = (nuevos: Partial<FiltrosState>) => {
        const actualizados = { ...filtros, ...nuevos };
        setFiltros(actualizados);
        onFiltrosChange(actualizados);
    };

    const hayFiltros =
        filtros.busqueda !== '' ||
        filtros.almacenId !== '' ||
        filtros.rangoStock !== FILTROS_INICIALES.rangoStock ||
        filtros.ordenamiento !== FILTROS_INICIALES.ordenamiento ||
        filtros.soloConStock;

    const limpiar = () => {
        setBusquedaLocal('');
        setFiltros(FILTROS_INICIALES);
        onFiltrosChange(FILTROS_INICIALES);
    };

    return (
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
            <form
                className="relative min-w-[14rem] flex-1"
                onSubmit={(e) => {
                    e.preventDefault();
                    aplicar({ busqueda: busquedaLocal.trim() });
                }}
            >
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                    type="search"
                    value={busquedaLocal}
                    onChange={(e) => {
                        setBusquedaLocal(e.target.value);
                        // Al borrar con la "x" del buscador se quita el filtro sin esperar Enter
                        if (e.target.value === '' && filtros.busqueda !== '') aplicar({ busqueda: '' });
                    }}
                    placeholder="ID, SKU, código o nombre · Enter para buscar"
                    className={cn(inputDenso, 'w-full pl-8')}
                    aria-label="Buscar producto"
                />
            </form>

            <select value={filtros.almacenId} onChange={(e) => aplicar({ almacenId: e.target.value })} className={cn(inputDenso, 'max-w-[11rem]')} aria-label="Almacén">
                <option value="">Todos los almacenes</option>
                {almacenes.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                        {a.nombre}
                    </option>
                ))}
            </select>

            <select value={filtros.rangoStock} onChange={(e) => aplicar({ rangoStock: e.target.value })} className={cn(inputDenso, 'max-w-[11rem]')} aria-label="Rango de stock">
                {Object.entries(RANGOS_STOCK).map(([clave, valor]) => (
                    <option key={clave} value={clave}>
                        {valor.label}
                    </option>
                ))}
            </select>

            <select value={filtros.ordenamiento} onChange={(e) => aplicar({ ordenamiento: e.target.value })} className={cn(inputDenso, 'max-w-[11rem]')} aria-label="Ordenar por">
                <option value="producto">Producto (A–Z)</option>
                <option value="cantidad-desc">Mayor cantidad</option>
                <option value="cantidad-asc">Menor cantidad</option>
                <option value="almacen">Almacén (A–Z)</option>
            </select>

            <button
                type="button"
                aria-pressed={filtros.soloConStock}
                onClick={() => aplicar({ soloConStock: !filtros.soloConStock })}
                className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                    filtros.soloConStock ? 'border-foreground/30 bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
            >
                <span className={cn('h-2 w-2 rounded-full border', filtros.soloConStock ? 'border-emerald-500 bg-emerald-500' : 'border-muted-foreground')} />
                Solo con stock
            </button>

            {hayFiltros && (
                <button
                    type="button"
                    onClick={limpiar}
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                    <X className="h-3.5 w-3.5" /> Limpiar
                </button>
            )}

            {acciones && <div className="ml-auto flex items-center gap-1.5">{acciones}</div>}
        </div>
    );
}

export { RANGOS_STOCK };
