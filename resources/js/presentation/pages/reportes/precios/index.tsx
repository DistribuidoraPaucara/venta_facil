import { usePreciosFilters } from '@/application/hooks/usePreciosFilters';
import type { PreciosPageProps } from '@/domain/entities/reportes';
import AppLayout from '@/layouts/app-layout';
import { CountPill } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import { BarChart3, FileText, Sheet } from 'lucide-react';
import { PreciosEstadisticasCard } from './components/PreciosEstadisticasCard';
import { PreciosFiltrosCard } from './components/PreciosFiltrosCard';
import { PreciosTable } from './components/PreciosTable';

export default function ReportePreciosIndex({ cambios, estadisticas, filtros, tipos_precio, usuarios, motivos }: PreciosPageProps) {
    const { formData, handleFilter, clearFilters, updateField, ALL_VALUE } = usePreciosFilters(filtros);

    // Exporta/imprime lo que está aplicado en la URL (no lo que se escribió sin pulsar Filtrar)
    const paramsAplicados = () =>
        new URLSearchParams(Object.entries(filtros).filter(([, v]) => v !== undefined && v !== null && v !== '') as [string, string][]).toString();

    const sinDatos = estadisticas.total_cambios === 0;

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Dashboard', href: '/dashboard' },
                { title: 'Reportes', href: '#' },
                { title: 'Precios', href: '#' },
            ]}
        >
            <Head title="Actualizaciones de precios" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="truncate text-lg font-semibold tracking-tight">Actualizaciones de precios</h1>
                            <CountPill>{cambios.total}</CountPill>
                        </div>
                        <p className="text-sm text-muted-foreground">Cada cambio de precio registrado: anterior → nuevo, motivo y usuario</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {/* El PDF se abre en otra pestaña, listo para imprimir */}
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={sinDatos}
                            onClick={() => window.open('/reportes/precios/pdf?' + paramsAplicados(), '_blank', 'noopener')}
                        >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                        </Button>
                        <Button variant="outline" size="sm" className="h-8" disabled={sinDatos} onClick={() => (window.location.href = '/reportes/precios/export?' + paramsAplicados())}>
                            <Sheet className="h-3.5 w-3.5" />
                            Excel
                        </Button>
                        <Button asChild size="sm" className="h-8">
                            <Link href="/reportes/ganancias">
                                <BarChart3 className="h-3.5 w-3.5" />
                                Ver ganancias
                            </Link>
                        </Button>
                    </div>
                </div>

                <PreciosEstadisticasCard estadisticas={estadisticas} />

                <PreciosFiltrosCard
                    formData={formData}
                    tipos_precio={tipos_precio}
                    usuarios={usuarios}
                    motivos={motivos}
                    ALL_VALUE={ALL_VALUE}
                    onUpdateField={updateField}
                    onFilter={handleFilter}
                    onClear={clearFilters}
                />

                <PreciosTable cambios={cambios} />
            </div>
        </AppLayout>
    );
}
