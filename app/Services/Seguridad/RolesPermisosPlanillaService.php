<?php

namespace App\Services\Seguridad;

use App\Models\Permission;
use App\Models\User;
use App\Services\Producto\Concerns\LeePlanilla;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Descarga y carga de roles, permisos y sus asignaciones mediante una planilla Excel.
 *
 * Todo se identifica por NOMBRE (sin IDs), así la planilla sirve para copiar la configuración a otra base.
 *
 * Hojas:
 * - Roles             : Rol | Descripción                        → crea los que falten, actualiza la descripción.
 * - Permisos          : Permiso | Descripción                    → crea los que falten, actualiza la descripción.
 * - Roles y permisos  : Permiso | <una columna por rol> con X    → permisos de cada rol que aparece como columna.
 * - Usuarios          : Usuario | Email | Roles | Permisos directos → solo usuarios que ya existen en la base.
 *
 * Modo "reemplazar" (por defecto): cada columna de rol y cada fila de usuario definen TODO lo que tienen
 * (lo que no esté marcado se quita). Modo "solo agregar": nunca se quita nada.
 * Roles, permisos y usuarios que no aparecen en la planilla no se tocan. Nunca se borran roles ni permisos.
 */
class RolesPermisosPlanillaService
{
    use LeePlanilla;

    public const HOJA_ROLES = 'Roles';

    public const HOJA_PERMISOS = 'Permisos';

    public const HOJA_MATRIZ = 'Roles y permisos';

    public const HOJA_USUARIOS = 'Usuarios';

    private const GUARD = 'web';

    /** Permiso que da acceso a esta pantalla: la carga no puede quitárselo a quien la hace. */
    public const PERMISO_PANTALLA = 'roles.manage-permissions';

    private bool $soloAgregar = false;

    public function soloAgregar(bool $valor): static
    {
        $this->soloAgregar = $valor;

        return $this;
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    public function descargar(): StreamedResponse
    {
        $roles = Role::where('guard_name', self::GUARD)->with('permissions:id,name')->withCount('users')->orderBy('id')->get();
        $permisos = Permission::where('guard_name', self::GUARD)->orderBy('name')->get();

        $libro = new Spreadsheet;

        // Roles
        $hoja = $libro->getActiveSheet()->setTitle(self::HOJA_ROLES);
        $this->escribir($hoja, ['Rol', 'Descripción', 'Usuarios (no se importa)', 'Permisos (no se importa)'], $roles->map(fn ($r) => [
            $r->name, $r->description, $r->users_count, $r->permissions->count(),
        ])->all(), [28, 50, 14, 14]);

        // Permisos
        $hoja = $libro->createSheet()->setTitle(self::HOJA_PERMISOS);
        $this->escribir($hoja, ['Permiso', 'Descripción', 'Módulo (no se importa)'], $permisos->map(fn ($p) => [
            $p->name, $p->description, explode('.', $p->name)[0],
        ])->all(), [40, 50, 18]);

        // Matriz
        $hoja = $libro->createSheet()->setTitle(self::HOJA_MATRIZ);
        $porRol = $roles->mapWithKeys(fn ($r) => [$r->id => $r->permissions->pluck('name')->flip()]);
        $filas = $permisos->map(fn ($p) => array_merge(
            [$p->name],
            $roles->map(fn ($r) => isset($porRol[$r->id][$p->name]) ? 'X' : null)->all()
        ))->all();
        $this->escribir($hoja, array_merge(['Permiso'], $roles->pluck('name')->all()), $filas, array_merge([40], array_fill(0, $roles->count(), 14)));
        $hoja->freezePane('B2');
        $ultima = Coordinate::stringFromColumnIndex($roles->count() + 1);
        if ($roles->isNotEmpty()) {
            $hoja->getStyle("B2:{$ultima}".(count($filas) + 1))->getAlignment()->setHorizontal('center');
        }

        // Usuarios
        $usuarios = User::with(['roles:id,name', 'permissions:id,name'])->orderBy('id')
            ->get(['id', 'name', 'usernick', 'email', 'activo']);
        $hoja = $libro->createSheet()->setTitle(self::HOJA_USUARIOS);
        $this->escribir($hoja, ['Usuario', 'Email', 'Nombre (no se importa)', 'Roles', 'Permisos directos'], $usuarios->map(fn ($u) => [
            $u->usernick, $u->email, $u->name,
            $u->roles->pluck('name')->implode(', '),
            $u->permissions->pluck('name')->sort()->implode(', '),
        ])->all(), [18, 30, 30, 40, 60]);

        $libro->setActiveSheetIndex(0);

        $nombre = 'roles-permisos_'.now()->format('Y-m-d_His').'.xlsx';

        return response()->streamDownload(function () use ($libro) {
            (new Xlsx($libro))->save('php://output');
        }, $nombre, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
    }

    private function escribir(Worksheet $hoja, array $encabezados, array $filas, array $anchos): void
    {
        $hoja->fromArray($encabezados, null, 'A1');
        if ($filas) {
            $hoja->fromArray($filas, null, 'A2', true);
        }
        $ultima = Coordinate::stringFromColumnIndex(count($encabezados));
        $estilo = $hoja->getStyle("A1:{$ultima}1");
        $estilo->getFont()->setBold(true);
        $estilo->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('E5E7EB');
        foreach ($encabezados as $i => $titulo) {
            $col = Coordinate::stringFromColumnIndex($i + 1);
            if (str_contains((string) $titulo, '(no se importa)')) {
                $hoja->getStyle("{$col}1")->getFill()->getStartColor()->setRGB('F3F4F6');
                $hoja->getStyle("{$col}1")->getFont()->getColor()->setRGB('6B7280');
            }
            $hoja->getColumnDimension($col)->setWidth($anchos[$i] ?? 14);
        }
        $hoja->freezePane('A2');
    }

    // ─────────────────────────────── Validación ───────────────────────────────

    /**
     * Revisa la planilla sin guardar nada.
     *
     * @return array{errores: array, avisos: array, roles: array, permisos: array, matriz: array, usuarios: array, resumen: array, hojas: array}
     */
    public function validar(UploadedFile $archivo): array
    {
        $libro = IOFactory::load($archivo->getRealPath());

        $errores = [];
        $avisos = [];

        $rolesBd = Role::where('guard_name', self::GUARD)->with('permissions:id,name')->get()->keyBy('name');
        $permisosBd = Permission::where('guard_name', self::GUARD)->get()->keyBy('name');

        // 1) Roles
        $roles = [];
        $hoja = $libro->getSheetByName(self::HOJA_ROLES);
        if ($hoja) {
            [$enc, $datos] = $this->leerHoja($hoja);
            $mapa = $this->mapearEncabezados($enc, ['rol' => 'Rol', 'descripcion' => 'Descripción'], ['nombre' => 'rol', 'role' => 'rol']);
            if (! isset($mapa['rol'])) {
                $errores[] = $this->error(self::HOJA_ROLES, 1, 'Falta la columna "Rol".');
            } else {
                $vistos = [];
                foreach ($datos as $i => $celdas) {
                    $f = $this->filaPorClaves($celdas, $mapa);
                    $nombre = $this->texto($f['rol']);
                    $fila = $i + 2;
                    if ($nombre === null) {
                        continue;
                    }
                    if (mb_strlen($nombre) > 125) {
                        $errores[] = $this->error(self::HOJA_ROLES, $fila, 'El nombre del rol no puede tener más de 125 caracteres.', $nombre);

                        continue;
                    }
                    if (isset($vistos[$nombre])) {
                        $errores[] = $this->error(self::HOJA_ROLES, $fila, "El rol \"{$nombre}\" ya aparece en la fila {$vistos[$nombre]}.", $nombre);

                        continue;
                    }
                    $vistos[$nombre] = $fila;

                    $descripcion = array_key_exists('descripcion', $mapa) ? $this->texto($f['descripcion']) : null;
                    $existente = $rolesBd->get($nombre);
                    if (! $existente) {
                        $roles[$nombre] = ['fila' => $fila, 'nombre' => $nombre, 'accion' => 'crear', 'descripcion' => $descripcion];
                    } elseif (array_key_exists('descripcion', $mapa) && $descripcion !== null && $descripcion !== $existente->description) {
                        $roles[$nombre] = ['fila' => $fila, 'nombre' => $nombre, 'accion' => 'actualizar', 'descripcion' => $descripcion];
                    }
                }
            }
        }

        // 2) Permisos
        $permisos = [];
        $hoja = $libro->getSheetByName(self::HOJA_PERMISOS);
        if ($hoja) {
            [$enc, $datos] = $this->leerHoja($hoja);
            $mapa = $this->mapearEncabezados($enc, ['permiso' => 'Permiso', 'descripcion' => 'Descripción'], ['nombre' => 'permiso', 'permission' => 'permiso']);
            if (! isset($mapa['permiso'])) {
                $errores[] = $this->error(self::HOJA_PERMISOS, 1, 'Falta la columna "Permiso".');
            } else {
                $vistos = [];
                foreach ($datos as $i => $celdas) {
                    $f = $this->filaPorClaves($celdas, $mapa);
                    $nombre = $this->texto($f['permiso']);
                    $fila = $i + 2;
                    if ($nombre === null) {
                        continue;
                    }
                    if (mb_strlen($nombre) > 125 || preg_match('/\s/u', $nombre)) {
                        $errores[] = $this->error(self::HOJA_PERMISOS, $fila, 'El permiso no puede tener espacios ni más de 125 caracteres (ej.: ventas.create).', $nombre);

                        continue;
                    }
                    if (isset($vistos[$nombre])) {
                        $errores[] = $this->error(self::HOJA_PERMISOS, $fila, "El permiso \"{$nombre}\" ya aparece en la fila {$vistos[$nombre]}.", $nombre);

                        continue;
                    }
                    $vistos[$nombre] = $fila;

                    $descripcion = array_key_exists('descripcion', $mapa) ? $this->texto($f['descripcion']) : null;
                    $existente = $permisosBd->get($nombre);
                    if (! $existente) {
                        $permisos[$nombre] = ['fila' => $fila, 'nombre' => $nombre, 'accion' => 'crear', 'descripcion' => $descripcion];
                    } elseif ($descripcion !== null && $descripcion !== $existente->description) {
                        $permisos[$nombre] = ['fila' => $fila, 'nombre' => $nombre, 'accion' => 'actualizar', 'descripcion' => $descripcion];
                    }
                }
            }
        }

        $rolConocido = fn (string $n) => $rolesBd->has($n) || (($roles[$n]['accion'] ?? null) === 'crear');
        $permisoConocido = fn (string $n) => $permisosBd->has($n) || (($permisos[$n]['accion'] ?? null) === 'crear');

        // 3) Matriz roles × permisos
        $matriz = [];                 // rol => ['agregar' => [...], 'quitar' => [...], 'final' => [...]]
        $hoja = $libro->getSheetByName(self::HOJA_MATRIZ);
        if ($hoja) {
            [$enc, $datos] = $this->leerHoja($hoja);
            $colPermiso = null;
            $colRoles = [];
            foreach ($enc as $indice => $titulo) {
                $titulo = $this->texto($titulo);
                if ($titulo === null) {
                    continue;
                }
                if ($colPermiso === null && in_array($this->normalizar($titulo), ['permiso', 'permisos', 'permission'], true)) {
                    $colPermiso = $indice;

                    continue;
                }
                if (isset(array_flip($colRoles)[$titulo])) {
                    $errores[] = $this->error(self::HOJA_MATRIZ, 1, "La columna del rol \"{$titulo}\" está repetida.", $titulo);

                    continue;
                }
                if (! $rolConocido($titulo)) {
                    $errores[] = $this->error(self::HOJA_MATRIZ, 1, "El rol \"{$titulo}\" no existe. Agrégalo en la hoja Roles.", $titulo);

                    continue;
                }
                $colRoles[$indice] = $titulo;
            }

            if ($colPermiso === null) {
                $errores[] = $this->error(self::HOJA_MATRIZ, 1, 'Falta la columna "Permiso".');
            } else {
                $marcados = array_fill_keys($colRoles, []);
                $vistos = [];
                foreach ($datos as $i => $celdas) {
                    $fila = $i + 2;
                    $permiso = $this->texto($celdas[$colPermiso] ?? null);
                    if ($permiso === null) {
                        continue;
                    }
                    if (isset($vistos[$permiso])) {
                        $errores[] = $this->error(self::HOJA_MATRIZ, $fila, "El permiso \"{$permiso}\" ya aparece en la fila {$vistos[$permiso]}.", $permiso);

                        continue;
                    }
                    $vistos[$permiso] = $fila;
                    $permisoValido = $permisoConocido($permiso);

                    foreach ($colRoles as $indice => $rol) {
                        $valor = $this->texto($celdas[$indice] ?? null);
                        if ($valor === null) {
                            continue;
                        }
                        $e = [];
                        $si = $this->booleano($valor, $e, "Rol \"{$rol}\"");
                        if ($e) {
                            $errores[] = $this->error(self::HOJA_MATRIZ, $fila, $e[0].' Marca con X o deja vacío.', $permiso);

                            continue;
                        }
                        if ($si) {
                            if (! $permisoValido) {
                                $errores[] = $this->error(self::HOJA_MATRIZ, $fila, "El permiso \"{$permiso}\" no existe. Agrégalo en la hoja Permisos.", $permiso);

                                continue 2;
                            }
                            $marcados[$rol][$permiso] = true;
                        }
                    }
                }

                foreach ($marcados as $rol => $permisosRol) {
                    $actuales = $rolesBd->get($rol)?->permissions->pluck('name')->all() ?? [];
                    $nuevos = array_keys($permisosRol);
                    $agregar = array_values(array_diff($nuevos, $actuales));
                    $quitar = $this->soloAgregar ? [] : array_values(array_diff($actuales, $nuevos));
                    $matriz[$rol] = [
                        'rol' => $rol,
                        'agregar' => $agregar,
                        'quitar' => $quitar,
                        'total' => count($this->soloAgregar ? array_unique(array_merge($actuales, $nuevos)) : $nuevos),
                    ];
                }
            }
        }

        // 4) Usuarios
        $usuarios = [];
        $hoja = $libro->getSheetByName(self::HOJA_USUARIOS);
        if ($hoja) {
            [$enc, $datos] = $this->leerHoja($hoja);
            $mapa = $this->mapearEncabezados($enc, [
                'usuario' => 'Usuario',
                'email' => 'Email',
                'roles' => 'Roles',
                'permisos' => 'Permisos directos',
            ], ['usernick' => 'usuario', 'correo' => 'email', 'permisos' => 'permisos']);

            if (! isset($mapa['usuario']) && ! isset($mapa['email'])) {
                $errores[] = $this->error(self::HOJA_USUARIOS, 1, 'Falta la columna "Usuario" o "Email".');
            } else {
                $todos = User::with(['roles:id,name', 'permissions:id,name'])->get(['id', 'name', 'usernick', 'email']);
                $porNick = $todos->filter(fn ($u) => $u->usernick)->keyBy(fn ($u) => mb_strtolower($u->usernick));
                $porMail = $todos->filter(fn ($u) => $u->email)->keyBy(fn ($u) => mb_strtolower($u->email));
                $vistos = [];

                foreach ($datos as $i => $celdas) {
                    $fila = $i + 2;
                    $f = $this->filaPorClaves($celdas, $mapa);
                    $nick = $this->texto($f['usuario'] ?? null);
                    $email = $this->texto($f['email'] ?? null);
                    if ($nick === null && $email === null) {
                        continue;
                    }
                    $etiqueta = $nick ?? $email;

                    $usuario = ($nick !== null ? $porNick->get(mb_strtolower($nick)) : null)
                        ?? ($email !== null ? $porMail->get(mb_strtolower($email)) : null);
                    if (! $usuario) {
                        $avisos[] = $this->error(self::HOJA_USUARIOS, $fila, "El usuario \"{$etiqueta}\" no existe en esta base: se omite.", $etiqueta);

                        continue;
                    }
                    if (isset($vistos[$usuario->id])) {
                        $errores[] = $this->error(self::HOJA_USUARIOS, $fila, "El usuario \"{$etiqueta}\" ya aparece en la fila {$vistos[$usuario->id]}.", $etiqueta);

                        continue;
                    }
                    $vistos[$usuario->id] = $fila;

                    $e = [];
                    $rolesFila = isset($mapa['roles']) ? $this->lista($f['roles']) : null;
                    foreach ($rolesFila ?? [] as $r) {
                        if (! $rolConocido($r)) {
                            $e[] = "El rol \"{$r}\" no existe. Agrégalo en la hoja Roles.";
                        }
                    }
                    $permsFila = isset($mapa['permisos']) ? $this->lista($f['permisos']) : null;
                    foreach ($permsFila ?? [] as $p) {
                        if (! $permisoConocido($p)) {
                            $e[] = "El permiso \"{$p}\" no existe. Agrégalo en la hoja Permisos.";
                        }
                    }
                    if ($e) {
                        foreach ($e as $msg) {
                            $errores[] = $this->error(self::HOJA_USUARIOS, $fila, $msg, $etiqueta);
                        }

                        continue;
                    }

                    $cambio = ['fila' => $fila, 'usuario_id' => $usuario->id, 'usuario' => $usuario->usernick ?? $usuario->email, 'nombre' => $usuario->name];
                    foreach (['roles' => [$rolesFila, $usuario->roles], 'permisos' => [$permsFila, $usuario->permissions]] as $tipo => [$nuevos, $actualesCol]) {
                        if ($nuevos === null) {
                            continue; // columna ausente: no se toca
                        }
                        $actuales = $actualesCol->pluck('name')->all();
                        $cambio["{$tipo}_agregar"] = array_values(array_diff($nuevos, $actuales));
                        $cambio["{$tipo}_quitar"] = $this->soloAgregar ? [] : array_values(array_diff($actuales, $nuevos));
                        $cambio["{$tipo}_final"] = $this->soloAgregar ? array_values(array_unique(array_merge($actuales, $nuevos))) : $nuevos;
                    }
                    $usuarios[] = $cambio;
                }
            }
        }

        // 5) Que la carga no deje sin acceso a esta pantalla a quien la está haciendo
        if (! $errores && ($yo = auth()->user())) {
            $errores = array_merge($errores, $this->revisarAccesoPropio($yo, $rolesBd, $matriz, $usuarios));
        }

        $matriz = array_values(array_filter($matriz, fn ($m) => $m['agregar'] || $m['quitar']));
        $usuarios = array_values(array_filter($usuarios, fn ($u) => ($u['roles_agregar'] ?? []) || ($u['roles_quitar'] ?? []) || ($u['permisos_agregar'] ?? []) || ($u['permisos_quitar'] ?? [])));

        $hojas = array_values(array_filter(
            [self::HOJA_ROLES, self::HOJA_PERMISOS, self::HOJA_MATRIZ, self::HOJA_USUARIOS],
            fn ($n) => $libro->getSheetByName($n) !== null
        ));
        if (! $hojas) {
            $errores[] = $this->error('Archivo', 1, 'El archivo no tiene ninguna de las hojas Roles, Permisos, Roles y permisos o Usuarios.');
        }

        $roles = array_values($roles);
        $permisos = array_values($permisos);

        return [
            'hojas' => $hojas,
            'errores' => $errores,
            'avisos' => $avisos,
            'roles' => $roles,
            'permisos' => $permisos,
            'matriz' => $matriz,
            'usuarios' => $usuarios,
            'resumen' => [
                'roles_crear' => count(array_filter($roles, fn ($r) => $r['accion'] === 'crear')),
                'roles_actualizar' => count(array_filter($roles, fn ($r) => $r['accion'] === 'actualizar')),
                'permisos_crear' => count(array_filter($permisos, fn ($p) => $p['accion'] === 'crear')),
                'permisos_actualizar' => count(array_filter($permisos, fn ($p) => $p['accion'] === 'actualizar')),
                'roles_con_cambios' => count($matriz),
                'asignaciones_agregar' => array_sum(array_map(fn ($m) => count($m['agregar']), $matriz)),
                'asignaciones_quitar' => array_sum(array_map(fn ($m) => count($m['quitar']), $matriz)),
                'usuarios_con_cambios' => count($usuarios),
                'usuarios_omitidos' => count($avisos),
            ],
            'solo_agregar' => $this->soloAgregar,
        ];
    }

    /**
     * Calcula los permisos que tendría el usuario actual después de la carga.
     */
    private function revisarAccesoPropio(User $yo, Collection $rolesBd, array $matriz, array $usuarios): array
    {
        $yo->loadMissing(['roles:id,name', 'permissions:id,name']);
        $cambioPropio = collect($usuarios)->firstWhere('usuario_id', $yo->id);

        $misRoles = $cambioPropio['roles_final'] ?? $yo->roles->pluck('name')->all();
        $misPermisos = $cambioPropio['permisos_final'] ?? $yo->permissions->pluck('name')->all();

        $tiene = in_array(self::PERMISO_PANTALLA, $misPermisos, true);
        foreach ($misRoles as $rol) {
            if ($tiene) {
                break;
            }
            if (isset($matriz[$rol])) {
                $actuales = $rolesBd->get($rol)?->permissions->pluck('name')->all() ?? [];
                $final = array_merge(array_diff($actuales, $matriz[$rol]['quitar']), $matriz[$rol]['agregar']);
            } else {
                $final = $rolesBd->get($rol)?->permissions->pluck('name')->all() ?? [];
            }
            $tiene = in_array(self::PERMISO_PANTALLA, $final, true);
        }

        return $tiene ? [] : [$this->error(
            self::HOJA_MATRIZ,
            1,
            'Con esta carga perderías el permiso "'.self::PERMISO_PANTALLA.'" y no podrías volver a esta pantalla. Déjalo marcado en alguno de tus roles.'
        )];
    }

    // ─────────────────────────────── Importación ───────────────────────────────

    /**
     * Valida y, si no hay errores, aplica todo en una transacción (todo o nada).
     */
    public function importar(UploadedFile $archivo): array
    {
        $v = $this->validar($archivo);
        if ($v['errores']) {
            return $v + ['importado' => false];
        }

        DB::transaction(function () use ($v) {
            foreach ($v['permisos'] as $p) {
                if ($p['accion'] === 'crear') {
                    Permission::create(['name' => $p['nombre'], 'guard_name' => self::GUARD, 'description' => $p['descripcion']]);
                } else {
                    Permission::where('name', $p['nombre'])->where('guard_name', self::GUARD)->update(['description' => $p['descripcion']]);
                }
            }
            foreach ($v['roles'] as $r) {
                if ($r['accion'] === 'crear') {
                    $rol = Role::create(['name' => $r['nombre'], 'guard_name' => self::GUARD]);
                    if ($r['descripcion'] !== null) {
                        $rol->forceFill(['description' => $r['descripcion']])->save();
                    }
                } else {
                    Role::where('name', $r['nombre'])->where('guard_name', self::GUARD)->update(['description' => $r['descripcion']]);
                }
            }

            app(PermissionRegistrar::class)->forgetCachedPermissions();

            foreach ($v['matriz'] as $m) {
                $rol = Role::findByName($m['rol'], self::GUARD);
                if ($m['quitar']) {
                    $ids = Permission::where('guard_name', self::GUARD)->whereIn('name', $m['quitar'])->pluck('id');
                    $rol->permissions()->detach($ids);
                }
                if ($m['agregar']) {
                    $ids = Permission::where('guard_name', self::GUARD)->whereIn('name', $m['agregar'])->pluck('id');
                    $rol->permissions()->syncWithoutDetaching($ids);
                }
            }

            foreach ($v['usuarios'] as $u) {
                $usuario = User::findOrFail($u['usuario_id']);
                if (array_key_exists('roles_final', $u)) {
                    $usuario->syncRoles($u['roles_final']);
                }
                if (array_key_exists('permisos_final', $u)) {
                    $usuario->syncPermissions($u['permisos_final']);
                }
            }
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();

        return $v + ['importado' => true];
    }

    // ─────────────────────────────── Utilidades ───────────────────────────────

    /** "a, b; c" → ['a', 'b', 'c'] (sin vacíos ni repetidos). Celda vacía → [] (quita todo en modo reemplazar). */
    private function lista(mixed $valor): array
    {
        $texto = $this->texto($valor);
        if ($texto === null) {
            return [];
        }

        return array_values(array_unique(array_filter(array_map('trim', preg_split('/[,;\n]+/u', $texto)), fn ($x) => $x !== '')));
    }

    private function error(string $hoja, int $fila, string $mensaje, ?string $referencia = null): array
    {
        return ['hoja' => $hoja, 'fila' => $fila, 'referencia' => $referencia, 'mensaje' => $mensaje];
    }
}
