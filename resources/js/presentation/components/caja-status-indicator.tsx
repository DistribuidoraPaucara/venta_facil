'use client';

import { useCajaStatus } from '@/application/hooks/use-caja-status';
import { STAT_ACCENTS } from '@/presentation/components/bento/bento-ui';
import { AlertCircle, AlertTriangle, Banknote, QrCode } from 'lucide-react';
import { Link } from '@inertiajs/react';
import { cn } from '@/lib/utils';

const bs = (n: number) => `Bs. ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Estado de caja en el header de la aplicación.
 * Con caja abierta muestra el efectivo a contar (verde) y, en pantallas anchas, transferencias/QR (cian):
 * mismos colores identificativos que la pantalla de Caja (STAT_ACCENTS). Link directo a /cajas.
 */
export function CajaStatusIndicator() {
    const { tieneCapaAbierta, cajaActual } = useCajaStatus();

    if (!tieneCapaAbierta) {
        return (
            <Link
                href="/cajas"
                className="flex h-7 items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
                title="No hay caja abierta · clic para abrir"
            >
                <AlertCircle className="h-3.5 w-3.5" />
                Sin caja
            </Link>
        );
    }

    const saldo = cajaActual.saldo;
    const efectivo = saldo?.efectivo ?? 0;
    const transferencia = saldo?.transferencia ?? 0;
    const negativo = efectivo < -0.005;
    const efectivoAccent = negativo ? STAT_ACCENTS.red : STAT_ACCENTS.emerald;
    const detalle = saldo
        ? `💵 Efectivo a contar en caja: ${bs(efectivo)}\n📱 Transferencias / QR: ${bs(transferencia)}\nTotal: ${bs(saldo.total)}`
        : 'Caja abierta';

    return (
        <Link
            href="/cajas"
            title={`${cajaActual.numero ?? 'Caja abierta'}\n${detalle}\nClic para gestionar la caja`}
            aria-label={`Efectivo a contar en caja: ${bs(efectivo)}`}
            className={cn(
                'flex h-7 items-center overflow-hidden rounded-md border bg-background text-xs transition-colors hover:bg-muted',
                negativo && 'border-red-300 dark:border-red-900/60',
            )}
        >
            {/* Efectivo: dato principal */}
            <span className={cn('flex h-full items-center gap-1.5 px-2', negativo ? 'bg-red-500/10' : 'bg-emerald-500/10')}>
                {negativo ? (
                    <AlertTriangle className={cn('h-3.5 w-3.5', efectivoAccent.text)} />
                ) : (
                    <Banknote className={cn('h-3.5 w-3.5', efectivoAccent.text)} />
                )}
                <span className="hidden text-muted-foreground lg:inline">Efectivo a contar</span>
                <span className={cn('font-mono font-semibold tabular-nums', efectivoAccent.text)}>{bs(efectivo)}</span>
            </span>

            {/* Transferencias / QR: solo en pantallas anchas */}
            {saldo && (
                <span className="hidden h-full items-center gap-1.5 border-l px-2 xl:flex">
                    <QrCode className={cn('h-3.5 w-3.5', STAT_ACCENTS.cyan.text)} />
                    <span className={cn('font-mono font-semibold tabular-nums', STAT_ACCENTS.cyan.text)}>{bs(transferencia)}</span>
                </span>
            )}
        </Link>
    );
}
