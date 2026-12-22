<?php

namespace App\Services;

use App\Models\AperturaCaja;
use App\Models\Venta;
use Carbon\Carbon;
use Illuminate\Support\Collection;

class ReporteDiarioVentasService
{
    /**
     * Obtener reporte diario completo
     */
    /** APROBADO y FACTURADO: las únicas que cuentan en totales */
    private const EFECTIVAS = [3, 4];
    /** ANULADO y CANCELADO */
    private const ANULADAS = [5, 6];

    private function efectivas($ventas)
    {
        return $ventas->whereIn('estado_documento_id', self::EFECTIVAS)->values();
    }

    public function generarReporteDiario(?string $fecha = null): array
    {
        $fecha = Carbon::parse($fecha ?? now())->startOfDay();
        $fechaFin = $fecha->copy()->endOfDay();

        // 1️⃣ RESUMEN GENERAL
        $resumenGeneral = $this->obtenerResumenGeneral($fecha, $fechaFin);

        // 2️⃣ DESGLOSE POR CAJA
        $ventasPorCaja = $this->obtenerVentasPorCaja($fecha, $fechaFin);

        // Cajas activas = los mismos turnos del desglose (incluye los abiertos un día anterior)
        $resumenGeneral['cajas_activas'] = $ventasPorCaja->count();

        // 3️⃣ DETALLES EXTENDIDOS
        $detallesPorCaja = $this->obtenerDetallesPorCaja($ventasPorCaja);

        // 4️⃣ VENTAS FUERA DE CAJA: las del día que no cayeron en el horario de ninguna apertura
        $idsEnCaja = $ventasPorCaja->flatMap(fn ($c) => $c['ventas']->pluck('id'))->unique();
        $fueraDeCaja = Venta::whereBetween('created_at', [$fecha, $fechaFin])
            ->whereNotIn('id', $idsEnCaja)
            ->with(['cliente', 'tipoPago', 'estadoDocumento', 'usuario'])
            ->get();

        return [
            'fecha' => $fecha->format('Y-m-d'),
            'fecha_formato' => $fecha->translatedFormat('l d \\d\\e F \\d\\e Y'),
            'resumen_general' => $resumenGeneral,
            'ventas_por_caja' => $detallesPorCaja,
            'ventas_fuera_caja' => $this->formatearVentas($fueraDeCaja),
            'comparativo' => [
                'dia_anterior' => $this->totalesDelDia($fecha->copy()->subDay()),
                'semana_anterior' => $this->totalesDelDia($fecha->copy()->subWeek()),
            ],
        ];
    }

    /**
     * Total y cantidad de ventas efectivas de un día (para comparar)
     */
    private function totalesDelDia(Carbon $dia): array
    {
        $fila = Venta::whereBetween('created_at', [$dia->copy()->startOfDay(), $dia->copy()->endOfDay()])
            ->whereIn('estado_documento_id', self::EFECTIVAS)
            ->selectRaw('COALESCE(SUM(total), 0) as total, COUNT(*) as cantidad')
            ->first();

        return [
            'fecha' => $dia->format('Y-m-d'),
            'total_ventas' => round((float) ($fila->total ?? 0), 2),
            'cantidad_ventas' => (int) ($fila->cantidad ?? 0),
        ];
    }

    /**
     * Ventas efectivas agrupadas por hora (0-23) del día
     */
    private function ventasPorHora($efectivas): array
    {
        return $efectivas
            ->groupBy(fn ($v) => (int) $v->created_at->format('G'))
            ->map(fn ($grupo, $hora) => [
                'hora' => (int) $hora,
                'total' => round($grupo->sum('total'), 2),
                'cantidad' => $grupo->count(),
            ])
            ->sortKeys()
            ->values()
            ->all();
    }

    /**
     * Resumen general del día
     */
    private function obtenerResumenGeneral(Carbon $inicio, Carbon $fin): array
    {
        // Venta tiene scope global de empresa
        $ventas = Venta::whereBetween('created_at', [$inicio, $fin])
            ->with(['detalles.producto', 'tipoPago', 'estadoDocumento'])
            ->get();

        // Totales solo con ventas efectivas (APROBADO/FACTURADO); antes sumaba anuladas y borradores
        $efectivas = $this->efectivas($ventas);
        $anuladas = $ventas->whereIn('estado_documento_id', self::ANULADAS);

        return [
            'total_ventas' => round($efectivas->sum('total'), 2),
            'cantidad_ventas' => $efectivas->count(),
            'ticket_promedio' => round($efectivas->count() > 0 ? $efectivas->sum('total') / $efectivas->count() : 0, 2),
            'anuladas' => $anuladas->count(),
            'monto_anulado' => round($anuladas->sum('total'), 2),
            'cajas_activas' => 0, // se completa con el desglose por caja
            'por_tipo_pago' => $this->desglosePorTipoPago($efectivas),
            'por_estado' => $this->desglosePorEstado($ventas),
            'productos_top' => $this->obtenerProductosTop($efectivas, 5),
            'por_hora' => $this->ventasPorHora($efectivas),
        ];
    }

    /**
     * Ventas agrupadas por caja
     */
    private function obtenerVentasPorCaja(Carbon $inicio, Carbon $fin): Collection
    {
        $aperturas = AperturaCaja::with(['caja', 'usuario', 'cierre'])
            // Cajas sin empresa_id: se limita por la empresa del usuario que abrió
            ->whereHas('usuario', fn ($q) => $q->where('empresa_id', auth()->user()?->empresa_id))
            // Turnos que se cruzan con el día: abiertos ese día, o abiertos antes y que seguían abiertos
            // (sin cierre, o cerrados ese día o después). Antes solo se tomaban los abiertos ese día y las
            // ventas de una caja abierta el día anterior quedaban como "fuera de caja".
            ->where('fecha', '<=', $fin)
            ->where(function ($q) use ($inicio) {
                $q->where('fecha', '>=', $inicio)
                  ->orWhereDoesntHave('cierre')
                  ->orWhereHas('cierre', fn ($c) => $c->where('fecha', '>=', $inicio));
            })
            ->orderBy('fecha', 'asc')
            ->get();

        return $aperturas
            ->map(function ($apertura) use ($inicio, $fin, $aperturas) {
                // Ventas de ESTA apertura: misma caja y usuario, entre la apertura y el cierre (o fin del día).
                // Antes se tomaban todas las ventas del usuario en el día y se duplicaban si abría dos cajas.
                $desde = $apertura->fecha->greaterThan($inicio) ? $apertura->fecha : $inicio;
                $hasta = $apertura->cierre?->fecha && $apertura->cierre->fecha->lessThan($fin) ? $apertura->cierre->fecha : $fin;
                // Un turno termina, a más tardar, cuando la misma caja y usuario abren el siguiente
                // (hay cierres registrados tarde, p. ej. a las 23:59:59, que se cruzaban con el turno nuevo
                // y duplicaban sus ventas)
                $siguiente = $aperturas->first(fn ($a) => $a->caja_id === $apertura->caja_id
                    && $a->user_id === $apertura->user_id
                    && $a->fecha->greaterThan($apertura->fecha));
                if ($siguiente && $siguiente->fecha->lessThan($hasta)) {
                    $hasta = $siguiente->fecha->copy()->subSecond();
                }
                $ventas = Venta::where('usuario_id', $apertura->user_id)
                    ->where('caja_id', $apertura->caja_id)
                    ->whereBetween('created_at', [$desde, $hasta])
                    ->with(['cliente', 'tipoPago', 'estadoDocumento', 'usuario', 'detalles.producto'])
                    ->get();

                // Turno que viene de un día anterior: solo se lista si vendió este día
                // (evita mostrar todos los días una caja que quedó abierta y olvidada)
                if ($apertura->fecha->lessThan($inicio) && $ventas->isEmpty()) {
                    return null;
                }

                return [
                    'apertura_id' => $apertura->id,
                    'caja_id' => $apertura->caja_id,
                    'caja_nombre' => $apertura->caja->nombre ?? 'Desconocida',
                    'caja_ubicacion' => $apertura->caja->ubicacion ?? '',
                    'usuario_id' => $apertura->user_id,
                    'usuario_nombre' => $apertura->usuario->name ?? 'Desconocido',
                    'fecha_apertura' => $apertura->fecha,
                    'monto_apertura' => $apertura->monto_apertura,
                    'cierre' => $apertura->cierre,
                    'ventas' => $ventas,
                ];
            })
            ->filter()
            ->values();
    }

    /**
     * Detalles extendidos por caja
     */
    private function obtenerDetallesPorCaja($ventasPorCaja): array
    {
        // Obtener el total máximo para identificar la caja con más ventas
        $totalesPorCaja = $ventasPorCaja->map(fn($c) => $this->efectivas($c['ventas'])->sum('total'));
        $maxVentas = $totalesPorCaja->max();

        return $ventasPorCaja->map(function ($caja) use ($maxVentas) {
            $ventas = $caja['ventas'];
            $efectivas = $this->efectivas($ventas);
            $totalVentas = $efectivas->sum('total');
            $cantidadVentas = $efectivas->count();
            $esMaxima = $totalVentas == $maxVentas && $maxVentas > 0;

            return [
                'caja' => [
                    'id' => $caja['caja_id'],
                    'nombre' => $caja['caja_nombre'],
                    'ubicacion' => $caja['caja_ubicacion'],
                    'usuario' => $caja['usuario_nombre'],
                    'usuario_id' => $caja['usuario_id'],
                ],
                'es_maxima' => $esMaxima,
                'horario' => [
                    'apertura' => $caja['fecha_apertura']->format('H:i:s'),
                    'apertura_fecha' => $caja['fecha_apertura']->format('Y-m-d'),
                    'cierre_fecha' => $caja['cierre']?->fecha?->format('Y-m-d'),
                    // La columna del cierre es "fecha" (fecha_cierre no existe y el reporte fallaba con cajas cerradas)
                    'cierre' => $caja['cierre']?->fecha ? $caja['cierre']->fecha->format('H:i:s') : null,
                    'estado' => $caja['cierre'] ? 'CERRADA' : 'ABIERTA',
                    'duracion' => $caja['cierre']?->fecha
                        ? $this->calcularDuracion($caja['fecha_apertura'], $caja['cierre']->fecha)
                        : null,
                ],
                'resumen' => [
                    'total_ventas' => round($totalVentas, 2),
                    'cantidad_ventas' => $cantidadVentas,
                    'ticket_promedio' => round($cantidadVentas > 0 ? $totalVentas / $cantidadVentas : 0, 2),
                    'monto_apertura' => $caja['monto_apertura'],
                ],
                'por_tipo_pago' => $this->desglosePorTipoPago($efectivas),
                'por_estado' => $this->desglosePorEstado($ventas),
                'top_clientes' => $this->obtenerTopClientes($efectivas, 5),
                'productos_top' => $this->obtenerProductosTopPorCaja($efectivas, 5),
                'cantidad_detalles' => $ventas->count(),
                'detalles_ventas' => $this->formatearVentas($ventas),
            ];
        })->all();
    }

    /**
     * Desglose por tipo de pago
     */
    private function desglosePorTipoPago($ventas): array
    {
        if ($ventas->isEmpty()) {
            return [];
        }

        $montoTotal = $ventas->sum('total');

        return $ventas->groupBy('tipo_pago_id')
            ->map(function ($grupo) use ($montoTotal) {
                $total = $grupo->sum('total');
                $porcentaje = $montoTotal > 0 ? ($total / $montoTotal) * 100 : 0;

                return [
                    'tipo_pago' => $grupo->first()->tipoPago->nombre ?? 'Desconocido',
                    'total' => round($total, 2),
                    'cantidad' => $grupo->count(),
                    'porcentaje' => round($porcentaje, 2),
                ];
            })
            ->sortByDesc('total')
            ->values()
            ->all();
    }

    /**
     * Desglose por estado
     */
    private function desglosePorEstado($ventas): array
    {
        if ($ventas->isEmpty()) {
            return [];
        }

        $montoTotal = $ventas->sum('total');

        return $ventas->groupBy('estado_documento_id')
            ->map(function ($grupo) use ($montoTotal) {
                $total = $grupo->sum('total');
                $porcentaje = $montoTotal > 0 ? ($total / $montoTotal) * 100 : 0;

                return [
                    'estado' => $grupo->first()->estadoDocumento->nombre ?? 'Desconocido',
                    'total' => round($total, 2),
                    'cantidad' => $grupo->count(),
                    'porcentaje' => round($porcentaje, 2),
                ];
            })
            ->sortByDesc('total')
            ->values()
            ->all();
    }

    /**
     * Top N clientes
     */
    private function obtenerTopClientes($ventas, $limite = 5): array
    {
        if ($ventas->isEmpty()) {
            return [];
        }

        return $ventas->groupBy('cliente_id')
            ->map(function ($grupo) {
                return [
                    'cliente' => $grupo->first()->cliente->nombre ?? 'Anónimo',
                    'total' => round($grupo->sum('total'), 2),
                    'cantidad' => $grupo->count(),
                ];
            })
            ->sortByDesc('total')
            ->take($limite)
            ->values()
            ->all();
    }

    /**
     * Formatear ventas para listado
     */
    private function formatearVentas($ventas): array
    {
        return $ventas->map(function ($venta) {
            return [
                'id' => $venta->id,
                'numero' => $venta->numero,
                'cliente' => $venta->cliente->nombre ?? 'Anónimo',
                'total' => round($venta->total, 2),
                'tipo_pago' => $venta->tipoPago->nombre ?? 'Desconocido',
                'estado' => $venta->estadoDocumento->nombre ?? 'Desconocido',
                'hora' => $venta->created_at->format('H:i:s'),
                'registrado_por' => $venta->usuario->name ?? 'Desconocido',
            ];
        })
        ->sortByDesc('hora')
        ->values()
        ->all();
    }

    /**
     * Calcular duración entre dos fechas
     */
    private function calcularDuracion(Carbon $inicio, Carbon $fin): string
    {
        $diff = $inicio->diff($fin);

        $horas = $diff->h;
        $minutos = $diff->i;

        return "{$horas}h {$minutos}m";
    }

    /**
     * Obtener productos más vendidos del día
     */
    private function obtenerProductosTop($ventas, $limite = 5): array
    {
        if ($ventas->isEmpty()) {
            return [];
        }

        $productosVendidos = [];

        foreach ($ventas as $venta) {
            // Cargar detalles si no están cargados
            if (!$venta->relationLoaded('detalles')) {
                $venta->load('detalles.producto');
            }

            if ($venta->detalles && $venta->detalles->isNotEmpty()) {
                foreach ($venta->detalles as $detalle) {
                    // Asegurar que el producto está cargado
                    if (!$detalle->relationLoaded('producto') && $detalle->producto_id) {
                        $detalle->load('producto');
                    }

                    $productoNombre = $detalle->producto->nombre ?? 'Desconocido';

                    if (!isset($productosVendidos[$productoNombre])) {
                        $productosVendidos[$productoNombre] = [
                            'nombre' => $productoNombre,
                            'cantidad' => 0,
                            'monto' => 0,
                        ];
                    }

                    $cantidad = (int)($detalle->cantidad ?? 0);
                    $subtotal = (float)($detalle->subtotal ?? 0);

                    $productosVendidos[$productoNombre]['cantidad'] += $cantidad;
                    $productosVendidos[$productoNombre]['monto'] += $subtotal;
                }
            }
        }

        if (empty($productosVendidos)) {
            return [];
        }

        uasort($productosVendidos, fn($a, $b) => $b['monto'] <=> $a['monto']);

        $resultado = array_slice(
            array_map(fn($p) => [
                'nombre' => $p['nombre'],
                'cantidad' => (int)$p['cantidad'],
                'monto' => round($p['monto'], 2),
            ], $productosVendidos),
            0,
            $limite
        );

        // 🔴 CRÍTICO: Convertir a array indexado (no asociativo) para que Inertia lo serialice como array
        return array_values($resultado);
    }

    /**
     * Obtener productos más vendidos por caja
     */
    private function obtenerProductosTopPorCaja($ventas, $limite = 5): array
    {
        if ($ventas->isEmpty()) {
            return [];
        }

        $productosVendidos = [];

        foreach ($ventas as $venta) {
            // Cargar detalles si no están cargados
            if (!$venta->relationLoaded('detalles')) {
                $venta->load('detalles.producto');
            }

            if ($venta->detalles && $venta->detalles->isNotEmpty()) {
                foreach ($venta->detalles as $detalle) {
                    // Asegurar que el producto está cargado
                    if (!$detalle->relationLoaded('producto') && $detalle->producto_id) {
                        $detalle->load('producto');
                    }

                    $productoNombre = $detalle->producto->nombre ?? 'Desconocido';

                    if (!isset($productosVendidos[$productoNombre])) {
                        $productosVendidos[$productoNombre] = [
                            'nombre' => $productoNombre,
                            'cantidad' => 0,
                            'monto' => 0,
                        ];
                    }

                    $cantidad = (int)($detalle->cantidad ?? 0);
                    $subtotal = (float)($detalle->subtotal ?? 0);

                    $productosVendidos[$productoNombre]['cantidad'] += $cantidad;
                    $productosVendidos[$productoNombre]['monto'] += $subtotal;
                }
            }
        }

        if (empty($productosVendidos)) {
            return [];
        }

        uasort($productosVendidos, fn($a, $b) => $b['monto'] <=> $a['monto']);

        $resultado = array_slice(
            array_map(fn($p) => [
                'nombre' => $p['nombre'],
                'cantidad' => (int)$p['cantidad'],
                'monto' => round($p['monto'], 2),
            ], $productosVendidos),
            0,
            $limite
        );

        // 🔴 CRÍTICO: Convertir a array indexado (no asociativo) para que Inertia lo serialice como array
        return array_values($resultado);
    }
}
