import { formatCurrency } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { STAT_ACCENTS, type StatAccent } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Textarea } from '@/presentation/components/ui/textarea';
import { useForm } from '@inertiajs/react';
import { Banknote, CheckCircle2, Info, Loader2, LockOpen, MapPin, QrCode, Sigma, Store, Wallet, type LucideIcon } from 'lucide-react';
import React from 'react';
import toast from 'react-hot-toast';

interface Caja {
    id: number;
    nombre: string;
    ubicacion: string;
    monto_inicial_dia: number;
    activa: boolean;
}

interface Props {
    show: boolean;
    onClose: () => void;
    cajas: Caja[];
    cajaUsuarioId?: number;
}

function ResultadoCelda({ etiqueta, valor, icono: Icono, accent }: { etiqueta: string; valor: string; icono: LucideIcon; accent?: StatAccent }) {
    const a = accent ? STAT_ACCENTS[accent] : null;
    return (
        <div className="min-w-0 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium">{etiqueta}</span>
                <span className={cn('flex h-5 w-5 items-center justify-center rounded', a?.chip ?? 'bg-muted')}>
                    <Icono className="h-3 w-3" />
                </span>
            </div>
            <div className={cn('truncate font-mono text-base font-semibold tabular-nums sm:text-lg', a?.text)} title={valor}>
                {valor}
            </div>
        </div>
    );
}

/** Monto con prefijo "Bs" y barra de color a la izquierda, como el arqueo del cierre */
function CampoMonto({
    id,
    titulo,
    ayuda,
    icono: Icono,
    accent,
    value,
    onChange,
    error,
    autoFocus,
    accion,
}: {
    id: string;
    titulo: string;
    ayuda: string;
    icono: LucideIcon;
    accent: StatAccent;
    value: string;
    onChange: (v: string) => void;
    error?: string;
    autoFocus?: boolean;
    accion?: React.ReactNode;
}) {
    return (
        <div className={cn('relative p-3 before:absolute before:inset-y-0 before:left-0 before:w-1', STAT_ACCENTS[accent].bar)}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0 space-y-1">
                    <Label htmlFor={id} className="flex items-center gap-2 text-sm font-semibold">
                        <span className={cn('flex h-6 w-6 items-center justify-center rounded-md', STAT_ACCENTS[accent].chip)}>
                            <Icono className="h-3.5 w-3.5" />
                        </span>
                        {titulo}
                    </Label>
                    <p className="text-xs text-muted-foreground">{ayuda}</p>
                    {accion}
                </div>
                <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">Bs</span>
                    <Input
                        id={id}
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        placeholder="0.00"
                        autoFocus={autoFocus}
                        aria-invalid={Boolean(error)}
                        className="h-11 w-52 pl-9 text-right font-mono text-lg! font-semibold tabular-nums"
                    />
                </div>
            </div>
            {error && <p className="mt-1 text-right text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
    );
}

export default function AperturaCajaModal({ show, onClose, cajas, cajaUsuarioId }: Props) {
    const { data, setData, post, processing, errors, reset } = useForm({
        caja_id: cajaUsuarioId?.toString() || '',
        monto_apertura_efectivo: '',
        monto_apertura_transferencia: '',
        observaciones: '',
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        post('/cajas/abrir', {
            onSuccess: () => {
                toast.success('Caja abierta exitosamente');
                reset();
                onClose();
            },
            onError: (errors) => {
                Object.values(errors).forEach((error) => {
                    toast.error(error as string);
                });
            },
        });
    };

    const cajaSeleccionada = cajas.find((c) => c.id.toString() === data.caja_id);
    const efectivo = parseFloat(data.monto_apertura_efectivo) || 0;
    const transferencia = parseFloat(data.monto_apertura_transferencia) || 0;
    const total = efectivo + transferencia;
    const sugerido = Number(cajaSeleccionada?.monto_inicial_dia ?? 0);

    const motivoBloqueo = cajas.length === 0 ? 'No hay cajas disponibles' : !data.caja_id ? 'Selecciona una caja' : null;

    const ahora = new Date();

    return (
        <Dialog open={show} onOpenChange={onClose}>
            <DialogContent className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
                <DialogHeader className="border-b px-5 py-4 text-left">
                    <div className="flex min-w-0 items-center gap-3 pr-8">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted">
                            <LockOpen className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                            <DialogTitle className="truncate text-base">
                                Abrir caja{cajaSeleccionada ? ` · ${cajaSeleccionada.nombre}` : ''}
                            </DialogTitle>
                            <DialogDescription className="text-xs">
                                {ahora.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' })} a las{' '}
                                {ahora.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })} · Elige la caja y registra el monto
                                inicial.
                            </DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                        {/* ── Selección de caja ── */}
                        <section className="flex flex-col self-start rounded-lg border bg-card shadow-xs">
                            <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
                                <h4 className="flex items-center gap-2 text-sm font-semibold">
                                    <Store className="h-4 w-4 text-muted-foreground" /> Caja <span className="text-red-600">*</span>
                                </h4>
                                <span className="rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground">{cajas.length}</span>
                            </header>
                            {cajas.length === 0 ? (
                                <p className="px-3 py-6 text-center text-sm text-muted-foreground">No hay cajas disponibles para abrir.</p>
                            ) : (
                                <div role="radiogroup" aria-label="Caja" className="grid gap-1 p-2">
                                    {cajas.map((caja) => {
                                        const activa = caja.id.toString() === data.caja_id;
                                        return (
                                            <label
                                                key={caja.id}
                                                className={cn(
                                                    'flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 transition-colors',
                                                    activa ? 'border-foreground/40 bg-muted/60' : 'border-transparent hover:bg-muted/40',
                                                )}
                                            >
                                                <input
                                                    type="radio"
                                                    name="caja_id"
                                                    value={caja.id}
                                                    checked={activa}
                                                    onChange={() => setData('caja_id', caja.id.toString())}
                                                    className="accent-current"
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-sm font-medium">{caja.nombre}</span>
                                                    {caja.ubicacion && (
                                                        <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                                                            <MapPin className="h-3 w-3 shrink-0" /> {caja.ubicacion}
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="shrink-0 text-right">
                                                    <span className="block text-[10px] tracking-wide text-muted-foreground uppercase">Sugerido</span>
                                                    <span className="font-mono text-xs font-medium tabular-nums">
                                                        {formatCurrency(Number(caja.monto_inicial_dia))}
                                                    </span>
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                            )}
                            {errors.caja_id && <p className="px-3 pb-2 text-xs text-red-600 dark:text-red-400">{errors.caja_id}</p>}
                        </section>

                        {/* ── Monto inicial ── */}
                        <div className="flex min-w-0 flex-col gap-4">
                            <section className="divide-y overflow-hidden rounded-lg border bg-card shadow-xs">
                                <header className="px-3 py-2">
                                    <h4 className="flex items-center gap-2 text-sm font-semibold">
                                        <Wallet className="h-4 w-4 text-muted-foreground" /> Monto inicial
                                    </h4>
                                </header>
                                <CampoMonto
                                    id="monto_apertura_efectivo"
                                    titulo="Efectivo en el cajón"
                                    ayuda="Billetes y monedas con los que empiezas."
                                    icono={Banknote}
                                    accent="emerald"
                                    value={data.monto_apertura_efectivo}
                                    onChange={(v) => setData('monto_apertura_efectivo', v)}
                                    error={errors.monto_apertura_efectivo}
                                    autoFocus
                                    accion={
                                        cajaSeleccionada &&
                                        sugerido > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setData('monto_apertura_efectivo', sugerido.toFixed(2))}
                                                className="text-xs font-medium text-foreground underline-offset-2 hover:underline"
                                            >
                                                Usar sugerido: <span className="font-mono tabular-nums">{formatCurrency(sugerido)}</span>
                                            </button>
                                        )
                                    }
                                />
                                <CampoMonto
                                    id="monto_apertura_transferencia"
                                    titulo="Transferencia / QR"
                                    ayuda="Saldo inicial en cuentas, si corresponde."
                                    icono={QrCode}
                                    accent="cyan"
                                    value={data.monto_apertura_transferencia}
                                    onChange={(v) => setData('monto_apertura_transferencia', v)}
                                    error={errors.monto_apertura_transferencia}
                                />
                            </section>

                            {/* Resultado */}
                            <div className="grid grid-cols-3 divide-x overflow-hidden rounded-lg border bg-card shadow-xs">
                                <ResultadoCelda etiqueta="Efectivo" icono={Banknote} accent="emerald" valor={formatCurrency(efectivo)} />
                                <ResultadoCelda etiqueta="Transf. / QR" icono={QrCode} accent="cyan" valor={formatCurrency(transferencia)} />
                                <ResultadoCelda etiqueta="Total" icono={Sigma} accent="violet" valor={formatCurrency(total)} />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="observaciones" className="text-sm">
                                    Observaciones <span className="font-normal text-muted-foreground">(opcional)</span>
                                </Label>
                                <Textarea
                                    id="observaciones"
                                    value={data.observaciones}
                                    onChange={(e) => setData('observaciones', e.target.value)}
                                    placeholder="Notas sobre la apertura…"
                                    rows={2}
                                    className="md:text-sm!"
                                />
                                {errors.observaciones && <p className="text-sm text-red-600 dark:text-red-400">{errors.observaciones}</p>}
                            </div>
                        </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-5 py-3">
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            {motivoBloqueo ? (
                                <>
                                    <Info className="h-3.5 w-3.5" /> {motivoBloqueo}
                                </>
                            ) : (
                                <>
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> Listo para abrir
                                </>
                            )}
                        </p>
                        <div className="flex gap-2">
                            <Button type="button" variant="outline" onClick={onClose} disabled={processing}>
                                Cancelar
                            </Button>
                            <Button type="submit" disabled={processing || !data.caja_id} className="gap-2">
                                {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockOpen className="h-4 w-4" />}
                                {processing ? 'Abriendo…' : 'Abrir caja'}
                            </Button>
                        </div>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
