import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import toast from 'react-hot-toast';
import { CircleCheck, CircleSlash, CornerDownRight, LayoutDashboard, LayoutList, Lock, Pencil, Plus, Trash2, Unlock } from 'lucide-react';

import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { ConfirmDialog } from '@/presentation/components/bento/confirm-dialog';
import { ModuloIcon } from '@/presentation/components/modulo-icon';
import { FILTROS_VACIOS, ModulosFiltros } from '@/presentation/components/modulos-filtros';
import { Button } from '@/presentation/components/ui/button';
import type { BreadcrumbItem } from '@/types';
import type { ModuloSidebar, FiltrosModulo } from '@/domain/entities/admin-permisos';
import { modulosService } from '@/infrastructure/services/modulos.service';
import { useFiltrarModulos, useExtraerDatos } from '@/infrastructure/hooks/modulos.hooks';

interface Props {
  modulos: ModuloSidebar[];
}

const breadcrumbs: BreadcrumbItem[] = [
  { title: 'Centro de Permisos', href: '/admin/permisos' },
  { title: 'Módulos del Sidebar', href: '/modulos-sidebar' },
];

const padreId = (m: ModuloSidebar) => m.padre?.id ?? m.modulo_padre_id ?? m.padre_id;

export default function Index({ modulos }: Props) {
  const [filtros, setFiltros] = useState<FiltrosModulo>(FILTROS_VACIOS);
  const [procesando, setProcesando] = useState<ModuloSidebar['id'] | null>(null);
  const [aEliminar, setAEliminar] = useState<ModuloSidebar | null>(null);

  // La lista sale siempre de las props del servidor (se refrescan tras cada acción)
  const { categorias, rolesDisponibles } = useExtraerDatos(modulos);
  const modulosFiltrados = useFiltrarModulos(modulos, filtros);
  const hayFiltros = JSON.stringify(filtros) !== JSON.stringify(FILTROS_VACIOS);

  // Sin filtros: árbol (principal → submódulos). Con filtros: lista plana con el padre indicado.
  const filas = useMemo(() => {
    if (hayFiltros) return modulosFiltrados.map((m) => ({ modulo: m, nivel: m.es_submenu ? 1 : 0 }));
    const porOrden = (a: ModuloSidebar, b: ModuloSidebar) => a.orden - b.orden;
    const principales = modulos.filter((m) => !m.es_submenu || !padreId(m)).sort(porOrden);
    const idsPrincipales = new Set(principales.map((m) => m.id));
    const resultado: { modulo: ModuloSidebar; nivel: number }[] = [];
    principales.forEach((p) => {
      resultado.push({ modulo: p, nivel: 0 });
      modulos
        .filter((m) => m.es_submenu && padreId(m) === p.id)
        .sort(porOrden)
        .forEach((s) => resultado.push({ modulo: s, nivel: 1 }));
    });
    // Submódulos cuyo padre no está en la lista (huérfanos)
    modulos.filter((m) => m.es_submenu && padreId(m) && !idsPrincipales.has(padreId(m)!)).forEach((s) => resultado.push({ modulo: s, nivel: 1 }));
    return resultado;
  }, [modulos, modulosFiltrados, hayFiltros]);

  const kpis = useMemo(
    () => ({
      activos: modulos.filter((m) => m.activo).length,
      principales: modulos.filter((m) => !m.es_submenu).length,
      submodulos: modulos.filter((m) => m.es_submenu).length,
      abiertos: modulos.filter((m) => !m.permisos?.length).length,
    }),
    [modulos],
  );

  const toggleActivo = (modulo: ModuloSidebar) => {
    setProcesando(modulo.id);
    router.patch(
      modulosService.toggleActivoUrl(modulo.id),
      {},
      {
        preserveScroll: true,
        preserveState: true,
        onSuccess: () => toast.success(`«${modulo.titulo}» ${modulo.activo ? 'desactivado' : 'activado'}`),
        onError: () => toast.error('Error al cambiar el estado del módulo'),
        onFinish: () => setProcesando(null),
      },
    );
  };

  const pedirEliminar = (modulo: ModuloSidebar) => {
    if ((modulo.submodulos_count ?? 0) > 0) {
      toast.error(`«${modulo.titulo}» tiene ${modulo.submodulos_count} submódulo(s). Elimínalos o muévelos primero.`);
      return;
    }
    setAEliminar(modulo);
  };

  const confirmarEliminar = () => {
    if (!aEliminar) return;
    const modulo = aEliminar;
    setProcesando(modulo.id);
    router.delete(modulosService.destroyUrl(modulo.id), {
      preserveScroll: true,
      preserveState: true,
      onSuccess: () => toast.success(`Módulo «${modulo.titulo}» eliminado`),
      onError: () => toast.error('Error al eliminar el módulo'),
      onFinish: () => setProcesando(null),
    });
    setAEliminar(null);
  };

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <Head title="Módulos del Sidebar" />

      <div className="mx-auto w-full max-w-7xl px-4 py-5">
        <PageHeader
          title="Módulos del sidebar"
          description="Menús de la barra lateral: orden, jerarquía, estado y permisos de acceso"
          actions={
            <Button size="sm" asChild>
              <Link href={modulosService.createUrl()}>
                <Plus className="h-4 w-4" />
                Crear módulo
              </Link>
            </Button>
          }
        />

        <BentoGrid className="md:grid-cols-8">
          <StatTile label="Módulos" value={modulos.length} icon={LayoutList} hint={`${kpis.principales} principales · ${kpis.submodulos} submódulos`} />
          <StatTile label="Activos" value={kpis.activos} icon={CircleCheck} hint={`${modulos.length - kpis.activos} inactivos`} />
          <StatTile label="Visibles para todos" value={kpis.abiertos} icon={Unlock} hint="sin permiso requerido" />
          <StatTile label="En dashboard" value={modulos.filter((m) => m.visible_dashboard).length} icon={LayoutDashboard} hint="accesos rápidos" />

          <BentoCard title="Estructura del menú" icon={LayoutList} className="md:col-span-8" bodyClassName="p-0">
            <ModulosFiltros
              categorias={categorias}
              rolesDisponibles={rolesDisponibles}
              filtros={filtros}
              onChange={setFiltros}
              totalResultados={modulosFiltrados.length}
              totalModulos={modulos.length}
            />

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th className="w-14 px-4 py-2 text-right font-medium">Orden</th>
                    <th className="px-4 py-2 font-medium">Módulo</th>
                    <th className="px-4 py-2 font-medium">Categoría</th>
                    <th className="px-4 py-2 font-medium">Acceso</th>
                    <th className="px-4 py-2 font-medium">Estado</th>
                    <th className="px-4 py-2 text-right font-medium">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filas.map(({ modulo, nivel }) => {
                    const permisos = modulo.permisos ?? [];
                    return (
                      <tr key={modulo.id} className={cn('hover:bg-muted/30', !modulo.activo && 'text-muted-foreground', nivel === 0 && !hayFiltros && 'bg-muted/10')}>
                        <td className="px-4 py-1.5 text-right font-mono text-xs text-muted-foreground tabular-nums">{modulo.orden}</td>
                        <td className="px-4 py-1.5">
                          <div className={cn('flex items-center gap-2', nivel === 1 && 'pl-5')}>
                            {nivel === 1 && <CornerDownRight className="h-3 w-3 shrink-0 text-muted-foreground/60" />}
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-muted/50"
                              style={modulo.color ? { color: modulo.color } : undefined}
                              title={modulo.icono ?? 'Sin ícono'}
                            >
                              <ModuloIcon nombre={modulo.icono} className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <div className={cn('truncate', nivel === 0 ? 'font-semibold' : 'font-medium')}>
                                {modulo.titulo}
                                {modulo.visible_dashboard && <LayoutDashboard className="ml-1.5 inline h-3 w-3 text-muted-foreground" aria-label="Visible en dashboard" />}
                              </div>
                              <div className="truncate font-mono text-[11px] text-muted-foreground">
                                {modulo.ruta}
                                {hayFiltros && modulo.padre && <span className="font-sans"> · en {modulo.padre.titulo}</span>}
                                {!hayFiltros && nivel === 0 && (modulo.submodulos_count ?? 0) > 0 && (
                                  <span className="font-sans"> · {modulo.submodulos_count} submódulos</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-1.5 text-xs">{modulo.categoria || <span className="text-muted-foreground/60">—</span>}</td>
                        <td className="px-4 py-1.5">
                          {permisos.length === 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                              <Unlock className="h-3 w-3" /> Todos
                            </span>
                          ) : (
                            <span className="inline-flex max-w-64 flex-wrap items-center gap-1" title={permisos.join('\n')}>
                              <Lock className="h-3 w-3 text-muted-foreground" />
                              {permisos.slice(0, 2).map((p) => (
                                <span key={p} className="rounded border bg-background px-1.5 py-px font-mono text-[11px]">
                                  {p}
                                </span>
                              ))}
                              {permisos.length > 2 && <span className="font-mono text-[11px] text-muted-foreground">+{permisos.length - 2}</span>}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-1.5">
                          <button
                            type="button"
                            onClick={() => toggleActivo(modulo)}
                            disabled={procesando === modulo.id}
                            title={modulo.activo ? 'Clic para desactivar' : 'Clic para activar'}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-opacity hover:opacity-80 disabled:opacity-50',
                              modulo.activo ? 'bg-green-50 text-green-800 dark:bg-green-950/50 dark:text-green-300' : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {modulo.activo ? <CircleCheck className="h-3 w-3" /> : <CircleSlash className="h-3 w-3" />}
                            {modulo.activo ? 'Activo' : 'Inactivo'}
                          </button>
                        </td>
                        <td className="px-4 py-1.5">
                          <div className="flex justify-end gap-0.5">
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Editar">
                              <Link href={modulosService.editUrl(modulo.id)} aria-label={`Editar ${modulo.titulo}`}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Link>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                              onClick={() => pedirEliminar(modulo)}
                              disabled={procesando === modulo.id}
                              title={(modulo.submodulos_count ?? 0) > 0 ? 'Tiene submódulos: no se puede eliminar' : 'Eliminar'}
                              aria-label={`Eliminar ${modulo.titulo}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filas.length === 0 && (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                {modulos.length === 0 ? 'No hay módulos registrados.' : 'Ningún módulo coincide con los filtros.'}
              </p>
            )}
          </BentoCard>
        </BentoGrid>
      </div>

      <ConfirmDialog
        open={aEliminar !== null}
        onOpenChange={(open) => !open && setAEliminar(null)}
        title="Eliminar módulo"
        confirmLabel="Eliminar módulo"
        description={
          aEliminar && (
            <>
              Se eliminará <strong>{aEliminar.titulo}</strong> (<span className="font-mono">{aEliminar.ruta}</span>) del menú lateral. Esta acción no se puede deshacer.
            </>
          )
        }
        onConfirm={confirmarEliminar}
      />
    </AppLayout>
  );
}
