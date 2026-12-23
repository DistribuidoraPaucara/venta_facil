import { formatCurrencyMinimalDecimals } from '@/lib/utils';
import { QrCode, X } from 'lucide-react';
import { useState } from 'react';

interface PanelQrPagoProps {
    /** Imagen del QR de la empresa (empresas.qr_pago) */
    qrUrl: string;
    /** Total de la venta, para que el cajero lo diga al cliente */
    total: number;
}

/**
 * Columna lateral izquierda de la venta con el QR fijo de la empresa para recibir pagos.
 * Va dentro del contenido de la página (no flota): queda a la derecha del menú lateral y nunca lo tapa.
 * Arranca oculta; la pestaña con el ícono la muestra u oculta.
 * Solo muestra la imagen: no confirma el pago, el cajero lo verifica como siempre.
 */
export default function PanelQrPago({ qrUrl, total }: PanelQrPagoProps) {
    const [abierto, setAbierto] = useState(false);

    return (
        // Pegada al hacer scroll, debajo del header si está visible (--alto-header lo pone el layout)
        <aside
            aria-label="QR de pago"
            className="sticky top-[var(--alto-header,0px)] z-30 flex h-[calc(100svh-var(--alto-header,0px))] shrink-0 items-center self-start"
        >
            {abierto && (
                <div className="flex h-full w-72 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-3 dark:border-slate-800">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                            <QrCode className="h-4 w-4" />
                            QR de pago
                        </span>
                        <button
                            type="button"
                            onClick={() => setAbierto(false)}
                            aria-label="Cerrar QR de pago"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-4">
                        <img src={qrUrl} alt="QR para recibir pagos" className="w-full rounded-md border border-slate-200 bg-white object-contain p-2 dark:border-slate-700" />
                        <div className="text-center">
                            <p className="text-xs text-muted-foreground">Total a pagar</p>
                            <p className="font-mono text-2xl font-semibold tabular-nums">{formatCurrencyMinimalDecimals(total)}</p>
                        </div>
                    </div>
                </div>
            )}

            {/* Pestaña: abre y cierra el panel */}
            <button
                type="button"
                onClick={() => setAbierto((v) => !v)}
                title={abierto ? 'Ocultar QR de pago' : 'Mostrar QR de pago'}
                aria-label={abierto ? 'Ocultar QR de pago' : 'Mostrar QR de pago'}
                aria-expanded={abierto}
                className="flex h-10 w-8 items-center justify-center rounded-r-md border border-l-0 border-slate-200 bg-white/95 text-slate-700 shadow-sm transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800"
            >
                <QrCode className="h-4 w-4" />
            </button>
        </aside>
    );
}
