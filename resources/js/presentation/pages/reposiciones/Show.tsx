/**
 * Detalle de una reposición: almacenes, productos (solicitado / recibido) y su recorrido por estados.
 * Acciones según estado y permisos: BORRADOR → editar, enviar o eliminar · ENVIADO → confirmar recepción.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { route } from '@/infrastructure/routing/routes';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  FilePen,
  Loader2,
  Package,
  PackageCheck,
  Pencil,
  Send,
  StickyNote,
  Trash2,
  Truck,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';

type Estado = 'BORRADOR' | 'ENVIADO' | 'RECIBIDO';

interface Detalle {
  id: number;
  producto_id: number;
  cantidad_solicitada: number | string;
  cantidad_recibida: number | string | null;
  producto: { id: number; nombre: string; sku: string | null; unidad?: { nombre: string } | null } | null;
}

interface Reposicion {
  id: number;
  numero: string;
  estado: Estado;
  almacen_origen: { id: number; nombre: string } | null;
  almacen_destino: { id: number; nombre: string } | null;
  usuario: { id: number; name: string } | null;
  observaciones: string | null;
  fecha_envio: string | null;
  fecha_recepcion: string | null;
  detalles: Detalle[];
  created_at: string;
}

interface Props {
  reposicion: Reposicion;
  puede: { editar: boolean; eliminar: boolean; enviar: boolean; recibir: boolean };
}

// El color se usa solo para el estado, y siempre con icono + texto
const ESTADOS: Record<Estado, { etiqueta: string; icono: LucideIcon; chip: string }> = {
  BORRADOR: { etiqueta: 'Borrador', icono: FilePen, chip: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300' },
  ENVIADO: { etiqueta: 'Enviado', icono: Truck, chip: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300' },
  RECIBIDO: {
    etiqueta: 'Recibido',
    icono: CheckCircle2,
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
  },
};

const numero = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0);
  return Number.isInteger(v) ? String(v) : String(parseFloat(v.toFixed(2)));
};

const fechaHora = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    : null;

function ReposicionesShow({ reposicion: r, puede }: Props) {
  const [procesando, setProcesando] = useState<null | 'enviar' | 'recibir' | 'eliminar'>(null);
  const estado = ESTADOS[r.estado] ?? ESTADOS.BORRADOR;
  const IconoEstado = estado.icono;
  const recibida = r.estado === 'RECIBIDO';

  const solicitadas = r.detalles.reduce((s, d) => s + Number(d.cantidad_solicitada ?? 0), 0);
  const recibidas = r.detalles.reduce((s, d) => s + Number(d.cantidad_recibida ?? 0), 0);
  const conFaltante = recibida ? r.detalles.filter((d) => Number(d.cantidad_recibida ?? 0) < Number(d.cantidad_solicitada ?? 0)).length : 0;

  const accion = (tipo: 'enviar' | 'recibir' | 'eliminar') => {
    const textos = {
      enviar: `¿Enviar la reposición ${r.numero}? Ya no se podrá editar.`,
      recibir: `¿Confirmar la recepción de ${r.numero}? El stock pasa de ${r.almacen_origen?.nombre ?? 'origen'} a ${r.almacen_destino?.nombre ?? 'destino'}.`,
      eliminar: `¿Eliminar la reposición ${r.numero}? Esta acción no se puede deshacer.`,
    };
    if (!confirm(textos[tipo])) return;
    const exito = {
      enviar: 'Reposición enviada. El stock se mueve al confirmar la recepción.',
      recibir: `Recepción confirmada: el stock ya está en ${r.almacen_destino?.nombre ?? 'destino'}.`,
      eliminar: 'Reposición eliminada.',
    };
    const opciones = {
      preserveScroll: true,
      onStart: () => setProcesando(tipo),
      onFinish: () => setProcesando(null),
      onSuccess: (page: { props: { errors?: Record<string, string> } }) => {
        // El backend responde con back()->withErrors(...) cuando no puede (p. ej. falta stock)
        const error = Object.values(page.props.errors ?? {})[0];
        if (error) toast.error(error, { duration: 8000 });
        else toast.success(exito[tipo]);
      },
      onError: (errs: Record<string, string>) => toast.error(Object.values(errs)[0] ?? 'No se pudo completar la acción', { duration: 8000 }),
    };
    if (tipo === 'eliminar') router.delete(route('reposiciones.destroy', r.id), opciones);
    else router.post(route(`reposiciones.${tipo}`, r.id), {}, opciones);
  };

  // Recorrido por estados (los pasos pendientes se muestran atenuados)
  const pasos = [
    { etiqueta: 'Creada', fecha: fechaHora(r.created_at), hecho: true, detalle: r.usuario?.name },
    { etiqueta: 'Enviada', fecha: fechaHora(r.fecha_envio), hecho: !!r.fecha_envio || r.estado !== 'BORRADOR' },
    { etiqueta: 'Recibida', fecha: fechaHora(r.fecha_recepcion), hecho: recibida },
  ];

  const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
  const hayAcciones = (r.estado === 'BORRADOR' && (puede.editar || puede.enviar || puede.eliminar)) || (r.estado === 'ENVIADO' && puede.recibir);

  return (
    <>
      <Head title={`Reposición ${r.numero}`} />

      <div className="space-y-3 p-3 md:p-4">
        <PageHeader
          title={
            <span className="inline-flex items-center gap-2">
              Reposición <span className="font-mono">{r.numero}</span>
              <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium', estado.chip)}>
                <IconoEstado className="h-3 w-3" /> {estado.etiqueta}
              </span>
            </span>
          }
          description={
            <span className="inline-flex items-center gap-1.5">
              {r.almacen_origen?.nombre ?? '—'} <ArrowRight className="h-3.5 w-3.5" /> {r.almacen_destino?.nombre ?? '—'}
            </span>
          }
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link href={route('reposiciones.index')}>
                <ArrowLeft className="h-4 w-4" /> Volver
              </Link>
            </Button>
          }
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile className="md:col-span-1" label="Productos" icon={Package} accent="violet" value={r.detalles.length} />
          <StatTile className="md:col-span-1" label="Unidades solicitadas" icon={Send} accent="blue" value={numero(solicitadas)} />
          <StatTile
            className="md:col-span-1"
            label="Unidades recibidas"
            icon={PackageCheck}
            accent={recibida ? (conFaltante > 0 ? 'orange' : 'emerald') : undefined}
            value={recibida ? numero(recibidas) : <span className="text-muted-foreground">—</span>}
            hint={!recibida ? 'Aún no se recibe' : conFaltante > 0 ? `${conFaltante} producto(s) con faltante` : 'Llegó todo lo solicitado'}
          />
          <StatTile className="md:col-span-1" label="Creada por" icon={Warehouse} value={<span className="font-sans text-base">{r.usuario?.name ?? '—'}</span>} hint={fechaHora(r.created_at)} />
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
          {/* Productos */}
          <div className="overflow-hidden rounded-lg border bg-card text-card-foreground shadow-xs">
            <div className="flex items-center justify-between border-b px-3 py-2.5">
              <h2 className="text-sm font-medium">Productos</h2>
              <span className="text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{r.detalles.length}</span> ítems
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-[13px]">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className={th}>Producto</th>
                    <th className={th}>SKU</th>
                    <th className={cn(th, 'text-right')}>Solicitado</th>
                    <th className={cn(th, 'text-right')}>Recibido</th>
                    {recibida && <th className={cn(th, 'text-right')}>Diferencia</th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {r.detalles.length === 0 && (
                    <tr>
                      <td colSpan={recibida ? 5 : 4} className="px-3 py-10 text-center text-sm text-muted-foreground">
                        Sin productos
                      </td>
                    </tr>
                  )}
                  {r.detalles.map((d) => {
                    const sol = Number(d.cantidad_solicitada ?? 0);
                    const rec = Number(d.cantidad_recibida ?? 0);
                    const dif = rec - sol;
                    return (
                      <tr key={d.id} className="hover:bg-muted/40">
                        <td className="px-3 py-2">
                          <a
                            href={`/productos/${d.producto_id}/edit`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium hover:underline"
                            title="Abrir producto en otra pestaña"
                          >
                            {d.producto?.nombre ?? `Producto #${d.producto_id}`}
                          </a>
                        </td>
                        <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">{d.producto?.sku || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {numero(sol)}
                          {d.producto?.unidad?.nombre && <span className="ml-1 font-sans text-[10px] text-muted-foreground">{d.producto.unidad.nombre}</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {recibida ? numero(rec) : <span className="text-muted-foreground">—</span>}
                        </td>
                        {recibida && (
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {dif === 0 ? (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3 w-3" /> Completo
                              </span>
                            ) : (
                              <span className={cn('font-mono font-semibold tabular-nums', dif < 0 ? 'text-red-600 dark:text-red-400' : 'text-orange-600 dark:text-orange-400')}>
                                {dif > 0 ? '+' : '−'}
                                {numero(Math.abs(dif))}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                {r.detalles.length > 0 && (
                  <tfoot className="border-t bg-muted/20 text-xs">
                    <tr>
                      <td colSpan={2} className="px-3 py-2 font-medium">
                        Total
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{numero(solicitadas)}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{recibida ? numero(recibidas) : '—'}</td>
                      {recibida && <td />}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Panel lateral: acciones, recorrido y observaciones */}
          <div className="space-y-3">
            {hayAcciones && (
              <BentoCard title="Acciones">
                <div className="flex flex-col gap-2">
                  {r.estado === 'BORRADOR' && puede.enviar && (
                    <Button size="sm" onClick={() => accion('enviar')} disabled={procesando !== null}>
                      {procesando === 'enviar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar reposición
                    </Button>
                  )}
                  {r.estado === 'BORRADOR' && puede.editar && (
                    <Button size="sm" variant="outline" asChild>
                      <Link href={route('reposiciones.edit', r.id)}>
                        <Pencil className="h-4 w-4" /> Editar
                      </Link>
                    </Button>
                  )}
                  {r.estado === 'BORRADOR' && puede.eliminar && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                      onClick={() => accion('eliminar')}
                      disabled={procesando !== null}
                    >
                      {procesando === 'eliminar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Eliminar
                    </Button>
                  )}
                  {r.estado === 'ENVIADO' && puede.recibir && (
                    <Button size="sm" onClick={() => accion('recibir')} disabled={procesando !== null}>
                      {procesando === 'recibir' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />} Confirmar recepción
                    </Button>
                  )}
                </div>
              </BentoCard>
            )}

            <BentoCard title="Recorrido">
              <ol className="space-y-3">
                {pasos.map((p, i) => (
                  <li key={p.etiqueta} className="relative flex gap-2.5">
                    {i < pasos.length - 1 && <span className={cn('absolute top-5 left-[7px] h-[calc(100%-4px)] w-px', p.hecho ? 'bg-foreground/30' : 'bg-border')} />}
                    {p.hecho ? (
                      <CheckCircle2 className="relative mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="relative mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50" />
                    )}
                    <div className={cn('text-xs', !p.hecho && 'text-muted-foreground')}>
                      <p className="font-medium">{p.etiqueta}</p>
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">{p.fecha ?? 'Pendiente'}</p>
                      {p.detalle && <p className="text-[11px] text-muted-foreground">{p.detalle}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </BentoCard>

            {r.observaciones && (
              <BentoCard title="Observaciones" icon={StickyNote}>
                <p className="text-sm whitespace-pre-line">{r.observaciones}</p>
              </BentoCard>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

ReposicionesShow.layout = (page: React.ReactNode) => <AppLayout>{page}</AppLayout>;

export default ReposicionesShow;
