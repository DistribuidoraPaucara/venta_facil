@extends('impresion.layouts.base-a4')

@section('titulo', 'Actualizaciones de precios')

@section('contenido')
{{--
    Usa el estilo corporativo de impresion/layouts/base-a4 (encabezado, pie con paginación, tablas).
    Sin ▲▼: Helvetica (fuente base) no tiene esos glifos; la dirección va con signo, texto y color.
--}}
<style>
    table.rp-kpis { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    table.rp-kpis td { border: 0.5px solid #e2e8f0; padding: 5px 8px; vertical-align: top; }
    .rp-lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }
    .rp-val { font-size: 12px; font-weight: bold; color: #0f172a; margin-top: 1px; }
    .rp-usuarios { font-size: 7.5px; color: #475569; line-height: 1.45; margin-top: 2px; }
    table.tabla-productos td.der, table.tabla-productos th.der { text-align: right; }
    .sube { color: #15803d; font-weight: bold; }
    .baja { color: #b91c1c; font-weight: bold; }
    .sub { display: block; font-size: 7px; color: #64748b; margin-top: 1px; }
    .rp-aviso { border: 0.5px solid #fcd34d; background: #fffbeb; color: #92400e; padding: 4px 8px; margin-top: 8px; font-size: 8px; }
</style>

{{-- Filtros aplicados --}}
<div class="documento-info">
    <h2>ACTUALIZACIONES DE PRECIOS</h2>
    <p><strong>Filtros:</strong> {{ empty($filtros_texto) ? 'ninguno (todos los cambios)' : implode('  ·  ', $filtros_texto) }}</p>
    <p><strong>Generado por:</strong> {{ $usuario }} &nbsp;·&nbsp; <strong>Fecha:</strong> {{ $fecha_impresion->format('d/m/Y H:i') }} &nbsp;·&nbsp; <strong>Montos en:</strong> Bs</p>
</div>

{{-- Indicadores --}}
@php $prom = $estadisticas['variacion_promedio']; @endphp
<table class="rp-kpis">
    <tr>
        <td style="width: 15%;"><div class="rp-lbl">Cambios</div><div class="rp-val">{{ number_format($estadisticas['total_cambios'], 0, ',', '.') }}</div></td>
        <td style="width: 17%;"><div class="rp-lbl">Productos afectados</div><div class="rp-val">{{ number_format($estadisticas['productos_afectados'], 0, ',', '.') }}</div></td>
        <td style="width: 13%;"><div class="rp-lbl">Subidas</div><div class="rp-val sube">+ {{ number_format($estadisticas['subidas'], 0, ',', '.') }}</div></td>
        <td style="width: 13%;"><div class="rp-lbl">Bajadas</div><div class="rp-val baja">- {{ number_format($estadisticas['bajadas'], 0, ',', '.') }}</div></td>
        <td style="width: 15%;"><div class="rp-lbl">Variación promedio</div><div class="rp-val">{{ $prom === null ? '—' : ($prom > 0 ? '+' : '') . number_format($prom, 1, ',', '.') . '%' }}</div></td>
        <td style="width: 27%;">
            <div class="rp-lbl">Cambios por usuario</div>
            <div class="rp-usuarios">
                @forelse ($estadisticas['por_usuario'] as $u)
                    {{ $u['usuario'] }}: <strong>{{ $u['cambios'] }}</strong>@if (! $loop->last) &nbsp;·&nbsp; @endif
                @empty
                    —
                @endforelse
            </div>
        </td>
    </tr>
</table>

{{-- Detalle --}}
<table class="tabla-productos">
    <thead>
        <tr>
            <th style="width: 10%;">Fecha</th>
            <th style="width: 29%;">Producto</th>
            <th style="width: 13%;">Tipo de precio</th>
            <th class="der" style="width: 9%;">Anterior</th>
            <th class="der" style="width: 9%;">Nuevo</th>
            <th class="der" style="width: 10%;">Variación</th>
            <th style="width: 11%;">Motivo</th>
            <th style="width: 9%;">Usuario</th>
        </tr>
    </thead>
    <tbody>
        @forelse ($cambios as $c)
            @php
                $sube = $c['valor_nuevo'] > $c['valor_anterior'];
                $baja = $c['valor_nuevo'] < $c['valor_anterior'];
                $fecha = $c['fecha_cambio'] ? \Carbon\Carbon::parse($c['fecha_cambio']) : null;
            @endphp
            <tr>
                <td>
                    @if ($fecha){{ $fecha->format('d/m/Y') }}<span class="sub">{{ $fecha->format('H:i') }}</span>@else — @endif
                </td>
                <td>
                    <strong>{{ $c['producto']['nombre'] ?? '—' }}</strong>
                    <span class="sub">#{{ $c['producto']['id'] ?? '' }}@if (! empty($c['producto']['sku'])) · {{ $c['producto']['sku'] }}@endif</span>
                </td>
                <td>
                    {{ $c['tipo_precio']['nombre'] ?? '—' }}
                    @if ($c['unidad_medida'] || ! $c['precio_activo'])
                        <span class="sub">{{ $c['unidad_medida'] }}{{ ! $c['precio_activo'] ? ($c['unidad_medida'] ? ' · ' : '') . 'inactivo' : '' }}</span>
                    @endif
                </td>
                <td class="der" style="color: #64748b;">{{ number_format($c['valor_anterior'], 2, ',', '.') }}</td>
                <td class="der"><strong>{{ number_format($c['valor_nuevo'], 2, ',', '.') }}</strong></td>
                <td class="der {{ $sube ? 'sube' : ($baja ? 'baja' : '') }}">
                    {{ $sube ? '+' : '' }}{{ number_format($c['variacion'], 2, ',', '.') }}
                    @if ($c['porcentaje_cambio'] !== null)
                        <span class="sub">{{ $c['porcentaje_cambio'] > 0 ? '+' : '' }}{{ number_format($c['porcentaje_cambio'], 1, ',', '.') }}%</span>
                    @endif
                </td>
                <td>{{ $c['motivo'] ?: '—' }}</td>
                <td>{{ $c['usuario'] ?: '—' }}</td>
            </tr>
        @empty
            <tr>
                <td colspan="8" style="text-align: center; padding: 15px; color: #64748b;">No hay cambios de precio con los filtros seleccionados</td>
            </tr>
        @endforelse
    </tbody>
</table>

@if ($truncado)
    <div class="rp-aviso">
        Se muestran los {{ number_format(count($cambios), 0, ',', '.') }} cambios más recientes de {{ number_format($estadisticas['total_cambios'], 0, ',', '.') }}.
        Acota los filtros o usa Excel para verlos todos.
    </div>
@endif
@endsection
