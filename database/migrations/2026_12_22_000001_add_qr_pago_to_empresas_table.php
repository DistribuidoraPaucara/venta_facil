<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('empresas', function (Blueprint $table) {
            // Imagen del QR con el que la empresa recibe pagos; se muestra en un panel lateral de la venta
            $table->string('qr_pago')
                ->nullable()
                ->after('logo_footer')
                ->comment('Ruta de la imagen del QR para recibir pagos (/storage/...)');
        });
    }

    public function down(): void
    {
        Schema::table('empresas', function (Blueprint $table) {
            $table->dropColumn('qr_pago');
        });
    }
};
