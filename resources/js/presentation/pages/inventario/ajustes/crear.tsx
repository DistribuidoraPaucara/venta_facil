/**
 * Página: Nuevo ajuste de stock (/inventario/ajuste/nuevo)
 *
 * Corrige el stock de uno o varios lotes de un almacén. Por fila: sumar, restar o "dejar en" (conteo físico).
 * Sumar/restar se envían como diferencia y el servidor la aplica sobre la cantidad actual (no pisa ventas hechas
 * mientras tanto); "dejar en" envía la cantidad final. No se puede dejar un lote por debajo de lo reservado.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, CountPill, Field, PageHeader } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import axios from 'axios';
import { AlertTriangle, ArrowLeft, ArrowRight, Equal, FileText, Loader2, Minus, PackageOpen, Plus, Search, SlidersHorizontal, Trash2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

interface TipoAjuste {
    id: number;
    label: string;
    descripcion: string | null;
    tipo_operacion: 'entrada' | 'salida' | 'ambos';
}

interface PageProps extends InertiaPageProps {
    almacenes: Array<{ id: number; nombre: string }>;
    tipos: TipoAjuste[];
}

interface StockApi {
    id: number;
    almacen_id: number;
    cantidad: number | string;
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
    cantidad: number;
    reservada: number;
}

type Modo = 'sumar' | 'restar' | 'fijar';

interface Fila {
    stock_id: number;
    producto_id: number;
    nombre: string;
    sku: string | null;
    unidad: string | null;
    decimal: boolean;
    lote: Lote;
    modo: Modo;
    cantidad: string;
    tipo_id: number | '';
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Ajustes de stock', href: '/inventario/ajuste' },
    { title: 'Nuevo', href: '/inventario/ajuste/nuevo' },
];

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const n = (v: unknown) => Number(v) || 0;
const num = (v: unknown) => n(v).toLocaleString('es-BO', { maximumFractionDigits: 4 });
const hoy = new Date().toISOString().slice(0, 10);
const fechaCorta = (f: string) => new Date(`${f.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' });

const MODOS: Record<Modo, { icon: LucideIcon; titulo: string }> = {
    sumar: { icon: Plus, titulo: 'Sumar (entra stock)' },
    restar: { icon: Minus, titulo: 'Restar (sale stock)' },
    fijar: { icon: Equal, titulo: 'Dejar en (conteo físico)' },
};

// Resultado de una fila: cuánto queda y la diferencia
const calcular = (f: Fila) => {
    const c = n(f.cantidad);
    const queda = f.modo === 'sumar' ? f.lote.cantidad + c : f.modo === 'restar' ? f.lote.cantidad - c : c;
    return { queda, diferencia: queda - f.lote.cantidad };
};
const errorFila = (f: Fila): string | null => {
    if (f.cantidad.trim() === '' || (f.modo !== 'fijar' && !(n(f.cantidad) > 0))) return 'Ingresa la cantidad';
    const { queda, diferencia } = calcular(f);
    if (queda < 0) return `Máx. ${num(f.lote.cantidad)}`;
    if (queda < f.lote.reservada) return `Mín. ${num(f.lote.reservada)} (reservado)`;
    if (diferencia === 0) return 'Sin cambio';
    if (!f.tipo_id) return 'Elige el tipo';
    return null;
};

export default function NuevoAjuste() {
    const { almacenes, tipos } = usePage<PageProps>().props;

    const [almacenId, setAlmacenId] = useState(almacenes.length === 1 ? String(almacenes[0].id) : '');
    const [tipoGeneral, setTipoGeneral] = useState<number | ''>('');
    const [observacion, setObservacion] = useState('');
    const [filas, setFilas] = useState<Fila[]>([]);
    const [guardando, setGuardando] = useState(false);
    const [errores, setErrores] = useState<Record<string, string>>({});

    const [termino, setTermino] = useState('');
    const [resultados, setResultados] = useState<ProductoApi[]>([]);
    const [buscando, setBuscando] = useState(false);
    const [abierto, setAbierto] = useState(false);
    const ultimaBusquedaRef = useRef('');
    const cajaRef = useRef<HTMLDivElement>(null);
    const buscadorRef = useRef<HTMLInputElement>(null);

    const almacen = almacenes.find((a) => String(a.id) === almacenId);

    // Todos los registros de stock del producto en el almacén (incluidos los que están en 0, para poder sumarles)
    const lotesDe = (p: ProductoApi): Lote[] =>
        (p.stock ?? [])
            .filter((s) => String(s.almacen_id) === almacenId)
            .map((s) => ({
                id: s.id,
                lote: s.lote || null,
                vence: s.fecha_vencimiento ? String(s.fecha_vencimiento).slice(0, 10) : null,
                sector: s.sector?.nombre ?? null,
                cantidad: n(s.cantidad),
                reservada: Math.max(0, n(s.cantidad) - n(s.cantidad_disponible)),
            }))
            .sort((a, b) => (a.vence ?? '9999').localeCompare(b.vence ?? '9999') || b.cantidad - a.cantidad || a.id - b.id);

    const terminoValido = (t: string) => t.trim().length >= 2 || /^\d+$/.test(t.trim());

    const buscar = async (t: string): Promise<ProductoApi[]> => {
        const q = t.trim();
        ultimaBusquedaRef.current = q;
        if (!terminoValido(q) || !almacenId) {
            setResultados([]);
            return [];
        }
        setBuscando(true);
        try {
            const { data: r } = await axios.get('/api/productos/buscar', { params: { q, almacen_id: almacenId, tipo: 'compra', limite: 20 } });
            if (ultimaBusquedaRef.current !== q) return [];
            const lista: ProductoApi[] = r?.success ? (r.data ?? []) : [];
            setResultados(lista);
            return lista;
        } catch {
            setResultados([]);
            return [];
        } finally {
            if (ultimaBusquedaRef.current === q) setBuscando(false);
        }
    };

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

    const yaAgregado = (stockId: number) => filas.some((f) => f.stock_id === stockId);

    const agregar = (p: ProductoApi, lote?: Lote) => {
        const lotes = lotesDe(p);
        if (lotes.length === 0) {
            toast.error(`${p.nombre} no tiene registro de stock en ${almacen?.nombre ?? 'este almacén'}: cárgalo con una compra o el inventario inicial`);
            return;
        }
        const elegido = lote ?? lotes.find((l) => !yaAgregado(l.id));
        if (!elegido || yaAgregado(elegido.id)) {
            toast.error(`${p.nombre}${elegido?.lote ? ` (lote ${elegido.lote})` : ''} ya está en la lista`);
            return;
        }
        setFilas((prev) => [
            ...prev,
            {
                stock_id: elegido.id,
                producto_id: p.id,
                nombre: p.nombre,
                sku: p.sku,
                unidad: p.unidad?.nombre ?? p.unidad_medida_nombre ?? null,
                decimal: !!(p.permite_cantidad_decimal || p.es_fraccionado),
                lote: elegido,
                modo: 'sumar',
                cantidad: '',
                tipo_id: tipoGeneral,
            },
        ]);
        setErrores((e) => ({ ...e, ajustes: '' }));
        setTermino('');
        setResultados([]);
        setAbierto(false);
        setTimeout(() => document.getElementById(`cant-${elegido.id}`)?.focus(), 0);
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

    const cambiarAlmacen = (valor: string) => {
        if (filas.length > 0) toast('Se quitaron los productos: el stock depende del almacén');
        setAlmacenId(valor);
        setFilas([]);
        setErrores((e) => ({ ...e, almacen: '' }));
        setTimeout(() => buscadorRef.current?.focus(), 0);
    };

    // El tipo general se aplica a las filas que no tenían uno distinto
    const cambiarTipoGeneral = (valor: number | '') => {
        setFilas((prev) => prev.map((f) => (f.tipo_id === tipoGeneral ? { ...f, tipo_id: valor } : f)));
        setTipoGeneral(valor);
    };

    const cambiar = (id: number, cambios: Partial<Fila>) => setFilas((prev) => prev.map((f) => (f.stock_id === id ? { ...f, ...cambios } : f)));
    const quitar = (id: number) => setFilas((prev) => prev.filter((f) => f.stock_id !== id));

    const resumen = filas.reduce(
        (r, f) => {
            if (errorFila(f)) return r;
            const d = calcular(f).diferencia;
            return d > 0 ? { ...r, entra: r.entra + d } : { ...r, sale: r.sale - d };
        },
        { entra: 0, sale: 0 },
    );
    const conError = filas.filter((f) => errorFila(f)).length;

    const guardar = async () => {
        const e: Record<string, string> = {};
        if (!almacenId) e.almacen = 'Elige el almacén';
        if (!observacion.trim()) e.observacion = 'Explica el motivo del ajuste';
        if (filas.length === 0) e.ajustes = 'Agrega al menos un producto';
        setErrores(e);
        if (Object.keys(e).length) return toast.error(Object.values(e)[0]);
        if (conError) return toast.error('Revisa las filas marcadas en rojo');

        setGuardando(true);
        try {
            const { data: r } = await axios.post(
                '/inventario/ajuste',
                {
                    ajustes: filas.map((f) => {
                        const base = { stock_producto_id: f.stock_id, observacion: observacion.trim(), tipo_ajuste_id: f.tipo_id };
                        return f.modo === 'fijar' ? { ...base, nueva_cantidad: n(f.cantidad) } : { ...base, diferencia: calcular(f).diferencia };
                    }),
                },
                { headers: { Accept: 'application/json' } },
            );
            toast.success(r?.message ?? 'Ajuste registrado');
            router.visit(`/inventario/ajustes/${r.data.ajuste_inventario_id}`);
        } catch (err) {
            if (axios.isAxiosError(err)) {
                const errs = err.response?.data?.errors as Record<string, string[]> | undefined;
                toast.error(errs ? Object.values(errs)[0][0] : (err.response?.data?.message ?? 'No se pudo registrar el ajuste'));
            } else toast.error('No se pudo registrar el ajuste');
            setGuardando(false);
        }
    };

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Nuevo ajuste" />

            <div className="space-y-3 p-3 pb-28 md:p-4 md:pb-28">
                <PageHeader
                    title="Nuevo ajuste de stock"
                    description="Corrige el stock cuando no coincide con lo real: suma, resta o deja la cantidad contada"
                    actions={
                        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                            <Link href="/inventario/ajuste">
                                <ArrowLeft className="h-3.5 w-3.5" /> Ajustes
                            </Link>
                        </Button>
                    }
                />

                <BentoCard title="Datos del ajuste" icon={FileText}>
                    <div className="grid gap-3 md:grid-cols-3">
                        <Field label="Almacén" htmlFor="almacen" required error={errores.almacen}>
                            <select id="almacen" value={almacenId} onChange={(e) => cambiarAlmacen(e.target.value)} className={inputDenso}>
                                <option value="">Elegir almacén</option>
                                {almacenes.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.nombre}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Tipo de ajuste" htmlFor="tipo" hint={tipos.find((t) => t.id === tipoGeneral)?.descripcion ?? 'Se aplica a todas las filas (puedes cambiarlo por fila)'}>
                            <select id="tipo" value={tipoGeneral} onChange={(e) => cambiarTipoGeneral(e.target.value === '' ? '' : Number(e.target.value))} className={inputDenso}>
                                <option value="">Elegir tipo</option>
                                {tipos.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.label}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Motivo" htmlFor="observacion" required error={errores.observacion}>
                            <input
                                id="observacion"
                                value={observacion}
                                maxLength={500}
                                onChange={(e) => {
                                    setObservacion(e.target.value);
                                    if (e.target.value.trim()) setErrores((x) => ({ ...x, observacion: '' }));
                                }}
                                placeholder="Ej.: conteo del 3 de diciembre"
                                className={inputDenso}
                            />
                        </Field>
                    </div>
                </BentoCard>

                <BentoCard title="Productos" icon={SlidersHorizontal} aside={filas.length > 0 && <CountPill>{filas.length}</CountPill>} bodyClassName="p-0">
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
                                        const total = lotes.reduce((t, l) => t + l.cantidad, 0);
                                        const sinRegistro = lotes.length === 0;
                                        return (
                                            <div key={p.id} className="border-b last:border-b-0">
                                                <button
                                                    type="button"
                                                    disabled={sinRegistro}
                                                    onClick={() => agregar(p)}
                                                    title={sinRegistro ? 'Sin registro de stock en este almacén' : undefined}
                                                    className={cn(
                                                        'flex w-full items-center justify-between gap-3 px-3 py-2 text-left',
                                                        sinRegistro ? 'cursor-not-allowed opacity-50' : 'hover:bg-muted',
                                                        i === 0 && !sinRegistro && 'bg-muted/50',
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
                                                        <div className="font-mono text-[13px] font-semibold tabular-nums">{sinRegistro ? 'Sin registro' : num(total)}</div>
                                                        <div className="text-[11px] text-muted-foreground">
                                                            {lotes.length > 1 ? `${lotes.length} lotes` : (p.unidad?.nombre ?? p.unidad_medida_nombre ?? 'en stock')}
                                                        </div>
                                                    </div>
                                                </button>
                                                {lotes.length > 1 && (
                                                    <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                                                        {lotes.map((l) => (
                                                            <button
                                                                key={l.id}
                                                                type="button"
                                                                disabled={yaAgregado(l.id)}
                                                                onClick={() => agregar(p, l)}
                                                                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-muted disabled:opacity-50"
                                                            >
                                                                <span className="font-mono">{l.lote ?? 'Sin lote'}</span>
                                                                {l.vence && <span className={cn('text-muted-foreground', l.vence < hoy && 'text-red-600 dark:text-red-400')}>· vence {fechaCorta(l.vence)}</span>}
                                                                {l.sector && <span className="text-muted-foreground">· {l.sector}</span>}
                                                                <span className="font-mono font-semibold tabular-nums">· {num(l.cantidad)}</span>
                                                                {yaAgregado(l.id) && <span className="text-muted-foreground">· agregado</span>}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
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
                            <p className="max-w-md text-xs text-muted-foreground">Escanea o escribe el código y presiona Enter, o busca por nombre. Si el producto tiene varios lotes, elige cuál ajustar.</p>
                            {errores.ajustes && <p className="text-xs text-red-600 dark:text-red-400">{errores.ajustes}</p>}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={th}>Producto · lote</th>
                                        <th className={cn(th, 'text-right')}>Actual</th>
                                        <th className={th}>Operación</th>
                                        <th className={cn(th, 'text-right')}>Cantidad</th>
                                        <th className={cn(th, 'text-right')}>Queda</th>
                                        <th className={th}>Tipo</th>
                                        <th className={th}>
                                            <span className="sr-only">Quitar</span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((f) => {
                                        const { queda, diferencia } = calcular(f);
                                        const error = errorFila(f);
                                        const errorCantidad = error && !['Elige el tipo', 'Sin cambio'].includes(error);
                                        return (
                                            <tr key={f.stock_id} className="align-top hover:bg-muted/40">
                                                <td className="px-3 py-1.5">
                                                    <div className="font-medium">{f.nombre}</div>
                                                    <div className="flex flex-wrap gap-x-1.5 font-mono text-[11px] text-muted-foreground">
                                                        <span>#{f.producto_id}</span>
                                                        <span>· {f.lote.lote ?? 'Sin lote'}</span>
                                                        {f.lote.vence && <span className={cn(f.lote.vence < hoy && 'text-red-600 dark:text-red-400')}>· vence {fechaCorta(f.lote.vence)}</span>}
                                                        {f.lote.sector && <span>· {f.lote.sector}</span>}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                                    {num(f.lote.cantidad)}
                                                    {f.lote.reservada > 0 && <div className="text-[11px] text-muted-foreground">{num(f.lote.reservada)} reserv.</div>}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <div className="inline-flex overflow-hidden rounded-md border" role="radiogroup" aria-label={`Operación para ${f.nombre}`}>
                                                        {(Object.keys(MODOS) as Modo[]).map((m) => {
                                                            const Icon = MODOS[m].icon;
                                                            const activo = f.modo === m;
                                                            return (
                                                                <button
                                                                    key={m}
                                                                    type="button"
                                                                    role="radio"
                                                                    aria-checked={activo}
                                                                    title={MODOS[m].titulo}
                                                                    onClick={() => {
                                                                        cambiar(f.stock_id, { modo: m, cantidad: m === 'fijar' && f.cantidad === '' ? String(f.lote.cantidad) : f.cantidad });
                                                                        setTimeout(() => document.getElementById(`cant-${f.stock_id}`)?.select(), 0);
                                                                    }}
                                                                    className={cn(
                                                                        'flex h-7 w-8 items-center justify-center border-r text-muted-foreground last:border-r-0 hover:bg-muted',
                                                                        activo && 'bg-foreground text-background hover:bg-foreground',
                                                                    )}
                                                                >
                                                                    <Icon className="h-3.5 w-3.5" />
                                                                    <span className="sr-only">{MODOS[m].titulo}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                    <div className="mt-0.5 text-[11px] text-muted-foreground">{MODOS[f.modo].titulo}</div>
                                                </td>
                                                <td className="px-3 py-1.5 text-right">
                                                    <input
                                                        id={`cant-${f.stock_id}`}
                                                        type="number"
                                                        inputMode="decimal"
                                                        min={0}
                                                        step={f.decimal ? 'any' : 1}
                                                        value={f.cantidad}
                                                        onChange={(e) => cambiar(f.stock_id, { cantidad: f.decimal ? e.target.value : e.target.value.replace(/[.,].*$/, '') })}
                                                        onFocus={(e) => e.target.select()}
                                                        aria-invalid={!!errorCantidad}
                                                        className={cn(inputDenso, 'h-7 w-24 text-right font-mono tabular-nums', errorCantidad && f.cantidad !== '' && 'border-red-500 focus-visible:ring-red-500/30')}
                                                        aria-label={`Cantidad de ${f.nombre}`}
                                                    />
                                                    {errorCantidad && f.cantidad !== '' && <div className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">{error}</div>}
                                                </td>
                                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums">
                                                        <span className="font-normal text-muted-foreground">{num(f.lote.cantidad)}</span>
                                                        <ArrowRight className="h-3 w-3 text-muted-foreground" />
                                                        {num(queda)}
                                                    </div>
                                                    {f.cantidad !== '' && diferencia !== 0 && (
                                                        <div className={cn('text-[11px] font-medium tabular-nums', diferencia > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
                                                            {diferencia > 0 ? `+${num(diferencia)} entra` : `−${num(-diferencia)} sale`}
                                                        </div>
                                                    )}
                                                    {f.cantidad !== '' && error === 'Sin cambio' && <div className="text-[11px] text-muted-foreground">Sin cambio</div>}
                                                </td>
                                                <td className="px-3 py-1.5">
                                                    <select
                                                        value={f.tipo_id}
                                                        onChange={(e) => cambiar(f.stock_id, { tipo_id: e.target.value === '' ? '' : Number(e.target.value) })}
                                                        className={cn(inputDenso, 'h-7 max-w-[12rem] text-xs', !f.tipo_id && 'border-red-500/60')}
                                                        aria-label={`Tipo de ajuste de ${f.nombre}`}
                                                    >
                                                        <option value="">Elegir tipo</option>
                                                        {tipos
                                                            .filter((t) => t.tipo_operacion === 'ambos' || (diferencia >= 0 ? t.tipo_operacion === 'entrada' : t.tipo_operacion === 'salida') || t.id === f.tipo_id)
                                                            .map((t) => (
                                                                <option key={t.id} value={t.id}>
                                                                    {t.label}
                                                                </option>
                                                            ))}
                                                    </select>
                                                </td>
                                                <td className="px-2 py-1.5 text-right">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-7 w-7 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                        onClick={() => quitar(f.stock_id)}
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
                                <span className="font-mono font-semibold tabular-nums">{filas.length}</span> fila(s)
                            </span>
                            <span className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">+{num(resumen.entra)} entra</span>
                            <span className="font-mono font-semibold text-red-600 tabular-nums dark:text-red-400">−{num(resumen.sale)} sale</span>
                        </div>
                        {conError > 0 ? (
                            <div className="mt-0.5 flex items-center gap-1 text-red-600 dark:text-red-400">
                                <AlertTriangle className="h-3 w-3" /> {conError} fila(s) por revisar
                            </div>
                        ) : (
                            <div className="mt-0.5 text-muted-foreground">{almacen ? `En ${almacen.nombre}` : 'Elige el almacén y agrega productos'}</div>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <Button asChild variant="ghost" size="sm" className="h-8">
                            <Link href="/inventario/ajuste">Cancelar</Link>
                        </Button>
                        <Button type="button" size="sm" className="h-8 gap-1.5" onClick={guardar} disabled={guardando || filas.length === 0 || conError > 0}>
                            {guardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SlidersHorizontal className="h-3.5 w-3.5" />}
                            Registrar ajuste
                        </Button>
                    </div>
                </div>
            </div>
        </AppLayout>
    );
}
