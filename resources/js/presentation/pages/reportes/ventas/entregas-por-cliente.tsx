import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoGrid, StatTile } from '@/presentation/components/bento/bento-ui';
import { agregarHojaDatos, descargarWorkbook, type ColumnaExcel, type MetaExcel } from '@/presentation/components/reportes/excel-reporte';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Head, router, usePage } from '@inertiajs/react';
import ExcelJS from 'exceljs';
import { AlertCircle, CheckCircle2, Info, Loader2, PackageCheck, RotateCcw, Search, Sheet, Store, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface FilaCliente {
    id: number;
    nombre: string;
    codigo_cliente: string | null;
    total_entregas: number;
    dinero_recibido?: number;
    monto_rechazado?: number;
    monto_intento?: number;
}

interface Props {
    completadas: FilaCliente[];
    rechazadas: FilaCliente[];
    tiendaCerrada: FilaCliente[];
    filtros: { fecha_desde?: string; fecha_hasta?: string; limite?: number };
    fecha_desde: string;
    fecha_hasta: string;
    empresaNombre?: string | null;
    error?: string;
}

type Vista = 'completas' | 'rechazadas' | 'cerrada';

const fBs = (v: number) => new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(v || 0);
const fNum = (v: number) => new Intl.NumberFormat('es-BO').format(v || 0);
const fFecha = (iso?: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};

const VISTAS: { v: Vista; l: string; monto: keyof FilaCliente; montoLabel: string; desc: string }[] = [
    { v: 'completas', l: 'Completas', monto: 'dinero_recibido', montoLabel: 'Cobrado', desc: 'Clientes con más entregas completas' },
    { v: 'rechazadas', l: 'Rechazadas', monto: 'monto_rechazado', montoLabel: 'Monto rechazado', desc: 'Clientes con más entregas rechazadas' },
    { v: 'cerrada', l: 'Tienda cerrada', monto: 'monto_intento', montoLabel: 'Monto del intento', desc: 'Clientes con la tienda cerrada al llegar' },
];

export default function EntregasPorCliente({ completadas = [], rechazadas = [], tiendaCerrada = [], filtros = {}, fecha_desde, fecha_hasta, empresaNombre, error }: Props) {
    const { auth } = usePage<{ auth?: { user?: { name?: string } } }>().props;
    const [vista, setVista] = useState<Vista>('completas');
    const [desde, setDesde] = useState(filtros.fecha_desde || fecha_desde || '');
    const [hasta, setHasta] = useState(filtros.fecha_hasta || fecha_hasta || '');
    const [limite, setLimite] = useState(String(filtros.limite ?? 20));
    const [cargando, setCargando] = useState(false);
    const [exportando, setExportando] = useState(false);

    const rangoInvertido = Boolean(desde && hasta && desde > hasta);
    const periodo = `${fFecha(fecha_desde)} – ${fFecha(fecha_hasta)}`;
    const datos = { completas: completadas, rechazadas, cerrada: tiendaCerrada };
    const actual = VISTAS.find((t) => t.v === vista)!;
    const filas = datos[vista];
    const sumaEntregas = (f: FilaCliente[]) => f.reduce((a, r) => a + r.total_entregas, 0);

    const aplicar = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (rangoInvertido) return;
        router.get('/reportes/ventas/entregas-por-cliente', { fecha_desde: desde, fecha_hasta: hasta, limite }, { preserveScroll: true, onStart: () => setCargando(true), onFinish: () => setCargando(false) });
    };

    const exportarExcel = async () => {
        setExportando(true);
        try {
            const meta: MetaExcel = {
                titulo: 'Entregas por cliente',
                empresa: empresaNombre,
                usuario: auth?.user?.name,
                generado: new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' }),
                filtros: [`Período: ${periodo}`, `Top ${filtros.limite ?? 20}`],
            };
            const wb = new ExcelJS.Workbook();
            wb.creator = auth?.user?.name ?? 'Sistema';
            VISTAS.forEach((t) => {
                const cols: ColumnaExcel[] = [
                    { key: 'puesto', label: '#', type: 'int', width: 6 },
                    { key: 'nombre', label: 'Cliente', type: 'text', width: 32 },
                    { key: 'codigo_cliente', label: 'Código', type: 'text', width: 12 },
                    { key: 'total_entregas', label: 'Entregas', type: 'int', width: 11, total: true },
                    { key: t.monto as string, label: t.montoLabel, type: 'money', width: 16, total: true },
                ];
                agregarHojaDatos(wb, t.l, cols, datos[t.v].map((r, i) => ({ ...r, puesto: i + 1 })), { ...meta, titulo: `Entregas por cliente — ${t.l.toLowerCase()}` });
            });
            await descargarWorkbook(wb, `entregas_por_cliente_${fecha_desde}_${fecha_hasta}.xlsx`);
            toast.success('Excel descargado (3 hojas)');
        } catch (e) {
            console.error(e);
            toast.error('No se pudo generar el Excel. Intenta nuevamente.');
        } finally {
            setExportando(false);
        }
    };

    const sinDatos = completadas.length + rechazadas.length + tiendaCerrada.length === 0;
    const th = 'px-3 py-2 font-medium whitespace-nowrap';
    const td = 'px-3 py-1.5';

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Ventas', href: '/ventas' },
                { title: 'Reportes', href: '#' },
                { title: 'Entregas por cliente', href: '#' },
            ]}
        >
            <Head title="Entregas por cliente" />

            <div className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="text-lg font-semibold tracking-tight">Entregas por cliente</h1>
                        <p className="text-sm text-muted-foreground">Completas, rechazadas y con tienda cerrada · {periodo}</p>
                    </div>
                    <Button variant="outline" size="sm" className="h-8" onClick={exportarExcel} disabled={exportando || sinDatos}>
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
                            <Label htmlFor="ecl_desde" className="text-xs font-medium text-muted-foreground">
                                Desde
                            </Label>
                            <Input id="ecl_desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="grid gap-1.5 lg:col-span-3">
                            <Label htmlFor="ecl_hasta" className="text-xs font-medium text-muted-foreground">
                                Hasta
                            </Label>
                            <Input id="ecl_hasta" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className="h-9 text-sm" />
                        </div>
                        <div className="grid gap-1.5 lg:col-span-3">
                            <Label htmlFor="ecl_lim" className="text-xs font-medium text-muted-foreground">
                                Mostrar
                            </Label>
                            <select id="ecl_lim" value={limite} onChange={(e) => setLimite(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs">
                                {[10, 20, 50, 100].map((n) => (
                                    <option key={n} value={n}>
                                        Top {n}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="flex items-center gap-1.5 lg:col-span-3">
                            <Button type="submit" size="sm" className="h-9 flex-1" disabled={cargando || rangoInvertido}>
                                {cargando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                                Aplicar
                            </Button>
                            <Button type="button" variant="ghost" size="sm" className="h-9 w-9 shrink-0 p-0" onClick={() => router.get('/reportes/ventas/entregas-por-cliente')} title="Limpiar filtros" aria-label="Limpiar filtros">
                                <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                    {rangoInvertido && <p className="mt-2 text-xs text-red-600 dark:text-red-400">"Desde" no puede ser posterior a "Hasta".</p>}
                </form>

                <BentoGrid className="grid-cols-1 sm:grid-cols-3 md:grid-cols-6">
                    <StatTile label="Entregas completas" value={<span className="text-green-700 dark:text-green-400">{fNum(sumaEntregas(completadas))}</span>} hint={`${completadas.length} clientes en el top`} icon={CheckCircle2} className="sm:col-span-1 md:col-span-2" />
                    <StatTile label="Rechazadas" value={<span className={rechazadas.length ? 'text-red-700 dark:text-red-400' : undefined}>{fNum(sumaEntregas(rechazadas))}</span>} hint={`${rechazadas.length} clientes en el top`} icon={XCircle} className="sm:col-span-1 md:col-span-2" />
                    <StatTile label="Tienda cerrada" value={<span className={tiendaCerrada.length ? 'text-amber-700 dark:text-amber-400' : undefined}>{fNum(sumaEntregas(tiendaCerrada))}</span>} hint={`${tiendaCerrada.length} clientes en el top`} icon={Store} className="sm:col-span-1 md:col-span-2" />
                </BentoGrid>

                <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                        <div className="flex h-8 items-center rounded-md border bg-background p-0.5" role="tablist" aria-label="Tipo de entrega">
                            {VISTAS.map((t) => (
                                <button
                                    key={t.v}
                                    type="button"
                                    role="tab"
                                    aria-selected={vista === t.v}
                                    onClick={() => setVista(t.v)}
                                    className={cn('flex h-full items-center gap-1.5 rounded px-2.5 text-xs font-medium whitespace-nowrap transition-colors', vista === t.v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
                                >
                                    {t.l}
                                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{datos[t.v].length}</span>
                                </button>
                            ))}
                        </div>
                        <span className="text-xs text-muted-foreground">{actual.desc}</span>
                    </div>

                    {filas.length === 0 ? (
                        <div className="px-4 py-12 text-center">
                            <span className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                <PackageCheck className="h-4 w-4" />
                            </span>
                            <p className="text-sm font-medium">Sin clientes en esta lista</p>
                            <p className="mt-1 text-xs text-muted-foreground">No hay entregas de este tipo en el período.</p>
                        </div>
                    ) : (
                        <div className="max-h-[calc(100vh-380px)] overflow-auto">
                            <table className="w-full border-collapse text-xs">
                                <thead className="sticky top-0 z-10 border-b bg-muted/60 backdrop-blur">
                                    <tr className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                        <th className={cn(th, 'w-10 text-right')}>#</th>
                                        <th className={cn(th, 'text-left')}>Cliente</th>
                                        <th className={cn(th, 'text-right')}>Entregas</th>
                                        <th className={cn(th, 'text-right')}>{actual.montoLabel}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filas.map((c, i) => (
                                        <tr key={c.id} className="hover:bg-muted/40">
                                            <td className={cn(td, 'text-right font-mono text-muted-foreground tabular-nums')}>{i + 1}</td>
                                            <td className={cn(td, 'max-w-[20rem]')}>
                                                <span className="block truncate font-medium" title={c.nombre}>
                                                    {c.nombre}
                                                </span>
                                                <span className="block font-mono text-[10px] text-muted-foreground">{c.codigo_cliente || `#${c.id}`}</span>
                                            </td>
                                            <td className={cn(td, 'text-right font-mono font-semibold tabular-nums')}>{fNum(c.total_entregas)}</td>
                                            <td className={cn(td, 'text-right font-mono whitespace-nowrap tabular-nums')}>{fBs(Number(c[actual.monto]) || 0)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    <p className="flex items-center gap-1.5 border-t px-3 py-2 text-[11px] text-muted-foreground">
                        <Info className="h-3 w-3 shrink-0" />
                        Las entregas a "Cliente general" no se incluyen.
                    </p>
                </div>
            </div>
        </AppLayout>
    );
}
