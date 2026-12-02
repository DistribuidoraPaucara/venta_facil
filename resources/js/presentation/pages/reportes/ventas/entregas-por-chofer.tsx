import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { agregarHojaDatos, descargarWorkbook, type ColumnaExcel } from '@/presentation/components/reportes/excel-reporte';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Head, router, usePage } from '@inertiajs/react';
import ExcelJS from 'exceljs';
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, PackageCheck, RotateCcw, Search, Sheet, Truck, Wallet } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface ChoferStats {
    chofer_id: number;
    chofer_nombre: string;
    total_confirmaciones: number;
    completas: number;
    con_novedad: number;
    con_problemas: number;
    dinero_recibido: number;
}

interface Props {
    choferes: ChoferStats[];
    totales: { total_confirmaciones: number; total_completas: number; total_novedad: number; total_dinero: number };
    filtros: { fecha_desde?: string; fecha_hasta?: string; chofer_id?: number | string };
    choferesList: Array<{ id: number; name: string }>;
    fecha_desde: string;
    fecha_hasta: string;
    empresaNombre?: string | null;
    error?: string;
}

const fBs = (v: number) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(v || 0);
const fNum = (v: number) => new Intl.NumberFormat('es-BO').format(v || 0);
const fFecha = (iso?: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

export default function EntregasPorChofer({ choferes = [], totales, filtros = {}, choferesList = [], fecha_desde, fecha_hasta, empresaNombre, error }: Props) {
    const { auth } = usePage<{ auth?: { user?: { name?: string } } }>().props;
    const [desde, setDesde] = useState(filtros.fecha_desde || fecha_desde || '');
    const [hasta, setHasta] = useState(filtros.fecha_hasta || fecha_hasta || '');
    const [chofer, setChofer] = useState(filtros.chofer_id ? String(filtros.chofer_id) : '');
    const [cargando, setCargando] = useState(false);
    const [exportando, setExportando] = useState(false);

    const rangoInvertido = Boolean(desde && hasta && desde > hasta);
    const t = totales ?? { total_confirmaciones: 0, total_completas: 0, total_novedad: 0, total_dinero: 0 };
    const periodo = `${fFecha(fecha_desde)} – ${fFecha(fecha_hasta)}`;

    const aplicar = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (rangoInvertido) return;
        const p: Record<string, string> = { fecha_desde: desde, fecha_hasta: hasta };
        if (chofer) p.chofer_id = chofer;
        router.get('/reportes/ventas/entregas-por-chofer', p, { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });
    };

    const exportarExcel = async () => {
        setExportando(true);
        try {
            const cols: ColumnaExcel[] = [
                { key: 'chofer_nombre', label: 'Chofer', type: 'text', width: 28 },
                { key: 'total_confirmaciones', label: 'Entregas', type: 'int', width: 11, total: true },
                { key: 'completas', label: 'Completas', type: 'int', width: 11, total: true },
                { key: 'con_novedad', label: 'Con novedad', type: 'int', width: 12, total: true },
                { key: 'con_problemas', label: 'Con problemas', type: 'int', width: 13, total: true },
                { key: 'efectividad', label: '% completas', type: 'qty', width: 12 },
                { key: 'dinero_recibido', label: 'Cobrado', type: 'money', width: 14, total: true },
            ];
            const wb = new ExcelJS.Workbook();
            wb.creator = auth?.user?.name ?? 'Sistema';
            const nombreChofer = choferesList.find((c) => String(c.id) === String(filtros.chofer_id))?.name;
            agregarHojaDatos(
                wb,
                'Choferes',
                cols,
                choferes.map((c) => ({ ...c, efectividad: Math.round(pct(c.completas, c.total_confirmaciones) * 10) / 10 })),
                {
                    titulo: 'Entregas por chofer',
                    empresa: empresaNombre,
                    usuario: auth?.user?.name,
                    generado: new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }),
                    filtros: [`Período: ${periodo}`, `Chofer: ${nombreChofer ?? 'todos'}`],
                },
            );
            await descargarWorkbook(wb, `entregas_por_chofer_${fecha_desde}_${fecha_hasta}.xlsx`);
            toast.success('Excel descargado');
        } catch (e) {
            console.error(e);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(false);
        }
    };

    const th = 'px-3 py-2 font-medium whitespace-nowrap';
    const td = 'px-3 py-1.5';

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Entregas por chofer', href: '#' },
            ]}
        >
            <Head title="Entregas por chofer" />

            <div className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Entregas por chofer</h1>
                        <p className="text-sm text-muted-foreground">Confirmaciones de entrega · {periodo}</p>
                    </div>
                    <Button variant="outline" size="sm" className="h-8" onClick={exportarExcel} disabled={exportando || choferes.length === 0}>
                        {exportando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sheet className="h-3.5 w-3.5" />}
                        Excel
                    </Button>
                </div>

                {error && (
                    <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        {error}
                    </div>
                )}

                <form onSubmit={aplicar} className="rounded-lg border bg-card p-3 shadow-xs">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-12 lg:items-end">
                        <div className="grid gap-1.5 lg:col-span-3">
                            <Label htmlFor="ec_desde" className="text-xs font-medium text-muted-foreground">
                                Desde
                            </Label>
                            <Input id="ec_desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="grid gap-1.5 lg:col-span-3">
                            <Label htmlFor="ec_hasta" className="text-xs font-medium text-muted-foreground">
                                Hasta
                            </Label>
                            <Input id="ec_hasta" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="col-span-2 grid gap-1.5 lg:col-span-4">
                            <Label htmlFor="ec_chofer" className="text-xs font-medium text-muted-foreground">
                                Chofer
                            </Label>
                            <select id="ec_chofer" value={chofer} onChange={(e) => setChofer(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs">
                                <option value="">Todos</option>
                                {choferesList.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="col-span-2 flex items-center gap-1.5 lg:col-span-2">
                            <Button type="submit" size="sm" className="h-9 flex-1" disabled={cargando || rangoInvertido}>
                                {cargando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                                Aplicar
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-9 w-9 shrink-0 p-0" onClick={() => router.get('/reportes/ventas/entregas-por-chofer')} title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                    {rangoInvertido && <p className="mt-2 text-xs text-red-600 dark:text-red-400">"Desde" no puede ser posterior a "Hasta".</p>}
                </form>

                <BentoGrid className="grid-cols-2 md:grid-cols-8">
                    <StatTile label="Entregas confirmadas" value={fNum(t.total_confirmaciones)} icon={Truck} className="md:col-span-2" />
                    <StatTile
                        label="Completas"
                        value={<span className="text-green-700 dark:text-green-400">{fNum(t.total_completas)}</span>}
                        hint={t.total_confirmaciones ? `${pct(t.total_completas, t.total_confirmaciones).toFixed(1)}% del total` : undefined}
                        icon={CheckCircle2}
                        className="md:col-span-2"
                    />
                    <StatTile
                        label="Con novedad"
                        value={<span className={t.total_novedad ? 'text-amber-700 dark:text-amber-400' : undefined}>{fNum(t.total_novedad)}</span>}
                        icon={AlertTriangle}
                        className="md:col-span-2"
                    />
                    <StatTile label="Dinero cobrado" value={fBs(t.total_dinero)} icon={Wallet} className="md:col-span-2" />
                </BentoGrid>

                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    {choferes.length === 0 ? (
                        <div className="px-4 py-12 text-center">
                            <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                <PackageCheck className="h-4 w-4" />
                            </span>
                            <p className="text-sm font-medium">Sin entregas confirmadas</p>
                            <p className="mt-1 text-xs text-muted-foreground">No hay confirmaciones de entrega en el período o para el chofer elegido.</p>
                        </div>
                    ) : (
                        <div className="overflow-auto">
                            <table className="w-full border-collapse text-xs">
                                <thead className="border-b bg-muted/60">
                                    <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                        <th className={cn(th, 'text-left')}>Chofer</th>
                                        <th className={cn(th, 'text-right')}>Entregas</th>
                                        <th className={cn(th, 'text-right')}>Completas</th>
                                        <th className={cn(th, 'hidden text-right sm:table-cell')}>Con novedad</th>
                                        <th className={cn(th, 'hidden text-right md:table-cell')}>Con problemas</th>
                                        <th className={cn(th, 'hidden text-right lg:table-cell')}>Efectividad</th>
                                        <th className={cn(th, 'text-right')}>Cobrado</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {choferes.map((c) => {
                                        const efectividad = pct(c.completas, c.total_confirmaciones);
                                        return (
                                            <tr key={c.chofer_id} className="hover:bg-muted/40">
                                                <td className={cn(td, 'font-medium')}>{c.chofer_nombre}</td>
                                                <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(c.total_confirmaciones)}</td>
                                                <td className={cn(td, 'text-right font-mono text-green-700 tabular-nums dark:text-green-400')}>{fNum(c.completas)}</td>
                                                <td className={cn(td, 'hidden text-right font-mono tabular-nums sm:table-cell', c.con_novedad ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground/50')}>
                                                    {c.con_novedad || '—'}
                                                </td>
                                                <td className={cn(td, 'hidden text-right font-mono tabular-nums md:table-cell', c.con_problemas ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground/50')}>
                                                    {c.con_problemas || '—'}
                                                </td>
                                                <td className={cn(td, 'hidden lg:table-cell')}>
                                                    <div className="flex items-center justify-end gap-2">
                                                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                                                            <div className="h-full rounded-full bg-primary/70" style={{ width: `${efectividad}%` }} />
                                                        </div>
                                                        <span className="w-12 text-right font-mono tabular-nums">{efectividad.toFixed(1)}%</span>
                                                    </div>
                                                </td>
                                                <td className={cn(td, 'text-right font-mono font-semibold whitespace-nowrap tabular-nums')}>{fBs(c.dinero_recibido)}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot className="border-t bg-muted/80 font-semibold">
                                    <tr>
                                        <td className={td}>Total</td>
                                        <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(t.total_confirmaciones)}</td>
                                        <td className={cn(td, 'text-right font-mono tabular-nums')}>{fNum(t.total_completas)}</td>
                                        <td className={cn(td, 'hidden text-right font-mono tabular-nums sm:table-cell')}>{fNum(t.total_novedad)}</td>
                                        <td className="hidden md:table-cell" />
                                        <td className={cn(td, 'hidden text-right font-mono tabular-nums lg:table-cell')}>{pct(t.total_completas, t.total_confirmaciones).toFixed(1)}%</td>
                                        <td className={cn(td, 'text-right font-mono whitespace-nowrap tabular-nums')}>{fBs(t.total_dinero)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
