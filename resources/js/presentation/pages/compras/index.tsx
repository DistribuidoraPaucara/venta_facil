import { Head, Link, usePage } from '@inertiajs/react';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import AppLayout from '@/layouts/app-layout';
import { useAuth } from '@/application/hooks/use-auth';
import FiltrosComprasComponent from '@/presentation/components/compras/filtros-compras';
import TablaCompras from '@/presentation/components/compras/tabla-compras';
import { ImprimirComprasButton } from '@/presentation/components/impresion/ImprimirComprasButton';
import comprasService from '@/infrastructure/services/compras.service';
import { cn } from '@/lib/utils';
import { BentoCard, PageHeader } from '@/presentation/components/bento/bento-ui';
import { estadoCompraUI } from '@/presentation/components/compras/estado-compra';
import { Button } from '@/presentation/components/ui/button';
import { ChevronLeft, ChevronRight, Plus, ShoppingCart } from 'lucide-react';

// Pestañas de estado en este orden; los demás estados solo aparecen si tienen compras
const ESTADOS_PESTANAS = ['BORRADOR', 'PENDIENTE', 'APROBADO', 'FACTURADO', 'ANULADO', 'CANCELADO'];
const ESTADOS_SIEMPRE_VISIBLES = ['BORRADOR', 'APROBADO', 'ANULADO'];

// Importar tipos del domain
import type {
  Compra,
  FiltrosCompras,
  EstadisticasCompras,
  DatosParaFiltrosCompras
} from '@/domain/entities/compras';
import type { Pagination } from '@/domain/entities/shared';

interface PageProps extends InertiaPageProps {
  compras: Pagination<Compra>;
  filtros: FiltrosCompras;
  estadisticas: EstadisticasCompras;
  datosParaFiltros: DatosParaFiltrosCompras;
}

export default function ComprasIndex() {
  const { props } = usePage<PageProps>();
  const { can } = useAuth();

  const compras = props.compras;
  const filtros = props.filtros || {};
  const datosParaFiltros = props.datosParaFiltros;

  // Pestañas de estado: contadores con los demás filtros aplicados (los calcula el backend)
  const estadosConConteo = (datosParaFiltros?.estados ?? [])
    .filter((e) => ESTADOS_PESTANAS.includes(e.codigo ?? '') && (ESTADOS_SIEMPRE_VISIBLES.includes(e.codigo ?? '') || (e.cantidad ?? 0) > 0))
    .sort((a, b) => ESTADOS_PESTANAS.indexOf(a.codigo ?? '') - ESTADOS_PESTANAS.indexOf(b.codigo ?? ''));
  const totalTodas = (datosParaFiltros?.estados ?? []).reduce((sum, e) => sum + (e.cantidad ?? 0), 0);
  const estadoActivo = filtros.estado_documento_id ? String(filtros.estado_documento_id) : '';

  // Cambia de pestaña conservando los demás filtros (y volviendo a la página 1)
  const elegirEstado = (estadoId: string) => {
    const params = Object.fromEntries(new URLSearchParams(window.location.search).entries());
    delete params.page;
    comprasService.search({ ...params, estado_documento_id: estadoId });
  };

  // Compras por página (el backend acepta de 10 a 100); vuelve a la página 1
  const porPagina = Number(compras.per_page) || 15;
  const cambiarPorPagina = (valor: number) => {
    const params = Object.fromEntries(new URLSearchParams(window.location.search).entries());
    delete params.page;
    comprasService.search({ ...params, per_page: String(valor) } as typeof params);
  };

  // Links de Laravel: el primero y el último son "anterior"/"siguiente" (etiquetas en inglés): se usan flechas
  const enlacesPagina = compras.links ?? [];

  const pestanas = [
    { id: '', codigo: '', nombre: 'Todas', cantidad: totalTodas },
    ...estadosConConteo.map((e) => ({ id: String(e.id), codigo: e.codigo ?? '', nombre: e.nombre, cantidad: e.cantidad ?? 0 })),
  ];

  return (
    <AppLayout breadcrumbs={[{ title: 'Compras', href: '/compras' }]}>
      <Head title="Compras" />

      <div className="space-y-3 p-3 md:p-4">
        <PageHeader
          title="Compras"
          description="Compras a proveedores. El stock entra al almacén cuando una compra se aprueba."
          actions={
            <>
              {compras.data && compras.data.length > 0 && (
                <ImprimirComprasButton compras={compras.data} filtros={filtros} className="h-8 text-sm" />
              )}
              {can('compras.create') && (
                <Button asChild size="sm" className="h-8 gap-1.5">
                  <Link href="/compras/create">
                    <Plus className="h-3.5 w-3.5" /> Nueva compra
                  </Link>
                </Button>
              )}
            </>
          }
        />

        {/* Filtros */}
        <FiltrosComprasComponent filtros={filtros} datosParaFiltros={datosParaFiltros} />

        <BentoCard
          title="Listado"
          icon={ShoppingCart}
          accent="violet"
          bodyClassName="p-0"
          aside={
            <span className="text-xs text-muted-foreground tabular-nums">
              {compras.total > 0 ? `${compras.from}–${compras.to} de ${compras.total}` : 'Sin resultados'}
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

          {/* Tabla de Compras */}
          <TablaCompras compras={compras.data} sortBy={filtros.sort_by} sortDir={filtros.sort_dir} />

          {/* Paginación: siempre visible (con 1 sola página muestra el total y el selector por página) */}
          {compras.total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  Mostrando {compras.from}–{compras.to} de {compras.total} compra{compras.total !== 1 ? 's' : ''}
                </span>
                <label className="flex items-center gap-1.5">
                  Por página
                  <select
                    value={porPagina}
                    onChange={(e) => cambiarPorPagina(Number(e.target.value))}
                    className="h-7 rounded-md border border-input bg-transparent px-1.5 text-xs text-foreground shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30"
                  >
                    {[10, 15, 25, 50, 100].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {compras.last_page > 1 && (
                <nav aria-label="Paginación" className="flex items-center gap-1">
                  {enlacesPagina.map((link, index) => {
                    const esAnterior = index === 0;
                    const esSiguiente = index === enlacesPagina.length - 1;
                    const contenido = esAnterior ? (
                      <ChevronLeft className="h-3.5 w-3.5" />
                    ) : esSiguiente ? (
                      <ChevronRight className="h-3.5 w-3.5" />
                    ) : (
                      <span dangerouslySetInnerHTML={{ __html: link.label }} />
                    );
                    const clase = cn(
                      'inline-flex h-7 min-w-7 items-center justify-center rounded-md px-2 font-mono text-xs tabular-nums transition-colors',
                      link.active
                        ? 'bg-primary text-primary-foreground'
                        : link.url
                          ? 'border border-input hover:bg-accent hover:text-accent-foreground'
                          : 'cursor-not-allowed text-muted-foreground/50',
                    );

                    // Sin URL ("..." o anterior/siguiente en el borde): no es un enlace
                    return link.url ? (
                      <Link
                        key={index}
                        href={link.url}
                        className={clase}
                        title={esAnterior ? 'Página anterior' : esSiguiente ? 'Página siguiente' : undefined}
                        aria-current={link.active ? 'page' : undefined}
                        preserveState
                        preserveScroll
                        replace
                      >
                        {contenido}
                      </Link>
                    ) : (
                      <span key={index} className={clase}>
                        {contenido}
                      </span>
                    );
                  })}
                </nav>
              )}
            </div>
          )}
        </BentoCard>
      </div>
    </AppLayout>
  );
}
