<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('empresas', function (Blueprint $table) {
            // false = comportamiento actual: la página de nueva venta muestra menú lateral y header
            $table->boolean('ventas_pantalla_completa')
                ->default(false)
                ->after('imprimir_al_crear_venta')
                ->comment('Abre nueva venta sin menú lateral ni header (se pueden mostrar con un botón)');
        });
    }

    public function down(): void
    {
        Schema::table('empresas', function (Blueprint $table) {
            $table->dropColumn('ventas_pantalla_completa');
        });
    }
};
