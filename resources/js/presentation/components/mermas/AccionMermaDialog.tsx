/**
 * Confirmación de aprobar / rechazar una merma pendiente (listado y detalle).
 * Aprobar descuenta el stock; rechazar pide el motivo y no mueve stock. Se cierra solo si la acción sale bien.
 */
import { cn } from '@/lib/utils';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/presentation/components/ui/alert-dialog';
import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

export type TipoAccionMerma = 'aprobar' | 'rechazar';

export interface MermaResumen {
    id: number;
    numero: string;
    cantidad_productos: number;
    unidades?: number;
    costo_total: number;
    almacen?: { nombre: string } | null;
}

interface Props {
    accion: { tipo: TipoAccionMerma; merma: MermaResumen } | null;
    onClose: () => void;
    /** Después de una acción exitosa (recargar datos) */
    onDone: () => void;
}

const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });
const bs = (n: number | string | null | undefined) =>
    `Bs ${Number(n ?? 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function AccionMermaDialog({ accion, onClose, onDone }: Props) {
    const [motivo, setMotivo] = useState('');
    const [procesando, setProcesando] = useState(false);

    useEffect(() => {
        if (accion) setMotivo('');
    }, [accion]);

    const m = accion?.merma;
    const rechazar = accion?.tipo === 'rechazar';
    const almacen = m?.almacen?.nombre ?? 'el almacén';
    const unidades = m?.unidades !== undefined ? `${num(m.unidades)} unidades` : `${num(m?.cantidad_productos)} producto(s)`;

    const ejecutar = async () => {
        if (!accion) return;
        if (rechazar && !motivo.trim()) {
            toast.error('Escribe el motivo del rechazo');
            return;
        }
        setProcesando(true);
        try {
            const { data } = await axios.post(
                `/inventario/mermas/${accion.merma.id}/${accion.tipo}`,
                rechazar ? { observaciones_rechazo: motivo.trim() } : { observaciones_aprobacion: motivo.trim() || null },
            );
            toast.success(data?.message ?? 'Listo');
            onClose();
            onDone();
        } catch (e) {
            toast.error(axios.isAxiosError(e) ? (e.response?.data?.message ?? 'No se pudo completar la acción') : 'No se pudo completar la acción');
        } finally {
            setProcesando(false);
        }
    };

    return (
        <AlertDialog open={!!accion} onOpenChange={(abierto) => !abierto && !procesando && onClose()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{m && `${rechazar ? 'Rechazar' : 'Aprobar'} ${m.numero}`}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {m && (
                            <span className="mb-2 block text-foreground">
                                {almacen} · {unidades} · {bs(m.costo_total)}
                            </span>
                        )}
                        {rechazar
                            ? 'No se descuenta stock y la merma queda como rechazada. No se puede deshacer.'
                            : `Se descontarán ${unidades} de ${almacen}. No se puede deshacer.`}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="grid gap-1.5">
                    <label htmlFor="motivo-decision" className="text-xs font-medium text-muted-foreground">
                        {rechazar ? (
                            <>
                                Motivo <span className="text-red-600 dark:text-red-400">*</span>
                            </>
                        ) : (
                            'Nota (opcional)'
                        )}
                    </label>
                    <textarea
                        id="motivo-decision"
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value)}
                        maxLength={500}
                        rows={rechazar ? 3 : 2}
                        autoFocus={rechazar}
                        placeholder={rechazar ? '¿Por qué se rechaza?' : 'Ej.: revisado en el depósito'}
                        className="rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                    />
                </div>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={procesando}>Volver</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(e) => {
                            e.preventDefault(); // se cierra solo si la acción sale bien
                            ejecutar();
                        }}
                        disabled={procesando || (rechazar && !motivo.trim())}
                        className={cn(rechazar && 'bg-red-600 text-white hover:bg-red-700')}
                    >
                        {procesando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        {rechazar ? 'Rechazar merma' : 'Aprobar y descontar'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
