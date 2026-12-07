import { Head, usePage, router } from '@inertiajs/react';
import { useState } from 'react';
import AppLayout from '@/layouts/app-layout';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';
import { AlertTriangle, ListChecks, Plus, Save, Trash2 } from 'lucide-react';
import axios from 'axios';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import toast from 'react-hot-toast';
import { BentoCard, BentoGrid, CountPill, Field, FormActions, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui';
import { SaldoCajaResumen, bs, type SaldoCaja } from '@/presentation/components/caja/SaldoCajaResumen';

interface TipoOperacion { id: number; nombre: string }
interface PageProps extends InertiaPageProps {
    [key: string]: unknown;
    tipos_operacion: TipoOperacion[];
    saldo_caja: SaldoCaja | null;
}

interface DetalleForm {
    concepto: string;
    tipo_operacion_caja_id: string;
    monto_efectivo: number;
    monto_transferencia: number;
}

const detalleVacio = (): DetalleForm => ({
    concepto: '',
    tipo_operacion_caja_id: '',
    monto_efectivo: 0,
    monto_transferencia: 0,
});

const selectCls =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'px-2 py-1.5 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground';
const td = 'px-1.5 py-1 align-middle';

export default function CreateIngreso() {
    const { props } = usePage<PageProps>();
    // Si se entró desde Cajas (?volver=cajas), al terminar o cancelar se vuelve ahí
    const desdeCajas = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('volver') === 'cajas';
    const destino = desdeCajas ? '/cajas' : '/ingresos';
    const fechaHoy = new Date().toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const [descripcion, setDescripcion] = useState(`Ingreso Diario - ${fechaHoy}`);
    const [detalles, setDetalles] = useState<DetalleForm[]>([detalleVacio()]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; ingresoId?: number }>({ isOpen: false });

    const actualizarDetalle = (index: number, campo: keyof DetalleForm, valor: string | number) => {
        setDetalles((prev) => prev.map((d, i) => (i === index ? { ...d, [campo]: valor } : d)));
    };
    const agregarDetalle = () => setDetalles((prev) => [...prev, detalleVacio()]);
    const quitarDetalle = (index: number) => setDetalles((prev) => prev.filter((_, i) => i !== index));

    const totalDetalle = (d: DetalleForm) => d.monto_efectivo + d.monto_transferencia;
    const saldoCaja = props.saldo_caja ?? null;
    const totalEfectivo = detalles.reduce((sum, d) => sum + d.monto_efectivo, 0);
    const totalTransferencia = detalles.reduce((sum, d) => sum + d.monto_transferencia, 0);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!saldoCaja) {
            const mensaje = 'Debe tener una caja abierta para registrar ingresos';
            setError(mensaje);
            toast.error(mensaje);
            return;
        }
        setLoading(true);
        setError('');
        try {
            const response = await axios.post('/api/ingresos', { descripcion, detalles });
            if (response.data.success) {
                toast.success('Ingreso registrado correctamente');
                setOutputModal({ isOpen: true, ingresoId: response.data.ingreso_id });
            }
        } catch (err) {
            const resp = axios.isAxiosError(err) ? err.response?.data : undefined;
            const mensaje = resp?.message || 'Error al crear ingreso';
            setError(mensaje);
            toast.error(mensaje);
        } finally {
            setLoading(false);
        }
    };

    return (
        <AppLayout breadcrumbs={[desdeCajas ? { title: 'Cajas', href: '/cajas' } : { title: 'Ingresos', href: '/ingresos' }, { title: 'Nuevo', href: '/ingresos/create' }]}>
            <Head title="Nuevo Ingreso" />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader title="Nuevo ingreso" description={`Entrada de dinero a la caja · ${fechaHoy}`} />

                {error && (
                    <div className="mb-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        {error}
                    </div>
                )}

                <BentoGrid>
                    <div className="grid content-start gap-3 md:col-span-4">
                        <BentoCard title="Datos generales" bodyClassName="p-3">
                            <Field label="Descripción" htmlFor="descripcion">
                                <Textarea
                                    id="descripcion"
                                    rows={2}
                                    className="min-h-14 text-sm"
                                    value={descripcion}
                                    onChange={(e) => setDescripcion(e.target.value)}
                                    placeholder="Descripción general del ingreso (opcional)"
                                />
                            </Field>
                        </BentoCard>

                        <BentoCard
                            title="Detalle"
                            icon={ListChecks}
                            aside={
                                <>
                                    <CountPill>{detalles.length}</CountPill>
                                    <Button type="button" variant="outline" size="sm" className="h-7" onClick={agregarDetalle}>
                                        <Plus className="h-3.5 w-3.5" /> Línea
                                    </Button>
                                </>
                            }
                            bodyClassName="p-0"
                        >
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[640px] text-sm">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className={th}>Tipo de operación</th>
                                            <th className={th}>Concepto</th>
                                            <th className={`${th} w-28 text-right`}>Efectivo</th>
                                            <th className={`${th} w-28 text-right`}>Transf./QR</th>
                                            <th className={`${th} w-28 text-right`}>Total</th>
                                            <th className="w-9" />
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {detalles.map((detalle, index) => (
                                            <tr key={index} className="hover:bg-muted/30">
                                                <td className={td}>
                                                    <select
                                                        value={detalle.tipo_operacion_caja_id}
                                                        onChange={(e) => actualizarDetalle(index, 'tipo_operacion_caja_id', e.target.value)}
                                                        className={selectCls}
                                                        aria-label="Tipo de operación"
                                                        required
                                                    >
                                                        <option value="">Seleccionar…</option>
                                                        {props.tipos_operacion.map((t) => (
                                                            <option key={t.id} value={t.id}>{t.nombre}</option>
                                                        ))}
                                                    </select>
                                                </td>
                                                <td className={td}>
                                                    <Input
                                                        value={detalle.concepto}
                                                        onChange={(e) => actualizarDetalle(index, 'concepto', e.target.value)}
                                                        placeholder="Concepto"
                                                        aria-label="Concepto"
                                                        className={denseInput}
                                                    />
                                                </td>
                                                <td className={td}>
                                                    <Input
                                                        type="number"
                                                        value={detalle.monto_efectivo}
                                                        onChange={(e) => actualizarDetalle(index, 'monto_efectivo', parseFloat(e.target.value) || 0)}
                                                        step="0.01"
                                                        min="0"
                                                        aria-label="Monto en efectivo"
                                                        className={`${denseInput} text-right font-mono tabular-nums`}
                                                    />
                                                </td>
                                                <td className={td}>
                                                    <Input
                                                        type="number"
                                                        value={detalle.monto_transferencia}
                                                        onChange={(e) => actualizarDetalle(index, 'monto_transferencia', parseFloat(e.target.value) || 0)}
                                                        step="0.01"
                                                        min="0"
                                                        aria-label="Monto por transferencia o QR"
                                                        className={`${denseInput} text-right font-mono tabular-nums`}
                                                    />
                                                </td>
                                                <td className={`${td} text-right font-mono font-medium tabular-nums`}>{bs(totalDetalle(detalle))}</td>
                                                <td className={`${td} text-center`}>
                                                    {detalles.length > 1 && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600"
                                                            onClick={() => quitarDetalle(index)}
                                                            aria-label="Quitar línea"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="border-t bg-muted/40 font-mono text-sm font-semibold tabular-nums">
                                        <tr>
                                            <td colSpan={2} className="px-2 py-1.5 font-sans text-xs font-medium text-muted-foreground">Totales</td>
                                            <td className="px-3 py-1.5 text-right">{bs(totalEfectivo)}</td>
                                            <td className="px-3 py-1.5 text-right">{bs(totalTransferencia)}</td>
                                            <td className="px-2 py-1.5 text-right">{bs(totalEfectivo + totalTransferencia)}</td>
                                            <td />
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </BentoCard>
                    </div>

                    <SaldoCajaResumen
                        saldo={saldoCaja}
                        montoEfectivo={totalEfectivo}
                        montoTransferencia={totalTransferencia}
                        tipo="ingreso"
                        className="md:sticky md:top-4 md:col-span-2 md:self-start"
                    />

                    <FormActions saved={false}>
                        <Button type="button" variant="outline" size="sm" onClick={() => router.visit(destino)}>
                            Cancelar
                        </Button>
                        <Button type="submit" size="sm" disabled={loading || !saldoCaja}>
                            <Save className="h-4 w-4" />
                            {loading ? 'Guardando…' : !saldoCaja ? 'Sin caja abierta' : 'Guardar ingreso'}
                        </Button>
                    </FormActions>
                </BentoGrid>
            </form>

            {outputModal.ingresoId && (
                <OutputSelectionModal
                    isOpen={outputModal.isOpen}
                    onClose={() => {
                        setOutputModal({ isOpen: false });
                        setTimeout(() => router.visit(destino), 500);
                    }}
                    documentoId={outputModal.ingresoId}
                    tipoDocumento="ingreso"
                    documentoInfo={{ numero: `Ingreso #${outputModal.ingresoId}`, fecha: new Date().toLocaleDateString('es-BO') }}
                />
            )}
        </AppLayout>
    );
}
