<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Análisis de ventas</title>
    {{-- Análisis de ventas (A4 vertical) — estilo corporativo, compatible con DomPDF. Misma paleta que los demás reportes. --}}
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

        .filtros { border: 0.5px solid #e2e8f0; border-left: 2px solid #1e3a5f; background: #f8fafc; padding: 4px 8px; margin-bottom: 8px; font-size: 7.5px; color: #475569; }
        .filtros .lbl, .lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }

        table.kpis { width: 100%; border-collapse: collapse; margin-bottom: 4px; }
        table.kpis td { border: 0.5px solid #e2e8f0; padding: 5px 7px; width: 16.66%; vertical-align: top; }
        .kpi-val { font-size: 11px; font-weight: bold; color: #0f172a; margin-top: 1px; }
        .kpi-sub { font-size: 6.8px; color: #64748b; margin-top: 1px; }
        .pos { color: #15803d; }
        .neg { color: #b91c1c; }
        .nota { font-size: 7px; color: #64748b; margin-bottom: 8px; }

        .seccion { font-size: 7px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; color: #64748b; border-bottom: 0.5px solid #e2e8f0; padding-bottom: 2px; margin: 12px 0 4px; }
        table.datos { width: 100%; border-collapse: collapse; table-layout: fixed; }
        table.datos th { background: #f1f5f9; color: #334155; font-size: 6.5px; font-weight: bold; letter-spacing: 0.5px; text-transform: uppercase; text-align: left; padding: 3.5px 4px; border-top: 0.5px solid #cbd5e1; border-bottom: 1px solid #94a3b8; }
        table.datos td { padding: 2.5px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: middle; }
        table.datos tr.par td { background: #fafbfc; }
        table.datos .r { text-align: right; }
        table.datos .mut { color: #94a3b8; }
        table.datos .fuerte { font-weight: bold; color: #0f172a; }
        table.datos tfoot td { font-weight: bold; color: #0f172a; background: #f1f5f9; border-top: 1px solid #1e3a5f; padding: 3.5px 4px; }

        /* Barra de participación (una celda de tabla con ancho proporcional) */
        /* !important: la barra va anidada dentro de table.datos y heredaría padding, borde y el fondo de las filas alternas */
        table.barra { width: 100%; border-collapse: collapse; margin-top: 1px; }
        table.barra td { height: 4px; padding: 0 !important; border: none !important; }
        table.barra td.barra-fill { background: #1e3a5f !important; }
        table.barra td.barra-fondo { background: #e2e8f0 !important; }

        table.dos { width: 100%; border-collapse: collapse; }
        table.dos > tbody > tr > td { width: 50%; vertical-align: top; }
        table.dos > tbody > tr > td:first-child { padding-right: 6px; }
        table.dos > tbody > tr > td:last-child { padding-left: 6px; }
    </style>
</head>
<body>
@php
    $bs = fn ($v) => number_format((float) $v, 2, ',', '.');
    $n = fn ($v) => (float) $v == (int) $v ? number_format((float) $v, 0, ',', '.') : number_format((float) $v, 2, ',', '.');
    $k = $datos['kpis'];
    $a = $datos['anterior'];
    $delta = function ($v) {
        if ($v === null) return '<span>sin datos previos</span>';
        if ((float) $v == 0) return '<span>igual que el anterior</span>';
        $cls = $v > 0 ? 'pos' : 'neg';
        return '<span class="' . $cls . '"><b>' . ($v > 0 ? '+' : '') . number_format($v, 1, ',', '.') . '%</b></span> vs anterior';
    };
    $barra = function ($pct) {
        $pct = max(0, min(100, (float) $pct));
        if ($pct <= 0) return '<table class="barra"><tr><td class="barra-fondo"></td></tr></table>';
        if ($pct >= 100) return '<table class="barra"><tr><td class="barra-fill"></td></tr></table>';
        return '<table class="barra"><tr><td class="barra-fill" style="width: ' . $pct . '%;"></td><td class="barra-fondo"></td></tr></table>';
    };
    $fFecha = fn ($iso) => \Carbon\Carbon::parse($iso)->format('d/m/Y');
@endphp

    <div class="pie">
        <table>
            <tr>
                <td>{{ $empresaNombre }} · Análisis de ventas</td>
                <td style="text-align: center;">Generado {{ $generado }} · {{ $usuario }}</td>
                <td style="text-align: right;">Página <span class="pagina"></span></td>
            </tr>
        </table>
    </div>

    <div class="header">
        <table>
            <tr>
                <td>
                    <div class="empresa">{{ $empresaNombre }}</div>
                    <div class="empresa-sub">Ventas aprobadas y facturadas</div>
                </td>
                <td class="doc">
                    <div class="doc-tipo">Reporte de ventas</div>
                    <div class="doc-titulo">Análisis de ventas</div>
                    <div class="doc-fecha">{{ $generado }} · {{ $usuario }}</div>
                </td>
            </tr>
        </table>
    </div>

    <div class="filtros"><span class="lbl">Filtros</span> &nbsp;{{ implode('   ·   ', $filtrosTexto) }}</div>

    {{-- Indicadores --}}
    <table class="kpis">
        <tr>
            <td><div class="lbl">Total vendido</div><div class="kpi-val">Bs {{ $bs($k['total']) }}</div><div class="kpi-sub">{!! $delta($a['var_total']) !!}</div></td>
            <td><div class="lbl">Ventas</div><div class="kpi-val">{{ $n($k['ventas']) }}</div><div class="kpi-sub">{!! $delta($a['var_ventas']) !!}</div></td>
            <td><div class="lbl">Ticket promedio</div><div class="kpi-val">Bs {{ $bs($k['ticket']) }}</div><div class="kpi-sub">{!! $delta($a['var_ticket']) !!}</div></td>
            <td><div class="lbl">Unidades</div><div class="kpi-val">{{ $n($k['unidades']) }}</div></td>
            <td><div class="lbl">Clientes distintos</div><div class="kpi-val">{{ $n($k['clientes']) }}</div></td>
            <td><div class="lbl">Anuladas</div><div class="kpi-val {{ $k['anuladas'] ? 'neg' : '' }}">{{ $n($k['anuladas']) }}</div><div class="kpi-sub">Bs {{ $bs($k['anuladas_monto']) }} fuera del total</div></td>
        </tr>
    </table>
    <div class="nota">Período anterior ({{ $fFecha($a['desde']) }} – {{ $fFecha($a['hasta']) }}): Bs {{ $bs($a['total']) }} en {{ $n($a['ventas']) }} ventas.</div>

    {{-- Serie por período --}}
    @php $maxSerie = max(1, collect($datos['serie'])->max('total')); @endphp
    <div class="seccion">Ventas {{ ['dia' => 'por día', 'semana' => 'por semana', 'mes' => 'por mes'][$filtros['agrupacion_efectiva']] }}</div>
    <table class="datos">
        <thead>
            <tr>
                <th style="width: 16%;">Período</th>
                <th style="width: 12%;" class="r">Ventas</th>
                <th style="width: 16%;" class="r">Vendido (Bs)</th>
                <th style="width: 14%;" class="r">Ticket (Bs)</th>
                <th style="width: 10%;" class="r">Anuladas</th>
                <th style="width: 32%;"></th>
            </tr>
        </thead>
        <tbody>
            @foreach ($datos['serie'] as $i => $s)
                <tr @class(['par' => $i % 2 === 1])>
                    <td @class(['mut' => ! $s['ventas']])>{{ $s['etiqueta'] }}</td>
                    <td class="r">{{ $s['ventas'] ? $n($s['ventas']) : '—' }}</td>
                    <td class="r fuerte">{{ $bs($s['total']) }}</td>
                    <td class="r">{{ $s['ventas'] ? $bs($s['ticket']) : '—' }}</td>
                    <td class="r {{ $s['anuladas'] ? 'neg' : 'mut' }}">{{ $s['anuladas'] ?: '—' }}</td>
                    <td>{!! $barra($s['total'] / $maxSerie * 100) !!}</td>
                </tr>
            @endforeach
        </tbody>
        <tfoot>
            <tr>
                <td>Total</td>
                <td class="r">{{ $n($k['ventas']) }}</td>
                <td class="r">{{ $bs($k['total']) }}</td>
                <td class="r">{{ $bs($k['ticket']) }}</td>
                <td class="r">{{ $k['anuladas'] }}</td>
                <td></td>
            </tr>
        </tfoot>
    </table>

    {{-- Vendedores y formas de pago --}}
    <table class="dos" style="margin-top: 4px;">
        <tr>
            <td>
                <div class="seccion">Vendedores</div>
                <table class="datos">
                    <thead>
                        <tr>
                            <th style="width: 36%;">Vendedor</th>
                            <th style="width: 14%;" class="r">Ventas</th>
                            <th style="width: 24%;" class="r">Vendido (Bs)</th>
                            <th style="width: 26%;" class="r">% total</th>
                        </tr>
                    </thead>
                    <tbody>
                        @foreach ($datos['vendedores'] as $i => $v)
                            <tr @class(['par' => $i % 2 === 1])>
                                <td>{{ \Illuminate\Support\Str::limit($v['nombre'], 24) }}@if ($v['anuladas'])<br><span class="neg" style="font-size: 6.5px;">{{ $v['anuladas'] }} anuladas</span>@endif</td>
                                <td class="r">{{ $n($v['ventas']) }}</td>
                                <td class="r fuerte">{{ $bs($v['total']) }}</td>
                                <td class="r">{{ number_format($v['participacion'], 1, ',', '.') }}%{!! $barra($v['participacion']) !!}</td>
                            </tr>
                        @endforeach
                    </tbody>
                </table>
            </td>
            <td>
                <div class="seccion">Formas de pago</div>
                <table class="datos">
                    <thead>
                        <tr>
                            <th style="width: 36%;">Forma de pago</th>
                            <th style="width: 14%;" class="r">Ventas</th>
                            <th style="width: 24%;" class="r">Vendido (Bs)</th>
                            <th style="width: 26%;" class="r">% total</th>
                        </tr>
                    </thead>
                    <tbody>
                        @foreach ($datos['pagos'] as $i => $p)
                            <tr @class(['par' => $i % 2 === 1])>
                                <td>{{ $p['nombre'] }}</td>
                                <td class="r">{{ $n($p['ventas']) }}</td>
                                <td class="r fuerte">{{ $bs($p['total']) }}</td>
                                <td class="r">{{ number_format($p['participacion'], 1, ',', '.') }}%{!! $barra($p['participacion']) !!}</td>
                            </tr>
                        @endforeach
                    </tbody>
                </table>
                <div class="nota" style="margin-top: 3px;">"Mixto": pagada con más de una forma (sin desglose).</div>
            </td>
        </tr>
    </table>

    {{-- Categorías y marcas (top 25 cada una) --}}
    <table class="dos">
        <tr>
            @foreach (['Categorías' => $datos['categorias'], 'Marcas' => $datos['marcas']] as $titulo => $filas)
                <td>
                    <div class="seccion">{{ $titulo }} · {{ count($filas) }}{{ count($filas) > 25 ? ' (top 25)' : '' }}</div>
                    <table class="datos">
                        <thead>
                            <tr>
                                <th style="width: 44%;">{{ $titulo === 'Categorías' ? 'Categoría' : 'Marca' }}</th>
                                <th style="width: 16%;" class="r">Unid.</th>
                                <th style="width: 22%;" class="r">Vendido (Bs)</th>
                                <th style="width: 18%;" class="r">%</th>
                            </tr>
                        </thead>
                        <tbody>
                            @foreach (array_slice($filas, 0, 25) as $i => $f)
                                <tr @class(['par' => $i % 2 === 1])>
                                    <td @class(['mut' => $f['id'] === null])>{{ \Illuminate\Support\Str::limit($f['nombre'], 28) }}</td>
                                    <td class="r">{{ $n($f['unidades']) }}</td>
                                    <td class="r fuerte">{{ $bs($f['monto']) }}</td>
                                    <td class="r">{{ number_format($f['participacion'], 1, ',', '.') }}%</td>
                                </tr>
                            @endforeach
                        </tbody>
                    </table>
                </td>
            @endforeach
        </tr>
    </table>
    <div class="nota" style="margin-top: 4px;">
        Categorías y marcas: montos por línea de venta, antes de descuentos aplicados a la venta completa (Bs {{ $bs($k['descuentos']) }} en el período).
        Vendedor = usuario que registró la venta.
    </div>
</body>
</html>
