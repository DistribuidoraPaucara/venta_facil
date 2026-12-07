/**
 * Página: Detalle de ajuste de stock (/inventario/ajustes/{id})
 *
 * Por producto: tipo de ajuste, cuánto entró o salió, de qué lotes y el stock antes → después.
 * Si fue anulado, muestra quién, cuándo, el motivo y la reversión del stock.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import AnularAjusteDialog from '@/presentation/components/ajustes/AnularAjusteDialog';
import { BentoCard, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link, router } from '@inertiajs/react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpFromLine, Ban, Boxes, CheckCircle2, FileText, History, Printer, RotateCcw, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

interface LoteDetalle {
    lote: string | null;
    vence: string | null;
    sector: string | null;
    cantidad: number;
    antes: number | null;
    despues: number | null;
}

interface Detalle {
    id: number;
    producto: { id: number | null; nombre: string; sku: string | null };
    tipo_ajuste: string | null;
    diferencia: number;
    antes: number;
    despues: number;
    lotes: LoteDetalle[];
}

interface Reversion {
    id: number;
    producto: string;
    diferencia: number;
    antes: number;
    despues: number;
    fecha: string | null;
}

interface Ajuste {
    id: number;
    numero: string;
    estado: 'procesado' | 'anulado' | 'pendiente';
    observacion: string | null;
    created_at: string | null;
    cantidad_productos: number;
    cantidad_entradas: number;
    cantidad_salidas: number;
    almacen: { id: number; nombre: string } | null;
    user: { id: number; name: string } | null;
    fecha_anulacion: string | null;
    motivo_anulacion: string | null;
    user_anulacion: { id: number; name: string } | null;
    detalles: Detalle[];
    reversion: Reversion[];
}

interface Props {
    ajuste: Ajuste;
    puede_anular: boolean;
}

const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
const num = (v: unknown) => (Number(v) || 0).toLocaleString('es-BO', { maximumFractionDigits: 4 });
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fechaCorta = (f: string) => new Date(`${f.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' });

function Delta({ valor, apagado }: { valor: number; apagado?: boolean }) {
    if (!valor) return <span className="text-muted-foreground">0</span>;
    return (
        <span className={cn('font-mono font-semibold tabular-nums', !apagado && (valor > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'))}>
            {valor > 0 ? `+${num(valor)}` : `−${num(-valor)}`}
        </span>
    );
}

export default function VerAjuste({ ajuste, puede_anular }: Props) {
    const [anular, setAnular] = useState(false);
    const [imprimir, setImprimir] = useState(false);

    const anulado = ajuste.estado === 'anulado';
    const productos = ajuste.detalles.length;

    const breadcrumbs = [
        { title: 'Inventario', href: '/inventario' },
        { title: 'Ajustes de stock', href: '/inventario/ajuste' },
        { title: ajuste.numero, href: `/inventario/ajustes/${ajuste.id}` },
    ];

    const pasos: { icon: LucideIcon; titulo: string; detalle?: string | null; fecha?: string | null; tono?: string }[] = [
        { icon: CheckCircle2, titulo: 'Registrado y aplicado', detalle: ajuste.user?.name, fecha: ajuste.created_at, tono: anulado ? undefined : 'text-emerald-700 dark:text-emerald-400' },
        ...(anulado ? [{ icon: Ban, titulo: 'Anulado (stock revertido)', detalle: ajuste.user_anulacion?.name, fecha: ajuste.fecha_anulacion, tono: 'text-red-600 dark:text-red-400' }] : []),
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Ajuste ${ajuste.numero}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="flex flex-wrap items-center gap-2">
                            <span className={cn('font-mono', anulado && 'line-through decoration-1')}>{ajuste.numero}</span>
                            {anulado ? (
                                <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                                    <Ban className="h-3 w-3" /> Anulado
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                                    <CheckCircle2 className="h-3 w-3" /> Aplicado
                                </span>
                            )}
                        </span>
                    }
                    description={
                        <>
                            {ajuste.almacen?.nombre ?? 'Sin almacén'}
                            {ajuste.created_at && ` · ${fechaHora(ajuste.created_at)}`}
                            {ajuste.user && ` · ${ajuste.user.name}`}
                        </>
                    }
                    actions={
                        <>
                            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                                <Link href="/inventario/ajuste">
                                    <ArrowLeft className="h-3.5 w-3.5" /> Ajustes
                                </Link>
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setImprimir(true)}>
                                <Printer className="h-3.5 w-3.5" /> Imprimir
                            </Button>
                            {puede_anular && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                                    onClick={() => setAnular(true)}
                                >
                                    <Ban className="h-3.5 w-3.5" /> Anular
                                </Button>
                            )}
                        </>
                    }
                />

                {anulado && (
                    <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                        <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                            Anulado{ajuste.user_anulacion && ` por ${ajuste.user_anulacion.name}`}
                            {ajuste.fecha_anulacion && ` el ${fechaHora(ajuste.fecha_anulacion)}`}: el stock volvió a como estaba.
                            {ajuste.motivo_anulacion && (
                                <>
                                    {' '}
                                    Motivo: <strong>{ajuste.motivo_anulacion}</strong>
                                </>
                            )}
                        </span>
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Productos" icon={Boxes} value={num(productos)} hint={ajuste.cantidad_productos !== productos ? `${num(ajuste.cantidad_productos)} lotes` : ajuste.almacen?.nombre} />
                    <StatTile
                        className="md:col-span-1"
                        label="Entró"
                        icon={ArrowDownToLine}
                        accent={ajuste.cantidad_entradas && !anulado ? 'emerald' : undefined}
                        value={ajuste.cantidad_entradas ? `+${num(ajuste.cantidad_entradas)}` : '0'}
                        hint={anulado ? 'Revertido' : 'Unidades sumadas'}
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Salió"
                        icon={ArrowUpFromLine}
                        accent={ajuste.cantidad_salidas && !anulado ? 'red' : undefined}
                        value={ajuste.cantidad_salidas ? `−${num(ajuste.cantidad_salidas)}` : '0'}
                        hint={anulado ? 'Revertido' : 'Unidades restadas'}
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Balance"
                        icon={SlidersHorizontal}
                        value={<Delta valor={ajuste.cantidad_entradas - ajuste.cantidad_salidas} apagado={anulado} />}
                        hint={anulado ? 'Sin efecto (anulado)' : 'Neto en el stock'}
                    />
                </div>

                <div className="grid gap-3 lg:grid-cols-3">
                    <div className="space-y-3 lg:col-span-2">
                        <BentoCard title="Productos ajustados" icon={SlidersHorizontal} aside={<CountPill>{productos}</CountPill>} bodyClassName="p-0">
                            {productos === 0 ? (
                                <div className="px-4 py-10 text-center text-xs text-muted-foreground">Este ajuste no tiene movimientos registrados.</div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full border-collapse text-[13px]">
                                        <thead className="border-b bg-muted/40">
                                            <tr>
                                                <th className={th}>Producto</th>
                                                <th className={th}>Tipo</th>
                                                <th className={th}>Lote · stock del lote</th>
                                                <th className={cn(th, 'text-right')}>Ajuste</th>
                                                <th className={cn(th, 'text-right')}>Stock del producto</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {ajuste.detalles.map((d) => (
                                                <tr key={d.id} className={cn('align-top hover:bg-muted/40', anulado && 'text-muted-foreground')}>
                                                    <td className="px-3 py-1.5">
                                                        <div className="font-medium">{d.producto.nombre}</div>
                                                        <div className="font-mono text-[11px] text-muted-foreground">
                                                            {d.producto.id && `#${d.producto.id}`}
                                                            {d.producto.sku && ` · ${d.producto.sku}`}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-1.5">
                                                        {d.tipo_ajuste ? (
                                                            <span className="inline-flex rounded border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap">{d.tipo_ajuste}</span>
                                                        ) : (
                                                            <span className="text-muted-foreground">—</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5">
                                                        <div className="space-y-0.5">
                                                            {d.lotes.map((l, i) => (
                                                                <div key={i} className="flex flex-wrap items-center gap-x-1.5 text-[11px]">
                                                                    <span className="font-mono">{l.lote ?? 'Sin lote'}</span>
                                                                    {l.vence && <span className="text-muted-foreground">· vence {fechaCorta(l.vence)}</span>}
                                                                    {l.sector && <span className="text-muted-foreground">· {l.sector}</span>}
                                                                    {d.lotes.length > 1 && (
                                                                        <span>
                                                                            · <Delta valor={l.cantidad} apagado={anulado} />
                                                                        </span>
                                                                    )}
                                                                    {l.antes !== null && l.despues !== null && (
                                                                        <span className="inline-flex items-center gap-0.5 font-mono text-muted-foreground tabular-nums">
                                                                            · {num(l.antes)} <ArrowRight className="h-2.5 w-2.5" /> {num(l.despues)}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right">
                                                        <Delta valor={d.diferencia} apagado={anulado} />
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                                            <span className="text-muted-foreground">{num(d.antes)}</span>
                                                            <ArrowRight className="h-3 w-3 text-muted-foreground" />
                                                            <span className="font-semibold">{num(d.despues)}</span>
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </BentoCard>

                        {ajuste.reversion.length > 0 && (
                            <BentoCard title="Reversión por anulación" icon={RotateCcw} aside={<CountPill>{ajuste.reversion.length}</CountPill>} bodyClassName="p-0">
                                <div className="overflow-x-auto">
                                    <table className="min-w-full border-collapse text-[13px]">
                                        <thead className="border-b bg-muted/40">
                                            <tr>
                                                <th className={th}>Producto</th>
                                                <th className={cn(th, 'text-right')}>Revertido</th>
                                                <th className={cn(th, 'text-right')}>Stock del producto</th>
                                                <th className={th}>Fecha</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {ajuste.reversion.map((r) => (
                                                <tr key={r.id} className="hover:bg-muted/40">
                                                    <td className="px-3 py-1.5 font-medium">{r.producto}</td>
                                                    <td className="px-3 py-1.5 text-right">
                                                        <Delta valor={r.diferencia} />
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                                            <span className="text-muted-foreground">{num(r.antes)}</span>
                                                            <ArrowRight className="h-3 w-3 text-muted-foreground" />
                                                            <span className="font-semibold">{num(r.despues)}</span>
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground tabular-nums">{r.fecha ? fechaHora(r.fecha) : '—'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </BentoCard>
                        )}
                    </div>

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

                        <BentoCard title="Motivo" icon={FileText}>
                            <p className="text-xs whitespace-pre-line">{ajuste.observacion ?? <span className="text-muted-foreground">Sin motivo registrado</span>}</p>
                        </BentoCard>
                    </div>
                </div>
            </div>

            <AnularAjusteDialog ajuste={anular ? ajuste : null} onClose={() => setAnular(false)} onDone={() => router.reload()} />

            {imprimir && (
                <OutputSelectionModal
                    isOpen
                    onClose={() => setImprimir(false)}
                    documentoId={ajuste.id}
                    tipoDocumento="ajuste"
                    documentoInfo={{ numero: ajuste.numero, fecha: ajuste.created_at ? new Date(ajuste.created_at).toLocaleDateString('es-ES') : undefined }}
                />
            )}
        </AppLayout>
    );
}
