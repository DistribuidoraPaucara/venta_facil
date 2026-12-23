<?php

namespace App\Services\Stock;

use App\Models\StockProducto;
use App\Models\MovimientoInventario;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use Exception;

/**
 * Servicio de movimiento de stock - ORQUESTACIÓN CENTRAL
 *
 * Este es el ÚNICO lugar donde se modifica stock_productos
 * Garantiza que:
 * 1. Movimientos y stock se actualizan ATÓMICAMENTE (Transacción)
 * 2. Se previenen race conditions (lockForUpdate)
 * 3. Se validan todas las reglas antes de ejecutar
 * 4. Se registra auditoría completa
 */
class MovimientoStockService
{
    public function __construct(
        private StockValidationService $validacion
    ) {}

    /**
     * Registrar movimiento Y actualizar stock (ATÓMICO)
     *
     * Este método SIEMPRE actualiza stock_productos cuando registra un MovimientoInventario
     * Las dos operaciones son inseparables para mantener consistencia
     *
     * @param int $stockProductoId
     * @param float $cantidad Positivo: suma, Negativo: resta (soporta decimales para conversiones)
     * @param string $tipo Tipo de movimiento (PROFORMA, VENTA_DIRECTA, etc)
     * @param string $referencia_tipo Qué originó el movimiento (proforma, venta, etc)
     * @param int $referencia_id ID de la proforma, venta, etc
     * @param array $metadataAdicional Datos adicionales para auditoría
     * @throws InvalidArgumentException Si no hay suficiente stock
     * @throws Exception Si hay inconsistencia en datos
     */
    public function registrarMovimientoYActualizar(
        int $stockProductoId,
        float $cantidad,
        string $tipo,
        string $referencia_tipo,
        int $referencia_id,
        array $metadataAdicional = [],
        ?string $numeroDocumento = null,  // ✅ NUEVO (2026-06-09): Número del documento para auditoría
        // Venta sin stock (empresas.permite_vender_sin_stock): la salida puede dejar total/disponible en negativo
        bool $permitirNegativo = false
    ): MovimientoInventario {
        try {
            return DB::transaction(function () use (
                $stockProductoId,
                $cantidad,
                $tipo,
                $referencia_tipo,
                $referencia_id,
                $metadataAdicional,
                $numeroDocumento,
                $permitirNegativo
            ) {
                // 1️⃣ Obtener stock actual CON LOCK (evita race conditions)
                $stock = StockProducto::lockForUpdate()->find($stockProductoId);

                if (!$stock) {
                    throw new Exception("Stock no encontrado: {$stockProductoId}");
                }

                // ✅ NUEVO (2026-08-23): Debug para verificar valores exactos después de lock
                Log::debug('🔒 Stock obtenido con lock', [
                    'stock_id' => $stock->id,
                    'cantidad' => (float) $stock->cantidad,
                    'cantidad_disponible' => (float) $stock->cantidad_disponible,
                    'cantidad_reservada' => (float) $stock->cantidad_reservada,
                    'suma' => (float) $stock->cantidad_disponible + (float) $stock->cantidad_reservada,
                    'invariante_valido' => $stock->validarInvariante(),
                ]);

                // 2️⃣ Validar que la operación es posible ANTES de ejecutar
                // (en una venta sin stock permitida no se exige que alcance)
                if (! ($permitirNegativo && $tipo === MovimientoInventario::TIPO_SALIDA_VENTA)) {
                    $this->validacion->validarOperacionPosible($stock, $cantidad, $tipo);
                }

                // 3️⃣ Guardar estado ANTERIOR (para auditoría)
                $cantidadAnterior = (float)$stock->cantidad;
                $reservadaAnterior = (float)$stock->cantidad_reservada;
                $disponibleAnterior = (float)$stock->cantidad_disponible;

                // ✅ NUEVO (2026-06-28): Capturar TOTALES del producto ANTES (centralizado)
                $totalesAntes = $this->capturarTotalesDelProducto($stock->producto_id, $stock->almacen_id);

                // 4️⃣ Calcular nuevo estado según TIPO DE TRANSACCIÓN
                $nuevoTotal = $cantidadAnterior;
                $nuevaReservada = $reservadaAnterior;
                $nuevaDisponible = $disponibleAnterior;

                // ⚠️ LÓGICA POR TIPO (AQUÍ ESTÁ EL CORE)
                match ($tipo) {
                    MovimientoInventario::TIPO_RESERVA_PROFORMA => $this->aplicarReservaProforma(
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    MovimientoInventario::TIPO_LIBERACION_RESERVA => $this->aplicarLiberacionReserva(
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    MovimientoInventario::TIPO_SALIDA_VENTA => $this->aplicarVentaDirecta(
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    MovimientoInventario::TIPO_SALIDA_AJUSTE => $this->aplicarAjusteMasivoSalida(  // ✅ NUEVO (2026-08-19): Ajuste negativo masivo
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    MovimientoInventario::TIPO_SALIDA_PRODUCCION => $this->aplicarAjusteMasivoSalida(  // ✅ NUEVO (2026-08-22): Consumo de ingredientes en producción
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    MovimientoInventario::TIPO_CONSUMO_RESERVA => $this->aplicarVentaConsumo(
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    // ✅ NUEVO: Comidas - Solo seguimiento, NO descuentan stock
                    MovimientoInventario::TIPO_SALIDA_COMIDA,
                    MovimientoInventario::TIPO_SALIDA_COMIDA_SIN_STOCK => $this->aplicarSeguimientoComida(
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    // ✅ ENTRADAS: Aumentan el stock total
                    MovimientoInventario::TIPO_ENTRADA_AJUSTE,
                    MovimientoInventario::TIPO_ENTRADA_COMPRA,
                    MovimientoInventario::TIPO_ENTRADA_DEVOLUCION,
                    MovimientoInventario::TIPO_AJUSTE_MASIVO => $this->aplicarEntrada(  // ✅ NUEVO (2026-08-07): Ajuste masivo
                        $cantidad,
                        $nuevoTotal,
                        $nuevaReservada,
                        $nuevaDisponible
                    ),

                    default => throw new Exception("Tipo de movimiento desconocido: {$tipo}"),
                };

                // ✅ DEBUG (2026-08-23): Ver valores calculados DESPUÉS del match
                Log::debug('📍 [DEBUG] Valores después de aplicarLógica', [
                    'tipo' => $tipo,
                    'cantidad_movimiento' => $cantidad,
                    'nuevoTotal' => $nuevoTotal,
                    'nuevaReservada' => $nuevaReservada,
                    'nuevaDisponible' => $nuevaDisponible,
                    'suma_calc' => $nuevaReservada + $nuevaDisponible,
                    'invariante_deberia_ser_valido' => abs(($nuevaReservada + $nuevaDisponible) - $nuevoTotal) <= 0.01,
                ]);

                // 5️⃣ VALIDAR ANTES y DESPUÉS para asegurar integridad en ambos estados
                // ✅ NUEVO (2026-06-09): Validar estado anterior también
                // El estado anterior puede ser negativo si antes hubo una venta sin stock: es un hecho, no se rechaza
                $this->validacion->validarStock((object) [
                    'id' => $stock->id,
                    'cantidad' => $cantidadAnterior,
                    'cantidad_reservada' => $reservadaAnterior,
                    'cantidad_disponible' => $disponibleAnterior,
                ], permitirNegativo: true);

                // Validar estado posterior: negativo solo en venta sin stock permitida, o en una entrada que
                // parte de un stock negativo (ej. compra de 2 sobre -5 → -3; sigue negativo pero mejora)
                $this->validacion->validarStock((object) [
                    'id' => $stock->id,
                    'cantidad' => $nuevoTotal,
                    'cantidad_reservada' => $nuevaReservada,
                    'cantidad_disponible' => $nuevaDisponible,
                ], permitirNegativo: $permitirNegativo || $cantidad >= 0);

                // 6️⃣ ACTUALIZAR stock_productos
                // El hook saving de StockProducto solo conoce el permiso de la empresa: le pasamos el de esta salida
                $stock->permitirNegativo = $permitirNegativo && $tipo === MovimientoInventario::TIPO_SALIDA_VENTA;
                $stock->update([
                    'cantidad' => $nuevoTotal,
                    'cantidad_reservada' => $nuevaReservada,
                    'cantidad_disponible' => $nuevaDisponible,
                ]);

                // ✅ NUEVO (2026-06-09): Verificar que los valores se actualizaron correctamente
                // Re-leer desde BD para confirmar que la actualización fue exitosa
                $stockActualizado = StockProducto::findOrFail($stockProductoId);

                // ✅ NUEVO (2026-06-28): Capturar TOTALES del producto DESPUÉS (centralizado)
                $totalesDespues = $this->capturarTotalesDelProducto($stock->producto_id, $stock->almacen_id);

                // Verificar con tolerancia para permitir pequeñas diferencias de punto flotante
                $tolerancia = 0.01;
                if (
                    abs((float) $stockActualizado->cantidad - $nuevoTotal) > $tolerancia ||
                    abs((float) $stockActualizado->cantidad_reservada - $nuevaReservada) > $tolerancia ||
                    abs((float) $stockActualizado->cantidad_disponible - $nuevaDisponible) > $tolerancia
                ) {
                    throw new Exception(
                        "❌ INCONSISTENCIA CRÍTICA: Valores calculados NO coinciden con BD después de actualizar. " .
                        "Esperado: total={$nuevoTotal}, res={$nuevaReservada}, disp={$nuevaDisponible}. " .
                        "Obtenido: total={$stockActualizado->cantidad}, res={$stockActualizado->cantidad_reservada}, disp={$stockActualizado->cantidad_disponible}"
                    );
                }

                Log::info("✅ Stock actualizado y VERIFICADO", [
                    'stock_id' => $stock->id,
                    'tipo' => $tipo,
                    'antes' => [
                        'total' => $cantidadAnterior,
                        'reservada' => $reservadaAnterior,
                        'disponible' => $disponibleAnterior,
                    ],
                    'después' => [
                        'total' => $nuevoTotal,
                        'reservada' => $nuevaReservada,
                        'disponible' => $nuevaDisponible,
                    ],
                    'verificacion' => [
                        'total_coincide' => (int) $stockActualizado->cantidad === $nuevoTotal,
                        'reservada_coincide' => (int) $stockActualizado->cantidad_reservada === $nuevaReservada,
                        'disponible_coincide' => (int) $stockActualizado->cantidad_disponible === $nuevaDisponible,
                    ],
                    'cambio' => $cantidad,
                ]);

                // 7️⃣ REGISTRAR movimiento con estados ANTES y DESPUÉS

                // ✅ NUEVO (2026-06-09): Validar que los datos ANTES cumplan la invariante
                // Verificar: cantidad_anterior = disponible_anterior + reservada_anterior
                if ($cantidadAnterior !== ($disponibleAnterior + $reservadaAnterior)) {
                    throw new Exception(
                        "❌ INCONSISTENCIA EN DATOS ANTERIORES: " .
                        "cantidad_anterior({$cantidadAnterior}) ≠ disponible_anterior({$disponibleAnterior}) + reservada_anterior({$reservadaAnterior})"
                    );
                }

                // ✅ NUEVO (2026-06-09): Validar que los datos DESPUÉS cumplan la invariante
                // Verificar: cantidad_posterior = disponible_posterior + reservada_posterior
                if ($nuevoTotal !== ($nuevaDisponible + $nuevaReservada)) {
                    throw new Exception(
                        "❌ INCONSISTENCIA EN DATOS POSTERIORES: " .
                        "cantidad_posterior({$nuevoTotal}) ≠ disponible_posterior({$nuevaDisponible}) + reservada_posterior({$nuevaReservada})"
                    );
                }

                // ✅ NUEVO (2026-06-09): Construir observación descriptiva
                $observacion = $this->construirObservacion(
                    $tipo,
                    $referencia_tipo,
                    $referencia_id,
                    $cantidad,
                    $cantidadAnterior,
                    $nuevoTotal,
                    $reservadaAnterior,
                    $nuevaReservada,
                    $metadataAdicional
                );

                // ✅ NUEVO (2026-08-22): Para salidas, guardar cantidad como negativa en BD
                $cantidadAGuardar = $this->debeSerNegativa($tipo) ? -abs($cantidad) : abs($cantidad);

                // ✅ CRÍTICO (2026-09-04): El constraint chk_suma_anterior verifica:
                //   cantidad_total_anterior = cantidad_disponible_anterior + cantidad_reservada_anterior
                // Por eso cantidad_total_* DEBE ser del LOTE ESPECÍFICO, no del PRODUCTO TOTAL
                // Los totales del PRODUCTO van en disponible_total_* / reservada_total_*

                $movimiento = MovimientoInventario::create([
                    'stock_producto_id' => $stockProductoId,
                    'cantidad' => $cantidadAGuardar,
                    // ✅ LOTE ESPECÍFICO (valores del lote individual)
                    'cantidad_anterior' => $cantidadAnterior,
                    'cantidad_posterior' => $nuevoTotal,
                    'cantidad_disponible_anterior' => $disponibleAnterior,
                    'cantidad_disponible_posterior' => $nuevaDisponible,
                    'cantidad_reservada_anterior' => $reservadaAnterior,
                    'cantidad_reservada_posterior' => $nuevaReservada,
                    // ✅ CRÍTICO: cantidad_total_* DEBE SATISFACER EL CONSTRAINT
                    //   = disponible_anterior + reservada_anterior (del MISMO lote)
                    'cantidad_total_anterior' => $disponibleAnterior + $reservadaAnterior,
                    'cantidad_total_posterior' => $nuevaDisponible + $nuevaReservada,
                    // ✅ NUEVO (2026-06-28): TOTALES de TODOS los lotes (para auditoría futura)
                    'disponible_total_anterior' => $totalesAntes['disponible_total'],
                    'disponible_total_posterior' => $totalesDespues['disponible_total'],
                    'reservada_total_anterior' => $totalesAntes['reservada_total'],
                    'reservada_total_posterior' => $totalesDespues['reservada_total'],
                    // ✅ Metadatos de auditoría
                    'tipo' => $tipo,
                    'numero_documento' => $numeroDocumento,
                    'referencia_tipo' => $referencia_tipo,
                    'referencia_id' => $referencia_id,
                    'user_id' => Auth::id(),
                    'observacion' => $observacion,
                    'metadata' => !empty($metadataAdicional) ? json_encode($metadataAdicional) : null,
                ]);

                Log::info("✅ Movimiento registrado", [
                    'stock_id' => $stockProductoId,
                    'tipo' => $tipo,
                    'referencia' => "{$referencia_tipo}:{$referencia_id}",
                    'cantidad' => $cantidad,
                ]);

                return $movimiento;
            });

        } catch (InvalidArgumentException $e) {
            Log::warning("⚠️ Validación rechazada", [
                'stock_id' => $stockProductoId,
                'tipo' => $tipo,
                'error' => $e->getMessage(),
            ]);
            throw $e;

        } catch (Exception $e) {
            Log::error("❌ Error registrando movimiento", [
                'stock_id' => $stockProductoId,
                'tipo' => $tipo,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            throw $e;
        }
    }

    /**
     * ✅ NUEVO (2026-06-28): Capturar TOTALES de todos los lotes (centralizado)
     *
     * Este método calcula la suma de cantidad, disponible y reservada de TODOS los lotes
     * del producto en el almacén. Se usa antes y después de cada operación.
     *
     * @param int $productoId ID del producto
     * @param int $almacenId ID del almacén
     * @return array [
     *   'cantidad_total' => float,
     *   'disponible_total' => float,
     *   'reservada_total' => float,
     * ]
     */
    public function capturarTotalesDelProducto(int $productoId, int $almacenId): array
    {
        try {
            // ✅ NUEVO (2026-06-28): Usar raw query con SUM para obtener totales de TODOS los lotes
            $totales = DB::table('stock_productos')
                ->where('producto_id', $productoId)
                ->where('almacen_id', $almacenId)
                ->where('deleted_at', null)
                ->selectRaw('
                    SUM(CAST(cantidad AS DECIMAL(15,6))) as cantidad_total,
                    SUM(CAST(cantidad_disponible AS DECIMAL(15,6))) as disponible_total,
                    SUM(CAST(cantidad_reservada AS DECIMAL(15,6))) as reservada_total
                ')
                ->first();

            // Log detallado para debugging
            Log::debug('📊 [capturarTotalesDelProducto] Totales capturados', [
                'producto_id' => $productoId,
                'almacen_id' => $almacenId,
                'totales_objeto' => $totales,
                'cantidad_total' => $totales?->cantidad_total,
                'disponible_total' => $totales?->disponible_total,
                'reservada_total' => $totales?->reservada_total,
                'stock_count' => StockProducto::where('producto_id', $productoId)
                    ->where('almacen_id', $almacenId)
                    ->count(),
            ]);

            return [
                'cantidad_total' => (float) ($totales?->cantidad_total ?? 0),
                'disponible_total' => (float) ($totales?->disponible_total ?? 0),
                'reservada_total' => (float) ($totales?->reservada_total ?? 0),
            ];
        } catch (\Exception $e) {
            Log::error('❌ Error capturando totales del producto', [
                'producto_id' => $productoId,
                'almacen_id' => $almacenId,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return [
                'cantidad_total' => 0,
                'disponible_total' => 0,
                'reservada_total' => 0,
            ];
        }
    }

    /**
     * Validar si hay suficiente stock para una operación
     *
     * @param int $stockProductoId
     * @param int $cantidad Cantidad a mover
     * @param string $tipo Tipo de movimiento
     * @return bool
     */
    public function validarDisponibilidad(
        int $stockProductoId,
        int $cantidad,
        string $tipo
    ): bool {
        $stock = StockProducto::find($stockProductoId);

        if (!$stock) {
            return false;
        }

        try {
            $this->validacion->validarOperacionPosible($stock, $cantidad, $tipo);
            return true;
        } catch (InvalidArgumentException) {
            return false;
        }
    }

    /**
     * Obtener estado actual del stock
     *
     * @param int $stockProductoId
     * @return array|null
     */
    public function obtenerEstadoActual(int $stockProductoId): ?array
    {
        $stock = StockProducto::find($stockProductoId);

        if (!$stock) {
            return null;
        }

        return [
            'id' => $stock->id,
            'producto_id' => $stock->producto_id,
            'almacen_id' => $stock->almacen_id,
            'cantidad_total' => $stock->cantidad,
            'cantidad_reservada' => $stock->cantidad_reservada,
            'cantidad_disponible' => $stock->cantidad_disponible,
            'suma_check' => ($stock->cantidad_reservada + $stock->cantidad_disponible) === (int)$stock->cantidad,
        ];
    }

    /**
     * Obtener historial de movimientos de un stock
     *
     * @param int $stockProductoId
     * @param int $limit
     * @return mixed
     */
    public function obtenerHistorial(int $stockProductoId, int $limit = 50)
    {
        return MovimientoInventario::where('stock_producto_id', $stockProductoId)
            ->orderBy('created_at', 'desc')
            ->limit($limit)
            ->get();
    }

    // ==================== MÉTODOS PRIVADOS DE LÓGICA ====================

    /**
     * Aplicar lógica de Reserva para Proforma
     * Reduce disponible, aumenta reservada (total no cambia)
     */
    private function aplicarReservaProforma(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        $cantidadAReservar = abs($cantidad);
        $nuevaReservada += $cantidadAReservar;
        $nuevaDisponible -= $cantidadAReservar;
        // Total NO cambia
    }

    /**
     * Aplicar lógica de Liberación de Reserva
     * Aumenta disponible, reduce reservada (total no cambia)
     */
    private function aplicarLiberacionReserva(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        $cantidadALiberar = abs($cantidad);
        $nuevaReservada -= $cantidadALiberar;
        $nuevaDisponible += $cantidadALiberar;
        // Total NO cambia
    }

    /**
     * Aplicar lógica de Venta Directa
     * Reduce total y disponible (reservado no cambia)
     */
    private function aplicarVentaDirecta(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        $cantidadAVender = abs($cantidad);
        $nuevoTotal -= $cantidadAVender;
        $nuevaDisponible -= $cantidadAVender;
        // Reservado NO cambia
    }

    /**
     * Aplicar lógica de Venta por Consumo
     * Reduce total y reservado (disponible no cambia)
     */
    private function aplicarVentaConsumo(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        $cantidadAConsumir = abs($cantidad);
        $nuevoTotal -= $cantidadAConsumir;
        $nuevaReservada -= $cantidadAConsumir;
        // Disponible NO cambia
    }

    /**
     * ✅ NUEVO (2026-06-09): Aplicar lógica de Entrada (Compra/Ajuste/Devolución)
     * Aumenta total y disponible (reservado no cambia)
     */
    private function aplicarEntrada(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        $cantidadAEntrar = abs($cantidad);
        $nuevoTotal += $cantidadAEntrar;
        $nuevaDisponible += $cantidadAEntrar;
        // Reservado NO cambia
    }

    /**
     * ✅ NUEVO (2026-08-19): Aplicar ajuste masivo (salida)
     * Resta del total (puede afectar disponible Y/O reservado)
     */
    private function aplicarAjusteMasivoSalida(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        $cantidadARestar = abs($cantidad);
        $nuevoTotal -= $cantidadARestar;

        // Si hay reservado, reduce también
        if ($nuevaReservada > 0) {
            $cantidadDelReservado = min($nuevaReservada, $cantidadARestar);
            $nuevaReservada -= $cantidadDelReservado;
            $cantidadARestar -= $cantidadDelReservado;
        }

        // El resto viene del disponible
        if ($cantidadARestar > 0) {
            $nuevaDisponible -= $cantidadARestar;
        }
    }

    /**
     * ✅ NUEVO (2026-06-09): Construir observación descriptiva para el movimiento
     * Genera un JSON con información clara sobre qué ocurrió
     */
    private function construirObservacion(
        string $tipo,
        string $referencia_tipo,
        int $referencia_id,
        float $cantidad,
        float $cantidadAnterior,
        float $cantidadPosterior,
        float $reservadaAnterior,
        float $reservadaPosterior,
        array $metadataAdicional = []
    ): string {
        $observacion = [
            'evento' => $this->obtenerDescripcionTipo($tipo),
            'tipo_movimiento' => $tipo,
            'referencia_tipo' => $referencia_tipo,
            'referencia_id' => $referencia_id,
            'cantidad_cambio' => $cantidad,
            'totales' => [
                'cantidad_anterior' => $cantidadAnterior,
                'cantidad_posterior' => $cantidadPosterior,
                'reservada_anterior' => $reservadaAnterior,
                'reservada_posterior' => $reservadaPosterior,
            ],
            'timestamp' => now()->toIso8601String(),
        ];

        // Agregar metadatos personalizados
        if (!empty($metadataAdicional)) {
            $observacion['metadata'] = $metadataAdicional;
        }

        return json_encode($observacion, JSON_UNESCAPED_UNICODE);
    }

    /**
     * ✅ NUEVO: Aplicar seguimiento de comida - NO modifica stock
     * Solo registra auditoría sin cambiar cantidades
     */
    private function aplicarSeguimientoComida(
        float $cantidad,
        float &$nuevoTotal,
        float &$nuevaReservada,
        float &$nuevaDisponible
    ): void {
        // ✅ NO hacer nada: mantener valores anteriores
        // La cantidad se registra en metadatos para auditoría
        // pero no modifica stock_productos
    }

    /**
     * ✅ NUEVO (2026-06-09): Obtener descripción legible del tipo de movimiento
     */
    private function obtenerDescripcionTipo(string $tipo): string
    {
        return match ($tipo) {
            MovimientoInventario::TIPO_RESERVA_PROFORMA => 'Reserva de proforma',
            MovimientoInventario::TIPO_LIBERACION_RESERVA => 'Liberación de reserva',
            MovimientoInventario::TIPO_SALIDA_VENTA => 'Venta directa (sin proforma)',
            MovimientoInventario::TIPO_CONSUMO_RESERVA => 'Consumo de reserva (conversión a venta)',
            MovimientoInventario::TIPO_SALIDA_COMIDA => 'Venta de comida (sin descuento de stock)',
            MovimientoInventario::TIPO_SALIDA_COMIDA_SIN_STOCK => 'Venta de comida sin stock disponible',
            MovimientoInventario::TIPO_AJUSTE_MASIVO => 'Ajuste masivo de stock (carga CSV)', // ✅ NUEVO (2026-08-07)
            default => $tipo,
        };
    }

    /**
     * ✅ NUEVO (2026-08-22): Determinar si un tipo de movimiento debe guardarse como negativo
     * Las salidas (SALIDA_VENTA, SALIDA_AJUSTE, SALIDA_PRODUCCION) se guardan como negativas
     * para que sea intuitivo ver -1.6 = salida en lugar de +1.6 = salida
     */
    private function debeSerNegativa(string $tipo): bool
    {
        return in_array($tipo, [
            MovimientoInventario::TIPO_SALIDA_VENTA,
            MovimientoInventario::TIPO_SALIDA_AJUSTE,
            MovimientoInventario::TIPO_SALIDA_PRODUCCION,
            MovimientoInventario::TIPO_SALIDA_COMIDA,
            MovimientoInventario::TIPO_SALIDA_COMIDA_SIN_STOCK,
            MovimientoInventario::TIPO_LIBERACION_RESERVA,  // Es una "salida" de reserva
        ]);
    }
}
