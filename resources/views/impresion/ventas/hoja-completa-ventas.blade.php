@extends('impresion.layouts.base-a4')

@section('titulo', 'Listado de Ventas')

@section('contenido')
@php
    // Acepta modelos Eloquent o arrays (por compatibilidad con datos guardados en sesión)
    $get = fn ($item, $key) => is_array($item) ? data_get($item, $key) : data_get($item, $key);

    $f = $filtros ?? [];
    $desde = $f['fecha_desde'] ?? null;
    $hasta = $f['fecha_hasta'] ?? null;
    $primera = $ventas->first();
    $estadoNombre = !empty($f['estado_documento_id']) && $primera
        ? ($get($primera, 'estadoDocumento.nombre') ?? $get($primera, 'estado_documento.nombre'))
        : null;

    $totalMonto = $ventas->sum(fn ($v) => (float) $get($v, 'total'));

    // Bloques de filas: DomPDF consume mucha memoria con una sola tabla gigante.
    $bloques = $ventas->values()->chunk(250);
@endphp

<style>
    /* Solo lo propio de este reporte; el resto viene de base-a4 (tabla-productos) */
    table.tabla-productos td.r, table.tabla-productos th.r { text-align: right; }
    table.tabla-productos td.r { font-family: Helvetica, Arial, sans-serif; }
    table.tabla-productos .anulado { color: #b02a37; font-weight: bold; }
</style>

{{-- Información del documento --}}
<div class="documento-info">
    <table>
        <tbody>
            <tr>
                <td>
                    <div class="documento-info-seccion">
                        <h2>REPORTE DE VENTAS</h2>
                        <p><strong>Fecha de generación:</strong> {{ now()->format('d/m/Y H:i') }}</p>
                        @if($desde || $hasta)
                            <p><strong>Período:</strong>
                                {{ $desde ? \Carbon\Carbon::parse($desde)->format('d/m/Y') : '…' }}
                                al
                                {{ $hasta ? \Carbon\Carbon::parse($hasta)->format('d/m/Y') : '…' }}
                            </p>
                        @endif
                        @if($estadoNombre)
                            <p><strong>Estado:</strong> {{ $estadoNombre }}</p>
                        @endif
                        <p><strong>Ventas:</strong> {{ number_format($ventas->count()) }} &nbsp;·&nbsp; <strong>Monto total:</strong> {{ number_format($totalMonto, 2) }}</p>
                    </div>
                </td>
            </tr>
        </tbody>
    </table>
</div>

{{-- Tabla de ventas (en bloques) --}}
@forelse($bloques as $bloque)
<table class="tabla-productos">
    <thead>
        <tr>
            <th style="width: 8%;">Folio</th>
            <th style="width: 10%;">Fecha</th>
            <th style="width: 26%;">Cliente</th>
            <th style="width: 12%;" class="r">Total</th>
            <th style="width: 11%;">Estado</th>
            <th style="width: 15%;">Tipo de pago</th>
            <th style="width: 18%;">Usuario</th>
        </tr>
    </thead>
    <tbody>
        @foreach($bloque as $item)
            @php
                $fecha = $get($item, 'fecha') ?? $get($item, 'created_at');
                $estado = $get($item, 'estadoDocumento.nombre') ?? $get($item, 'estado_documento.nombre') ?? '-';
            @endphp
            <tr>
                <td>{{ $get($item, 'id') ?? '-' }}</td>
                <td>{{ $fecha ? \Carbon\Carbon::parse($fecha)->format('d/m/Y') : '-' }}</td>
                <td>{{ $get($item, 'cliente.nombre') ?? '-' }}</td>
                <td class="r">{{ number_format((float) $get($item, 'total'), 2) }}</td>
                <td @if($estado === 'ANULADO') class="anulado" @endif>{{ $estado }}</td>
                <td>{{ $get($item, 'tipoPago.nombre') ?? $get($item, 'tipo_pago.nombre') ?? '-' }}</td>
                <td>{{ $get($item, 'usuario.name') ?? '-' }}</td>
            </tr>
        @endforeach
    </tbody>
</table>
@empty
<p style="text-align: center; padding: 20px;">No hay ventas para mostrar</p>
@endforelse

{{-- Resumen --}}
<div class="totales">
    <table>
        <tr class="total-final">
            <td><strong>TOTAL DE VENTAS:</strong></td>
            <td class="text-right"><strong>{{ number_format($ventas->count()) }}</strong></td>
        </tr>
        <tr class="total-final">
            <td><strong>MONTO TOTAL:</strong></td>
            <td class="text-right"><strong>{{ number_format($totalMonto, 2) }}</strong></td>
        </tr>
    </table>
</div>

<div class="observaciones">
    <strong>Nota Informativa:</strong>
    <p>
        Este es un reporte de referencia de ventas.
        Generado el {{ now()->format('d/m/Y \\a \\l\\a\\s H:i') }}.
    </p>
</div>
@endsection
