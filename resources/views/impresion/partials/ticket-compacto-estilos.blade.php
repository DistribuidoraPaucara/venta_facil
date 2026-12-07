{{-- Estilos del ticket compacto de 80 mm (ventas, proformas). Márgenes mínimos para ahorrar papel. --}}
    <style>
        /* Versión compacta: márgenes mínimos y una línea por producto para ahorrar papel */
        @page { margin: 4pt 4pt 2pt; }
        * { box-sizing: border-box; }
        body { margin: 0; font-family: 'DejaVu Sans', sans-serif; font-size: 7pt; line-height: 1.2; color: #000; }
        table { width: 100%; border-collapse: collapse; }
        td { padding: 0.5pt 0; vertical-align: top; }
        .r { text-align: right; white-space: nowrap; font-family: 'DejaVu Sans Mono', monospace; }
        .c { text-align: center; }
        .b { font-weight: bold; }
        .muted { color: #444; }
        .small { font-size: 6pt; }

        .empresa { text-align: center; }
        .empresa img { max-width: 110pt; max-height: 34pt; }
        .empresa .nombre { font-size: 9.5pt; font-weight: bold; }
        .empresa .info { font-size: 6pt; }

        .titulo { margin-top: 2pt; }
        .titulo td { padding: 1.5pt 0 1pt; border-top: 1.5pt solid #000; border-bottom: 0.5pt solid #000; text-align: center; font-size: 8.5pt; font-weight: bold; letter-spacing: 1pt; }
        .folio { text-align: center; margin: 1.5pt 0 2pt; }

        .anulada { margin: 2pt 0; border: 3pt double #000; text-align: center; padding: 1pt; font-size: 10pt; font-weight: bold; letter-spacing: 2pt; }

        .kv td:first-child { color: #444; width: 17%; }

        .items { margin-top: 2pt; }
        .items .th td { font-size: 6pt; font-weight: bold; border-top: 0.5pt solid #000; border-bottom: 0.5pt solid #000; padding: 0.5pt 0; }
        .items .linea td { border-bottom: 0.5pt dotted #999; padding: 1pt 0; }
        .items .combo td { font-size: 6pt; color: #444; padding: 0 0 0 6pt; }

        .totales td { padding: 0.5pt 0; }
        .totales .total td { border-top: 1pt solid #000; border-bottom: 1pt solid #000; font-size: 9.5pt; font-weight: bold; padding: 1.5pt 0; }
        .son { margin-top: 1pt; font-size: 6pt; }

        .caja { margin-top: 2pt; border-top: 0.5pt dashed #000; padding-top: 1.5pt; font-size: 6.5pt; }
        .pie { margin-top: 3pt; text-align: center; font-size: 6pt; border-top: 0.5pt dashed #000; padding-top: 1.5pt; }
    </style>
