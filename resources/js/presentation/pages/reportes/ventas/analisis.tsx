import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { agregarHojaDatos, descargarWorkbook, type ColumnaExcel, type MetaExcel } from '@/presentation/components/reportes/excel-reporte';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Head, router, usePage } from '@inertiajs/react';
import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip, type ChartOptions } from 'chart.js';
import ExcelJS from 'exceljs';
import {
    ArrowDownRight,
    ArrowUpRight,
    Ban,
    Boxes,
    FileText,
    Info,
    Loader2,
    Receipt,
    RotateCcw,
    Search,
    Sheet,
    ShoppingBag,
    Users,
    Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { toast } from 'sonner';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

// ───────────────────────────── Tipos ─────────────────────────────
interface Kpis {
    ventas: number;
    total: number;
    ticket: number;
    unidades: number;
    clientes: number;
    descuentos: number;
    anuladas: number;
    anuladas_monto: number;
}
interface PuntoSerie {
    periodo: string;
    etiqueta: string;
    ventas: number;
    total: number;
    ticket: number;
    anuladas: number;
}
interface Vendedor {
    id: number | null;
    nombre: string;
    ventas: number;
    total: number;
    ticket: number;
    clientes: number;
    anuladas: number;
    anuladas_monto: number;
    participacion: number;
}
interface Atributo {
    id: number | null;
    nombre: string;
    monto: number;
    unidades: number;
    ventas: number;
    productos: number;
    participacion: number;
}
interface Pago {
    id: number | null;
    nombre: string;
    es_credito: boolean;
    ventas: number;
    total: number;
    ticket: number;
    participacion: number;
}
interface Props {
    filtros: {
        fecha_desde: string;
        fecha_hasta: string;
        agrupacion: 'auto' | 'dia' | 'semana' | 'mes';
        agrupacion_efectiva: 'dia' | 'semana' | 'mes';
        usuario_id: number | null;
        tipo_pago_id: number | null;
    };
    datos: {
        kpis: Kpis;
        anterior: { desde: string; hasta: string; total: number; ventas: number; ticket: number; var_total: number | null; var_ventas: number | null; var_ticket: number | null };
        serie: PuntoSerie[];
        vendedores: Vendedor[];
        categorias: Atributo[];
        marcas: Atributo[];
        pagos: Pago[];
    };
    usuarios: Array<{ id: number; name: string }>;
    tiposPago: Array<{ id: number; nombre: string }>;
    empresaNombre?: string | null;
}

type Vista = 'resumen' | 'vendedores' | 'categorias' | 'pagos';

// ───────────────────────────── Formato ─────────────────────────────
const fBs = (v: number) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(v || 0);
const fNum = (v: number) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(v || 0);
const fFecha = (iso: string) => {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Detecta el modo oscuro (clase .dark en <html>) y reacciona al cambiarlo. */
function useModoOscuro() {
    const [oscuro, setOscuro] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
    useEffect(() => {
        const el = document.documentElement;
        const obs = new MutationObserver(() => setOscuro(el.classList.contains('dark')));
        obs.observe(el, { attributes: true, attributeFilter: ['class'] });
        return () => obs.disconnect();
    }, []);
    return oscuro;
}

/** Variación vs período anterior: flecha + % (nunca solo color). */
function Delta({ valor, invertir = false }: { valor: number | null; invertir?: boolean }) {
    if (valor === null) return <span className="text-muted-foreground">sin datos previos</span>;
    const sube = valor > 0;
    const bueno = invertir ? !sube : sube;
    const Icon = sube ? ArrowUpRight : ArrowDownRight;
    if (valor === 0) return <span className="text-muted-foreground">igual que el período anterior</span>;
    return (
        <span className={cn('inline-flex items-center gap-0.5 font-medium', bueno ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400')}>
            <Icon className="h-3 w-3" />
            {sube ? '+' : ''}
            {valor.toFixed(1)}% <span className="font-normal text-muted-foreground">vs anterior</span>
        </span>
    );
}

/** Barra fina de participación (un solo tono). */
function Participacion({ valor }: { valor: number }) {
    return (
        <div className="flex items-center justify-end gap-2">
            <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-muted sm:block" aria-hidden>
                <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, Math.max(0, valor))}%` }} />
            </div>
            <span className="w-12 text-right font-mono tabular-nums">{valor.toFixed(1)}%</span>
        </div>
    );
}

const th = 'px-3 py-2 font-medium whitespace-nowrap';
const td = 'px-3 py-1.5';

export default function AnalisisVentas({ filtros, datos, usuarios, tiposPago, empresaNombre }: Props) {
    const { auth } = usePage<{ auth?: { user?: { name?: string } } }>().props;
    const oscuro = useModoOscuro();

    const [desde, setDesde] = useState(filtros.fecha_desde);
    const [hasta, setHasta] = useState(filtros.fecha_hasta);
    const [agrupacion, setAgrupacion] = useState(filtros.agrupacion);
    const [usuarioId, setUsuarioId] = useState(filtros.usuario_id ? String(filtros.usuario_id) : '');
    const [tipoPagoId, setTipoPagoId] = useState(filtros.tipo_pago_id ? String(filtros.tipo_pago_id) : '');
    const [vista, setVista] = useState<Vista>('resumen');
    const [cargando, setCargando] = useState(false);
    const [exportando, setExportando] = useState<'pdf' | 'excel' | null>(null);

    const { kpis, anterior, serie, vendedores, categorias, marcas, pagos } = datos;
    const rangoInvertido = Boolean(desde && hasta && desde > hasta);

    const aplicar = (extra: Partial<{ desde: string; hasta: string; agrupacion: string }> = {}) => {
        const p: Record<string, string> = {
            fecha_desde: extra.desde ?? desde,
            fecha_hasta: extra.hasta ?? hasta,
            agrupacion: extra.agrupacion ?? agrupacion,
        };
        if (usuarioId) p.usuario_id = usuarioId;
        if (tipoPagoId) p.tipo_pago_id = tipoPagoId;
        router.get('/reportes/ventas/analisis', p, { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });
    };

    const rapido = (clave: 'mes' | 'mes_anterior' | '30' | 'anio') => {
        const hoy = new Date();
        let a: Date, b: Date;
        if (clave === 'mes') [a, b] = [new Date(hoy.getFullYear(), hoy.getMonth(), 1), hoy];
        else if (clave === 'mes_anterior') [a, b] = [new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1), new Date(hoy.getFullYear(), hoy.getMonth(), 0)];
        else if (clave === '30') [a, b] = [new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 29), hoy];
        else [a, b] = [new Date(hoy.getFullYear(), 0, 1), hoy];
        setDesde(iso(a));
        setHasta(iso(b));
        aplicar({ desde: iso(a), hasta: iso(b) });
    };

    const limpiar = () => {
        setUsuarioId('');
        setTipoPagoId('');
        setAgrupacion('auto');
        router.get('/reportes/ventas/analisis');
    };

    const periodoTexto = `${fFecha(filtros.fecha_desde)} – ${fFecha(filtros.fecha_hasta)}`;
    const agrupTexto = { dia: 'por día', semana: 'por semana', mes: 'por mes' }[filtros.agrupacion_efectiva];
    const filtrosTexto = [
        `Período: ${periodoTexto}`,
        `Agrupación: ${agrupTexto}`,
        ...(filtros.usuario_id ? [`Vendedor: ${usuarios.find((u) => u.id === filtros.usuario_id)?.name ?? filtros.usuario_id}`] : []),
        ...(filtros.tipo_pago_id ? [`Pago: ${tiposPago.find((t) => t.id === filtros.tipo_pago_id)?.nombre ?? filtros.tipo_pago_id}`] : []),
    ];

    // ── Gráfico: una serie (monto vendido), un tono por modo; ventas y ticket en el tooltip ──
    const colorBarra = oscuro ? '#60a5fa' : '#1e3a5f';
    const chartData = useMemo(
        () => ({
            labels: serie.map((s) => s.etiqueta),
            datasets: [{ label: 'Vendido', data: serie.map((s) => s.total), backgroundColor: colorBarra, borderRadius: 4, maxBarThickness: 28, borderSkipped: 'bottom' as const }],
        }),
        [serie, colorBarra],
    );
    const chartOptions: ChartOptions<'bar'> = useMemo(
        () => ({
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        title: (items) => {
                            const p = serie[items[0].dataIndex];
                            return p ? `${p.etiqueta} (${fFecha(p.periodo)})` : '';
                        },
                        label: (item) => {
                            const p = serie[item.dataIndex];
                            return [`Vendido: ${fBs(p.total)}`, `Ventas: ${fNum(p.ventas)}`, `Ticket: ${fBs(p.ticket)}`, ...(p.anuladas ? [`Anuladas: ${p.anuladas}`] : [])];
                        },
                    },
                },
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: oscuro ? '#94a3b8' : '#64748b', font: { size: 10 }, maxRotation: 0, autoSkipPadding: 8 } },
                y: {
                    beginAtZero: true,
                    grid: { color: oscuro ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.12)' },
                    border: { display: false },
                    ticks: { color: oscuro ? '#94a3b8' : '#64748b', font: { size: 10 }, callback: (v) => new Intl.NumberFormat('es-BO', { notation: 'compact' }).format(Number(v)) },
                },
            },
        }),
        [serie, oscuro],
    );

    // ── Exportación ──
    const exportarPdf = async () => {
        setExportando('pdf');
        try {
            const params = new URLSearchParams(window.location.search);
            if (!params.get('fecha_desde')) params.set('fecha_desde', filtros.fecha_desde);
            if (!params.get('fecha_hasta')) params.set('fecha_hasta', filtros.fecha_hasta);
            const r = await fetch(`/reportes/ventas/analisis/pdf?${params}`, { headers: { Accept: 'application/pdf' } });
            if (!r.ok || !(r.headers.get('content-type') ?? '').includes('pdf')) throw new Error(`HTTP ${r.status}`);
            const url = URL.createObjectURL(await r.blob());
            const a = document.createElement('a');
            a.href = url;
            a.download = `analisis_ventas_${filtros.fecha_desde}_${filtros.fecha_hasta}.pdf`;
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
                titulo: 'Análisis de ventas',
                empresa: empresaNombre,
                usuario: auth?.user?.name,
                generado: new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }),
                filtros: filtrosTexto,
            };
            const wb = new ExcelJS.Workbook();
            wb.creator = auth?.user?.name ?? 'Sistema';
            const colsSerie: ColumnaExcel[] = [
                { key: 'etiqueta', label: 'Período', type: 'text', width: 14 },
                { key: 'periodo', label: 'Desde', type: 'text', width: 12 },
                { key: 'ventas', label: 'Ventas', type: 'int', width: 10, total: true },
                { key: 'total', label: 'Vendido', type: 'money', width: 14, total: true },
                { key: 'ticket', label: 'Ticket prom.', type: 'money', width: 13 },
                { key: 'anuladas', label: 'Anuladas', type: 'int', width: 10, total: true },
            ];
            agregarHojaDatos(wb, 'Resumen', colsSerie, serie.map((s) => ({ ...s, periodo: fFecha(s.periodo) })), { ...meta, titulo: 'Análisis de ventas — resumen por período' });
            agregarHojaDatos(
                wb,
                'Vendedores',
                [
                    { key: 'nombre', label: 'Vendedor', type: 'text', width: 26 },
                    { key: 'ventas', label: 'Ventas', type: 'int', width: 10, total: true },
                    { key: 'total', label: 'Vendido', type: 'money', width: 14, total: true },
                    { key: 'ticket', label: 'Ticket prom.', type: 'money', width: 13 },
                    { key: 'clientes', label: 'Clientes', type: 'int', width: 10 },
                    { key: 'participacion', label: '% del total', type: 'qty', width: 11 },
                    { key: 'anuladas', label: 'Anuladas', type: 'int', width: 10, total: true },
                    { key: 'anuladas_monto', label: 'Monto anulado', type: 'money', width: 14, total: true },
                ],
                vendedores,
                { ...meta, titulo: 'Análisis de ventas — vendedores' },
            );
            const colsAtr = (nombre: string): ColumnaExcel[] => [
                { key: 'nombre', label: nombre, type: 'text', width: 28 },
                { key: 'monto', label: 'Vendido', type: 'money', width: 14, total: true },
                { key: 'unidades', label: 'Unidades', type: 'qty', width: 12, total: true },
                { key: 'ventas', label: 'Ventas', type: 'int', width: 10 },
                { key: 'productos', label: 'Productos', type: 'int', width: 11 },
                { key: 'participacion', label: '% del total', type: 'qty', width: 11 },
            ];
            agregarHojaDatos(wb, 'Categorías', colsAtr('Categoría'), categorias, { ...meta, titulo: 'Análisis de ventas — categorías' });
            agregarHojaDatos(wb, 'Marcas', colsAtr('Marca'), marcas, { ...meta, titulo: 'Análisis de ventas — marcas' });
            agregarHojaDatos(
                wb,
                'Formas de pago',
                [
                    { key: 'nombre', label: 'Forma de pago', type: 'text', width: 22 },
                    { key: 'ventas', label: 'Ventas', type: 'int', width: 10, total: true },
                    { key: 'total', label: 'Vendido', type: 'money', width: 14, total: true },
                    { key: 'ticket', label: 'Ticket prom.', type: 'money', width: 13 },
                    { key: 'participacion', label: '% del total', type: 'qty', width: 11 },
                ],
                pagos,
                { ...meta, titulo: 'Análisis de ventas — formas de pago' },
            );
            await descargarWorkbook(wb, `analisis_ventas_${filtros.fecha_desde}_${filtros.fecha_hasta}.xlsx`);
            toast.success('Excel descargado (5 hojas)');
        } catch (e) {
            console.error(e);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(null);
        }
    };

    const VISTAS: { v: Vista; l: string }[] = [
        { v: 'resumen', l: 'Resumen' },
        { v: 'vendedores', l: 'Vendedores' },
        { v: 'categorias', l: 'Categorías y marcas' },
        { v: 'pagos', l: 'Formas de pago' },
    ];

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Análisis de ventas', href: '#' },
            ]}
        >
            <Head title="Análisis de ventas" />

            <div className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Análisis de ventas</h1>
                        <p className="text-sm text-muted-foreground">
                            Ventas aprobadas y facturadas · {periodoTexto} · {agrupTexto}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" className="h-8" onClick={exportarPdf} disabled={exportando !== null || kpis.ventas === 0}>
                            {exportando === 'pdf' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                            PDF
                        </Button>
                        <Button variant="outline" size="sm" className="h-8" onClick={exportarExcel} disabled={exportando !== null || kpis.ventas === 0}>
                            {exportando === 'excel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sheet className="h-3.5 w-3.5" />}
                            Excel
                        </Button>
                    </div>
                </div>

                {/* Filtros (una fila) */}
                <form
                    className="rounded-lg border bg-card p-3 shadow-xs"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!rangoInvertido) aplicar();
                    }}
                >
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-12 lg:items-end">
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="a_desde" className="text-xs font-medium text-muted-foreground">
                                Desde
                            </Label>
                            <Input id="a_desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="a_hasta" className="text-xs font-medium text-muted-foreground">
                                Hasta
                            </Label>
                            <Input id="a_hasta" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="col-span-2 grid gap-1.5 lg:col-span-3">
                            <span className="text-xs font-medium text-muted-foreground">Agrupar</span>
                            <div className="flex h-9 items-center rounded-md border bg-background p-0.5" role="radiogroup" aria-label="Agrupar por">
                                {(
                                    [
                                        ['auto', 'Auto'],
                                        ['dia', 'Día'],
                                        ['semana', 'Semana'],
                                        ['mes', 'Mes'],
                                    ] as const
                                ).map(([v, l]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        role="radio"
                                        aria-checked={agrupacion === v}
                                        onClick={() => {
                                            setAgrupacion(v);
                                            aplicar({ agrupacion: v });
                                        }}
                                        className={cn(
                                            'h-full flex-1 rounded px-2 text-xs font-medium transition-colors',
                                            agrupacion === v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        {l}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="a_vendedor" className="text-xs font-medium text-muted-foreground">
                                Vendedor
                            </Label>
                            <select id="a_vendedor" value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs">
                                <option value="">Todos</option>
                                {usuarios.map((u) => (
                                    <option key={u.id} value={u.id}>
                                        {u.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="grid gap-1.5 lg:col-span-2">
                            <Label htmlFor="a_pago" className="text-xs font-medium text-muted-foreground">
                                Forma de pago
                            </Label>
                            <select id="a_pago" value={tipoPagoId} onChange={(e) => setTipoPagoId(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs">
                                <option value="">Todas</option>
                                {tiposPago.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.nombre}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="col-span-2 flex items-center gap-1.5 lg:col-span-1">
                            <Button type="submit" size="sm" className="h-9 flex-1" disabled={cargando || rangoInvertido} title="Aplicar">
                                {cargando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                                <span className="lg:sr-only">Aplicar</span>
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-9 w-9 shrink-0 p-0" onClick={limpiar} title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2">
                        <span className="text-[11px] text-muted-foreground">Rápido:</span>
                        {(
                            [
                                ['mes', 'Este mes'],
                                ['mes_anterior', 'Mes anterior'],
                                ['30', 'Últimos 30 días'],
                                ['anio', 'Este año'],
                            ] as const
                        ).map(([k, l]) => (
                            <button key={k} type="button" onClick={() => rapido(k)} className="rounded-md border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                                {l}
                            </button>
                        ))}
                        {rangoInvertido && <span className="ml-auto text-xs text-red-600 dark:text-red-400">"Desde" no puede ser posterior a "Hasta".</span>}
                    </div>
                </form>

                {/* Indicadores */}
                <BentoGrid className="grid-cols-2 md:grid-cols-6 lg:grid-cols-12">
                    <StatTile label="Total vendido" value={fBs(kpis.total)} hint={<Delta valor={anterior.var_total} />} icon={Wallet} className="md:col-span-2" />
                    <StatTile label="Ventas" value={fNum(kpis.ventas)} hint={<Delta valor={anterior.var_ventas} />} icon={Receipt} className="md:col-span-2" />
                    <StatTile label="Ticket promedio" value={fBs(kpis.ticket)} hint={<Delta valor={anterior.var_ticket} />} icon={ShoppingBag} className="md:col-span-2" />
                    <StatTile label="Unidades vendidas" value={fNum(kpis.unidades)} icon={Boxes} className="md:col-span-2" />
                    <StatTile label="Clientes distintos" value={fNum(kpis.clientes)} icon={Users} className="md:col-span-2" />
                    <StatTile
                        label="Anuladas"
                        value={<span className={kpis.anuladas > 0 ? 'text-red-700 dark:text-red-400' : undefined}>{fNum(kpis.anuladas)}</span>}
                        hint={kpis.anuladas > 0 ? `${fBs(kpis.anuladas_monto)} no cuentan en el total` : 'Ninguna en el período'}
                        icon={Ban}
                        className="md:col-span-2"
                    />
                </BentoGrid>
                <p className="-mt-1 text-[11px] text-muted-foreground">
                    Comparado con el período anterior de igual duración ({fFecha(anterior.desde)} – {fFecha(anterior.hasta)}: {fBs(anterior.total)} en {fNum(anterior.ventas)} ventas).
                </p>

                {/* Vistas */}
                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                        <div className="flex h-8 items-center overflow-x-auto rounded-md border bg-background p-0.5" role="tablist" aria-label="Vista">
                            {VISTAS.map((t) => (
                                <button
                                    key={t.v}
                                    type="button"
                                    role="tab"
                                    aria-selected={vista === t.v}
                                    onClick={() => setVista(t.v)}
                                    className={cn(
                                        'h-full shrink-0 rounded px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                                        vista === t.v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {t.l}
                                </button>
                            ))}
                        </div>
                    </div>

                    {kpis.ventas === 0 && kpis.anuladas === 0 ? (
                        <div className="px-4 py-12 text-center">
                            <p className="text-sm font-medium">Sin ventas en el período</p>
                            <p className="mt-1 text-xs text-muted-foreground">Prueba con otro rango de fechas o quita los filtros.</p>
                        </div>
                    ) : (
                        <>
                            {vista === 'resumen' && (
                                <div className="flex flex-col">
                                    <div className="h-64 px-3 pt-3" role="img" aria-label={`Monto vendido ${agrupTexto}`}>
                                        <Bar data={chartData} options={chartOptions} />
                                    </div>
                                    <div className="max-h-[22rem] overflow-auto border-t">
                                        <table className="w-full border-collapse text-xs">
                                            <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                                <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                                    <th className={cn(th, 'text-left')}>Período</th>
                                                    <th className={cn(th, 'text-right')}>Ventas</th>
                                                    <th className={cn(th, 'text-right')}>Vendido</th>
                                                    <th className={cn(th, 'hidden text-right sm:table-cell')}>Ticket prom.</th>
                                                    <th className={cn(th, 'hidden text-right md:table-cell')}>Anuladas</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {serie.map((s) => (
                                                    <tr key={s.periodo} className={cn('hover:bg-muted/40', s.ventas === 0 && 'text-muted-foreground')}>
                                                        <td className={td}>
                                                            {s.etiqueta}
                                                            {filtros.agrupacion_efectiva !== 'dia' && <span className="ml-1.5 text-[10px] text-muted-foreground">desde {fFecha(s.periodo)}</span>}
                                                        </td>
                                                        <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(s.ventas)}</td>
                                                        <td className={cn(td, 'text-right font-mono font-semibold whitespace-nowrap tabular-nums')}>{fBs(s.total)}</td>
                                                        <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums sm:table-cell')}>{s.ventas ? fBs(s.ticket) : '—'}</td>
                                                        <td className={cn(td, 'hidden text-right font-mono tabular-nums md:table-cell', s.anuladas > 0 ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground/50')}>
                                                            {s.anuladas || '—'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                            <tfoot className="sticky bottom-0 border-t bg-muted/80 font-semibold backdrop-blur">
                                                <tr>
                                                    <td className={td}>Total</td>
                                                    <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(kpis.ventas)}</td>
                                                    <td className={cn(td, 'text-right font-mono whitespace-nowrap tabular-nums')}>{fBs(kpis.total)}</td>
                                                    <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums sm:table-cell')}>{fBs(kpis.ticket)}</td>
                                                    <td className={cn(td, 'hidden text-right font-mono tabular-nums md:table-cell')}>{kpis.anuladas}</td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {vista === 'vendedores' && (
                                <div className="overflow-auto">
                                    <table className="w-full border-collapse text-xs">
                                        <thead className="border-b bg-muted/60">
                                            <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                                <th className={cn(th, 'text-left')}>Vendedor</th>
                                                <th className={cn(th, 'text-right')}>Ventas</th>
                                                <th className={cn(th, 'text-right')}>Vendido</th>
                                                <th className={cn(th, 'hidden text-right md:table-cell')}>Ticket prom.</th>
                                                <th className={cn(th, 'hidden text-right lg:table-cell')}>Clientes</th>
                                                <th className={cn(th, 'hidden text-right sm:table-cell')}>% del total</th>
                                                <th className={cn(th, 'hidden text-right md:table-cell')}>Anuladas</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {vendedores.map((v) => (
                                                <tr key={v.id ?? 'sin'} className="hover:bg-muted/40">
                                                    <td className={cn(td, 'font-medium')}>{v.nombre}</td>
                                                    <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(v.ventas)}</td>
                                                    <td className={cn(td, 'text-right font-mono font-semibold whitespace-nowrap tabular-nums')}>{fBs(v.total)}</td>
                                                    <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums md:table-cell')}>{v.ventas ? fBs(v.ticket) : '—'}</td>
                                                    <td className={cn(td, 'hidden text-right font-mono tabular-nums lg:table-cell')}>{fNum(v.clientes)}</td>
                                                    <td className={cn(td, 'hidden sm:table-cell')}>
                                                        <Participacion valor={v.participacion} />
                                                    </td>
                                                    <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums md:table-cell', v.anuladas ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground/50')}>
                                                        {v.anuladas ? `${v.anuladas} · ${fBs(v.anuladas_monto)}` : '—'}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    <p className="flex items-center gap-1.5 border-t px-3 py-2 text-[11px] text-muted-foreground">
                                        <Info className="h-3 w-3 shrink-0" />
                                        Vendedor = usuario que registró la venta.
                                    </p>
                                </div>
                            )}

                            {vista === 'categorias' && (
                                <div className="grid lg:grid-cols-2 lg:divide-x">
                                    {(
                                        [
                                            ['Categoría', categorias],
                                            ['Marca', marcas],
                                        ] as const
                                    ).map(([titulo, filas]) => (
                                        <div key={titulo} className="min-w-0">
                                            <div className="border-b bg-muted/30 px-3 py-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                                {titulo === 'Categoría' ? 'Categorías' : 'Marcas'} · {filas.length}
                                            </div>
                                            <div className="max-h-[26rem] overflow-auto">
                                                <table className="w-full border-collapse text-xs">
                                                    <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                                        <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                                            <th className={cn(th, 'text-left')}>{titulo}</th>
                                                            <th className={cn(th, 'hidden text-right sm:table-cell')}>Unidades</th>
                                                            <th className={cn(th, 'text-right')}>Vendido</th>
                                                            <th className={cn(th, 'text-right')}>%</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y">
                                                        {filas.map((f) => (
                                                            <tr key={f.id ?? 'sin'} className="hover:bg-muted/40">
                                                                <td className={cn(td, 'max-w-[14rem]')}>
                                                                    <span className={cn('block truncate', f.id === null ? 'text-muted-foreground italic' : 'font-medium')} title={f.nombre}>
                                                                        {f.nombre}
                                                                    </span>
                                                                    <span className="block text-[10px] text-muted-foreground">
                                                                        {f.productos} productos · {f.ventas} ventas
                                                                    </span>
                                                                </td>
                                                                <td className={cn(td, 'hidden text-right font-mono tabular-nums sm:table-cell')}>{fNum(f.unidades)}</td>
                                                                <td className={cn(td, 'text-right font-mono font-semibold whitespace-nowrap tabular-nums')}>{fBs(f.monto)}</td>
                                                                <td className={td}>
                                                                    <Participacion valor={f.participacion} />
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    ))}
                                    <p className="flex items-center gap-1.5 border-t px-3 py-2 text-[11px] text-muted-foreground lg:col-span-2">
                                        <Info className="h-3 w-3 shrink-0" />
                                        Montos por línea de venta, antes de los descuentos aplicados a la venta completa
                                        {kpis.descuentos > 0 ? ` (${fBs(kpis.descuentos)} en el período)` : ''}. Por eso la suma puede superar el total vendido.
                                    </p>
                                </div>
                            )}

                            {vista === 'pagos' && (
                                <div className="overflow-auto">
                                    <table className="w-full border-collapse text-xs">
                                        <thead className="border-b bg-muted/60">
                                            <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                                <th className={cn(th, 'text-left')}>Forma de pago</th>
                                                <th className={cn(th, 'text-right')}>Ventas</th>
                                                <th className={cn(th, 'text-right')}>Vendido</th>
                                                <th className={cn(th, 'hidden text-right sm:table-cell')}>Ticket prom.</th>
                                                <th className={cn(th, 'text-right')}>% del total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {pagos.map((p) => (
                                                <tr key={p.id ?? 'sin'} className="hover:bg-muted/40">
                                                    <td className={cn(td, 'font-medium')}>
                                                        {p.nombre}
                                                        {p.es_credito && <span className="ml-1.5 rounded border bg-muted/50 px-1 text-[10px] font-normal text-muted-foreground">crédito</span>}
                                                    </td>
                                                    <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(p.ventas)}</td>
                                                    <td className={cn(td, 'text-right font-mono font-semibold whitespace-nowrap tabular-nums')}>{fBs(p.total)}</td>
                                                    <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums sm:table-cell')}>{fBs(p.ticket)}</td>
                                                    <td className={td}>
                                                        <Participacion valor={p.participacion} />
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot className="border-t bg-muted/80 font-semibold">
                                            <tr>
                                                <td className={td}>Total</td>
                                                <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(kpis.ventas)}</td>
                                                <td className={cn(td, 'text-right font-mono whitespace-nowrap tabular-nums')}>{fBs(kpis.total)}</td>
                                                <td className={cn(td, 'hidden text-right font-mono whitespace-nowrap tabular-nums sm:table-cell')}>{fBs(kpis.ticket)}</td>
                                                <td className={cn(td, 'text-right font-mono tabular-nums')}>100,0%</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                    <p className="flex items-center gap-1.5 border-t px-3 py-2 text-[11px] text-muted-foreground">
                                        <Info className="h-3 w-3 shrink-0" />
                                        "Mixto" agrupa ventas pagadas con más de una forma; el sistema no guarda cuánto fue de cada una.
                                    </p>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
