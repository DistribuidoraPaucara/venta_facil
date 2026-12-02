@extends('impresion.layouts.base-a4')

@section('titulo', 'Reporte de ganancias')

@section('contenido')
{{--
    Usa el estilo corporativo de impresion/layouts/base-a4 (encabezado, pie con paginación, tablas).
    Sin símbolos ⚠ ▲ ▼: Helvetica (fuente base) no tiene esos glifos; el estado va con texto y color.
--}}
<style>
    table.rp-kpis { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
    table.rp-kpis td { border: 0.5px solid #e2e8f0; padding: 5px 7px; vertical-align: top; width: 16.66%; }
    .rp-lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }
    .rp-val { font-size: 11px; font-weight: bold; color: #0f172a; margin-top: 1px; }
    .pos { color: #15803d; }
    .neg { color: #b91c1c; }
    .ambar { color: #b45309; }
    .sub { display: block; font-size: 7px; color: #64748b; margin-top: 1px; }
    table.tabla-productos td.der, table.tabla-productos th.der { text-align: right; }
    table.tabla-productos td.centro { text-align: center; }
    table.tabla-productos tr.sin-costo td { background: #fffbeb; }
    .rp-aviso { border: 0.5px solid #fcd34d; background: #fffbeb; color: #92400e; padding: 4px 8px; margin-bottom: 8px; font-size: 8px; }
    .rp-nota { margin-top: 6px; font-size: 7.5px; color: #64748b; }
</style>

@php
    $bs = fn ($n) => number_format((float) $n, 2, ',', '.');
    $cant = fn ($n) => fmod((float) $n, 1) == 0 ? number_format((float) $n, 0, ',', '.') : number_format((float) $n, 2, ',', '.');
    $e = $estadisticas;
@endphp

{{-- Filtros --}}
<div class="documento-info">
    <h2>REPORTE DE GANANCIAS</h2>
    <p><strong>Filtros:</strong> {{ implode('  ·  ', $filtros_texto) }}</p>
    <p><strong>Base:</strong> ventas aprobadas y facturadas, con el costo vigente a la fecha de cada venta &nbsp;·&nbsp; <strong>Montos en:</strong> Bs</p>
</div>

@if ($e['ingresos_sin_costo'] > 0)
    <div class="rp-aviso">
        <strong>Atención:</strong> Bs {{ $bs($e['ingresos_sin_costo']) }} vendidos
        ({{ $e['ingresos_totales'] > 0 ? number_format($e['ingresos_sin_costo'] / $e['ingresos_totales'] * 100, 1, ',', '.') : 0 }}% del total)
        son de {{ $e['productos_sin_costo'] }} producto(s) sin precio de costo registrado y no se suman a la ganancia.
    </div>
@endif

{{-- Indicadores --}}
<table class="rp-kpis">
    <tr>
        <td><div class="rp-lbl">Total vendido</div><div class="rp-val">{{ $bs($e['ingresos_totales']) }}</div><span class="sub">{{ $e['productos_vendidos'] }} productos</span></td>
        <td><div class="rp-lbl">Vendido con costo</div><div class="rp-val">{{ $bs($e['ingresos_con_costo']) }}</div></td>
        <td><div class="rp-lbl">Costo de lo vendido</div><div class="rp-val">{{ $bs($e['costos_totales']) }}</div></td>
        <td><div class="rp-lbl">Ganancia</div><div class="rp-val {{ $e['ganancia_total'] < 0 ? 'neg' : 'pos' }}">{{ $bs($e['ganancia_total']) }}</div></td>
        <td><div class="rp-lbl">Margen</div><div class="rp-val">{{ $e['margen'] === null ? '—' : number_format($e['margen'], 1, ',', '.') . '%' }}</div><span class="sub">ganancia ÷ vendido con costo</span></td>
        <td><div class="rp-lbl">Con pérdida</div><div class="rp-val {{ $e['productos_con_perdida'] > 0 ? 'neg' : '' }}">{{ $e['productos_con_perdida'] }}</div><span class="sub">productos</span></td>
    </tr>
</table>

{{-- Detalle --}}
<table class="tabla-productos">
    <thead>
        <tr>
            <th style="width: 27%;">Producto</th>
            <th style="width: 10%;">Tipo</th>
            <th class="der" style="width: 7%;">Cant.</th>
            <th class="der" style="width: 9%;">Precio prom.</th>
            <th class="der" style="width: 9%;">Costo prom.</th>
            <th class="der" style="width: 10%;">Vendido</th>
            <th class="der" style="width: 10%;">Costo total</th>
            <th class="der" style="width: 10%;">Ganancia</th>
            <th class="der" style="width: 8%;">Margen</th>
        </tr>
    </thead>
    <tbody>
        @forelse ($filas as $g)
            @php $sin = $g['estado_costo'] === 'sin_costo'; @endphp
            <tr @class(['sin-costo' => $sin])>
                <td>
                    <strong>{{ $g['producto']['nombre'] }}</strong>
                    <span class="sub">#{{ $g['producto']['id'] }}@if (! empty($g['producto']['sku'])) · {{ $g['producto']['sku'] }}@endif @if ($g['unidad_medida']) · {{ $g['unidad_medida'] }}@endif</span>
                </td>
                <td>{{ $g['tipo_precio']['nombre'] }}</td>
                <td class="der">{{ $cant($g['cantidad_vendida']) }}</td>
                <td class="der">{{ $bs($g['precio_promedio']) }}</td>
                <td class="der" style="color: #64748b;">{{ $g['costo_promedio'] === null ? '—' : $bs($g['costo_promedio']) }}</td>
                <td class="der"><strong>{{ $bs($g['ingresos_totales']) }}</strong></td>
                @if ($sin)
                    <td colspan="3" class="centro ambar"><strong>Sin costo registrado</strong></td>
                @else
                    <td class="der" style="color: #64748b;">{{ $bs($g['costos_totales']) }}</td>
                    <td class="der {{ $g['ganancia'] < 0 ? 'neg' : 'pos' }}">
                        <strong>{{ $bs($g['ganancia']) }}</strong>
                        @if ($g['estado_costo'] === 'parcial')
                            <span class="sub ambar">{{ $bs($g['ingresos_sin_costo']) }} sin costo</span>
                        @endif
                    </td>
                    <td class="der">
                        {{ $g['margen'] === null ? '—' : number_format($g['margen'], 1, ',', '.') . '%' }}
                        @if ($g['markup'] !== null)<span class="sub">{{ number_format($g['markup'], 1, ',', '.') }}% s/costo</span>@endif
                    </td>
                @endif
            </tr>
        @empty
            <tr>
                <td colspan="9" class="centro" style="padding: 15px; color: #64748b;">No hay ventas con los filtros seleccionados</td>
            </tr>
        @endforelse
    </tbody>
    @if (count($filas) > 0)
        <tfoot>
            <tr>
                <td colspan="5">Total</td>
                <td class="der">{{ $bs($e['ingresos_totales']) }}</td>
                <td class="der">{{ $bs($e['costos_totales']) }}</td>
                <td class="der {{ $e['ganancia_total'] < 0 ? 'neg' : 'pos' }}">{{ $bs($e['ganancia_total']) }}</td>
                <td class="der">{{ $e['margen'] === null ? '—' : number_format($e['margen'], 1, ',', '.') . '%' }}</td>
            </tr>
        </tfoot>
    @endif
</table>

<div class="rp-nota">
    Margen = ganancia ÷ vendido con costo. Las filas sin costo no se suman a costo, ganancia ni margen.
</div>
@if ($truncado)
    <div class="rp-aviso" style="margin-top: 6px;">
        Se muestran las primeras {{ number_format(count($filas), 0, ',', '.') }} filas de {{ number_format($total_filas, 0, ',', '.') }}; los totales incluyen todas. Usa Excel para el detalle completo.
    </div>
@endif
@endsection
