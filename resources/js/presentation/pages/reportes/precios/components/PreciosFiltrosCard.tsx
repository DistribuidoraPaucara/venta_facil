import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/presentation/components/ui/select';
import { AlertTriangle, RotateCcw, Search } from 'lucide-react';

interface TipoPrecio {
    id: number;
    nombre: string;
    color: string;
}

interface PreciosFiltrosCardProps {
    formData: {
        fecha_desde: string;
        fecha_hasta: string;
        tipo_precio_id: string;
        usuario: string;
        motivo: string;
        variacion: string;
        q: string;
    };
    tipos_precio: TipoPrecio[];
    usuarios: string[];
    motivos: string[];
    ALL_VALUE: string;
    onUpdateField: (key: string, value: string) => void;
    onFilter: () => void;
    onClear: () => void;
}

const lbl = 'text-xs font-medium text-muted-foreground';

/** Filtros densos del historial de precios (se aplican al pulsar Filtrar o Enter). */
export function PreciosFiltrosCard({ formData, tipos_precio, usuarios, motivos, ALL_VALUE, onUpdateField, onFilter, onClear }: PreciosFiltrosCardProps) {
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
                <div className="grid gap-1.5 sm:col-span-2 lg:col-span-6">
                    <Label htmlFor="precios_q" className={lbl}>
                        Producto
                    </Label>
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="precios_q"
                            value={formData.q}
                            placeholder="ID, código de barras, SKU o nombre"
                            onChange={(e) => onUpdateField('q', e.target.value)}
                            className="h-9 pl-8 text-sm"
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-4">
                    <div className="grid gap-1.5">
                        <Label htmlFor="precios_desde" className={lbl}>
                            Desde
                        </Label>
                        <Input id="precios_desde" type="date" value={formData.fecha_desde} onChange={(e) => onUpdateField('fecha_desde', e.target.value)} className="h-9 text-sm" />
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor="precios_hasta" className={lbl}>
                            Hasta
                        </Label>
                        <Input
                            id="precios_hasta"
                            type="date"
                            value={formData.fecha_hasta}
                            min={formData.fecha_desde || undefined}
                            onChange={(e) => onUpdateField('fecha_hasta', e.target.value)}
                            className="h-9 text-sm"
                        />
                    </div>
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-2">
                    <Button type="submit" size="sm" className="h-9 flex-1" disabled={rangoInvertido}>
                        <Search className="h-3.5 w-3.5" />
                        Filtrar
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={onClear} className="h-9 w-9 shrink-0 p-0" title="Limpiar filtros" aria-label="Limpiar filtros">
                        <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                </div>

                <div className="grid gap-1.5 lg:col-span-3">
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
                <div className="grid gap-1.5 lg:col-span-3">
                    <span className={lbl}>Variación</span>
                    <Select value={formData.variacion} onValueChange={(v) => onUpdateField('variacion', v)}>
                        <SelectTrigger className="h-9 w-full text-sm" aria-label="Variación">
                            <SelectValue placeholder="Subidas y bajadas" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_VALUE}>Subidas y bajadas</SelectItem>
                            <SelectItem value="sube">Solo subidas</SelectItem>
                            <SelectItem value="baja">Solo bajadas</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className="grid gap-1.5 lg:col-span-3">
                    <span className={lbl}>Usuario</span>
                    <Select value={formData.usuario} onValueChange={(v) => onUpdateField('usuario', v)}>
                        <SelectTrigger className="h-9 w-full text-sm" aria-label="Usuario">
                            <SelectValue placeholder="Todos los usuarios" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_VALUE}>Todos los usuarios</SelectItem>
                            {usuarios.map((u) => (
                                <SelectItem key={u} value={u}>
                                    {u}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="grid gap-1.5 lg:col-span-3">
                    <span className={lbl}>Motivo</span>
                    <Select value={formData.motivo} onValueChange={(v) => onUpdateField('motivo', v)}>
                        <SelectTrigger className="h-9 w-full text-sm" aria-label="Motivo">
                            <SelectValue placeholder="Todos los motivos" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_VALUE}>Todos los motivos</SelectItem>
                            {motivos.map((m) => (
                                <SelectItem key={m} value={m}>
                                    {m}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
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
