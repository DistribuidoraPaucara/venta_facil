<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Venta sin stock (empresas.permite_vender_sin_stock): el stock puede quedar en negativo y se
 * compensa con la siguiente compra/ajuste. Se quitan los CHECK de "no negativo" en cantidad y
 * cantidad_disponible. Se mantienen: reservado >= 0 y total = disponible + reservado.
 *
 * Que una salida no deje el stock en negativo lo sigue validando StockValidationService, salvo en
 * la venta cuando la empresa lo permite (MovimientoStockService::registrarMovimientoYActualizar con permitirNegativo).
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE stock_productos DROP CONSTRAINT IF EXISTS chk_cantidad_no_negativa');
        DB::statement('ALTER TABLE stock_productos DROP CONSTRAINT IF EXISTS chk_cantidad_disponible_no_negativa');
    }

    public function down(): void
    {
        // Solo se puede volver a exigir si no quedó stock negativo
        DB::statement('ALTER TABLE stock_productos ADD CONSTRAINT chk_cantidad_no_negativa CHECK (cantidad >= 0)');
        DB::statement('ALTER TABLE stock_productos ADD CONSTRAINT chk_cantidad_disponible_no_negativa CHECK (cantidad_disponible >= 0)');
    }
};
