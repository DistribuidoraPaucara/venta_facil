<?php

namespace App\Services\Stock;

use App\Models\StockProducto;
use App\Models\MovimientoInventario;
use InvalidArgumentException;

/**
 * Servicio de validación de reglas de stock
 *
 * Valida que los datos cumplan con:
 * 1. Nunca valores negativos en cantidad, cantidad_reservada, cantidad_disponible
 * 2. Consistencia: cantidad = cantidad_disponible + cantidad_reservada
 * 3. Movimientos nunca tienen 0 en cantidad_anterior o cantidad_posterior
 */
class StockValidationService
{
    /**
     * Validar que un stock_producto cumpla todas las reglas
     *
     * @param StockProducto|object $stock
     * @throws InvalidArgumentException
     */
    public function validarStock($stock, bool $permitirNegativo = false): void
    {
        // Regla 1️⃣: Nunca valores negativos (total y disponible pueden serlo en una venta sin stock permitida
        // por la empresa; el reservado nunca)
        $this->validarNoNegativos($stock, $permitirNegativo);

        // Regla 2️⃣: Suma consistente
        $this->validarConsistencia($stock);
    }

    /**
     * Validar que un movimiento sea válido antes de crearlo
     *
     * @param array $datos Datos del movimiento
     * @throws InvalidArgumentException
     */
    public function validarMovimiento(array $datos): void
    {
        $anterior = $datos['cantidad_anterior'] ?? null;
        $posterior = $datos['cantidad_posterior'] ?? null;
        $cantidad = $datos['cantidad'] ?? null;

        // Regla 3️⃣: Nunca 0 o null en anterior/posterior
        if ($anterior === 0 || $anterior === null) {
            throw new InvalidArgumentException(
                "❌ cantidad_anterior no puede ser 0 o null. Recibido: {$anterior}"
            );
        }

        if ($posterior === 0 || $posterior === null) {
            throw new InvalidArgumentException(
                "❌ cantidad_posterior no puede ser 0 o null. Recibido: {$posterior}"
            );
        }

        // cantidad SÍ puede ser 0 pero probablemente es un error
        if ($cantidad === 0) {
            throw new InvalidArgumentException(
                "⚠️ cantidad es 0 - no hay cambio real en el inventario. ¿Esto es intencional?"
            );
        }
    }

    /**
     * Validar que una transacción es posible antes de ejecutarla
     *
     * @param StockProducto $stock
     * @param float $cantidad Cantidad a mover (positivo o negativo)
     * @param string $tipo Tipo de movimiento
     * @throws InvalidArgumentException
     */
    public function validarOperacionPosible(StockProducto $stock, float $cantidad, string $tipo): void
    {
        match ($tipo) {
            // Salidas: Validar disponibilidad
            MovimientoInventario::TIPO_RESERVA_PROFORMA => $this->validarProforma($stock, $cantidad),
            MovimientoInventario::TIPO_LIBERACION_RESERVA => $this->validarLiberacion($stock, $cantidad),
            MovimientoInventario::TIPO_SALIDA_VENTA => $this->validarVentaDirecta($stock, $cantidad),
            MovimientoInventario::TIPO_SALIDA_AJUSTE => $this->validarAjusteMasivo($stock, $cantidad),  // ✅ NUEVO (2026-08-19): Ajuste negativo masivo
            MovimientoInventario::TIPO_SALIDA_PRODUCCION => $this->validarAjusteMasivo($stock, $cantidad),  // ✅ NUEVO (2026-08-22): Consumo de ingredientes en producción
            MovimientoInventario::TIPO_CONSUMO_RESERVA => $this->validarVentaConsumo($stock, $cantidad),
            // ✅ NUEVO: Comidas - Seguimiento sin descuento de stock
            MovimientoInventario::TIPO_SALIDA_COMIDA => null, // Comida: solo seguimiento, no valida stock
            MovimientoInventario::TIPO_SALIDA_COMIDA_SIN_STOCK => null, // Comida sin stock: solo seguimiento, no valida stock
            // Entradas: No necesitan validación especial (aumentan stock)
            MovimientoInventario::TIPO_ENTRADA_AJUSTE,
            MovimientoInventario::TIPO_ENTRADA_COMPRA,
            MovimientoInventario::TIPO_ENTRADA_DEVOLUCION,
            MovimientoInventario::TIPO_AJUSTE_MASIVO => null,  // ✅ Las entradas siempre son válidas, no requieren validación. AJUSTE_MASIVO: entrada desde carga CSV
            default => throw new InvalidArgumentException("Tipo de movimiento desconocido: {$tipo}"),
        };
    }

    /**
     * Validar que no hay valores negativos
     */
    private function validarNoNegativos($stock, bool $permitirNegativo = false): void
    {
        if ($stock->cantidad_reservada < 0) {
            throw new InvalidArgumentException(
                "❌ cantidad_reservada no puede ser negativa. Stock: {$stock->id}, Reservada: {$stock->cantidad_reservada}"
            );
        }

        if ($permitirNegativo) {
            return;
        }

        if ($stock->cantidad < 0) {
            throw new InvalidArgumentException(
                "❌ cantidad no puede ser negativa. Stock: {$stock->id}, Cantidad: {$stock->cantidad}"
            );
        }

        if ($stock->cantidad_disponible < 0) {
            throw new InvalidArgumentException(
                "❌ cantidad_disponible no puede ser negativa. Stock: {$stock->id}, Disponible: {$stock->cantidad_disponible}"
            );
        }
    }

    /**
     * Validar que la suma es consistente (permite pequeñas diferencias de punto flotante)
     */
    private function validarConsistencia($stock): void
    {
        $suma = $stock->cantidad_reservada + $stock->cantidad_disponible;
        $diferencia = abs($suma - $stock->cantidad);

        // Permitir pequeñas diferencias por redondeo de punto flotante (tolerancia: 0.01)
        if ($diferencia > 0.01) {
            throw new InvalidArgumentException(
                "❌ Stock inconsistente. " .
                "Stock ID: {$stock->id}, " .
                "Total: {$stock->cantidad}, " .
                "Reservado: {$stock->cantidad_reservada}, " .
                "Disponible: {$stock->cantidad_disponible}, " .
                "Suma (Res+Disp): {$suma}. " .
                "Se esperaba que Total = Reservado + Disponible"
            );
        }
    }

    /**
     * Validar que hay suficiente disponible para reservar (Proforma)
     */
    private function validarProforma(StockProducto $stock, float $cantidad): void
    {
        $cantidadAReservar = abs($cantidad);

        if ($stock->cantidad_disponible < $cantidadAReservar) {
            throw new InvalidArgumentException(
                "❌ No hay suficiente disponible para reservar. " .
                "Stock: {$stock->id}, " .
                "Disponible: {$stock->cantidad_disponible}, " .
                "Solicitado para reservar: {$cantidadAReservar}"
            );
        }
    }

    /**
     * Validar que hay suficiente reservado para liberar
     */
    private function validarLiberacion(StockProducto $stock, float $cantidad): void
    {
        $cantidadALiberar = abs($cantidad);

        if ($stock->cantidad_reservada < $cantidadALiberar) {
            throw new InvalidArgumentException(
                "❌ No hay suficiente reservado para liberar. " .
                "Stock: {$stock->id}, " .
                "Reservado: {$stock->cantidad_reservada}, " .
                "Solicitado para liberar: {$cantidadALiberar}"
            );
        }
    }

    /**
     * Validar que hay suficiente total para venta directa
     */
    private function validarVentaDirecta(StockProducto $stock, float $cantidad): void
    {
        $cantidadAVender = abs($cantidad);

        if ($stock->cantidad < $cantidadAVender) {
            throw new InvalidArgumentException(
                "❌ No hay suficiente stock total para venta directa. " .
                "Stock: {$stock->id}, " .
                "Total: {$stock->cantidad}, " .
                "Solicitado para vender: {$cantidadAVender}"
            );
        }
    }

    /**
     * ✅ NUEVO (2026-08-19): Validar ajuste masivo (salida)
     * Solo valida que el total sea suficiente, permite afectar reservado
     */
    private function validarAjusteMasivo(StockProducto $stock, float $cantidad): void
    {
        $cantidadARestar = abs($cantidad);

        if ($stock->cantidad < $cantidadARestar) {
            throw new InvalidArgumentException(
                "❌ No hay suficiente stock total para ajuste masivo. " .
                "Stock: {$stock->id}, " .
                "Total: {$stock->cantidad}, " .
                "Solicitado para restar: {$cantidadARestar}"
            );
        }
    }

    /**
     * Validar que hay suficiente reservado para consumo
     */
    private function validarVentaConsumo(StockProducto $stock, float $cantidad): void
    {
        $cantidadAConsumir = abs($cantidad);

        if ($stock->cantidad_reservada < $cantidadAConsumir) {
            throw new InvalidArgumentException(
                "❌ No hay suficiente reservado para consumo. " .
                "Stock: {$stock->id}, " .
                "Reservado: {$stock->cantidad_reservada}, " .
                "Solicitado para consumir: {$cantidadAConsumir}"
            );
        }
    }
}
