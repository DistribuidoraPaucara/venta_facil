import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { agregarHojaDatos, descargarWorkbook, type ColumnaExcel, type MetaExcel } from '@/presentation/components/reportes/excel-reporte';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Head, router, usePage } from '@inertiajs/react';
import ExcelJS from 'exceljs';
import { AlertCircle, Ban, Boxes, FileText, Info, Loader2, Receipt, RotateCcw, Search, Sheet, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface ClienteRanking {
    id: number;
    nombre: string;
    codigo_cliente: string | null;
    total_ventas: number;
    monto_total: number;
    total_productos: number;
    ticket: number;
    anuladas: number;
    monto_anulado: number;
    participacion?: number;
}

interface Props {
    topAprobadas: ClienteRanking[];
    topAnuladas: ClienteRanking[];
    topProductos: ClienteRanking[];
    menosProductos: ClienteRanking[];
    resumen: { clientes: number; ventas: number; monto: number; unidades: number; clientes_con_anuladas: number; anuladas: number } | null;
    filtros: { fecha_desde?: string; fecha_hasta?: string; limite?: number; categoria_cliente_id?: number | null };
    fecha_desde: string;
    fecha_hasta: string;
    categoriasClientes: Array<{ id: number; nombre: string }>;
    empresaNombre?: string | null;
    error?: string;
}

type Vista = 'monto' | 'mas' | 'menos' | 'anuladas';

const fBs = (v: number) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(v || 0);
const fNum = (v: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(v || 0);
const fFecha = (iso: string) => {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};

const VISTAS: { v: Vista; l: string; desc: string }[] = [
    { v: 'monto', l: 'Mayor compra', desc: 'Clientes que más compraron (monto)' },
    { v: 'mas', l: 'Más unidades', desc: 'Clientes que compraron más unidades' },
    { v: 'menos', l: 'Menos unidades', desc: 'Clientes con compras que menos unidades sumaron' },
    { v: 'anuladas', l: 'Anuladas', desc: 'Clientes con más ventas anuladas' },
];

export default function RankingClientes({ topAprobadas, topAnuladas, topProductos, menosProductos, resumen, filtros, fecha_desde, fecha_hasta, categoriasClientes = [], empresaNombre, error }: Props) {
    const { auth } = usePage<{ auth?: { user?: { name?: string } } }>().props;
    const [vista, setVista] = useState<Vista>('monto');
    const [desde, setDesde] = useState(filtros.fecha_desde || fecha_desde);
    const [hasta, setHasta] = useState(filtros.fecha_hasta || fecha_hasta);
    const [limite, setLimite] = useState(String(filtros.limite ?? 20));
    const [categoria, setCategoria] = useState(filtros.categoria_cliente_id ? String(filtros.categoria_cliente_id) : '');
    const [cargando, setCargando] = useState(false);
    const [exportando, setExportando] = useState<'pdf' | 'excel' | null>(null);

    const rangoInvertido = Boolean(desde && hasta && desde > hasta);
    const filas = { monto: topAprobadas, mas: topProductos, menos: menosProductos, anuladas: topAnuladas }[vista];
    const params = () => {
        const p: Record<string, string> = { fecha_desde: desde, fecha_hasta: hasta, limite };
        if (categoria) p.categoria_cliente_id = categoria;
        return p;
    };
    const aplicar = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (rangoInvertido) return;
        router.get('/reportes/ventas/ranking-clientes', params(), { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });
    };

    const periodo = `${fFecha(fecha_desde)} – ${fFecha(fecha_hasta)}`;
    const categoriaNombre = categoriasClientes.find((c) => String(c.id) === String(filtros.categoria_cliente_id))?.nombre;
    const filtrosTexto = [`Período: ${periodo}`, `Top ${filtros.limite ?? 20}`, `Categoría: ${categoriaNombre ?? 'todas'}`];

    const exportarPdf = async () => {
        setExportando('pdf');
        try {
            const q = new URLSearchParams({ ...params(), fecha_desde, fecha_hasta, exportar: 'pdf' });
            if (filtros.categoria_cliente_id) q.set('categoria_cliente_id', String(filtros.categoria_cliente_id));
            else q.delete('categoria_cliente_id');
            q.set('limite', String(filtros.limite ?? 20));
            const r = await fetch(`/reportes/ventas/ranking-clientes?${q}`, { headers: { Accept: 'application/pdf' } });
            if (!r.ok || !(r.headers.get('content-type') ?? '').includes('pdf')) throw new Error(`HTTP ${r.status}`);
            const url = URL.createObjectURL(await r.blob());
            const a = document.createElement('a');
            a.href = url;
            a.download = `ranking_clientes_${fecha_desde}_${fecha_hasta}.pdf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            toast.success('PDF descargado');
        } catch (e) {
            console.error(e);
            toast.error('No se pudo generar el PDF. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    const exportarExcel = async () => {
        setExportando('excel');
        try {
            const meta: MetaExcel = {
                titulo: 'Ranking de clientes',
                empresa: empresaNombre,
                usuario: auth?.user?.name,
                generado: new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }),
                filtros: filtrosTexto,
            };
            const cols: ColumnaExcel[] = [
                { key: 'puesto', label: '#', type: 'int', width: 6 },
                { key: 'nombre', label: 'Cliente', type: 'text', width: 32 },
                { key: 'codigo_cliente', label: 'Código', type: 'text', width: 12 },
                { key: 'total_ventas', label: 'Ventas', type: 'int', width: 10, total: true },
                { key: 'monto_total', label: 'Comprado', type: 'money', width: 14, total: true },
                { key: 'ticket', label: 'Ticket prom.', type: 'money', width: 13 },
                { key: 'total_productos', label: 'Unidades', type: 'qty', width: 12, total: true },
                { key: 'anuladas', label: 'Anuladas', type: 'int', width: 10, total: true },
                { key: 'monto_anulado', label: 'Monto anulado', type: 'money', width: 14, total: true },
            ];
            const wb = new ExcelJS.Workbook();
            wb.creator = auth?.user?.name ?? 'Sistema';
            const hojas: [string, ClienteRanking[], string][] = [
                ['Mayor compra', topAprobadas, 'clientes que más compraron'],
                ['Más unidades', topProductos, 'más unidades compradas'],
                ['Menos unidades', menosProductos, 'menos unidades compradas'],
                ['Anuladas', topAnuladas, 'más ventas anuladas'],
            ];
            hojas.forEach(([nombre, datos, sub]) =>
                agregarHojaDatos(
                    wb,
                    nombre,
                    cols,
                    datos.map((d, i) => ({ ...d, puesto: i + 1 })),
                    { ...meta, titulo: `Ranking de clientes — ${sub}` },
                ),
            );
            await descargarWorkbook(wb, `ranking_clientes_${fecha_desde}_${fecha_hasta}.xlsx`);
            toast.success('Excel descargado (4 hojas)');
        } catch (e) {
            console.error(e);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    const sinDatos = !resumen || (resumen.clientes === 0 && resumen.anuladas === 0);
    const th = 'px-3 py-2 font-medium whitespace-nowrap';
    const td = 'px-3 py-1.5';

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Ranking de clientes', href: '#' },
            ]}
        >
            <Head title="Ranking de clientes" />

            <div className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Ranking de clientes</h1>
                        <p className="text-sm text-muted-foreground">Ventas aprobadas y facturadas · {periodo} · sin "Cliente general"</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" className="h-8" onClick={exportarPdf} disabled={exportando !== null || sinDatos}>
                            {exportando === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                            PDF
                        </Button>
                        <Button variant="outline" size="sm" className="h-8" onClick={exportarExcel} disabled={exportando !== null || sinDatos}>
                            {exportando === 'excel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sheet className="h-3.5 w-3.5" />}
                            Excel
                        </Button>
                    </div>
                </div>

                {error && (
                    <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        {error}
                    </div>
                )}

                <form onSubmit={aplicar} className="rounded-lg border bg-card p-3 shadow-xs">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-12 lg:items-end">
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="r_desde" className="text-xs font-medium text-muted-foreground">
                                Desde
                            </Label>
                            <Input id="r_desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="r_hasta" className="text-xs font-medium text-muted-foreground">
                                Hasta
                            </Label>
                            <Input id="r_hasta" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="col-span-2 grid gap-1.5 lg:col-span-4">
                            <Label htmlFor="r_cat" className="text-xs font-medium text-muted-foreground">
                                Categoría de cliente
                            </Label>
                            <select id="r_cat" value={categoria} onChange={(e) => setCategoria(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs">
                                <option value="">Todas</option>
                                {categoriasClientes.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.nombre}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="r_lim" className="text-xs font-medium text-muted-foreground">
                                Mostrar
                            </Label>
                            <select id="r_lim" value={limite} onChange={(e) => setLimite(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs">
                                {[10, 20, 50, 100].map((n) => (
                                    <option key={n} value={n}>
                                        Top {n}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="flex items-center gap-1.5 lg:col-span-2">
                            <Button type="submit" size="sm" className="h-9 flex-1" disabled={cargando || rangoInvertido}>
                                {cargando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                                Aplicar
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-9 w-9 shrink-0 p-0" onClick={() => router.get('/reportes/ventas/ranking-clientes')} title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                    {rangoInvertido && <p className="mt-2 text-xs text-red-600 dark:text-red-400">"Desde" no puede ser posterior a "Hasta".</p>}
                </form>

                {resumen && (
                    <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-10">
                        <StatTile label="Clientes con compras" value={fNum(resumen.clientes)} icon={Users} className="md:col-span-2" />
                        <StatTile label="Ventas" value={fNum(resumen.ventas)} icon={Receipt} className="md:col-span-2" />
                        <StatTile label="Monto comprado" value={fBs(resumen.monto)} icon={Wallet} className="md:col-span-2" />
                        <StatTile label="Unidades" value={fNum(resumen.unidades)} icon={Boxes} className="md:col-span-2" />
                        <StatTile
                            label="Anuladas"
                            value={<span className={resumen.anuladas ? 'text-red-700 dark:text-red-400' : undefined}>{fNum(resumen.anuladas)}</span>}
                            hint={`${resumen.clientes_con_anuladas} clientes`}
                            icon={Ban}
                            className="col-span-2 md:col-span-2"
                        />
                    </BentoGrid>
                )}

                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                        <div className="flex h-8 items-center overflow-x-auto rounded-md border bg-background p-0.5" role="tablist" aria-label="Ranking">
                            {VISTAS.map((t) => (
                                <button
                                    key={t.v}
                                    type="button"
                                    role="tab"
                                    aria-selected={vista === t.v}
                                    onClick={() => setVista(t.v)}
                                    className={cn('h-full shrink-0 rounded px-2.5 text-xs font-medium whitespace-nowrap transition-colors', vista === t.v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
                                >
                                    {t.l}
                                </button>
                            ))}
                        </div>
                        <span className="text-xs text-muted-foreground">{VISTAS.find((t) => t.v === vista)?.desc}</span>
                    </div>

                    {filas.length === 0 ? (
                        <div className="px-4 py-10 text-center">
                            <p className="text-sm font-medium">Sin clientes en este ranking</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {vista === 'anuladas' ? 'Ningún cliente tiene ventas anuladas en el período.' : 'No hay ventas a clientes identificados en el período (las de "Cliente general" no cuentan).'}
                            </p>
                        </div>
                    ) : (
                        <div className="max-h-[calc(100vh-380px)] overflow-auto">
                            <table className="w-full border-collapse text-xs">
                                <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                    <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                        <th className={cn(th, 'w-10 text-right')}>#</th>
                                        <th className={cn(th, 'text-left')}>Cliente</th>
                                        <th className={cn(th, 'text-right')}>Ventas</th>
                                        <th className={cn(th, 'text-right', vista === 'monto' && 'text-foreground')}>Comprado</th>
                                        <th className={cn(th, 'hidden text-right md:table-cell')}>Ticket prom.</th>
                                        <th className={cn(th, 'hidden text-right sm:table-cell', (vista === 'mas' || vista === 'menos') && 'text-foreground')}>Unidades</th>
                                        <th className={cn(th, 'hidden text-right lg:table-cell', vista === 'anuladas' && 'text-foreground')}>Anuladas</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((c, i) => (
                                        <tr key={c.id} className="hover:bg-muted/40">
                                            <td className={cn(td, 'text-right font-mono text-muted-foreground tabular-nums')}>{i + 1}</td>
                                            <td className={cn(td, 'max-w-[18rem]')}>
                                                <span className="block truncate font-medium" title={c.nombre}>
                                                    {c.nombre}
                                                </span>
                                                <span className="block font-mono text-[10px] text-muted-foreground">{c.codigo_cliente || `#${c.id}`}</span>
                                            </td>
                                            <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(c.total_ventas)}</td>
                                            <td className={cn(td, 'text-right font-mono whitespace-nowrap tabular-nums', vista === 'monto' && 'font-semibold')}>
                                                {fBs(c.monto_total)}
                                                {vista === 'monto' && c.participacion !== undefined && <span className="block text-[10px] font-normal text-muted-foreground">{c.participacion.toFixed(1)}% del total</span>}
                                            </td>
                                            <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums md:table-cell')}>{c.total_ventas ? fBs(c.ticket) : '—'}</td>
                                            <td className={cn(td, 'hidden text-right font-mono tabular-nums sm:table-cell', (vista === 'mas' || vista === 'menos') && 'font-semibold')}>{fNum(c.total_productos)}</td>
                                            <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums lg:table-cell', c.anuladas ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground/50')}>
                                                {c.anuladas ? `${c.anuladas} · ${fBs(c.monto_anulado)}` : '—'}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    <p className="flex items-center gap-1.5 border-t px-3 py-2 text-[11px] text-muted-foreground">
                        <Info className="h-3 w-3 shrink-0" />
                        Las ventas a "Cliente general" no se incluyen: no identifican a un cliente.
                    </p>
                </div>
            </div>
        </AppLayout>
    );
}
