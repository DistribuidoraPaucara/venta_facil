<?php

namespace App\Support\Impresion;

use Barryvdh\DomPDF\PDF;
use Illuminate\Http\Response;

/**
 * Ticket de 80 mm como página HTML, para imprimirlo desde el navegador (iframe oculto + print()).
 *
 * Un PDF en un iframe oculto no se imprime bien en Chrome; el HTML sí, y con Chrome abierto con
 * --kiosk-printing va directo a la impresora predeterminada del equipo, sin diálogo.
 * Es exactamente el HTML que dompdf recibió de la plantilla (sin renderizar el PDF).
 *
 * Frontend: resources/js/presentation/components/impresion/imprimirTicket.ts (exige la meta "ticket-impresion").
 */
class TicketHtml
{
    /** ¿La petición pide el ticket como HTML? (?accion=html) */
    public static function solicitado(): bool
    {
        return request()->query('accion', request()->input('accion')) === 'html';
    }

    public static function responder(PDF $pdf, string $tipo = 'documento'): Response
    {
        $html = $pdf->getDomPDF()->getDom()->saveHTML();

        // Ancho fluido: el ticket ocupa el 100% de la hoja que da el driver, sea cual sea (con un ancho fijo en
        // mm la ZKP8008 cortaba el lado derecho). Margen extra a la derecha por el área no imprimible.
        // Texto en negro puro: en "Print as image" la térmica convierte los grises en puntos casi ilegibles.
        // La meta marca la página como ticket: el navegador solo imprime si la encuentra (no una página de error).
        $estiloImpresion = '<meta name="ticket-impresion" content="' . e($tipo) . '">'
            . '<style>'
            . '@page{margin:0}'
            . 'html,body{width:auto !important;max-width:none !important;min-width:0 !important;margin:0 !important}'
            . 'body{padding:0 4mm 0 1mm !important}'
            . '*{color:#000 !important}'
            // Letra más grande y gruesa: la fina de 6-7 pt salía tenue en la térmica ("Print as image" + escala)
            . 'body{font-family:Arial,Helvetica,sans-serif !important;font-size:8.5pt !important;font-weight:600 !important;line-height:1.25 !important}'
            . '.small,.son,.pie,.caja,.empresa .info,.items .th td,.items .combo td{font-size:7.5pt !important}'
            . '.titulo td{font-size:10pt !important}.totales .total td{font-size:11pt !important}.empresa .nombre{font-size:11pt !important}'
            . 'img{max-width:100% !important;height:auto}'
            . '</style>';

        $html = stripos($html, '</head>') !== false
            ? str_ireplace('</head>', $estiloImpresion . '</head>', $html)
            : $estiloImpresion . $html;

        return response($html, 200)
            ->header('Content-Type', 'text/html; charset=UTF-8')
            ->header('Cache-Control', 'no-store');
    }
}
