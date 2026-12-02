import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoGrid, CountPill, StatTile } from '@/presentation/components/bento/bento-ui';
import { agregarHojaDatos, descargarWorkbook, type ColumnaExcel, type MetaExcel } from '@/presentation/components/reportes/excel-reporte';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import InputSearch from '@/presentation/components/ui/input-search';
import { Label } from '@/presentation/components/ui/label';
import SearchSelect from '@/presentation/components/ui/search-select';
import { Head, router, usePage } from '@inertiajs/react';
import ExcelJS from 'exceljs';
import {
    AlertCircle,
    AlertTriangle,
    ArrowDownWideNarrow,
    ArrowUpNarrowWide,
    Boxes,
    CheckCircle2,
    Coins,
    FileText,
    Loader2,
    Package,
    PackageSearch,
    Receipt,
    RotateCcw,
    Search,
    Sheet,
    XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

interface Producto {
    id: number;
    nombre: string;
    codigo: string;
    cantidad_total: number;
    precio_promedio: number;
    total_venta: number;
}

interface Venta {
    id: number;
    numero: string;
    proforma_id?: number;
    proforma_fecha?: string;
    cliente: string;
    usuario: string;
    total: number;
    fecha: string;
    estado: string;
    proforma?: { id: number; numero: string; fecha: string } | null;
    estado_logistica_completo?: { id: number; codigo: string; nombre: string } | null;
}

interface PageProps {
    productos: Producto[];
    ventas: Venta[];
    totales: {
        cantidad_productos?: number;
        cantidad_total_vendida?: number;
        total_venta_general?: number;
        precio_promedio_general?: number;
    };
    filtros: {
        fecha_desde?: string;
        fecha_hasta?: string;
        usuario_creador_id?: string;
        cliente_id?: string;
        producto_id?: string;
        producto_nombre?: string | null;
    };
    usuarios: Array<{ id: number; name: string; email: string }>;
    clientes: Array<{ id: number; nombre: string; email: string }>;
    fecha_desde: string;
    fecha_hasta: string;
    es_preventista: boolean;
    error?: string;
}

const fmtCant = (v: unknown) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 4 }).format(Number(v) || 0);
const fmtBs = (v: unknown) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(Number(v) || 0);
const fmtFecha = (v?: string) => {
    if (!v) return '—';
    const d = new Date(v);
    return isNaN(d.getTime()) ? v : d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
const isoAFecha = (iso?: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.slice(0, 10).split('-');
    return y && m && d ? `${d}/${m}/${y}` : iso;
};

export default function ReporteProductosVendidos({
    productos = [],
    ventas = [],
    totales = {},
    filtros = {},
    usuarios = [],
    clientes = [],
    fecha_desde,
    fecha_hasta,
    es_preventista,
    error,
}: PageProps) {
    const { auth, empresaNombre } = usePage<{ auth?: { user?: { name?: string } }; empresaNombre?: string | null }>().props;

    const [tab, setTab] = useState<'productos' | 'ventas'>('productos');
    const [ventasOrder, setVentasOrder] = useState<'asc' | 'desc'>('desc');
    const [fechaDesde, setFechaDesde] = useState(filtros.fecha_desde || fecha_desde);
    const [fechaHasta, setFechaHasta] = useState(filtros.fecha_hasta || fecha_hasta);
    const [usuarioId, setUsuarioId] = useState(filtros.usuario_creador_id ? String(filtros.usuario_creador_id) : es_preventista ? '' : 'TODOS');
    const [clienteId, setClienteId] = useState(filtros.cliente_id ? String(filtros.cliente_id) : 'TODOS');
    // Producto elegido en el autocompletado (sugerencias: ID > código de barras > SKU > nombre)
    const [productoId, setProductoId] = useState<string | number | null>(filtros.producto_id || null);
    const [productoNombre, setProductoNombre] = useState(filtros.producto_nombre || '');
    const [buscando, setBuscando] = useState(false);
    const [exportando, setExportando] = useState<'pdf' | 'excel' | null>(null);

    const buscarProductos = async (query: string) => {
        const response = await fetch(`/ventas/reporte-productos-vendidos/buscar-productos?q=${encodeURIComponent(query)}`, {
            headers: { Accept: 'application/json' },
        });
        return response.ok ? response.json() : [];
    };

    const ventasOrdenadas = useMemo(
        () => [...ventas].sort((a, b) => (ventasOrder === 'asc' ? a.id - b.id : b.id - a.id)),
        [ventas, ventasOrder],
    );
    const totalVentas = useMemo(() => ventas.reduce((t, v) => t + (Number(v.total) || 0), 0), [ventas]);

    const rangoInvertido = Boolean(fechaDesde && fechaHasta && fechaDesde > fechaHasta);

    /** Parámetros de los filtros aplicados (los de la URL actual), para buscar y exportar. */
    const construirParams = () => {
        const p: Record<string, string> = {};
        if (fechaDesde) p.fecha_desde = fechaDesde;
        if (fechaHasta) p.fecha_hasta = fechaHasta;
        if (usuarioId && usuarioId !== 'TODOS') p.usuario_creador_id = usuarioId;
        if (clienteId && clienteId !== 'TODOS') p.cliente_id = clienteId;
        if (productoId) p.producto_id = String(productoId);
        return p;
    };

    const handleBuscar = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (rangoInvertido) return;
        router.get('/ventas/reporte-productos-vendidos', construirParams(), {
            onStart: () => setBuscando(true),
            onFinish: () => setBuscando(false),
        });
    };

    const handleLimpiar = () => {
        setFechaDesde(fecha_desde);
        setFechaHasta(fecha_hasta);
        setUsuarioId(es_preventista ? '' : 'TODOS');
        setClienteId('TODOS');
        setProductoId(null);
        setProductoNombre('');
        router.get('/ventas/reporte-productos-vendidos');
    };

    // Nombres de los filtros aplicados (para encabezados de exportación)
    const preventistaNombre = usuarios.find((u) => String(u.id) === String(filtros.usuario_creador_id))?.name;
    const clienteNombre = clientes.find((c) => String(c.id) === String(filtros.cliente_id))?.nombre;
    const periodo = `${isoAFecha(filtros.fecha_desde || fecha_desde)} – ${isoAFecha(filtros.fecha_hasta || fecha_hasta)}`;

    /** PDF generado en el servidor con los filtros aplicados (los de la URL). */
    const exportarPdf = async () => {
        setExportando('pdf');
        try {
            const params = new URLSearchParams(window.location.search);
            params.set('formato', 'A4');
            params.set('accion', 'download');
            const response = await fetch(`/ventas/reporte-productos-vendidos/imprimir?${params}`, { headers: { Accept: 'application/pdf' } });
            if (!response.ok || !(response.headers.get('content-type') ?? '').includes('pdf')) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `productos_vendidos_${new Date().toISOString().slice(0, 10)}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);
            toast.success('PDF descargado');
        } catch (err) {
            console.error('Error exportando PDF:', err);
            toast.error('No se pudo generar el PDF. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    /** Excel con dos hojas (Productos y Ventas) a partir de los datos en pantalla. */
    const exportarExcel = async () => {
        setExportando('excel');
        try {
            const meta: MetaExcel = {
                titulo: 'Productos vendidos',
                empresa: empresaNombre,
                usuario: auth?.user?.name,
                generado: new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }),
                filtros: [
                    `Período: ${periodo}`,
                    `Preventista: ${preventistaNombre ?? 'Todos'}`,
                    `Cliente: ${clienteNombre ?? 'Todos'}`,
                    `Producto: ${filtros.producto_nombre || 'Todos'}`,
                ],
            };
            const colsProductos: ColumnaExcel[] = [
                { key: 'id', label: 'ID', type: 'int', width: 8 },
                { key: 'nombre', label: 'Producto', type: 'text', width: 40 },
                { key: 'codigo', label: 'Código', type: 'text', width: 16 },
                { key: 'cantidad_total', label: 'Cantidad', type: 'qty', width: 12, total: true },
                { key: 'precio_promedio', label: 'Precio prom.', type: 'money', width: 13 },
                { key: 'total_venta', label: 'Total vendido', type: 'money', width: 15, total: true },
            ];
            const colsVentas: ColumnaExcel[] = [
                { key: 'numero', label: 'Venta', type: 'text', width: 18 },
                { key: 'id', label: 'ID venta', type: 'int', width: 10 },
                { key: 'proforma', label: 'Proforma', type: 'text', width: 11 },
                { key: 'cliente', label: 'Cliente', type: 'text', width: 32 },
                { key: 'usuario', label: 'Creado por', type: 'text', width: 18 },
                { key: 'fecha', label: 'Fecha', type: 'text', width: 12 },
                { key: 'estado', label: 'Estado', type: 'estado', width: 11 },
                { key: 'entrega', label: 'Estado entrega', type: 'text', width: 16 },
                { key: 'total', label: 'Total', type: 'money', width: 14, total: true },
            ];
            const wb = new ExcelJS.Workbook();
            wb.creator = auth?.user?.name ?? 'Sistema';
            agregarHojaDatos(
                wb,
                'Productos',
                colsProductos,
                productos.map((p) => ({ ...p, cantidad_total: Number(p.cantidad_total) || 0, precio_promedio: Number(p.precio_promedio) || 0, total_venta: Number(p.total_venta) || 0 })),
                meta,
            );
            agregarHojaDatos(
                wb,
                'Ventas',
                colsVentas,
                ventasOrdenadas.map((v) => ({
                    numero: v.numero,
                    id: v.id,
                    proforma: v.proforma?.id ? `#${v.proforma.id}` : v.proforma_id ? `#${v.proforma_id}` : null,
                    cliente: v.cliente,
                    usuario: v.usuario,
                    fecha: fmtFecha(v.fecha),
                    // Estado en formato "Aprobado"/"Anulado" para que tome el color de estado
                    estado: v.estado ? v.estado.charAt(0) + v.estado.slice(1).toLowerCase() : null,
                    entrega: v.estado_logistica_completo?.nombre ?? null,
                    total: Number(v.total) || 0,
                })),
                { ...meta, titulo: 'Productos vendidos — ventas' },
            );
            await descargarWorkbook(wb, `productos_vendidos_${new Date().toISOString().slice(0, 10)}.xlsx`);
            toast.success(`Excel descargado (${productos.length} productos, ${ventas.length} ventas)`);
        } catch (err) {
            console.error('Error exportando Excel:', err);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    const hayDatos = productos.length > 0 || ventas.length > 0;

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Productos vendidos', href: '#' },
            ]}
        >
            <Head title="Productos vendidos" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Productos vendidos</h1>
                        <p className="text-sm text-muted-foreground">Proformas de preventistas convertidas en ventas aprobadas</p>
                    </div>
                    {hayDatos && (
                        <div className="flex items-center gap-2" title="Exporta con los filtros aplicados">
                            <Button type="button" variant="outline" size="sm" className="h-8" onClick={exportarPdf} disabled={exportando !== null}>
                                {exportando === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                                PDF
                            </Button>
                            <Button type="button" variant="outline" size="sm" className="h-8" onClick={exportarExcel} disabled={exportando !== null}>
                                {exportando === 'excel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sheet className="h-3.5 w-3.5" />}
                                Excel
                            </Button>
                        </div>
                    )}
                </div>

                {error && (
                    <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        {error}
                    </div>
                )}

                {/* Filtros */}
                <form onSubmit={handleBuscar} className="rounded-lg border bg-card p-3 shadow-xs">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="preventista" className="text-xs font-medium text-muted-foreground">
                                Preventista
                            </Label>
                            <select
                                id="preventista"
                                value={usuarioId}
                                onChange={(e) => setUsuarioId(e.target.value)}
                                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs"
                            >
                                <option value="TODOS">Todos</option>
                                {usuarios.map((u) => (
                                    <option key={u.id} value={u.id}>
                                        {u.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="grid gap-1.5 lg:col-span-3">
                            <span className="text-xs font-medium text-muted-foreground">Cliente</span>
                            <SearchSelect
                                label=""
                                placeholder="Todos"
                                value={clienteId}
                                onChange={(value) => setClienteId(value ? String(value) : 'TODOS')}
                                options={[{ value: 'TODOS', label: 'Todos' }, ...clientes.map((c) => ({ value: c.id, label: c.nombre, description: c.email }))]}
                                searchPlaceholder="Buscar cliente..."
                                allowClear
                            />
                        </div>
                        <div className="grid gap-1.5 sm:col-span-2 lg:col-span-3">
                            <Label htmlFor="producto_search" className="text-xs font-medium text-muted-foreground">
                                Producto
                            </Label>
                            <InputSearch
                                id="producto_search"
                                value={productoId}
                                displayValue={productoNombre}
                                onSearch={buscarProductos}
                                onChange={(value, option) => {
                                    setProductoId(value);
                                    setProductoNombre(option?.label ?? '');
                                }}
                                placeholder="ID, código de barras, SKU o nombre"
                                emptyText="No se encontraron productos"
                                isSelected={!!productoId}
                                allowScanner={false}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-3">
                            <div className="grid gap-1.5">
                                <Label htmlFor="desde" className="text-xs font-medium text-muted-foreground">
                                    Desde
                                </Label>
                                <Input id="desde" type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} className="h-9 text-sm" />
                            </div>
                            <div className="grid gap-1.5">
                                <Label htmlFor="hasta" className="text-xs font-medium text-muted-foreground">
                                    Hasta
                                </Label>
                                <Input id="hasta" type="date" value={fechaHasta} min={fechaDesde || undefined} onChange={(e) => setFechaHasta(e.target.value)} className="h-9 text-sm" />
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-1">
                            <Button type="submit" size="sm" className="h-9 flex-1" disabled={buscando || rangoInvertido} title="Buscar">
                                {buscando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                                <span className="lg:sr-only">Buscar</span>
                            </Button>
                            <Button type="button" variant="ghost" size="sm" onClick={handleLimpiar} className="h-9 w-9 shrink-0 p-0" title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                    {rangoInvertido && (
                        <p className="mt-2 flex items-center gap-1 text-xs text-red-600 dark:text-red-400" role="alert">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            La fecha "Desde" no puede ser posterior a "Hasta".
                        </p>
                    )}
                </form>

                {/* Indicadores */}
                <BentoGrid className="grid-cols-2 md:grid-cols-8">
                    <StatTile label="Productos distintos" value={fmtCant(totales.cantidad_productos ?? productos.length)} icon={Package} className="md:col-span-2" />
                    <StatTile label="Cantidad vendida" value={fmtCant(totales.cantidad_total_vendida)} icon={Boxes} className="md:col-span-2" />
                    <StatTile label="Total vendido" value={fmtBs(totales.total_venta_general)} icon={Coins} className="md:col-span-2" />
                    <StatTile label="Ventas aprobadas" value={fmtCant(ventas.length)} hint={`Período ${periodo}`} icon={Receipt} className="md:col-span-2" />
                </BentoGrid>

                {/* Tablas */}
                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                        <div className="flex h-8 items-center rounded-md border bg-background p-0.5" role="tablist" aria-label="Vista">
                            {(
                                [
                                    { v: 'productos', l: 'Productos', n: productos.length },
                                    { v: 'ventas', l: 'Ventas', n: ventas.length },
                                ] as const
                            ).map((t) => (
                                <button
                                    key={t.v}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === t.v}
                                    onClick={() => setTab(t.v)}
                                    className={cn(
                                        'flex h-full items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                                        tab === t.v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {t.l}
                                    <CountPill>{t.n}</CountPill>
                                </button>
                            ))}
                        </div>
                        {tab === 'ventas' && ventas.length > 0 && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 text-xs text-muted-foreground"
                                onClick={() => setVentasOrder((p) => (p === 'desc' ? 'asc' : 'desc'))}
                            >
                                {ventasOrder === 'desc' ? <ArrowDownWideNarrow className="h-3.5 w-3.5" /> : <ArrowUpNarrowWide className="h-3.5 w-3.5" />}
                                {ventasOrder === 'desc' ? 'Más recientes primero' : 'Más antiguas primero'}
                            </Button>
                        )}
                    </div>

                    {tab === 'productos' &&
                        (productos.length === 0 ? (
                            <Vacio texto="No hay productos vendidos con los filtros aplicados." />
                        ) : (
                            <div className="max-h-[calc(100vh-380px)] overflow-auto">
                                <table className="w-full border-collapse text-xs">
                                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                        <tr className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium md:table-cell">ID</th>
                                            <th scope="col" className="px-3 py-2 text-left font-medium">Producto</th>
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium sm:table-cell">Código</th>
                                            <th scope="col" className="px-3 py-2 text-right font-medium">Cantidad</th>
                                            <th scope="col" className="hidden px-3 py-2 text-right font-medium md:table-cell">Precio prom.</th>
                                            <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {productos.map((p) => (
                                            <tr key={p.id} className="transition-colors hover:bg-muted/40">
                                                <td className="hidden px-3 py-1.5 font-mono text-[11px] text-muted-foreground tabular-nums md:table-cell">{p.id}</td>
                                                <td className="max-w-[22rem] px-3 py-1.5">
                                                    <span className="block truncate font-medium" title={p.nombre}>
                                                        {p.nombre}
                                                    </span>
                                                    <span className="block font-mono text-[10px] text-muted-foreground sm:hidden">{p.codigo}</span>
                                                </td>
                                                <td className="hidden px-3 py-1.5 font-mono text-[11px] text-muted-foreground sm:table-cell">{p.codigo || '—'}</td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{fmtCant(p.cantidad_total)}</td>
                                                <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">{fmtBs(p.precio_promedio)}</td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{fmtBs(p.total_venta)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="sticky bottom-0 border-t bg-muted/80 font-semibold backdrop-blur">
                                        <tr>
                                            <td className="hidden md:table-cell" />
                                            <td className="px-3 py-2">Total · {productos.length} productos</td>
                                            <td className="hidden sm:table-cell" />
                                            <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtCant(totales.cantidad_total_vendida)}</td>
                                            <td className="hidden md:table-cell" />
                                            <td className="px-3 py-2 text-right font-mono whitespace-nowrap tabular-nums">{fmtBs(totales.total_venta_general)}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        ))}

                    {tab === 'ventas' &&
                        (ventas.length === 0 ? (
                            <Vacio texto="No hay ventas aprobadas con los filtros aplicados." />
                        ) : (
                            <div className="max-h-[calc(100vh-380px)] overflow-auto">
                                <table className="w-full border-collapse text-xs">
                                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                        <tr className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                            <th scope="col" className="px-3 py-2 text-left font-medium">Venta</th>
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium md:table-cell">Proforma</th>
                                            <th scope="col" className="px-3 py-2 text-left font-medium">Cliente</th>
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium lg:table-cell">Creado por</th>
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium sm:table-cell">Fecha</th>
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium md:table-cell">Estado</th>
                                            <th scope="col" className="hidden px-3 py-2 text-left font-medium xl:table-cell">Entrega</th>
                                            <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {ventasOrdenadas.map((v) => {
                                            const estado = v.estado?.toUpperCase();
                                            const aprobado = estado === 'APROBADO';
                                            const anulado = estado === 'ANULADO' || estado === 'CANCELADO';
                                            const proformaId = v.proforma?.id ?? v.proforma_id;
                                            return (
                                                <tr key={v.id} className="transition-colors hover:bg-muted/40">
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <a href={`/ventas/${v.id}`} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline" title="Abrir venta en otra pestaña">
                                                            {v.numero || `#${v.id}`}
                                                        </a>
                                                        <span className="block font-mono text-[10px] text-muted-foreground tabular-nums">#{v.id}</span>
                                                    </td>
                                                    <td className="hidden px-3 py-1.5 whitespace-nowrap md:table-cell">
                                                        <span className="font-mono text-[11px] text-muted-foreground">{proformaId ? `#${proformaId}` : '—'}</span>
                                                        <span className="block text-[10px] text-muted-foreground tabular-nums">{fmtFecha(v.proforma?.fecha ?? v.proforma_fecha)}</span>
                                                    </td>
                                                    <td className="max-w-[16rem] px-3 py-1.5">
                                                        <span className="block truncate" title={v.cliente}>
                                                            {v.cliente}
                                                        </span>
                                                        <span className="block text-[10px] text-muted-foreground tabular-nums sm:hidden">{fmtFecha(v.fecha)}</span>
                                                    </td>
                                                    <td className="hidden px-3 py-1.5 text-muted-foreground lg:table-cell">{v.usuario || '—'}</td>
                                                    <td className="hidden px-3 py-1.5 whitespace-nowrap text-muted-foreground tabular-nums sm:table-cell">{fmtFecha(v.fecha)}</td>
                                                    <td className="hidden px-3 py-1.5 md:table-cell">
                                                        <span
                                                            className={cn(
                                                                'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
                                                                aprobado
                                                                    ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400'
                                                                    : anulado
                                                                      ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400'
                                                                      : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
                                                            )}
                                                        >
                                                            {aprobado ? <CheckCircle2 className="h-3 w-3" /> : anulado ? <XCircle className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                                                            {v.estado ? v.estado.charAt(0) + v.estado.slice(1).toLowerCase() : '—'}
                                                        </span>
                                                    </td>
                                                    <td className="hidden px-3 py-1.5 text-muted-foreground xl:table-cell">{v.estado_logistica_completo?.nombre || '—'}</td>
                                                    <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">{fmtBs(v.total)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot className="sticky bottom-0 border-t bg-muted/80 font-semibold backdrop-blur">
                                        <tr>
                                            <td className="px-3 py-2">Total</td>
                                            <td className="hidden md:table-cell" />
                                            <td className="px-3 py-2 text-muted-foreground">{ventas.length} ventas</td>
                                            <td className="hidden lg:table-cell" />
                                            <td className="hidden sm:table-cell" />
                                            <td className="hidden md:table-cell" />
                                            <td className="hidden xl:table-cell" />
                                            <td className="px-3 py-2 text-right font-mono whitespace-nowrap tabular-nums">{fmtBs(totalVentas)}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        ))}
                </div>
            </div>
        </AppLayout>
    );
}

function Vacio({ texto }: { texto: string }) {
    return (
        <div className="px-4 py-10 text-center">
            <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                <PackageSearch className="h-4 w-4" />
            </span>
            <p className="text-sm font-medium">Sin resultados</p>
            <p className="mt-1 text-xs text-muted-foreground">{texto}</p>
        </div>
    );
}
