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
import { Plus } from 'lucide-react';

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
    console.log('🚀 ~ file: index.tsx:26 ~ VentasIndex ~ ventas:', ventas);
    const filtros = props.filtros || {};
    console.log('🔍 [Index.tsx] Filtros que llegan del backend:', {
        filtros_raw: props.filtros,
        filtros_parsed: filtros,
        tiene_filtros_activos: Object.values(filtros).some(v => v !== undefined && v !== null && v !== ''),
        filtros_activos: Object.fromEntries(
            Object.entries(filtros).filter(([_, v]) => v !== undefined && v !== null && v !== '')
        ),
    });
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
        console.log('🔄 [Index] Filtros cambiados:', nuevosFiltros);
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

        console.log('📍 Navegando a:', url);
        router.visit(url);
    };

    return (
        <AppLayout breadcrumbs={[{ title: 'Ventas', href: '/ventas' }]}>
            <Head title="Ventas" />

            <div className="space-y-2 p-2">
                {/* Banner de advertencia - caja sin abrir */}
                {shouldShowBanner && (
                    <div className="mb-4">
                        <AlertSinCaja
                            onAbrir={() => router.visit('/cajas')}
                            onVerCajas={() => router.visit('/cajas')}
                        />
                    </div>
                )}

                {/* Header */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Ventas</h1>
                        <p className="text-gray-600 dark:text-gray-400">
                            {ventas.total > 0
                                ? `${ventas.from}-${ventas.to} de ${ventas.total} ventas`
                                : 'No se encontraron ventas'}
                        </p>
                    </div>

                    <div className="flex items-center gap-1">
                        {ventas.data && ventas.data.length > 0 && (
                            <ImprimirVentasButton
                                ventas={ventas.data}
                                filtros={filtros}
                            />
                        )}
                        {can('ventas.create') && (
                            <Link
                                href="/ventas/create"
                                className="inline-flex items-center px-4 py-2 bg-blue-600 border border-transparent rounded-md font-semibold text-xs text-white uppercase tracking-widest hover:bg-blue-700 focus:bg-blue-700 active:bg-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition ease-in-out duration-150"
                            >
                                <Plus className="w-4 h-4 mr-2" />
                                Nueva venta
                            </Link>
                        )}
                    </div>
                </div>

                {/* Estadísticas */}
                {estadisticas && estadisticas.total_ventas !== undefined && (
                    <EstadisticasVentasComponent estadisticas={estadisticas} />
                )}

                {/* Filtros */}
                <FiltrosVentasComponent
                    filtros={filtros}
                    datosParaFiltros={datosParaFiltros}
                    onFiltrosChange={handleFiltrosChange}
                />

                {/* Pestañas de estado con conteo */}
                {estadosConConteo.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                        {[
                            { id: '', nombre: 'Todas', cantidad: totalTodas },
                            ...estadosConConteo.map((e) => ({ id: String(e.id), nombre: e.nombre, cantidad: cantidadDe(e) })),
                        ].map((pestana) => (
                            <button
                                key={pestana.id || 'todas'}
                                type="button"
                                onClick={() => elegirEstado(pestana.id)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                                    estadoActivo === pestana.id
                                        ? 'border-blue-600 bg-blue-600 text-white'
                                        : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800'
                                }`}
                            >
                                {pestana.nombre} ({pestana.cantidad})
                            </button>
                        ))}
                    </div>
                )}

                {/* Tabla de ventas */}
                <TablaVentas
                    ventas={ventas}
                    filtros={filtros}
                />
            </div>
        </AppLayout>
    );
}
