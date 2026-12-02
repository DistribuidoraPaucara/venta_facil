<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>{{ $meta['titulo'] ?? 'Reporte de stock actual' }}</title>
    {{--
        Reporte de stock actual (A4 horizontal) — estilo corporativo, compatible con DomPDF.
        Misma paleta que impresion/layouts/base-a4: tinta #0f172a · texto #1f2937 · secundario #64748b
        · bordes #e2e8f0 · fondo suave #f8fafc · cabecera #f1f5f9 · acento #1e3a5f.
        Recibe del controlador: $datos (filas), $columnas (definición tipada), $meta, $filtros_texto.
    --}}
    <style>
        @page { size: A4 landscape; margin: 12mm 10mm 14mm 10mm; }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: Helvetica, Arial, sans-serif; font-size: 8px; line-height: 1.35; color: #1f2937; }

        /* Pie fijo con paginación */
        .pie { position: fixed; bottom: -9mm; left: 0; right: 0; height: 6mm; border-top: 0.5px solid #cbd5e1; padding-top: 1.5mm; font-size: 7px; color: #64748b; }
        .pie table { width: 100%; border-collapse: collapse; }
        .pie .pagina:after { content: counter(page) " de " counter(pages); }

        /* Encabezado */
        .header { border-bottom: 2px solid #1e3a5f; padding-bottom: 6px; margin-bottom: 8px; }
        .header table { width: 100%; border-collapse: collapse; }
        .header td { vertical-align: bottom; }
        .empresa { font-size: 13px; font-weight: bold; color: #0f172a; }
        .empresa-sub { font-size: 8px; color: #64748b; margin-top: 1px; }
        .doc { text-align: right; }
        .doc-tipo { font-size: 6.5px; font-weight: bold; letter-spacing: 1.2px; text-transform: uppercase; color: #64748b; }
        .doc-titulo { font-size: 13px; font-weight: bold; color: #1e3a5f; }
        .doc-fecha { font-size: 7.5px; color: #64748b; margin-top: 1px; }

        /* Filtros */
        .filtros { border: 0.5px solid #e2e8f0; border-left: 2px solid #1e3a5f; background: #f8fafc; padding: 4px 8px; margin-bottom: 8px; font-size: 7.5px; color: #475569; }
        .filtros .lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.8px; text-transform: uppercase; color: #64748b; margin-right: 4px; }

        /* KPIs */
        table.kpis { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        table.kpis td { border: 0.5px solid #e2e8f0; padding: 5px 8px; width: 16.66%; }
        .kpi-lbl { font-size: 6.5px; font-weight: bold; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; }
        .kpi-val { font-size: 13px; font-weight: bold; color: #0f172a; margin-top: 1px; }
        .kpi-val.rojo { color: #b91c1c; }
        .kpi-val.ambar { color: #b45309; }

        /* Tabla de datos */
        table.datos { width: 100%; border-collapse: collapse; table-layout: fixed; }
        table.datos th { background: #f1f5f9; color: #334155; font-size: 6.5px; font-weight: bold; letter-spacing: 0.5px; text-transform: uppercase; text-align: left; padding: 4px 4px; border-top: 0.5px solid #cbd5e1; border-bottom: 1px solid #94a3b8; }
        table.datos td { padding: 2.5px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top; overflow: hidden; }
        table.datos tr.par td { background: #fafbfc; }
        table.datos .r { text-align: right; }
        table.datos .mut { color: #64748b; }
        table.datos .fuerte { font-weight: bold; color: #0f172a; }
        table.datos .vacio { color: #cbd5e1; }
        .estado-bajo { color: #b91c1c; font-weight: bold; }
        .estado-alto { color: #b45309; font-weight: bold; }
        .estado-normal { color: #64748b; }
        table.datos tfoot td { font-weight: bold; color: #0f172a; background: #f1f5f9; border-top: 1px solid #1e3a5f; padding: 4px; }

        /* Resumen por almacén */
        .seccion { font-size: 7px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; color: #64748b; border-bottom: 0.5px solid #e2e8f0; padding-bottom: 2px; margin: 12px 0 4px; }
        table.resumen { width: 60%; border-collapse: collapse; }
        table.resumen th { background: #f1f5f9; color: #334155; font-size: 6.5px; text-transform: uppercase; letter-spacing: 0.5px; text-align: left; padding: 3px 5px; border-bottom: 1px solid #94a3b8; }
        table.resumen td { padding: 3px 5px; border-bottom: 0.5px solid #e2e8f0; }
        table.resumen .r { text-align: right; }
        table.resumen tfoot td { font-weight: bold; background: #f1f5f9; border-top: 1px solid #1e3a5f; }

        .vacio-msg { text-align: center; padding: 30px; color: #64748b; border: 0.5px dashed #cbd5e1; }
    </style>
</head>
<body>
@php
    // Columnas para el PDF (se omiten las muy anchas o secundarias para que entre en A4 horizontal)
    $omitir = ['codigos_barra', 'unidad', 'stock_minimo', 'stock_maximo'];
    $cols = array_values(array_filter($columnas ?? [], fn ($c) => ! in_array($c['key'], $omitir)));

    // Anchos relativos por tipo/clave
    $peso = fn ($c) => match (true) {
        $c['key'] === 'nombre' => 22,
        $c['key'] === 'proveedor' => 11,
        $c['key'] === 'id_producto' => 4,
        $c['type'] === 'estado' => 5.5,
        in_array($c['type'], ['qty', 'money', 'int']) => 6,
        default => 8,
    };
    $total = array_sum(array_map($peso, $cols)) ?: 1;

    $filas = collect($datos ?? []);
    $sum = fn ($k) => $filas->sum(fn ($f) => (float) ($f[$k] ?? 0));
    $fmt = fn ($v) => (float) $v == (int) $v ? number_format($v, 0, ',', '.') : number_format($v, 2, ',', '.');
    $kpi = [
        'registros' => $filas->count(),
        'unidades' => $sum('cantidad'),
        'disponibles' => $sum('disponible'),
        'reservadas' => $sum('reservada'),
        'bajo' => $filas->where('estado', 'Bajo')->count(),
        'alto' => $filas->where('estado', 'Alto')->count(),
    ];

    $porAlmacen = $filas->groupBy(fn ($f) => $f['almacen'] ?? 'Sin almacén')->map(fn ($g) => [
        'productos' => $g->count(),
        'unidades' => $g->sum(fn ($f) => (float) ($f['cantidad'] ?? 0)),
        'disponibles' => $g->sum(fn ($f) => (float) ($f['disponible'] ?? 0)),
        'bajo' => $g->where('estado', 'Bajo')->count(),
        'alto' => $g->where('estado', 'Alto')->count(),
    ])->sortKeys();

    $empresaNombre = $meta['empresa'] ?? $empresa ?? '';
    $titulo = $meta['titulo'] ?? 'Reporte de stock actual';
@endphp

    <div class="pie">
        <table>
            <tr>
                <td>{{ $empresaNombre }} · {{ $titulo }}</td>
                <td style="text-align: center;">Generado {{ $meta['generado'] ?? $fecha_generacion }} · {{ $meta['usuario'] ?? $usuario }}</td>
                <td style="text-align: right;">Página <span class="pagina"></span></td>
            </tr>
        </table>
    </div>

    {{-- Encabezado --}}
    <div class="header">
        <table>
            <tr>
                <td>
                    <div class="empresa">{{ $empresaNombre }}</div>
                    <div class="empresa-sub">Existencias por producto y almacén</div>
                </td>
                <td class="doc">
                    <div class="doc-tipo">Reporte de inventario</div>
                    <div class="doc-titulo">{{ $titulo }}</div>
                    <div class="doc-fecha">{{ $meta['generado'] ?? $fecha_generacion }} · {{ $meta['usuario'] ?? $usuario }}</div>
                </td>
            </tr>
        </table>
    </div>

    {{-- Filtros aplicados --}}
    <div class="filtros">
        <span class="lbl">Filtros</span>{{ ! empty($filtros_texto) ? implode('   ·   ', $filtros_texto) : 'Ninguno' }}
    </div>

    @if($filas->isEmpty())
        <div class="vacio-msg">No hay productos que coincidan con los filtros aplicados.</div>
    @else
        {{-- Indicadores --}}
        <table class="kpis">
            <tr>
                <td><div class="kpi-lbl">Registros</div><div class="kpi-val">{{ $fmt($kpi['registros']) }}</div></td>
                <td><div class="kpi-lbl">Unidades</div><div class="kpi-val">{{ $fmt($kpi['unidades']) }}</div></td>
                <td><div class="kpi-lbl">Disponibles</div><div class="kpi-val">{{ $fmt($kpi['disponibles']) }}</div></td>
                <td><div class="kpi-lbl">Reservadas</div><div class="kpi-val">{{ $fmt($kpi['reservadas']) }}</div></td>
                <td><div class="kpi-lbl">Stock bajo</div><div class="kpi-val {{ $kpi['bajo'] ? 'rojo' : '' }}">{{ $fmt($kpi['bajo']) }}</div></td>
                <td><div class="kpi-lbl">Stock alto</div><div class="kpi-val {{ $kpi['alto'] ? 'ambar' : '' }}">{{ $fmt($kpi['alto']) }}</div></td>
            </tr>
        </table>

        {{-- Detalle en bloques: DomPDF consume mucha menos memoria que con una sola tabla gigante --}}
        @foreach($filas->chunk(200) as $bloque)
            <table class="datos">
                <thead>
                    <tr>
                        @foreach($cols as $c)
                            <th style="width: {{ round($peso($c) / $total * 100, 2) }}%;" @class(['r' => in_array($c['type'], ['qty', 'money', 'int'])])>{{ $c['label'] }}</th>
                        @endforeach
                    </tr>
                </thead>
                <tbody>
                    @foreach($bloque as $i => $f)
                        <tr @class(['par' => $i % 2 === 1])>
                            @foreach($cols as $c)
                                @php $v = $f[$c['key']] ?? null; @endphp
                                @if($c['type'] === 'estado')
                                    <td class="estado-{{ strtolower((string) $v) }}">{{ $v }}</td>
                                @elseif(in_array($c['type'], ['qty', 'money']))
                                    <td @class(['r', 'fuerte' => $c['key'] === 'disponible', 'vacio' => $v === null])>{{ $v === null ? '—' : ($c['type'] === 'money' ? number_format($v, 2, ',', '.') : $fmt($v)) }}</td>
                                @elseif($c['type'] === 'int')
                                    <td class="r mut">{{ $v }}</td>
                                @elseif($c['key'] === 'nombre')
                                    <td class="fuerte">{{ \Illuminate\Support\Str::limit((string) $v, 70) }}</td>
                                @else
                                    <td @class(['mut' => $c['key'] !== 'almacen', 'vacio' => $v === null || $v === ''])>{{ $v === null || $v === '' ? '—' : \Illuminate\Support\Str::limit((string) $v, 40) }}</td>
                                @endif
                            @endforeach
                        </tr>
                    @endforeach
                </tbody>
                @if($loop->last)
                    <tfoot>
                        <tr>
                            @foreach($cols as $c)
                                @if($loop->first)
                                    <td>Total</td>
                                @elseif(! empty($c['total']))
                                    <td class="r">{{ $fmt($sum($c['key'])) }}</td>
                                @else
                                    <td></td>
                                @endif
                            @endforeach
                        </tr>
                    </tfoot>
                @endif
            </table>
        @endforeach

        {{-- Resumen por almacén --}}
        <div class="seccion">Resumen por almacén</div>
        <table class="resumen">
            <thead>
                <tr>
                    <th>Almacén</th>
                    <th class="r">Productos</th>
                    <th class="r">Unidades</th>
                    <th class="r">Disponibles</th>
                    <th class="r">Stock bajo</th>
                    <th class="r">Stock alto</th>
                </tr>
            </thead>
            <tbody>
                @foreach($porAlmacen as $nombre => $a)
                    <tr>
                        <td>{{ $nombre }}</td>
                        <td class="r">{{ $fmt($a['productos']) }}</td>
                        <td class="r">{{ $fmt($a['unidades']) }}</td>
                        <td class="r">{{ $fmt($a['disponibles']) }}</td>
                        <td class="r" @if($a['bajo']) style="color: #b91c1c; font-weight: bold;" @endif>{{ $a['bajo'] }}</td>
                        <td class="r" @if($a['alto']) style="color: #b45309; font-weight: bold;" @endif>{{ $a['alto'] }}</td>
                    </tr>
                @endforeach
            </tbody>
            <tfoot>
                <tr>
                    <td>Total</td>
                    <td class="r">{{ $fmt($kpi['registros']) }}</td>
                    <td class="r">{{ $fmt($kpi['unidades']) }}</td>
                    <td class="r">{{ $fmt($kpi['disponibles']) }}</td>
                    <td class="r">{{ $kpi['bajo'] }}</td>
                    <td class="r">{{ $kpi['alto'] }}</td>
                </tr>
            </tfoot>
        </table>
    @endif
</body>
</html>
