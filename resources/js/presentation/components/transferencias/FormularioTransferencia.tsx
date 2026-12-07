/**
 * Formulario de transferencia (crear y editar): origen → destino, observaciones y productos con su lote.
 *
 * - Productos: escáner / ID / SKU + Enter agrega directo (el lote que vence primero); por nombre, se elige de la lista
 *   y, si el producto tiene varios lotes con stock en el origen, el lote.
 * - La cantidad no puede superar lo disponible del lote en el origen (el servidor lo vuelve a validar).
 * - En "editar" el origen queda fijo (los lotes dependen de él).
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { cn } from '@/lib/utils';
import { BentoCard, CountPill, Field } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Link, useForm } from '@inertiajs/react';
import axios from 'axios';
import { AlertTriangle, ArrowRight, ArrowRightLeft, CalendarClock, Loader2, PackageOpen, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';

export interface AlmacenOpcion {
    id: number;
    nombre: string;
    direccion?: string | null;
    ubicacion_fisica?: string | null;
    requiere_transporte_externo?: boolean | null;
}

export interface DetalleForm {
    key: string;
    producto_id: number;
    nombre: string;
    sku?: string | null;
    codigo?: string | null;
    unidad?: string | null;
    lote: string | null;
    fecha_vencimiento: string | null;
    cantidad: number;
    /** Disponible del lote en el almacén origen */
    disponible_lote: number;
    /** Disponible del producto por almacén (para mostrar cómo queda el destino) */
    stock_por_almacen: Record<string, number>;
}

interface StockApi {
    almacen_id: number | string;
    lote: string | null;
    fecha_vencimiento: string | null;
    cantidad_disponible: number | string;
}
interface ProductoApi {
    id: number;
    nombre: string;
    sku?: string | null;
    codigos_barras?: string[];
    unidad?: { nombre?: string } | null;
    unidad_medida_nombre?: string | null;
    stock?: StockApi[];
    stock_por_almacen?: Record<string, number>;
}
interface LoteOrigen {
    id: string;
    lote: string | null;
    fecha_vencimiento: string | null;
    cantidad_disponible: number;
}

interface Props {
    modo: 'crear' | 'editar';
    almacenes: AlmacenOpcion[];
    /** URL a la que se envía (POST al crear, PUT al editar) */
    accion: string;
    inicial?: {
        almacen_origen_id: string;
        almacen_destino_id: string;
        observaciones: string;
        detalles: DetalleForm[];
    };
    /** Texto del botón principal */
    textoGuardar: string;
    /** Aviso junto al botón (qué pasa con el stock al guardar) */
    avisoGuardar?: string;
    cancelarHref: string;
}

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const num = (v: unknown) => parseFloat(String(v ?? 0)) || 0;
const cant = (n: number) => n.toLocaleString('es-BO', { maximumFractionDigits: 2 });
const nuevaKey = () => Math.random().toString(36).slice(2);
const fechaCorta = (f: string | null) => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '');
const vencido = (f: string | null) => !!f && String(f).slice(0, 10) < new Date().toISOString().slice(0, 10);

export default function FormularioTransferencia({ modo, almacenes, accion, inicial, textoGuardar, avisoGuardar, cancelarHref }: Props) {
    const { data, setData, transform, post, put, processing, errors } = useForm({
        almacen_origen_id: inicial?.almacen_origen_id ?? '',
        almacen_destino_id: inicial?.almacen_destino_id ?? '',
        observaciones: inicial?.observaciones ?? '',
        detalles: inicial?.detalles ?? ([] as DetalleForm[]),
    });

    const [termino, setTermino] = useState('');
    const [resultados, setResultados] = useState<ProductoApi[]>([]);
    const [buscando, setBuscando] = useState(false);
    const [abierto, setAbierto] = useState(false);
    const ultimaBusquedaRef = useRef('');
    const cajaRef = useRef<HTMLDivElement>(null);
    const buscadorRef = useRef<HTMLInputElement>(null);

    const origen = almacenes.find((a) => String(a.id) === String(data.almacen_origen_id));
    const destino = almacenes.find((a) => String(a.id) === String(data.almacen_destino_id));

    // Lotes del producto en el origen con stock, agrupados por número de lote (varios registros "sin lote" en
    // distintos sectores son uno solo: al enviar se descuenta de todos). Los que vencen antes primero
    const lotesOrigen = (p: ProductoApi): LoteOrigen[] => {
        const grupos = new Map<string, LoteOrigen>();
        for (const s of p.stock ?? []) {
            if (String(s.almacen_id) !== String(data.almacen_origen_id) || num(s.cantidad_disponible) <= 0) continue;
            const clave = s.lote || '';
            const g = grupos.get(clave) ?? { id: clave || 'sin-lote', lote: s.lote || null, fecha_vencimiento: s.fecha_vencimiento ?? null, cantidad_disponible: 0 };
            g.cantidad_disponible += num(s.cantidad_disponible);
            if (s.fecha_vencimiento && (!g.fecha_vencimiento || String(s.fecha_vencimiento) < String(g.fecha_vencimiento))) g.fecha_vencimiento = s.fecha_vencimiento;
            grupos.set(clave, g);
        }
        return [...grupos.values()].sort((a, b) => String(a.fecha_vencimiento ?? '9999').localeCompare(String(b.fecha_vencimiento ?? '9999')));
    };
    const yaAgregado = (productoId: number, lote: string | null) => data.detalles.some((d) => d.producto_id === productoId && (d.lote || null) === (lote || null));

    const terminoValido = (t: string) => t.trim().length >= 2 || /^\d+$/.test(t.trim());

    const buscar = async (t: string): Promise<ProductoApi[]> => {
        const q = t.trim();
        ultimaBusquedaRef.current = q;
        if (!terminoValido(q) || !data.almacen_origen_id) {
            setResultados([]);
            return [];
        }
        setBuscando(true);
        try {
            const { data: r } = await axios.get('/api/productos/buscar', { params: { q, almacen_id: data.almacen_origen_id, tipo: 'compra', limite: 20 } });
            if (ultimaBusquedaRef.current !== q) return [];
            const lista: ProductoApi[] = r?.success ? (r.data ?? []) : [];
            // Primero los que tienen stock en el origen
            const ordenada = [...lista].sort((a, b) => Number(lotesOrigen(b).length > 0) - Number(lotesOrigen(a).length > 0));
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
    }, [termino, data.almacen_origen_id]);

    useEffect(() => {
        const cerrar = (e: MouseEvent) => {
            if (cajaRef.current && !cajaRef.current.contains(e.target as Node)) setAbierto(false);
        };
        document.addEventListener('mousedown', cerrar);
        return () => document.removeEventListener('mousedown', cerrar);
    }, []);

    const agregar = (p: ProductoApi, lote: LoteOrigen) => {
        if (yaAgregado(p.id, lote.lote)) {
            toast.error(`${p.nombre}${lote.lote ? ` (lote ${lote.lote})` : ''} ya está en la lista`);
            return;
        }
        // Disponible por almacén: el de la búsqueda; si no viene, se suma de los registros de stock
        const porAlmacen: Record<string, number> = { ...(p.stock_por_almacen ?? {}) };
        if (!p.stock_por_almacen) {
            for (const s of p.stock ?? []) porAlmacen[String(s.almacen_id)] = (porAlmacen[String(s.almacen_id)] ?? 0) + num(s.cantidad_disponible);
        }
        const nuevo: DetalleForm = {
            key: nuevaKey(),
            producto_id: p.id,
            nombre: p.nombre,
            sku: p.sku,
            codigo: p.codigos_barras?.[0] ?? null,
            unidad: p.unidad?.nombre ?? p.unidad_medida_nombre ?? null,
            lote: lote.lote,
            fecha_vencimiento: lote.fecha_vencimiento ? String(lote.fecha_vencimiento).slice(0, 10) : null,
            cantidad: 0,
            disponible_lote: lote.cantidad_disponible,
            stock_por_almacen: porAlmacen,
        };
        setData('detalles', [...data.detalles, nuevo]);
        setTermino('');
        setResultados([]);
        setAbierto(false);
        // Foco en la cantidad del recién agregado
        setTimeout(() => document.getElementById(`cant-${nuevo.key}`)?.focus(), 0);
    };

    // Enter (o escáner): busca ya y agrega el exacto (ID, luego SKU, luego código de barras); con varios lotes, el que vence primero
    const confirmarBusqueda = async () => {
        const t = termino.trim();
        if (!terminoValido(t) || !data.almacen_origen_id) return;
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
        const lotes = lotesOrigen(exacto);
        if (lotes.length === 0) {
            toast.error(`#${exacto.id} ${exacto.nombre} no tiene stock en ${origen?.nombre ?? 'el origen'}`);
            setAbierto(true);
            return;
        }
        const lote = lotes.find((l) => !yaAgregado(exacto.id, l.lote)) ?? lotes[0];
        agregar(exacto, lote);
        if (lotes.length > 1) toast(`${exacto.nombre} tiene ${lotes.length} lotes: se agregó ${lote.lote ? `el lote ${lote.lote}` : 'el sin lote'}`);
    };

    const cambiarCantidad = (key: string, valor: string) => {
        const n = Math.max(0, Math.floor(Number(valor) || 0));
        setData(
            'detalles',
            data.detalles.map((d) => (d.key === key ? { ...d, cantidad: n } : d)),
        );
    };

    const quitar = (key: string) =>
        setData(
            'detalles',
            data.detalles.filter((d) => d.key !== key),
        );

    // Cambiar el origen invalida los lotes elegidos
    const cambiarOrigen = (valor: string) => {
        if (data.detalles.length > 0) toast('Se quitaron los productos: los lotes dependen del almacén origen');
        setData((prev) => ({
            ...prev,
            almacen_origen_id: valor,
            almacen_destino_id: prev.almacen_destino_id === valor ? '' : prev.almacen_destino_id,
            detalles: [],
        }));
        setTimeout(() => buscadorRef.current?.focus(), 0);
    };

    const excede = (d: DetalleForm) => d.cantidad > d.disponible_lote + 0.000001;
    const conExceso = data.detalles.filter(excede);
    const sinCantidad = data.detalles.filter((d) => d.cantidad <= 0);
    const totalUnidades = data.detalles.reduce((t, d) => t + d.cantidad, 0);
    const requiereTransporte =
        !!origen &&
        !!destino &&
        (!!origen.requiere_transporte_externo ||
            !!destino.requiere_transporte_externo ||
            (!!origen.ubicacion_fisica && !!destino.ubicacion_fisica && origen.ubicacion_fisica !== destino.ubicacion_fisica));

    const puedeGuardar = !!data.almacen_origen_id && !!data.almacen_destino_id && data.detalles.length > 0 && conExceso.length === 0 && sinCantidad.length === 0;

    const enviar = (e: FormEvent) => {
        e.preventDefault();
        if (!puedeGuardar) {
            if (sinCantidad.length) toast.error('Escribe la cantidad de todos los productos (o quita los que no vas a transferir)');
            else if (conExceso.length) toast.error(`La cantidad supera lo disponible: ${conExceso.map((d) => d.nombre).join(', ')}`);
            return;
        }
        transform((d) => ({
            ...d,
            detalles: d.detalles.map((x) => ({ producto_id: x.producto_id, cantidad: x.cantidad, lote: x.lote || null, fecha_vencimiento: x.fecha_vencimiento || null })),
        }));
        const opciones = {
            preserveScroll: true,
            onError: (errs: Record<string, string>) => toast.error(errs.error ?? Object.values(errs)[0] ?? 'Revisa los datos'),
        };
        if (modo === 'crear') post(accion, opciones);
        else put(accion, opciones);
    };

    const errorDetalle = Object.entries(errors).find(([k]) => k.startsWith('detalles'))?.[1];

    return (
        <form
            onSubmit={enviar}
            onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault();
            }}
            className={cn('space-y-3', data.detalles.length > 0 && 'pb-24')}
        >
            <BentoCard title="Ruta" icon={ArrowRightLeft} bodyClassName="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,1.3fr)]">
                <Field
                    label="Almacén origen"
                    htmlFor="almacen_origen_id"
                    required
                    error={errors.almacen_origen_id}
                    hint={modo === 'editar' ? 'Fijo: los lotes elegidos dependen de él' : origen?.ubicacion_fisica ? origen.ubicacion_fisica : undefined}
                >
                    <select
                        id="almacen_origen_id"
                        value={data.almacen_origen_id}
                        onChange={(e) => cambiarOrigen(e.target.value)}
                        disabled={modo === 'editar'}
                        className={inputDenso}
                    >
                        <option value="">Selecciona el origen</option>
                        {almacenes.map((a) => (
                            <option key={a.id} value={a.id}>
                                {a.nombre}
                            </option>
                        ))}
                    </select>
                </Field>
                <ArrowRight className="mt-8 hidden h-4 w-4 text-muted-foreground md:block" aria-hidden />
                <Field label="Almacén destino" htmlFor="almacen_destino_id" required error={errors.almacen_destino_id} hint={destino?.ubicacion_fisica ?? undefined}>
                    <select id="almacen_destino_id" value={data.almacen_destino_id} onChange={(e) => setData('almacen_destino_id', e.target.value)} className={inputDenso}>
                        <option value="">Selecciona el destino</option>
                        {almacenes
                            .filter((a) => String(a.id) !== String(data.almacen_origen_id))
                            .map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                    </select>
                </Field>
                <Field
                    label="Observaciones"
                    htmlFor="observaciones"
                    error={errors.observaciones}
                    hint={requiereTransporte ? 'Almacenes en distinta ubicación: requiere transporte' : undefined}
                >
                    <input
                        id="observaciones"
                        type="text"
                        value={data.observaciones}
                        onChange={(e) => setData('observaciones', e.target.value)}
                        maxLength={500}
                        placeholder="Opcional"
                        className={inputDenso}
                    />
                </Field>
            </BentoCard>

            <BentoCard
                title="Productos"
                description={origen ? `Con stock en ${origen.nombre}` : 'Primero elige el almacén origen'}
                aside={data.detalles.length > 0 ? <CountPill>{data.detalles.length}</CountPill> : undefined}
                bodyClassName="p-0"
            >
                {/* Buscador */}
                <div ref={cajaRef} className="relative z-20 border-b px-3 py-2.5">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            ref={buscadorRef}
                            type="search"
                            value={termino}
                            disabled={!data.almacen_origen_id}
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
                            placeholder={data.almacen_origen_id ? 'ID, SKU o código + Enter para agregar directo · o escribe el nombre y elige' : 'Primero elige el almacén origen'}
                            className={cn(inputDenso, 'w-full pl-8')}
                            aria-label="Buscar producto"
                        />
                        {buscando && <Loader2 className="absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />}
                    </div>

                    {abierto && terminoValido(termino) && (resultados.length > 0 || !buscando) && (
                        <div className="absolute inset-x-3 top-full mt-1 max-h-80 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-lg">
                            {resultados.length === 0 ? (
                                <div className="p-3 text-center text-xs text-muted-foreground">Sin resultados</div>
                            ) : (
                                resultados.map((p, i) => {
                                    const lotes = lotesOrigen(p);
                                    const disponible = lotes.reduce((t, l) => t + l.cantidad_disponible, 0);
                                    const sinStock = lotes.length === 0;
                                    return (
                                        <div key={p.id} className="border-b last:border-b-0">
                                            <button
                                                type="button"
                                                disabled={sinStock}
                                                onClick={() => agregar(p, lotes.find((l) => !yaAgregado(p.id, l.lote)) ?? lotes[0])}
                                                title={sinStock ? 'Sin stock en el origen' : lotes.length > 1 ? 'Agregar el lote que vence primero (o elige uno abajo)' : 'Agregar'}
                                                className={cn(
                                                    'flex w-full items-center justify-between gap-3 px-3 py-2 text-left',
                                                    sinStock ? 'cursor-not-allowed opacity-50' : 'hover:bg-muted',
                                                    i === 0 && !sinStock && 'bg-muted/50',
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
                                                        {sinStock ? 'Sin stock' : cant(disponible)}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {lotes.length > 1 ? `${lotes.length} lotes` : (p.unidad?.nombre ?? p.unidad_medida_nombre ?? '')}
                                                    </div>
                                                </div>
                                            </button>
                                            {lotes.length > 1 && (
                                                <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                                                    {lotes.map((l) => {
                                                        const agregado = yaAgregado(p.id, l.lote);
                                                        return (
                                                            <button
                                                                key={l.id}
                                                                type="button"
                                                                disabled={agregado}
                                                                onClick={() => agregar(p, l)}
                                                                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-muted disabled:opacity-50"
                                                            >
                                                                <span className="font-mono">{l.lote ?? 'Sin lote'}</span>
                                                                {l.fecha_vencimiento && (
                                                                    <span className={cn('text-muted-foreground', vencido(l.fecha_vencimiento) && 'text-red-600 dark:text-red-400')}>
                                                                        · {vencido(l.fecha_vencimiento) ? 'venció' : 'vence'} {fechaCorta(l.fecha_vencimiento)}
                                                                    </span>
                                                                )}
                                                                <span className="font-mono font-semibold tabular-nums">· {cant(l.cantidad_disponible)}</span>
                                                                {agregado && <span className="text-muted-foreground">· agregado</span>}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}
                </div>

                {data.detalles.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                        <PackageOpen className="h-8 w-8 text-muted-foreground/60" />
                        <p className="text-sm font-medium">Aún no agregaste productos</p>
                        <p className="max-w-md text-xs text-muted-foreground">Escanea o escribe el código y presiona Enter, o busca por nombre y elige el producto y su lote.</p>
                        {errorDetalle && <p className="text-xs text-red-600 dark:text-red-400">{errorDetalle}</p>}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="min-w-full border-collapse text-[13px]">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Producto</th>
                                    <th className={th}>Lote</th>
                                    <th className={cn(th, 'text-right')} title="Disponible del lote en el origen → lo que queda">
                                        {origen?.nombre ?? 'Origen'}
                                    </th>
                                    <th className={cn(th, 'text-right')}>Cantidad</th>
                                    <th className={cn(th, 'text-right')} title="Disponible del producto en el destino → cómo queda">
                                        {destino?.nombre ?? 'Destino'}
                                    </th>
                                    <th className={cn(th, 'w-10')} />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {data.detalles.map((d) => {
                                    const mucho = excede(d);
                                    const enDestino = data.almacen_destino_id ? num(d.stock_por_almacen?.[String(data.almacen_destino_id)]) : null;
                                    return (
                                        <tr key={d.key} className="hover:bg-muted/30">
                                            <td className="px-3 py-1.5">
                                                <div className="font-medium">{d.nombre}</div>
                                                <div className="font-mono text-[11px] text-muted-foreground">
                                                    #{d.producto_id}
                                                    {(d.codigo || d.sku) && ` · ${d.codigo || d.sku}`}
                                                </div>
                                            </td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">
                                                {d.lote ? <span className="font-mono text-xs">{d.lote}</span> : <span className="text-xs text-muted-foreground">Sin lote</span>}
                                                {d.fecha_vencimiento && (
                                                    <div
                                                        className={cn(
                                                            'flex items-center gap-1 text-[11px] text-muted-foreground',
                                                            vencido(d.fecha_vencimiento) && 'font-medium text-red-600 dark:text-red-400',
                                                        )}
                                                    >
                                                        <CalendarClock className="h-3 w-3" />
                                                        {vencido(d.fecha_vencimiento) ? 'Venció' : 'Vence'} {fechaCorta(d.fecha_vencimiento)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                <div className="font-mono tabular-nums">
                                                    <span className="font-semibold">{cant(d.disponible_lote)}</span>
                                                    {d.cantidad > 0 && (
                                                        <span className={cn('ml-1', mucho ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
                                                            → {cant(d.disponible_lote - d.cantidad)}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">{d.unidad}</div>
                                            </td>
                                            <td className="px-3 py-1.5 text-right">
                                                <input
                                                    id={`cant-${d.key}`}
                                                    type="number"
                                                    min={1}
                                                    step={1}
                                                    max={Math.floor(d.disponible_lote) || undefined}
                                                    inputMode="numeric"
                                                    value={d.cantidad || ''}
                                                    onChange={(e) => cambiarCantidad(d.key, e.target.value)}
                                                    onFocus={(e) => e.target.select()}
                                                    placeholder="0"
                                                    className={cn(inputDenso, 'w-24 text-right font-mono tabular-nums', mucho && 'border-red-500')}
                                                    aria-label={`Cantidad de ${d.nombre}`}
                                                    aria-invalid={mucho}
                                                />
                                                {mucho && (
                                                    <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                                                        <AlertTriangle className="h-3 w-3" /> Máx. {cant(Math.floor(d.disponible_lote))}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                {enDestino === null ? (
                                                    <span className="text-xs text-muted-foreground">—</span>
                                                ) : (
                                                    <div className="font-mono tabular-nums">
                                                        <span className="text-muted-foreground">{cant(enDestino)}</span>
                                                        {d.cantidad > 0 && <span className="ml-1 font-semibold text-emerald-600 dark:text-emerald-400">→ {cant(enDestino + d.cantidad)}</span>}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-2 py-1.5 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => quitar(d.key)}
                                                    title="Quitar"
                                                    aria-label={`Quitar ${d.nombre}`}
                                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        {errorDetalle && <p className="border-t px-3 py-2 text-xs text-red-600 dark:text-red-400">{errorDetalle}</p>}
                    </div>
                )}
            </BentoCard>

            {/* Barra fija de acciones (la ventana es la que hace scroll, no el main) */}
            <div
                className={cn(
                    'z-40 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/95 px-3 py-2 backdrop-blur',
                    data.detalles.length > 0 ? 'fixed inset-x-0 bottom-3 mx-auto w-[min(56rem,calc(100%-1.5rem))] shadow-lg' : 'shadow-xs',
                )}
            >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                        <span className="font-mono font-semibold text-foreground tabular-nums">{data.detalles.length}</span> producto{data.detalles.length !== 1 ? 's' : ''}
                    </span>
                    <span>
                        <span className="font-mono font-semibold text-foreground tabular-nums">{cant(totalUnidades)}</span> unidades
                    </span>
                    {conExceso.length > 0 ? (
                        <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                            <AlertTriangle className="h-3.5 w-3.5" /> {conExceso.length} supera{conExceso.length !== 1 ? 'n' : ''} lo disponible
                        </span>
                    ) : sinCantidad.length > 0 && data.detalles.length > 0 ? (
                        <span>{sinCantidad.length} sin cantidad</span>
                    ) : (
                        avisoGuardar && <span>{avisoGuardar}</span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <Button asChild type="button" variant="ghost" size="sm" className="h-8">
                        <Link href={cancelarHref}>Cancelar</Link>
                    </Button>
                    <Button type="submit" size="sm" className="h-8 gap-1.5" disabled={processing || !puedeGuardar}>
                        {processing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRightLeft className="h-3.5 w-3.5" />}
                        {processing ? 'Guardando…' : textoGuardar}
                    </Button>
                </div>
            </div>
        </form>
    );
}
