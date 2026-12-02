import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/presentation/components/ui/select';
import { AlertTriangle, RotateCcw, Search } from 'lucide-react';

interface FiltrosCardProps {
    formData: {
        fecha_desde: string;
        fecha_hasta: string;
        tipo_precio_id: string;
        costo: string;
        q: string;
    };
    tipos_precio: Array<{ id: number; nombre: string; color: string }>;
    ALL_VALUE: string;
    onUpdateField: (key: string, value: string) => void;
    onFilter: () => void;
    onClear: () => void;
}

const lbl = 'text-xs font-medium text-muted-foreground';

/** Filtros densos del reporte de ganancias. */
export function FiltrosCard({ formData, tipos_precio, ALL_VALUE, onUpdateField, onFilter, onClear }: FiltrosCardProps) {
    const rangoInvertido = Boolean(formData.fecha_desde && formData.fecha_hasta && formData.fecha_desde > formData.fecha_hasta);

    return (
        <form
            className="rounded-lg border bg-card p-3 shadow-xs"
            onSubmit={(e) => {
                e.preventDefault();
                if (!rangoInvertido) onFilter();
            }}
        >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
                <div className="grid gap-1.5 sm:col-span-2 lg:col-span-4">
                    <Label htmlFor="ganancias_q" className={lbl}>
                        Producto
                    </Label>
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="ganancias_q"
                            value={formData.q}
                            placeholder="ID, código de barras, SKU o nombre"
                            onChange={(e) => onUpdateField('q', e.target.value)}
                            className="h-9 pl-8 text-sm"
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-3">
                    <div className="grid gap-1.5">
                        <Label htmlFor="ganancias_desde" className={lbl}>
                            Desde
                        </Label>
                        <Input id="ganancias_desde" type="date" value={formData.fecha_desde} onChange={(e) => onUpdateField('fecha_desde', e.target.value)} className="h-9 text-sm" />
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor="ganancias_hasta" className={lbl}>
                            Hasta
                        </Label>
                        <Input
                            id="ganancias_hasta"
                            type="date"
                            value={formData.fecha_hasta}
                            min={formData.fecha_desde || undefined}
                            onChange={(e) => onUpdateField('fecha_hasta', e.target.value)}
                            className="h-9 text-sm"
                        />
                    </div>
                </div>
                <div className="grid gap-1.5 lg:col-span-2">
                    <span className={lbl}>Tipo de precio</span>
                    <Select value={formData.tipo_precio_id} onValueChange={(v) => onUpdateField('tipo_precio_id', v)}>
                        <SelectTrigger className="h-9 w-full text-sm" aria-label="Tipo de precio">
                            <SelectValue placeholder="Todos los tipos" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_VALUE}>Todos los tipos</SelectItem>
                            {tipos_precio.map((t) => (
                                <SelectItem key={t.id} value={t.id.toString()}>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color || '#94a3b8' }} />
                                        {t.nombre}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="grid gap-1.5 lg:col-span-2">
                    <span className={lbl}>Costo</span>
                    <Select value={formData.costo} onValueChange={(v) => onUpdateField('costo', v)}>
                        <SelectTrigger className="h-9 w-full text-sm" aria-label="Costo">
                            <SelectValue placeholder="Todos" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_VALUE}>Todos</SelectItem>
                            <SelectItem value="con_costo">Con costo registrado</SelectItem>
                            <SelectItem value="sin_costo">Sin costo registrado</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-1">
                    <Button type="submit" size="sm" className="h-9 flex-1" disabled={rangoInvertido} title="Filtrar">
                        <Search className="h-3.5 w-3.5" />
                        <span className="lg:sr-only">Filtrar</span>
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={onClear} className="h-9 w-9 shrink-0 p-0" title="Limpiar filtros" aria-label="Limpiar filtros">
                        <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
            {rangoInvertido && (
                <p className="mt-2 flex items-center gap-1 text-xs text-red-600 dark:text-red-400" role="alert">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    La fecha "Desde" no puede ser posterior a "Hasta".
                </p>
            )}
        </form>
    );
}
