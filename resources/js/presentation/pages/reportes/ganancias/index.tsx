import { useGananciasFilters } from '@/application/hooks/useGananciasFilters';
import type { GananciasPageProps } from '@/domain/entities/reportes';
import AppLayout from '@/layouts/app-layout';
import { CountPill } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link, router } from '@inertiajs/react';
import { AlertTriangle, FileText, Settings2, Sheet, Tag } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { EstadisticasCard } from './components/EstadisticasCard';
import { FiltrosCard } from './components/FiltrosCard';
import { GananciasTable } from './components/GananciasTable';

const BREADCRUMBS = [
    { title: 'Dashboard', href: '/dashboard' },
    { title: 'Reportes', href: '#' },
    { title: 'Ganancias', href: '#' },
];

export default function ReporteGananciasIndex({ ganancias, estadisticas, filtros, tipos_precio, error }: GananciasPageProps) {
    const { formData, handleFilter, clearFilters, updateField, updateFields, getParams, ordenar, ALL_VALUE } = useGananciasFilters(filtros);
    const isFirstRenderRef = useRef(true);

    // Filtrado automático al cambiar las fechas (no en el primer render ni con el rango invertido)
    useEffect(() => {
        if (isFirstRenderRef.current) {
            isFirstRenderRef.current = false;
            return;
        }
        const invertido = formData.fecha_desde && formData.fecha_hasta && formData.fecha_desde > formData.fecha_hasta;
        if ((formData.fecha_desde || formData.fecha_hasta) && !invertido) {
            handleFilter();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [formData.fecha_desde, formData.fecha_hasta]);

    // Mostrar solo los productos sin costo, manteniendo el resto de filtros
    const handleVerSinCosto = () => {
        updateFields({ costo: 'sin_costo' });
        router.get('/reportes/ganancias', { ...getParams(), costo: 'sin_costo' }, { preserveState: true, preserveScroll: true });
    };

    // Excel y PDF usan los filtros y el orden aplicados (vienen del servidor, con el período por defecto)
    const paramsAplicados = () =>
        new URLSearchParams(Object.entries(filtros).filter(([, v]) => v !== undefined && v !== null && v !== '') as [string, string][]).toString();

    if (error) {
        return (
            <AppLayout breadcrumbs={BREADCRUMBS}>
                <Head title="Reporte de ganancias" />
                <div className="flex justify-center p-4 py-12">
                    <div className="w-full max-w-md rounded-lg border border-red-200 bg-card shadow-xs dark:border-red-900/60">
                        <div className="flex items-start gap-3 p-4">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400">
                                <AlertTriangle className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                                <h2 className="text-sm font-semibold">Falta configurar los tipos de precio</h2>
                                <p className="mt-1 text-xs text-muted-foreground">{error}</p>
                                <Button asChild size="sm" className="mt-3 h-8">
                                    <Link href="/tipos-precio">
                                        <Settings2 className="h-3.5 w-3.5" />
                                        Configurar tipos de precio
                                    </Link>
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            </AppLayout>
        );
    }

    const sinDatos = ganancias.total === 0;

    return (
        <AppLayout breadcrumbs={BREADCRUMBS}>
            <Head title="Reporte de ganancias" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="truncate text-lg font-semibold tracking-tight">Reporte de ganancias</h1>
                            <CountPill>{ganancias.total}</CountPill>
                        </div>
                        <p className="text-sm text-muted-foreground">Ventas aprobadas y facturadas, con el costo vigente a la fecha de cada venta</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {/* El PDF se abre en otra pestaña, listo para imprimir */}
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={sinDatos}
                            onClick={() => window.open('/reportes/ganancias/pdf?' + paramsAplicados(), '_blank', 'noopener')}
                        >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                        </Button>
                        <Button variant="outline" size="sm" className="h-8" disabled={sinDatos} onClick={() => (window.location.href = '/reportes/ganancias/export?' + paramsAplicados())}>
                            <Sheet className="h-3.5 w-3.5" />
                            Excel
                        </Button>
                        <Button asChild variant="outline" size="sm" className="h-8">
                            <Link href="/reportes/precios">
                                <Tag className="h-3.5 w-3.5" />
                                Ver precios
                            </Link>
                        </Button>
                    </div>
                </div>

                <EstadisticasCard estadisticas={estadisticas} onVerSinCosto={filtros.costo === 'sin_costo' ? undefined : handleVerSinCosto} />

                <FiltrosCard formData={formData} tipos_precio={tipos_precio} ALL_VALUE={ALL_VALUE} onUpdateField={updateField} onFilter={handleFilter} onClear={clearFilters} />

                <GananciasTable ganancias={ganancias} orden={formData.orden} direccion={formData.direccion} onOrdenar={ordenar} />
            </div>
        </AppLayout>
    );
}
