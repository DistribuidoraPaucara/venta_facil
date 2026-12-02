<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Foto de perfil propia del usuario (ruta relativa en el disco "public",
     * mismo formato que empleados.foto_perfil y clientes.foto_perfil).
     */
    public function up(): void
    {
        if (! Schema::hasColumn('users', 'foto_perfil')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('foto_perfil')->nullable()->after('email');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('users', 'foto_perfil')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('foto_perfil');
            });
        }
    }
};
