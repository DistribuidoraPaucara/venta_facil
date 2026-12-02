<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Agrega "Análisis de ventas" (/reportes/ventas/analisis) al sidebar, dentro del módulo Ventas.
 * Busca el padre por ruta (no por id, que puede variar entre entornos) y es idempotente.
 * Permiso: ventas.index (el mismo que protege la ruta).
 */
return new class extends Migration
{
    private const RUTA = '/reportes/ventas/analisis';

    public function up(): void
    {
        $padreId = DB::table('modulos_sidebar')
            ->where('ruta', '/ventas')
            ->where('es_submenu', false)
            ->value('id');

        if (! $padreId) {
            return; // Sin módulo Ventas no hay dónde colgarlo
        }

        $existe = DB::table('modulos_sidebar')->where('ruta', self::RUTA)->exists();
        if ($existe) {
            return;
        }

        DB::table('modulos_sidebar')->insert([
            'titulo' => 'Análisis de ventas',
            'ruta' => self::RUTA,
            'icono' => 'BarChart3',
            'descripcion' => 'Resumen por período, vendedores, categorías, marcas y formas de pago',
            'orden' => 3,
            'activo' => true,
            'es_submenu' => true,
            'modulo_padre_id' => $padreId,
            'permisos' => json_encode(['ventas.index']),
            'color' => null,
            'categoria' => 'ventas',
            'visible_dashboard' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->limpiarCacheMenu();
    }

    /** Los módulos del menú se cachean por usuario (DashboardService): limpiar solo esas claves. */
    private function limpiarCacheMenu(): void
    {
        try {
            DB::table('users')->pluck('id')->each(
                fn ($id) => \Illuminate\Support\Facades\Cache::forget("dashboard_modulos_usuario_{$id}")
            );
        } catch (\Throwable) {
            // sin caché disponible: no es crítico
        }
    }

    public function down(): void
    {
        DB::table('modulos_sidebar')->where('ruta', self::RUTA)->delete();
        $this->limpiarCacheMenu();
    }
};
