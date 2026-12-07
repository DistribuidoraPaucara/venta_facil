/**
 * Página: Registrar merma (/inventario/mermas/registrar)
 *
 * Da de baja productos de un almacén (vencidos, dañados, robados…). Por producto se puede elegir el lote o dejar
 * que se descuente del primero en vencer. Solo se puede dar de baja lo disponible (no lo reservado).
 * Si el tipo requiere aprobación y el usuario no puede aprobar, queda pendiente y no descuenta stock hasta aprobarse.
 * Acepta ?almacen_id=&buscar= (p. ej. desde Control de vencimientos) para precargar el producto.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, CountPill, Field, PageHeader } from '@/presentation/components/bento/bento-ui';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import { AlertTriangle, ArrowLeft, Clock, FileText, Loader2, PackageMinus, PackageOpen, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

interface TipoMerma {
    clave: string;
    label: string;
    descripcion: string | null;
    requiere_aprobacion: boolean;
}

interface PageProps extends InertiaPageProps {
    almacenes: Array<{ id: number; nombre: string }>;
    tipos: TipoMerma[];
    puede_aprobar: boolean;
}

interface StockApi {
    id: number;
    almacen_id: number;
    cantidad_disponible: number | string;
    lote: string | null;
    fecha_vencimiento: string | null;
    sector?: { nombre: string } | null;
}

interface ProductoApi {
    id: number;
    nombre: string;
    sku: string | null;
    codigos_barras?: string[];
    precio_costo?: number | null;
    precio_venta?: number | null;
    unidad?: { nombre: string } | null;
    unidad_medida_nombre?: string | null;
    permite_cantidad_decimal?: boolean;
    es_fraccionado?: boolean;
    stock?: StockApi[];
}

interface Lote {
    id: number;
    lote: string | null;
    vence: string | null;
    sector: string | null;
    disponible: number;
}

interface Fila {
    producto_id: number;
    nombre: string;
    sku: string | null;
    unidad: string | null;
    decimal: boolean;
    lotes: Lote[];
    /** '' = automático (primero en vencer) */
    stock_producto_id: number | '';
    cantidad: string;
    costo_unitario: string;
    /** El producto no tiene costo registrado: se sugirió el precio de venta */
    costo_es_venta: boolean;
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Mermas', href: '/inventario/mermas' },
    { title: 'Registrar', href: '/inventario/mermas/registrar' },
];

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const n = (v: unknown) => Number(v) || 0;
const num = (v: unknown) => n(v).toLocaleString('es-BO', { maximumFractionDigits: 4 });
const bs = (v: unknown) => `Bs ${n(v).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hoy = new Date().toISOString().slice(0, 10);
const vencido = (f: string | null) => !!f && f.slice(0, 10) < hoy;
const fechaCorta = (f: string) => new Date(`${f.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' });
// Costo a 2 decimales; si es menor a 0,01 (productos fraccionados) se conservan hasta 6
const redondearCosto = (v: unknown) => {
    const c = Math.round(n(v) * 100) / 100;
    return c === 0 && n(v) > 0 ? Number(n(v).toFixed(6)) : c;
};

export default function RegistrarMerma() {
    const { almacenes, tipos, puede_aprobar } = usePage<PageProps>().props;
    const { can } = useAuth();

    const [almacenId, setAlmacenId] = useState('');
    const [tipo, setTipo] = useState('');
    const [motivo, setMotivo] = useState('');
    const [observaciones, setObservaciones] = useState('');
    const [filas, setFilas] = useState<Fila[]>([]);
    const [guardando, setGuardando] = useState(false);
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [registrada, setRegistrada] = useState<{ id: number; numero: string } | null>(null);

    const [termino, setTermino] = useState('');
    const [resultados, setResultados] = useState<ProductoApi[]>([]);
    const [buscando, setBuscando] = useState(false);
    const [abierto, setAbierto] = useState(false);
    const ultimaBusquedaRef = useRef('');
    const cajaRef = useRef<HTMLDivElement>(null);
    const buscadorRef = useRef<HTMLInputElement>(null);
    const busquedaUrlRef = useRef<string | null>(null);

    const tipoSel = tipos.find((t) => t.clave === tipo);
    const quedaPendiente = !!tipoSel?.requiere_aprobacion && !puede_aprobar;
    const almacen = almacenes.find((a) => String(a.id) === almacenId);

    // Registros de stock del producto en el almacén con algo disponible, el que vence primero arriba
    const lotesDe = (p: ProductoApi, alm = almacenId): Lote[] =>
        (p.stock ?? [])
            .filter((s) => String(s.almacen_id) === alm && n(s.cantidad_disponible) > 0)
            .map((s) => ({ id: s.id, lote: s.lote || null, vence: s.fecha_vencimiento ? String(s.fecha_vencimiento).slice(0, 10) : null, sector: s.sector?.nombre ?? null, disponible: n(s.cantidad_disponible) }))
            .sort((a, b) => (a.vence ?? '9999').localeCompare(b.vence ?? '9999') || a.id - b.id);

    const disponibleFila = (f: Fila) => (f.stock_producto_id === '' ? f.lotes.reduce((t, l) => t + l.disponible, 0) : (f.lotes.find((l) => l.id === f.stock_producto_id)?.disponible ?? 0));
    const excede = (f: Fila) => n(f.cantidad) > disponibleFila(f) + 0.000001;

    const terminoValido = (t: string) => t.trim().length >= 2 || /^\d+$/.test(t.trim());

    const buscar = async (t: string, alm = almacenId): Promise<ProductoApi[]> => {
        const q = t.trim();
        ultimaBusquedaRef.current = q;
        if (!terminoValido(q) || !alm) {
            setResultados([]);
            return [];
        }
        setBuscando(true);
        try {
            const { data: r } = await axios.get('/api/productos/buscar', { params: { q, almacen_id: alm, tipo: 'compra', limite: 20 } });
            if (ultimaBusquedaRef.current !== q) return [];
            const lista: ProductoApi[] = r?.success ? (r.data ?? []) : [];
            const ordenada = [...lista].sort((a, b) => Number(lotesDe(b, alm).length > 0) - Number(lotesDe(a, alm).length > 0));
            setResultados(ordenada);
            return ordenada;
        } catch {
            setResultados([]);
            return [];
        } finally {
            if (ultimaBusquedaRef.current === q) setBuscando(false);
        }
    };

    // Búsqueda mientras se escribe (300 ms después de la última tecla)
    useEffect(() => {
        if (!terminoValido(termino)) {
            setResultados([]);
            return;
        }
        const t = setTimeout(() => buscar(termino), 300);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [termino, almacenId]);

    useEffect(() => {
        const cerrar = (e: MouseEvent) => {
            if (cajaRef.current && !cajaRef.current.contains(e.target as Node)) setAbierto(false);
        };
        document.addEventListener('mousedown', cerrar);
        return () => document.removeEventListener('mousedown', cerrar);
    }, []);

    const agregar = (p: ProductoApi, loteId: number | '' = '', alm = almacenId) => {
        const lotes = lotesDe(p, alm);
        if (lotes.length === 0) {
            toast.error(`${p.nombre} no tiene stock disponible en ${almacen?.nombre ?? 'este almacén'}`);
            return;
        }
        if (filas.some((f) => f.producto_id === p.id)) {
            toast.error(`${p.nombre} ya está en la lista: cambia su cantidad o lote`);
            return;
        }
        const costo = n(p.precio_costo);
        setFilas((prev) => [
            ...prev,
            {
                producto_id: p.id,
                nombre: p.nombre,
                sku: p.sku,
                unidad: p.unidad?.nombre ?? p.unidad_medida_nombre ?? null,
                decimal: !!(p.permite_cantidad_decimal || p.es_fraccionado),
                lotes,
                // Con un solo lote se elige directo; con varios, el primero en vencer automáticamente
                stock_producto_id: loteId !== '' ? loteId : lotes.length === 1 ? lotes[0].id : '',
                cantidad: '1',
                costo_unitario: String(redondearCosto(costo > 0 ? costo : p.precio_venta)),
                costo_es_venta: costo <= 0,
            },
        ]);
        setErrores((e) => ({ ...e, productos: '' }));
        setTermino('');
        setResultados([]);
        setAbierto(false);
        setTimeout(() => document.getElementById(`cant-${p.id}`)?.select(), 0);
    };

    // Enter (o escáner): agrega el exacto (ID, SKU o código de barras) o el único resultado
    const confirmarBusqueda = async () => {
        const t = termino.trim();
        if (!terminoValido(t) || !almacenId) return;
        const lista = await buscar(t);
        if (ultimaBusquedaRef.current !== t) return;
        const tl = t.toLowerCase();
        const exacto =
            (/^\d+$/.test(tl) ? lista.find((p) => String(p.id) === tl) : undefined) ??
            lista.find((p) => (p.sku ?? '').toLowerCase() === tl) ??
            lista.find((p) => (p.codigos_barras ?? []).some((c) => String(c).toLowerCase() === tl)) ??
            (lista.length === 1 ? lista[0] : undefined);
        if (!exacto) {
            if (lista.length === 0) toast.error(`No se encontró un producto con "${t}"`);
            setAbierto(true);
            return;
        }
        agregar(exacto);
    };

    // Preselección desde la URL: ?almacen_id=&buscar= (si hay un solo resultado se agrega solo)
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const alm = params.get('almacen_id') ?? '';
        const q = params.get('buscar');
        if (alm && almacenes.some((a) => String(a.id) === alm)) {
            setAlmacenId(alm);
            if (q) busquedaUrlRef.current = q;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        const q = busquedaUrlRef.current;
        if (!almacenId || !q) return;
        busquedaUrlRef.current = null;
        buscar(q, almacenId).then((lista) => {
            if (lista.length === 1) agregar(lista[0], '', almacenId);
            else {
                setTermino(q);
                setAbierto(true);
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [almacenId]);

    const cambiarAlmacen = (valor: string) => {
        if (filas.length > 0) toast('Se quitaron los productos: el stock depende del almacén');
        setAlmacenId(valor);
        setFilas([]);
        setErrores((e) => ({ ...e, almacen_id: '' }));
        setTimeout(() => buscadorRef.current?.focus(), 0);
    };

    // El motivo sigue al tipo mientras no se haya escrito a mano
    const cambiarTipo = (valor: string) => {
        const anterior = tipos.find((t) => t.clave === tipo)?.label ?? '';
        const nuevo = tipos.find((t) => t.clave === valor)?.label ?? '';
        if (!motivo.trim() || motivo === anterior) setMotivo(nuevo);
        setTipo(valor);
        setErrores((e) => ({ ...e, tipo_merma: '' }));
    };

    const cambiar = (id: number, cambios: Partial<Fila>) => setFilas((prev) => prev.map((f) => (f.producto_id === id ? { ...f, ...cambios } : f)));
    const quitar = (id: number) => setFilas((prev) => prev.filter((f) => f.producto_id !== id));

    const unidades = filas.reduce((t, f) => t + n(f.cantidad), 0);
    const costoTotal = filas.reduce((t, f) => t + n(f.cantidad) * n(f.costo_unitario), 0);
    const conExceso = filas.filter(excede).length;
    const sinCantidad = filas.filter((f) => !(n(f.cantidad) > 0)).length;

    const registrar = async () => {
        const e: Record<string, string> = {};
        if (!almacenId) e.almacen_id = 'Elige el almacén';
        if (!tipo) e.tipo_merma = 'Elige el tipo de merma';
        if (filas.length === 0) e.productos = 'Agrega al menos un producto';
        setErrores(e);
        if (Object.keys(e).length) return toast.error(Object.values(e)[0]);
        if (sinCantidad) return toast.error('Hay productos sin cantidad');
        if (conExceso) return toast.error('Hay productos con más cantidad que la disponible');

        setGuardando(true);
        try {
            const { data: r } = await axios.post('/inventario/mermas/registrar', {
                almacen_id: Number(almacenId),
                tipo_merma: tipo,
                motivo: motivo.trim(),
                observaciones: observaciones.trim() || null,
                productos: filas.map((f) => ({
                    producto_id: f.producto_id,
                    stock_producto_id: f.stock_producto_id === '' ? null : f.stock_producto_id,
                    cantidad: n(f.cantidad),
                    costo_unitario: n(f.costo_unitario),
                })),
            });
            toast.success(r?.message ?? 'Merma registrada');
            setRegistrada({ id: r.data.merma_inventario_id, numero: r.data.numero_merma });
        } catch (err) {
            if (axios.isAxiosError(err)) {
                const errs = err.response?.data?.errors as Record<string, string[]> | undefined;
                if (errs) setErrores(Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, v[0]])));
                toast.error(errs ? Object.values(errs)[0][0] : (err.response?.data?.message ?? 'No se pudo registrar la merma'));
            } else toast.error('No se pudo registrar la merma');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Registrar merma" />

            <div className="space-y-3 p-3 pb-28 md:p-4 md:pb-28">
                <PageHeader
                    title="Registrar merma"
                    description="Da de baja productos vencidos, dañados o perdidos de un almacén"
                    actions={
                        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                            <Link href="/inventario/mermas">
                                <ArrowLeft className="h-3.5 w-3.5" /> Mermas
                            </Link>
                        </Button>
                    }
                />

                <BentoCard title="Datos de la merma" icon={FileText}>
                    <div className="grid gap-3 md:grid-cols-3">
                        <Field label="Almacén" htmlFor="almacen" required error={errores.almacen_id}>
                            <select id="almacen" value={almacenId} onChange={(e) => cambiarAlmacen(e.target.value)} className={inputDenso}>
                                <option value="">Elegir almacén</option>
                                {almacenes.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.nombre}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Tipo de merma" htmlFor="tipo" required error={errores.tipo_merma} hint={tipoSel?.descripcion ?? undefined}>
                            <select id="tipo" value={tipo} onChange={(e) => cambiarTipo(e.target.value)} className={inputDenso}>
                                <option value="">Elegir tipo</option>
                                {tipos.map((t) => (
                                    <option key={t.clave} value={t.clave}>
                                        {t.label}
                                        {t.requiere_aprobacion && !puede_aprobar ? ' (requiere aprobación)' : ''}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Motivo" htmlFor="motivo" error={errores.motivo} hint="Si lo dejas vacío se usa el tipo">
                            <input id="motivo" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: caja aplastada en el depósito" className={inputDenso} />
                        </Field>
                        <Field label="Observaciones" htmlFor="observaciones" error={errores.observaciones} className="md:col-span-3">
                            <textarea
                                id="observaciones"
                                value={observaciones}
                                maxLength={1000}
                                rows={2}
                                onChange={(e) => setObservaciones(e.target.value)}
                                placeholder="Opcional"
                                className="rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                            />
                        </Field>
                    </div>
                    {quedaPendiente && (
                        <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                                <strong>{tipoSel?.label}</strong> requiere aprobación: la merma quedará pendiente y el stock se descontará cuando un supervisor la apruebe.
                            </span>
                        </div>
                    )}
                </BentoCard>

                <BentoCard title="Productos" icon={PackageMinus} aside={filas.length > 0 && <CountPill>{filas.length}</CountPill>} bodyClassName="p-0">
                    <div ref={cajaRef} className="relative border-b p-3">
                        <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                ref={buscadorRef}
                                type="search"
                                value={termino}
                                disabled={!almacenId}
                                onChange={(e) => {
                                    setTermino(e.target.value);
                                    setAbierto(true);
                                }}
                                onFocus={() => setAbierto(true)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        confirmarBusqueda();
                                    } else if (e.key === 'Escape') setAbierto(false);
                                }}
                                placeholder={almacenId ? 'ID, SKU o código + Enter para agregar directo · o escribe el nombre y elige' : 'Primero elige el almacén'}
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar producto"
                            />
                            {buscando && <Loader2 className="absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />}
                        </div>

                        {abierto && terminoValido(termino) && (resultados.length > 0 || !buscando) && (
                            <div className="absolute inset-x-3 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-lg">
                                {resultados.length === 0 ? (
                                    <div className="p-3 text-center text-xs text-muted-foreground">Sin resultados</div>
                                ) : (
                                    resultados.map((p, i) => {
                                        const lotes = lotesDe(p);
                                        const disponible = lotes.reduce((t, l) => t + l.disponible, 0);
                                        const sinStock = lotes.length === 0;
                                        const agregado = filas.some((f) => f.producto_id === p.id);
                                        return (
                                            <button
                                                key={p.id}
                                                type="button"
                                                disabled={sinStock || agregado}
                                                onClick={() => agregar(p)}
                                                className={cn(
                                                    'flex w-full items-center justify-between gap-3 border-b px-3 py-2 text-left last:border-b-0',
                                                    sinStock || agregado ? 'cursor-not-allowed opacity-50' : 'hover:bg-muted',
                                                    i === 0 && !sinStock && !agregado && 'bg-muted/50',
                                                )}
                                            >
                                                <div className="min-w-0">
                                                    <div className="truncate text-[13px] font-medium">{p.nombre}</div>
                                                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                                                        #{p.id}
                                                        {p.sku && ` · ${p.sku}`}
                                                        {p.codigos_barras?.[0] && ` · ${p.codigos_barras[0]}`}
                                                    </div>
                                                </div>
                                                <div className="shrink-0 text-right">
                                                    <div className={cn('font-mono text-[13px] font-semibold tabular-nums', sinStock && 'text-red-600 dark:text-red-400')}>
                                                        {sinStock ? 'Sin stock' : num(disponible)}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {agregado ? 'Ya agregado' : lotes.length > 1 ? `${lotes.length} lotes` : (p.unidad?.nombre ?? p.unidad_medida_nombre ?? 'disponible')}
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        )}
                    </div>

                    {filas.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                            <PackageOpen className="h-8 w-8 text-muted-foreground/60" />
                            <p className="text-sm font-medium">Aún no agregaste productos</p>
                            <p className="max-w-md text-xs text-muted-foreground">Escanea o escribe el código y presiona Enter, o busca por nombre y elige el producto.</p>
                            {errores.productos && <p className="text-xs text-red-600 dark:text-red-400">{errores.productos}</p>}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={th}>Producto</th>
                                        <th className={th}>Lote</th>
                                        <th className={cn(th, 'text-right')}>Disponible</th>
                                        <th className={cn(th, 'text-right')}>Cantidad</th>
                                        <th className={cn(th, 'text-right')}>Costo unit.</th>
                                        <th className={cn(th, 'text-right')}>Subtotal</th>
                                        <th className={th}>
                                            <span className="sr-only">Quitar</span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((f) => {
                                        const disp = disponibleFila(f);
                                        const mal = excede(f);
                                        const loteSel = f.lotes.find((l) => l.id === f.stock_producto_id);
                                        return (
                                            <tr key={f.producto_id} className="align-top hover:bg-muted/40">
                                                <td className="px-3 py-1.5">
                                                    <div className="font-medium">{f.nombre}</div>
                                                    <div className="font-mono text-[11px] text-muted-foreground">
                                                        #{f.producto_id}
                                                        {f.sku && ` · ${f.sku}`}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <select
                                                        value={f.stock_producto_id}
                                                        onChange={(e) => cambiar(f.producto_id, { stock_producto_id: e.target.value === '' ? '' : Number(e.target.value) })}
                                                        className={cn(inputDenso, 'h-7 max-w-[15rem] text-xs')}
                                                        aria-label={`Lote de ${f.nombre}`}
                                                    >
                                                        {f.lotes.length > 1 && <option value="">Automático · primero en vencer</option>}
                                                        {f.lotes.map((l) => (
                                                            <option key={l.id} value={l.id}>
                                                                {l.lote ?? 'Sin lote'}
                                                                {l.vence ? ` · ${vencido(l.vence) ? 'venció' : 'vence'} ${fechaCorta(l.vence)}` : ''}
                                                                {l.sector ? ` · ${l.sector}` : ''} · {num(l.disponible)}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    {loteSel?.vence && vencido(loteSel.vence) && (
                                                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
                                                            <AlertTriangle className="h-3 w-3" /> Lote vencido
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                                    {num(disp)}
                                                    {f.unidad && <div className="text-[11px] text-muted-foreground">{f.unidad}</div>}
                                                </td>
                                                <td className="px-3 py-1.5 text-right">
                                                    <input
                                                        id={`cant-${f.producto_id}`}
                                                        type="number"
                                                        inputMode="decimal"
                                                        min={0}
                                                        step={f.decimal ? 'any' : 1}
                                                        value={f.cantidad}
                                                        onChange={(e) => cambiar(f.producto_id, { cantidad: f.decimal ? e.target.value : e.target.value.replace(/[.,].*$/, '') })}
                                                        onFocus={(e) => e.target.select()}
                                                        aria-invalid={mal || !(n(f.cantidad) > 0)}
                                                        className={cn(inputDenso, 'h-7 w-24 text-right font-mono tabular-nums', (mal || !(n(f.cantidad) > 0)) && 'border-red-500 focus-visible:ring-red-500/30')}
                                                        aria-label={`Cantidad de ${f.nombre}`}
                                                    />
                                                    {mal && <div className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">Máx. {num(disp)}</div>}
                                                </td>
                                                <td className="px-3 py-1.5 text-right">
                                                    <input
                                                        type="number"
                                                        inputMode="decimal"
                                                        min={0}
                                                        step="any"
                                                        value={f.costo_unitario}
                                                        onChange={(e) => cambiar(f.producto_id, { costo_unitario: e.target.value, costo_es_venta: false })}
                                                        onFocus={(e) => e.target.select()}
                                                        className={cn(inputDenso, 'h-7 w-24 text-right font-mono tabular-nums')}
                                                        aria-label={`Costo unitario de ${f.nombre}`}
                                                    />
                                                    {f.costo_es_venta && (
                                                        <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400" title="El producto no tiene precio de costo registrado">
                                                            Precio de venta
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{bs(n(f.cantidad) * n(f.costo_unitario))}</td>
                                                <td className="px-2 py-1.5 text-right">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                        onClick={() => quitar(f.producto_id)}
                                                        aria-label={`Quitar ${f.nombre}`}
                                                        title="Quitar"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot className="border-t bg-muted/30 text-xs">
                                    <tr>
                                        <td className="px-3 py-2 font-medium" colSpan={3}>
                                            Total
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{num(unidades)}</td>
                                        <td />
                                        <td className="px-3 py-2 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{bs(costoTotal)}</td>
                                        <td />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </BentoCard>
            </div>

            {/* Barra de acciones fija */}
            <div className="fixed inset-x-0 bottom-3 z-40 mx-auto w-[min(56rem,calc(100%-1.5rem))]">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur">
                    <div className="min-w-0 text-xs">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span>
                                <span className="font-mono font-semibold tabular-nums">{filas.length}</span> producto(s)
                            </span>
                            <span>
                                <span className="font-mono font-semibold tabular-nums">{num(unidades)}</span> unidades
                            </span>
                            <span className="font-mono font-semibold tabular-nums">{bs(costoTotal)}</span>
                        </div>
                        {conExceso > 0 ? (
                            <div className="mt-0.5 flex items-center gap-1 text-red-600 dark:text-red-400">
                                <AlertTriangle className="h-3 w-3" /> {conExceso} producto(s) superan lo disponible
                            </div>
                        ) : (
                            <div className="mt-0.5 text-muted-foreground">
                                {quedaPendiente ? 'Quedará pendiente de aprobación (no descuenta stock aún)' : almacen ? `Se descontará de ${almacen.nombre}` : 'Elige el almacén y agrega productos'}
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <Button asChild variant="ghost" size="sm" className="h-8">
                            <Link href="/inventario/mermas">Cancelar</Link>
                        </Button>
                        <Button type="button" size="sm" className="h-8 gap-1.5" onClick={registrar} disabled={guardando || filas.length === 0 || conExceso > 0}>
                            {guardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : quedaPendiente ? <Clock className="h-3.5 w-3.5" /> : <PackageMinus className="h-3.5 w-3.5" />}
                            {quedaPendiente ? 'Enviar a aprobación' : 'Registrar merma'}
                        </Button>
                    </div>
                </div>
            </div>

            {registrada && (
                <OutputSelectionModal
                    isOpen
                    onClose={() => router.visit(can('inventario.mermas.show') ? `/inventario/mermas/${registrada.id}` : '/inventario/mermas')}
                    documentoId={registrada.id}
                    tipoDocumento="merma"
                    documentoInfo={{ numero: registrada.numero, fecha: new Date().toLocaleDateString('es-ES') }}
                />
            )}
        </AppLayout>
    );
}
