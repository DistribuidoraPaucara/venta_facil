@php
    /*
     * Cierre de caja · Ticket 80 mm
     * Vista independiente (no extiende base-ticket: su reset con !important anula los espaciados).
     * Las cifras salen de ResumenCierreCaja, igual que en el formato A4.
     */
    extract(\App\Support\ResumenCierreCaja::armar(compact(
        'apertura', 'cierre', 'efectivoEsperado', 'ventasPorTipoPagoCompleto',
        'sumatorialVentasCredito', 'cantidadVentasCredito', 'sumatorialVentasAnuladas'
    )));
    $bs         = fn ($n) => \App\Support\ResumenCierreCaja::bs($n);
    $impresoPor = is_string($usuario) ? $usuario : ($usuario->name ?? 'Sistema');
    $obs        = $observaciones;
@endphp
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Cierre de caja #{{ $cierre->id }}</title>
    <style>
        @page { margin: 8pt 7pt; }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            /* Sans para un aspecto empresarial; montos en mono para alinear cifras */
            font-family: 'DejaVu Sans', sans-serif;
            font-size: 7.5pt;
            line-height: 1.3;
            color: #000;
        }
        table { width: 100%; border-collapse: collapse; }
        td { padding: 1pt 0; vertical-align: top; }
        .r { text-align: right; white-space: nowrap; font-family: 'DejaVu Sans Mono', monospace; }
        .c { text-align: center; }
        .v { text-align: right; }
        .b { font-weight: bold; }
        .muted { color: #444; }
        .small { font-size: 7.5pt; }

        /* Encabezado de empresa */
        .empresa { text-align: center; padding-bottom: 4pt; }
        .empresa img { max-width: 150pt; max-height: 55pt; margin-bottom: 2pt; }
        .empresa .nombre { font-size: 11pt; font-weight: bold; letter-spacing: .3pt; }
        .empresa .info { font-size: 7.5pt; }

        /* Banda de título */
        .titulo { margin: 4pt 0 2pt; }
        /* Doble filete en lugar de banda negra: más sobrio y gasta menos papel térmico */
        .titulo td {
            padding: 3pt 0 2.5pt;
            border-top: 2pt solid #000;
            border-bottom: 0.75pt solid #000;
            text-align: center;
            font-size: 11pt;
            font-weight: bold;
            letter-spacing: 2pt;
        }
        .folio { text-align: center; font-size: 8pt; margin-bottom: 4pt; }

        /* Secciones */
        .seccion { margin-top: 7pt; }
        .seccion-titulo {
            font-size: 7.5pt;
            font-weight: bold;
            letter-spacing: 1pt;
            border-bottom: 1pt solid #000;
            padding-bottom: 1pt;
            margin-bottom: 2pt;
        }
        .fila-sep td { border-bottom: 0.5pt dotted #888; }
        .subtotal td { border-top: 0.75pt solid #000; font-weight: bold; padding-top: 2pt; }
        .total td {
            border-top: 1.5pt solid #000;
            border-bottom: 1.5pt solid #000;
            font-weight: bold;
            font-size: 9.5pt;
            padding: 2.5pt 0;
        }
        .th td { font-size: 7pt; font-weight: bold; color: #333; border-bottom: 0.5pt solid #000; }

        /* Resultado del arqueo */
        .resultado {
            margin-top: 5pt;
            border: 1.5pt solid #000;
            text-align: center;
            padding: 4pt 2pt;
        }
        .resultado .estado { font-size: 12pt; font-weight: bold; letter-spacing: 2pt; }
        .resultado .monto { font-size: 10pt; font-weight: bold; }
        .resultado.invertido { background: #000; color: #fff; }

        .obs { margin-top: 7pt; border: 0.75pt dashed #000; padding: 3pt 4pt; font-size: 7.5pt; }

        /* Firmas */
        .firmas { margin-top: 26pt; }
        .firmas td { width: 50%; text-align: center; font-size: 7.5pt; padding: 0 4pt; }
        .firmas .linea { border-top: 0.75pt solid #000; padding-top: 2pt; }

        .pie { margin-top: 10pt; text-align: center; font-size: 7pt; color: #333; border-top: 0.75pt dashed #000; padding-top: 3pt; }
    </style>
</head>
<body>
    {{-- ── Empresa ── --}}
    <div class="empresa">
        @if(!empty($logo_footer_base64))
            <img src="{{ $logo_footer_base64 }}" alt="{{ $empresa->nombre_comercial }}"><br>
        @endif
        <div class="nombre">{{ $empresa->nombre_comercial }}</div>
        @if($empresa->razon_social && $empresa->razon_social !== $empresa->nombre_comercial)
            <div class="info">{{ $empresa->razon_social }}</div>
        @endif
        @if($empresa->nit)<div class="info">NIT {{ $empresa->nit }}</div>@endif
        @if($empresa->direccion)<div class="info">{{ $empresa->direccion }}</div>@endif
        @if($empresa->telefono)<div class="info">Tel. {{ $empresa->telefono }}</div>@endif
    </div>

    <table class="titulo"><tr><td>CIERRE DE CAJA</td></tr></table>
    <div class="folio">Folio N° <span class="b">{{ str_pad($cierre->id, 6, '0', STR_PAD_LEFT) }}</span> · Apertura #{{ $apertura->id }}</div>

    {{-- ── Datos del turno ── --}}
    <table>
        <tr><td class="muted">Caja</td><td class="v b">{{ $apertura->caja->nombre ?? '—' }}</td></tr>
        <tr><td class="muted">Cajero</td><td class="v">{{ \Illuminate\Support\Str::limit($cajero, 24) }}</td></tr>
        <tr><td class="muted">Apertura</td><td class="r">{{ $apertura->fecha->format('d/m/Y H:i') }}</td></tr>
        @if($fechaCierre)
            <tr><td class="muted">Cierre</td><td class="r">{{ $fechaCierre->format('d/m/Y H:i') }}</td></tr>
        @endif
        @if(!empty($rangoVentasIds['minId']) && ($rangoVentasIds['totalVentas'] ?? 0) > 0)
            <tr><td class="muted">Ventas</td><td class="r">#{{ $rangoVentasIds['minId'] }} – #{{ $rangoVentasIds['maxId'] }}</td></tr>
        @endif
    </table>

    {{-- ── Ventas por medio de pago ── --}}
    <div class="seccion">
        <div class="seccion-titulo">VENTAS POR MEDIO DE PAGO</div>
        <table>
            <tr class="th"><td>Medio</td><td class="c">Cant.</td><td class="r">Monto</td></tr>
            @forelse($ventasMedios as $tipo => $r)
                <tr class="fila-sep"><td>{{ \Illuminate\Support\Str::limit($tipo, 18) }}</td><td class="c">{{ $r['cantidad'] }}</td><td class="r">{{ $bs($r['total']) }}</td></tr>
            @empty
                <tr><td colspan="3" class="c muted">Sin ventas cobradas</td></tr>
            @endforelse
            @if($ventasCreditoMonto > 0)
                <tr class="fila-sep"><td>Crédito</td><td class="c">{{ $ventasCreditoCant }}</td><td class="r">{{ $bs($ventasCreditoMonto) }}</td></tr>
            @endif
            <tr class="subtotal"><td>Total ventas</td><td class="c">{{ $totalVentasCant }}</td><td class="r">{{ $bs($totalVentasMonto) }}</td></tr>
        </table>
    </div>

    {{-- ── Flujo de caja ── --}}
    <div class="seccion">
        <div class="seccion-titulo">FLUJO DE CAJA</div>
        <table>
            <tr class="fila-sep"><td>Monto inicial</td><td class="r">{{ $bs($montoInicial) }}</td></tr>
            <tr class="fila-sep"><td>(+) Ingresos</td><td class="r">{{ $bs($ingresos) }}</td></tr>
            @if($cobrosCreditos > 0)
                <tr><td class="small muted">&nbsp;&nbsp;&nbsp;incl. cobros de créditos</td><td class="r small muted">{{ $bs($cobrosCreditos) }}</td></tr>
            @endif
            @if($restaVueltos)
                <tr class="fila-sep"><td>(&minus;) Vueltos entregados</td><td class="r">{{ $bs($vueltos) }}</td></tr>
            @endif
            <tr class="fila-sep"><td>(&minus;) Egresos</td><td class="r">{{ $bs($egresos) }}</td></tr>
            @foreach($detalleEgresos as $concepto => $monto)
                <tr><td class="small muted">&nbsp;&nbsp;&nbsp;{{ $concepto }}</td><td class="r small muted">{{ $bs($monto) }}</td></tr>
            @endforeach
            <tr class="total"><td>TOTAL ESPERADO</td><td class="r">Bs {{ $bs($esperado) }}</td></tr>
        </table>
    </div>

    {{-- ── Arqueo ── --}}
    <div class="seccion">
        <div class="seccion-titulo">ARQUEO</div>
        <table>
            @if($arqueo->isNotEmpty())
                <tr class="th"><td>Medio</td><td class="r">Esperado</td><td class="r">Contado</td></tr>
                @foreach($arqueo as $f)
                    <tr class="fila-sep">
                        <td>{{ \Illuminate\Support\Str::limit($f['medio'], 20) }}</td>
                        <td class="r">{{ $bs($f['esperado']) }}</td>
                        <td class="r">{{ $f['contado'] !== null ? $bs($f['contado']) : '—' }}</td>
                    </tr>
                @endforeach
                <tr class="subtotal"><td>Total</td><td class="r">{{ $bs($esperado) }}</td><td class="r">{{ $bs($contado) }}</td></tr>
            @else
                <tr class="fila-sep"><td>Esperado</td><td class="r">{{ $bs($esperado) }}</td></tr>
                <tr class="subtotal"><td>Contado</td><td class="r">{{ $bs($contado) }}</td></tr>
            @endif
        </table>

        <div class="resultado {{ $resultado === 'FALTANTE' ? 'invertido' : '' }}">
            <div class="estado">{{ $resultado }}</div>
            @if($resultado !== 'CUADRA')
                <div class="monto">{{ $diferencia > 0 ? '+' : '-' }} Bs {{ $bs(abs($diferencia)) }}</div>
            @else
                <div class="small">Lo contado coincide con lo esperado</div>
            @endif
        </div>
    </div>

    {{-- ── Referencia ── --}}
    @if($ventasAnuladas > 0 || $ventasCreditoMonto > 0)
        <div class="seccion">
            <div class="seccion-titulo">REFERENCIA (NO AFECTA LA CAJA)</div>
            <table>
                @if($ventasAnuladas > 0)
                    <tr class="fila-sep"><td>Ventas anuladas</td><td class="r">{{ $bs($ventasAnuladas) }}</td></tr>
                @endif
                @if($ventasCreditoMonto > 0)
                    <tr class="fila-sep"><td>Ventas a crédito</td><td class="r">{{ $bs($ventasCreditoMonto) }}</td></tr>
                @endif
            </table>
        </div>
    @endif

    @if($obs !== '')
        <div class="obs"><span class="b">Observaciones:</span> {{ \Illuminate\Support\Str::limit($obs, 300) }}</div>
    @endif

    {{-- ── Firmas ── --}}
    <table class="firmas">
        <tr>
            <td><div class="linea">Cajero<br><span class="muted">{{ \Illuminate\Support\Str::limit($cajero, 18) }}</span></div></td>
            <td><div class="linea">Supervisor<br><span class="muted">&nbsp;</span></div></td>
        </tr>
    </table>

    <div class="pie">
        Montos en bolivianos (BOB)<br>
        Impreso {{ now()->format('d/m/Y H:i') }} por {{ \Illuminate\Support\Str::limit($impresoPor, 22) }}
    </div>
</body>
</html>
