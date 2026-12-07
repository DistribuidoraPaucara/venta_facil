@php
    /*
     * Proforma · Ticket 80 mm compacto (mismo estilo que el ticket de venta).
     * Lo usan ProformaController::imprimir y descargarImagen (PDF → imagen).
     */
    $p        = $documento;
    $simbolo  = $p->moneda->simbolo ?? 'Bs';
    $monedaPlural = ['Bs' => 'Bolivianos', '$' => 'Dólares', 'Rs' => 'Reales'][$simbolo] ?? 'Bolivianos';
    $bs       = fn ($n) => number_format((float) $n, 2, ',', '.');
    $cant     = fn ($n) => rtrim(rtrim(number_format((float) $n, 3, ',', '.'), '0'), ',');

    $estadoCodigo = strtoupper($p->estadoLogistica->codigo ?? '');
    $vencida      = $estadoCodigo === 'VENCIDA'
        || ($p->fecha_vencimiento && $p->fecha_vencimiento->endOfDay()->isPast() && ! in_array($estadoCodigo, ['CONVERTIDA', 'RECHAZADA'], true));
    // Solo se marcan los estados que cambian el valor del documento
    $marca = $estadoCodigo === 'RECHAZADA' ? 'RECHAZADA' : ($vencida ? 'VENCIDA' : null);

    $preventista = $p->preventista ?? $p->usuarioCreador;
    $direccion   = $p->direccionConfirmada ?? $p->direccionSolicitada;

    $descuento = (float) ($p->descuento ?? 0);
    $impuesto  = (float) ($p->impuesto ?? 0);
    $total     = (float) $p->total;
    $subtotal  = (float) ($p->subtotal ?: $total + $descuento - $impuesto);

    $entero   = (int) floor($total);
    $centavos = (int) round(($total - $entero) * 100);
    $enLetras = \App\Helpers\FormatHelper::numeroALetras($entero) . ' ' . str_pad($centavos, 2, '0', STR_PAD_LEFT) . '/100 ' . $monedaPlural;

    $politicas = ['CONTRA_ENTREGA' => 'Contra entrega', 'ANTICIPADO_100' => 'Anticipado 100%', 'MEDIO_MEDIO' => '50% / 50%', 'CREDITO' => 'Crédito'];
    $politica  = $politicas[$p->politica_pago] ?? null;

    // Entrega: lo confirmado manda sobre lo solicitado
    $fechaEntrega = $p->fecha_entrega_confirmada ?? $p->fecha_entrega_solicitada;
    $horaIni      = $p->fecha_entrega_confirmada ? $p->hora_entrega_confirmada : $p->hora_entrega_solicitada;
    $horaFin      = $p->fecha_entrega_confirmada ? $p->hora_entrega_confirmada_fin : $p->hora_entrega_solicitada_fin;
    $hora         = fn ($h) => $h ? substr((string) $h, 0, 5) : null;

    $impresoPor = is_object($usuario ?? null) ? ($usuario->name ?? null) : (is_string($usuario ?? null) ? $usuario : null);
@endphp
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>PROFORMA N° {{ $p->id }}</title>
    @include('impresion.partials.ticket-compacto-estilos')
</head>
<body>
    @include('impresion.partials.ticket-compacto-empresa')

    <table class="titulo"><tr><td>PROFORMA</td></tr></table>
    <div class="folio">N° <span class="b">{{ str_pad($p->id, 6, '0', STR_PAD_LEFT) }}</span> · {{ ($p->created_at ?? $p->fecha)->format('d/m/Y H:i') }}</div>

    @if($marca)
        <div class="anulada">{{ $marca }}</div>
        @if($marca === 'RECHAZADA' && $p->observaciones_rechazo)
            <div class="small c">Motivo: {{ $p->observaciones_rechazo }}</div>
        @endif
    @endif

    {{-- ── Cliente ── --}}
    <table class="kv">
        <tr>
            <td>Cliente</td>
            <td class="b">{{ mb_strtoupper(($p->cliente?->razon_social ?: $p->cliente?->nombre) ?? 'CLIENTE') }}@if($p->cliente?->nit)<span style="font-weight: normal;"> · NIT/CI {{ $p->cliente->nit }}</span>@endif</td>
        </tr>
        @if($direccion && ($direccion->direccion || $direccion->observaciones))
            <tr><td>Dir.</td><td>{{ $direccion->direccion ?: $direccion->observaciones }}</td></tr>
        @endif
        @if($preventista)
            <tr><td>Prev.</td><td>{{ $preventista->name }}</td></tr>
        @endif
    </table>

    {{-- ── Detalle: una línea por producto ── --}}
    <table class="items">
        <tr class="th"><td>Producto</td><td class="r" style="font-family: inherit;">Cant x P.U.</td><td class="r" style="font-family: inherit;">Importe</td></tr>
        @foreach($p->detalles as $d)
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

    {{-- ── Totales ── --}}
    <table class="totales" style="margin-top: 1.5pt;">
        @if($descuento > 0 || $impuesto > 0)
            <tr><td>Subtotal</td><td class="r">{{ $bs($subtotal) }}</td></tr>
        @endif
        @if($descuento > 0)
            <tr><td>Descuento</td><td class="r">&minus;{{ $bs($descuento) }}</td></tr>
        @endif
        @if($impuesto > 0)
            <tr><td>Impuesto</td><td class="r">{{ $bs($impuesto) }}</td></tr>
        @endif
        <tr class="total"><td>TOTAL</td><td class="r">{{ $simbolo }} {{ $bs($total) }}</td></tr>
    </table>
    <div class="son"><span class="b">Son:</span> {{ $enLetras }}</div>

    {{-- ── Condiciones ── --}}
    <table class="kv" style="margin-top: 2pt;">
        @if($p->fecha_vencimiento)
            <tr><td>Válida</td><td class="b">hasta {{ $p->fecha_vencimiento->format('d/m/Y') }}</td></tr>
        @endif
        @if($politica)
            <tr><td>Pago</td><td>{{ $politica }}</td></tr>
        @endif
        @if($fechaEntrega)
            <tr>
                <td>Entrega</td>
                <td>
                    {{ $fechaEntrega->format('d/m/Y') }}@if($hora($horaIni)) {{ $hora($horaIni) }}@if($hora($horaFin))–{{ $hora($horaFin) }}@endif @endif
                    @if($p->tipo_entrega === 'PICKUP') · retira en tienda @endif
                </td>
            </tr>
        @endif
    </table>

    @if($p->observaciones)
        <div class="caja"><span class="b">Obs.:</span> {{ $p->observaciones }}</div>
    @endif

    <div class="pie">
        @if($p->fecha_vencimiento)<span class="b">Precios válidos hasta el {{ $p->fecha_vencimiento->format('d/m/Y') }}</span>@else<span class="b">Proforma</span>@endif
        @if($impresoPor)<br>Impreso {{ now()->format('d/m/Y H:i') }} · {{ \Illuminate\Support\Str::limit($impresoPor, 22) }}@endif
    </div>
</body>
</html>
