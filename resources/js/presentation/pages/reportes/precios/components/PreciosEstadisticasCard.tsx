import type { PreciosEstadisticas } from '@/domain/entities/reportes';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { ArrowDownRight, ArrowUpRight, Package, Percent, RefreshCw, Users } from 'lucide-react';

interface PreciosEstadisticasCardProps {
    estadisticas: PreciosEstadisticas;
}

const fmt = (n: number) => new Intl.NumberFormat('es-BO').format(n);

/** Indicadores del historial de precios (Bento + Data-Dense). Sube = verde, baja = rojo, siempre con flecha y texto. */
export function PreciosEstadisticasCard({ estadisticas }: PreciosEstadisticasCardProps) {
    const promedio = estadisticas.variacion_promedio;

    return (
        <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-12">
            <StatTile label="Cambios" value={fmt(estadisticas.total_cambios)} icon={RefreshCw} className="md:col-span-2" />
            <StatTile label="Productos afectados" value={fmt(estadisticas.productos_afectados)} icon={Package} className="md:col-span-2" />
            <StatTile
                label="Subidas"
                value={<span className="text-green-700 dark:text-green-400">{fmt(estadisticas.subidas)}</span>}
                icon={ArrowUpRight}
                className="md:col-span-2"
            />
            <StatTile
                label="Bajadas"
                value={<span className="text-red-700 dark:text-red-400">{fmt(estadisticas.bajadas)}</span>}
                icon={ArrowDownRight}
                className="md:col-span-2"
            />
            <StatTile
                label="Variación promedio"
                value={promedio === null ? '—' : `${promedio > 0 ? '+' : ''}${promedio.toFixed(1)}%`}
                hint="Sin altas ni bajas a 0"
                icon={Percent}
                className="md:col-span-2"
            />
            <div className="col-span-2 flex flex-col gap-1 rounded-lg border bg-card px-4 py-3 shadow-xs md:col-span-2">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>Cambios por usuario</span>
                    <Users className="h-3.5 w-3.5" />
                </div>
                {estadisticas.por_usuario.length === 0 ? (
                    <p className="text-sm text-muted-foreground">—</p>
                ) : (
                    <ul className="max-h-16 space-y-0.5 overflow-auto text-xs">
                        {estadisticas.por_usuario.map((u) => (
                            <li key={u.usuario} className="flex justify-between gap-2">
                                <span className="truncate">{u.usuario}</span>
                                <span className="font-mono font-semibold tabular-nums">{fmt(u.cambios)}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </BentoGrid>
    );
}
