@php
    /*
     * Cierre de caja · A4
     * Vista independiente con el mismo contenido que el ticket de 80 mm (cifras de ResumenCierreCaja).
     * dompdf no soporta flex/grid: las columnas se arman con tablas.
     */
    extract(\App\Support\ResumenCierreCaja::armar(compact(
        'apertura', 'cierre', 'efectivoEsperado', 'ventasPorTipoPagoCompleto',
        'sumatorialVentasCredito', 'cantidadVentasCredito', 'sumatorialVentasAnuladas'
    )));
    $bs         = fn ($n) => \App\Support\ResumenCierreCaja::bs($n);
    $impresoPor = is_string($usuario) ? $usuario : ($usuario->name ?? 'Sistema');
    $estado     = $cierre->estadoCierre?->nombre;
    $duracion   = $fechaCierre ? $apertura->fecha->diff($fechaCierre) : null;

    // El color solo marca el resultado, y siempre acompaña a la palabra
    $tono = [
        'CUADRA'   => ['borde' => '#15803d', 'fondo' => '#f0fdf4', 'texto' => '#166534', 'detalle' => 'Lo contado coincide con lo esperado'],
        'SOBRANTE' => ['borde' => '#c2410c', 'fondo' => '#fff7ed', 'texto' => '#9a3412', 'detalle' => 'Hay más dinero del esperado'],
        'FALTANTE' => ['borde' => '#b91c1c', 'fondo' => '#fef2f2', 'texto' => '#991b1b', 'detalle' => 'Hay menos dinero del esperado'],
    ][$resultado];
@endphp
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Cierre de caja #{{ $cierre->id }}</title>
    <style>
        @page { margin: 34pt 38pt 46pt; }
        * { box-sizing: border-box; }
        body { margin: 0; font-family: 'DejaVu Sans', sans-serif; font-size: 8.5pt; line-height: 1.4; color: #111827; }
        table { width: 100%; border-collapse: collapse; }
        td, th { vertical-align: top; }
        .num { text-align: right; white-space: nowrap; font-family: 'DejaVu Sans Mono', monospace; }
        .c { text-align: center; }
        .b { font-weight: bold; }
        .muted { color: #6b7280; }
        .small { font-size: 7.5pt; }

        /* Encabezado */
        .cab td { vertical-align: middle; }
        .cab .logo img { max-height: 52pt; max-width: 120pt; }
        .cab .empresa { padding-left: 10pt; }
        .cab .empresa .nombre { font-size: 14pt; font-weight: bold; }
        .cab .doc { text-align: right; }
        .cab .doc .tipo { font-size: 15pt; font-weight: bold; letter-spacing: 1.5pt; }
        .cab .doc .folio { font-size: 9pt; margin-top: 2pt; }
        .estado { display: inline-block; margin-top: 4pt; padding: 1pt 6pt; border: 0.75pt solid #9ca3af; border-radius: 3pt; font-size: 7pt; font-weight: bold; letter-spacing: .5pt; color: #374151; }
        .filete { border-top: 2pt solid #111827; border-bottom: 0.5pt solid #111827; height: 3pt; margin: 10pt 0 12pt; }

        /* Indicadores */
        .kpis td { width: 25%; padding: 0 4pt; }
        .kpis td:first-child { padding-left: 0; }
        .kpis td:last-child { padding-right: 0; }
        .kpi { border: 0.75pt solid #d1d5db; border-left: 3pt solid #374151; padding: 6pt 8pt; }
        .kpi .et { font-size: 7pt; font-weight: bold; letter-spacing: .6pt; color: #6b7280; text-transform: uppercase; }
        .kpi .val { font-size: 13pt; font-weight: bold; font-family: 'DejaVu Sans Mono', monospace; margin-top: 2pt; }
        .kpi .det { font-size: 7pt; color: #6b7280; }

        /* Columnas y secciones */
        .cols > tbody > tr > td { width: 50%; }
        .cols > tbody > tr > td:first-child { padding-right: 9pt; }
        .cols > tbody > tr > td:last-child { padding-left: 9pt; }
        .seccion { margin-top: 14pt; }
        .titulo { font-size: 7.5pt; font-weight: bold; letter-spacing: 1pt; text-transform: uppercase; color: #374151; border-bottom: 1pt solid #111827; padding-bottom: 2pt; margin-bottom: 3pt; }
        .tabla td, .tabla th { padding: 3.5pt 4pt; }
        .tabla th { font-size: 7pt; font-weight: bold; color: #6b7280; text-transform: uppercase; letter-spacing: .4pt; text-align: left; border-bottom: 0.75pt solid #9ca3af; }
        .tabla th.num { text-align: right; }
        .tabla tbody td { border-bottom: 0.5pt solid #e5e7eb; }
        .tabla .sub td { border-top: 0.75pt solid #111827; border-bottom: none; font-weight: bold; }
        .tabla .total td { border-top: 1.5pt solid #111827; border-bottom: 1.5pt solid #111827; font-weight: bold; font-size: 10pt; background: #f3f4f6; padding: 5pt 4pt; }
        .tabla .detalle td { font-size: 7.5pt; color: #6b7280; border-bottom: none; padding-top: 1pt; padding-bottom: 1pt; }
        .kv td { padding: 3pt 4pt; border-bottom: 0.5pt solid #e5e7eb; }
        .kv td:first-child { color: #6b7280; width: 38%; }

        .resultado { margin-top: 8pt; padding: 8pt 10pt; border: 1.25pt solid; }
        .resultado .estado-res { font-size: 13pt; font-weight: bold; letter-spacing: 2pt; }
        .resultado .monto { font-size: 13pt; font-weight: bold; font-family: 'DejaVu Sans Mono', monospace; text-align: right; }

        .obs { margin-top: 14pt; border: 0.75pt solid #d1d5db; border-left: 3pt solid #9ca3af; padding: 6pt 8pt; }

        .firmas { margin-top: 48pt; }
        .firmas td { width: 33.33%; padding: 0 14pt; text-align: center; font-size: 8pt; }
        .firmas .linea { border-top: 0.75pt solid #111827; padding-top: 3pt; }

        /* Pie fijo en cada página */
        .pie { position: fixed; bottom: -30pt; left: 0; right: 0; border-top: 0.5pt solid #d1d5db; padding-top: 4pt; font-size: 7pt; color: #6b7280; }
    </style>
</head>
<body>
    <div class="pie">
        <table>
            <tr>
                <td>{{ $empresa->nombre_comercial }} · Cierre de caja N° {{ str_pad($cierre->id, 6, '0', STR_PAD_LEFT) }} · Montos en bolivianos (BOB)</td>
                <td style="text-align: right;">Impreso {{ now()->format('d/m/Y H:i') }} por {{ $impresoPor }}</td>
            </tr>
        </table>
    </div>

    {{-- ── Encabezado ── --}}
    <table class="cab">
        <tr>
            @if(!empty($logo_principal_base64) || !empty($logo_footer_base64))
                <td class="logo" style="width: 1%;"><img src="{{ $logo_principal_base64 ?: $logo_footer_base64 }}" alt=""></td>
            @endif
            <td class="empresa">
                <div class="nombre">{{ $empresa->nombre_comercial }}</div>
                @if($empresa->razon_social && $empresa->razon_social !== $empresa->nombre_comercial)
                    <div class="muted">{{ $empresa->razon_social }}</div>
                @endif
                <div class="muted small">
                    {{ collect([$empresa->nit ? 'NIT ' . $empresa->nit : null, $empresa->direccion, $empresa->telefono ? 'Tel. ' . $empresa->telefono : null])->filter()->implode(' · ') }}
                </div>
            </td>
            <td class="doc">
                <div class="tipo">CIERRE DE CAJA</div>
                <div class="folio">Folio N° <span class="b">{{ str_pad($cierre->id, 6, '0', STR_PAD_LEFT) }}</span> · Apertura #{{ $apertura->id }}</div>
                @if($estado)<div class="estado">{{ mb_strtoupper($estado) }}</div>@endif
            </td>
        </tr>
    </table>
    <div class="filete"></div>

    {{-- ── Indicadores ── --}}
    <table class="kpis">
        <tr>
            <td><div class="kpi"><div class="et">Total ventas</div><div class="val">{{ $bs($totalVentasMonto) }}</div><div class="det">{{ $totalVentasCant }} {{ $totalVentasCant === 1 ? 'venta' : 'ventas' }}</div></div></td>
            <td><div class="kpi"><div class="et">Total esperado</div><div class="val">{{ $bs($esperado) }}</div><div class="det">Según movimientos</div></div></td>
            <td><div class="kpi"><div class="et">Total contado</div><div class="val">{{ $bs($contado) }}</div><div class="det">Arqueo del cajero</div></div></td>
            <td>
                <div class="kpi" style="border-left-color: {{ $tono['borde'] }};">
                    <div class="et">Diferencia</div>
                    <div class="val" style="color: {{ $tono['texto'] }};">{{ $resultado === 'CUADRA' ? '0,00' : ($diferencia > 0 ? '+' : '−') . $bs(abs($diferencia)) }}</div>
                    <div class="det" style="color: {{ $tono['texto'] }}; font-weight: bold;">{{ $resultado }}</div>
                </div>
            </td>
        </tr>
    </table>

    <table class="cols">
        <tr>
            {{-- ── Datos del turno ── --}}
            <td>
                <div class="seccion">
                    <div class="titulo">Datos del turno</div>
                    <table class="kv">
                        <tr><td>Caja</td><td class="b">{{ $apertura->caja->nombre ?? '—' }}</td></tr>
                        <tr><td>Cajero</td><td>{{ $cajero }}</td></tr>
                        <tr><td>Apertura</td><td>{{ $apertura->fecha->format('d/m/Y H:i') }}</td></tr>
                        @if($fechaCierre)
                            <tr><td>Cierre</td><td>{{ $fechaCierre->format('d/m/Y H:i') }}</td></tr>
                        @endif
                        @if($duracion)
                            <tr><td>Duración</td><td>{{ $duracion->days * 24 + $duracion->h }} h {{ $duracion->i }} min</td></tr>
                        @endif
                        @if(!empty($rangoVentasIds['minId']) && ($rangoVentasIds['totalVentas'] ?? 0) > 0)
                            <tr><td>Ventas</td><td>#{{ $rangoVentasIds['minId'] }} – #{{ $rangoVentasIds['maxId'] }}</td></tr>
                        @endif
                    </table>
                </div>
            </td>

            {{-- ── Ventas por medio de pago ── --}}
            <td>
                <div class="seccion">
                    <div class="titulo">Ventas por medio de pago</div>
                    <table class="tabla">
                        <thead><tr><th>Medio</th><th class="c">Cant.</th><th class="num">Monto (Bs)</th></tr></thead>
                        <tbody>
                            @forelse($ventasMedios as $tipo => $r)
                                <tr><td>{{ $tipo }}</td><td class="c">{{ $r['cantidad'] }}</td><td class="num">{{ $bs($r['total']) }}</td></tr>
                            @empty
                                <tr><td colspan="3" class="c muted">Sin ventas cobradas</td></tr>
                            @endforelse
                            @if($ventasCreditoMonto > 0)
                                <tr><td>Crédito</td><td class="c">{{ $ventasCreditoCant }}</td><td class="num">{{ $bs($ventasCreditoMonto) }}</td></tr>
                            @endif
                            <tr class="sub"><td>Total ventas</td><td class="c">{{ $totalVentasCant }}</td><td class="num">{{ $bs($totalVentasMonto) }}</td></tr>
                        </tbody>
                    </table>
                </div>
            </td>
        </tr>
        <tr>
            {{-- ── Flujo de caja ── --}}
            <td>
                <div class="seccion">
                    <div class="titulo">Flujo de caja</div>
                    <table class="tabla">
                        <tbody>
                            <tr><td>Monto inicial</td><td class="num">{{ $bs($montoInicial) }}</td></tr>
                            <tr><td>(+) Ingresos</td><td class="num">{{ $bs($ingresos) }}</td></tr>
                            @if($cobrosCreditos > 0)
                                <tr class="detalle"><td style="padding-left: 14pt;">incluye cobros de créditos</td><td class="num">{{ $bs($cobrosCreditos) }}</td></tr>
                            @endif
                            @if($restaVueltos)
                                <tr><td>(&minus;) Vueltos entregados</td><td class="num">{{ $bs($vueltos) }}</td></tr>
                            @endif
                            <tr><td>(&minus;) Egresos</td><td class="num">{{ $bs($egresos) }}</td></tr>
                            @foreach($detalleEgresos as $concepto => $monto)
                                <tr class="detalle"><td style="padding-left: 14pt;">{{ $concepto }}</td><td class="num">{{ $bs($monto) }}</td></tr>
                            @endforeach
                            <tr class="total"><td>Total esperado</td><td class="num">Bs {{ $bs($esperado) }}</td></tr>
                        </tbody>
                    </table>
                </div>
            </td>

            {{-- ── Arqueo ── --}}
            <td>
                <div class="seccion">
                    <div class="titulo">Arqueo</div>
                    <table class="tabla">
                        <thead><tr><th>Medio</th><th class="num">Esperado</th><th class="num">Contado</th><th class="num">Diferencia</th></tr></thead>
                        <tbody>
                            @forelse($arqueo as $f)
                                @php $dif = $f['contado'] !== null ? round($f['contado'] - $f['esperado'], 2) : null; @endphp
                                <tr>
                                    <td>{{ $f['medio'] }}</td>
                                    <td class="num">{{ $bs($f['esperado']) }}</td>
                                    <td class="num">{{ $f['contado'] !== null ? $bs($f['contado']) : '—' }}</td>
                                    <td class="num">{{ $dif === null ? '—' : (abs($dif) < 0.01 ? '0,00' : ($dif > 0 ? '+' : '−') . $bs(abs($dif))) }}</td>
                                </tr>
                            @empty
                                <tr><td colspan="4" class="c muted">Sin detalle por medio de pago</td></tr>
                            @endforelse
                            <tr class="sub">
                                <td>Total</td>
                                <td class="num">{{ $bs($esperado) }}</td>
                                <td class="num">{{ $bs($contado) }}</td>
                                <td class="num">{{ $resultado === 'CUADRA' ? '0,00' : ($diferencia > 0 ? '+' : '−') . $bs(abs($diferencia)) }}</td>
                            </tr>
                        </tbody>
                    </table>

                    <div class="resultado" style="border-color: {{ $tono['borde'] }}; background: {{ $tono['fondo'] }}; color: {{ $tono['texto'] }};">
                    <table>
                        <tr>
                            <td style="vertical-align: middle;">
                                <div class="estado-res">{{ $resultado }}</div>
                                <div class="small">{{ $tono['detalle'] }}</div>
                            </td>
                            @if($resultado !== 'CUADRA')
                                <td class="monto" style="vertical-align: middle;">{{ $diferencia > 0 ? '+' : '−' }} Bs {{ $bs(abs($diferencia)) }}</td>
                            @endif
                        </tr>
                    </table>
                    </div>
                </div>
            </td>
        </tr>
    </table>

    {{-- ── Referencia ── --}}
    @if($ventasAnuladas > 0 || $ventasCreditoMonto > 0)
        <div class="seccion" style="width: 50%;">
            <div class="titulo">Referencia · no afecta la caja</div>
            <table class="tabla">
                <tbody>
                    @if($ventasAnuladas > 0)
                        <tr><td>Ventas anuladas</td><td class="num">{{ $bs($ventasAnuladas) }}</td></tr>
                    @endif
                    @if($ventasCreditoMonto > 0)
                        <tr><td>Ventas a crédito</td><td class="num">{{ $bs($ventasCreditoMonto) }}</td></tr>
                    @endif
                </tbody>
            </table>
        </div>
    @endif

    @if($observaciones !== '')
        <div class="obs">
            <div class="titulo" style="border: none; margin: 0 0 2pt; padding: 0;">Observaciones</div>
            {!! nl2br(e($observaciones)) !!}
        </div>
    @endif

    {{-- ── Firmas ── --}}
    <table class="firmas">
        <tr>
            <td><div class="linea"><span class="b">Entregado por</span><br><span class="muted">{{ $cajero }} · Cajero</span></div></td>
            <td><div class="linea"><span class="b">Recibido por</span><br><span class="muted">Nombre y firma</span></div></td>
            <td><div class="linea"><span class="b">Revisado por</span><br><span class="muted">Supervisor</span></div></td>
        </tr>
    </table>
</body>
</html>
