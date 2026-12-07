/**
 * Confirmación de enviar / recibir / cancelar una transferencia (listado y detalle).
 * Explica qué pasa con el stock; cancelar pide el motivo. Se cierra solo si la acción sale bien.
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
import { ArrowRight, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

export type TipoAccionTransferencia = 'enviar' | 'recibir' | 'cancelar';

export interface TransferenciaResumen {
    id: number;
    numero: string;
    estado: string;
    total_productos: number;
    total_cantidad: number | string;
    almacen_origen?: { nombre: string } | null;
    almacen_destino?: { nombre: string } | null;
}

interface Props {
    accion: { tipo: TipoAccionTransferencia; transferencia: TransferenciaResumen } | null;
    onClose: () => void;
    /** Después de una acción exitosa (recargar datos) */
    onDone: () => void;
}

const cant = (n: number | string) => Number(n ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 });

export default function AccionTransferenciaDialog({ accion, onClose, onDone }: Props) {
    const [motivo, setMotivo] = useState('');
    const [procesando, setProcesando] = useState(false);

    useEffect(() => {
        if (accion) setMotivo('');
    }, [accion]);

    const t = accion?.transferencia;
    const origen = t?.almacen_origen?.nombre ?? 'el origen';
    const destino = t?.almacen_destino?.nombre ?? 'el destino';
    const textos = accion
        ? {
              enviar: {
                  titulo: `Enviar ${t!.numero}`,
                  texto: `Se descontarán ${cant(t!.total_cantidad)} unidades de ${origen}. Quedarán en tránsito hasta que se reciban.`,
                  boton: 'Enviar',
              },
              recibir: {
                  titulo: `Recibir ${t!.numero}`,
                  texto: `Se sumarán las ${cant(t!.total_cantidad)} unidades enviadas a ${destino}.`,
                  boton: 'Confirmar recepción',
              },
              cancelar: {
                  titulo: `Cancelar ${t!.numero}`,
                  texto:
                      t!.estado === 'ENVIADO'
                          ? `Ya fue enviada: las unidades vuelven a ${origen}. No se puede deshacer.`
                          : 'Es un borrador: no se mueve stock. No se puede deshacer.',
                  boton: 'Cancelar transferencia',
              },
          }[accion.tipo]
        : null;

    const ejecutar = async () => {
        if (!accion) return;
        if (accion.tipo === 'cancelar' && !motivo.trim()) {
            toast.error('Escribe el motivo de la cancelación');
            return;
        }
        setProcesando(true);
        try {
            const { data } = await axios.post(
                `/inventario/transferencias/${accion.transferencia.id}/${accion.tipo}`,
                accion.tipo === 'cancelar' ? { motivo_cancelacion: motivo.trim() } : {},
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
                    <AlertDialogTitle>{textos?.titulo}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t && (
                            <span className="mb-2 flex flex-wrap items-center gap-1 text-foreground">
                                {origen} <ArrowRight className="h-3 w-3" /> {destino} · {cant(t.total_productos)} producto(s)
                            </span>
                        )}
                        {textos?.texto}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {accion?.tipo === 'cancelar' && (
                    <div className="grid gap-1.5">
                        <label htmlFor="motivo-cancelacion" className="text-xs font-medium text-muted-foreground">
                            Motivo <span className="text-red-600 dark:text-red-400">*</span>
                        </label>
                        <textarea
                            id="motivo-cancelacion"
                            value={motivo}
                            onChange={(e) => setMotivo(e.target.value)}
                            maxLength={500}
                            rows={3}
                            autoFocus
                            placeholder="¿Por qué se cancela?"
                            className="rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                        />
                    </div>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={procesando}>Volver</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(e) => {
                            e.preventDefault(); // se cierra solo si la acción sale bien
                            ejecutar();
                        }}
                        disabled={procesando || (accion?.tipo === 'cancelar' && !motivo.trim())}
                        className={cn(accion?.tipo === 'cancelar' && 'bg-red-600 text-white hover:bg-red-700')}
                    >
                        {procesando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        {textos?.boton}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
