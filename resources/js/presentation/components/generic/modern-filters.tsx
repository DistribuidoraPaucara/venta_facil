// Modern Filters — Enterprise Minimal + Data-Dense (búsqueda, filtros avanzados y chips removibles)
import React, { useCallback } from 'react';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Filter, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import SearchSelect from '@/presentation/components/ui/search-select';
import { useEntitySelect } from '@/presentation/hooks/use-search-select';
import type { FilterField, IndexFiltersConfig } from '@/domain/entities/generic';
import type { Filters } from '@/domain/entities/shared';

interface ModernFiltersProps {
    config: IndexFiltersConfig;
    currentFilters: Filters;
    onApplyFilters: (filters: Filters) => void;
    onResetFilters: () => void;
    extraData?: Record<string, unknown>;
    isLoading?: boolean;
    className?: string;
}

export default function ModernFilters({
    config,
    currentFilters,
    onApplyFilters,
    onResetFilters,
    extraData,
    className
}: ModernFiltersProps) {
    const [filters, setFilters] = React.useState<Filters>(currentFilters);
    const [mostrarFiltrosAvanzados, setMostrarFiltrosAvanzados] = React.useState(false); // 🆕 Siempre empiezan cerrados
    const [searchQuery, setSearchQuery] = React.useState<string>(String(currentFilters.q || ''));


    // Prepare SearchSelect data for specific filters
    const categoriasData = React.useMemo(() => {
        return (extraData?.categorias as { id: number; nombre: string }[]) || [];
    }, [extraData?.categorias]);

    const marcasData = React.useMemo(() => {
        return (extraData?.marcas as { id: number; nombre: string }[]) || [];
    }, [extraData?.marcas]);

    const localidadesData = React.useMemo(() => {
        return (extraData?.localidades as { id: number; nombre: string; codigo: string }[]) || [];
    }, [extraData?.localidades]);

    const categoriasSelect = useEntitySelect(categoriasData);
    const marcasSelect = useEntitySelect(marcasData);
    const localidadesSelect = useEntitySelect(localidadesData);

    // Sync local state with external filters
    React.useEffect(() => {
        setFilters(currentFilters);
        setSearchQuery(String(currentFilters.q || ''));
    }, [currentFilters]);

    const handleFilterChange = useCallback((key: string, value: string | number | boolean | undefined) => {
        setFilters(prev => ({
            ...prev,
            [key]: value === 'all' || value === '' ? undefined : value
        }));
    }, []);

    // ✅ Actualizar texto de búsqueda (SIN ejecutar búsqueda automáticamente)
    const handleSearchChange = useCallback((query: string) => {
        setSearchQuery(query);
    }, []);

    // ✅ Ejecutar búsqueda al presionar Enter o al hacer click en el botón
    const handleSearchSubmit = useCallback(() => {
        const filtrosParaBusqueda = {
            ...Object.fromEntries(
                Object.entries(filters).filter(([key, value]) =>
                    key !== 'q' && value !== '' && value != null
                )
            ),
            q: searchQuery
        };
        onApplyFilters(filtrosParaBusqueda);
    }, [filters, searchQuery, onApplyFilters]);

    // ✅ Handler para Enter en el input
    const handleSearchKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleSearchSubmit();
        }
    }, [handleSearchSubmit]);


    const aplicarFiltros = useCallback(() => {
        const filtrosLimpios = Object.fromEntries(
            Object.entries({ ...filters, q: searchQuery }).filter(([, value]) => value !== '' && value != null)
        );
        onApplyFilters(filtrosLimpios);
    }, [filters, searchQuery, onApplyFilters]);

    const limpiarFiltros = useCallback(() => {
        setFilters({});
        setSearchQuery('');
        onResetFilters();
    }, [onResetFilters]);

    const hayFiltrosActivos = Object.values({ ...filters, q: searchQuery }).some(value =>
        value !== '' && value != null
    );

    // Contar filtros activos (sin incluir búsqueda rápida)
    const contadorFiltrosActivos = Object.entries(filters).filter(([key, value]) =>
        key !== 'q' && key !== 'order_by' && key !== 'order_dir' && value !== '' && value != null
    ).length;

    // Quitar un filtro activo (chip) y volver a buscar
    const quitarFiltro = (key: string) => {
        // Parte de los filtros ya aplicados (no de cambios sin aplicar en el panel)
        const next: Filters = { ...currentFilters };
        delete next[key];
        let q = String(currentFilters.q || '');
        if (key === 'q') {
            q = '';
            setSearchQuery('');
        }
        delete next.q;
        setFilters(next);
        onApplyFilters(Object.fromEntries(Object.entries({ ...next, q }).filter(([, v]) => v !== '' && v != null)));
    };

    const renderFilterField = (field: FilterField) => {
        const value = filters[field.key];
        const fieldId = `filter-${field.key}`;

        switch (field.type) {
            case 'select': {
                const options = field.extraDataKey
                    ? (extraData?.[field.extraDataKey] as { id: number; nombre: string }[]) || []
                    : field.options || [];

                // Use SearchSelect for categoria_id, marca_id, and localidad_id
                const shouldUseSearchSelect = field.extraDataKey &&
                    (field.key === 'categoria_id' || field.key === 'marca_id' || field.key === 'localidad_id') &&
                    Array.isArray(options) && options.length > 0;

                if (shouldUseSearchSelect) {
                    let searchSelectOptions: Array<{ value: string | number; label: string; description?: string }>;

                    if (field.key === 'categoria_id') {
                        searchSelectOptions = categoriasSelect.filteredOptions;
                    } else if (field.key === 'marca_id') {
                        searchSelectOptions = marcasSelect.filteredOptions;
                    } else if (field.key === 'localidad_id') {
                        searchSelectOptions = localidadesSelect.filteredOptions;
                    } else {
                        searchSelectOptions = [];
                    }

                    return (
                        <div key={field.key} className="grid gap-1.5">
                            <Label htmlFor={fieldId} className="text-xs font-medium text-muted-foreground">
                                {field.label}
                            </Label>
                            <SearchSelect
                                id={fieldId}
                                placeholder={field.placeholder}
                                value={value ? String(value) : ''}
                                options={searchSelectOptions}
                                onChange={(val) => handleFilterChange(field.key, val)}
                                allowClear={true}
                                emptyText={`No hay ${field.label.toLowerCase()} disponibles`}
                            />
                        </div>
                    );
                }

                // Standard Select for other cases
                return (
                    <div key={field.key} className="grid gap-1.5">
                        <Label htmlFor={fieldId} className="text-xs font-medium text-muted-foreground">
                            {field.label}
                        </Label>
                        <SearchSelect
                            id={fieldId}
                            placeholder={field.placeholder}
                            value={value ? String(value) : ''}
                            options={field.extraDataKey ?
                                (options as { id: number; nombre: string }[]).map(opt => ({
                                    value: opt.id,
                                    label: opt.nombre
                                })) :
                                field.options?.map(opt => ({
                                    value: opt.value,
                                    label: opt.label
                                })) || []
                            }
                            onChange={(val) => handleFilterChange(field.key, val)}
                            allowClear={true}
                            emptyText={`No hay ${field.label.toLowerCase()} disponibles`}
                        />
                    </div>
                );
            }

            case 'boolean': {
                return (
                    <div key={field.key} className="grid gap-1.5">
                        <Label htmlFor={fieldId} className="text-xs font-medium text-muted-foreground">
                            {field.label}
                        </Label>
                        <SearchSelect
                            id={fieldId}
                            placeholder={field.placeholder}
                            value={value !== undefined ? String(value) : ''}
                            options={field.options?.map(o => ({ value: String(o.value), label: o.label })) ?? [
                                { value: '1', label: 'Activos' },
                                { value: '0', label: 'Inactivos' },
                            ]}
                            onChange={(val) => handleFilterChange(field.key, val)}
                            allowClear={true}
                            emptyText="No hay estados disponibles"
                        />
                    </div>
                );
            }

            case 'text':
            case 'number': {
                return (
                    <div key={field.key} className="grid gap-1.5">
                        <Label htmlFor={fieldId} className="text-xs font-medium text-muted-foreground">
                            {field.label}
                        </Label>
                        <Input
                            id={fieldId}
                            type={field.type}
                            value={String(value || '')}
                            onChange={(e) => handleFilterChange(field.key, e.target.value)}
                            placeholder={field.placeholder}
                            min={field.type === 'number' ? '0' : undefined}
                        />
                    </div>
                );
            }

            case 'date': {
                return (
                    <div key={field.key} className="grid gap-1.5">
                        <Label htmlFor={fieldId} className="text-xs font-medium text-muted-foreground">
                            {field.label}
                        </Label>
                        <Input
                            id={fieldId}
                            type="date"
                            value={String(value || '')}
                            onChange={(e) => handleFilterChange(field.key, e.target.value)}
                            placeholder={field.placeholder}
                        />
                    </div>
                );
            }

            default:
                return null;
        }
    };

    // Opciones de ordenamiento
    const opcionesOrden = config.sortOptions || [
        { value: 'created_at', label: 'Fecha de creación' },
        { value: 'id', label: 'ID' },
    ];

    const chips: { key: string; label: string; value: string }[] = [];
    // Chips = filtros aplicados en el servidor (currentFilters)
    if (currentFilters.q) chips.push({ key: 'q', label: 'Búsqueda', value: String(currentFilters.q) });
    Object.entries(currentFilters).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '' || key === 'q' || key === 'order_by' || key === 'order_dir') return;
        const field = config.filters.find((f) => f.key === key);
        if (!field) return;
        let displayValue = String(value);
        if (field.type === 'select' && field.extraDataKey) {
            const options = extraData?.[field.extraDataKey] as { id: number; nombre: string }[] | undefined;
            displayValue = options?.find((opt) => opt.id === Number(value))?.nombre || displayValue;
        } else if (field.type === 'select' && field.options) {
            displayValue = field.options.find((o) => String(o.value) === String(value))?.label ?? displayValue;
        } else if (field.type === 'boolean') {
            displayValue = field.options?.find((o) => String(o.value) === String(value))?.label ?? (value === '1' ? 'Activos' : 'Inactivos');
        }
        chips.push({ key, label: field.label, value: displayValue });
    });

    return (
        <div className={cn('rounded-lg border bg-card shadow-xs', className)}>
            {/* Barra de búsqueda */}
            <div className="flex flex-wrap items-center gap-2 p-2">
                <div className="relative min-w-48 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="text"
                        placeholder="Buscar… (Enter)"
                        value={searchQuery}
                        onChange={(e) => handleSearchChange(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        className="h-8 pr-8 pl-8 text-sm"
                        aria-label="Buscar"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => handleSearchChange('')}
                            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                            aria-label="Borrar texto"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}
                </div>
                <Button type="button" size="sm" onClick={handleSearchSubmit} className="h-8">
                    <Search className="h-3.5 w-3.5" />
                    Buscar
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMostrarFiltrosAvanzados(!mostrarFiltrosAvanzados)}
                    aria-expanded={mostrarFiltrosAvanzados}
                    className={cn('h-8', mostrarFiltrosAvanzados && 'bg-muted')}
                >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filtros
                    {contadorFiltrosActivos > 0 && (
                        <span className="ml-0.5 rounded bg-primary px-1.5 font-mono text-[10px] leading-4 text-primary-foreground tabular-nums">
                            {contadorFiltrosActivos}
                        </span>
                    )}
                </Button>
                {hayFiltrosActivos && (
                    <Button type="button" variant="ghost" size="sm" onClick={limpiarFiltros} className="h-8 text-muted-foreground">
                        <RotateCcw className="h-3.5 w-3.5" />
                        Limpiar
                    </Button>
                )}
            </div>

            {/* Filtros avanzados */}
            {mostrarFiltrosAvanzados && (
                <div className="space-y-3 border-t p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {config.filters.map((field) => renderFilterField(field))}
                        <div className="grid gap-1.5">
                            <Label htmlFor="sort_by" className="text-xs font-medium text-muted-foreground">
                                Ordenar por
                            </Label>
                            <SearchSelect
                                id="sort_by"
                                placeholder="Campo de ordenamiento"
                                value={String(filters.order_by || opcionesOrden[0]?.value || 'id')}
                                options={opcionesOrden}
                                onChange={(value) => handleFilterChange('order_by', String(value))}
                                allowClear={false}
                            />
                        </div>
                        <div className="grid gap-1.5">
                            <Label htmlFor="sort_dir" className="text-xs font-medium text-muted-foreground">
                                Dirección
                            </Label>
                            <SearchSelect
                                id="sort_dir"
                                placeholder="Dirección"
                                value={String(filters.order_dir || 'desc')}
                                options={[
                                    { value: 'asc', label: 'Ascendente' },
                                    { value: 'desc', label: 'Descendente' },
                                ]}
                                onChange={(value) => handleFilterChange('order_dir', String(value))}
                                allowClear={false}
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2 border-t pt-3">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setMostrarFiltrosAvanzados(false)}>
                            Cerrar
                        </Button>
                        <Button type="button" size="sm" onClick={aplicarFiltros}>
                            <Filter className="h-3.5 w-3.5" />
                            Aplicar filtros
                        </Button>
                    </div>
                </div>
            )}

            {/* Filtros activos (removibles) */}
            {chips.length > 0 && !mostrarFiltrosAvanzados && (
                <div className="flex flex-wrap items-center gap-1.5 border-t px-2 py-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">Activos:</span>
                    {chips.map((chip) => (
                        <span key={chip.key} className="inline-flex items-center gap-1 rounded-md border bg-muted/50 py-0.5 pr-0.5 pl-2 text-[11px]">
                            <span className="text-muted-foreground">{chip.label}:</span>
                            <span className="font-medium">{chip.value}</span>
                            <button
                                type="button"
                                onClick={() => quitarFiltro(chip.key)}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                aria-label={`Quitar filtro ${chip.label}`}
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}
