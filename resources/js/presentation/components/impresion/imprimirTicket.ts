/**
 * Imprime el ticket de 80 mm de una venta en la impresora predeterminada del equipo.
 *
 * Carga el ticket como HTML (/ventas/{id}/imprimir?formato=TICKET_80&accion=html) en un iframe oculto y llama a
 * print(). El navegador no puede elegir impresora por su cuenta:
 * - Chrome / Edge abierto con --kiosk-printing → imprime directo en la predeterminada, sin diálogo.
 * - Sin esa opción → aparece el diálogo de impresión con la predeterminada elegida (Enter imprime).
 *
 * (Antes se imprimía el PDF en el iframe: Chrome no imprime bien un PDF oculto, salía en blanco o nada.)
 */

const TIEMPO_MAXIMO_CARGA_MS = 15_000;

export function urlTicketVenta(ventaId: number | string): string {
    return `/ventas/${ventaId}/imprimir?formato=TICKET_80&accion=html`;
}

/** Imprime una página HTML de ticket (que traiga <meta name="ticket-impresion">). Resuelve al mandarla a imprimir. */
export function imprimirTicketHtml(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const iframe = document.createElement('iframe');
        // Fuera de la pantalla pero con tamaño real (un iframe de 0×0 o display:none puede no imprimir)
        Object.assign(iframe.style, {
            position: 'fixed',
            left: '-10000px',
            top: '0',
            width: '80mm',
            height: '200mm',
            border: '0',
            visibility: 'hidden',
        });
        iframe.setAttribute('aria-hidden', 'true');
        iframe.tabIndex = -1;

        let terminado = false;
        const quitar = () => setTimeout(() => iframe.remove(), 1_000);
        const fallar = (motivo: string) => {
            if (terminado) return;
            terminado = true;
            iframe.remove();
            reject(new Error(motivo));
        };
        const limite = setTimeout(() => fallar('El ticket tardó demasiado en cargar'), TIEMPO_MAXIMO_CARGA_MS);

        iframe.onload = async () => {
            if (terminado) return;
            clearTimeout(limite);
            const ventana = iframe.contentWindow;
            const doc = iframe.contentDocument;
            // Si cargó otra cosa (error, login, redirección), no se imprime
            if (!ventana || !doc?.querySelector('meta[name="ticket-impresion"]')) {
                fallar('No se pudo generar el ticket');
                return;
            }
            // Esperar fuentes e imágenes (logo) para que no salgan en blanco
            try {
                await doc.fonts?.ready;
                await Promise.all(
                    Array.from(doc.images)
                        .filter((img) => !img.complete)
                        .map(
                            (img) =>
                                new Promise<void>((listo) => {
                                    img.addEventListener('load', () => listo(), { once: true });
                                    img.addEventListener('error', () => listo(), { once: true });
                                }),
                        ),
                );
            } catch {
                // si algo falla al esperar, se imprime igual
            }
            // Sin tamaño de hoja propio (@page size): el papel lo define el driver (80 × 297). Con una hoja a medida
            // la ZKP8008 cortaba el lado derecho. El blanco del final lo recorta el driver con
            // "Blank space at page's end: Do not print"; el avance tras imprimir, con "Feed distance after print".

            terminado = true;
            ventana.addEventListener('afterprint', quitar, { once: true });
            setTimeout(() => iframe.remove(), 60_000); // por si afterprint no llega
            ventana.focus();
            ventana.print();
            resolve();
        };

        iframe.src = url;
        document.body.appendChild(iframe);
    });
}

/** Imprime el ticket de 80 mm de la venta */
export function imprimirTicketVenta(ventaId: number | string): Promise<void> {
    return imprimirTicketHtml(urlTicketVenta(ventaId));
}
