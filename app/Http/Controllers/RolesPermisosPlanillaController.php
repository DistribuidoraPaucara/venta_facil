<?php

namespace App\Http\Controllers;

use App\Models\Permission;
use App\Models\User;
use App\Services\Seguridad\RolesPermisosPlanillaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Permission\Models\Role;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Descarga y carga de roles, permisos y sus asignaciones con planilla Excel
 * (p. ej. para copiar la configuración de una base a otra).
 */
class RolesPermisosPlanillaController extends Controller
{
    public function __construct(private RolesPermisosPlanillaService $planilla) {}

    public function index(): Response
    {
        return Inertia::render('admin/permisos/importar-exportar', [
            'totales' => [
                'roles' => Role::count(),
                'permisos' => Permission::count(),
                'usuarios' => User::count(),
            ],
            'permisoPantalla' => RolesPermisosPlanillaService::PERMISO_PANTALLA,
        ]);
    }

    public function descargar(): StreamedResponse
    {
        return $this->planilla->descargar();
    }

    public function validar(Request $request): JsonResponse
    {
        $archivo = $this->validarArchivo($request);

        try {
            $resultado = $this->planilla->soloAgregar($request->boolean('solo_agregar'))->validar($archivo);
        } catch (\Throwable $e) {
            return $this->errorLectura($e);
        }

        return response()->json($resultado);
    }

    public function importar(Request $request): JsonResponse
    {
        $archivo = $this->validarArchivo($request);

        try {
            $resultado = $this->planilla->soloAgregar($request->boolean('solo_agregar'))->importar($archivo);
        } catch (\Throwable $e) {
            return $this->errorLectura($e);
        }

        if ($resultado['importado']) {
            Log::info('🔐 [RolesPermisosPlanilla] Importación de roles y permisos', [
                'user_id' => auth()->id(),
                'archivo' => $archivo->getClientOriginalName(),
                'solo_agregar' => $resultado['solo_agregar'],
                'resumen' => $resultado['resumen'],
            ]);
        }

        return response()->json($resultado, $resultado['importado'] ? 200 : 422);
    }

    private function validarArchivo(Request $request): UploadedFile
    {
        $request->validate([
            'archivo' => ['required', 'file', 'mimes:xlsx,xls', 'max:5120'],
            'solo_agregar' => ['nullable', 'boolean'],
        ], [
            'archivo.mimes' => 'El archivo debe ser Excel (.xlsx o .xls).',
            'archivo.max' => 'El archivo no puede pesar más de 5 MB.',
        ]);

        return $request->file('archivo');
    }

    private function errorLectura(\Throwable $e): JsonResponse
    {
        Log::error('❌ [RolesPermisosPlanilla] Error procesando planilla', [
            'user_id' => auth()->id(),
            'error' => $e->getMessage(),
        ]);

        return response()->json(['message' => 'No se pudo procesar el archivo: '.$e->getMessage()], 422);
    }
}
