import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import InputSearch from '@/presentation/components/ui/input-search';
import { Label } from '@/presentation/components/ui/label';
import { agregarHojaDatos, descargarWorkbook, type ColumnaExcel } from '@/presentation/components/reportes/excel-reporte';
import ExcelJS from 'exceljs';
import { toast } from 'sonner';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowDownWideNarrow,
    ArrowUpNarrowWide,
    CheckCircle2,
    Coins,
    ExternalLink,
    FileText,
    Loader2,
    Package,
    PackageSearch,
    RotateCcw,
    Search,
    Sheet,
    ShoppingCart,
    Undo2,
    XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';

interface Producto {
    id: number;
    nombre: string;
    sku: string;
}

interface Venta {
    detalle_id: number;
    numero_venta: string;
    venta_id: number;
    cliente: string;
    vendedor?: string;
    fecha: string;
    cantidad_vendida: number;
    cantidad_devuelta: number;
    cantidad_neta: number;
    precio_unitario: number;
    monto_vendido: number;
    monto_devuelto: number;
    monto_neto: number;
    estado: string;
    tipo_venta?: 'DIRECTA' | 'DENTRO DE COMBO';
}

interface PageProps {
    productoSeleccionado?: Producto | null;
    empresaNombre?: string | null;
    auth?: { user?: { name?: string } };
    ventas: Venta[];
    filtros: {
        producto_id: number | null;
        fecha_especifica: string | null;
        fecha_inicio: string | null;
        fecha_fin: string | null;
    };
    totalProducto: {
        cantidad_vendida: number;
        cantidad_devuelta: number;
        cantidad_neta: number;
        monto_total: number;
        monto_devuelto: number;
        monto_neto: number;
    };
    [key: string]: unknown;
}

type FiltroEstado = 'todas' | 'Aprobado' | 'Anulado';

// Muestra solo los decimales necesarios (10 → "10", 2.5 → "2,5"), hasta 6 para productos fraccionados
const formatCantidad = (valor: unknown) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 6 }).format(Number(valor) || 0);
const formatMoneda = (valor: unknown) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(Number(valor) || 0);
const formatFecha = (iso: string) => {
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}/${m}/${y}` : iso;
};
const sumar = (filas: Venta[], k: keyof Venta) => filas.reduce((t, v) => t + (Number(v[k]) || 0), 0);

export default function VentasPorProducto() {
    const { productoSeleccionado, ventas, filtros, empresaNombre, auth } = usePage<PageProps>().props;

    // El modo de fecha arranca según los filtros con los que se cargó la página
    const [tipoFecha, setTipoFecha] = useState<'especifica' | 'rango'>(filtros.fecha_inicio && filtros.fecha_fin ? 'rango' : 'especifica');
    const [productoId, setProductoId] = useState<number | null>(filtros.producto_id);
    const [productoNombre, setProductoNombre] = useState(productoSeleccionado?.nombre ?? '');
    const [fechaEspecifica, setFechaEspecifica] = useState(filtros.fecha_especifica || '');
    const [fechaInicio, setFechaInicio] = useState(filtros.fecha_inicio || '');
    const [fechaFin, setFechaFin] = useState(filtros.fecha_fin || '');
    const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('todas');
    const [ordenVentas, setOrdenVentas] = useState<'desc' | 'asc'>('desc');
    const [buscando, setBuscando] = useState(false);
    const [exportando, setExportando] = useState<'pdf' | 'excel' | null>(null);

    // Sugerencias con prioridad ID > código de barras > SKU > nombre (mismo endpoint que el reporte de productos vendidos)
    const buscarProductos = async (query: string) => {
        const response = await fetch(`/ventas/reporte-productos-vendidos/buscar-productos?q=${encodeURIComponent(query)}`, {
            headers: { Accept: 'application/json' },
        });
        return response.ok ? response.json() : [];
    };

    const conteo = useMemo(
        () => ({
            todas: ventas.length,
            Aprobado: ventas.filter((v) => v.estado === 'Aprobado').length,
            Anulado: ventas.filter((v) => v.estado === 'Anulado').length,
        }),
        [ventas],
    );

    const ventasFiltradas = useMemo(
        () =>
            ventas
                .filter((v) => filtroEstado === 'todas' || v.estado === filtroEstado)
                .sort((a, b) => (ordenVentas === 'asc' ? a.venta_id - b.venta_id : b.venta_id - a.venta_id)),
        [ventas, filtroEstado, ordenVentas],
    );

    // Indicadores calculados sobre las mismas filas que la tabla (respetan el filtro de estado).
    // El total del servidor suma también las ventas anuladas.
    const kpi = useMemo(
        () => ({
            vendida: sumar(ventasFiltradas, 'cantidad_vendida'),
            devuelta: sumar(ventasFiltradas, 'cantidad_devuelta'),
            neta: sumar(ventasFiltradas, 'cantidad_neta'),
            montoVendido: sumar(ventasFiltradas, 'monto_vendido'),
            montoDevuelto: sumar(ventasFiltradas, 'monto_devuelto'),
            montoNeto: sumar(ventasFiltradas, 'monto_neto'),
        }),
        [ventasFiltradas],
    );
    const incluyeAnuladas = filtroEstado === 'todas' && conteo.Anulado > 0;

    const periodo = filtros.fecha_especifica
        ? formatFecha(filtros.fecha_especifica)
        : filtros.fecha_inicio && filtros.fecha_fin
          ? `${formatFecha(filtros.fecha_inicio)} – ${formatFecha(filtros.fecha_fin)}`
          : 'Sin filtro de fecha';

    const rangoIncompleto = tipoFecha === 'rango' && Boolean(fechaInicio) !== Boolean(fechaFin);
    const rangoInvertido = tipoFecha === 'rango' && fechaInicio && fechaFin && fechaInicio > fechaFin;

    const handleBuscar = (e: React.FormEvent) => {
        e.preventDefault();
        if (rangoIncompleto || rangoInvertido) return;
        const params: Record<string, string> = {};
        if (productoId) params.producto_id = String(productoId);
        if (tipoFecha === 'especifica' && fechaEspecifica) params.fecha_especifica = fechaEspecifica;
        if (tipoFecha === 'rango' && fechaInicio && fechaFin) {
            params.fecha_inicio = fechaInicio;
            params.fecha_fin = fechaFin;
        }
        router.get(window.location.pathname, params, { onStart: () => setBuscando(true), onFinish: () => setBuscando(false) });
    };

    const limpiar = () => {
        setProductoId(null);
        setProductoNombre('');
        setFechaEspecifica('');
        setFechaInicio('');
        setFechaFin('');
        router.get(window.location.pathname);
    };

    const etiquetaEstado = { todas: 'Todas', Aprobado: 'Aprobadas', Anulado: 'Anuladas' }[filtroEstado];
    const etiquetaOrden = ordenVentas === 'desc' ? 'Más recientes primero' : 'Más antiguas primero';

    /** Excel con las filas en pantalla (respeta estado y orden). */
    const exportarExcel = async () => {
        if (!productoSeleccionado || ventasFiltradas.length === 0) return;
        setExportando('excel');
        try {
            const columnas: ColumnaExcel[] = [
                { key: 'numero_venta', label: 'Venta', type: 'text', width: 16 },
                { key: 'venta_id', label: 'ID venta', type: 'int', width: 10 },
                { key: 'fecha', label: 'Fecha', type: 'text', width: 17 },
                { key: 'cliente', label: 'Cliente', type: 'text', width: 30 },
                { key: 'vendedor', label: 'Vendedor', type: 'text', width: 18 },
                { key: 'cantidad_vendida', label: 'Cantidad', type: 'qty', width: 11, total: true },
                { key: 'cantidad_devuelta', label: 'Devuelta', type: 'qty', width: 11, total: true },
                { key: 'cantidad_neta', label: 'Neta', type: 'qty', width: 11, total: true },
                { key: 'precio_unitario', label: 'Precio unit.', type: 'money', width: 13 },
                { key: 'monto_vendido', label: 'Monto vendido', type: 'money', width: 14, total: true },
                { key: 'monto_devuelto', label: 'Monto devuelto', type: 'money', width: 14, total: true },
                { key: 'monto_neto', label: 'Monto neto', type: 'money', width: 14, total: true },
                { key: 'estado', label: 'Estado', type: 'estado', width: 11 },
            ];
            const filas = ventasFiltradas.map((v) => ({
                ...v,
                numero_venta: v.numero_venta || `#${v.venta_id}`,
                cantidad_vendida: Number(v.cantidad_vendida) || 0,
                cantidad_devuelta: Number(v.cantidad_devuelta) || 0,
                cantidad_neta: Number(v.cantidad_neta) || 0,
                precio_unitario: Number(v.precio_unitario) || 0,
                monto_vendido: Number(v.monto_vendido) || 0,
                monto_devuelto: Number(v.monto_devuelto) || 0,
                monto_neto: Number(v.monto_neto) || 0,
            }));
            const wb = new ExcelJS.Workbook();
            wb.creator = auth?.user?.name ?? 'Sistema';
            agregarHojaDatos(wb, 'Ventas', columnas, filas, {
                titulo: `Ventas por producto — ${productoSeleccionado.nombre}`,
                empresa: empresaNombre,
                usuario: auth?.user?.name,
                generado: new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }),
                filtros: [
                    `Producto: #${productoSeleccionado.id} ${productoSeleccionado.sku ? `(${productoSeleccionado.sku})` : ''}`.trim(),
                    `Período: ${periodo}`,
                    `Estado: ${etiquetaEstado}`,
                    `Orden: ${etiquetaOrden}`,
                ],
            });
            const fecha = new Date().toISOString().slice(0, 10);
            await descargarWorkbook(wb, `ventas_por_producto_${productoSeleccionado.id}_${fecha}.xlsx`);
            toast.success(`Excel descargado (${filas.length} ${filas.length === 1 ? 'venta' : 'ventas'})`);
        } catch (error) {
            console.error('Error exportando Excel:', error);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    /** PDF generado en el servidor con los mismos filtros, estado y orden. */
    const exportarPdf = async () => {
        if (!productoSeleccionado) return;
        setExportando('pdf');
        try {
            const params = new URLSearchParams({ exportar: 'pdf', producto_id: String(productoSeleccionado.id), estado: filtroEstado, orden: ordenVentas });
            if (filtros.fecha_especifica) params.set('fecha_especifica', filtros.fecha_especifica);
            if (filtros.fecha_inicio && filtros.fecha_fin) {
                params.set('fecha_inicio', filtros.fecha_inicio);
                params.set('fecha_fin', filtros.fecha_fin);
            }
            const response = await fetch(`${window.location.pathname}?${params}`, { headers: { Accept: 'application/pdf' } });
            const tipo = response.headers.get('content-type') ?? '';
            if (!response.ok || !tipo.includes('pdf')) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `ventas_por_producto_${productoSeleccionado.id}_${new Date().toISOString().slice(0, 10)}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);
            toast.success('PDF descargado');
        } catch (error) {
            console.error('Error exportando PDF:', error);
            toast.error('No se pudo generar el PDF. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    const ESTADOS: { value: FiltroEstado; label: string }[] = [
        { value: 'todas', label: 'Todas' },
        { value: 'Aprobado', label: 'Aprobadas' },
        { value: 'Anulado', label: 'Anuladas' },
    ];

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Ventas por producto', href: '#' },
            ]}
        >
            <Head title="Ventas por producto" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Ventas por producto</h1>
                        <p className="text-sm text-muted-foreground">Todas las ventas de un producto en una fecha o rango</p>
                    </div>
                    {productoSeleccionado && ventasFiltradas.length > 0 && (
                        <div className="flex items-center gap-2" title={`Exporta las ventas visibles (${etiquetaEstado.toLowerCase()}, ${etiquetaOrden.toLowerCase()})`}>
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

                {/* Filtros */}
                <form onSubmit={handleBuscar} className="rounded-lg border bg-card p-3 shadow-xs">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
                        <div className="grid gap-1.5 sm:col-span-2 lg:col-span-5">
                            <Label htmlFor="producto_search" className="text-xs font-medium text-muted-foreground">
                                Producto
                            </Label>
                            <InputSearch
                                id="producto_search"
                                value={productoId}
                                displayValue={productoNombre}
                                onSearch={buscarProductos}
                                onChange={(value, option) => {
                                    setProductoId(value ? Number(value) : null);
                                    setProductoNombre(option?.label ?? '');
                                }}
                                placeholder="ID, código de barras, SKU o nombre"
                                emptyText="No se encontraron productos"
                                isSelected={!!productoId}
                                allowScanner={false}
                            />
                        </div>

                        <div className="grid gap-1.5 lg:col-span-2">
                            <span className="text-xs font-medium text-muted-foreground">Período</span>
                            <div className="flex h-9 items-center rounded-md border bg-background p-0.5" role="radiogroup" aria-label="Tipo de período">
                                {(
                                    [
                                        { v: 'especifica', l: 'Un día' },
                                        { v: 'rango', l: 'Rango' },
                                    ] as const
                                ).map((o) => (
                                    <button
                                        key={o.v}
                                        type="button"
                                        role="radio"
                                        aria-checked={tipoFecha === o.v}
                                        onClick={() => setTipoFecha(o.v)}
                                        className={cn(
                                            'h-full flex-1 rounded px-2 text-xs font-medium transition-colors',
                                            tipoFecha === o.v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        {o.l}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {tipoFecha === 'especifica' ? (
                            <div className="grid gap-1.5 lg:col-span-3">
                                <Label htmlFor="fecha" className="text-xs font-medium text-muted-foreground">
                                    Fecha
                                </Label>
                                <Input id="fecha" type="date" value={fechaEspecifica} onChange={(e) => setFechaEspecifica(e.target.value)} className="h-9 text-sm" />
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-2 lg:col-span-3">
                                <div className="grid gap-1.5">
                                    <Label htmlFor="fecha_inicio" className="text-xs font-medium text-muted-foreground">
                                        Desde
                                    </Label>
                                    <Input id="fecha_inicio" type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className="h-9 text-sm" />
                                </div>
                                <div className="grid gap-1.5">
                                    <Label htmlFor="fecha_fin" className="text-xs font-medium text-muted-foreground">
                                        Hasta
                                    </Label>
                                    <Input
                                        id="fecha_fin"
                                        type="date"
                                        value={fechaFin}
                                        min={fechaInicio || undefined}
                                        onChange={(e) => setFechaFin(e.target.value)}
                                        className="h-9 text-sm"
                                    />
                                </div>
                            </div>
                        )}

                        <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-2">
                            <Button type="submit" size="sm" className="h-9 flex-1" disabled={buscando || !!rangoIncompleto || !!rangoInvertido}>
                                <Search className="h-3.5 w-3.5" />
                                {buscando ? 'Buscando…' : 'Buscar'}
                            </Button>
                            <Button type="button" variant="ghost" size="sm" onClick={limpiar} className="h-9 w-9 shrink-0 p-0" title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                    {(rangoIncompleto || rangoInvertido) && (
                        <p className="mt-2 flex items-center gap-1 text-xs text-red-600 dark:text-red-400" role="alert">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {rangoInvertido ? 'La fecha "Desde" no puede ser posterior a "Hasta".' : 'Completa ambas fechas del rango.'}
                        </p>
                    )}
                </form>

                {productoSeleccionado ? (
                    <>
                        {/* Producto + período */}
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2.5 shadow-xs">
                            <div className="flex min-w-0 items-center gap-2.5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                    <Package className="h-4 w-4" />
                                </span>
                                <div className="min-w-0">
                                    <h2 className="truncate text-sm font-semibold">{productoSeleccionado.nombre}</h2>
                                    <p className="font-mono text-[11px] text-muted-foreground">
                                        #{productoSeleccionado.id} · {productoSeleccionado.sku || 'sin SKU'}
                                    </p>
                                </div>
                            </div>
                            <dl className="flex gap-4 text-xs">
                                <div>
                                    <dt className="text-muted-foreground">Período</dt>
                                    <dd className="font-medium tabular-nums">{periodo}</dd>
                                </div>
                                <div>
                                    <dt className="text-muted-foreground">Ventas</dt>
                                    <dd className="font-medium tabular-nums">{conteo.todas}</dd>
                                </div>
                            </dl>
                        </div>

                        {/* Indicadores (siguen el filtro de estado de la tabla) */}
                        <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-12">
                            <StatTile label="Cantidad vendida" value={formatCantidad(kpi.vendida)} icon={ShoppingCart} className="md:col-span-2" />
                            <StatTile
                                label="Cantidad devuelta"
                                value={<span className={kpi.devuelta > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}>{formatCantidad(kpi.devuelta)}</span>}
                                icon={Undo2}
                                className="md:col-span-2"
                            />
                            <StatTile label="Cantidad neta" value={formatCantidad(kpi.neta)} icon={Package} className="md:col-span-2" />
                            <StatTile label="Monto vendido" value={formatMoneda(kpi.montoVendido)} icon={Coins} className="md:col-span-2" />
                            <StatTile
                                label="Monto devuelto"
                                value={<span className={kpi.montoDevuelto > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}>{formatMoneda(kpi.montoDevuelto)}</span>}
                                icon={Undo2}
                                className="md:col-span-2"
                            />
                            <StatTile label="Monto neto" value={formatMoneda(kpi.montoNeto)} icon={Coins} className="md:col-span-2" />
                        </BentoGrid>

                        {incluyeAnuladas && (
                            <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                Los totales incluyen {conteo.Anulado} {conteo.Anulado === 1 ? 'venta anulada' : 'ventas anuladas'}. Elige “Aprobadas” para ver solo ventas válidas.
                            </p>
                        )}

                        {/* Detalle */}
                        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                                <div className="flex h-8 items-center rounded-md border bg-background p-0.5" role="radiogroup" aria-label="Estado de la venta">
                                    {ESTADOS.map((e) => (
                                        <button
                                            key={e.value}
                                            type="button"
                                            role="radio"
                                            aria-checked={filtroEstado === e.value}
                                            onClick={() => setFiltroEstado(e.value)}
                                            className={cn(
                                                'flex h-full items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                                                filtroEstado === e.value ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                            )}
                                        >
                                            {e.label}
                                            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{conteo[e.value]}</span>
                                        </button>
                                    ))}
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 text-xs text-muted-foreground"
                                    onClick={() => setOrdenVentas((p) => (p === 'desc' ? 'asc' : 'desc'))}
                                    title="Cambiar el orden por número de venta"
                                >
                                    {ordenVentas === 'desc' ? <ArrowDownWideNarrow className="h-3.5 w-3.5" /> : <ArrowUpNarrowWide className="h-3.5 w-3.5" />}
                                    {ordenVentas === 'desc' ? 'Más recientes primero' : 'Más antiguas primero'}
                                </Button>
                            </div>

                            {ventasFiltradas.length === 0 ? (
                                <div className="px-4 py-10 text-center">
                                    <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                        <PackageSearch className="h-4 w-4" />
                                    </span>
                                    <p className="text-sm font-medium">Sin ventas</p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        {ventas.length === 0 ? 'Este producto no tiene ventas en el período seleccionado.' : 'Ninguna venta coincide con el estado elegido.'}
                                    </p>
                                </div>
                            ) : (
                                <div className="max-h-[calc(100vh-360px)] overflow-auto">
                                    <table className="w-full border-collapse text-xs">
                                        <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                            <tr className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                                <th scope="col" className="px-3 py-2 text-left font-medium">Venta</th>
                                                <th scope="col" className="hidden px-3 py-2 text-left font-medium md:table-cell">Fecha</th>
                                                <th scope="col" className="px-3 py-2 text-left font-medium">Cliente</th>
                                                <th scope="col" className="hidden px-3 py-2 text-left font-medium lg:table-cell">Vendedor</th>
                                                <th scope="col" className="px-3 py-2 text-right font-medium">Cantidad</th>
                                                <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">Devuelta</th>
                                                <th scope="col" className="hidden px-3 py-2 text-right font-medium md:table-cell">Precio unit.</th>
                                                <th scope="col" className="px-3 py-2 text-right font-medium">Monto neto</th>
                                                <th scope="col" className="px-3 py-2 text-left font-medium">Estado</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {ventasFiltradas.map((v, i) => {
                                                const anulada = v.estado?.toLowerCase() === 'anulado';
                                                const aprobada = v.estado?.toLowerCase() === 'aprobado';
                                                return (
                                                    <tr key={`${v.venta_id}-${v.detalle_id}-${i}`} className={cn('transition-colors hover:bg-muted/40', anulada && 'text-muted-foreground')}>
                                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                                            <a
                                                                href={`/ventas/${v.venta_id}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center gap-1 font-medium hover:underline"
                                                                title="Abrir venta en otra pestaña"
                                                            >
                                                                {v.numero_venta || `#${v.venta_id}`}
                                                                <ExternalLink className="h-3 w-3 text-muted-foreground" />
                                                            </a>
                                                            <span className="block font-mono text-[10px] text-muted-foreground tabular-nums">#{v.venta_id}</span>
                                                        </td>
                                                        <td className="hidden px-3 py-1.5 whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">{v.fecha}</td>
                                                        <td className="max-w-[16rem] px-3 py-1.5">
                                                            <span className="block truncate" title={v.cliente}>
                                                                {v.cliente}
                                                            </span>
                                                            <span className="block text-[10px] text-muted-foreground tabular-nums md:hidden">{v.fecha}</span>
                                                        </td>
                                                        <td className="hidden px-3 py-1.5 text-muted-foreground lg:table-cell">{v.vendedor || '—'}</td>
                                                        <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatCantidad(v.cantidad_vendida)}</td>
                                                        <td
                                                            className={cn(
                                                                'hidden px-3 py-1.5 text-right font-mono tabular-nums sm:table-cell',
                                                                v.cantidad_devuelta > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground/50',
                                                            )}
                                                        >
                                                            {v.cantidad_devuelta > 0 ? formatCantidad(v.cantidad_devuelta) : '—'}
                                                        </td>
                                                        <td className="hidden px-3 py-1.5 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
                                                            {formatMoneda(v.precio_unitario)}
                                                        </td>
                                                        <td className={cn('px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums', anulada && 'line-through')}>
                                                            {formatMoneda(v.monto_neto)}
                                                        </td>
                                                        <td className="px-3 py-1.5">
                                                            <span
                                                                className={cn(
                                                                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
                                                                    aprobada
                                                                        ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400'
                                                                        : anulada
                                                                          ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400'
                                                                          : 'bg-muted/50 text-muted-foreground',
                                                                )}
                                                            >
                                                                {aprobada ? <CheckCircle2 className="h-3 w-3" /> : anulada ? <XCircle className="h-3 w-3" /> : null}
                                                                {v.estado}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        {/* Totales de las filas visibles (respetan el filtro de estado) */}
                                        <tfoot className="sticky bottom-0 border-t bg-muted/80 font-semibold backdrop-blur">
                                            <tr>
                                                {/* Cada celda sigue la visibilidad de su columna para no desalinear */}
                                                <td className="px-3 py-2 whitespace-nowrap">Total</td>
                                                <td className="hidden md:table-cell" />
                                                <td className="px-3 py-2 text-muted-foreground">
                                                    {ventasFiltradas.length} {ventasFiltradas.length === 1 ? 'venta' : 'ventas'}
                                                </td>
                                                <td className="hidden lg:table-cell" />
                                                <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCantidad(kpi.vendida)}</td>
                                                <td className="hidden px-3 py-2 text-right font-mono tabular-nums sm:table-cell">{formatCantidad(kpi.devuelta)}</td>
                                                <td className="hidden md:table-cell" />
                                                <td className="px-3 py-2 text-right font-mono whitespace-nowrap tabular-nums">{formatMoneda(kpi.montoNeto)}</td>
                                                <td />
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="rounded-lg border border-dashed bg-card px-4 py-12 text-center">
                        <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                            <Search className="h-4 w-4" />
                        </span>
                        <p className="text-sm font-medium">Elige un producto</p>
                        <p className="mt-1 text-xs text-muted-foreground">Busca un producto y, si quieres, una fecha o rango para ver sus ventas.</p>
                    </div>
                )}
            </div>
        </AppLayout>
    );
}
