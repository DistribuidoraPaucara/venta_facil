// Application Layer: Generic container — Enterprise Minimal + Bento + Data-Dense
import { useGenericEntities } from '@/application/hooks/use-generic-entities';
import type { BaseEntity, BaseFormData, BaseService, ModuleConfig } from '@/domain/entities/generic';
import type { Pagination } from '@/domain/entities/shared';
import { cn } from '@/lib/utils';
import { CountPill } from '@/presentation/components/bento/bento-ui';
import GenericPagination from '@/presentation/components/generic/generic-pagination';
import GenericTable from '@/presentation/components/generic/generic-table';
import ModernFilters from '@/presentation/components/generic/modern-filters';
import { Button } from '@/presentation/components/ui/button';
import { Skeleton } from '@/presentation/components/ui/skeleton';
import { Head, Link } from '@inertiajs/react';
import { LayoutGrid, Loader2, Plus, Rows3 } from 'lucide-react';
import { useState, type ReactNode } from 'react';

interface GenericContainerProps<T extends BaseEntity, F extends BaseFormData> {
    entities: Pagination<T> | undefined;
    filters: Record<string, string | number | boolean | null | undefined>;
    config: ModuleConfig<T, F>;
    service: BaseService<T, F>;
    extraData?: { categorias?: { id: number; nombre: string }[]; marcas?: { id: number; nombre: string }[]; [key: string]: unknown };
}

export default function GenericContainer<T extends BaseEntity, F extends BaseFormData>({
    entities,
    filters,
    config,
    service,
    extraData,
}: GenericContainerProps<T, F>) {
    const { isLoading, searchEntities, deleteEntity, navigateToEdit, clearFilters } = useGenericEntities<T, F>(service);

    const [viewMode, setViewMode] = useState<'table' | 'cards'>(config.enableCardView ? 'cards' : 'table');

    // Verificación defensiva para entities
    if (!entities) {
        return (
            <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Cargando datos...
            </div>
        );
    }

    const handleDelete = (entity: T) => {
        deleteEntity(entity, config.singularName);
    };

    const puedeEditar = (extraData as { puedeEditar?: boolean } | undefined)?.puedeEditar ?? true;
    const puedeEliminar = (extraData as { puedeEliminar?: boolean } | undefined)?.puedeEliminar ?? true;

    const renderCards = () => {
        if (!config.cardRenderer) return null;
        if (isLoading) {
            return (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="space-y-2.5 rounded-lg border bg-card p-3">
                            <Skeleton className="h-28 w-full rounded-md" />
                            <Skeleton className="h-4 w-3/4" />
                            <div className="flex gap-2">
                                <Skeleton className="h-3 w-12" />
                                <Skeleton className="h-3 w-16" />
                            </div>
                        </div>
                    ))}
                </div>
            );
        }
        if (!entities.data.length) {
            return (
                <div className="rounded-lg border border-dashed bg-card px-4 py-10 text-center">
                    <p className="text-sm font-medium">No hay {config.pluralName}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Agrega tu primer {config.singularName} para empezar.</p>
                    <Button asChild size="sm" className="mt-4">
                        <Link href={service.createUrl()}>
                            <Plus className="h-4 w-4" />
                            Nuevo {config.singularName}
                        </Link>
                    </Button>
                </div>
            );
        }
        return (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {entities.data.map((entity) => (
                    <div key={entity.id}>{config.cardRenderer!(entity, { onEdit: navigateToEdit, onDelete: handleDelete }, extraData)}</div>
                ))}
            </div>
        );
    };

    return (
        <>
            <Head title={config.displayName} />
            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="truncate text-lg font-semibold tracking-tight">{config.displayName}</h1>
                            <CountPill>{entities.total ?? 0}</CountPill>
                        </div>
                        {config.description && <p className="text-sm text-muted-foreground">{config.description}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {extraData?.headerActions as ReactNode}
                        {config.enableCardView && (
                            <div className="flex h-8 items-center rounded-md border bg-card p-0.5" role="group" aria-label="Modo de vista">
                                {(
                                    [
                                        { mode: 'cards', label: 'Tarjetas', icon: LayoutGrid },
                                        { mode: 'table', label: 'Tabla', icon: Rows3 },
                                    ] as const
                                ).map(({ mode, label, icon: Icon }) => (
                                    <button
                                        key={mode}
                                        type="button"
                                        onClick={() => setViewMode(mode)}
                                        aria-pressed={viewMode === mode}
                                        className={cn(
                                            'flex h-full items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                                            viewMode === mode ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        {label}
                                    </button>
                                ))}
                            </div>
                        )}
                        <Button asChild size="sm">
                            <Link href={service.createUrl()}>
                                <Plus className="h-4 w-4" />
                                Nuevo {config.singularName}
                            </Link>
                        </Button>
                    </div>
                </div>

                {/* Filtros */}
                {config.indexFilters && (
                    <ModernFilters
                        config={config.indexFilters}
                        currentFilters={filters as Record<string, string | number | boolean | undefined>}
                        onApplyFilters={(newFilters) => searchEntities(newFilters)}
                        onResetFilters={clearFilters}
                        extraData={extraData}
                        isLoading={isLoading}
                    />
                )}

                {/* Datos */}
                {viewMode === 'table' ? (
                    <GenericTable<T>
                        entities={entities.data}
                        columns={config.tableColumns}
                        onEdit={navigateToEdit}
                        onDelete={handleDelete}
                        entityName={config.singularName}
                        isLoading={isLoading}
                        puedeEditar={puedeEditar}
                        puedeEliminar={puedeEliminar}
                    />
                ) : (
                    renderCards()
                )}

                {/* Paginación */}
                {entities.links && entities.total > 0 && (
                    <div className="flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-muted-foreground tabular-nums">
                            <span className="font-medium text-foreground">{entities.from}</span>–<span className="font-medium text-foreground">{entities.to}</span> de{' '}
                            <span className="font-medium text-foreground">{entities.total}</span>
                            {entities.last_page > 1 && (
                                <span className="ml-2 border-l pl-2">
                                    Página {entities.current_page} de {entities.last_page}
                                </span>
                            )}
                        </p>
                        <GenericPagination links={entities.links} isLoading={isLoading} />
                    </div>
                )}
            </div>
        </>
    );
}
