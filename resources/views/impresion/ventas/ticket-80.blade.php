@php
    /*
     * Venta · Ticket 80 mm
     * Vista independiente (no extiende base-ticket: su reset con !important anula los espaciados).
     * La usan ImpresionService (venta), VentaPublicController y el enlace público del QR:
     * por eso todo lo opcional (logo, usuario) se trata con null-safe.
     */
    $v        = $documento;
    $simbolo  = $v->moneda->simbolo ?? 'Bs';
    // El nombre de la moneda está en singular ("Boliviano"): para el monto en letras va en plural
    $monedaPlural = ['Bs' => 'Bolivianos', '$' => 'Dólares', 'Rs' => 'Reales'][$simbolo] ?? 'Bolivianos';
    $bs       = fn ($n) => number_format((float) $n, 2, ',', '.');
    // Cantidad sin ceros de más: 10 → "10", 2.5 → "2,5"
    $cant     = fn ($n) => rtrim(rtrim(number_format((float) $n, 3, ',', '.'), '0'), ',');

    $anulada  = in_array(strtoupper($v->estadoDocumento->codigo ?? ''), ['ANULADO', 'ANULADA'], true);
    $titulo   = mb_strtoupper($v->tipoDocumento->nombre ?? 'Nota de venta');

    // Preventista: el creador de la proforma, o el asignado en la venta
    $preventista = $v->proforma?->usuarioCreador ?? $v->preventista;

    // Totales
    $descuento  = (float) ($v->descuento ?? 0);
    $total      = (float) $v->total;
    $subtotal   = $total + $descuento;
    $pagos      = $v->detallesPagoVenta ?? collect();
    $pagadoNeto = (float) $pagos->sum('monto');
    $recibido   = max((float) ($v->monto_pagado ?? 0), (float) $pagos->sum(fn ($p) => $p->monto_original ?? $p->monto));
    $cambio     = $pagos->isNotEmpty() ? max(0, round($recibido - $total, 2)) : 0;
    $saldo      = max(0, round($total - $pagadoNeto, 2));

    // Son: Ciento cincuenta 00/100 Bolivianos
    $entero    = (int) floor($total);
    $centavos  = (int) round(($total - $entero) * 100);
    $enLetras  = \App\Helpers\FormatHelper::numeroALetras($entero) . ' ' . str_pad($centavos, 2, '0', STR_PAD_LEFT) . '/100 ' . $monedaPlural;

    $confirmacion = ($v->confirmaciones ?? collect())->sortByDesc('id')->first();
    $impresoPor   = is_object($usuario ?? null) ? ($usuario->name ?? null) : (is_string($usuario ?? null) ? $usuario : null);
    $terminos     = $empresa->configuracion_impresion['pie_ticket'] ?? null;
@endphp
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>{{ $titulo }} N° {{ $v->id }}</title>
    @include('impresion.partials.ticket-compacto-estilos')
</head>
<body>
    @include('impresion.partials.ticket-compacto-empresa')

    <table class="titulo"><tr><td>{{ $titulo }}</td></tr></table>
    <div class="folio">N° <span class="b">{{ str_pad($v->id, 6, '0', STR_PAD_LEFT) }}</span> · {{ $v->created_at->format('d/m/Y H:i') }}</div>

    @if($anulada)
        <div class="anulada">ANULADA</div>
        @if($v->observaciones)
            <div class="small c">Motivo: {{ $v->observaciones }}</div>
        @endif
    @endif

    {{-- ── Cliente ── --}}
    <table class="kv">
        <tr>
            <td>Cliente</td>
            <td class="b">{{ mb_strtoupper($v->cliente->razon_social ?: $v->cliente->nombre) }}@if($v->cliente->nit)<span style="font-weight: normal;"> · NIT/CI {{ $v->cliente->nit }}</span>@endif</td>
        </tr>
        @if($v->direccionCliente && ($v->direccionCliente->direccion || $v->direccionCliente->observaciones))
            <tr><td>Dir.</td><td>{{ $v->direccionCliente->direccion ?: $v->direccionCliente->observaciones }}</td></tr>
        @endif
        @if($v->usuario)
            <tr>
                <td>Vend.</td>
                <td>{{ $v->usuario->name }}@if($preventista && $preventista->id !== $v->usuario->id) · Prev. {{ $preventista->name }}@endif</td>
            </tr>
        @endif
    </table>

    {{-- ── Detalle: una línea por producto ── --}}
    <table class="items">
        <tr class="th"><td>Producto</td><td class="r" style="font-family: inherit;">Cant x P.U.</td><td class="r" style="font-family: inherit;">Importe</td></tr>
        @foreach($v->detalles as $d)
            <tr class="linea">
                <td>{{ $d->producto->nombre }}@if((float) ($d->descuento ?? 0) > 0)<span class="small muted"> (desc. {{ $bs($d->descuento) }})</span>@endif</td>
                <td class="r" style="padding-left: 3pt;">{{ $cant($d->cantidad) }}x{{ $bs($d->precio_unitario) }}</td>
                <td class="r b" style="padding-left: 3pt;">{{ $bs($d->subtotal) }}</td>
            </tr>
            @if($d->producto->es_combo && $d->producto->comboItems?->count())
                <tr class="combo"><td colspan="3">› {{ $d->producto->comboItems->map(fn ($i) => $cant($d->cantidad * $i->cantidad) . ' ' . $i->producto->nombre)->implode(' · ') }}</td></tr>
            @endif
        @endforeach
    </table>

    {{-- ── Totales y pago ── --}}
    <table class="totales" style="margin-top: 1.5pt;">
        @if($descuento > 0)
            <tr><td>Subtotal</td><td class="r">{{ $bs($subtotal) }}</td></tr>
            <tr><td>Descuento</td><td class="r">&minus;{{ $bs($descuento) }}</td></tr>
        @endif
        <tr class="total"><td>TOTAL</td><td class="r">{{ $simbolo }} {{ $bs($total) }}</td></tr>
        @foreach($pagos as $p)
            <tr><td>{{ $p->tipoPago->nombre ?? 'Pago' }}@if($cambio > 0 && $loop->last) <span class="muted">(recibido {{ $bs($recibido) }})</span>@endif</td><td class="r">{{ $bs($p->monto) }}</td></tr>
        @endforeach
        @if($cambio > 0)
            <tr class="b"><td>Cambio</td><td class="r">{{ $bs($cambio) }}</td></tr>
        @endif
        @if($saldo > 0 && ! $anulada)
            <tr class="b"><td>Saldo pendiente</td><td class="r">{{ $bs($saldo) }}</td></tr>
        @endif
    </table>
    <div class="son"><span class="b">Son:</span> {{ $enLetras }}</div>

    {{-- ── Entrega ── --}}
    @if($confirmacion)
        <div class="caja">
            <span class="b">Entrega {{ $confirmacion->tipo_entrega === 'COMPLETA' ? 'completa' : 'con novedad' }}</span>
            @if($confirmacion->total_dinero_recibido) · Recibido {{ $bs($confirmacion->total_dinero_recibido) }}@endif
            @if($confirmacion->monto_pendiente) · Pendiente {{ $bs($confirmacion->monto_pendiente) }}@endif
            @if($confirmacion->observaciones_logistica)<br>{{ $confirmacion->observaciones_logistica }}@endif
        </div>
    @endif

    @if(! $anulada && $v->observaciones)
        <div class="caja"><span class="b">Obs.:</span> {{ $v->observaciones }}</div>
    @endif

    <div class="pie">
        <span class="b">¡Gracias por su compra!</span>
        @if($terminos)<br>{{ $terminos }}@endif
        @if($impresoPor)<br>Impreso {{ now()->format('d/m/Y H:i') }} · {{ \Illuminate\Support\Str::limit($impresoPor, 22) }}@endif
    </div>
</body>
</html>
