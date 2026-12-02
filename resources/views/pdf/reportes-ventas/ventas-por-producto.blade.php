<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Ventas por producto</title>
    {{--
        Reporte de ventas por producto (A4 vertical) — estilo corporativo, compatible con DomPDF.
        Misma paleta que los demás reportes: tinta #0f172a · secundario #64748b · bordes #e2e8f0 · acento #1e3a5f.
    --}}
    <style>
        @page { size: A4 portrait; margin: 12mm 10mm 14mm 10mm; }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: Helvetica, Arial, sans-serif; font-size: 8px; line-height: 1.35; color: #1f2937; }

        .pie { position: fixed; bottom: -9mm; left: 0; right: 0; height: 6mm; border-top: 0.5px solid #cbd5e1; padding-top: 1.5mm; font-size: 7px; color: #64748b; }
        .pie table { width: 100%; border-collapse: collapse; }
        .pie .pagina:after { content: counter(page) " de " counter(pages); }

        .header { border-bottom: 2px solid #1e3a5f; padding-bottom: 6px; margin-bottom: 8px; }
        .header table { width: 100%; border-collapse: collapse; }
        .header td { vertical-align: bottom; }
        .empresa { font-size: 13px; font-weight: bold; color: #0f172a; }
        .empresa-sub { font-size: 8px; color: #64748b; margin-top: 1px; }
        .doc { text-align: right; }
        .doc-tipo { font-size: 6.5px; font-weight: bold; letter-spacing: 1.2px; text-transform: uppercase; color: #64748b; }
        .doc-titulo { font-size: 13px; font-weight: bold; color: #1e3a5f; }
        .doc-fecha { font-size: 7.5px; color: #64748b; margin-top: 1px; }

        /* Producto + parámetros */
        table.ficha { width: 100%; border-collapse: collapse; border: 0.5px solid #e2e8f0; border-top: 2px solid #1e3a5f; background: #f8fafc; margin-bottom: 8px; }
        table.ficha td { padding: 5px 8px; vertical-align: top; }
        .lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }
        .val { font-size: 9px; color: #0f172a; margin-top: 1px; }
        .val.grande { font-size: 11px; font-weight: bold; }
        .mono { font-family: 'Courier New', Courier, monospace; }

        /* KPIs */
        table.kpis { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
        table.kpis td { border: 0.5px solid #e2e8f0; padding: 5px 7px; width: 16.66%; }
        .kpi-val { font-size: 11px; font-weight: bold; color: #0f172a; margin-top: 1px; }
        .kpi-val.ambar { color: #b45309; }

        .aviso { border: 0.5px solid #fcd34d; background: #fffbeb; color: #92400e; padding: 4px 8px; margin-bottom: 8px; font-size: 7.5px; }

        table.datos { width: 100%; border-collapse: collapse; table-layout: fixed; }
        table.datos th { background: #f1f5f9; color: #334155; font-size: 6.5px; font-weight: bold; letter-spacing: 0.5px; text-transform: uppercase; text-align: left; padding: 4px; border-top: 0.5px solid #cbd5e1; border-bottom: 1px solid #94a3b8; }
        table.datos td { padding: 3px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top; }
        table.datos tr.par td { background: #fafbfc; }
        table.datos .r { text-align: right; }
        table.datos .mut { color: #64748b; }
        table.datos .fuerte { font-weight: bold; color: #0f172a; }
        table.datos tr.anulada td { color: #94a3b8; }
        table.datos tr.anulada td.monto { text-decoration: line-through; }
        .est-aprobado { color: #15803d; font-weight: bold; }
        .est-anulado { color: #b91c1c; font-weight: bold; }
        table.datos tr.anulada td.est-anulado { color: #b91c1c; } /* el estado no se atenúa con la fila */
        table.datos tfoot td { font-weight: bold; color: #0f172a; background: #f1f5f9; border-top: 1px solid #1e3a5f; padding: 4px; }

        .vacio-msg { text-align: center; padding: 30px; color: #64748b; border: 0.5px dashed #cbd5e1; }
    </style>
</head>
<body>
@php
    $cant = fn ($v) => rtrim(rtrim(number_format((float) $v, 6, ',', '.'), '0'), ',');
    $bs = fn ($v) => 'Bs ' . number_format((float) $v, 2, ',', '.');
@endphp

    <div class="pie">
        <table>
            <tr>
                <td>{{ $meta['empresa'] }} · Ventas por producto</td>
                <td style="text-align: center;">Generado {{ $meta['generado'] }} · {{ $meta['usuario'] }}</td>
                <td style="text-align: right;">Página <span class="pagina"></span></td>
            </tr>
        </table>
    </div>

    <div class="header">
        <table>
            <tr>
                <td>
                    <div class="empresa">{{ $meta['empresa'] }}</div>
                    <div class="empresa-sub">Detalle de ventas de un producto</div>
                </td>
                <td class="doc">
                    <div class="doc-tipo">Reporte de ventas</div>
                    <div class="doc-titulo">Ventas por producto</div>
                    <div class="doc-fecha">{{ $meta['generado'] }} · {{ $meta['usuario'] }}</div>
                </td>
            </tr>
        </table>
    </div>

    @if(! $producto)
        <div class="vacio-msg">No se seleccionó ningún producto.</div>
    @else
        <table class="ficha">
            <tr>
                <td style="width: 46%;">
                    <div class="lbl">Producto</div>
                    <div class="val grande">{{ $producto->nombre }}</div>
                    <div class="val mono" style="font-size: 7.5px; color: #64748b;">#{{ $producto->id }} · {{ $producto->sku ?: 'sin SKU' }}</div>
                </td>
                <td style="width: 22%;">
                    <div class="lbl">Período</div>
                    <div class="val">{{ $meta['periodo'] }}</div>
                </td>
                <td style="width: 16%;">
                    <div class="lbl">Estado</div>
                    <div class="val">{{ $meta['estado'] }}</div>
                </td>
                <td style="width: 16%;">
                    <div class="lbl">Ventas</div>
                    <div class="val">{{ $filas->count() }}</div>
                </td>
            </tr>
        </table>

        <table class="kpis">
            <tr>
                <td><div class="lbl">Cant. vendida</div><div class="kpi-val">{{ $cant($totales['cantidad_vendida']) }}</div></td>
                <td><div class="lbl">Cant. devuelta</div><div class="kpi-val {{ $totales['cantidad_devuelta'] > 0 ? 'ambar' : '' }}">{{ $cant($totales['cantidad_devuelta']) }}</div></td>
                <td><div class="lbl">Cant. neta</div><div class="kpi-val">{{ $cant($totales['cantidad_neta']) }}</div></td>
                <td><div class="lbl">Monto vendido</div><div class="kpi-val">{{ $bs($totales['monto_vendido']) }}</div></td>
                <td><div class="lbl">Monto devuelto</div><div class="kpi-val {{ $totales['monto_devuelto'] > 0 ? 'ambar' : '' }}">{{ $bs($totales['monto_devuelto']) }}</div></td>
                <td><div class="lbl">Monto neto</div><div class="kpi-val">{{ $bs($totales['monto_neto']) }}</div></td>
            </tr>
        </table>

        @if($meta['anuladas_incluidas'] > 0)
            <div class="aviso">Los totales incluyen {{ $meta['anuladas_incluidas'] }} {{ $meta['anuladas_incluidas'] === 1 ? 'venta anulada' : 'ventas anuladas' }}.</div>
        @endif

        @if($filas->isEmpty())
            <div class="vacio-msg">No hay ventas para este producto con los filtros aplicados.</div>
        @else
            @foreach($filas->chunk(250) as $bloque)
                <table class="datos">
                    <thead>
                        <tr>
                            <th style="width: 13%;">Venta</th>
                            <th style="width: 12%;">Fecha</th>
                            <th style="width: 22%;">Cliente</th>
                            <th style="width: 12%;">Vendedor</th>
                            <th style="width: 8%;" class="r">Cant.</th>
                            <th style="width: 7%;" class="r">Dev.</th>
                            <th style="width: 9%;" class="r">P. unit.</th>
                            <th style="width: 10%;" class="r">Monto neto</th>
                            <th style="width: 7%;">Estado</th>
                        </tr>
                    </thead>
                    <tbody>
                        @foreach($bloque as $i => $v)
                            @php $anulada = strtolower($v['estado'] ?? '') === 'anulado'; @endphp
                            <tr @class(['par' => $i % 2 === 1, 'anulada' => $anulada])>
                                <td><span class="fuerte">{{ $v['numero_venta'] ?: '#' . $v['venta_id'] }}</span><br><span class="mut mono" style="font-size: 6.5px;">#{{ $v['venta_id'] }}</span></td>
                                <td class="mut">{{ $v['fecha'] }}</td>
                                <td>{{ \Illuminate\Support\Str::limit($v['cliente'] ?? '', 38) }}</td>
                                <td class="mut">{{ \Illuminate\Support\Str::limit($v['vendedor'] ?? '—', 20) }}</td>
                                <td class="r fuerte">{{ $cant($v['cantidad_vendida']) }}</td>
                                <td class="r mut">{{ (float) $v['cantidad_devuelta'] > 0 ? $cant($v['cantidad_devuelta']) : '—' }}</td>
                                <td class="r mut">{{ number_format((float) $v['precio_unitario'], 2, ',', '.') }}</td>
                                <td class="r fuerte monto">{{ number_format((float) $v['monto_neto'], 2, ',', '.') }}</td>
                                <td class="{{ $anulada ? 'est-anulado' : (strtolower($v['estado'] ?? '') === 'aprobado' ? 'est-aprobado' : 'mut') }}">{{ $v['estado'] }}</td>
                            </tr>
                        @endforeach
                    </tbody>
                    @if($loop->last)
                        <tfoot>
                            <tr>
                                <td colspan="4">Total · {{ $filas->count() }} {{ $filas->count() === 1 ? 'venta' : 'ventas' }}</td>
                                <td class="r">{{ $cant($totales['cantidad_vendida']) }}</td>
                                <td class="r">{{ $cant($totales['cantidad_devuelta']) }}</td>
                                <td></td>
                                <td class="r">{{ number_format($totales['monto_neto'], 2, ',', '.') }}</td>
                                <td></td>
                            </tr>
                        </tfoot>
                    @endif
                </table>
            @endforeach
        @endif
    @endif
</body>
</html>
