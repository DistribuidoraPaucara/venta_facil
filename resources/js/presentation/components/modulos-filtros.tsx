import { Search, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Input } from '@/presentation/components/ui/input';

export interface FiltrosModulo {
    busqueda: string;
    tipo: 'todos' | 'principal' | 'submenu';
    estado: 'todos' | 'activo' | 'inactivo';
    categoria: string;
    rolRequerido: string;
}

interface ModulosFiltrosProps {
    categorias: string[];
    rolesDisponibles?: string[];
    filtros: FiltrosModulo;
    onChange: (filtros: FiltrosModulo) => void;
    totalResultados: number;
    totalModulos: number;
}

export const FILTROS_VACIOS: FiltrosModulo = { busqueda: '', tipo: 'todos', estado: 'todos', categoria: '', rolRequerido: '' };

/** Control segmentado compacto. */
function Segmentado<T extends string>({ valor, opciones, onChange, etiqueta }: { valor: T; opciones: { v: T; l: string }[]; onChange: (v: T) => void; etiqueta: string }) {
    return (
        <div role="radiogroup" aria-label={etiqueta} className="inline-flex h-7 items-center rounded-md border bg-background p-0.5">
            {opciones.map((o) => (
                <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={valor === o.v}
                    onClick={() => onChange(o.v)}
                    className={cn(
                        'h-full rounded px-2 text-xs transition-colors',
                        valor === o.v ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
                    )}
                >
                    {o.l}
                </button>
            ))}
        </div>
    );
}

const selectCls = 'h-7 max-w-44 rounded-md border border-input bg-background px-2 text-xs shadow-xs';

/** Barra de filtros densa para el listado de módulos del sidebar. */
export function ModulosFiltros({ categorias, rolesDisponibles = [], filtros, onChange, totalResultados, totalModulos }: ModulosFiltrosProps) {
    const set = <K extends keyof FiltrosModulo>(k: K, v: FiltrosModulo[K]) => onChange({ ...filtros, [k]: v });

    const activos = [filtros.busqueda, filtros.tipo !== 'todos', filtros.estado !== 'todos', filtros.categoria, filtros.rolRequerido].filter(Boolean).length;

    return (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2">
            <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                    placeholder="Título o ruta…"
                    value={filtros.busqueda}
                    onChange={(e) => set('busqueda', e.target.value)}
                    onKeyDown={(e) => e.key === 'Escape' && set('busqueda', '')}
                    className="h-7 bg-background pl-7 text-xs"
                    aria-label="Buscar módulo"
                />
            </div>

            <Segmentado
                etiqueta="Tipo"
                valor={filtros.tipo}
                onChange={(v) => set('tipo', v)}
                opciones={[
                    { v: 'todos', l: 'Todos' },
                    { v: 'principal', l: 'Principales' },
                    { v: 'submenu', l: 'Submódulos' },
                ]}
            />
            <Segmentado
                etiqueta="Estado"
                valor={filtros.estado}
                onChange={(v) => set('estado', v)}
                opciones={[
                    { v: 'todos', l: 'Todos' },
                    { v: 'activo', l: 'Activos' },
                    { v: 'inactivo', l: 'Inactivos' },
                ]}
            />

            {categorias.length > 0 && (
                <select value={filtros.categoria} onChange={(e) => set('categoria', e.target.value)} className={selectCls} aria-label="Categoría">
                    <option value="">Todas las categorías</option>
                    {categorias.map((c) => (
                        <option key={c} value={c}>
                            {c}
                        </option>
                    ))}
                </select>
            )}

            {rolesDisponibles.length > 0 && (
                <select value={filtros.rolRequerido} onChange={(e) => set('rolRequerido', e.target.value)} className={cn(selectCls, 'font-mono')} aria-label="Permiso requerido">
                    <option value="">Cualquier permiso</option>
                    {rolesDisponibles.map((r) => (
                        <option key={r} value={r}>
                            {r}
                        </option>
                    ))}
                </select>
            )}

            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                <span>
                    <span className="font-mono tabular-nums">{totalResultados}</span>/<span className="font-mono tabular-nums">{totalModulos}</span>
                </span>
                {activos > 0 && (
                    <button type="button" onClick={() => onChange(FILTROS_VACIOS)} className="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 hover:text-foreground">
                        <X className="h-3 w-3" />
                        Limpiar ({activos})
                    </button>
                )}
            </span>
        </div>
    );
}
