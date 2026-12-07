/**
 * Productos con stock bajo: lotes (por almacén) con cantidad en o por debajo del mínimo del producto.
 * Mismo criterio que el indicador "Stock bajo" del dashboard (InventarioController::consultaStockBajo).
 * Filtros en el servidor (búsqueda y almacén); el estado y el orden por urgencia se calculan aquí.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { Head, Link, router, usePage } from '@inertiajs/react';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { useState, type FormEvent } from 'react';
import { AlertCircle, AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, Loader2, Minus, PackageX, Search, ShoppingCart, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';

interface ProductoStockBajo {
    id: number;
    producto: {
        id: number;
        nombre: string;
        sku?: string | null;
        marca?: string | null;
        unidad?: string | null;
        categoria: { nombre: string };
    };
    almacen: { id: number; nombre: string };
    lote?: string | null;
    stock_minimo: number;
    stock_actual: number;
    fecha_vencimiento?: string | null;
}

interface PageProps extends InertiaPageProps {
    productos: ProductoStockBajo[];
    almacenes?: Array<{ id: number; nombre: string }>;
    filters?: { q?: string; almacen_id?: number | null };
}

type Estado = 'muy_bajo' | 'bajo' | 'en_minimo';

// Según el % del mínimo que queda. El color solo marca el estado, siempre con icono + texto
const ESTADOS: Record<Estado, { etiqueta: string; descripcion: string; icono: LucideIcon; chip: string; texto: string; barra: string }> = {
    muy_bajo: {
        etiqueta: 'Muy bajo',
        descripcion: 'Menos de la mitad del mínimo',
        icono: PackageX,
        chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
        texto: 'text-red-600 dark:text-red-400',
        barra: 'bg-red-500',
    },
    bajo: {
        etiqueta: 'Bajo',
        descripcion: 'Debajo del mínimo',
        icono: AlertTriangle,
        chip: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300',
        texto: 'text-orange-600 dark:text-orange-400',
        barra: 'bg-orange-500',
    },
    en_minimo: {
        etiqueta: 'En el mínimo',
        descripcion: 'Justo en el mínimo',
        icono: AlertCircle,
        chip: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
        texto: 'text-amber-600 dark:text-amber-400',
        barra: 'bg-amber-400',
    },
};

const proporcion = (p: ProductoStockBajo) => (p.stock_minimo > 0 ? Number(p.stock_actual) / Number(p.stock_minimo) : 1);

const estadoDe = (p: ProductoStockBajo): Estado => {
    const r = proporcion(p);
    if (r < 0.5) return 'muy_bajo';
    if (r < 1) return 'bajo';
    return 'en_minimo';
};

const cant = (n: number | string | null | undefined) => {
    const v = Number(n ?? 0);
    return Number.isInteger(v) ? v.toLocaleString('es-BO') : v.toLocaleString('es-BO', { maximumFractionDigits: 2 });
};

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario/dashboard' },
    { title: 'Stock bajo', href: '/inventario/stock-bajo' },
];

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

export default function StockBajo() {
    const { props } = usePage<PageProps>();
    const productos = Array.isArray(props.productos) ? props.productos : [];
    const almacenes = props.almacenes ?? [];
    const filtros = { q: props.filters?.q ?? '', almacen_id: props.filters?.almacen_id ? String(props.filters.almacen_id) : '' };
    const { can } = useAuth();

    const [busqueda, setBusqueda] = useState(filtros.q);
    const [filtroEstado, setFiltroEstado] = useState<'todos' | Estado>('todos');
    const [cargando, setCargando] = useState(false);

    if (!can('inventario.stock-bajo')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso denegado" />
                <div className="p-6 text-center text-sm text-muted-foreground">No tienes permisos para acceder a esta página.</div>
            </AppLayout>
        );
    }

    // Búsqueda y almacén se filtran en el servidor
    const filtrar = (cambios: Partial<typeof filtros>) => {
        const f = { ...filtros, ...cambios };
        const params: Record<string, string> = {};
        if (f.q) params.q = f.q;
        if (f.almacen_id) params.almacen_id = f.almacen_id;
        router.get('/inventario/stock-bajo', params, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
            onStart: () => setCargando(true),
            onFinish: () => setCargando(false),
        });
    };

    const buscar = (e: FormEvent) => {
        e.preventDefault();
        filtrar({ q: busqueda.trim() });
    };

    const hayFiltros = Boolean(filtros.q || filtros.almacen_id || filtroEstado !== 'todos');
    const limpiar = () => {
        setBusqueda('');
        setFiltroEstado('todos');
        if (filtros.q || filtros.almacen_id) filtrar({ q: '', almacen_id: '' });
    };

    const conteo = productos.reduce(
        (acc, p) => ({ ...acc, [estadoDe(p)]: acc[estadoDe(p)] + 1 }),
        { muy_bajo: 0, bajo: 0, en_minimo: 0 } as Record<Estado, number>,
    );
    const faltanteTotal = productos.reduce((s, p) => s + Math.max(0, Number(p.stock_minimo) - Number(p.stock_actual)), 0);

    // Más urgente primero: menor proporción del mínimo; a igual proporción, el que más falta
    const visibles = productos
        .filter((p) => filtroEstado === 'todos' || estadoDe(p) === filtroEstado)
        .sort((a, b) => proporcion(a) - proporcion(b) || b.stock_minimo - b.stock_actual - (a.stock_minimo - a.stock_actual));

    const pestanas: { valor: 'todos' | Estado; etiqueta: string; conteo: number }[] = [
        { valor: 'todos', etiqueta: 'Todos', conteo: productos.length },
        { valor: 'muy_bajo', etiqueta: 'Muy bajo', conteo: conteo.muy_bajo },
        { valor: 'bajo', etiqueta: 'Bajo', conteo: conteo.bajo },
        { valor: 'en_minimo', etiqueta: 'En el mínimo', conteo: conteo.en_minimo },
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Stock bajo" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Stock bajo"
                    description="Lotes con cantidad en o por debajo del stock mínimo del producto"
                    actions={
                        <>
                            <Button variant="ghost" size="sm" asChild>
                                <Link href="/inventario/dashboard">
                                    <ArrowLeft className="h-4 w-4" /> Stock de productos
                                </Link>
                            </Button>
                            {can('inventario.reposiciones.index') && (
                                <Button size="sm" asChild>
                                    <Link href="/inventario/productos-compra">
                                        <ShoppingCart className="h-4 w-4" /> Productos a comprar
                                    </Link>
                                </Button>
                            )}
                        </>
                    }
                />

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile className="md:col-span-1" label="Muy bajo" icon={ESTADOS.muy_bajo.icono} accent="red" value={conteo.muy_bajo} hint={ESTADOS.muy_bajo.descripcion} />
                    <StatTile className="md:col-span-1" label="Bajo" icon={ESTADOS.bajo.icono} accent="orange" value={conteo.bajo} hint={ESTADOS.bajo.descripcion} />
                    <StatTile
                        className="md:col-span-1"
                        label="En el mínimo"
                        icon={ESTADOS.en_minimo.icono}
                        value={<span className={conteo.en_minimo ? ESTADOS.en_minimo.texto : undefined}>{conteo.en_minimo}</span>}
                        hint={ESTADOS.en_minimo.descripcion}
                    />
                    <StatTile className="md:col-span-1" label="Faltan para el mínimo" icon={Minus} accent="blue" value={cant(faltanteTotal)} hint="Unidades, sumando todos los lotes" />
                </div>

                <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                    {/* Filtros */}
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <form onSubmit={buscar} className="relative min-w-[14rem] flex-1">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busqueda}
                                onChange={(e) => {
                                    setBusqueda(e.target.value);
                                    if (e.target.value === '' && filtros.q) filtrar({ q: '' });
                                }}
                                placeholder="Nombre, SKU o ID · Enter para buscar"
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar producto"
                            />
                        </form>
                        <select value={filtros.almacen_id} onChange={(e) => filtrar({ almacen_id: e.target.value })} className={cn(inputDenso, 'max-w-[12rem]')} aria-label="Almacén">
                            <option value="">Todos los almacenes</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={String(a.id)}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>
                        <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label="Filtrar por estado">
                            {pestanas.map((p) => {
                                const activa = filtroEstado === p.valor;
                                const Icono = p.valor !== 'todos' ? ESTADOS[p.valor].icono : null;
                                return (
                                    <button
                                        key={p.valor}
                                        type="button"
                                        role="tab"
                                        aria-selected={activa}
                                        onClick={() => setFiltroEstado(p.valor)}
                                        className={cn(
                                            'inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                                            activa ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        {Icono && p.valor !== 'todos' && <Icono className={cn('h-3.5 w-3.5', ESTADOS[p.valor].texto)} />}
                                        {p.etiqueta}
                                        <span className="font-mono tabular-nums text-muted-foreground">{p.conteo}</span>
                                    </button>
                                );
                            })}
                        </div>
                        {hayFiltros && (
                            <button
                                type="button"
                                onClick={limpiar}
                                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" /> Limpiar
                            </button>
                        )}
                        {cargando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Cargando" />}
                    </div>

                    {/* Tabla */}
                    <div className={cn('overflow-x-auto transition-opacity', cargando && 'opacity-60')}>
                        <table className="min-w-full border-collapse text-[13px]">
                            <thead className="border-b bg-muted/40">
                                <tr>
                                    <th className={th}>Producto</th>
                                    <th className={th}>Almacén · Lote</th>
                                    <th className={cn(th, 'text-right')}>Stock</th>
                                    <th className={cn(th, 'text-right')}>Mínimo</th>
                                    <th className={th} title="Stock actual respecto del mínimo">
                                        Nivel
                                    </th>
                                    <th className={cn(th, 'text-right')}>Faltan</th>
                                    <th className={th}>Estado</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {visibles.length === 0 && (
                                    <tr>
                                        <td colSpan={7} className="px-3 py-14 text-center">
                                            {productos.length === 0 && !filtros.q && !filtros.almacen_id ? (
                                                <div className="flex flex-col items-center gap-2">
                                                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                                        <CheckCircle2 className="h-5 w-5" />
                                                    </span>
                                                    <p className="text-sm font-medium">Ningún producto está en o bajo su mínimo</p>
                                                </div>
                                            ) : (
                                                <span className="text-sm text-muted-foreground">Ningún producto coincide con los filtros</span>
                                            )}
                                        </td>
                                    </tr>
                                )}
                                {visibles.map((p) => {
                                    const estado = estadoDe(p);
                                    const est = ESTADOS[estado];
                                    const IconoEstado = est.icono;
                                    const nivel = Math.min(100, Math.round(proporcion(p) * 100));
                                    const faltan = Math.max(0, Number(p.stock_minimo) - Number(p.stock_actual));
                                    const sinLote = !p.lote || /^sin lote$/i.test(p.lote.trim());

                                    return (
                                        <tr key={p.id} className="align-top transition-colors hover:bg-muted/40">
                                            <td className="min-w-[16rem] px-3 py-2">
                                                <a
                                                    href={`/productos/${p.producto.id}/edit`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="group inline-flex items-center gap-1 font-medium hover:underline"
                                                    title="Editar producto en otra pestaña"
                                                >
                                                    {p.producto.nombre}
                                                    <ExternalLink className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
                                                </a>
                                                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                                                    <span className="font-mono">#{p.producto.id}</span>
                                                    {p.producto.sku && <span className="font-mono">{p.producto.sku}</span>}
                                                    {p.producto.marca && <span>· {p.producto.marca}</span>}
                                                    {p.producto.categoria?.nombre && p.producto.categoria.nombre !== 'Sin categoría' && <span>· {p.producto.categoria.nombre}</span>}
                                                </div>
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap">
                                                <div className="text-xs">{p.almacen.nombre}</div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    {sinLote ? 'Sin lote' : <span className="font-mono">Lote {p.lote}</span>}
                                                    {p.fecha_vencimiento && <span className="font-mono"> · vence {p.fecha_vencimiento}</span>}
                                                </div>
                                            </td>
                                            <td className={cn('px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap', estado !== 'en_minimo' && est.texto)}>
                                                {cant(p.stock_actual)}
                                                {p.producto.unidad && <div className="font-sans text-[10px] font-normal text-muted-foreground">{p.producto.unidad}</div>}
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">{cant(p.stock_minimo)}</td>
                                            <td className="px-3 py-2">
                                                <div className="flex items-center gap-2">
                                                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                                                        <div className={cn('h-full', est.barra)} style={{ width: `${nivel}%` }} />
                                                    </div>
                                                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{nivel}%</span>
                                                </div>
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                                {faltan > 0 ? cant(faltan) : <span className="text-muted-foreground">—</span>}
                                            </td>
                                            <td className="px-3 py-2">
                                                <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', est.chip)}>
                                                    <IconoEstado className="h-3 w-3" /> {est.etiqueta}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {productos.length > 0 && (
                        <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
                            <span>
                                <span className="font-mono tabular-nums">{visibles.length}</span> de <span className="font-mono tabular-nums">{productos.length}</span> lotes · más urgente primero
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
