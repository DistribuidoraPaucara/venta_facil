<?php

namespace App\Http\Controllers\Api;

use App\Models\Egreso;
use App\Models\DetalleEgreso;
use App\Models\EstadoDocumento;
use App\Models\TipoOperacionCaja;
use App\Models\TipoPago;
use App\Models\MovimientoCaja;
use App\Models\AperturaCaja;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use App\Http\Controllers\Controller;
use App\Exceptions\Caja\SaldoInsuficienteException;
use App\Services\SaldoCajaService;

class EgresosController extends Controller
{
    /**
     * Listar egresos
     */
    public function index(Request $request): JsonResponse
    {
        $perPage = $request->input('per_page', 15);

        $egresos = Egreso::with([
            'tipoOperacion',
            'estadoDocumento',
            'usuario',
            'detalles',
            'detallesPago'
        ])
        ->orderBy('fecha', 'desc')
        ->paginate($perPage);

        return response()->json([
            'success' => true,
            'data' => $egresos,
        ]);
    }

    /**
     * GET /api/app/egresos (móvil): listado paginado y liviano.
     * Filtros: fecha_desde, fecha_hasta, search (número o descripción), per_page.
     */
    public function indexApp(Request $request): JsonResponse
    {
        $query = Egreso::with([
            'tipoOperacion:id,nombre,direccion',
            'estadoDocumento:id,codigo,nombre,color',
            'usuario:id,name',
        ])->orderByDesc('fecha')->orderByDesc('id');

        if ($request->filled('fecha_desde')) {
            $query->whereDate('fecha', '>=', $request->input('fecha_desde'));
        }
        if ($request->filled('fecha_hasta')) {
            $query->whereDate('fecha', '<=', $request->input('fecha_hasta'));
        }
        if ($request->filled('search')) {
            $texto = trim((string) $request->input('search'));
            $query->where(function ($q) use ($texto) {
                $q->where('numero', 'ilike', "%{$texto}%")
                    ->orWhere('descripcion', 'ilike', "%{$texto}%");
            });
        }

        $paginado = $query->paginate((int) $request->input('per_page', 20));
        $paginado->getCollection()->transform(fn (Egreso $e) => [
            'id'               => $e->id,
            'numero'           => $e->numero,
            'fecha'            => $e->fecha?->format('Y-m-d'),
            'created_at'       => $e->created_at,
            'total'            => (float) $e->total,
            'descripcion'      => $e->descripcion,
            'estado_pago'      => $e->estado_pago,
            'estado_documento' => $e->estadoDocumento?->only(['codigo', 'nombre', 'color']),
            'tipo_operacion'   => $e->tipoOperacion?->only(['nombre', 'direccion']),
            'usuario'          => $e->usuario?->name,
        ]);

        return response()->json(['success' => true, 'data' => $paginado]);
    }

    /**
     * GET /api/app/egresos/{egreso} (móvil): detalle con las líneas, en el mismo formato plano del listado.
     */
    public function showApp(Egreso $egreso): JsonResponse
    {
        $egreso->load(['tipoOperacion:id,nombre,direccion', 'estadoDocumento:id,codigo,nombre,color', 'usuario:id,name', 'detalles.tipoOperacion:id,nombre']);

        return response()->json([
            'success' => true,
            'data' => [
                'id'               => $egreso->id,
                'numero'           => $egreso->numero,
                'fecha'            => $egreso->fecha?->format('Y-m-d'),
                'created_at'       => $egreso->created_at,
                'subtotal'         => (float) $egreso->subtotal,
                'descuento'        => (float) $egreso->descuento,
                'total'            => (float) $egreso->total,
                'descripcion'      => $egreso->descripcion,
                'observaciones'    => $egreso->observaciones,
                'estado_pago'      => $egreso->estado_pago,
                'monto_pagado'     => (float) $egreso->monto_pagado,
                'estado_documento' => $egreso->estadoDocumento?->only(['codigo', 'nombre', 'color']),
                'tipo_operacion'   => $egreso->tipoOperacion?->only(['nombre', 'direccion']),
                'usuario'          => $egreso->usuario?->name,
                'detalles'         => $egreso->detalles->map(fn ($d) => [
                    'concepto'             => $d->concepto,
                    'cantidad'             => (float) $d->cantidad,
                    'monto_unitario'       => (float) $d->monto_unitario,
                    'subtotal'             => (float) $d->subtotal,
                    'monto_efectivo'       => (float) $d->monto_efectivo,
                    'monto_transferencia'  => (float) $d->monto_transferencia,
                    'tipo_operacion'       => $d->tipoOperacion?->nombre,
                ])->values(),
            ],
        ]);
    }

    /**
     * Crear un egreso - ESTRUCTURA SIMPLIFICADA
     * Cada detalle solo lleva: concepto, tipo_operacion_caja, monto_efectivo y monto_transferencia
     * Cada detalle creará su propio movimiento_caja
     *
     * REQUEST:
     * {
     *   "descripcion": "Gastos operativos",
     *   "detalles": [
     *     {
     *       "concepto": "Café",
     *       "tipo_operacion_caja_id": 1,
     *       "monto_efectivo": 50.00,
     *       "monto_transferencia": 0
     *     },
     *     {
     *       "concepto": "Papel",
     *       "tipo_operacion_caja_id": 2,
     *       "monto_efectivo": 0,
     *       "monto_transferencia": 60.00
     *     }
     *   ],
     *   "observaciones": null
     * }
     */
    public function store(Request $request): JsonResponse
    {
        try {
            $validated = $request->validate([
                'descripcion' => 'nullable|string',
                'detalles' => 'required|array|min:1',
                'detalles.*.concepto' => 'required|string',
                'detalles.*.tipo_operacion_caja_id' => 'required|exists:tipo_operacion_caja,id',
                'detalles.*.monto_efectivo' => 'nullable|numeric|min:0',
                'detalles.*.monto_transferencia' => 'nullable|numeric|min:0',
                'observaciones' => 'nullable|string',
            ]);

            // Calcular totales por detalle
            $totalEgreso = 0;
            $tiposPermitidos = TipoOperacionCaja::paraEgresos()->pluck('id')->all();
            foreach ($validated['detalles'] as $detalle) {
                if (! in_array((int) $detalle['tipo_operacion_caja_id'], $tiposPermitidos, true)) {
                    return response()->json([
                        'success' => false,
                        'message' => "Detalle '{$detalle['concepto']}': el tipo de operación no es de egreso",
                    ], 422);
                }

                $montoEfectivo = (float) ($detalle['monto_efectivo'] ?? 0);
                $montoTransferencia = (float) ($detalle['monto_transferencia'] ?? 0);
                $totalPago = $montoEfectivo + $montoTransferencia;

                if ($totalPago <= 0) {
                    return response()->json([
                        'success' => false,
                        'message' => "Detalle '{$detalle['concepto']}': Debe ingresar al menos un monto (efectivo o transferencia)",
                    ], 422);
                }

                $totalEgreso += $totalPago;
            }

            // El egreso sale de la caja abierta: sin caja no hay de dónde sacar el dinero
            $cajaAbierta = AperturaCaja::where('user_id', Auth::id())
                ->abiertas()
                ->latest('fecha')
                ->first();

            if (! $cajaAbierta) {
                return response()->json([
                    'success' => false,
                    'message' => 'Debe tener una caja abierta para registrar egresos',
                ], 422);
            }

            $totalEfectivo = collect($validated['detalles'])->sum(fn ($d) => (float) ($d['monto_efectivo'] ?? 0));
            $totalTransferencia = collect($validated['detalles'])->sum(fn ($d) => (float) ($d['monto_transferencia'] ?? 0));

            $estadoAprobado = EstadoDocumento::obtenerEstadoAprobado();

            Log::info('💰 [EgresosController::store] Iniciando creación de egreso con detalles granulares', [
                'cantidad_detalles' => count($validated['detalles']),
                'total' => $totalEgreso,
            ]);

            $egreso = DB::transaction(function () use ($validated, $totalEgreso, $estadoAprobado, $cajaAbierta, $totalEfectivo, $totalTransferencia) {
                // Bloquear la apertura para que dos egresos simultáneos no dejen la caja en negativo
                AperturaCaja::whereKey($cajaAbierta->id)->lockForUpdate()->first();

                $saldo = app(SaldoCajaService::class)->obtener($cajaAbierta);
                $faltantes = [];
                if ($totalEfectivo > 0 && round($totalEfectivo, 2) > $saldo['efectivo']) {
                    $faltantes[] = sprintf('efectivo (disponible Bs. %.2f, solicitado Bs. %.2f)', max(0, $saldo['efectivo']), $totalEfectivo);
                }
                if ($totalTransferencia > 0 && round($totalTransferencia, 2) > $saldo['transferencia']) {
                    $faltantes[] = sprintf('transferencia/QR (disponible Bs. %.2f, solicitado Bs. %.2f)', max(0, $saldo['transferencia']), $totalTransferencia);
                }
                if ($faltantes) {
                    throw new SaldoInsuficienteException('Saldo insuficiente en caja: ' . implode('; ', $faltantes), $saldo);
                }

                // Obtener tipos de pago para efectivo y transferencia
                $tipoPagoEfectivo = TipoPago::where('codigo', 'EFECTIVO')->first();
                $tipoPagoTransferencia = TipoPago::where('codigo', 'TRANSFERENCIA/QR')->first();

                // IDs para usar en los movimientos de caja
                $tipoPagoEfectivoId = $tipoPagoEfectivo?->id;
                $tipoPagoTransferenciaId = $tipoPagoTransferencia?->id;

                // Crear egreso (cabecera)
                $egreso = Egreso::create([
                    'numero' => '0',
                    'tipo_operacion_caja_id' => $validated['detalles'][0]['tipo_operacion_caja_id'], // Del primer detalle
                    'estado_documento_id' => $estadoAprobado,
                    'usuario_id' => Auth::id(),
                    'fecha' => today(),
                    'descripcion' => $validated['descripcion'],
                    'subtotal' => $totalEgreso,
                    'descuento' => 0,
                    'impuesto' => 0,
                    'total' => $totalEgreso,
                    'estado_pago' => 'PAGADA',
                    'monto_pagado' => $totalEgreso,
                    'monto_pendiente' => 0,
                    'observaciones' => $validated['observaciones'],
                ]);

                // Asignar número
                $numero = 'EGRE' . now()->format('Ymd') . '-' . str_pad($egreso->id, 4, '0', STR_PAD_LEFT);
                $egreso->update(['numero' => $numero]);

                Log::info('✅ [EgresosController::store] Egreso creado', [
                    'egreso_id' => $egreso->id,
                    'numero' => $egreso->numero,
                ]);

                // Procesar cada detalle
                foreach ($validated['detalles'] as $detalle) {
                    $montoEfectivo = (float) ($detalle['monto_efectivo'] ?? 0);
                    $montoTransferencia = (float) ($detalle['monto_transferencia'] ?? 0);
                    $totalPago = $montoEfectivo + $montoTransferencia;

                    // Crear detalle (simplificado: sin cantidad, monto_unitario, descuento)
                    $detalleEgreso = DetalleEgreso::create([
                        'egreso_id' => $egreso->id,
                        'concepto' => $detalle['concepto'],
                        'cantidad' => 1, // Default: 1 unidad
                        'monto_unitario' => $totalPago, // El monto unitario es el total del detalle
                        'descuento' => 0,
                        'subtotal' => $totalPago,
                        'tipo_operacion_caja_id' => $detalle['tipo_operacion_caja_id'],
                        'monto_efectivo' => $montoEfectivo,
                        'monto_transferencia' => $montoTransferencia,
                    ]);

                    Log::info('✅ [EgresosController::store] Detalle creado', [
                        'detalle_id' => $detalleEgreso->id,
                        'concepto' => $detalle['concepto'],
                        'subtotal' => $totalPago,
                    ]);

                    // Crear movimientos en caja si hay caja abierta
                    // Un movimiento por cada tipo de pago (efectivo y/o transferencia)
                    // Registra tipo_pago_id para rastreo correcto del método de pago
                    if ($cajaAbierta) {
                        // Movimiento EFECTIVO
                        if ($montoEfectivo > 0 && $tipoPagoEfectivoId) {
                            MovimientoCaja::create([
                                'caja_id' => $cajaAbierta->caja_id,
                                'user_id' => Auth::id(),
                                'apertura_caja_id' => $cajaAbierta->id,
                                'fecha' => now(),
                                'monto' => -$montoEfectivo, // Negativo para indicar SALIDA
                                'observaciones' => "Detalle: {$detalle['concepto']} (Egreso #{$egreso->numero})",
                                'numero_documento' => $egreso->numero,
                                'tipo_operacion_id' => $detalle['tipo_operacion_caja_id'],
                                'tipo_pago_id' => $tipoPagoEfectivoId,
                                'egreso_id' => $egreso->id,
                            ]);

                            Log::info('✅ [EgresosController::store] Movimiento EFECTIVO creado', [
                                'concepto' => $detalle['concepto'],
                                'monto' => -$montoEfectivo,
                                'tipo_operacion_id' => $detalle['tipo_operacion_caja_id'],
                                'tipo_pago_id' => $tipoPagoEfectivoId,
                                'tipo_pago' => 'EFECTIVO',
                            ]);
                        }

                        // Movimiento TRANSFERENCIA/QR
                        if ($montoTransferencia > 0 && $tipoPagoTransferenciaId) {
                            MovimientoCaja::create([
                                'caja_id' => $cajaAbierta->caja_id,
                                'user_id' => Auth::id(),
                                'apertura_caja_id' => $cajaAbierta->id,
                                'fecha' => now(),
                                'monto' => -$montoTransferencia, // Negativo para indicar SALIDA
                                'observaciones' => "Detalle: {$detalle['concepto']} (Egreso #{$egreso->numero})",
                                'numero_documento' => $egreso->numero,
                                'tipo_operacion_id' => $detalle['tipo_operacion_caja_id'],
                                'tipo_pago_id' => $tipoPagoTransferenciaId,
                                'egreso_id' => $egreso->id,
                            ]);

                            Log::info('✅ [EgresosController::store] Movimiento TRANSFERENCIA creado', [
                                'concepto' => $detalle['concepto'],
                                'monto' => -$montoTransferencia,
                                'tipo_operacion_id' => $detalle['tipo_operacion_caja_id'],
                                'tipo_pago_id' => $tipoPagoTransferenciaId,
                                'tipo_pago' => 'TRANSFERENCIA',
                            ]);
                        }
                    }
                }

                if (!$cajaAbierta) {
                    Log::warning('⚠️ [EgresosController::store] No hay caja abierta para registrar movimientos', [
                        'user_id' => Auth::id(),
                        'egreso_id' => $egreso->id,
                    ]);
                }

                return $egreso;
            });

            Log::info('🎉 [EgresosController::store] Egreso con detalles granulares creado exitosamente', [
                'egreso_id' => $egreso->id,
                'total' => $egreso->total,
                'cantidad_detalles' => count($validated['detalles']),
            ]);

            return response()->json([
                'success' => true,
                'message' => 'Egreso registrado exitosamente',
                'egreso_id' => $egreso->id,
                'numero' => $egreso->numero,
                'total' => $egreso->total,
            ], 201);
        } catch (SaldoInsuficienteException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
                'saldo_caja' => $e->saldo,
            ], 422);
        } catch (\Illuminate\Validation\ValidationException $e) {
            Log::warning('❌ [EgresosController::store] Validación fallida', [
                'errors' => $e->errors(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Validación fallida',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error('❌ [EgresosController::store] Error al crear egreso', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al guardar el egreso: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Mostrar un egreso
     */
    public function show(Egreso $egreso): JsonResponse
    {
        $egreso->load([
            'tipoOperacion',
            'estadoDocumento',
            'usuario',
            'detalles.tipoOperacion',
            'detallesPago.tipoPago'
        ]);

        return response()->json([
            'success' => true,
            'data' => $egreso,
        ]);
    }

    /**
     * Anular un egreso
     */
    public function anular(Egreso $egreso): JsonResponse
    {
        try {
            if ($egreso->estadoDocumento->codigo === 'ANULADO') {
                return response()->json([
                    'success' => false,
                    'message' => 'El egreso ya está anulado',
                ], 422);
            }

            $estadoAnulado = EstadoDocumento::where('codigo', 'ANULADO')->first();

            DB::transaction(function () use ($egreso, $estadoAnulado) {
                // Contar movimientos antes de eliminar
                $movimientosCount = MovimientoCaja::where('egreso_id', $egreso->id)->count();

                // Actualizar estado
                $egreso->update([
                    'estado_documento_id' => $estadoAnulado->id,
                    'estado_pago' => 'PENDIENTE',
                    'monto_pagado' => 0,
                    'monto_pendiente' => $egreso->total,
                ]);

                // Eliminar movimientos de caja asociados (pueden ser múltiples por detalle si hay efectivo+transferencia)
                MovimientoCaja::where('egreso_id', $egreso->id)->delete();

                Log::info('🧹 [EgresosController::anular] Egreso anulado - Movimientos de caja eliminados', [
                    'egreso_id' => $egreso->id,
                    'numero' => $egreso->numero,
                    'movimientos_eliminados' => $movimientosCount,
                ]);
            });

            return response()->json([
                'success' => true,
                'message' => 'Egreso anulado exitosamente',
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [EgresosController::anular] Error al anular', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al anular el egreso: ' . $e->getMessage(),
            ], 500);
        }
    }
}
