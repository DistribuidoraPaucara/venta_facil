/**
 * Page: Cajas/ReportesDiarios
 *
 * Página de histórico de cierres diarios generales
 * Responsabilidades:
 * ✅ Mostrar listado de todos los cierres diarios realizados
 * ✅ Filtros por fecha, usuario, discrepancias
 * ✅ Ver detalles completos de cada cierre
 * ✅ Descargar PDF del resumen
 * ✅ Estadísticas históricas
 */

import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import AppLayout from '@/layouts/app-layout';
import { type BreadcrumbItem } from '@/types';
import {
  Search,
  Eye,
  Download,
  Calendar,
  Users,
  TrendingDown,
  AlertCircle,
  Printer,
  MoreVertical,
} from 'lucide-react';
import { Button } from '@/presentation/components/ui/button';
import { Card } from '@/presentation/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/presentation/components/ui/table';
import { Badge } from '@/presentation/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/presentation/components/ui/dropdown-menu';
import { Pagination } from '@/presentation/components/ui/pagination';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';

interface CierreDiarioGeneral {
  id: number;
  apertura_caja_id: number;
  usuario_id: number;
  fecha_ejecucion: string;
  fecha_apertura: string | null;
  fecha_cierre: string | null;
  total_cajas_procesadas: number;
  total_cajas_cerradas: number;
  total_cajas_con_discrepancia: number;
  total_monto_esperado: number;
  total_monto_real: number;
  total_diferencias: number;
  observaciones?: string | null;
  usuario: {
    id: number;
    name: string;
  };
}

interface Usuario {
  id: number;
  name: string;
}

interface Filtros {
  busqueda?: string;
  desde?: string;
  hasta?: string;
  usuario_id?: string;
  solo_discrepancias?: boolean;
}

interface PaginationLink {
  url: string | null;
  label: string;
  active: boolean;
}

interface Props {
  cierres: {
    data: CierreDiarioGeneral[];
    links: PaginationLink[];
    total: number;
    per_page: number;
    current_page: number;
    last_page: number;
  };
  estadisticas: {
    total_cierres: number;
    total_cajas_cerradas: number;
    total_monto_procesado: number;
    cierres_con_discrepancias: number;
  };
  usuarios: Usuario[];
  filtros: Filtros;
}

const breadcrumbs: BreadcrumbItem[] = [
  {
    title: 'Admin',
    href: '/admin/dashboard',
  },
  {
    title: 'Cajas',
    href: '/cajas',
  },
  {
    title: 'Reportes Diarios',
    href: '/cajas/admin/reportes-diarios',
  },
];

export default function ReportesDiarios({
  cierres,
  estadisticas,
  usuarios,
  filtros,
}: Props) {
  const [busqueda, setBusqueda] = useState(filtros.busqueda || '');
  const [desde, setDesde] = useState(filtros.desde || '');
  const [hasta, setHasta] = useState(filtros.hasta || '');
  const [usuarioId, setUsuarioId] = useState(filtros.usuario_id || '');
  const [soloDiscrepancias, setSoloDiscrepancias] = useState(filtros.solo_discrepancias || false);
  const [modalImpresionAbierto, setModalImpresionAbierto] = useState(false);
  const [cierreSeleccionado, setCierreSeleccionado] = useState<CierreDiarioGeneral | null>(null);

  const aplicarFiltros = () => {
    const params = new URLSearchParams();
    if (busqueda.trim()) params.append('busqueda', busqueda.trim());
    if (desde) params.append('desde', desde);
    if (hasta) params.append('hasta', hasta);
    if (usuarioId) params.append('usuario_id', usuarioId);
    if (soloDiscrepancias) params.append('solo_discrepancias', '1');

    router.get(`/cajas/admin/reportes-diarios?${params.toString()}`);
  };

  const limpiarFiltros = () => {
    setBusqueda('');
    setDesde('');
    setHasta('');
    setUsuarioId('');
    setSoloDiscrepancias(false);
    router.get('/cajas/admin/reportes-diarios');
  };

  const handlePageChange = (url: string) => {
    if (url) {
      // Mantener los filtros actuales al cambiar de página
      const params = new URLSearchParams();
      if (busqueda.trim()) params.append('busqueda', busqueda.trim());
      if (desde) params.append('desde', desde);
      if (hasta) params.append('hasta', hasta);
      if (usuarioId) params.append('usuario_id', usuarioId);
      if (soloDiscrepancias) params.append('solo_discrepancias', '1');

      const separator = url.includes('?') ? '&' : '?';
      router.get(`${url}${separator}${params.toString()}`);
    }
  };

  // ✅ NUEVO: Verificar si hay filtros activos
  const hayFiltrosActivos =
    busqueda.trim() !== '' ||
    desde !== '' ||
    hasta !== '' ||
    usuarioId !== '' ||
    soloDiscrepancias;

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <Head title="Reportes Diarios de Cajas" />

      <div className="py-1">
        <div className="space-y-3 p-3">
          {/* Header */}
          <div className="flex justify-between items-start">
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Reportes de Cierres Diarios
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Histórico de todos los cierres diarios generales realizados
              </p>
            </div>
          </div>

          {/* Estadísticas */}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4">
            <Card className="rounded-md border border-slate-200 p-3 shadow-none dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Total Cierres
                  </p>
                  <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {estadisticas.total_cierres}
                  </p>
                </div>
                <Calendar className="h-6 w-6 text-blue-500 dark:text-blue-400" />
              </div>
            </Card>

            <Card className="rounded-md border border-slate-200 p-3 shadow-none dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Cajas Cerradas
                  </p>
                  <p className="text-xl font-semibold tabular-nums text-green-600 dark:text-green-400 mt-0.5">
                    {estadisticas.total_cajas_cerradas}
                  </p>
                </div>
                <Users className="h-6 w-6 text-green-500 dark:text-green-400" />
              </div>
            </Card>

            <Card className="rounded-md border border-slate-200 p-3 shadow-none dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Monto Procesado
                  </p>
                  <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    Bs. {Number(estadisticas.total_monto_procesado).toFixed(2)}
                  </p>
                </div>
                {/* <TrendingDown className="h-6 w-6 text-purple-500 dark:text-purple-400" /> */}
              </div>
            </Card>

            <Card className="rounded-md border border-slate-200 p-3 shadow-none dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Con Discrepancias
                  </p>
                  <p className="text-xl font-semibold tabular-nums text-red-600 dark:text-red-400 mt-0.5">
                    {estadisticas.cierres_con_discrepancias}
                  </p>
                </div>
                <AlertCircle className="h-6 w-6 text-red-500 dark:text-red-400" />
              </div>
            </Card>
          </div>

          {/* Filtros */}
          <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Filtros</h3>
              {/* Otros filtros */}
              <div className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-5 gap-2">
                {/* Búsqueda general */}
                <div className="flex flex-col h-full">
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Buscar (ID)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: 123 o #456 o Juan"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') {
                        aplicarFiltros();
                      }
                    }}
                    className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-col h-full">
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Desde
                  </label>
                  <input
                    type="date"
                    value={desde}
                    onChange={(e) => setDesde(e.target.value)}
                    className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-col h-full">
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Hasta
                  </label>
                  <input
                    type="date"
                    value={hasta}
                    onChange={(e) => setHasta(e.target.value)}
                    className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-col h-full">
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Usuario
                  </label>
                  <select
                    value={usuarioId}
                    onChange={(e) => setUsuarioId(e.target.value)}
                    className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">Todos</option>
                    {usuarios.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col h-full justify-end">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={soloDiscrepancias}
                      onChange={(e) => setSoloDiscrepancias(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:accent-blue-500"
                    />
                    <span className="text-slate-700 dark:text-slate-300">Solo cierres con discrepancias</span>
                  </label>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Button
                    onClick={aplicarFiltros}
                    className="h-8 flex-1 bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-800 dark:text-white"
                  >
                    <Search className="mr-2 h-4 w-4" />
                    Buscar
                  </Button>
                  <Button
                    onClick={limpiarFiltros}
                    disabled={!hayFiltrosActivos}
                    variant="outline"
                    className={`h-8 flex-1 ${
                      hayFiltrosActivos
                        ? 'dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700 text-slate-700 border-slate-300 hover:bg-slate-50'
                        : 'opacity-50 cursor-not-allowed dark:border-slate-700 dark:text-slate-500 text-slate-400 border-slate-200'
                    }`}
                  >
                    Limpiar
                  </Button>
                </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Busca en ID del cierre, ID de apertura o nombre de usuario
              </p>
            </div>
          </div>

          {/* Tabla de cierres */}
          <div className="overflow-hidden rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <Table className="[&_th]:h-8 [&_th]:px-2 [&_th]:text-[11px] [&_th]:uppercase [&_th]:tracking-wide [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-[13px]">
              <TableHeader>
                <TableRow className="dark:border-slate-700 dark:bg-slate-900">
                  <TableHead className="dark:text-slate-300 font-semibold">Folio</TableHead>
                  <TableHead className="dark:text-slate-300 font-semibold">Apertura ID</TableHead>
                  {/* <TableHead className="dark:text-slate-300 font-semibold">Fecha/Hora</TableHead> */}
                  <TableHead className="dark:text-slate-300 font-semibold">Apertura</TableHead>
                  <TableHead className="dark:text-slate-300 font-semibold">Cierre</TableHead>
                  <TableHead className="dark:text-slate-300 font-semibold">Ejecutado por</TableHead>
                  <TableHead className="dark:text-slate-300 text-right font-semibold">Esperado</TableHead>
                  <TableHead className="dark:text-slate-300 text-right font-semibold">Real (contado)</TableHead>
                  <TableHead className="dark:text-slate-300 text-right font-semibold">Diferencia</TableHead>
                  <TableHead className="text-right dark:text-slate-300 font-semibold">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cierres.data.length > 0 ? (
                  cierres.data.map((cierre) => (
                    <TableRow key={cierre.id} className="dark:border-slate-700 dark:hover:bg-slate-700 transition-colors">
                      <TableCell className="dark:text-slate-300 font-mono text-xs">
                        #{cierre.id}
                        {cierre.observaciones && (
                          <span className="ml-1 cursor-help" title={cierre.observaciones} aria-label={`Observaciones: ${cierre.observaciones}`}>
                            💬
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="dark:text-slate-300 font-mono text-xs">
                        <Badge variant="secondary" className="h-5 px-1.5 text-[11px] dark:bg-slate-700 dark:text-slate-300">
                          #{cierre.apertura_caja_id}
                        </Badge>
                      </TableCell>
                      {/* <TableCell className="dark:text-slate-300">
                        {format(parseISO(cierre.fecha_ejecucion), 'dd/MM/yyyy HH:mm', { locale: es })}
                      </TableCell> */}
                      <TableCell className="dark:text-slate-300">
                        {cierre.fecha_apertura
                          ? format(parseISO(cierre.fecha_apertura), 'dd/MM/yyyy HH:mm:ss', { locale: es })
                          : '—'}
                      </TableCell>
                      <TableCell className="dark:text-slate-300">
                        {cierre.fecha_cierre
                          ? format(parseISO(cierre.fecha_cierre), 'dd/MM/yyyy HH:mm:ss', { locale: es })
                          : '—'}
                      </TableCell>
                      <TableCell className="dark:text-slate-300">{cierre.usuario.name}</TableCell>
                      <TableCell className="text-right text-slate-600 dark:text-slate-400">
                        Bs. {Number(cierre.total_monto_esperado).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right dark:text-slate-300 font-semibold">
                        Bs. {Number(cierre.total_monto_real).toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right">
                        {Math.abs(Number(cierre.total_diferencias)) < 0.01 ? (
                          <span className="font-semibold text-green-600 dark:text-green-400">✓ Cuadra</span>
                        ) : Number(cierre.total_diferencias) > 0 ? (
                          <span className="font-semibold text-blue-600 dark:text-blue-400" title="Sobrante">
                            +Bs. {Number(cierre.total_diferencias).toFixed(2)}
                            <span className="block text-xs font-normal">Sobrante</span>
                          </span>
                        ) : (
                          <span className="font-semibold text-red-600 dark:text-red-400" title="Faltante">
                            −Bs. {Math.abs(Number(cierre.total_diferencias)).toFixed(2)}
                            <span className="block text-xs font-normal">Faltante</span>
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Acciones"
                              className="dark:hover:bg-slate-600 dark:text-slate-300 dark:hover:text-white transition-colors"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => router.visit(`/cajas/admin/reportes-diarios/${cierre.id}`)}
                            >
                              <Eye className="h-4 w-4" />
                              Ver detalle
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setCierreSeleccionado(cierre);
                                setModalImpresionAbierto(true);
                              }}
                            >
                              <Printer className="h-4 w-4" />
                              Imprimir
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                window.location.href = `/cajas/admin/reportes-diarios/${cierre.id}/descargar?formato=A4`;
                              }}
                            >
                              <Download className="h-4 w-4" />
                              Descargar PDF
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow className="dark:border-slate-700">
                    <TableCell colSpan={9} className="text-center py-6 text-slate-500 dark:text-slate-400">
                      No se encontraron cierres diarios
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>

            {/* Paginación */}
            <div className="border-t border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-900">
              <Pagination
                links={cierres.links}
                onPageChange={handlePageChange}
                currentPage={cierres.current_page}
                totalPages={cierres.last_page}
                totalItems={cierres.total}
                itemsPerPage={cierres.per_page}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Modal de impresión */}
      {cierreSeleccionado && (
        <OutputSelectionModal
          isOpen={modalImpresionAbierto}
          onClose={() => {
            setModalImpresionAbierto(false);
            setCierreSeleccionado(null);
          }}
          documentoId={cierreSeleccionado.apertura_caja_id}
          tipoDocumento="caja"
          printType="cierre"
          documentoInfo={{
            numero: `Cierre #${cierreSeleccionado.id}`,
            fecha: format(parseISO(cierreSeleccionado.fecha_ejecucion), 'dd/MM/yyyy HH:mm', { locale: es }),
          }}
        />
      )}
    </AppLayout>
  );
}
