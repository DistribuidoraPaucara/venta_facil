/**
 * Reposiciones: traslados de mercadería entre almacenes (normalmente almacén principal → sala de ventas).
 * Ciclo: BORRADOR (se puede editar o eliminar) → ENVIADO (sale del origen) → RECIBIDO (entra al destino).
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { Head, Link, router } from '@inertiajs/react';
import { useState, type FormEvent } from 'react';
import type { Pagination } from '@/domain/entities/shared';
import { route } from '@/infrastructure/routing/routes';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FilePen,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
  type LucideIcon,
} from 'lucide-react';

type Estado = 'BORRADOR' | 'ENVIADO' | 'RECIBIDO';

interface Reposicion {
  id: number;
  numero: string;
  estado: Estado;
  almacen_origen: { id: number; nombre: string } | null;
  almacen_destino: { id: number; nombre: string } | null;
  usuario: { id: number; name: string } | null;
  created_at: string;
  fecha_envio: string | null;
  fecha_recepcion: string | null;
  detalles_count: number;
  unidades_solicitadas: number | string | null;
  unidades_recibidas: number | string | null;
}

interface Props {
  reposiciones: Pagination<Reposicion>;
  porEstado: Record<Estado, number>;
  filtros: { estado: '' | Estado; busqueda: string };
  puede: { crear: boolean; editar: boolean; eliminar: boolean };
}

// El color se usa solo para el estado, y siempre con icono + texto
const ESTADOS: Record<Estado, { etiqueta: string; icono: LucideIcon; chip: string; texto: string }> = {
  BORRADOR: {
    etiqueta: 'Borrador',
    icono: FilePen,
    chip: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
    texto: 'text-amber-600 dark:text-amber-400',
  },
  ENVIADO: {
    etiqueta: 'Enviado',
    icono: Truck,
    chip: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300',
    texto: 'text-blue-600 dark:text-blue-400',
  },
  RECIBIDO: {
    etiqueta: 'Recibido',
    icono: CheckCircle2,
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
    texto: 'text-emerald-600 dark:text-emerald-400',
  },
};

function ChipEstado({ estado }: { estado: Estado }) {
  const e = ESTADOS[estado] ?? ESTADOS.BORRADOR;
  const Icono = e.icono;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', e.chip)}>
      <Icono className="h-3 w-3" /> {e.etiqueta}
    </span>
  );
}

const numero = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0);
  return Number.isInteger(v) ? String(v) : String(parseFloat(v.toFixed(2)));
};

const fechaHora = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return {
    fecha: d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false }),
  };
};

function ReposicionesIndex({ reposiciones, porEstado, filtros, puede }: Props) {
  const [busqueda, setBusqueda] = useState(filtros.busqueda ?? '');
  const [cargando, setCargando] = useState(false);

  const filtrar = (cambios: Partial<Props['filtros']>) => {
    const f = { ...filtros, ...cambios };
    const params: Record<string, string> = {};
    if (f.estado) params.estado = f.estado;
    if (f.busqueda) params.busqueda = f.busqueda;
    router.get(route('reposiciones.index'), params, {
      preserveState: true,
      preserveScroll: true,
      replace: true,
      onStart: () => setCargando(true),
      onFinish: () => setCargando(false),
    });
  };

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    filtrar({ busqueda: busqueda.trim() });
  };

  const hayFiltros = Boolean(filtros.estado || filtros.busqueda);
  const limpiar = () => {
    setBusqueda('');
    filtrar({ estado: '', busqueda: '' });
  };

  const irA = (pagina: number) =>
    router.get(
      route('reposiciones.index'),
      { ...(filtros.estado && { estado: filtros.estado }), ...(filtros.busqueda && { busqueda: filtros.busqueda }), page: pagina },
      { preserveState: true, preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) },
    );

  const eliminar = (r: Reposicion) => {
    if (confirm(`¿Eliminar la reposición ${r.numero}? Esta acción no se puede deshacer.`)) {
      router.delete(route('reposiciones.destroy', r.id), { preserveScroll: true });
    }
  };

  const total = porEstado.BORRADOR + porEstado.ENVIADO + porEstado.RECIBIDO;
  const pestanas: { valor: '' | Estado; etiqueta: string; conteo: number }[] = [
    { valor: '', etiqueta: 'Todas', conteo: total },
    { valor: 'BORRADOR', etiqueta: 'Borrador', conteo: porEstado.BORRADOR },
    { valor: 'ENVIADO', etiqueta: 'Enviadas', conteo: porEstado.ENVIADO },
    { valor: 'RECIBIDO', etiqueta: 'Recibidas', conteo: porEstado.RECIBIDO },
  ];

  const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
  const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
  const accion = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground';

  return (
    <>
      <Head title="Reposiciones" />

      <div className="space-y-3 p-3 md:p-4">
        <PageHeader
          title="Reposiciones"
          description="Traslados de mercadería entre almacenes"
          actions={
            puede.crear && (
              <Button size="sm" asChild>
                <Link href={route('reposiciones.create')}>
                  <Plus className="h-4 w-4" /> Nueva reposición
                </Link>
              </Button>
            )
          }
        />

        {/* KPIs por estado */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile className="md:col-span-1" label="Total" icon={ArrowRight} accent="violet" value={total} hint="Reposiciones registradas" />
          <StatTile
            className="md:col-span-1"
            label="En borrador"
            icon={ESTADOS.BORRADOR.icono}
            value={<span className={porEstado.BORRADOR > 0 ? ESTADOS.BORRADOR.texto : undefined}>{porEstado.BORRADOR}</span>}
            hint="Pendientes de enviar"
          />
          <StatTile className="md:col-span-1" label="Enviadas" icon={ESTADOS.ENVIADO.icono} accent="blue" value={porEstado.ENVIADO} hint="En camino, falta recibir" />
          <StatTile className="md:col-span-1" label="Recibidas" icon={ESTADOS.RECIBIDO.icono} accent="emerald" value={porEstado.RECIBIDO} hint="Ya ingresaron al destino" />
        </div>

        <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
            <form onSubmit={buscar} className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="N° de reposición · Enter para buscar"
                className={cn(inputDenso, 'w-full pl-8')}
                aria-label="Buscar reposiciones"
              />
            </form>
            <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label="Filtrar por estado">
              {pestanas.map((p) => {
                const activa = filtros.estado === p.valor;
                const Icono = p.valor ? ESTADOS[p.valor].icono : null;
                return (
                  <button
                    key={p.valor || 'todas'}
                    type="button"
                    role="tab"
                    aria-selected={activa}
                    onClick={() => filtrar({ estado: p.valor })}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                      activa ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {Icono && p.valor && <Icono className={cn('h-3.5 w-3.5', ESTADOS[p.valor].texto)} />}
                    {p.etiqueta}
                    <span className="font-mono tabular-nums text-muted-foreground">{p.conteo}</span>
                  </button>
                );
              })}
            </div>
            {hayFiltros && (
              <button
                type="button"
                onClick={limpiar}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" /> Limpiar
              </button>
            )}
            {cargando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Cargando" />}
          </div>

          {/* Tabla */}
          <div className={cn('overflow-x-auto transition-opacity', cargando && 'opacity-60')}>
            <table className="min-w-full border-collapse text-[13px]">
              <thead className="border-b bg-muted/40">
                <tr>
                  <th className={th}>Número</th>
                  <th className={th}>Fecha</th>
                  <th className={th}>Origen → Destino</th>
                  <th className={cn(th, 'text-right')}>Productos</th>
                  <th className={cn(th, 'text-right')} title="Solicitadas / recibidas">
                    Unidades
                  </th>
                  <th className={th}>Estado</th>
                  <th className={th}>Usuario</th>
                  <th className={cn(th, 'text-right')}>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {reposiciones.data.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-14 text-center">
                      <div className="flex flex-col items-center gap-2">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                          <Truck className="h-5 w-5" />
                        </span>
                        <p className="text-sm font-medium">{hayFiltros ? 'Ninguna reposición coincide con los filtros' : 'Todavía no hay reposiciones'}</p>
                        <p className="text-xs text-muted-foreground">
                          {hayFiltros ? 'Prueba con otro estado o número.' : 'Crea una para trasladar productos del almacén principal a la sala de ventas.'}
                        </p>
                        {!hayFiltros && puede.crear && (
                          <Button size="sm" variant="outline" className="mt-1" asChild>
                            <Link href={route('reposiciones.create')}>
                              <Plus className="h-4 w-4" /> Nueva reposición
                            </Link>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                {reposiciones.data.map((r) => {
                  const creada = fechaHora(r.created_at);
                  // La fecha que importa según el estado: recepción, envío o creación
                  const hito =
                    r.estado === 'RECIBIDO' && r.fecha_recepcion
                      ? { texto: 'Recibida', ...fechaHora(r.fecha_recepcion)! }
                      : r.estado === 'ENVIADO' && r.fecha_envio
                        ? { texto: 'Enviada', ...fechaHora(r.fecha_envio)! }
                        : null;
                  const solicitadas = Number(r.unidades_solicitadas ?? 0);
                  const recibidas = Number(r.unidades_recibidas ?? 0);
                  const recepcionIncompleta = r.estado === 'RECIBIDO' && recibidas < solicitadas;

                  return (
                    <tr key={r.id} className="align-top transition-colors hover:bg-muted/40">
                      <td className="px-3 py-2 whitespace-nowrap">
                        <Link href={route('reposiciones.show', r.id)} className="font-mono text-xs font-semibold hover:underline">
                          {r.numero}
                        </Link>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-mono text-xs tabular-nums">
                          {creada?.fecha} <span className="text-muted-foreground">{creada?.hora}</span>
                        </div>
                        {hito && (
                          <div className="text-[11px] text-muted-foreground">
                            {hito.texto} {hito.fecha} {hito.hora}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                          <span>{r.almacen_origen?.nombre ?? '—'}</span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                          <span className="font-medium">{r.almacen_destino?.nombre ?? '—'}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.detalles_count}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {numero(solicitadas)}
                        {r.estado === 'RECIBIDO' && (
                          <span className={cn('ml-1', recepcionIncompleta ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground')} title={recepcionIncompleta ? 'Se recibió menos de lo solicitado' : 'Recibidas'}>
                            / {numero(recibidas)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <ChipEstado estado={r.estado} />
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">{r.usuario?.name ?? '—'}</td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          <Link href={route('reposiciones.show', r.id)} className={accion} title="Ver detalle" aria-label={`Ver ${r.numero}`}>
                            <Eye className="h-3.5 w-3.5" />
                          </Link>
                          {r.estado === 'BORRADOR' && puede.editar && (
                            <Link href={route('reposiciones.edit', r.id)} className={accion} title="Editar" aria-label={`Editar ${r.numero}`}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Link>
                          )}
                          {r.estado === 'BORRADOR' && puede.eliminar && (
                            <button
                              type="button"
                              onClick={() => eliminar(r)}
                              className={cn(accion, 'hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400')}
                              title="Eliminar"
                              aria-label={`Eliminar ${r.numero}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Paginación */}
          {reposiciones.total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
              <span>
                <span className="font-mono tabular-nums">
                  {reposiciones.from}–{reposiciones.to}
                </span>{' '}
                de <span className="font-mono tabular-nums">{reposiciones.total}</span>
              </span>
              {reposiciones.last_page > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={reposiciones.current_page <= 1}
                    onClick={() => irA(reposiciones.current_page - 1)}
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="px-1">
                    Página <span className="font-mono tabular-nums">{reposiciones.current_page}</span> de{' '}
                    <span className="font-mono tabular-nums">{reposiciones.last_page}</span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-7 w-7"
                    disabled={reposiciones.current_page >= reposiciones.last_page}
                    onClick={() => irA(reposiciones.current_page + 1)}
                    aria-label="Página siguiente"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

ReposicionesIndex.layout = (page: React.ReactNode) => <AppLayout>{page}</AppLayout>;

export default ReposicionesIndex;
