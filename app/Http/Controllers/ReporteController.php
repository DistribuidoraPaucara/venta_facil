<?php

namespace App\Http\Controllers;

use App\Models\DetalleVenta;
use App\Models\Producto;
use App\Models\Venta;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Inertia\Inertia;

class ReporteController extends Controller
{
    /**
     * Reporte de ventas por producto
     * Muestra todas las ventas de un producto con filtros por fecha
     */
    public function ventasPorProducto(Request $request)
    {
        $productoId = $request->input('producto_id');
        $fechaInicio = $request->input('fecha_inicio');
        $fechaFin = $request->input('fecha_fin');
        $fechaEspecifica = $request->input('fecha_especifica');

        $ventas = collect();
        $totalProducto = [
            'cantidad_vendida' => 0,
            'cantidad_devuelta' => 0,
            'cantidad_neta' => 0,
            'monto_total' => 0,
            'monto_devuelto' => 0,
            'monto_neto' => 0,
        ];

        if ($productoId) {
            // Validar que el producto exista
            $producto = Producto::findOrFail($productoId);

            // ✅ NUEVO (2026-04-28): Traer TODOS los detalles del período
            // Procesaremos en PHP para evitar problemas con JSON en PostgreSQL
            // whereHas('venta'): el scope global de Venta limita a la empresa del usuario;
            // sin esto llegaban detalles de otras empresas con venta = null y la página fallaba
            $query = DetalleVenta::whereHas('venta')->with([
                'venta' => fn($q) => $q->with(['cliente', 'estadoDocumento', 'usuario:id,name']),
                'producto'
            ]);

            // Aplicar filtro de fechas
            if ($fechaEspecifica) {
                $fecha = Carbon::parse($fechaEspecifica)->startOfDay();
                $query->whereDate('created_at', $fecha);
            } elseif ($fechaInicio && $fechaFin) {
                $inicio = Carbon::parse($fechaInicio)->startOfDay();
                $fin = Carbon::parse($fechaFin)->endOfDay();
                $query->whereBetween('created_at', [$inicio, $fin]);
            }

            $todosDetalles = $query->orderByDesc('created_at')->get();

            // ✅ NUEVO (2026-04-28): Filtrar en PHP - productos DIRECTOS + dentro de COMBOS
            $detalles = collect();

            foreach ($todosDetalles as $detalle) {
                // Caso 1: Venta DIRECTA del producto
                if ($detalle->producto_id == $productoId) {
                    $detalle->_tipo_venta = 'DIRECTA';
                    $detalles->push($detalle);
                }
                // Caso 2: Venta de COMBO que contiene el producto
                else {
                    $comboItems = $detalle->combo_items_seleccionados ?? [];
                    foreach ($comboItems as $item) {
                        // Buscar por producto_id (es la clave correcta en el JSON)
                        if (isset($item['producto_id']) && $item['producto_id'] == $productoId) {
                            $detalle->_tipo_venta = 'DENTRO DE COMBO';
                            $detalles->push($detalle);
                            break;
                        }
                    }
                }
            }

            // ✅ NUEVO (2026-04-28): Agrupar detalles por venta_id para mostrar UNA SOLA FILA POR VENTA
            $detallesAgrupados = $detalles->groupBy('venta_id');

            foreach ($detallesAgrupados as $venta_id => $detalles_grupo) {
                // Calcular cantidad total vendida para esta venta (suma de todos los detalles)
                $cantidadVendidaTotal = 0;
                $cantidadDevueltaTotal = 0;
                $montoVendidoTotal = 0;
                $montoDevueltoTotal = 0;
                $precioPromedio = 0;
                $tiposVenta = collect();

                foreach ($detalles_grupo as $detalle) {
                    $cantidadDevuelta = (float) ($detalle->cantidad_devuelta ?? 0);
                    $precioUnitario = (float) $detalle->precio_unitario;
                    $cantidadVendida = (float) $detalle->cantidad;

                    // Detectar tipo de venta
                    $esCombo = $detalle->_tipo_venta === 'DENTRO DE COMBO';
                    $tiposVenta->push($detalle->_tipo_venta);

                    if ($esCombo && !empty($detalle->combo_items_seleccionados)) {
                        // El detalle es un COMBO: buscar el producto dentro del JSON
                        $productoEnCombo = null;
                        foreach ($detalle->combo_items_seleccionados as $item) {
                            if ($item['producto_id'] == $productoId) {
                                $productoEnCombo = $item;
                                break;
                            }
                        }

                        if ($productoEnCombo) {
                            $cantidadVendida = (float) $detalle->cantidad * (float) ($productoEnCombo['cantidad'] ?? 1);
                            if (isset($productoEnCombo['precio_unitario'])) {
                                $precioUnitario = (float) $productoEnCombo['precio_unitario'];
                            }
                        }
                    }

                    $cantidadVendidaTotal += $cantidadVendida;
                    $cantidadDevueltaTotal += $cantidadDevuelta;
                    $montoVendidoTotal += $cantidadVendida * $precioUnitario;
                    $montoDevueltoTotal += $cantidadDevuelta * $precioUnitario;
                    $precioPromedio = $precioUnitario;
                }

                $cantidadNetaTotal = $cantidadVendidaTotal - $cantidadDevueltaTotal;
                $montoVendidoTotal = round($montoVendidoTotal, 2);
                $montoDevueltoTotal = round($montoDevueltoTotal, 2);
                $montoNetoTotal = round($cantidadNetaTotal * $precioPromedio, 2);

                $primerDetalle = $detalles_grupo->first();

                // Determinar tipo de venta (si tiene COMBO, mostrar COMBO, sino DIRECTA)
                $tipoVentaPrincipal = $tiposVenta->contains('DENTRO DE COMBO') ? 'DENTRO DE COMBO' : 'DIRECTA';

                $ventaData = [
                    'detalle_id' => $primerDetalle->id,
                    'numero_venta' => $primerDetalle->venta->numero,
                    'venta_id' => $primerDetalle->venta->id,
                    'cliente' => $primerDetalle->venta->cliente->nombre ?? 'N/A',
                    'vendedor' => $primerDetalle->venta->usuario->name ?? 'N/A',
                    'fecha' => $primerDetalle->venta->created_at->format('d/m/Y H:i'),
                    'cantidad_vendida' => $cantidadVendidaTotal, // Cantidad del detalle de venta (incluye combos)
                    'cantidad_devuelta' => $cantidadDevueltaTotal,
                    'cantidad_neta' => $cantidadNetaTotal,
                    'precio_unitario' => $precioPromedio,
                    'monto_vendido' => $montoVendidoTotal,
                    'monto_devuelto' => $montoDevueltoTotal,
                    'monto_neto' => $montoNetoTotal,
                    'estado' => $primerDetalle->venta->estado ?? 'N/A',
                    'tipo_venta' => $tipoVentaPrincipal,
                ];

                $ventas->push($ventaData);

                // Acumular totales
                $totalProducto['cantidad_vendida'] += $cantidadVendidaTotal;
                $totalProducto['cantidad_devuelta'] += $cantidadDevueltaTotal;
                $totalProducto['cantidad_neta'] += $cantidadNetaTotal;
                $totalProducto['monto_total'] += $montoVendidoTotal;
                $totalProducto['monto_devuelto'] += $montoDevueltoTotal;
                $totalProducto['monto_neto'] += $montoNetoTotal;
            }
        }

        // Exportación a PDF con los mismos filtros + estado y orden elegidos en pantalla
        if ($request->input('exportar') === 'pdf') {
            return $this->pdfVentasPorProducto($request, $productoId ? Producto::find($productoId) : null, $ventas, [
                'fecha_especifica' => $fechaEspecifica,
                'fecha_inicio' => $fechaInicio,
                'fecha_fin' => $fechaFin,
            ]);
        }

        return Inertia::render('reportes/ventas-por-producto', [
            'productoSeleccionado' => $productoId ? Producto::find($productoId) : null,
            'empresaNombre' => auth()->user()?->empresa?->nombre_comercial ?? auth()->user()?->empresa?->razon_social,
            'ventas' => $ventas,
            'filtros' => [
                'producto_id' => $productoId,
                'fecha_especifica' => $fechaEspecifica,
                'fecha_inicio' => $fechaInicio,
                'fecha_fin' => $fechaFin,
            ],
            'totalProducto' => $totalProducto,
        ]);
    }

    /**
     * PDF del reporte de ventas por producto (estilo corporativo, A4 vertical).
     * Aplica el filtro de estado (todas|Aprobado|Anulado) y el orden por número de venta,
     * y recalcula los totales sobre las filas exportadas (no suma anuladas si se filtran aprobadas).
     */
    private function pdfVentasPorProducto(Request $request, ?Producto $producto, \Illuminate\Support\Collection $ventas, array $fechas)
    {
        $estado = in_array($request->input('estado'), ['Aprobado', 'Anulado'], true) ? $request->input('estado') : 'todas';
        $orden = $request->input('orden') === 'asc' ? 'asc' : 'desc';

        $filas = $ventas
            ->when($estado !== 'todas', fn ($c) => $c->where('estado', $estado))
            ->sortBy('venta_id', SORT_REGULAR, $orden === 'desc')
            ->values();

        if ($filas->count() > 1000) {
            ini_set('memory_limit', '1024M');
            set_time_limit(180);
        }

        $periodo = $fechas['fecha_especifica']
            ? \Carbon\Carbon::parse($fechas['fecha_especifica'])->format('d/m/Y')
            : (($fechas['fecha_inicio'] && $fechas['fecha_fin'])
                ? \Carbon\Carbon::parse($fechas['fecha_inicio'])->format('d/m/Y') . ' – ' . \Carbon\Carbon::parse($fechas['fecha_fin'])->format('d/m/Y')
                : 'Sin filtro de fecha');

        $empresa = auth()->user()?->empresa;
        $suma = fn (string $k) => (float) $filas->sum(fn ($f) => (float) ($f[$k] ?? 0));

        $html = view('pdf.reportes-ventas.ventas-por-producto', [
            'producto' => $producto,
            'filas' => $filas,
            'totales' => [
                'cantidad_vendida' => $suma('cantidad_vendida'),
                'cantidad_devuelta' => $suma('cantidad_devuelta'),
                'cantidad_neta' => $suma('cantidad_neta'),
                'monto_vendido' => $suma('monto_vendido'),
                'monto_devuelto' => $suma('monto_devuelto'),
                'monto_neto' => $suma('monto_neto'),
            ],
            'meta' => [
                'empresa' => $empresa?->nombre_comercial ?? $empresa?->razon_social,
                'usuario' => auth()->user()?->name,
                'generado' => now()->format('d/m/Y H:i'),
                'periodo' => $periodo,
                'estado' => ['todas' => 'Todas', 'Aprobado' => 'Aprobadas', 'Anulado' => 'Anuladas'][$estado],
                'orden' => $orden === 'asc' ? 'Más antiguas primero' : 'Más recientes primero',
                'anuladas_incluidas' => $estado === 'todas' ? $ventas->where('estado', 'Anulado')->count() : 0,
            ],
        ])->render();

        $nombre = 'ventas_por_producto_' . ($producto?->id ?? 'sin_producto') . '_' . now()->format('Y-m-d_H-i') . '.pdf';

        return \Barryvdh\DomPDF\Facade\Pdf::loadHTML($html)->setPaper('A4', 'portrait')->download($nombre);
    }

    /**
     * Pantalla de impresión de reportes con filtros por fecha
     */
    public function impresionReportes()
    {
        return Inertia::render('reportes/impresion-reportes');
    }
}
