/**
 * Listado compartido de Egresos e Ingresos.
 * Estilo: Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx).
 */
import type { Pagination } from '@/domain/entities/shared';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { BentoCard, BentoGrid, CountPill, Field, PageHeader, StatTile, denseInput } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { cn } from '@/lib/utils';
import { router } from '@inertiajs/react';
import { Ban, CalendarDays, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Eye, Filter, List, Plus, Printer, Search, Sigma, X } from 'lucide-react';
import { useState } from 'react';

export interface DocumentoCaja {
    id: number;
    numero: string;
    tipo_operacion: { id: number; nombre: string; codigo?: string } | null;
    estado_documento: { id: number; nombre: string; codigo: string } | null;
    usuario: { id: number; name: string } | null;
    fecha: string;
    descripcion: string | null;
    total: number | string;
    created_at: string;
}

interface Agregado { monto: number; cantidad: number }
export interface ResumenListado { total: Agregado; hoy: Agregado; mes: Agregado; anulados: number }
export interface FiltrosListado { numero?: string; tipo_operacion_id?: string; usuario_id?: string; fecha_desde?: string; fecha_hasta?: string }

interface Props {
    tipo: 'egreso' | 'ingreso';
    documentos: Pagination<DocumentoCaja>;
    resumen: ResumenListado;
    filtros: FiltrosListado;
    tiposOperacion: { id: number; nombre: string }[];
    usuarios: { id: number; name: string }[];
    puedeCrear: boolean;
}

const COPY = {
    egreso: { titulo: 'Egresos', plural: 'egresos', descripcion: 'Salidas de dinero registradas en caja', base: '/egresos', ejemplo: 'EGRE20261202-0001' },
    ingreso: { titulo: 'Ingresos', plural: 'ingresos', descripcion: 'Entradas de dinero registradas en caja', base: '/ingresos', ejemplo: 'INGR20261202-0001' },
} as const;

const FILTROS_VACIOS: Required<FiltrosListado> = { numero: '', tipo_operacion_id: '', usuario_id: '', fecha_desde: '', fecha_hasta: '' };

const selectCls =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground';

const bs = (n: number | string) => `Bs. ${Number(n).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "2026-12-02" → "02/12/2026" sin pasar por Date (evita el corrimiento de zona horaria) */
const fechaCorta = (f: string) => {
    const [y, m, d] = f.slice(0, 10).split('-');
    return d && m && y ? `${d}/${m}/${y}` : f;
};
const hora = (iso: string) => (iso ? new Date(iso).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }) : '');

function EstadoBadge({ estado }: { estado: DocumentoCaja['estado_documento'] }) {
    if (!estado) return <span className="text-xs text-muted-foreground">—</span>;
    const anulado = estado.codigo === 'ANULADO';
    const aprobado = estado.codigo === 'APROBADO';
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
                anulado && 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300',
                aprobado && 'text-foreground',
                !anulado && !aprobado && 'text-muted-foreground',
            )}
        >
            {anulado ? <Ban className="h-3 w-3" /> : aprobado ? <CheckCircle2 className="h-3 w-3 text-green-600 dark:text-green-400" /> : null}
            {estado.nombre}
        </span>
    );
}

export function ListadoDocumentosCaja({ tipo, documentos, resumen, filtros, tiposOperacion, usuarios, puedeCrear }: Props) {
    const copy = COPY[tipo];
    const [form, setForm] = useState<Required<FiltrosListado>>({ ...FILTROS_VACIOS, ...filtros });
    const [printModal, setPrintModal] = useState<{ isOpen: boolean; id?: number; numero?: string }>({ isOpen: false });

    const filtrosActivos = Object.values(filtros ?? {}).filter(Boolean).length;

    const cambiar = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

    const buscar = (e?: React.FormEvent) => {
        e?.preventDefault();
        const params = Object.fromEntries(Object.entries(form).filter(([, v]) => v));
        router.get(copy.base, params, { preserveState: true, preserveScroll: true });
    };

    const limpiar = () => {
        setForm(FILTROS_VACIOS);
        router.get(copy.base, {}, { preserveState: true, preserveScroll: true });
    };

    const links = documentos.links ?? [];

    return (
        <div className="mx-auto w-full max-w-7xl px-4 py-5">
            <PageHeader
                title={copy.titulo}
                description={copy.descripcion}
                actions={
                    puedeCrear && (
                        <Button size="sm" onClick={() => router.visit(`${copy.base}/create`)}>
                            <Plus className="h-4 w-4" /> Nuevo {tipo}
                        </Button>
                    )
                }
            />

            <BentoGrid>
                <StatTile
                    label={filtrosActivos ? 'Total filtrado' : 'Total registrado'}
                    icon={Sigma}
                    value={bs(resumen.total.monto)}
                    hint={
                        <>
                            {resumen.total.cantidad} {copy.plural} vigentes
                            {resumen.anulados > 0 && ` · ${resumen.anulados} anulado${resumen.anulados === 1 ? '' : 's'} (no suman)`}
                        </>
                    }
                />
                <StatTile label="Hoy" icon={CalendarDays} value={bs(resumen.hoy.monto)} hint={`${resumen.hoy.cantidad} ${copy.plural}`} />
                <StatTile label="Este mes" icon={CalendarRange} value={bs(resumen.mes.monto)} hint={`${resumen.mes.cantidad} ${copy.plural}`} />

                <BentoCard
                    title="Filtros"
                    icon={Filter}
                    aside={filtrosActivos > 0 && <CountPill>{filtrosActivos} activo{filtrosActivos === 1 ? '' : 's'}</CountPill>}
                    bodyClassName="p-3"
                >
                    <form onSubmit={buscar} className="grid grid-cols-2 items-end gap-3 md:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,0.9fr))_repeat(2,minmax(0,1.1fr))_auto]">
                        <Field label="Número / ID" htmlFor="numero" className="col-span-2 md:col-span-1">
                            <Input id="numero" name="numero" value={form.numero} onChange={cambiar} placeholder={copy.ejemplo} className={`${denseInput} font-mono`} />
                        </Field>
                        <Field label="Desde" htmlFor="fecha_desde">
                            <Input id="fecha_desde" name="fecha_desde" type="date" value={form.fecha_desde} onChange={cambiar} className={denseInput} />
                        </Field>
                        <Field label="Hasta" htmlFor="fecha_hasta">
                            <Input id="fecha_hasta" name="fecha_hasta" type="date" value={form.fecha_hasta} onChange={cambiar} className={denseInput} />
                        </Field>
                        <Field label="Tipo de operación" htmlFor="tipo_operacion_id">
                            <select id="tipo_operacion_id" name="tipo_operacion_id" value={form.tipo_operacion_id} onChange={cambiar} className={selectCls}>
                                <option value="">Todos</option>
                                {tiposOperacion.map((t) => (
                                    <option key={t.id} value={t.id}>{t.nombre}</option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Usuario" htmlFor="usuario_id">
                            <select id="usuario_id" name="usuario_id" value={form.usuario_id} onChange={cambiar} className={selectCls}>
                                <option value="">Todos</option>
                                {usuarios.map((u) => (
                                    <option key={u.id} value={u.id}>{u.name}</option>
                                ))}
                            </select>
                        </Field>
                        <div className="col-span-2 flex gap-2 md:col-span-1">
                            <Button type="submit" size="sm" className="h-8 flex-1">
                                <Search className="h-3.5 w-3.5" /> Buscar
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-8" onClick={limpiar} disabled={filtrosActivos === 0} aria-label="Limpiar filtros" title="Limpiar filtros">
                                <X className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </form>
                </BentoCard>

                <BentoCard title="Listado" icon={List} aside={<CountPill>{documentos.total ?? 0}</CountPill>} bodyClassName="p-0">
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[900px] text-sm">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Número</th>
                                    <th className={th}>Fecha</th>
                                    <th className={th}>Tipo de operación</th>
                                    <th className={th}>Descripción</th>
                                    <th className={th}>Usuario</th>
                                    <th className={`${th} text-right`}>Total</th>
                                    <th className={th}>Estado</th>
                                    <th className="w-20" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {documentos.data?.length ? (
                                    documentos.data.map((doc) => {
                                        const anulado = doc.estado_documento?.codigo === 'ANULADO';
                                        return (
                                            <tr key={doc.id} className="hover:bg-muted/30">
                                                <td className="px-3 py-1.5">
                                                    <div className="font-mono text-xs font-medium">{doc.numero}</div>
                                                    <div className="font-mono text-[11px] text-muted-foreground">#{doc.id}</div>
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    <div className="font-mono text-xs tabular-nums">{fechaCorta(doc.fecha)}</div>
                                                    <div className="font-mono text-[11px] text-muted-foreground tabular-nums">{hora(doc.created_at)}</div>
                                                </td>
                                                <td className="px-3 py-1.5 text-xs">{doc.tipo_operacion?.nombre ?? '—'}</td>
                                                <td className="max-w-[18rem] truncate px-3 py-1.5 text-xs text-muted-foreground" title={doc.descripcion ?? ''}>
                                                    {doc.descripcion || '—'}
                                                </td>
                                                <td className="px-3 py-1.5 text-xs">{doc.usuario?.name ?? '—'}</td>
                                                <td className={cn('px-3 py-1.5 text-right font-mono text-sm font-semibold tabular-nums', anulado && 'text-muted-foreground line-through')}>
                                                    {bs(doc.total)}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <EstadoBadge estado={doc.estado_documento} />
                                                </td>
                                                <td className="px-2 py-1.5">
                                                    <div className="flex justify-end gap-0.5">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                                            onClick={() => router.visit(`${copy.base}/${doc.id}`)}
                                                            aria-label={`Ver ${tipo} ${doc.numero}`}
                                                            title="Ver detalle"
                                                        >
                                                            <Eye className="h-3.5 w-3.5" />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                                            onClick={() => setPrintModal({ isOpen: true, id: doc.id, numero: doc.numero })}
                                                            aria-label={`Imprimir ${tipo} ${doc.numero}`}
                                                            title="Imprimir"
                                                        >
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={8} className="px-3 py-10 text-center text-sm text-muted-foreground">
                                            {filtrosActivos ? `No hay ${copy.plural} con estos filtros.` : `Todavía no hay ${copy.plural} registrados.`}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {links.length > 3 || (documentos.total ?? 0) > 0 ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
                            <p className="text-xs text-muted-foreground">
                                <span className="font-mono tabular-nums">
                                    {documentos.from ?? 0}–{documentos.to ?? 0}
                                </span>{' '}
                                de <span className="font-mono tabular-nums">{documentos.total ?? 0}</span>
                            </p>
                            {links.length > 3 && (
                                <nav className="flex items-center gap-1" aria-label="Paginación">
                                    {links.map((link, idx) => {
                                        const esPrimero = idx === 0;
                                        const esUltimo = idx === links.length - 1;
                                        const etiqueta = esPrimero ? <ChevronLeft className="h-3.5 w-3.5" /> : esUltimo ? <ChevronRight className="h-3.5 w-3.5" /> : link.label.replace(/&laquo;|&raquo;/g, '').trim();
                                        return (
                                            <button
                                                key={idx}
                                                type="button"
                                                onClick={() => link.url && router.get(link.url, {}, { preserveScroll: true, preserveState: true })}
                                                disabled={!link.url}
                                                aria-label={esPrimero ? 'Página anterior' : esUltimo ? 'Página siguiente' : `Página ${link.label}`}
                                                aria-current={link.active ? 'page' : undefined}
                                                className={cn(
                                                    'flex h-7 min-w-7 items-center justify-center rounded-md border px-2 font-mono text-xs tabular-nums transition-colors',
                                                    link.active ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                                    !link.url && 'pointer-events-none opacity-40',
                                                )}
                                            >
                                                {etiqueta}
                                            </button>
                                        );
                                    })}
                                </nav>
                            )}
                        </div>
                    ) : null}
                </BentoCard>
            </BentoGrid>

            {printModal.id && (
                <OutputSelectionModal
                    isOpen={printModal.isOpen}
                    onClose={() => setPrintModal({ isOpen: false })}
                    documentoId={printModal.id}
                    tipoDocumento={tipo}
                    documentoInfo={{ numero: printModal.numero || `${copy.titulo} #${printModal.id}`, fecha: new Date().toLocaleDateString('es-BO') }}
                />
            )}
        </div>
    );
}
