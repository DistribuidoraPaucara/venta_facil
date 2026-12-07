/**
 * Página: Detalle de transferencia (/inventario/transferencias/{id})
 *
 * Productos transferidos, movimientos de stock que generó (de qué lote/sector salió y a cuál entró),
 * recorrido y acciones según estado y permiso.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import AccionTransferenciaDialog, { type TipoAccionTransferencia } from '@/presentation/components/transferencias/AccionTransferenciaDialog';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ArrowDownLeft,
    ArrowLeft,
    ArrowRight,
    ArrowUpRight,
    Ban,
    Boxes,
    CalendarClock,
    FilePen,
    History,
    Layers,
    PackageCheck,
    Pencil,
    Send,
    Truck,
    Undo2,
    Workflow,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

type Estado = 'BORRADOR' | 'ENVIADO' | 'RECIBIDO' | 'CANCELADO';

interface Detalle {
    id: number;
    cantidad: number;
    cantidad_recibida: number | null;
    lote: string | null;
    fecha_vencimiento: string | null;
    producto: { id: number; nombre: string; sku: string | null; unidad?: { nombre: string; codigo: string } | null } | null;
}

interface Transferencia {
    id: number;
    numero: string;
    fecha: string;
    estado: Estado;
    observaciones: string | null;
    fecha_envio: string | null;
    fecha_recepcion: string | null;
    updated_at: string;
    total_productos: number;
    total_cantidad: string | number;
    almacen_origen: { id: number; nombre: string } | null;
    almacen_destino: { id: number; nombre: string } | null;
    creado_por: { id: number; name: string } | null;
    detalles: Detalle[];
}

interface Movimiento {
    id: number;
    tipo: string;
    cantidad: number;
    fecha: string;
    producto: string | null;
    almacen: string | null;
    sector: string | null;
    lote: string | null;
    vence: string | null;
}

interface PageProps extends InertiaPageProps {
    transferencia: Transferencia;
    movimientos: Movimiento[];
    puede: { editar: boolean; enviar: boolean; recibir: boolean; cancelar: boolean };
    flash?: { success?: string | null; error?: string | null };
}

const ESTADOS: Record<Estado, { label: string; icon: LucideIcon; chip: string }> = {
    BORRADOR: { label: 'Borrador', icon: FilePen, chip: 'border-border bg-muted/50 text-muted-foreground' },
    ENVIADO: { label: 'En tránsito', icon: Truck, chip: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300' },
    RECIBIDO: {
        label: 'Recibida',
        icon: PackageCheck,
        chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
    },
    CANCELADO: { label: 'Cancelada', icon: Ban, chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300' },
};

// Tipo de movimiento de stock: salida del origen, entrada al destino o devolución al cancelar
const MOVIMIENTOS: Record<string, { label: string; icon: LucideIcon; clase: string }> = {
    SALIDA_TRANSFERENCIA: { label: 'Salida', icon: ArrowUpRight, clase: 'text-red-600 dark:text-red-400' },
    ENTRADA_TRANSFERENCIA: { label: 'Entrada', icon: ArrowDownLeft, clase: 'text-emerald-600 dark:text-emerald-400' },
    ENTRADA_AJUSTE: { label: 'Devolución', icon: Undo2, clase: 'text-blue-600 dark:text-blue-400' },
};

const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
const cant = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fechaCorta = (f: string | null) => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '');
const esAutomatica = (obs: string | null) => /^(Transferencia desde Actualizar Stock|Unidades sueltas)/i.test(obs ?? '');

function ChipEstado({ estado }: { estado: Estado }) {
    const e = ESTADOS[estado];
    if (!e) return <span>{estado}</span>;
    const Icon = e.icon;
    return (
        <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', e.chip)}>
            <Icon className="h-3 w-3" />
            {e.label}
        </span>
    );
}

export default function VerTransferencia() {
    const { props } = usePage<PageProps>();
    const { transferencia: t, movimientos, puede, flash, errors } = props;
    const [accion, setAccion] = useState<{ tipo: TipoAccionTransferencia; transferencia: Transferencia } | null>(null);

    // Mensajes del redirect anterior (crear / editar)
    useEffect(() => {
        if (flash?.success) toast.success(flash.success.replace(/^✅\s*/, ''));
        const err = (errors as Record<string, string> | undefined)?.error;
        if (err) toast.error(err);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const breadcrumbs = [
        { title: 'Inventario', href: '/inventario' },
        { title: 'Transferencias', href: '/inventario/transferencias' },
        { title: t.numero, href: `/inventario/transferencias/${t.id}` },
    ];

    // Observaciones: la cancelación se guarda como "CANCELADO: motivo" al final
    const lineas = (t.observaciones ?? '').split('\n');
    const motivoCancelacion = lineas.find((l) => l.startsWith('CANCELADO:'))?.replace(/^CANCELADO:\s*/, '') ?? null;
    const observaciones = lineas.filter((l) => !l.startsWith('CANCELADO:')).join('\n').trim();
    const auto = esAutomatica(t.observaciones);

    const recibidas = t.detalles.reduce((s, d) => s + Number(d.cantidad_recibida ?? 0), 0);

    const recorrido: Array<{ titulo: string; fecha: string | null; icon: LucideIcon; detalle?: string; activo: boolean; clase?: string }> = [
        { titulo: 'Creada', fecha: t.fecha, icon: FilePen, detalle: t.creado_por?.name, activo: true },
        { titulo: 'Enviada', fecha: t.fecha_envio, icon: Send, detalle: t.almacen_origen ? `Salió de ${t.almacen_origen.nombre}` : undefined, activo: !!t.fecha_envio },
        t.estado === 'CANCELADO'
            ? { titulo: 'Cancelada', fecha: t.updated_at, icon: Ban, detalle: motivoCancelacion ?? undefined, activo: true, clase: 'text-red-600 dark:text-red-400' }
            : {
                  titulo: 'Recibida',
                  fecha: t.fecha_recepcion,
                  icon: PackageCheck,
                  detalle: t.almacen_destino ? `Entró a ${t.almacen_destino.nombre}` : undefined,
                  activo: !!t.fecha_recepcion,
                  clase: 'text-emerald-600 dark:text-emerald-400',
              },
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Transferencia ${t.numero}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="font-mono">{t.numero}</span>
                            <ChipEstado estado={t.estado} />
                            {auto && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-normal text-muted-foreground" title={t.observaciones ?? undefined}>
                                    <Workflow className="h-3 w-3" /> Automática
                                </span>
                            )}
                        </span>
                    }
                    description={
                        <span className="inline-flex flex-wrap items-center gap-1">
                            {t.almacen_origen?.nombre ?? '—'} <ArrowRight className="h-3 w-3" /> <span className="font-medium text-foreground">{t.almacen_destino?.nombre ?? '—'}</span>
                        </span>
                    }
                    actions={
                        <>
                            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                                <Link href="/inventario/transferencias">
                                    <ArrowLeft className="h-3.5 w-3.5" /> Transferencias
                                </Link>
                            </Button>
                            {puede.editar && (
                                <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                                    <Link href={`/inventario/transferencias/${t.id}/edit`}>
                                        <Pencil className="h-3.5 w-3.5" /> Editar
                                    </Link>
                                </Button>
                            )}
                            {puede.cancelar && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                                    onClick={() => setAccion({ tipo: 'cancelar', transferencia: t })}
                                >
                                    <Ban className="h-3.5 w-3.5" /> Cancelar
                                </Button>
                            )}
                            {puede.enviar && (
                                <Button type="button" size="sm" className="h-8 gap-1.5" onClick={() => setAccion({ tipo: 'enviar', transferencia: t })}>
                                    <Send className="h-3.5 w-3.5" /> Enviar
                                </Button>
                            )}
                            {puede.recibir && (
                                <Button type="button" size="sm" className="h-8 gap-1.5" onClick={() => setAccion({ tipo: 'recibir', transferencia: t })}>
                                    <PackageCheck className="h-3.5 w-3.5" /> Recibir
                                </Button>
                            )}
                        </>
                    }
                />

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Productos" icon={Boxes} value={cant(t.total_productos)} hint="Líneas transferidas" />
                    <StatTile className="md:col-span-1" label="Unidades" icon={Layers} value={cant(t.total_cantidad)} hint="Total enviado" />
                    <StatTile
                        className="md:col-span-1"
                        label="Recibidas"
                        icon={PackageCheck}
                        accent={t.estado === 'RECIBIDO' ? 'emerald' : undefined}
                        value={t.estado === 'RECIBIDO' ? cant(recibidas) : '—'}
                        hint={t.estado === 'RECIBIDO' ? `En ${t.almacen_destino?.nombre ?? 'destino'}` : 'Aún no recibida'}
                    />
                    <StatTile className="md:col-span-1" label="Creada" icon={CalendarClock} value={<span className="text-base">{fechaHora(t.fecha)}</span>} hint={t.creado_por?.name ?? '—'} />
                </div>

                <div className="grid gap-3 lg:grid-cols-12">
                    <div className="space-y-3 lg:col-span-8">
                        <BentoCard title="Productos" icon={Boxes} bodyClassName="p-0">
                            <div className="overflow-x-auto">
                                <table className="min-w-full border-collapse text-[13px]">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className={th}>Producto</th>
                                            <th className={th}>Lote</th>
                                            <th className={cn(th, 'text-right')}>Enviada</th>
                                            <th className={cn(th, 'text-right')}>Recibida</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {t.detalles.map((d) => {
                                            const rec = d.cantidad_recibida;
                                            const diferencia = rec !== null && rec !== undefined && Number(rec) !== Number(d.cantidad);
                                            return (
                                                <tr key={d.id} className="hover:bg-muted/30">
                                                    <td className="px-3 py-1.5">
                                                        <div className="font-medium">{d.producto?.nombre ?? '—'}</div>
                                                        <div className="font-mono text-[11px] text-muted-foreground">
                                                            #{d.producto?.id}
                                                            {d.producto?.sku && ` · ${d.producto.sku}`}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        {d.lote ? <span className="font-mono text-xs">{d.lote}</span> : <span className="text-xs text-muted-foreground">Sin lote</span>}
                                                        {d.fecha_vencimiento && <div className="text-[11px] text-muted-foreground">Vence {fechaCorta(d.fecha_vencimiento)}</div>}
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                        <span className="font-mono font-semibold tabular-nums">{cant(d.cantidad)}</span>{' '}
                                                        <span className="text-[11px] text-muted-foreground">{d.producto?.unidad?.codigo ?? ''}</span>
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                        {t.estado === 'RECIBIDO' ? (
                                                            <span className={cn('font-mono tabular-nums', diferencia ? 'font-semibold text-orange-600 dark:text-orange-400' : 'text-muted-foreground')}>
                                                                {cant(rec)}
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">—</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot className="border-t bg-muted/20 text-xs">
                                        <tr>
                                            <td className="px-3 py-1.5 font-medium" colSpan={2}>
                                                Total
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{cant(t.total_cantidad)}</td>
                                            <td className="px-3 py-1.5 text-right font-mono tabular-nums text-muted-foreground">{t.estado === 'RECIBIDO' ? cant(recibidas) : '—'}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </BentoCard>

                        <BentoCard
                            title="Movimientos de stock"
                            description="De qué lote y sector salió cada unidad y dónde entró"
                            icon={History}
                            bodyClassName="p-0"
                        >
                            {movimientos.length === 0 ? (
                                <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                                    {t.estado === 'BORRADOR' ? 'Es un borrador: todavía no movió stock.' : 'No hay movimientos registrados.'}
                                </p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full border-collapse text-[13px]">
                                        <thead className="border-b bg-muted/40">
                                            <tr>
                                                <th className={th}>Movimiento</th>
                                                <th className={th}>Producto</th>
                                                <th className={th}>Almacén · sector</th>
                                                <th className={th}>Lote</th>
                                                <th className={cn(th, 'text-right')}>Cantidad</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {movimientos.map((m) => {
                                                const tipo = MOVIMIENTOS[m.tipo] ?? { label: m.tipo, icon: History, clase: 'text-muted-foreground' };
                                                const Icon = tipo.icon;
                                                return (
                                                    <tr key={m.id}>
                                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                                            <span className={cn('inline-flex items-center gap-1 text-xs font-medium', tipo.clase)}>
                                                                <Icon className="h-3.5 w-3.5" /> {tipo.label}
                                                            </span>
                                                            <div className="text-[11px] text-muted-foreground tabular-nums">{fechaHora(m.fecha)}</div>
                                                        </td>
                                                        <td className="px-3 py-1.5">{m.producto ?? '—'}</td>
                                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                                            <div>{m.almacen ?? '—'}</div>
                                                            {m.sector && <div className="text-[11px] text-muted-foreground">{m.sector}</div>}
                                                        </td>
                                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                                            {m.lote ? <span className="font-mono text-xs">{m.lote}</span> : <span className="text-xs text-muted-foreground">Sin lote</span>}
                                                            {m.vence && <div className="text-[11px] text-muted-foreground">Vence {fechaCorta(m.vence)}</div>}
                                                        </td>
                                                        <td className={cn('px-3 py-1.5 text-right font-mono font-semibold tabular-nums', tipo.clase)}>
                                                            {m.cantidad > 0 ? '+' : '−'}
                                                            {cant(Math.abs(m.cantidad))}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </BentoCard>
                    </div>

                    <div className="space-y-3 lg:col-span-4">
                        <BentoCard title="Recorrido" icon={Truck}>
                            <ol className="space-y-3">
                                {recorrido.map((r, i) => {
                                    const Icon = r.icon;
                                    return (
                                        <li key={i} className={cn('flex gap-2.5', !r.activo && 'opacity-45')}>
                                            <span
                                                className={cn(
                                                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border bg-muted/50',
                                                    r.activo && r.clase,
                                                )}
                                            >
                                                <Icon className="h-3.5 w-3.5" />
                                            </span>
                                            <div className="min-w-0">
                                                <div className="text-[13px] font-medium">{r.titulo}</div>
                                                <div className="text-[11px] text-muted-foreground tabular-nums">{r.fecha && r.activo ? fechaHora(r.fecha) : 'Pendiente'}</div>
                                                {r.detalle && r.activo && <div className="text-xs break-words text-muted-foreground">{r.detalle}</div>}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        </BentoCard>

                        {(observaciones || motivoCancelacion) && (
                            <BentoCard title="Observaciones" tone={motivoCancelacion ? 'danger' : 'default'}>
                                {observaciones && <p className="text-[13px] whitespace-pre-line">{observaciones}</p>}
                                {motivoCancelacion && (
                                    <p className={cn('text-[13px]', observaciones && 'mt-2 border-t pt-2')}>
                                        <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                                            <Ban className="h-3.5 w-3.5" /> Motivo de cancelación:
                                        </span>{' '}
                                        {motivoCancelacion}
                                    </p>
                                )}
                            </BentoCard>
                        )}
                    </div>
                </div>
            </div>

            <AccionTransferenciaDialog accion={accion} onClose={() => setAccion(null)} onDone={() => router.reload()} />
        </AppLayout>
    );
}
