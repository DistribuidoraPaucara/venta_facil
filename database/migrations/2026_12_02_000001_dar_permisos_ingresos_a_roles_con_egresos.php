<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * Los roles que registran egresos (manager, CAJERO_TIENDA, MANAGER_TIENDA…) no tenían permiso de ingresos,
 * así que en la pantalla de Cajas solo veían "Registrar egreso". Ingresos y egresos van juntos.
 */
return new class extends Migration
{
    private const PERMISOS = ['ingresos.index', 'ingresos.create'];

    /** Roles que recibieron el permiso en esta migración (para poder revertir solo esos) */
    private const ROLES_ORIGINALES_CON_INGRESOS = ['Super Admin', 'admin', 'cajero'];

    public function up(): void
    {
        foreach (self::PERMISOS as $nombre) {
            Permission::firstOrCreate(['name' => $nombre, 'guard_name' => 'web']);
        }

        Role::where('guard_name', 'web')
            ->whereHas('permissions', fn ($q) => $q->where('name', 'egresos.create'))
            ->get()
            ->each(fn (Role $rol) => $rol->givePermissionTo(self::PERMISOS));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Role::where('guard_name', 'web')
            ->whereNotIn('name', self::ROLES_ORIGINALES_CON_INGRESOS)
            ->get()
            ->each(fn (Role $rol) => $rol->revokePermissionTo(self::PERMISOS));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
