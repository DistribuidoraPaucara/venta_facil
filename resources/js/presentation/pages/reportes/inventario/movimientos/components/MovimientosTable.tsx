import { Badge } from '@/presentation/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/presentation/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/presentation/components/ui/card';
import { Button } from '@/presentation/components/ui/button';
import { Calendar, Package, Building2, User } from 'lucide-react';
import {
  formatDate,
  formatNumber,
  getTipoMovimientoColor,
  getTipoMovimientoIcon,
} from '@/lib/inventario.utils';
import type { MovimientosPaginatedData } from '@/domain/entities/reportes';

interface MovimientosTableProps {
  movimientos: MovimientosPaginatedData;
  tipos: Record<string, string>;
}

export function MovimientosTable({ movimientos, tipos }: MovimientosTableProps) {
  return (
    <Card className="gap-0 rounded-md py-0 shadow-none">
      <CardHeader className="border-b px-3 py-2">
        <CardTitle className="text-sm font-semibold">Movimientos de Inventario ({movimientos.total} registros)</CardTitle>
      </CardHeader>
      <CardContent className="p-3">
        <div className="rounded-md border">
          <Table className="[&_th]:h-8 [&_th]:px-2 [&_th]:text-[11px] [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-slate-500 [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-[13px]">
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Producto</TableHead>
                <TableHead>Almacén</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
                <TableHead>Usuario</TableHead>
                <TableHead>Referencia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movimientos.data.map((movimiento) => {
                const TipoIcon = getTipoMovimientoIcon(movimiento.tipo);
                const tipoColor = getTipoMovimientoColor(movimiento.tipo);

                return (
                  <TableRow key={movimiento.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="text-[13px]">
                          {formatDate(movimiento.fecha)}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell>
                      <Badge variant={tipoColor} className="h-5 gap-1 px-1.5 text-[11px]">
                        <TipoIcon className="h-3 w-3" />
                        {tipos[movimiento.tipo] || movimiento.tipo}
                      </Badge>
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Package className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="font-medium">
                          {movimiento.stock_producto?.producto?.nombre ?? <span className="text-muted-foreground">Producto eliminado</span>}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>
                          {movimiento.stock_producto?.almacen?.nombre ?? '—'}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell className="text-right">
                      <span className={`font-mono font-semibold ${movimiento.cantidad > 0 ? 'text-green-600' : 'text-red-600'
                        }`}>
                        {movimiento.cantidad > 0 ? '+' : ''}{formatNumber(movimiento.cantidad)}
                      </span>
                    </TableCell>

                    <TableCell>
                      {movimiento.user && (
                        <div className="flex items-center gap-2">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="text-[13px]">
                            {movimiento.user.name}
                          </span>
                        </div>
                      )}
                    </TableCell>

                    <TableCell>
                      <div className="max-w-[200px] truncate text-xs text-muted-foreground">
                        {movimiento.numero_referencia || movimiento.motivo || '-'}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Paginación */}
        {movimientos.last_page > 1 && (
          <div className="flex items-center justify-between space-x-2 py-2">
            <div className="text-xs text-muted-foreground">
              Mostrando {((movimientos.current_page - 1) * movimientos.per_page) + 1} a{' '}
              {Math.min(movimientos.current_page * movimientos.per_page, movimientos.total)} de{' '}
              {movimientos.total} registros
            </div>
            <div className="flex items-center space-x-2">
              {movimientos.links.map((link, index) => (
                <Button
                  key={index}
                  variant={link.active ? "default" : "outline"}
                  size="sm" className="h-7 px-2 text-xs"
                  disabled={!link.url}
                  onClick={() => link.url && (window.location.href = link.url)}
                  dangerouslySetInnerHTML={{ __html: link.label }}
                />
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
