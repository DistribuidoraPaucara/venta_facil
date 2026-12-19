<?php

namespace Database\Seeders;

use App\Models\Caja;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Crea una caja a cada usuario activo que todavía no tenga una.
 *
 * - No modifica las cajas existentes (nombre, monto, etc. se respetan).
 * - Incluye usuarios sin empresa (ignora el scope global 'empresa' de User).
 * - Se puede ejecutar varias veces sin duplicar (cajas.user_id es único).
 *
 * php artisan db:seed --class=CrearCajasUsuariosSeeder
 */
class CrearCajasUsuariosSeeder extends Seeder
{
    private const MONTO_INICIAL = 0;

    public function run(): void
    {
        $usuarios = User::withoutGlobalScope('empresa')
            ->with('empleado')
            ->where('activo', true)
            ->whereNotExists(fn ($q) => $q->select(DB::raw(1))
                ->from('cajas')
                ->whereColumn('cajas.user_id', 'users.id'))
            ->orderBy('id')
            ->get();

        if ($usuarios->isEmpty()) {
            $this->command->info('Todos los usuarios activos ya tienen caja.');

            return;
        }

        DB::transaction(function () use ($usuarios) {
            foreach ($usuarios as $usuario) {
                $caja = Caja::create([
                    'user_id' => $usuario->id,
                    'nombre' => 'Caja '.$usuario->name,
                    'ubicacion' => $usuario->empleado?->ubicacion ?? null,
                    'monto_inicial_dia' => self::MONTO_INICIAL,
                    'activa' => true,
                ]);

                $this->command->line("  + #{$caja->id} {$caja->nombre} ({$usuario->usernick})");
            }
        });

        $this->command->info("✅ {$usuarios->count()} cajas creadas.");
    }
}
