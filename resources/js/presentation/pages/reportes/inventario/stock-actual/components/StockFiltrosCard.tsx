import { cn } from '@/lib/utils';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/presentation/components/ui/select';
import { Loader2, RotateCcw, Search, X } from 'lucide-react';

interface Opcion {
    id: number;
    nombre: string;
}

interface StockFiltrosCardProps {
    filters: Record<string, unknown>;
    almacenes: Opcion[];
    categorias: Opcion[];
    marcas: Opcion[];
    proveedores?: Opcion[];
    onUpdateField: (updates: Record<string, unknown>) => void;
    onClear: () => void;
    isLoading?: boolean;
}

type ModoStock = 'con' | 'sin' | 'todos';

// con_stock es true por defecto en el backend; "todos" = ambos en false
const modoStock = (f: Record<string, unknown>): ModoStock => (f.sin_stock ? 'sin' : f.con_stock === false ? 'todos' : 'con');
const MODOS: { value: ModoStock; label: string; updates: Record<string, boolean> }[] = [
    { value: 'con', label: 'Con stock', updates: { con_stock: true, sin_stock: false } },
    { value: 'sin', label: 'Sin stock', updates: { con_stock: false, sin_stock: true } },
    { value: 'todos', label: 'Todos', updates: { con_stock: false, sin_stock: false } },
];

/** Barra de filtros densa: búsqueda en tiempo real + selects + modo de stock. */
export function StockFiltrosCard({ filters, almacenes, categorias, marcas, proveedores = [], onUpdateField, onClear, isLoading = false }: StockFiltrosCardProps) {
    const modo = modoStock(filters);
    const val = (k: string) => (filters[k] as string | undefined) || '';
    const hayFiltros = Boolean(filters.busqueda || filters.almacen_id || filters.categoria_id || filters.marca_id || filters.proveedor_id || modo !== 'con');

    const selects: { key: string; label: string; todos: string; opciones: Opcion[] }[] = [
        { key: 'almacen_id', label: 'Almacén', todos: 'Todos los almacenes', opciones: almacenes },
        { key: 'categoria_id', label: 'Categoría', todos: 'Todas las categorías', opciones: categorias },
        { key: 'marca_id', label: 'Marca', todos: 'Todas las marcas', opciones: marcas },
        { key: 'proveedor_id', label: 'Proveedor', todos: 'Todos los proveedores', opciones: proveedores },
    ];

    return (
        <div className="rounded-lg border bg-card p-3 shadow-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
                {/* Búsqueda */}
                <div className="grid gap-1.5 sm:col-span-2 lg:col-span-8">
                    <Label htmlFor="busqueda" className="text-xs font-medium text-muted-foreground">
                        Buscar
                    </Label>
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="busqueda"
                            type="text"
                            placeholder="ID, nombre, SKU o código de barras"
                            value={val('busqueda')}
                            onChange={(e) => onUpdateField({ busqueda: e.target.value })}
                            className="h-8 pr-8 pl-8 text-sm"
                        />
                        <span className="absolute top-1/2 right-2 -translate-y-1/2">
                            {isLoading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Buscando" />
                            ) : (
                                val('busqueda') && (
                                    <button
                                        type="button"
                                        onClick={() => onUpdateField({ busqueda: '' })}
                                        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                                        aria-label="Borrar búsqueda"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                )
                            )}
                        </span>
                    </div>
                </div>

                {/* Modo de stock + limpiar */}
                <div className="grid gap-1.5 sm:col-span-2 lg:col-span-4">
                    <span className="text-xs font-medium text-muted-foreground">Existencias</span>
                    <div className="flex items-center gap-1.5">
                        <div className="flex h-8 flex-1 items-center rounded-md border bg-background p-0.5" role="radiogroup" aria-label="Existencias">
                            {MODOS.map((m) => (
                                <button
                                    key={m.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={modo === m.value}
                                    onClick={() => onUpdateField(m.updates)}
                                    className={cn(
                                        'h-full flex-1 rounded px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors',
                                        modo === m.value ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>
                        {hayFiltros && (
                            <Button type="button" variant="ghost" size="sm" onClick={onClear} className="h-8 w-8 shrink-0 p-0" title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        )}
                    </div>
                </div>

                {/* Selects */}
                {selects.map((s) => (
                    <div key={s.key} className="grid gap-1.5 lg:col-span-3">
                        <Label className="text-xs font-medium text-muted-foreground">{s.label}</Label>
                        <Select value={val(s.key) || 'all'} onValueChange={(value) => onUpdateField({ [s.key]: value === 'all' ? undefined : value })}>
                            <SelectTrigger className="h-8 w-full text-sm" aria-label={s.label}>
                                <SelectValue placeholder={s.todos} />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">{s.todos}</SelectItem>
                                {s.opciones.map((o) => (
                                    <SelectItem key={o.id} value={o.id.toString()}>
                                        {o.nombre}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                ))}

            </div>
        </div>
    );
}
