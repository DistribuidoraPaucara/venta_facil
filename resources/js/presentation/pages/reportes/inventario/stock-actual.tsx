import { useStockRealTimeSearch } from '@/application/hooks/useStockRealTimeSearch';
import type { StockPageProps } from '@/domain/entities/reportes';
import AppLayout from '@/layouts/app-layout';
import { formatNumber } from '@/lib/inventario.utils';
import { BentoGrid, CountPill, StatTile } from '@/presentation/components/bento/bento-ui';
import { Head } from '@inertiajs/react';
import { AlertCircle, Boxes, Package2, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ExportButtons } from './stock-actual/components/ExportButtons';
import { StockFiltrosCard } from './stock-actual/components/StockFiltrosCard';
import { StockTable } from './stock-actual/components/StockTable';

interface ReporteProps extends StockPageProps {
    marcas?: { id: number; nombre: string }[];
}

export default function ReporteStockActual({ stock, estadisticas, almacenes, categorias, marcas = [], proveedores = [] }: ReporteProps) {
    const { filters, results, isLoading, error, updateFilters, goToPage, changePerPage, clearFilters } = useStockRealTimeSearch(300);
    const [displayStock, setDisplayStock] = useState(stock);

    // Resultados de la búsqueda en tiempo real; al limpiar filtros (results = null) se vuelve a la carga inicial
    useEffect(() => {
        if (results?.data) {
            setDisplayStock({
                ...stock,
                data: results.data,
                total: results.pagination.total,
                per_page: results.pagination.per_page,
                current_page: results.pagination.current_page,
                last_page: results.pagination.last_page,
            });
        } else if (results === null) {
            setDisplayStock(stock);
        }
    }, [results, stock]);

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Dashboard', href: '/dashboard' },
                { title: 'Reportes', href: '#' },
                { title: 'Stock Actual', href: '#' },
            ]}
        >
            <Head title="Reporte de Stock Actual" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="truncate text-lg font-semibold tracking-tight">Stock actual</h1>
                            <CountPill>{formatNumber(displayStock.total)}</CountPill>
                        </div>
                        <p className="text-sm text-muted-foreground">Existencias por producto y almacén</p>
                    </div>
                    <ExportButtons reportType="stock-actual" filters={filters} />
                </div>

                {/* KPIs (toda la empresa, no dependen de los filtros) */}
                {estadisticas && (
                    <BentoGrid className="grid-cols-2 md:grid-cols-8">
                        <StatTile
                            label="Productos con stock"
                            value={formatNumber(estadisticas.total_productos)}
                            icon={Package2}
                            className="md:col-span-2"
                        />
                        <StatTile label="Unidades en stock" value={formatNumber(estadisticas.total_stock)} icon={Boxes} className="md:col-span-2" />
                        <StatTile
                            label="Stock bajo"
                            value={
                                <span className={estadisticas.productos_stock_bajo > 0 ? 'text-red-600 dark:text-red-400' : undefined}>
                                    {formatNumber(estadisticas.productos_stock_bajo)}
                                </span>
                            }
                            hint="Bajo el stock mínimo"
                            icon={TrendingDown}
                            className="md:col-span-2"
                        />
                        <StatTile
                            label="Stock alto"
                            value={
                                <span className={estadisticas.productos_stock_alto > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}>
                                    {formatNumber(estadisticas.productos_stock_alto)}
                                </span>
                            }
                            hint="Sobre el stock máximo"
                            icon={TrendingUp}
                            className="md:col-span-2"
                        />
                    </BentoGrid>
                )}

                {/* Filtros */}
                <StockFiltrosCard
                    filters={filters}
                    almacenes={almacenes}
                    categorias={categorias}
                    marcas={marcas}
                    proveedores={proveedores}
                    onUpdateField={updateFilters}
                    onClear={clearFilters}
                    isLoading={isLoading}
                />

                {/* Error de búsqueda: nunca dejar la tabla "vacía" en silencio */}
                {error && (
                    <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        No se pudo actualizar la búsqueda. Se muestran los últimos resultados. ({error})
                    </div>
                )}

                {/* Tabla */}
                <StockTable stock={displayStock} isLoading={isLoading} onPageChange={goToPage} onPerPageChange={changePerPage} />
            </div>
        </AppLayout>
    );
}
