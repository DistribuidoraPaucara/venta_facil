import { Head, Link, usePage, router } from '@inertiajs/react';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import AppLayout from '@/layouts/app-layout';
import { useAuth } from '@/application/hooks/use-auth';
import { useCajaWarning } from '@/application/hooks/use-caja-warning';
import FiltrosVentasComponent from '@/presentation/components/ventas/filtros-ventas';
import EstadisticasVentasComponent from '@/presentation/components/ventas/estadisticas-ventas';
import TablaVentas from '@/presentation/components/ventas/tabla-ventas';
import { AlertSinCaja } from '@/presentation/components/cajas/alert-sin-caja';
import { ImprimirVentasButton } from '@/presentation/components/impresion/ImprimirVentasButton';
import { cn } from '@/lib/utils';
import { BentoCard, PageHeader } from '@/presentation/components/bento/bento-ui';
import { estadoCompraUI } from '@/presentation/components/compras/estado-compra';
import { Button } from '@/presentation/components/ui/button';
import { Plus, Receipt } from 'lucide-react';

// Importar tipos del domain
import type {
    Venta,
    FiltrosVentas,
    EstadisticasVentas,
    DatosParaFiltrosVentas
} from '@/domain/entities/ventas';
import type { Pagination } from '@/domain/entities/shared';

interface PageProps extends InertiaPageProps {
    ventas: Pagination<Venta>;
    filtros: FiltrosVentas;
    estadisticas: EstadisticasVentas;
    datosParaFiltros?: DatosParaFiltrosVentas;
}

export default function VentasIndex() {
    const { props } = usePage<PageProps>();
    const { can } = useAuth();
    const { shouldShowBanner } = useCajaWarning();

    const ventas = props.ventas;
    const filtros = props.filtros || {};
    const estadisticas = props.estadisticas;
    const datosParaFiltros = props.datosParaFiltros || {
        clientes: [],
        estados_documento: [],
        monedas: [],
        usuarios: []
    };

    // Pestañas de estado: contadores con los demás filtros aplicados (los calcula el backend)
    const ESTADOS_PESTANAS = ['BORRADOR', 'PENDIENTE', 'APROBADO', 'FACTURADO', 'ANULADO', 'CANCELADO'];
    const ESTADOS_SIEMPRE_VISIBLES = ['BORRADOR', 'APROBADO', 'ANULADO'];
    const cantidadDe = (e: object) => Number((e as { cantidad?: number }).cantidad ?? 0);
    const estadosConConteo = (datosParaFiltros.estados_documento ?? [])
        .filter((e) => ESTADOS_PESTANAS.includes(e.codigo ?? '') && (ESTADOS_SIEMPRE_VISIBLES.includes(e.codigo ?? '') || cantidadDe(e) > 0))
        .sort((a, b) => ESTADOS_PESTANAS.indexOf(a.codigo ?? '') - ESTADOS_PESTANAS.indexOf(b.codigo ?? ''));
    const totalTodas = (datosParaFiltros.estados_documento ?? []).reduce((sum, e) => sum + cantidadDe(e), 0);
    const estadoActivo = filtros.estado_documento_id ? String(filtros.estado_documento_id) : '';

    // Cambia de pestaña conservando los demás filtros (y volviendo a la página 1)
    const elegirEstado = (estadoId: string) => {
        const params = new URLSearchParams(window.location.search);
        params.delete('page');
        if (estadoId) params.set('estado_documento_id', estadoId);
        else params.delete('estado_documento_id');
        // Sin fechas = todas las fechas (igual que el botón "Todas")
        if (!params.get('fecha_desde') && !params.get('fecha_hasta')) params.set('todas', '1');
        router.visit(`/ventas?${params.toString()}`);
    };

    // 🔍 Handler para cambios en filtros
    const handleFiltrosChange = (nuevosFiltros: FiltrosVentas) => {
        const params = new URLSearchParams();

        // ✅ Búsqueda por ID o Número
        if (nuevosFiltros.id) params.append('id', nuevosFiltros.id.toString());
        if (nuevosFiltros.numero) params.append('numero', nuevosFiltros.numero);

        // Agregar solo filtros que tienen valor
        if (nuevosFiltros.buscar) params.append('buscar', nuevosFiltros.buscar);
        if (nuevosFiltros.cliente_id) params.append('cliente_id', nuevosFiltros.cliente_id.toString());
        if (nuevosFiltros.estado_documento_id) params.append('estado_documento_id', nuevosFiltros.estado_documento_id.toString());
        if (nuevosFiltros.usuario_id) params.append('usuario_id', nuevosFiltros.usuario_id.toString());
        if (nuevosFiltros.fecha_desde) params.append('fecha_desde', nuevosFiltros.fecha_desde);
        if (nuevosFiltros.fecha_hasta) params.append('fecha_hasta', nuevosFiltros.fecha_hasta);
        if (nuevosFiltros.monto_min) params.append('monto_min', nuevosFiltros.monto_min.toString());
        if (nuevosFiltros.monto_max) params.append('monto_max', nuevosFiltros.monto_max.toString());
        if (nuevosFiltros.moneda_id) params.append('moneda_id', nuevosFiltros.moneda_id.toString());
        if (nuevosFiltros.tipo_pago_id) params.append('tipo_pago_id', nuevosFiltros.tipo_pago_id.toString());
        if (nuevosFiltros.preventista_id) params.append('preventista_id', nuevosFiltros.preventista_id.toString());

        // ✅ NUEVO: Agregar parámetros de ordenamiento
        if (nuevosFiltros.sort_by) params.append('sort_by', nuevosFiltros.sort_by);
        if (nuevosFiltros.sort_order) params.append('sort_order', nuevosFiltros.sort_order);

        // Sin fechas = todas las fechas. Sin esto, buscar sin filtros (o Limpiar) volvía a "solo hoy",
        // que el backend aplica solo cuando no se pidió nada explícitamente (primera carga)
        if (!nuevosFiltros.fecha_desde && !nuevosFiltros.fecha_hasta) params.append('todas', '1');

        const queryString = params.toString();
        const url = queryString ? `/ventas?${queryString}` : '/ventas';

        router.visit(url);
    };

    const pestanas = [
        { id: '', codigo: '', nombre: 'Todas', cantidad: totalTodas },
        ...estadosConConteo.map((e) => ({ id: String(e.id), codigo: e.codigo ?? '', nombre: e.nombre, cantidad: cantidadDe(e) })),
    ];

    return (
        <AppLayout breadcrumbs={[{ title: 'Ventas', href: '/ventas' }]}>
            <Head title="Ventas" />

            <div className="space-y-3 p-3 md:p-4">
                {/* Aviso: caja sin abrir */}
                {shouldShowBanner && <AlertSinCaja onAbrir={() => router.visit('/cajas')} onVerCajas={() => router.visit('/cajas')} />}

                <PageHeader
                    title="Ventas"
                    description="Ventas registradas. Por defecto se muestran las de hoy; usa «Todas» o un rango de fechas para ver más."
                    actions={
                        <>
                            {ventas.data && ventas.data.length > 0 && <ImprimirVentasButton ventas={ventas.data} filtros={filtros} className="h-8 text-sm" />}
                            {can('ventas.create') && (
                                <Button asChild size="sm" className="h-8 gap-1.5">
                                    <Link href="/ventas/create">
                                        <Plus className="h-3.5 w-3.5" /> Nueva venta
                                    </Link>
                                </Button>
                            )}
                        </>
                    }
                />

                {/* Indicadores */}
                {estadisticas && estadisticas.total_ventas !== undefined && <EstadisticasVentasComponent estadisticas={estadisticas} />}

                {/* Filtros */}
                <FiltrosVentasComponent filtros={filtros} datosParaFiltros={datosParaFiltros} onFiltrosChange={handleFiltrosChange} />

                <BentoCard
                    title="Listado"
                    icon={Receipt}
                    accent="emerald"
                    bodyClassName="p-0"
                    aside={
                        <span className="text-xs text-muted-foreground tabular-nums">
                            {ventas.total > 0 ? `${ventas.from}–${ventas.to} de ${ventas.total}` : 'Sin resultados'}
                        </span>
                    }
                >
                    {/* Pestañas de estado: color del estado cuando está activa; contador con los demás filtros aplicados */}
                    {estadosConConteo.length > 0 && (
                        <div role="tablist" aria-label="Filtrar por estado" className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
                            {pestanas.map((pestana) => {
                                const activa = estadoActivo === pestana.id;
                                const ui = pestana.codigo ? estadoCompraUI(pestana.codigo) : null;
                                const Icono = ui?.icon;
                                return (
                                    <button
                                        key={pestana.id || 'todas'}
                                        type="button"
                                        role="tab"
                                        aria-selected={activa}
                                        onClick={() => elegirEstado(pestana.id)}
                                        className={cn(
                                            'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors',
                                            activa
                                                ? ui
                                                    ? ui.className
                                                    : 'border-transparent bg-primary text-primary-foreground'
                                                : 'border-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                                        )}
                                    >
                                        {Icono && <Icono className="h-3 w-3" />}
                                        {pestana.nombre}
                                        <span className={cn('rounded px-1 font-mono text-[10px] tabular-nums', activa ? 'bg-background/60 text-foreground' : 'bg-muted')}>
                                            {pestana.cantidad}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    <TablaVentas ventas={ventas} filtros={filtros} />
                </BentoCard>
            </div>
        </AppLayout>
    );
}
