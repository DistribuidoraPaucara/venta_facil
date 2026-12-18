import { useEffect } from 'react';

/**
 * Atajos de teclado de las pantallas de documentos (ventas, compras, proformas), estilo caja registradora:
 *   F2 buscador de productos · F3 cliente / proveedor · F4 cobro · F9 guardar
 * Cada pantalla indica el id del campo al que salta cada tecla (si no lo pasa, la tecla no hace nada).
 * F9 hace clic en el botón marcado con data-atajo="guardar" (si está deshabilitado, no guarda).
 */
export interface AtajosDocumento {
    /** id del campo de cliente o proveedor (F3) */
    terceroId?: string;
    /** id del primer campo del cobro (F4) */
    cobroId?: string;
    /** Desactiva los atajos (ej. con un modal abierto) */
    deshabilitado?: boolean;
}

export const ID_BUSCADOR_PRODUCTOS = 'product-search-input';

/** Pone el foco en un campo y selecciona su texto (así lo que se escribe lo reemplaza) */
export function enfocarCampo(id: string): boolean {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el || el.disabled) return false;
    el.scrollIntoView({ block: 'nearest' });
    el.focus();
    if (typeof el.select === 'function') el.select();
    return true;
}

export function useAtajosDocumento({ terceroId, cobroId, deshabilitado = false }: AtajosDocumento) {
    useEffect(() => {
        if (deshabilitado) return;
        const alPresionar = (e: KeyboardEvent) => {
            // Con un diálogo abierto (Radix pone role="dialog"), los atajos no deben actuar sobre el formulario de atrás
            if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
            let manejado = false;
            switch (e.key) {
                case 'F2':
                    manejado = enfocarCampo(ID_BUSCADOR_PRODUCTOS);
                    break;
                case 'F3':
                    manejado = !!terceroId && enfocarCampo(terceroId);
                    break;
                case 'F4':
                    manejado = !!cobroId && enfocarCampo(cobroId);
                    break;
                case 'F9': {
                    const boton = document.querySelector<HTMLButtonElement>('[data-atajo="guardar"]');
                    if (boton && !boton.disabled) boton.click();
                    manejado = true; // aunque esté deshabilitado, F9 no debe hacer otra cosa en el navegador
                    break;
                }
            }
            if (manejado) e.preventDefault();
        };
        window.addEventListener('keydown', alPresionar);
        return () => window.removeEventListener('keydown', alPresionar);
    }, [terceroId, cobroId, deshabilitado]);
}

/** Tecla de atajo junto a un texto (ej. en botones y etiquetas) */
export function Tecla({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return (
        <kbd
            className={`pointer-events-none inline-flex h-4 min-w-4 items-center justify-center rounded border bg-muted px-1 font-mono text-[10px] leading-none font-medium text-muted-foreground ${className}`}
        >
            {children}
        </kbd>
    );
}
