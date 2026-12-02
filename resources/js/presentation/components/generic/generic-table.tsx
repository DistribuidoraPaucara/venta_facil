// Presentation Layer: Generic table — Enterprise Minimal + Data-Dense
import { Button } from '@/presentation/components/ui/button';
import type { BaseEntity, TableColumn } from '@/domain/entities/generic';
import { useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import productosService from '@/infrastructure/services/productos.service';
import NotificationService from '@/infrastructure/services/notification.service';
import { ArrowDown, ArrowUp, ChevronsUpDown, DollarSign, Eye, Image, MoreVertical, Package, Pencil, SearchX, Trash2, X } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/presentation/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/presentation/components/ui/dropdown-menu';

interface ProductoLike extends BaseEntity {
  nombre?: string;
  precios?: { nombre: string; monto: number; tipo_precio_id?: number }[];
  codigos?: { codigo: string; es_principal?: boolean; tipo?: string }[];
  perfil?: { url?: string; file?: File | null } | null;
  galeria?: { id?: number; url?: string; file?: File | null; _delete?: boolean }[];
  historial_precios?: { id?: number; tipo_precio_nombre?: string; fecha_cambio?: string; valor_anterior?: number; valor_nuevo?: number; porcentaje_cambio?: number; motivo?: string; usuario?: string }[];
}

interface FiltersState { [k: string]: string | number | undefined | null; }

interface GenericTableProps<T extends BaseEntity> {
  entities: T[];
  columns: TableColumn<T>[];
  onEdit: (entity: T) => void;
  onDelete: (entity: T) => void;
  entityName: string;
  isLoading?: boolean;
  puedeEditar?: boolean;
  puedeEliminar?: boolean;
}

/**
 * Obtiene el valor de una propiedad anidada usando notación de punto
 * Ejemplo: getNestedValue({ user: { name: 'John' } }, 'user.name') => 'John'
 */
function getNestedValue<T>(obj: T, path: string): unknown {
  const keys = path.split('.');
  let value: any = obj;

  for (const key of keys) {
    if (value === null || value === undefined) {
      return undefined;
    }
    value = value[key];
  }

  return value;
}

export default function GenericTable<T extends BaseEntity>({
  entities,
  columns,
  onEdit,
  onDelete,
  entityName,
  isLoading = false,
  puedeEditar = true,
  puedeEliminar = true
}: GenericTableProps<T>) {
  const [historialModal, setHistorialModal] = useState<{ entity: ProductoLike } | null>(null);
  const [quickPrecioModal, setQuickPrecioModal] = useState<{ entity: ProductoLike } | null>(null);
  const [quickImagenModal, setQuickImagenModal] = useState<{ entity: ProductoLike } | null>(null);
  const [quickViewModal, setQuickViewModal] = useState<{ entity: T } | null>(null);

  const openHistorialModal = (entity: ProductoLike) => setHistorialModal({ entity });
  const closeHistorialModal = () => setHistorialModal(null);
  const closeQuickPrecioModal = () => setQuickPrecioModal(null);
  const closeQuickImagenModal = () => setQuickImagenModal(null);
  const openQuickViewModal = (entity: T) => setQuickViewModal({ entity });
  const closeQuickViewModal = () => setQuickViewModal(null);

  const openQuickPrecioModal = (entity: T | ProductoLike) => {
    const prod = entity as ProductoLike;
    if (prod.precios || prod.codigos) {
      const clone: ProductoLike = JSON.parse(JSON.stringify({
        precios: prod.precios || [],
        codigos: prod.codigos || [],
        id: prod.id,
        nombre: prod.nombre
      }));
      setQuickPrecioModal({ entity: clone });
    }
  };
  const openQuickImagenModal = (entity: T | ProductoLike) => {
    const prod = entity as ProductoLike;
    if (prod.perfil || prod.galeria) {
      setQuickImagenModal({ entity: { id: prod.id, nombre: prod.nombre, perfil: prod.perfil || null, galeria: prod.galeria || [] } });
    }
  };

  const saveQuickPreciosCodigos = () => {
    if (!quickPrecioModal?.entity?.id) return;
    const { entity } = quickPrecioModal;
    const formData = new FormData();
    formData.append('_method', 'PUT');
    (entity.precios || []).forEach((p, i) => {
      if (!p.nombre?.trim()) return;
      formData.append(`precios[${i}][nombre]`, p.nombre);
      formData.append(`precios[${i}][monto]`, String(p.monto ?? 0));
      if (p.tipo_precio_id != null) formData.append(`precios[${i}][tipo_precio_id]`, String(p.tipo_precio_id));
    });
    (entity.codigos || []).forEach((c, i) => {
      if (!c.codigo?.trim()) return;
      formData.append(`codigos[${i}][codigo]`, c.codigo.trim());
      if (c.es_principal) formData.append(`codigos[${i}][es_principal]`, '1');
      if (c.tipo) formData.append(`codigos[${i}][tipo]`, c.tipo);
    });
    const toastId = NotificationService.loading('Guardando cambios de precios y códigos...');
    router.post(productosService.updateUrl(entity.id), formData, {
      forceFormData: true,
      preserveScroll: true,
      onSuccess: () => { NotificationService.dismiss(toastId); NotificationService.success('Precios y códigos actualizados'); closeQuickPrecioModal(); router.reload({ only: ['productos'] }); },
      onError: () => { NotificationService.dismiss(toastId); NotificationService.error('Error al actualizar precios/códigos'); }
    });
  };

  const saveQuickImagenes = () => {
    if (!quickImagenModal?.entity?.id) return;
    const { entity } = quickImagenModal;
    const formData = new FormData();
    formData.append('_method', 'PUT');
    if (entity.perfil?.file instanceof File) formData.append('perfil', entity.perfil.file);
    (entity.galeria || []).forEach((img, i) => {
      if (img._delete && img.id) { formData.append(`galeria_eliminar[${i}]`, String(img.id)); }
      else if (img.file instanceof File) { formData.append(`galeria[${i}]`, img.file); }
    });
    const toastId = NotificationService.loading('Guardando imágenes...');
    router.post(productosService.updateUrl(entity.id), formData, {
      forceFormData: true,
      preserveScroll: true,
      onSuccess: () => { NotificationService.dismiss(toastId); NotificationService.success('Imágenes actualizadas'); closeQuickImagenModal(); router.reload({ only: ['productos'] }); },
      onError: () => { NotificationService.dismiss(toastId); NotificationService.error('Error al actualizar imágenes'); }
    });
  };

  const { props } = usePage<{ props?: { filters?: FiltersState } }>() as unknown as { props: { filters?: FiltersState } };
  const currentFilters: FiltersState = props?.filters || {};
  const orderBy = currentFilters.order_by || (currentFilters as Record<string, unknown>).orderBy || undefined;
  const orderDir = (currentFilters.order_dir || (currentFilters as Record<string, unknown>).orderDir || 'desc') as 'asc' | 'desc';

  const toggleSort = (col: TableColumn<T>) => {
    if (!col.sortable) return;
    const newDir: 'asc' | 'desc' = orderBy === col.key ? (orderDir === 'asc' ? 'desc' : 'asc') : 'asc';
    const raw: Record<string, unknown> = { ...currentFilters, order_by: String(col.key), order_dir: newDir };
    const query: Record<string, string | number> = {};
    Object.entries(raw).forEach(([k, v]) => { if (v != null) query[k] = typeof v === 'number' ? v : String(v); });
    router.get(window.location.pathname, query, { preserveState: true, preserveScroll: true });
  };

  const hayFiltros = Object.entries(currentFilters).some(([k, v]) => k !== 'order_by' && k !== 'order_dir' && k !== 'page' && v !== '' && v != null);

  if (!entities.length && !isLoading) {
    return (
      <div className="rounded-lg border border-dashed bg-card px-4 py-10 text-center">
        <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
          {hayFiltros ? <SearchX className="h-4 w-4" /> : <Package className="h-4 w-4" />}
        </span>
        <p className="text-sm font-medium">{hayFiltros ? 'Sin resultados' : `No hay ${entityName}s registrados`}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {hayFiltros ? 'Ningún registro coincide con la búsqueda o los filtros aplicados.' : `Cuando agregues un ${entityName} aparecerá aquí.`}
        </p>
      </div>
    );
  }

  const alignClass = (column: TableColumn<T>) => (column.type === 'number' && column.key !== 'id' ? 'text-right' : 'text-left');

  // Columnas que se ocultan en pantallas angostas (clases estáticas para que Tailwind las genere)
  const HIDE_BELOW: Record<string, string> = {
    sm: 'hidden sm:table-cell',
    md: 'hidden md:table-cell',
    lg: 'hidden lg:table-cell',
    xl: 'hidden xl:table-cell',
  };
  const hideClass = (column: TableColumn<T>) => (column.hideBelow ? HIDE_BELOW[column.hideBelow] : '');

  const renderCellValue = (column: TableColumn<T>, entity: T) => {
    // Usar getNestedValue para soportar propiedades anidadas como 'localidad.nombre'
    const value = getNestedValue(entity, column.key as string);
    if (column.render) {
      if (column.key === 'historial_precios') return column.render(value as never, entity, openHistorialModal as unknown as (e: T) => void);
      return column.render(value as never, entity);
    }
    switch (column.type) {
      case 'boolean':
        // Verde = activo; gris = inactivo (neutro). Siempre con texto.
        return value ? (
          <span className="inline-flex items-center gap-1 rounded-md border border-green-200 bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400">
            <span className="h-1.5 w-1.5 rounded-full bg-green-600 dark:bg-green-400" />
            Activo
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
            Inactivo
          </span>
        );
      case 'date':
        return value ? (
          <span className="whitespace-nowrap tabular-nums">
            {new Date(String(value)).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
          </span>
        ) : (
          <span className="text-muted-foreground/50">—</span>
        );
      case 'number': {
        const numValue = typeof value === 'number' ? value : (typeof value === 'string' && value !== '' ? parseFloat(value) : null);
        return numValue !== null && !isNaN(numValue) ? (
          <span className="font-mono tabular-nums text-foreground">
            {numValue.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
          </span>
        ) : (
          <span className="text-muted-foreground/50">—</span>
        );
      }
      default:
        if (value && typeof value === 'object' && 'codigo' in (value as Record<string, unknown>) && 'nombre' in (value as Record<string, unknown>)) {
          const v = value as { codigo: string; nombre: string };
          return (
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded border bg-muted/50 px-1 font-mono text-[11px]">{v.codigo}</span>
              <span>{v.nombre}</span>
            </span>
          );
        }
        if (value && typeof value === 'object' && 'nombre' in (value as Record<string, unknown>)) {
          return <span>{(value as { nombre: string }).nombre || '—'}</span>;
        }
        return value ? <span>{String(value)}</span> : <span className="text-muted-foreground/50">—</span>;
    }
  };

  // Skeleton Loader Component
  const SkeletonRow = ({ i }: { i: number }) => (
    <tr className="animate-pulse">
      {columns.map((column, idx) => (
        <td key={String(column.key)} className={`px-3 py-2 ${hideClass(column)}`}>
          <div className={`h-3.5 rounded bg-muted ${idx === 0 ? 'w-10' : ''}`} style={idx === 0 ? undefined : { width: `${50 + ((i * 7 + idx * 13) % 40)}%` }} />
        </td>
      ))}
      <td className="px-3 py-2">
        <div className="ml-auto h-6 w-14 rounded bg-muted" />
      </td>
    </tr>
  );

  return (
    <TooltipProvider>
      <div className="relative overflow-hidden rounded-lg border bg-card shadow-xs">
        <div className="max-h-[calc(100vh-300px)] overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
              <tr>
                {columns.map(column => {
                  const activo = orderBy === column.key;
                  return (
                    <th
                      key={String(column.key)}
                      scope="col"
                      aria-sort={activo ? (orderDir === 'asc' ? 'ascending' : 'descending') : undefined}
                      className={`px-3 py-2 text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase ${alignClass(column)} ${hideClass(column)}`}
                    >
                      {column.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(column)}
                          className={`group inline-flex items-center gap-1 uppercase hover:text-foreground ${activo ? 'text-foreground' : ''}`}
                        >
                          {column.label}
                          {activo ? (
                            orderDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                          ) : (
                            <ChevronsUpDown className="h-3 w-3 opacity-40 group-hover:opacity-80" />
                          )}
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  );
                })}
                <th scope="col" className="sticky right-0 bg-muted/60 px-3 py-2 text-right text-[11px] font-medium tracking-wide text-muted-foreground uppercase backdrop-blur">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                [0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} i={i} />)
              ) : (
                entities.map((entity) => (
                  <tr key={entity.id} className="group bg-card transition-colors hover:bg-muted/40">
                    {columns.map((column, colIdx) => (
                      <td key={String(column.key)} className={`px-3 py-1.5 align-middle ${alignClass(column)} ${hideClass(column)}`}>
                        {column.key === 'id' ? (
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">#{entity.id}</span>
                        ) : (
                          <div className={colIdx === 1 || (colIdx === 0 && columns[0]?.key !== 'id') ? 'font-medium text-foreground' : 'text-muted-foreground'}>
                            {renderCellValue(column, entity)}
                          </div>
                        )}
                      </td>
                    ))}
                    <td className="sticky right-0 bg-card px-2 py-1 group-hover:bg-muted/40">
                      <div className="flex items-center justify-end gap-0.5">
                        {puedeEditar && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onEdit(entity)}
                                disabled={isLoading}
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                aria-label={`Editar ${entityName}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p className="text-xs">Editar {entityName}</p>
                            </TooltipContent>
                          </Tooltip>
                        )}

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground" aria-label="Más acciones">
                              <MoreVertical className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem onClick={() => openQuickViewModal(entity)}>
                              <Eye className="mr-2 h-4 w-4" />
                              Vista rápida
                            </DropdownMenuItem>

                            {'precios' in (entity as unknown as Record<string, unknown>) && (
                              <DropdownMenuItem onClick={() => openQuickPrecioModal(entity)}>
                                <DollarSign className="mr-2 h-4 w-4" />
                                Editar precios y códigos
                              </DropdownMenuItem>
                            )}

                            {'perfil' in (entity as unknown as Record<string, unknown>) && (
                              <DropdownMenuItem onClick={() => openQuickImagenModal(entity)}>
                                <Image className="mr-2 h-4 w-4" />
                                Editar imágenes
                              </DropdownMenuItem>
                            )}

                            {puedeEliminar && <DropdownMenuSeparator />}

                            {puedeEliminar && (
                              <DropdownMenuItem
                                onClick={() => onDelete(entity)}
                                disabled={isLoading}
                                className="text-red-600 focus:bg-red-50 focus:text-red-600 dark:text-red-400 dark:focus:bg-red-950/40 dark:focus:text-red-400"
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Eliminar
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {historialModal?.entity?.historial_precios && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="relative w-full max-w-lg rounded-lg border bg-card p-4 shadow-lg">
            <button className="absolute top-2.5 right-2.5 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={closeHistorialModal} aria-label="Cerrar"><X className="h-4 w-4" /></button>
            <h2 className="mb-3 border-b pb-2 pr-8 text-sm font-semibold">Historial de precios de {historialModal.entity.nombre}</h2>
            {historialModal.entity.historial_precios.length === 0 ? <div className="text-muted-foreground italic">Sin historial de precios.</div> : (
              <div className="space-y-4 max-h-96 overflow-y-auto">
                {historialModal.entity.historial_precios.map((h, i) => (
                  <div key={h.id || i} className="border-b pb-2 mb-2 last:border-b-0 last:pb-0 last:mb-0">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium">{h.tipo_precio_nombre}</span>
                      <span className="text-xs text-muted-foreground">{h.fecha_cambio}</span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs mt-1">
                      <span className="rounded border bg-muted/50 px-1.5 py-0.5">Anterior: <b>{h.valor_anterior}</b></span>
                      <span className="rounded border bg-muted/50 px-1.5 py-0.5">Nuevo: <b>{h.valor_nuevo}</b></span>
                      <span className="rounded border bg-muted/50 px-1.5 py-0.5">% Cambio: <b>{h.porcentaje_cambio}</b></span>
                      <span className="rounded border bg-muted/50 px-1.5 py-0.5">Motivo: <b>{h.motivo}</b></span>
                      <span className="rounded border bg-muted/50 px-1.5 py-0.5">Usuario: <b>{h.usuario}</b></span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {quickPrecioModal?.entity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border bg-card p-4 shadow-lg">
            <button className="absolute top-2.5 right-2.5 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={closeQuickPrecioModal} aria-label="Cerrar"><X className="h-4 w-4" /></button>
            <h2 className="mb-3 border-b pb-2 pr-8 text-sm font-semibold">Precios y Códigos - {quickPrecioModal.entity.nombre}</h2>
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Precios</h3>
                <div className="space-y-2">
                  {(quickPrecioModal.entity.precios || []).map((p, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input className="h-8 flex-1 rounded-md border bg-background px-2 text-sm" value={p.nombre} placeholder="Nombre" onChange={e => { const next = [...(quickPrecioModal.entity.precios || [])]; next[i].nombre = e.target.value; setQuickPrecioModal(m => m ? { entity: { ...m.entity, precios: next } } : m); }} />
                      <input type="number" step="0.01" className="h-8 w-32 rounded-md border bg-background px-2 text-right font-mono text-sm tabular-nums" value={p.monto} onChange={e => { const next = [...(quickPrecioModal.entity.precios || [])]; next[i].monto = parseFloat(e.target.value || '0'); setQuickPrecioModal(m => m ? { entity: { ...m.entity, precios: next } } : m); }} />
                      <button type="button" className="text-xs text-red-600 hover:underline dark:text-red-400" onClick={() => { const next = [...(quickPrecioModal.entity.precios || [])]; next.splice(i, 1); setQuickPrecioModal(m => m ? { entity: { ...m.entity, precios: next } } : m); }}>Quitar</button>
                    </div>
                  ))}
                  <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setQuickPrecioModal(m => m ? { entity: { ...m.entity, precios: [...(m.entity.precios || []), { nombre: '', monto: 0 }] } } : m)}>+ Agregar precio</button>
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Códigos de Barra</h3>
                <div className="space-y-2">
                  {(quickPrecioModal.entity.codigos || []).map((c, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input className="h-8 flex-1 rounded-md border bg-background px-2 font-mono text-sm" value={c.codigo} placeholder="Código de barras" onChange={e => { const next = [...(quickPrecioModal.entity.codigos || [])]; next[i].codigo = e.target.value; setQuickPrecioModal(m => m ? { entity: { ...m.entity, codigos: next } } : m); }} />
                      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!c.es_principal} onChange={e => { const next = [...(quickPrecioModal.entity.codigos || [])].map((x, idx) => ({ ...x, es_principal: idx === i ? e.target.checked : false })); setQuickPrecioModal(m => m ? { entity: { ...m.entity, codigos: next } } : m); }} /> Principal</label>
                      <button type="button" className="text-xs text-red-600 hover:underline dark:text-red-400" onClick={() => { const next = [...(quickPrecioModal.entity.codigos || [])]; next.splice(i, 1); setQuickPrecioModal(m => m ? { entity: { ...m.entity, codigos: next } } : m); }}>Quitar</button>
                    </div>
                  ))}
                  <button type="button" className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setQuickPrecioModal(m => m ? { entity: { ...m.entity, codigos: [...(m.entity.codigos || []), { codigo: '', es_principal: false }] } } : m)}>+ Agregar código</button>
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="ghost" size="sm" onClick={closeQuickPrecioModal}>Cancelar</Button>
                <Button size="sm" onClick={saveQuickPreciosCodigos}>Guardar</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {quickImagenModal?.entity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border bg-card p-4 shadow-lg">
            <button className="absolute top-2.5 right-2.5 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={closeQuickImagenModal} aria-label="Cerrar"><X className="h-4 w-4" /></button>
            <h2 className="mb-3 border-b pb-2 pr-8 text-sm font-semibold">Imágenes - {quickImagenModal.entity.nombre}</h2>
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Imagen principal</h3>
                <div className="flex items-start gap-4">
                  {quickImagenModal.entity.perfil?.url ? <img src={quickImagenModal.entity.perfil.url} alt="Perfil" className="h-20 w-20 rounded-md border object-cover" /> : <div className="flex h-20 w-20 items-center justify-center rounded-md border border-dashed text-[11px] text-muted-foreground">Sin imagen</div>}
                  <div className="space-y-2 text-xs">
                    <input type="file" accept="image/*" onChange={e => { const file = e.target.files?.[0]; if (file) { setQuickImagenModal(m => m ? { entity: { ...m.entity, perfil: { ...(m.entity.perfil || {}), file, url: URL.createObjectURL(file) } } } : m); } }} />
                    {quickImagenModal.entity.perfil?.url && <button type="button" className="text-red-600 hover:underline dark:text-red-400" onClick={() => setQuickImagenModal(m => m ? { entity: { ...m.entity, perfil: null } } : m)}>Quitar</button>}
                  </div>
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Galería</h3>
                <div className="grid grid-cols-5 gap-2 mb-2">
                  {(quickImagenModal.entity.galeria || []).map((img, i) => (
                    <div key={i} className="group relative overflow-hidden rounded-md border">
                      {img.url ? <img src={img.url} alt={`Img ${i + 1}`} className="object-cover w-full h-24" /> : img.file ? <img src={URL.createObjectURL(img.file)} alt={`New ${i + 1}`} className="object-cover w-full h-24" /> : <div className="w-full h-24 flex items-center justify-center text-[10px] text-muted-foreground">Nueva</div>}
                      <button type="button" onClick={() => { const next = [...(quickImagenModal.entity.galeria || [])]; if (next[i].id) { next[i]._delete = !next[i]._delete; } else { next.splice(i, 1); } setQuickImagenModal(m => m ? { entity: { ...m.entity, galeria: next } } : m); }} aria-label={img._delete ? 'Deshacer quitar imagen' : 'Quitar imagen'} className={`absolute top-1 right-1 rounded bg-background/90 p-0.5 text-red-600 shadow-xs hover:bg-background dark:text-red-400 ${img._delete ? 'ring-2 ring-red-500' : ''}`}><X className="h-3 w-3" /></button>{img._delete && <span className="absolute inset-x-0 bottom-0 bg-red-600/90 py-0.5 text-center text-[10px] font-medium text-white">Se quitará</span>}
                    </div>
                  ))}
                </div>
                <input type="file" accept="image/*" multiple className="text-xs" onChange={e => { const files = Array.from(e.target.files || []); if (files.length) { const next = [...(quickImagenModal.entity.galeria || []), ...files.map(f => ({ file: f }))]; setQuickImagenModal(m => m ? { entity: { ...m.entity, galeria: next } } : m); } }} />
              </div>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="ghost" size="sm" onClick={closeQuickImagenModal}>Cancelar</Button>
                <Button size="sm" onClick={saveQuickImagenes}>Guardar</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {quickViewModal?.entity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="quick-view-title">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border bg-card shadow-lg">
            <header className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                  <Eye className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h2 id="quick-view-title" className="truncate text-sm font-semibold">Vista rápida</h2>
                  <p className="text-xs text-muted-foreground">Detalle del {entityName} · #{quickViewModal.entity.id}</p>
                </div>
              </div>
              <button className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={closeQuickViewModal} aria-label="Cerrar">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-4">
              <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                {columns.map((column) => {
                  const value = getNestedValue(quickViewModal.entity, column.key as string);
                  if (value === undefined || value === null || column.key === 'historial_precios' || column.key === 'id') return null;
                  return (
                    <div key={String(column.key)} className={`flex flex-col gap-1 border-b py-2 text-sm ${column.key === 'perfil' ? 'sm:col-span-2' : ''}`}>
                      <dt className="text-xs text-muted-foreground">{column.label}</dt>
                      <dd className="min-w-0 break-words font-medium">{renderCellValue(column, quickViewModal.entity)}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>

            <footer className="flex justify-end gap-2 border-t px-4 py-2.5">
              <Button variant="ghost" size="sm" onClick={closeQuickViewModal}>
                Cerrar
              </Button>
              {puedeEditar && (
                <Button
                  size="sm"
                  onClick={() => {
                    closeQuickViewModal();
                    onEdit(quickViewModal.entity);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </Button>
              )}
            </footer>
          </div>
        </div>
      )}
    </TooltipProvider>
  );
}
