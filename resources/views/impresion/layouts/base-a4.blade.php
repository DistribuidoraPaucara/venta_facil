<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="X-UA-Compatible" content="ie=edge">
    <title>@yield('titulo', 'Documento')</title>
    {{--
        Estilo corporativo (Enterprise) para documentos A4 — compatible con DomPDF:
        sin flex/grid (se usan tablas y display:table), una sola fuente base, paleta neutra
        con un acento azul marino, reglas finas y cifras tabulares.

        Paleta: tinta #0f172a · texto #1f2937 · secundario #64748b · bordes #e2e8f0
                fondo suave #f8fafc · cabecera de tabla #f1f5f9 · acento #1e3a5f
    --}}
    <style>
        @page {
            margin: 14mm 13mm 18mm 13mm;
        }

        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: Helvetica, Arial, sans-serif;
            font-size: 10px;
            line-height: 1.4;
            color: #1f2937;
        }

        .page {
            padding: 0;
        }

        /* ===== Pie fijo en todas las páginas ===== */
        .pie {
            position: fixed;
            bottom: -11mm;
            left: 0;
            right: 0;
            height: 8mm;
            border-top: 0.5px solid #cbd5e1;
            padding-top: 2mm;
            font-size: 8px;
            color: #64748b;
        }

        .pie table {
            width: 100%;
            border-collapse: collapse;
        }

        .pie .pagina:after {
            content: counter(page);
        }

        /* ===== Encabezado corporativo ===== */
        .header {
            width: 100%;
            margin-bottom: 14px;
            border-bottom: 2px solid #1e3a5f;
            padding-bottom: 8px;
        }

        .header table.header-tabla {
            width: 100%;
            border-collapse: collapse;
        }

        .header td {
            vertical-align: middle;
        }

        .header-logo {
            width: 70px;
            padding-right: 10px;
        }

        .header-logo img {
            max-width: 64px;
            max-height: 48px;
        }

        .header-empresa {
            text-align: left;
            font-size: 9px;
            color: #64748b;
        }

        .header-empresa h1 {
            color: #0f172a;
            font-size: 14px;
            font-weight: bold;
            letter-spacing: 0.2px;
            margin-bottom: 2px;
        }

        .header-empresa p {
            margin: 1px 0;
            line-height: 1.35;
        }

        .header-doc {
            text-align: right;
            width: 45%;
        }

        .header-doc .doc-tipo {
            font-size: 7.5px;
            font-weight: bold;
            letter-spacing: 1.2px;
            text-transform: uppercase;
            color: #64748b;
        }

        .header-doc .doc-titulo {
            font-size: 13px;
            font-weight: bold;
            color: #1e3a5f;
            margin-top: 1px;
        }

        .header-doc .doc-fecha {
            font-size: 8.5px;
            color: #64748b;
            margin-top: 2px;
        }

        /* ===== Contenido ===== */
        .contenido-documento {
            width: 100%;
        }

        h2, h3 {
            color: #0f172a;
        }

        /* Bloque de información del documento (metadatos) */
        .documento-info {
            border: 0.5px solid #e2e8f0;
            border-top: 2px solid #1e3a5f;
            background: #f8fafc;
            padding: 8px 10px;
            margin-bottom: 12px;
            font-size: 9.5px;
        }

        /* Dos columnas sin flex: DomPDF soporta display:table */
        .documento-info-grid {
            display: table;
            width: 100%;
            table-layout: fixed;
        }

        /* Solo dentro de .documento-info-grid: algunas plantillas ponen la sección dentro de un <td>,
           y una table-cell anidada en una celda rompe DomPDF ("Frame not found in cellmap") */
        .documento-info-grid .documento-info-seccion {
            display: table-cell;
            vertical-align: top;
            padding-right: 10px;
        }

        .documento-info-grid .documento-info-seccion + .documento-info-seccion {
            padding-right: 0;
            padding-left: 10px;
            border-left: 0.5px solid #e2e8f0;
        }

        .documento-info table {
            width: 100%;
            border-collapse: collapse;
        }

        /* !important: varias plantillas traen colores inline heredados; se unifican aquí */
        .documento-info h2 {
            color: #1e3a5f !important;
            font-size: 12px !important;
            font-weight: bold;
            letter-spacing: 0.3px;
            margin-bottom: 5px;
        }

        .documento-info p {
            margin: 1.5px 0;
        }

        .documento-info strong {
            color: #64748b;
            font-weight: normal;
        }

        .documento-titulo {
            color: #1e3a5f;
            font-weight: bold;
        }

        .documento-numero {
            font-family: Helvetica, Arial, sans-serif;
            color: #0f172a;
        }

        .section-title,
        .seccion-titulo {
            font-size: 8px;
            font-weight: bold;
            letter-spacing: 1px;
            text-transform: uppercase;
            color: #64748b;
            border-bottom: 0.5px solid #e2e8f0;
            padding-bottom: 3px;
            margin: 12px 0 6px;
        }

        /* ===== Tablas de datos ===== */
        table.tabla-productos,
        table.tabla-datos {
            width: 100% !important;
            max-width: 100% !important;
            border-collapse: collapse;
            margin: 8px 0 12px;
            font-size: 9.5px;
        }

        table.tabla-productos thead th,
        table.tabla-datos thead th {
            background: #f1f5f9 !important;
            color: #334155 !important;
            font-size: 7.5px;
            font-weight: bold;
            letter-spacing: 0.6px;
            text-transform: uppercase;
            text-align: left;
            padding: 5px 6px;
            border-top: 0.5px solid #cbd5e1;
            border-bottom: 1px solid #94a3b8;
        }

        table.tabla-productos tbody td,
        table.tabla-datos tbody td {
            padding: 4px 6px;
            border-bottom: 0.5px solid #e2e8f0;
            vertical-align: top;
        }

        table.tabla-productos tbody tr:nth-child(even) td,
        table.tabla-datos tbody tr:nth-child(even) td {
            background-color: #fafbfc;
        }

        table.tabla-productos tfoot td,
        table.tabla-datos tfoot td {
            padding: 5px 6px;
            font-weight: bold;
            border-top: 1px solid #94a3b8;
            background: #f8fafc;
        }

        /* ===== Totales ===== */
        .totales {
            margin-top: 10px;
            text-align: right;
        }

        .totales table {
            margin-left: auto;
            width: 260px;
            border-collapse: collapse;
            font-size: 10px !important;
        }

        .totales td {
            padding: 3px 8px;
            color: #334155;
        }

        .totales td.text-right,
        .totales td:last-child {
            font-family: Helvetica, Arial, sans-serif;
            text-align: right;
            color: #0f172a;
        }

        .totales .subtotal-row td {
            border-top: 0.5px solid #e2e8f0;
        }

        .totales .total-final td {
            font-weight: bold;
            background: #f1f5f9;
            border-top: 1.5px solid #1e3a5f;
            color: #0f172a;
            padding: 5px 8px;
        }

        /* ===== Bloques informativos (neutros; el color no lleva información) ===== */
        .observaciones,
        .entrega-info,
        .estado-logistico,
        .informacion-pago {
            margin: 10px 0;
            padding: 7px 10px;
            background: #f8fafc !important;
            border: 0.5px solid #e2e8f0;
            border-left: 2px solid #1e3a5f !important;
            font-size: 9px !important;
            page-break-inside: avoid;
        }

        .observaciones strong,
        .entrega-info strong,
        .estado-logistico strong {
            display: block;
            margin-bottom: 3px;
            font-size: 7.5px;
            font-weight: bold;
            letter-spacing: 0.8px;
            text-transform: uppercase;
            color: #64748b !important;
        }

        .informacion-pago p,
        .cliente-info p {
            margin: 1.5px 0;
        }

        /* ===== QR ===== */
        .qr-container {
            margin: 10px 0;
            padding: 8px;
            text-align: center;
            border: 0.5px solid #e2e8f0;
        }

        .qr-box {
            text-align: center;
        }

        .qr-code {
            max-width: 80px;
            max-height: 80px;
            border: 0.5px solid #cbd5e1;
            padding: 3px;
            background: #fff;
        }

        .qr-label {
            margin-top: 3px;
            font-size: 8px;
            color: #64748b;
        }

        /* ===== Términos y condiciones ===== */
        .terminos-condiciones {
            margin-top: 16px;
            padding: 8px 10px;
            border: 0.5px solid #e2e8f0;
            font-size: 8px;
            color: #475569;
            page-break-inside: avoid;
        }

        .terminos-titulo {
            display: block;
            font-size: 7.5px;
            font-weight: bold;
            letter-spacing: 0.8px;
            text-transform: uppercase;
            color: #334155;
            margin-bottom: 5px;
            border-bottom: 0.5px solid #e2e8f0;
            padding-bottom: 3px;
        }

        .terminos-contenido {
            line-height: 1.35;
            margin-bottom: 5px;
        }

        .terminos-contenido ul {
            margin: 3px 0;
            padding-left: 12px;
        }

        .terminos-contenido li {
            margin: 2px 0;
        }

        .terminos-contacto {
            margin-top: 5px;
            padding-top: 5px;
            border-top: 0.5px solid #e2e8f0;
        }

        .terminos-contacto strong {
            display: block;
            margin-bottom: 2px;
        }

        .terminos-contacto p {
            margin: 1px 0;
        }

        /* ===== Firmas ===== */
        .firmas {
            margin-top: 40px;
            page-break-inside: avoid;
        }

        .firma-linea {
            border-top: 0.5px solid #334155;
            padding-top: 3px;
            font-size: 8.5px;
            color: #475569;
            text-align: center;
        }

        /* ===== Utilidades ===== */
        .text-right { text-align: right; }
        .text-center { text-align: center; }
        .text-left { text-align: left; }
        .bold { font-weight: bold; }
        .num, .mono { font-family: Helvetica, Arial, sans-serif; }
        .muted, .gris { color: #64748b; }
    </style>
</head>
<body>
    {{-- Pie fijo: empresa · fecha de emisión · número de página --}}
    <div class="pie">
        <table>
            <tr>
                <td>{{ $empresa->nombre_comercial ?? '' }} · @yield('titulo', 'Documento')</td>
                <td style="text-align: center;">Emitido {{ now()->format('d/m/Y H:i') }}</td>
                <td style="text-align: right;">Página <span class="pagina"></span></td>
            </tr>
        </table>
    </div>

    <div class="page">
        {{-- Encabezado corporativo: logo + empresa | tipo y título del documento --}}
        <div class="header">
            <table class="header-tabla">
                <tr>
                    @if(!empty($logo_footer_base64))
                        <td class="header-logo">
                            <img src="{{ $logo_footer_base64 }}" alt="{{ $empresa->nombre_comercial ?? '' }}">
                        </td>
                    @endif
                    <td class="header-empresa">
                        <h1>{{ $empresa->nombre_comercial ?? '' }}</h1>
                        @if(!empty($empresa->direccion))
                            <p>{{ $empresa->direccion }}</p>
                        @endif
                        @if(!empty($empresa->telefono))
                            <p>Tel. {{ $empresa->telefono }}</p>
                        @endif
                    </td>
                    <td class="header-doc">
                        <div class="doc-tipo">Documento</div>
                        <div class="doc-titulo">@yield('titulo', 'Documento')</div>
                        <div class="doc-fecha">{{ now()->format('d/m/Y H:i') }}</div>
                    </td>
                </tr>
            </table>
        </div>

        {{-- Contenido específico de cada documento --}}
        <div class="contenido-documento">
            @yield('contenido')
        </div>
    </div>
</body>
</html>
