/**
 * Página: Detalle de merma (/inventario/mermas/{id})
 *
 * Productos dados de baja con el costo con que se registraron y los lotes de los que salieron (stock antes → después).
 * Si está pendiente, muestra lo que se descontará al aprobar y permite aprobar o rechazar.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import AccionMermaDialog, { type TipoAccionMerma } from '@/presentation/components/mermas/AccionMermaDialog';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link, router } from '@inertiajs/react';
import {
    ArrowLeft,
    ArrowRight,
    Ban,
    Boxes,
    CheckCircle2,
    Clock,
    FileText,
    History,
    PackageMinus,
    Printer,
    Tag,
    Wallet,
    Warehouse,
    XCircle,
    type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

type Estado = 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';

interface LoteDetalle {
    lote: string | null;
    vence: string | null;
    cantidad: number;
    antes: number | null;
    despues: number | null;
}

interface Detalle {
    id: number;
    producto: { id: number | null; nombre: string; sku: string | null };
    cantidad: number;
    costo_unitario: number;
    costo_total: number;
    observaciones: string | null;
    lotes: LoteDetalle[];
}

interface Merma {
    id: number;
    numero: string;
    fecha: string | null;
    tipo_merma: string;
    tipo_label: string;
    motivo: string | null;
    observaciones: string | null;
    estado: Estado;
    cantidad_productos: number;
    unidades: number;
    costo_total: number;
    fecha_aprobacion: string | null;
    observacion_aprobacion: string | null;
    almacen: { id: number; nombre: string } | null;
    usuario: { id: number; name: string } | null;
    aprobado_por: { id: number; name: string } | null;
    detalles: Detalle[];
}

interface Props {
    merma: Merma;
    puede: { aprobar: boolean; rechazar: boolean };
}

const ESTADOS: Record<Estado, { label: string; icon: LucideIcon; chip: string }> = {
    PENDIENTE: {
        label: 'Pendiente de aprobación',
        icon: Clock,
        chip: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
    },
    APROBADO: {
        label: 'Aprobada',
        icon: CheckCircle2,
        chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
    },
    RECHAZADO: {
        label: 'Rechazada',
        icon: Ban,
        chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
    },
};

const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
const num = (v: unknown) => (Number(v) || 0).toLocaleString('es-BO', { maximumFractionDigits: 4 });
const bs = (v: unknown) => `Bs ${(Number(v) || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fechaHora = (iso: string) =>
    new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fechaCorta = (f: string) => new Date(`${f.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' });

export default function VerMerma({ merma, puede }: Props) {
    const [accion, setAccion] = useState<TipoAccionMerma | null>(null);
    const [imprimir, setImprimir] = useState(false);

    const estado = ESTADOS[merma.estado];
    const EstadoIcon = estado?.icon ?? Clock;
    const pendiente = merma.estado === 'PENDIENTE';

    const breadcrumbs = [
        { title: 'Inventario', href: '/inventario' },
        { title: 'Mermas', href: '/inventario/mermas' },
        { title: merma.numero, href: `/inventario/mermas/${merma.id}` },
    ];

    // Recorrido: registrada → aprobada / rechazada (o esperando)
    const pasos: { icon: LucideIcon; titulo: string; detalle?: string | null; fecha?: string | null; tono?: string }[] = [
        { icon: FileText, titulo: 'Registrada', detalle: merma.usuario?.name, fecha: merma.fecha },
        pendiente
            ? { icon: Clock, titulo: 'Esperando aprobación', detalle: 'Aún no descuenta stock', tono: 'text-amber-700 dark:text-amber-400' }
            : merma.estado === 'RECHAZADO'
              ? { icon: XCircle, titulo: 'Rechazada', detalle: merma.aprobado_por?.name, fecha: merma.fecha_aprobacion, tono: 'text-red-600 dark:text-red-400' }
              : { icon: CheckCircle2, titulo: 'Aprobada y descontada', detalle: merma.aprobado_por?.name, fecha: merma.fecha_aprobacion, tono: 'text-emerald-700 dark:text-emerald-400' },
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Merma ${merma.numero}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="flex flex-wrap items-center gap-2">
                            <span className="font-mono">{merma.numero}</span>
                            <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium', estado?.chip)}>
                                <EstadoIcon className="h-3 w-3" />
                                {estado?.label ?? merma.estado}
                            </span>
                        </span>
                    }
                    description={
                        <>
                            {merma.tipo_label} · {merma.almacen?.nombre ?? 'Sin almacén'}
                            {merma.fecha && ` · ${fechaHora(merma.fecha)}`}
                        </>
                    }
                    actions={
                        <>
                            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                                <Link href="/inventario/mermas">
                                    <ArrowLeft className="h-3.5 w-3.5" /> Mermas
                                </Link>
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setImprimir(true)}>
                                <Printer className="h-3.5 w-3.5" /> Imprimir
                            </Button>
                            {puede.rechazar && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                                    onClick={() => setAccion('rechazar')}
                                >
                                    <XCircle className="h-3.5 w-3.5" /> Rechazar
                                </Button>
                            )}
                            {puede.aprobar && (
                                <Button type="button" size="sm" className="h-8 gap-1.5" onClick={() => setAccion('aprobar')}>
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Aprobar
                                </Button>
                            )}
                        </>
                    }
                />

                {pendiente && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>Esta merma todavía no descontó stock. Al aprobarla se dará de baja lo que figura abajo, si sigue disponible.</span>
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Tipo" icon={Tag} value={<span className="text-base">{merma.tipo_label}</span>} hint={merma.motivo ?? undefined} />
                    <StatTile className="md:col-span-1" label="Productos" icon={Boxes} value={num(merma.cantidad_productos)} hint={merma.almacen?.nombre} />
                    <StatTile className="md:col-span-1" label="Unidades" icon={PackageMinus} value={num(merma.unidades)} hint={pendiente ? 'Se descontarán al aprobar' : merma.estado === 'RECHAZADO' ? 'No se descontaron' : 'Dadas de baja'} />
                    <StatTile
                        className="md:col-span-1"
                        label="Costo"
                        icon={Wallet}
                        accent={merma.estado === 'APROBADO' ? 'rose' : undefined}
                        value={bs(merma.costo_total)}
                        hint={pendiente ? 'Estimado con lo registrado' : 'Con el costo usado al registrar'}
                    />
                </div>

                <div className="grid gap-3 lg:grid-cols-3">
                    <BentoCard title="Productos" icon={PackageMinus} aside={<CountPill>{merma.detalles.length}</CountPill>} bodyClassName="p-0" className="lg:col-span-2">
                        {merma.detalles.length === 0 ? (
                            <div className="px-4 py-10 text-center text-xs text-muted-foreground">Esta merma no tiene productos registrados.</div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full border-collapse text-[13px]">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className={th}>Producto</th>
                                            <th className={th}>Lote · stock</th>
                                            <th className={cn(th, 'text-right')}>Cantidad</th>
                                            <th className={cn(th, 'text-right')}>Costo unit.</th>
                                            <th className={cn(th, 'text-right')}>Subtotal</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {merma.detalles.map((d) => (
                                            <tr key={d.id} className="align-top hover:bg-muted/40">
                                                <td className="px-3 py-1.5">
                                                    <div className="font-medium">{d.producto.nombre}</div>
                                                    <div className="font-mono text-[11px] text-muted-foreground">
                                                        {d.producto.id && `#${d.producto.id}`}
                                                        {d.producto.sku && ` · ${d.producto.sku}`}
                                                    </div>
                                                    {d.observaciones && <div className="text-[11px] text-muted-foreground">{d.observaciones}</div>}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    {d.lotes.length === 0 ? (
                                                        <span className="text-[11px] text-muted-foreground">{pendiente ? 'Automático · primero en vencer' : '—'}</span>
                                                    ) : (
                                                        <div className="space-y-0.5">
                                                            {d.lotes.map((l, i) => (
                                                                <div key={i} className="flex flex-wrap items-center gap-x-1.5 text-[11px]">
                                                                    <span className="font-mono">{l.lote ?? 'Sin lote'}</span>
                                                                    {l.vence && <span className="text-muted-foreground">· vence {fechaCorta(l.vence)}</span>}
                                                                    {d.lotes.length > 1 && <span className="font-mono tabular-nums">· −{num(l.cantidad)}</span>}
                                                                    {l.antes !== null && l.despues !== null && (
                                                                        <span className="inline-flex items-center gap-0.5 font-mono text-muted-foreground tabular-nums">
                                                                            · {num(l.antes)} <ArrowRight className="h-2.5 w-2.5" /> {num(l.despues)}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{num(d.cantidad)}</td>
                                                <td className="px-3 py-1.5 text-right font-mono whitespace-nowrap tabular-nums">{bs(d.costo_unitario)}</td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{bs(d.costo_total)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="border-t bg-muted/30 text-xs">
                                        <tr>
                                            <td className="px-3 py-2 font-medium" colSpan={2}>
                                                Total
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{num(merma.unidades)}</td>
                                            <td />
                                            <td className="px-3 py-2 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{bs(merma.costo_total)}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        )}
                    </BentoCard>

                    <div className="space-y-3">
                        <BentoCard title="Recorrido" icon={History}>
                            <ol className="space-y-3">
                                {pasos.map((p, i) => {
                                    const Icon = p.icon;
                                    return (
                                        <li key={i} className="flex gap-2.5">
                                            <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border bg-muted/50 text-muted-foreground', p.tono)}>
                                                <Icon className="h-3.5 w-3.5" />
                                            </span>
                                            <div className="min-w-0 text-xs">
                                                <div className={cn('font-medium text-foreground', p.tono)}>{p.titulo}</div>
                                                {p.detalle && <div className="text-muted-foreground">{p.detalle}</div>}
                                                {p.fecha && <div className="text-muted-foreground tabular-nums">{fechaHora(p.fecha)}</div>}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        </BentoCard>

                        <BentoCard title="Motivo y notas" icon={FileText}>
                            <dl className="space-y-2.5 text-xs">
                                <div>
                                    <dt className="text-muted-foreground">Motivo</dt>
                                    <dd className="font-medium">{merma.motivo ?? '—'}</dd>
                                </div>
                                {merma.observaciones && (
                                    <div>
                                        <dt className="text-muted-foreground">Observaciones</dt>
                                        <dd className="whitespace-pre-line">{merma.observaciones}</dd>
                                    </div>
                                )}
                                {merma.observacion_aprobacion && (
                                    <div
                                        className={cn(
                                            'rounded-md border px-2.5 py-2',
                                            merma.estado === 'RECHAZADO'
                                                ? 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40'
                                                : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40',
                                        )}
                                    >
                                        <dt className="font-medium">{merma.estado === 'RECHAZADO' ? 'Motivo del rechazo' : 'Nota de aprobación'}</dt>
                                        <dd className="whitespace-pre-line">{merma.observacion_aprobacion}</dd>
                                    </div>
                                )}
                                <div className="flex items-center gap-1.5 text-muted-foreground">
                                    <Warehouse className="h-3 w-3" /> {merma.almacen?.nombre ?? 'Sin almacén'}
                                </div>
                            </dl>
                        </BentoCard>
                    </div>
                </div>
            </div>

            <AccionMermaDialog
                accion={accion ? { tipo: accion, merma } : null}
                onClose={() => setAccion(null)}
                onDone={() => router.reload()}
            />

            {imprimir && (
                <OutputSelectionModal
                    isOpen
                    onClose={() => setImprimir(false)}
                    documentoId={merma.id}
                    tipoDocumento="merma"
                    documentoInfo={{ numero: merma.numero, fecha: merma.fecha ? new Date(merma.fecha).toLocaleDateString('es-ES') : undefined }}
                />
            )}
        </AppLayout>
    );
}
