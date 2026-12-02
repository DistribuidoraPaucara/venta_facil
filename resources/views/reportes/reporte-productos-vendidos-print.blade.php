<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Productos vendidos</title>
    {{--
        Reporte de productos vendidos (A4 vertical) — estilo corporativo, compatible con DomPDF.
        Misma paleta que los demás reportes: tinta #0f172a · secundario #64748b · bordes #e2e8f0 · acento #1e3a5f.
        Variables: $productos, $ventas, $totales, $fechaDesde, $fechaHasta, $usuarioNombre, $clienteNombre,
                   $productoNombre, $empresaNombre, $generadoPor.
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

        table.ficha { width: 100%; border-collapse: collapse; border: 0.5px solid #e2e8f0; border-top: 2px solid #1e3a5f; background: #f8fafc; margin-bottom: 8px; }
        table.ficha td { padding: 5px 8px; vertical-align: top; }
        .lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }
        .val { font-size: 9px; color: #0f172a; margin-top: 1px; }

        table.kpis { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
        table.kpis td { border: 0.5px solid #e2e8f0; padding: 5px 8px; width: 25%; }
        .kpi-val { font-size: 12px; font-weight: bold; color: #0f172a; margin-top: 1px; }

        .seccion { font-size: 7px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; color: #64748b; border-bottom: 0.5px solid #e2e8f0; padding-bottom: 2px; margin: 10px 0 4px; }
        .seccion span { color: #94a3b8; font-weight: normal; letter-spacing: 0; text-transform: none; }

        table.datos { width: 100%; border-collapse: collapse; table-layout: fixed; }
        table.datos th { background: #f1f5f9; color: #334155; font-size: 6.5px; font-weight: bold; letter-spacing: 0.5px; text-transform: uppercase; text-align: left; padding: 4px; border-top: 0.5px solid #cbd5e1; border-bottom: 1px solid #94a3b8; }
        table.datos td { padding: 3px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top; }
        table.datos tr.par td { background: #fafbfc; }
        table.datos .r { text-align: right; }
        table.datos .mut { color: #64748b; }
        table.datos .fuerte { font-weight: bold; color: #0f172a; }
        table.datos .mono { font-family: 'Courier New', Courier, monospace; font-size: 7px; }
        .est-aprobado { color: #15803d; font-weight: bold; }
        .est-anulado { color: #b91c1c; font-weight: bold; }
        table.datos tfoot td { font-weight: bold; color: #0f172a; background: #f1f5f9; border-top: 1px solid #1e3a5f; padding: 4px; }

        .vacio-msg { text-align: center; padding: 20px; color: #64748b; border: 0.5px dashed #cbd5e1; }
    </style>
</head>
<body>
@php
    $productos = collect($productos);
    $ventas = collect($ventas);
    $cant = fn ($v) => rtrim(rtrim(number_format((float) $v, 4, ',', '.'), '0'), ',');
    $bs = fn ($v) => number_format((float) $v, 2, ',', '.');
    $totalVentas = $ventas->sum(fn ($v) => (float) ($v['total'] ?? 0));
@endphp

    <div class="pie">
        <table>
            <tr>
                <td>{{ $empresaNombre }} · Productos vendidos</td>
                <td style="text-align: center;">Generado {{ now()->format('d/m/Y H:i') }}{{ $generadoPor ? ' · ' . $generadoPor : '' }}</td>
                <td style="text-align: right;">Página <span class="pagina"></span></td>
            </tr>
        </table>
    </div>

    <div class="header">
        <table>
            <tr>
                <td>
                    <div class="empresa">{{ $empresaNombre }}</div>
                    <div class="empresa-sub">Proformas convertidas en ventas aprobadas</div>
                </td>
                <td class="doc">
                    <div class="doc-tipo">Reporte de ventas</div>
                    <div class="doc-titulo">Productos vendidos</div>
                    <div class="doc-fecha">{{ now()->format('d/m/Y H:i') }}{{ $generadoPor ? ' · ' . $generadoPor : '' }}</div>
                </td>
            </tr>
        </table>
    </div>

    <table class="ficha">
        <tr>
            <td style="width: 25%;"><div class="lbl">Período</div><div class="val">{{ $fechaDesde }} – {{ $fechaHasta }}</div></td>
            <td style="width: 25%;"><div class="lbl">Preventista</div><div class="val">{{ $usuarioNombre ?: 'Todos' }}</div></td>
            <td style="width: 25%;"><div class="lbl">Cliente</div><div class="val">{{ $clienteNombre ?: 'Todos' }}</div></td>
            <td style="width: 25%;"><div class="lbl">Producto</div><div class="val">{{ $productoNombre ?: 'Todos' }}</div></td>
        </tr>
    </table>

    <table class="kpis">
        <tr>
            <td><div class="lbl">Productos distintos</div><div class="kpi-val">{{ number_format($totales['cantidad_productos'] ?? $productos->count(), 0, ',', '.') }}</div></td>
            <td><div class="lbl">Cantidad vendida</div><div class="kpi-val">{{ $cant($totales['cantidad_total_vendida'] ?? 0) }}</div></td>
            <td><div class="lbl">Total vendido</div><div class="kpi-val">Bs {{ $bs($totales['total_venta_general'] ?? 0) }}</div></td>
            <td><div class="lbl">Ventas</div><div class="kpi-val">{{ number_format($ventas->count(), 0, ',', '.') }}</div></td>
        </tr>
    </table>

    {{-- Productos --}}
    <div class="seccion">Productos vendidos <span>· {{ $productos->count() }}</span></div>
    @if($productos->isEmpty())
        <div class="vacio-msg">No hay productos vendidos en el período seleccionado.</div>
    @else
        @foreach($productos->chunk(250) as $bloque)
            <table class="datos">
                <thead>
                    <tr>
                        <th style="width: 7%;">ID</th>
                        <th style="width: 43%;">Producto</th>
                        <th style="width: 14%;">Código</th>
                        <th style="width: 11%;" class="r">Cantidad</th>
                        <th style="width: 12%;" class="r">Precio prom.</th>
                        <th style="width: 13%;" class="r">Total (Bs)</th>
                    </tr>
                </thead>
                <tbody>
                    @foreach($bloque as $i => $p)
                        <tr @class(['par' => $i % 2 === 1])>
                            <td class="mut mono">{{ $p['id'] ?? '' }}</td>
                            <td class="fuerte">{{ \Illuminate\Support\Str::limit($p['nombre'] ?? '', 70) }}</td>
                            <td class="mut mono">{{ $p['codigo'] ?: '—' }}</td>
                            <td class="r fuerte">{{ $cant($p['cantidad_total'] ?? 0) }}</td>
                            <td class="r mut">{{ $bs($p['precio_promedio'] ?? 0) }}</td>
                            <td class="r fuerte">{{ $bs($p['total_venta'] ?? 0) }}</td>
                        </tr>
                    @endforeach
                </tbody>
                @if($loop->last)
                    <tfoot>
                        <tr>
                            <td colspan="3">Total · {{ $productos->count() }} productos</td>
                            <td class="r">{{ $cant($totales['cantidad_total_vendida'] ?? $productos->sum('cantidad_total')) }}</td>
                            <td></td>
                            <td class="r">{{ $bs($totales['total_venta_general'] ?? $productos->sum('total_venta')) }}</td>
                        </tr>
                    </tfoot>
                @endif
            </table>
        @endforeach
    @endif

    {{-- Ventas --}}
    <div class="seccion" style="margin-top: 14px;">Ventas aprobadas <span>· {{ $ventas->count() }}</span></div>
    @if($ventas->isEmpty())
        <div class="vacio-msg">No hay ventas en el período seleccionado.</div>
    @else
        @foreach($ventas->chunk(250) as $bloque)
            <table class="datos">
                <thead>
                    <tr>
                        <th style="width: 15%;">Venta</th>
                        <th style="width: 10%;">Proforma</th>
                        <th style="width: 30%;">Cliente</th>
                        <th style="width: 16%;">Creado por</th>
                        <th style="width: 10%;">Fecha</th>
                        <th style="width: 8%;">Estado</th>
                        <th style="width: 11%;" class="r">Total (Bs)</th>
                    </tr>
                </thead>
                <tbody>
                    @foreach($bloque as $i => $v)
                        @php $estado = strtolower($v['estado'] ?? ''); @endphp
                        <tr @class(['par' => $i % 2 === 1])>
                            <td><span class="fuerte">{{ $v['numero'] ?? '' }}</span><br><span class="mut mono" style="font-size: 6.5px;">#{{ $v['id'] ?? '' }}</span></td>
                            <td class="mut mono">{{ ! empty($v['proforma_id']) ? '#' . $v['proforma_id'] : (! empty($v['proforma']['id']) ? '#' . $v['proforma']['id'] : '—') }}</td>
                            <td>{{ \Illuminate\Support\Str::limit($v['cliente'] ?? '', 45) }}</td>
                            <td class="mut">{{ \Illuminate\Support\Str::limit($v['usuario'] ?? '', 24) }}</td>
                            <td class="mut">{{ ! empty($v['fecha']) ? \Carbon\Carbon::parse($v['fecha'])->format('d/m/Y') : '—' }}</td>
                            <td class="{{ $estado === 'aprobado' ? 'est-aprobado' : ($estado === 'anulado' ? 'est-anulado' : 'mut') }}">{{ ucfirst($estado) ?: '—' }}</td>
                            <td class="r fuerte">{{ $bs($v['total'] ?? 0) }}</td>
                        </tr>
                    @endforeach
                </tbody>
                @if($loop->last)
                    <tfoot>
                        <tr>
                            <td colspan="6">Total · {{ $ventas->count() }} ventas</td>
                            <td class="r">{{ $bs($totalVentas) }}</td>
                        </tr>
                    </tfoot>
                @endif
            </table>
        @endforeach
    @endif
</body>
</html>
