import { Package, TrendingUp, ChevronDown } from 'lucide-react';
import { useState } from 'react';

interface ProductosMasVendidosProps {
    productos: Array<{
        nombre: string;
        total_vendido: number;
        ingresos_total: number;
    }>;
    loading?: boolean;
    className?: string;
}

const CONTENEDOR = 'rounded-lg border border-sidebar-border/70 bg-sidebar p-4 dark:border-sidebar-border';

const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB', minimumFractionDigits: 0 }).format(amount);

export function ProductosMasVendidos({ productos, loading = false, className = '' }: ProductosMasVendidosProps) {
    const [mostrarTodos, setMostrarTodos] = useState(false);

    const encabezado = (
        <div className="mb-3 flex items-center gap-2">
            <TrendingUp className="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-400" />
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Productos más vendidos</h3>
        </div>
    );

    if (loading) {
        return (
            <div className={`${CONTENEDOR} ${className}`}>
                {encabezado}
                <div className="animate-pulse space-y-3">
                    {[1, 2, 3, 4, 5].map((i) => (
                        <div key={`product-skeleton-${i}`} className="h-8 rounded bg-neutral-200 dark:bg-neutral-800" />
                    ))}
                </div>
            </div>
        );
    }

    if (!productos || productos.length === 0) {
        return (
            <div className={`${CONTENEDOR} ${className}`}>
                {encabezado}
                <div className="flex flex-col items-center gap-1 py-8 text-center">
                    <Package className="h-8 w-8 text-neutral-300 dark:text-neutral-600" />
                    <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300">No hay datos de ventas</p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Los productos más vendidos aparecerán aquí</p>
                </div>
            </div>
        );
    }

    const maxVendido = Math.max(...productos.map((p) => p.total_vendido));
    const visibles = mostrarTodos ? productos : productos.slice(0, 5);

    return (
        <div className={`${CONTENEDOR} ${className}`}>
            {encabezado}

            <ul className="divide-y divide-neutral-200/60 dark:divide-neutral-800">
                {visibles.map((producto, index) => {
                    const porcentaje = maxVendido > 0 ? (producto.total_vendido / maxVendido) * 100 : 0;
                    return (
                        <li key={`${producto.nombre}-${index}`} className="py-2">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <span className="w-5 shrink-0 text-center text-[11px] font-semibold tabular-nums text-neutral-400">{index + 1}</span>
                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-medium text-neutral-900 dark:text-neutral-100">{producto.nombre}</p>
                                        <p className="text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                                            {producto.total_vendido.toLocaleString('es-BO')} u. vendidas
                                        </p>
                                    </div>
                                </div>
                                <p className="shrink-0 text-xs font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">
                                    {formatCurrency(producto.ingresos_total)}
                                </p>
                            </div>
                            <div className="ml-7 mt-1.5 h-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                                <div
                                    className="h-full rounded-full bg-neutral-900 transition-all duration-500 ease-out dark:bg-neutral-100"
                                    style={{ width: `${porcentaje}%` }}
                                />
                            </div>
                        </li>
                    );
                })}
            </ul>

            {productos.length > 5 && (
                <button
                    type="button"
                    onClick={() => setMostrarTodos(!mostrarTodos)}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 transition hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                    <span>{mostrarTodos ? 'Ver menos' : `Ver más (${productos.length - 5})`}</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mostrarTodos ? 'rotate-180' : ''}`} />
                </button>
            )}
        </div>
    );
}
