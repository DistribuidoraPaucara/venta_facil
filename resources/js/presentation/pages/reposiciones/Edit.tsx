/**
 * Editar una reposición en BORRADOR: almacenes, observaciones y cantidades de sus productos.
 * Los productos quitados quedan en la lista (atenuados) para poder restaurarlos antes de guardar.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { Head, Link, useForm } from '@inertiajs/react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { route } from '@/infrastructure/routing/routes';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, Field, PageHeader } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Textarea } from '@/presentation/components/ui/textarea';
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, Package, RotateCcw, Save, StickyNote, Trash2, Warehouse } from 'lucide-react';

interface Almacen {
  id: number;
  nombre: string;
}

interface Producto {
  id: number;
  nombre: string;
  sku: string | null;
  unidad?: { nombre: string } | null;
}

interface Detalle {
  producto_id: number;
  cantidad_solicitada: number;
}

interface ReposicionData {
  id: number;
  numero: string;
  almacen_origen_id: number;
  almacen_destino_id: number;
  observaciones: string | null;
  detalles: Array<{ producto_id: number; cantidad_solicitada: number | string; producto: Producto | null }>;
}

interface Props {
  reposicion: ReposicionData;
  almacenes: Almacen[];
}

function ReposicionesEdit({ reposicion, almacenes }: Props) {
  // Todos los productos originales, para mostrar los quitados y poder restaurarlos
  const originales = reposicion.detalles.map((d) => ({
    producto_id: d.producto_id,
    cantidad: Math.floor(Number(d.cantidad_solicitada)) || 1,
    producto: d.producto,
  }));

  const { data, setData, put, transform, errors, processing } = useForm({
    almacen_origen_id: reposicion.almacen_origen_id.toString(),
    almacen_destino_id: reposicion.almacen_destino_id.toString(),
    observaciones: reposicion.observaciones || '',
    detalles: originales.map((o) => ({ producto_id: o.producto_id, cantidad_solicitada: o.cantidad })) as Detalle[],
  });
  const [quitados, setQuitados] = useState<Set<number>>(new Set());

  const cantidadDe = (productoId: number) => data.detalles.find((d) => d.producto_id === productoId)?.cantidad_solicitada ?? 0;

  const actualizarCantidad = (productoId: number, cantidad: number) =>
    setData(
      'detalles',
      data.detalles.map((d) => (d.producto_id === productoId ? { ...d, cantidad_solicitada: cantidad } : d)),
    );

  const alternarQuitado = (productoId: number) => {
    const nuevos = new Set(quitados);
    if (nuevos.has(productoId)) nuevos.delete(productoId);
    else nuevos.add(productoId);
    setQuitados(nuevos);
  };

  const activos = data.detalles.filter((d) => !quitados.has(d.producto_id));
  const invalidos = activos.filter((d) => !(d.cantidad_solicitada >= 1) || !Number.isInteger(d.cantidad_solicitada)).length;
  const mismoAlmacen = data.almacen_origen_id !== '' && data.almacen_origen_id === data.almacen_destino_id;
  const totalUnidades = activos.reduce((s, d) => s + (d.cantidad_solicitada || 0), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mismoAlmacen) return void toast.error('El almacén de origen y el de destino deben ser distintos');
    if (activos.length === 0) return void toast.error('La reposición debe tener al menos un producto');
    if (invalidos > 0) return void toast.error(`Hay ${invalidos} producto(s) con cantidad inválida`);

    // Solo se envían los productos que no se quitaron
    transform((d) => ({ ...d, detalles: d.detalles.filter((x) => !quitados.has(x.producto_id)) }));
    put(route('reposiciones.update', reposicion.id), {
      onError: (errs) => toast.error(Object.values(errs).join(' ') || 'No se pudo guardar la reposición'),
    });
  };

  const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
  const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
  const errorDetalles = Object.entries(errors).find(([k]) => k.startsWith('detalles'))?.[1];

  return (
    <>
      <Head title={`Editar ${reposicion.numero}`} />

      <form onSubmit={submit} className="space-y-3 p-3 md:p-4">
        <PageHeader
          title={
            <span>
              Editar reposición <span className="font-mono">{reposicion.numero}</span>
            </span>
          }
          description="Solo se pueden editar las reposiciones en borrador"
          actions={
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link href={route('reposiciones.show', reposicion.id)}>
                  <ArrowLeft className="h-4 w-4" /> Cancelar
                </Link>
              </Button>
              <Button type="submit" size="sm" disabled={processing || activos.length === 0 || invalidos > 0 || mismoAlmacen}>
                {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Guardar cambios
              </Button>
            </>
          }
        />

        <div className="grid gap-3 lg:grid-cols-[18rem_minmax(0,1fr)]">
          {/* Datos generales */}
          <div className="space-y-3">
            <BentoCard title="Ruta" icon={Warehouse} bodyClassName="space-y-3">
              <Field label="Origen (sale de)" htmlFor="almacen_origen_id" required error={errors.almacen_origen_id}>
                <select
                  id="almacen_origen_id"
                  value={data.almacen_origen_id}
                  onChange={(e) => setData('almacen_origen_id', e.target.value)}
                  className={cn(inputDenso, 'w-full')}
                >
                  <option value="">Seleccionar…</option>
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex justify-center text-muted-foreground">
                <ArrowRight className="h-4 w-4 rotate-90" />
              </div>
              <Field label="Destino (entra a)" htmlFor="almacen_destino_id" required error={errors.almacen_destino_id}>
                <select
                  id="almacen_destino_id"
                  value={data.almacen_destino_id}
                  onChange={(e) => setData('almacen_destino_id', e.target.value)}
                  className={cn(inputDenso, 'w-full', mismoAlmacen && 'border-red-500')}
                >
                  <option value="">Seleccionar…</option>
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </Field>
              {mismoAlmacen && (
                <p className="flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
                  <AlertCircle className="h-3 w-3" /> El origen y el destino deben ser distintos.
                </p>
              )}
            </BentoCard>

            <BentoCard title="Observaciones" icon={StickyNote}>
              <Textarea
                value={data.observaciones}
                onChange={(e) => setData('observaciones', e.target.value)}
                placeholder="Notas para quien recibe…"
                rows={3}
                className="text-sm md:text-sm!"
              />
            </BentoCard>
          </div>

          {/* Productos */}
          <div className="overflow-hidden rounded-lg border bg-card text-card-foreground shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
              <h2 className="inline-flex items-center gap-2 text-sm font-medium">
                <Package className="h-4 w-4 text-muted-foreground" /> Productos
              </h2>
              <span className="text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{activos.length}</span> producto(s) · <span className="font-mono tabular-nums">{totalUnidades}</span> unidades
                {quitados.size > 0 && <> · {quitados.size} quitado(s)</>}
              </span>
            </div>
            {errorDetalles && (
              <p className="flex items-center gap-1 border-b bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="h-3.5 w-3.5" /> {errorDetalles}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-[13px]">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className={th}>Producto</th>
                    <th className={th}>SKU</th>
                    <th className={cn(th, 'text-right')}>Cantidad</th>
                    <th className={cn(th, 'text-right')}>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {originales.map((o) => {
                    const quitado = quitados.has(o.producto_id);
                    const cantidad = cantidadDe(o.producto_id);
                    const invalida = !quitado && (!(cantidad >= 1) || !Number.isInteger(cantidad));
                    return (
                      <tr key={o.producto_id} className={cn('transition-colors', quitado ? 'bg-muted/30 text-muted-foreground' : 'hover:bg-muted/40')}>
                        <td className="px-3 py-2">
                          <span className={cn('font-medium', quitado && 'line-through')}>{o.producto?.nombre ?? `Producto #${o.producto_id}`}</span>
                          {quitado && <span className="ml-2 text-[11px]">no se incluirá</span>}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">{o.producto?.sku || '—'}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={cantidad || ''}
                            disabled={quitado}
                            onChange={(e) => actualizarCantidad(o.producto_id, Math.floor(Number(e.target.value)) || 0)}
                            aria-label={`Cantidad de ${o.producto?.nombre ?? o.producto_id}`}
                            aria-invalid={invalida}
                            className={cn(
                              inputDenso,
                              'h-7 w-20 text-right font-mono font-semibold tabular-nums disabled:opacity-50',
                              invalida && 'border-red-500 focus-visible:ring-red-500/30',
                            )}
                          />
                          <span className="ml-1.5 inline-block w-16 truncate text-left align-middle text-[10px] text-muted-foreground">{o.producto?.unidad?.nombre ?? ''}</span>
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => alternarQuitado(o.producto_id)}
                            className={cn(
                              'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground',
                              quitado ? 'hover:bg-muted hover:text-foreground' : 'hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400',
                            )}
                          >
                            {quitado ? (
                              <>
                                <RotateCcw className="h-3.5 w-3.5" /> Restaurar
                              </>
                            ) : (
                              <>
                                <Trash2 className="h-3.5 w-3.5" /> Quitar
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {activos.length === 0 && (
              <p className="flex items-center gap-1 border-t px-3 py-2 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="h-3.5 w-3.5" /> Restaura al menos un producto para poder guardar.
              </p>
            )}
          </div>
        </div>
      </form>
    </>
  );
}

ReposicionesEdit.layout = (page: React.ReactNode) => <AppLayout>{page}</AppLayout>;

export default ReposicionesEdit;
