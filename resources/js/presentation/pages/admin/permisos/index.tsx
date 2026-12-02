// Presentation: Página de administración de Permisos
import { Head, Link, router } from '@inertiajs/react';
import { FileText, Hash, KeyRound, LayoutGrid, Loader2, Pencil, Plus, Search, SearchX, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import Can from '@/presentation/components/auth/Can';
import { BentoCard, BentoGrid, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { ConfirmDialog } from '@/presentation/components/bento/confirm-dialog';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { type BreadcrumbItem } from '@/types';

interface Permission {
  id: number;
  name: string;
  description?: string;
  guard_name: string;
}

interface Props {
  permissions?: {
    data?: Permission[];
    links?: Array<{
      url: string | null;
      label: string;
      active: boolean;
    }>;
    total?: number;
    current_page?: number;
    last_page?: number;
    from?: number | null;
    to?: number | null;
  };
  modulos?: string[];
  filters?: {
    search?: string;
    modulo?: string;
  };
}

const breadcrumbs: BreadcrumbItem[] = [
  { title: 'Centro de Permisos', href: '/permisos' },
  { title: 'Permisos', href: '/permisos' },
];

const separar = (name: string) => {
  const i = name.indexOf('.');
  return i > 0 ? { modulo: name.slice(0, i), accion: name.slice(i + 1) } : { modulo: name, accion: '' };
};

const etiquetaPagina = (label: string) =>
  label.replace('&laquo;', '«').replace('&raquo;', '»').replace('&lt;', '<').replace('&gt;', '>');

export default function PermisosIndexPage({
  permissions = { data: [], links: [] },
  modulos = [],
  filters = { search: '', modulo: '' },
}: Props) {
  const [searchQuery, setSearchQuery] = useState(filters?.search || '');
  const [selectedModulo, setSelectedModulo] = useState(filters?.modulo || '');
  const [filtroModulos, setFiltroModulos] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [aEliminar, setAEliminar] = useState<Permission | null>(null);

  const aplicarFiltros = (search: string, modulo: string) => {
    setIsLoading(true);
    router.get(
      '/permisos',
      { search: search || undefined, modulo: modulo || undefined },
      { preserveState: true, preserveScroll: true, replace: true, onFinish: () => setIsLoading(false) },
    );
  };

  // Debounce solo para el texto; el módulo se aplica al instante
  useEffect(() => {
    if (searchQuery === (filters?.search || '')) return;
    const timer = setTimeout(() => aplicarFiltros(searchQuery, selectedModulo), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const handleModuloChange = (modulo: string) => {
    setSelectedModulo(modulo);
    aplicarFiltros(searchQuery, modulo);
  };

  const limpiarFiltros = () => {
    setSearchQuery('');
    setSelectedModulo('');
    aplicarFiltros('', '');
  };

  const hayFiltros = Boolean(filters?.search || filters?.modulo);
  const total = permissions?.total || 0;
  const filas = permissions?.data ?? [];

  // Resalta la coincidencia de búsqueda dentro del texto
  const resaltar = (texto: string) => {
    const q = (filters?.search || '').trim();
    if (!q) return texto;
    const i = texto.toLowerCase().indexOf(q.toLowerCase());
    if (i === -1) return texto;
    return (
      <>
        {texto.slice(0, i)}
        <mark className="rounded-sm bg-amber-200 px-0.5 text-foreground dark:bg-amber-500/40">{texto.slice(i, i + q.length)}</mark>
        {texto.slice(i + q.length)}
      </>
    );
  };

  const confirmarEliminar = () => {
    if (!aEliminar) return;
    setIsLoading(true);
    router.delete(`/permisos/${aEliminar.id}`, {
      preserveScroll: true,
      onFinish: () => setIsLoading(false),
    });
    setAEliminar(null);
  };

  const handlePageChange = (url: string) => {
    setIsLoading(true);
    router.visit(url, { preserveState: true, preserveScroll: true, onFinish: () => setIsLoading(false) });
  };

  const modulosVisibles = filtroModulos ? modulos.filter((m) => m.toLowerCase().includes(filtroModulos.toLowerCase())) : modulos;

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <Head title="Gestión de Permisos" />

      <div className="mx-auto w-full max-w-7xl px-4 py-5">
        <PageHeader
          title="Permisos"
          description="Catálogo de permisos del sistema, agrupados por módulo"
          actions={
            <Can permission="permissions.create">
              <Button size="sm" asChild>
                <Link href="/permisos/create">
                  <Plus className="h-4 w-4" />
                  Nuevo permiso
                </Link>
              </Button>
            </Can>
          }
        />

        <BentoGrid className="md:grid-cols-8">
          {/* KPIs */}
          <StatTile label={hayFiltros ? 'Coincidencias' : 'Permisos'} value={total} icon={KeyRound} hint={hayFiltros ? 'con los filtros actuales' : 'en el sistema'} />
          <StatTile label="Módulos" value={modulos.length} icon={LayoutGrid} hint="prefijo antes del punto" />
          <StatTile
            label="Módulo activo"
            value={<span className="truncate font-mono text-lg">{filters?.modulo || 'Todos'}</span>}
            icon={FileText}
            hint={filters?.modulo ? 'clic en × para quitar' : 'sin filtro de módulo'}
          />
          <StatTile
            label="Página"
            value={
              <span>
                {permissions?.current_page ?? 1}
                <span className="text-base text-muted-foreground">/{permissions?.last_page ?? 1}</span>
              </span>
            }
            icon={Hash}
            hint={permissions?.from ? `filas ${permissions.from}–${permissions.to}` : '—'}
          />

          {/* Módulos (filtro rápido) */}
          <BentoCard
            title="Módulos"
            icon={LayoutGrid}
            aside={<CountPill>{modulos.length}</CountPill>}
            className="md:col-span-2"
            bodyClassName="flex flex-col gap-2 p-2"
          >
            <Input
              value={filtroModulos}
              onChange={(e) => setFiltroModulos(e.target.value)}
              placeholder="Buscar módulo…"
              className="h-7 text-xs"
              aria-label="Buscar módulo"
            />
            <nav className="max-h-[28rem] space-y-px overflow-y-auto" aria-label="Filtrar por módulo">
              <button
                type="button"
                onClick={() => handleModuloChange('')}
                className={cn(
                  'flex h-7 w-full items-center rounded-md px-2 text-left text-xs',
                  !selectedModulo ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60',
                )}
              >
                Todos los módulos
              </button>
              {modulosVisibles.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleModuloChange(m)}
                  aria-current={selectedModulo === m ? 'true' : undefined}
                  className={cn(
                    'flex h-7 w-full items-center truncate rounded-md px-2 text-left font-mono text-xs',
                    selectedModulo === m ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  {m}
                </button>
              ))}
              {modulosVisibles.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">Sin coincidencias.</p>}
            </nav>
          </BentoCard>

          {/* Tabla */}
          <BentoCard
            title="Catálogo"
            icon={KeyRound}
            className="md:col-span-6"
            bodyClassName="p-0"
            aside={
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') aplicarFiltros(searchQuery, selectedModulo);
                    if (e.key === 'Escape' && searchQuery) setSearchQuery('');
                  }}
                  placeholder="Nombre o descripción…"
                  className="h-7 w-44 pr-7 pl-7 text-xs sm:w-64"
                  aria-label="Buscar permisos"
                />
                {isLoading ? (
                  <Loader2 className="absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
                ) : searchQuery ? (
                  <button type="button" onClick={() => setSearchQuery('')} className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Borrar búsqueda">
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            }
          >
            {/* Filtros activos */}
            {hayFiltros && (
              <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/30 px-4 py-1.5 text-xs">
                <span className="text-muted-foreground">Filtros:</span>
                {filters?.search && (
                  <span className="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5">
                    texto “{filters.search}”
                    <button type="button" onClick={() => setSearchQuery('')} aria-label="Quitar filtro de texto" className="text-muted-foreground hover:text-foreground">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {filters?.modulo && (
                  <span className="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 font-mono">
                    {filters.modulo}
                    <button type="button" onClick={() => handleModuloChange('')} aria-label="Quitar filtro de módulo" className="text-muted-foreground hover:text-foreground">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                <button type="button" onClick={limpiarFiltros} className="ml-1 font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                  Limpiar
                </button>
              </div>
            )}

            <div className={cn('overflow-x-auto transition-opacity', isLoading && 'opacity-60')}>
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th className="px-4 py-2 font-medium">Permiso</th>
                    <th className="px-4 py-2 font-medium">Descripción</th>
                    <th className="px-4 py-2 font-medium">Guard</th>
                    <th className="px-4 py-2 text-right font-medium">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filas.map((permission) => {
                    const { modulo, accion } = separar(permission.name);
                    return (
                      <tr key={permission.id} className="hover:bg-muted/30">
                        <td className="px-4 py-1.5">
                          <div className="flex items-center gap-1.5 font-mono text-xs whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleModuloChange(modulo)}
                              className="rounded border bg-muted/50 px-1.5 py-px text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                              title={`Filtrar por ${modulo}`}
                            >
                              {resaltar(modulo)}
                            </button>
                            {accion && <span className="font-medium">{resaltar(accion)}</span>}
                          </div>
                        </td>
                        <td className="max-w-md px-4 py-1.5 text-xs">
                          {permission.description ? (
                            <span className="line-clamp-2">{resaltar(permission.description)}</span>
                          ) : (
                            <span className="text-muted-foreground/60">Sin descripción</span>
                          )}
                        </td>
                        <td className="px-4 py-1.5">
                          <span className="rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground">{permission.guard_name}</span>
                        </td>
                        <td className="px-4 py-1.5">
                          <div className="flex justify-end gap-0.5">
                            <Can permission="permissions.edit">
                              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Editar">
                                <Link href={`/permisos/${permission.id}/edit`} aria-label={`Editar ${permission.name}`}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </Link>
                              </Button>
                            </Can>
                            <Can permission="permissions.delete">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                                onClick={() => setAEliminar(permission)}
                                disabled={isLoading}
                                title="Eliminar"
                                aria-label={`Eliminar ${permission.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </Can>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filas.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                {isLoading ? (
                  'Cargando…'
                ) : hayFiltros ? (
                  <>
                    <SearchX className="h-6 w-6 text-muted-foreground/60" />
                    Ningún permiso coincide con los filtros.
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={limpiarFiltros}>
                      Limpiar filtros
                    </Button>
                  </>
                ) : (
                  'No hay permisos registrados.'
                )}
              </div>
            )}

            {/* Pie: rango + paginación */}
            {filas.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
                <span className="text-xs text-muted-foreground">
                  {permissions?.from ? (
                    <>
                      <span className="font-mono tabular-nums">
                        {permissions.from}–{permissions.to}
                      </span>{' '}
                      de <span className="font-mono tabular-nums">{total}</span>
                    </>
                  ) : (
                    <span className="font-mono tabular-nums">{total}</span>
                  )}
                </span>
                {permissions?.links && permissions.links.length > 3 && (
                  <nav className="flex flex-wrap gap-1" aria-label="Paginación">
                    {permissions.links.map((link, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => link.url && handlePageChange(link.url)}
                        disabled={!link.url || isLoading}
                        aria-current={link.active ? 'page' : undefined}
                        className={cn(
                          'h-7 min-w-7 rounded-md border px-2 text-xs tabular-nums transition-colors disabled:opacity-40',
                          link.active ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted',
                        )}
                      >
                        {etiquetaPagina(link.label)}
                      </button>
                    ))}
                  </nav>
                )}
              </div>
            )}
          </BentoCard>
        </BentoGrid>
      </div>

      <ConfirmDialog
        open={aEliminar !== null}
        onOpenChange={(open) => !open && setAEliminar(null)}
        title="Eliminar permiso"
        confirmLabel="Eliminar permiso"
        description={
          aEliminar && (
            <>
              Se eliminará <strong className="font-mono">{aEliminar.name}</strong>. Los roles y usuarios que lo tengan asignado perderán ese acceso. Esta acción no se puede deshacer.
            </>
          )
        }
        onConfirm={confirmarEliminar}
      />
    </AppLayout>
  );
}
