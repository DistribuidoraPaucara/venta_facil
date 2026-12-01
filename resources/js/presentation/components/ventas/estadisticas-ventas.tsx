import { formatCurrency } from '@/lib/utils';
import type { EstadisticasVentas } from '@/domain/entities/ventas';

interface EstadisticasVentasProps {
    estadisticas: EstadisticasVentas;
}

const ETIQUETA = 'text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400';
const PANEL = 'bg-white p-4 dark:bg-gray-900';

export default function EstadisticasVentasComponent({ estadisticas }: EstadisticasVentasProps) {
    const indicadores = [
        { name: 'Total ventas', value: estadisticas.total_ventas.toLocaleString(), color: 'text-gray-900 dark:text-gray-100' },
        { name: 'Ventas hoy', value: estadisticas.ventas_hoy.toLocaleString(), color: 'text-emerald-700 dark:text-emerald-300' },
        { name: 'Monto total', value: formatCurrency(estadisticas.monto_total), color: 'text-gray-900 dark:text-gray-100' },
        { name: 'Monto hoy', value: formatCurrency(estadisticas.monto_hoy), color: 'text-emerald-700 dark:text-emerald-300' },
        { name: 'Promedio por venta', value: formatCurrency(estadisticas.promedio_venta), color: 'text-amber-700 dark:text-amber-300' },
        { name: 'Clientes activos', value: estadisticas.clientes_activos.toLocaleString(), color: 'text-sky-700 dark:text-sky-300' },
    ];

    const delMes = [
        { name: 'Productos vendidos', value: estadisticas.productos_vendidos.toLocaleString() },
        { name: 'Monto del mes', value: formatCurrency(estadisticas.monto_mes) },
        { name: 'Ventas del mes', value: estadisticas.ventas_mes.toLocaleString() },
    ];

    return (
        <div className="space-y-3">
            {/* Indicadores (bento) */}
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg shadow-sm border border-gray-200 bg-gray-200 dark:border-gray-800 dark:bg-gray-800 md:grid-cols-3 xl:grid-cols-6">
                {indicadores.map((ind) => (
                    <div key={ind.name} className={PANEL}>
                        <p className={`truncate ${ETIQUETA}`}>{ind.name}</p>
                        <p className={`mt-1 truncate text-xl font-semibold tabular-nums ${ind.color}`}>{ind.value}</p>
                    </div>
                ))}
            </div>

            {/* Métricas del mes */}
            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg shadow-sm border border-gray-200 bg-gray-200 dark:border-gray-800 dark:bg-gray-800 md:grid-cols-3">
                {delMes.map((m) => (
                    <div key={m.name} className="flex items-baseline justify-between bg-white px-4 py-3 dark:bg-gray-900">
                        <p className={ETIQUETA}>{m.name}</p>
                        <p className="text-base font-semibold tabular-nums text-gray-900 dark:text-gray-100">{m.value}</p>
                    </div>
                ))}
            </div>

            {/* Paneles de detalle */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {/* Ventas por estado */}
                <div className="rounded-lg shadow-sm border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                    <h3 className={`mb-3 ${ETIQUETA}`}>Ventas por estado</h3>
                    <div className="divide-y divide-gray-100 dark:divide-gray-800">
                        {estadisticas.ventas_por_estado.map((item) => (
                            <div key={`estado-${item.estado}`} className="flex items-center justify-between py-1.5 text-xs">
                                <div className="flex items-center gap-2">
                                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: getEstadoColor(item.estado) }} />
                                    <span className="text-gray-700 dark:text-gray-300">{item.estado}</span>
                                </div>
                                <div className="flex items-center gap-2 tabular-nums">
                                    <span className="font-semibold text-gray-900 dark:text-gray-100">{item.cantidad}</span>
                                    <span className="text-[11px] text-gray-500 dark:text-gray-400">({item.porcentaje.toFixed(1)}%)</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Top productos */}
                <div className="rounded-lg shadow-sm border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                    <h3 className={`mb-3 ${ETIQUETA}`}>Productos más vendidos</h3>
                    <div className="divide-y divide-gray-100 dark:divide-gray-800">
                        {estadisticas.top_productos.slice(0, 5).map((item) => (
                            <div key={`producto-${item.producto}`} className="flex items-center justify-between gap-3 py-1.5">
                                <div className="min-w-0">
                                    <p className="truncate text-xs font-medium text-gray-900 dark:text-gray-100">{item.producto}</p>
                                    <p className="text-[11px] tabular-nums text-gray-500 dark:text-gray-400">{item.cantidad_vendida} unidades</p>
                                </div>
                                <p className="shrink-0 text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                    {formatCurrency(item.monto_total)}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Top clientes */}
                <div className="rounded-lg shadow-sm border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                    <h3 className={`mb-3 ${ETIQUETA}`}>Mejores clientes</h3>
                    <div className="divide-y divide-gray-100 dark:divide-gray-800">
                        {estadisticas.top_clientes.slice(0, 5).map((item) => (
                            <div key={`cliente-${item.cliente}`} className="flex items-center justify-between gap-3 py-1.5">
                                <div className="min-w-0">
                                    <p className="truncate text-xs font-medium text-gray-900 dark:text-gray-100">{item.cliente}</p>
                                    <p className="text-[11px] tabular-nums text-gray-500 dark:text-gray-400">{item.total_compras} compras</p>
                                </div>
                                <p className="shrink-0 text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                    {formatCurrency(item.monto_total)}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Ventas por mes */}
                <div className="rounded-lg shadow-sm border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                    <h3 className={`mb-3 ${ETIQUETA}`}>Ventas por mes</h3>
                    <div className="divide-y divide-gray-100 dark:divide-gray-800">
                        {estadisticas.ventas_por_mes.slice(0, 6).map((item) => (
                            <div key={`mes-${item.mes}`} className="flex items-center justify-between gap-3 py-1.5">
                                <div className="min-w-0">
                                    <p className="truncate text-xs font-medium text-gray-900 dark:text-gray-100">{item.mes}</p>
                                    <p className="text-[11px] tabular-nums text-gray-500 dark:text-gray-400">{item.cantidad} ventas</p>
                                </div>
                                <p className="shrink-0 text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatCurrency(item.monto)}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

// Función helper para obtener colores de estado
function getEstadoColor(estado: string): string {
    switch (estado.toLowerCase()) {
        case 'pendiente':
            return '#f59e0b'; // yellow
        case 'completada':
        case 'pagada':
            return '#10b981'; // green
        case 'cancelada':
            return '#ef4444'; // red
        case 'facturada':
            return '#3b82f6'; // blue
        default:
            return '#6b7280'; // gray
    }
}
