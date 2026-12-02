import { TriangleAlert } from 'lucide-react';
import { type ReactNode } from 'react';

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
import { buttonVariants } from '@/presentation/components/ui/button';

interface ConfirmDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: ReactNode;
    description?: ReactNode;
    confirmLabel?: string;
    onConfirm: () => void;
}

/** Confirmación con estilo de advertencia para acciones destructivas (reemplaza window.confirm). */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Eliminar', onConfirm }: ConfirmDialogProps) {
    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent className="sm:max-w-md">
                <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2 text-base">
                        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                            <TriangleAlert className="h-4 w-4" />
                        </span>
                        {title}
                    </AlertDialogTitle>
                    {description && <AlertDialogDescription className="text-sm">{description}</AlertDialogDescription>}
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel className={buttonVariants({ variant: 'outline', size: 'sm' })}>Cancelar</AlertDialogCancel>
                    <AlertDialogAction className={buttonVariants({ variant: 'destructive', size: 'sm' })} onClick={onConfirm}>
                        {confirmLabel}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
