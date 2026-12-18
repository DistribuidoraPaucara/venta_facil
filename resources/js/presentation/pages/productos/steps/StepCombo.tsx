/**
 * Pestaña "Combo" del formulario de productos: componentes del combo y grupo opcional.
 * Los productos obligatorios siempre van en el combo; los opcionales forman un grupo del que el cliente
 * elige "cantidad a llevar" productos a un precio fijo por ítem.
 */
import type { ComboGrupoFormData, ComboItemFormData } from '@/domain/entities/productos';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, CountPill, Field, StatTile, denseInput } from '@/presentation/components/bento/bento-ui';
import InputError from '@/presentation/components/input-error';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import axios from 'axios';
import { AlertTriangle, Layers, Loader2, Package, Search, Trash2, TrendingUp, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

type ComboItemForm = ComboItemFormData;
type ComboGrupoForm = ComboGrupoFormData;

interface PrecioBuscado {
    tipo_precio_id: number;
    precio: number;
    unidad_medida_id?: number | null;
}

interface ProductoBuscado {
    id: number;
    nombre: string;
    sku?: string;
    es_combo?: boolean;
    activo?: boolean;
    precio_venta?: number;
    tipo_precio_id_recomendado?: number | null;
    precios?: PrecioBuscado[];
    cantidad_disponible?: number;
}

interface StepComboProps {
    items: ComboItemForm[];
    setItems: (items: ComboItemForm[]) => void;
    grupo: ComboGrupoForm;
    setGrupo: (grupo: ComboGrupoForm) => void;
    tiposPrecio: Array<{ id: number; nombre: string }>;
    productoId?: number;
    /** El combo ya existe en la BD con componentes: la capacidad se calcula sobre lo guardado */
    comboGuardado?: boolean;
    error?: string;
}

const num = (v: number | string | null | undefined) => {
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
    return Number.isFinite(n) ? n : 0;
};
const bs = (v: number) => `Bs ${v.toFixed(2)}`;

export default function StepCombo({ items, setItems, grupo, setGrupo, tiposPrecio, productoId, comboGuardado = false, error }: StepComboProps) {
    const [query, setQuery] = useState('');
    const [resultados, setResultados] = useState<ProductoBuscado[]>([]);
    const [buscando, setBuscando] = useState(false);
    const [abierto, setAbierto] = useState(false);
    // Precios de cada producto (para cambiar el precio unitario al elegir otro tipo de precio)
    const [preciosPorProducto, setPreciosPorProducto] = useState<Record<number, PrecioBuscado[]>>({});
    const contenedorRef = useRef<HTMLDivElement>(null);

    // Búsqueda con espera corta mientras se escribe (catálogo completo: también productos sin stock)
    useEffect(() => {
        const q = query.trim();
        if (q.length < 2) {
            setResultados([]);
            return;
        }
        let cancelado = false;
        const t = setTimeout(async () => {
            setBuscando(true);
            try {
                const res = await axios.get('/api/productos/buscar', { params: { q, todos: 1, limite: 15 } });
                const lista: ProductoBuscado[] = Array.isArray(res.data?.data) ? res.data.data : [];
                if (!cancelado) {
                    setResultados(lista.filter((p) => !p.es_combo && p.id !== productoId));
                    setAbierto(true);
                }
            } catch {
                if (!cancelado) setResultados([]);
            } finally {
                if (!cancelado) setBuscando(false);
            }
        }, 300);
        return () => {
            cancelado = true;
            clearTimeout(t);
        };
    }, [query, productoId]);

    // Cerrar resultados al hacer clic fuera
    useEffect(() => {
        const cerrar = (e: MouseEvent) => {
            if (contenedorRef.current && !contenedorRef.current.contains(e.target as Node)) setAbierto(false);
        };
        document.addEventListener('mousedown', cerrar);
        return () => document.removeEventListener('mousedown', cerrar);
    }, []);

    const yaAgregado = (id: number) => items.some((i) => i.producto_id === id);

    const agregar = (p: ProductoBuscado) => {
        if (yaAgregado(p.id)) return;
        const precios = (p.precios ?? []).filter((pr) => !pr.unidad_medida_id);
        setPreciosPorProducto((prev) => ({ ...prev, [p.id]: precios }));
        const tipoId = p.tipo_precio_id_recomendado ?? null;
        const precioTipo = tipoId ? precios.find((pr) => pr.tipo_precio_id === tipoId)?.precio : undefined;
        setItems([
            ...items,
            {
                producto_id: p.id,
                producto_nombre: p.nombre,
                producto_sku: p.sku,
                cantidad: 1,
                precio_unitario: num(precioTipo ?? p.precio_venta),
                tipo_precio_id: tipoId,
                es_obligatorio: true,
            },
        ]);
        setQuery('');
        setResultados([]);
        setAbierto(false);
    };

    const actualizar = (id: number, cambios: Partial<ComboItemForm>) => {
        setItems(items.map((i) => (i.producto_id === id ? { ...i, ...cambios } : i)));
    };

    const cambiarTipoPrecio = (item: ComboItemForm, tipoId: number | null) => {
        const precio = tipoId ? preciosPorProducto[item.producto_id]?.find((pr) => pr.tipo_precio_id === tipoId)?.precio : undefined;
        actualizar(item.producto_id, { tipo_precio_id: tipoId, ...(precio !== undefined ? { precio_unitario: num(precio) } : {}) });
    };

    const quitar = (id: number) => setItems(items.filter((i) => i.producto_id !== id));

    const opcionales = items.filter((i) => !i.es_obligatorio);
    const totales = useMemo(() => {
        const obligatorios = items.filter((i) => i.es_obligatorio).reduce((s, i) => s + num(i.cantidad) * num(i.precio_unitario), 0);
        const grupoTotal = opcionales.length > 0 ? num(grupo.cantidad_a_llevar) * num(grupo.precio_grupo) : 0;
        return { obligatorios, grupoTotal, total: obligatorios + grupoTotal };
    }, [items, opcionales.length, grupo]);

    return (
        <BentoGrid>
            <BentoCard
                accent="rose"
                icon={Package}
                title="Componentes del combo"
                description="Productos que se descuentan del stock al vender el combo."
                aside={<CountPill>{items.length}</CountPill>}
                bodyClassName="space-y-3"
            >
                {/* Buscador */}
                <div ref={contenedorRef} className="relative">
                    <Search className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onFocus={() => resultados.length > 0 && setAbierto(true)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault(); // no enviar el formulario del producto
                                const primero = resultados.find((r) => !yaAgregado(r.id));
                                if (primero) agregar(primero);
                            }
                            if (e.key === 'Escape') setAbierto(false);
                        }}
                        placeholder="Buscar producto por nombre, SKU o código…"
                        className={cn(denseInput, 'pr-8 pl-8')}
                    />
                    {buscando ? (
                        <Loader2 className="absolute top-2 right-2.5 h-4 w-4 animate-spin text-muted-foreground" />
                    ) : (
                        query && (
                            <button type="button" onClick={() => setQuery('')} className="absolute top-2 right-2.5 text-muted-foreground hover:text-foreground">
                                <X className="h-4 w-4" />
                            </button>
                        )
                    )}
                    {abierto && query.trim().length >= 2 && !buscando && (
                        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border bg-popover shadow-md">
                            {resultados.length === 0 ? (
                                <p className="px-3 py-2 text-xs text-muted-foreground">Sin resultados (los combos no pueden ser componentes).</p>
                            ) : (
                                resultados.map((p) => {
                                    const agregado = yaAgregado(p.id);
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            disabled={agregado}
                                            onClick={() => agregar(p)}
                                            className="flex w-full items-center justify-between gap-3 border-b px-3 py-1.5 text-left text-sm last:border-b-0 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate font-medium">{p.nombre}</span>
                                                <span className="block font-mono text-[11px] text-muted-foreground">
                                                    {p.sku || `ID ${p.id}`}
                                                    {p.cantidad_disponible !== undefined && ` · stock ${p.cantidad_disponible}`}
                                                </span>
                                            </span>
                                            <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                                                {agregado ? 'Agregado' : bs(num(p.precio_venta))}
                                            </span>
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    )}
                </div>

                <InputError message={error} className="text-xs" />

                {/* Tabla de componentes */}
                {items.length === 0 ? (
                    <div className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                        Busca y agrega los productos que forman este combo.
                    </div>
                ) : (
                    <div className="overflow-x-auto rounded-md border">
                        <table className="w-full text-sm">
                            <thead className="bg-muted/50 text-xs text-muted-foreground">
                                <tr>
                                    <th className="px-3 py-2 text-left font-medium">Producto</th>
                                    <th className="w-24 px-2 py-2 text-right font-medium">Cantidad</th>
                                    <th className="w-40 px-2 py-2 text-left font-medium">Tipo de precio</th>
                                    <th className="w-28 px-2 py-2 text-right font-medium">Precio unit.</th>
                                    <th className="w-28 px-2 py-2 text-right font-medium">Subtotal</th>
                                    <th className="w-32 px-2 py-2 text-center font-medium">Tipo</th>
                                    <th className="w-10 px-2 py-2" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {items.map((item) => {
                                    const subtotal = num(item.cantidad) * num(item.precio_unitario);
                                    return (
                                        <tr key={item.producto_id} className={cn(!item.es_obligatorio && 'bg-blue-500/5')}>
                                            <td className="px-3 py-1.5">
                                                <div className="font-medium">{item.producto_nombre ?? `Producto #${item.producto_id}`}</div>
                                                {item.producto_sku && <div className="font-mono text-[11px] text-muted-foreground">{item.producto_sku}</div>}
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={item.cantidad}
                                                    onChange={(e) => actualizar(item.producto_id, { cantidad: e.target.value })}
                                                    className={cn(denseInput, 'text-right tabular-nums', num(item.cantidad) <= 0 && 'border-red-500')}
                                                />
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <select
                                                    value={item.tipo_precio_id ?? ''}
                                                    onChange={(e) => cambiarTipoPrecio(item, e.target.value ? Number(e.target.value) : null)}
                                                    className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm dark:bg-input/30"
                                                >
                                                    <option value="">Sin especificar</option>
                                                    {tiposPrecio.map((t) => (
                                                        <option key={t.id} value={t.id}>
                                                            {t.nombre}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={item.precio_unitario}
                                                    onChange={(e) => actualizar(item.producto_id, { precio_unitario: e.target.value })}
                                                    className={cn(denseInput, 'text-right tabular-nums')}
                                                />
                                            </td>
                                            <td
                                                className={cn(
                                                    'px-2 py-1.5 text-right font-mono tabular-nums',
                                                    item.es_obligatorio ? 'font-medium' : 'text-muted-foreground line-through',
                                                )}
                                                title={item.es_obligatorio ? undefined : 'Los opcionales se cobran con el precio del grupo'}
                                            >
                                                {bs(subtotal)}
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <select
                                                    value={item.es_obligatorio ? '1' : '0'}
                                                    onChange={(e) => actualizar(item.producto_id, { es_obligatorio: e.target.value === '1' })}
                                                    className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm dark:bg-input/30"
                                                >
                                                    <option value="1">Obligatorio</option>
                                                    <option value="0">Opcional</option>
                                                </select>
                                            </td>
                                            <td className="px-2 py-1.5 text-center">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-8 w-8 text-red-600 hover:text-red-700 dark:text-red-400"
                                                    onClick={() => quitar(item.producto_id)}
                                                    title="Quitar del combo"
                                                >
                                                    <Trash2 className="h-4 w-4" />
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

            {opcionales.length > 0 && (
                <BentoCard
                    accent="blue"
                    icon={Layers}
                    title="Grupo opcional"
                    description="El cliente elige entre los productos opcionales; cada uno se cobra al precio por ítem."
                    aside={<CountPill>{opcionales.length}</CountPill>}
                    className="md:col-span-6"
                    bodyClassName="space-y-3"
                >
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Cantidad a llevar" htmlFor="combo_cantidad_a_llevar" required hint="Cuántos productos del grupo incluye el combo.">
                            <Input
                                id="combo_cantidad_a_llevar"
                                type="number"
                                min="1"
                                step="1"
                                value={grupo.cantidad_a_llevar}
                                onChange={(e) => setGrupo({ ...grupo, cantidad_a_llevar: e.target.value })}
                                className={denseInput}
                            />
                        </Field>
                        <Field label="Precio por ítem" htmlFor="combo_precio_grupo" hint="Precio fijo de cada producto elegido del grupo.">
                            <Input
                                id="combo_precio_grupo"
                                type="number"
                                min="0"
                                step="0.01"
                                value={grupo.precio_grupo}
                                onChange={(e) => setGrupo({ ...grupo, precio_grupo: e.target.value })}
                                className={denseInput}
                            />
                        </Field>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {opcionales.map((o) => (
                            <span key={o.producto_id} className="rounded-md border bg-muted/50 px-2 py-0.5 text-xs">
                                {o.producto_nombre}
                            </span>
                        ))}
                    </div>
                </BentoCard>
            )}

            {items.length > 0 && (
                <>
                    <StatTile label="Obligatorios" value={bs(totales.obligatorios)} hint="Suma de cantidad × precio" />
                    <StatTile
                        label="Grupo opcional"
                        value={bs(totales.grupoTotal)}
                        hint={opcionales.length > 0 ? `${num(grupo.cantidad_a_llevar)} × ${bs(num(grupo.precio_grupo))}` : 'Sin productos opcionales'}
                    />
                    <StatTile
                        accent="emerald"
                        label="Valor de referencia"
                        value={bs(totales.total)}
                        hint="El precio de venta del combo se define en la pestaña Precios."
                    />
                </>
            )}

            {items.length > 0 &&
                (productoId && comboGuardado ? (
                    <CapacidadCompacta comboId={productoId} />
                ) : (
                    <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground md:col-span-6">
                        Guarda el producto para ver cuántos combos se pueden armar con el stock actual.
                    </p>
                ))}
        </BentoGrid>
    );
}

interface DetalleCapacidad {
    producto_id: number;
    producto_nombre: string;
    cantidad_requerida: number;
    stock_disponible: number;
    combos_posibles: number;
    es_obligatorio: boolean;
    es_cuello_botella: boolean;
}

/** Capacidad del combo guardado en una franja: total + un chip por producto obligatorio (el que limita, en ámbar). */
function CapacidadCompacta({ comboId }: { comboId: number }) {
    const [datos, setDatos] = useState<{ capacidad_total: number; detalles: DetalleCapacidad[] } | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        let cancelado = false;
        setError(false);
        axios
            .get(`/api/combos/${comboId}/capacidad-detalles`)
            .then((res) => !cancelado && setDatos(res.data))
            .catch(() => !cancelado && setError(true));
        return () => {
            cancelado = true;
        };
    }, [comboId]);

    if (error) {
        return <p className="text-xs text-red-600 md:col-span-6 dark:text-red-400">No se pudo calcular la capacidad del combo.</p>;
    }

    const obligatorios = (datos?.detalles ?? []).filter((d) => d.es_obligatorio);

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-card px-3 py-2 text-xs md:col-span-6" title="Calculada con los componentes guardados">
            <span className="flex items-center gap-1.5 text-muted-foreground">
                <TrendingUp className="h-3.5 w-3.5" />
                Capacidad
            </span>
            {datos ? (
                <>
                    <span className="font-mono text-sm font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                        {datos.capacidad_total} <span className="font-sans text-xs font-normal text-muted-foreground">combos</span>
                    </span>
                    <span className="h-4 w-px bg-border" />
                    {obligatorios.map((d) => (
                        <span
                            key={d.producto_id}
                            className={cn(
                                'flex items-center gap-1 rounded-md border px-1.5 py-0.5',
                                d.es_cuello_botella && 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
                            )}
                            title={`Requiere ${d.cantidad_requerida} · stock ${d.stock_disponible}${d.es_cuello_botella ? ' · limita la capacidad' : ''}`}
                        >
                            {d.es_cuello_botella && <AlertTriangle className="h-3 w-3" />}
                            {d.producto_nombre}
                            <span className="font-mono tabular-nums opacity-80">
                                {d.stock_disponible}/{d.cantidad_requerida} = {d.combos_posibles}
                            </span>
                        </span>
                    ))}
                    <span className="ml-auto text-[11px] text-muted-foreground">Según lo guardado</span>
                </>
            ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            )}
        </div>
    );
}
