import { Card, CardContent, CardHeader } from '@/presentation/components/ui/card';
import { Activity, TrendingDown, TrendingUp } from 'lucide-react';
import { formatNumber } from '@/lib/inventario.utils';
import type { MovimientosEstadisticas } from '@/domain/entities/reportes';

interface MovimientosEstadisticasCardProps {
  estadisticas: MovimientosEstadisticas;
}

export function MovimientosEstadisticasCard({ estadisticas }: MovimientosEstadisticasCardProps) {
  return (
    <div className="grid gap-2 md:grid-cols-3">
      <Card className="gap-0 rounded-md py-0 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 px-3 pt-2 pb-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Entradas</div>
          <TrendingUp className="h-3.5 w-3.5 text-green-600" />
        </CardHeader>
        <CardContent className="px-3 pt-1 pb-2">
          <div className="text-xl font-semibold tabular-nums text-green-600">
            +{formatNumber(estadisticas.total_entradas)}
          </div>
        </CardContent>
      </Card>

      <Card className="gap-0 rounded-md py-0 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 px-3 pt-2 pb-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Salidas</div>
          <TrendingDown className="h-3.5 w-3.5 text-red-600" />
        </CardHeader>
        <CardContent className="px-3 pt-1 pb-2">
          <div className="text-xl font-semibold tabular-nums text-red-600">
            -{formatNumber(estadisticas.total_salidas)}
          </div>
        </CardContent>
      </Card>

      <Card className="gap-0 rounded-md py-0 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 px-3 pt-2 pb-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Movimientos Netos</div>
          <Activity className="h-3.5 w-3.5 text-muted-foreground" />
        </CardHeader>
        <CardContent className="px-3 pt-1 pb-2">
          <div className="text-xl font-semibold tabular-nums">
            {formatNumber(estadisticas.total_entradas - estadisticas.total_salidas)}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
