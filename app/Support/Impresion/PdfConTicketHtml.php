<?php

namespace App\Support\Impresion;

use Barryvdh\DomPDF\PDF;
use Illuminate\Http\Response;

/**
 * Wrapper de dompdf (Pdf::loadView / Pdf::loadHTML) que, si la petición trae ?accion=html, responde el
 * documento como HTML imprimible en vez del PDF. Así cualquier endpoint de impresión que termine en
 * ->stream() o ->download() soporta la impresión directa del ticket de 80 mm sin cambiar su controlador.
 *
 * Registrado en AppServiceProvider (binding 'dompdf.wrapper').
 */
class PdfConTicketHtml extends PDF
{
    public function stream(string $filename = 'document.pdf'): Response
    {
        return TicketHtml::solicitado() ? TicketHtml::responder($this) : parent::stream($filename);
    }

    public function download(string $filename = 'document.pdf'): Response
    {
        return TicketHtml::solicitado() ? TicketHtml::responder($this) : parent::download($filename);
    }
}
