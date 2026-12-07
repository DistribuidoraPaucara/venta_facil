import { Head, useForm, usePage, router } from '@inertiajs/react';
import { useState } from 'react';
import AppLayout from '@/layouts/app-layout';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';
import { AlertTriangle, ListChecks, Plus, Save, Trash2 } from 'lucide-react';
import axios from 'axios';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { CATEGORIAS_GASTO, CATEGORIAS_PAGO_SUELDO, CATEGORIAS_ANTICIPO } from '@/constants/categorias-gasto';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import toast from 'react-hot-toast';
import { BentoCard, BentoGrid, CountPill, Field, FormActions, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui';
import { SaldoCajaResumen, bs, egresoExcedeSaldo, type SaldoCaja } from '@/presentation/components/caja/SaldoCajaResumen';

interface TipoOperacion { id: number; nombre: string }
interface TipoPago { id: number; nombre: string }
interface PageProps extends InertiaPageProps {
    [key: string]: unknown;
    tipos_operacion: TipoOperacion[];
    tipos_pago: TipoPago[];
    saldo_caja: SaldoCaja | null;
}

interface DetalleForm {
    concepto: string;
    categoria?: string;
    tipo_operacion_caja_id: string;
    monto_efectivo: number;
    monto_transferencia: number;
}

interface FormData {
    descripcion: string;
    detalles: DetalleForm[];
    observaciones: string;
}

const selectCls =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
const th = 'px-2 py-1.5 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground';
const td = 'px-1.5 py-1 align-middle';

const detalleVacio = (): DetalleForm => ({ concepto: '', categoria: '', tipo_operacion_caja_id: '', monto_efectivo: 0, monto_transferencia: 0 });

export default function CreateEgreso() {
    const { props } = usePage<PageProps>();
    // Si se entró desde Cajas (?volver=cajas), al terminar o cancelar se vuelve ahí
    const desdeCajas = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('volver') === 'cajas';
    const destino = desdeCajas ? '/cajas' : '/egresos';
    const [detalles, setDetalles] = useState<DetalleForm[]>([detalleVacio()]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; egresoId?: number }>({ isOpen: false });
    const [saldoCaja, setSaldoCaja] = useState<SaldoCaja | null>(props.saldo_caja ?? null);

    const fechaHoy = new Date().toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const { data, setData } = useForm<FormData>({ descripcion: `Salida Diaria - ${fechaHoy}`, detalles: [detalleVacio()], observaciones: '' });

    const actualizarDetalles = (nuevos: DetalleForm[]) => {
        setDetalles(nuevos);
        setData('detalles', nuevos);
    };
    const handleDetalleChange = (index: number, field: keyof DetalleForm, value: string | number) =>
        actualizarDetalles(detalles.map((d, i) => (i === index ? { ...d, [field]: value } : d)));
    const handleAddDetalle = () => actualizarDetalles([...detalles, detalleVacio()]);
    const handleRemoveDetalle = (index: number) => actualizarDetalles(detalles.filter((_, i) => i !== index));

    // Categorías según el tipo de operación
    const getCategoriasPorTipo = (tipoId: string): Record<string, string> => {
        const tipo = props.tipos_operacion.find((t) => t.id.toString() === tipoId);
        if (!tipo) return {};
        const codigo = tipo.nombre?.toUpperCase() || '';
        if (codigo.includes('GASTO')) return CATEGORIAS_GASTO;
        if (codigo.includes('PAGO') || codigo.includes('SUELDO')) return CATEGORIAS_PAGO_SUELDO;
        if (codigo.includes('ANTICIPO')) return CATEGORIAS_ANTICIPO;
        return CATEGORIAS_GASTO;
    };

    const getDetalleTotal = (d: DetalleForm) => d.monto_efectivo + d.monto_transferencia;
    const totalEfectivo = detalles.reduce((sum, d) => sum + d.monto_efectivo, 0);
    const totalTransferencia = detalles.reduce((sum, d) => sum + d.monto_transferencia, 0);
    const excedeSaldo = egresoExcedeSaldo(saldoCaja, totalEfectivo, totalTransferencia);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (excedeSaldo) {
            const mensaje = saldoCaja ? 'Saldo insuficiente en caja para registrar este egreso' : 'Debe tener una caja abierta para registrar egresos';
            setError(mensaje);
            toast.error(mensaje);
            return;
        }
        setLoading(true);
        setError('');
        try {
            const response = await axios.post('/api/egresos', { ...data, detalles });
            if (response.data.success) {
                toast.success('Egreso registrado correctamente');
                setOutputModal({ isOpen: true, egresoId: response.data.egreso_id || response.data.data?.id });
            }
        } catch (err) {
            const resp = axios.isAxiosError(err) ? err.response?.data : undefined;
            // El backend devuelve el saldo actualizado si otro movimiento lo cambió mientras tanto
            if (resp?.saldo_caja) setSaldoCaja(resp.saldo_caja);
            const errorMessage = resp?.message || 'Error al crear egreso';
            setError(errorMessage);
            toast.error(errorMessage);
        } finally {
            setLoading(false);
        }
    };

    return (
        <AppLayout breadcrumbs={[desdeCajas ? { title: 'Cajas', href: '/cajas' } : { title: 'Egresos', href: '/egresos' }, { title: 'Nuevo', href: '/egresos/create' }]}>
            <Head title="Nuevo Egreso" />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader title="Nuevo egreso" description={`Salida de dinero de la caja · ${fechaHoy}`} />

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
                                    value={data.descripcion}
                                    onChange={(e) => setData('descripcion', e.target.value)}
                                    placeholder="Descripción general del egreso (opcional)"
                                />
                            </Field>
                        </BentoCard>

                        <BentoCard
                            title="Detalle"
                            icon={ListChecks}
                            aside={
                                <>
                                    <CountPill>{detalles.length}</CountPill>
                                    <Button type="button" variant="outline" size="sm" className="h-7" onClick={handleAddDetalle}>
                                        <Plus className="h-3.5 w-3.5" /> Línea
                                    </Button>
                                </>
                            }
                            bodyClassName="p-0"
                        >
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[760px] text-sm">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className={th}>Tipo de operación</th>
                                            <th className={th}>Categoría</th>
                                            <th className={th}>Concepto</th>
                                            <th className={`${th} w-28 text-right`}>Efectivo</th>
                                            <th className={`${th} w-28 text-right`}>Transf./QR</th>
                                            <th className={`${th} w-28 text-right`}>Total</th>
                                            <th className="w-9" />
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {detalles.map((detalle, index) => {
                                            const categorias = getCategoriasPorTipo(detalle.tipo_operacion_caja_id);
                                            return (
                                                <tr key={index} className="hover:bg-muted/30">
                                                    <td className={td}>
                                                        <select
                                                            value={detalle.tipo_operacion_caja_id}
                                                            onChange={(e) => handleDetalleChange(index, 'tipo_operacion_caja_id', e.target.value)}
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
                                                        <select
                                                            value={detalle.categoria || ''}
                                                            onChange={(e) => handleDetalleChange(index, 'categoria', e.target.value)}
                                                            className={selectCls}
                                                            aria-label="Categoría"
                                                            disabled={!detalle.tipo_operacion_caja_id}
                                                        >
                                                            <option value="">Seleccionar…</option>
                                                            {Object.entries(categorias).map(([key, valor]) => (
                                                                <option key={key} value={key}>{valor}</option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                    <td className={td}>
                                                        <Input
                                                            value={detalle.concepto}
                                                            onChange={(e) => handleDetalleChange(index, 'concepto', e.target.value)}
                                                            placeholder="Concepto"
                                                            aria-label="Concepto"
                                                            className={denseInput}
                                                        />
                                                    </td>
                                                    <td className={td}>
                                                        <Input
                                                            type="number"
                                                            value={detalle.monto_efectivo}
                                                            onChange={(e) => handleDetalleChange(index, 'monto_efectivo', parseFloat(e.target.value) || 0)}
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
                                                            onChange={(e) => handleDetalleChange(index, 'monto_transferencia', parseFloat(e.target.value) || 0)}
                                                            step="0.01"
                                                            min="0"
                                                            aria-label="Monto por transferencia o QR"
                                                            className={`${denseInput} text-right font-mono tabular-nums`}
                                                        />
                                                    </td>
                                                    <td className={`${td} text-right font-mono font-medium tabular-nums`}>{bs(getDetalleTotal(detalle))}</td>
                                                    <td className={`${td} text-center`}>
                                                        {detalles.length > 1 && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600"
                                                                onClick={() => handleRemoveDetalle(index)}
                                                                aria-label="Quitar línea"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </Button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot className="border-t bg-muted/40 font-mono text-sm font-semibold tabular-nums">
                                        <tr>
                                            <td colSpan={3} className="px-2 py-1.5 font-sans text-xs font-medium text-muted-foreground">Totales</td>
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
                        tipo="egreso"
                        className="md:sticky md:top-4 md:col-span-2 md:self-start"
                    />

                    <FormActions saved={false}>
                        <Button type="button" variant="outline" size="sm" onClick={() => router.visit(destino)}>
                            Cancelar
                        </Button>
                        <Button type="submit" size="sm" disabled={loading || excedeSaldo}>
                            <Save className="h-4 w-4" />
                            {loading ? 'Guardando…' : excedeSaldo ? (saldoCaja ? 'Saldo insuficiente' : 'Sin caja abierta') : 'Guardar egreso'}
                        </Button>
                    </FormActions>
                </BentoGrid>
            </form>

            {outputModal.egresoId && (
                <OutputSelectionModal
                    isOpen={outputModal.isOpen}
                    onClose={() => {
                        setOutputModal({ isOpen: false });
                        setTimeout(() => router.visit(destino), 500);
                    }}
                    documentoId={outputModal.egresoId}
                    tipoDocumento="egreso"
                    documentoInfo={{ numero: `Egreso #${outputModal.egresoId}`, fecha: new Date().toLocaleDateString('es-BO') }}
                />
            )}
        </AppLayout>
    );
}
