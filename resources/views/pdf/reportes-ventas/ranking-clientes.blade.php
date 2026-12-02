<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Ranking de clientes</title>
    {{-- Ranking de clientes (A4 vertical) — estilo corporativo, compatible con DomPDF. --}}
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
        .lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }
        table.kpis { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        table.kpis td { border: 0.5px solid #e2e8f0; padding: 5px 7px; width: 20%; }
        .kpi-val { font-size: 11px; font-weight: bold; color: #0f172a; margin-top: 1px; }
        .neg { color: #b91c1c; }
        .seccion { font-size: 7px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; color: #64748b; border-bottom: 0.5px solid #e2e8f0; padding-bottom: 2px; margin: 10px 0 4px; }
        table.datos { width: 100%; border-collapse: collapse; table-layout: fixed; }
        table.datos th { background: #f1f5f9; color: #334155; font-size: 6.5px; font-weight: bold; letter-spacing: 0.5px; text-transform: uppercase; text-align: left; padding: 3.5px 4px; border-top: 0.5px solid #cbd5e1; border-bottom: 1px solid #94a3b8; }
        table.datos td { padding: 2.5px 4px; border-bottom: 0.5px solid #e2e8f0; }
        table.datos tr.par td { background: #fafbfc; }
        table.datos .r { text-align: right; }
        table.datos .mut { color: #94a3b8; }
        table.datos .fuerte { font-weight: bold; color: #0f172a; }
        .vacio { color: #64748b; padding: 8px; border: 0.5px dashed #cbd5e1; text-align: center; }
        .nota { font-size: 7px; color: #64748b; margin-top: 8px; }
    </style>
</head>
<body>
@php
    $bs = fn ($v) => number_format((float) $v, 2, ',', '.');
    $n = fn ($v) => (float) $v == (int) $v ? number_format((float) $v, 0, ',', '.') : number_format((float) $v, 2, ',', '.');
    $r = $datos['resumen'];
    $periodo = \Carbon\Carbon::parse($filtros['fecha_desde'])->format('d/m/Y') . ' – ' . \Carbon\Carbon::parse($filtros['fecha_hasta'])->format('d/m/Y');
    $secciones = [
        ['Mayor compra (monto)', $datos['topAprobadas'], 'monto'],
        ['Más unidades compradas', $datos['topProductos'], 'unidades'],
        ['Menos unidades compradas', $datos['menosProductos'], 'unidades'],
        ['Más ventas anuladas', $datos['topAnuladas'], 'anuladas'],
    ];
@endphp
    <div class="pie">
        <table><tr>
            <td>{{ $empresaNombre }} · Ranking de clientes</td>
            <td style="text-align: center;">Generado {{ $generado }} · {{ $usuario }}</td>
            <td style="text-align: right;">Página <span class="pagina"></span></td>
        </tr></table>
    </div>

    <div class="header">
        <table><tr>
            <td><div class="empresa">{{ $empresaNombre }}</div><div class="empresa-sub">Ventas aprobadas y facturadas, sin "Cliente general"</div></td>
            <td class="doc"><div class="doc-tipo">Reporte de ventas</div><div class="doc-titulo">Ranking de clientes</div><div class="doc-fecha">{{ $generado }} · {{ $usuario }}</div></td>
        </tr></table>
    </div>

    <div class="filtros"><span class="lbl">Filtros</span> &nbsp;Período: {{ $periodo }} · Top {{ $filtros['limite'] }} · Categoría: {{ $categoria ?? 'todas' }}</div>

    <table class="kpis"><tr>
        <td><div class="lbl">Clientes con compras</div><div class="kpi-val">{{ $n($r['clientes']) }}</div></td>
        <td><div class="lbl">Ventas</div><div class="kpi-val">{{ $n($r['ventas']) }}</div></td>
        <td><div class="lbl">Monto comprado</div><div class="kpi-val">Bs {{ $bs($r['monto']) }}</div></td>
        <td><div class="lbl">Unidades</div><div class="kpi-val">{{ $n($r['unidades']) }}</div></td>
        <td><div class="lbl">Anuladas</div><div class="kpi-val {{ $r['anuladas'] ? 'neg' : '' }}">{{ $n($r['anuladas']) }}</div></td>
    </tr></table>

    @foreach ($secciones as [$titulo, $filas, $clave])
        <div class="seccion">{{ $titulo }} · {{ count($filas) }}</div>
        @if (count($filas) === 0)
            <div class="vacio">Sin clientes en este ranking.</div>
        @else
            <table class="datos">
                <thead><tr>
                    <th style="width: 5%;" class="r">#</th>
                    <th style="width: 37%;">Cliente</th>
                    <th style="width: 10%;" class="r">Ventas</th>
                    <th style="width: 16%;" class="r">Comprado (Bs)</th>
                    <th style="width: 12%;" class="r">Unidades</th>
                    <th style="width: 20%;" class="r">Anuladas</th>
                </tr></thead>
                <tbody>
                    @foreach ($filas as $i => $c)
                        <tr @class(['par' => $i % 2 === 1])>
                            <td class="r mut">{{ $i + 1 }}</td>
                            <td><span class="fuerte">{{ \Illuminate\Support\Str::limit($c['nombre'], 45) }}</span> <span class="mut">{{ $c['codigo_cliente'] ?: '#' . $c['id'] }}</span></td>
                            <td class="r">{{ $n($c['total_ventas']) }}</td>
                            <td class="r {{ $clave === 'monto' ? 'fuerte' : '' }}">{{ $bs($c['monto_total']) }}</td>
                            <td class="r {{ $clave === 'unidades' ? 'fuerte' : '' }}">{{ $n($c['total_productos']) }}</td>
                            <td class="r {{ $c['anuladas'] ? 'neg' : 'mut' }}">{{ $c['anuladas'] ? $c['anuladas'] . ' · Bs ' . $bs($c['monto_anulado']) : '—' }}</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        @endif
    @endforeach

    <div class="nota">Las ventas a "Cliente general" no se incluyen: no identifican a un cliente. Unidades = suma de cantidades de las líneas de venta.</div>
</body>
</html>
