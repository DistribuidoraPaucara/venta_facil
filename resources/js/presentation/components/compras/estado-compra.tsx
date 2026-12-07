/**
 * Estado de una compra: color + icono + texto (nunca solo color). Compartido por el listado, el detalle y el formulario.
 * La clave es el CÓDIGO del estado (BORRADOR, APROBADO…); los nombres ("Aprobado") se pasan a mayúsculas para buscar.
 */
import { cn } from '@/lib/utils';
import { Ban, CheckCircle2, Clock, FileText, Receipt, type LucideIcon } from 'lucide-react';

export const ESTADO_COMPRA_UI: Record<string, { icon: LucideIcon; className: string; ayuda: string }> = {
    BORRADOR: { icon: FileText, className: 'border-border bg-muted/50 text-muted-foreground', ayuda: 'En preparación: no mueve stock.' },
    PENDIENTE: {
        icon: Clock,
        className: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
        ayuda: 'Esperando aprobación: no mueve stock.',
    },
    APROBADO: {
        icon: CheckCircle2,
        className: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
        ayuda: 'El stock ya entró al almacén.',
    },
    FACTURADO: {
        icon: Receipt,
        className: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300',
        ayuda: 'Facturada: solo lectura.',
    },
    CANCELADO: { icon: Ban, className: 'border-border bg-muted/50 text-muted-foreground', ayuda: 'Cancelada: solo lectura.' },
    ANULADO: {
        icon: Ban,
        className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300',
        ayuda: 'Anulada: solo lectura.',
    },
};

/** Estilo del estado por código o nombre (BORRADOR si no se reconoce). */
export const estadoCompraUI = (codigoONombre?: string | null) => ESTADO_COMPRA_UI[(codigoONombre ?? '').toUpperCase()] ?? ESTADO_COMPRA_UI.BORRADOR;

export function EstadoCompraChip({ codigo, nombre, className }: { codigo?: string | null; nombre?: string | null; className?: string }) {
    if (!codigo && !nombre) return null;
    const ui = estadoCompraUI(codigo || nombre);
    const Icon = ui.icon;
    return (
        <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium', ui.className, className)}>
            <Icon className="h-3 w-3" />
            {nombre || codigo}
        </span>
    );
}
