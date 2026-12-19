<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('empresas', function (Blueprint $table) {
            // true = comportamiento actual: al crear una venta se imprime el ticket directamente
            $table->boolean('imprimir_al_crear_venta')
                ->default(true)
                ->after('logistica_envios')
                ->comment('Imprime el ticket automáticamente al crear una venta');
        });
    }

    public function down(): void
    {
        Schema::table('empresas', function (Blueprint $table) {
            $table->dropColumn('imprimir_al_crear_venta');
        });
    }
};
