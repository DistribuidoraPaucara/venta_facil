/**
 * Confirmación para anular un ajuste de inventario (listado y detalle).
 * Revierte el stock lote por lote; falla si lo que entró ya se vendió o reservó. Se cierra solo si sale bien.
 */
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

export interface AjusteResumen {
    id: number;
    numero: string;
    cantidad_productos: number;
    cantidad_entradas: number;
    cantidad_salidas: number;
    almacen?: { nombre: string } | null;
}

interface Props {
    ajuste: AjusteResumen | null;
    onClose: () => void;
    onDone: () => void;
}

const num = (v: unknown) => (Number(v) || 0).toLocaleString('es-BO', { maximumFractionDigits: 4 });

export default function AnularAjusteDialog({ ajuste, onClose, onDone }: Props) {
    const [motivo, setMotivo] = useState('');
    const [procesando, setProcesando] = useState(false);

    useEffect(() => {
        if (ajuste) setMotivo('');
    }, [ajuste]);

    const anular = async () => {
        if (!ajuste) return;
        if (!motivo.trim()) {
            toast.error('Escribe el motivo de la anulación');
            return;
        }
        setProcesando(true);
        try {
            const { data } = await axios.post(`/api/inventario/ajuste/${ajuste.id}/anular`, { motivo: motivo.trim() });
            toast.success(data?.message ?? 'Ajuste anulado');
            onClose();
            onDone();
        } catch (e) {
            toast.error(axios.isAxiosError(e) ? (e.response?.data?.message ?? 'No se pudo anular el ajuste') : 'No se pudo anular el ajuste');
        } finally {
            setProcesando(false);
        }
    };

    const revierte = [
        ajuste && ajuste.cantidad_entradas > 0 ? `se quitarán ${num(ajuste.cantidad_entradas)} unidades que entraron` : null,
        ajuste && ajuste.cantidad_salidas > 0 ? `se devolverán ${num(ajuste.cantidad_salidas)} unidades que salieron` : null,
    ].filter(Boolean);

    return (
        <AlertDialog open={!!ajuste} onOpenChange={(abierto) => !abierto && !procesando && onClose()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{ajuste && `Anular ${ajuste.numero}`}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {ajuste && (
                            <span className="mb-2 block text-foreground">
                                {ajuste.almacen?.nombre ?? 'Almacén'} · {num(ajuste.cantidad_productos)} producto(s)
                            </span>
                        )}
                        Se revierte el stock: {revierte.length ? revierte.join(' y ') : 'sin cambios de cantidad'}. Si lo que entró ya se vendió o
                        reservó, no se podrá anular. No se puede deshacer.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="grid gap-1.5">
                    <label htmlFor="motivo-anulacion" className="text-xs font-medium text-muted-foreground">
                        Motivo <span className="text-red-600 dark:text-red-400">*</span>
                    </label>
                    <textarea
                        id="motivo-anulacion"
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value)}
                        maxLength={500}
                        rows={3}
                        autoFocus
                        placeholder="¿Por qué se anula?"
                        className="rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                    />
                </div>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={procesando}>Volver</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(e) => {
                            e.preventDefault(); // se cierra solo si sale bien
                            anular();
                        }}
                        disabled={procesando || !motivo.trim()}
                        className="bg-red-600 text-white hover:bg-red-700"
                    >
                        {procesando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        Anular ajuste
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
