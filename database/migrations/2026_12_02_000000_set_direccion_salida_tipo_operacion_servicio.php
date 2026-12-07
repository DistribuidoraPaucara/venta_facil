<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * SERVICIO no tenía dirección: el cierre de caja ignoraba esos egresos y el "monto esperado"
 * no coincidía con el "efectivo a contar". Todos sus movimientos son salidas (egresos).
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('tipo_operacion_caja')
            ->where('codigo', 'SERVICIO')
            ->where(fn ($q) => $q->whereNull('direccion')->orWhere('direccion', ''))
            ->update(['direccion' => 'SALIDA']);
    }

    public function down(): void
    {
        DB::table('tipo_operacion_caja')
            ->where('codigo', 'SERVICIO')
            ->update(['direccion' => null]);
    }
};
