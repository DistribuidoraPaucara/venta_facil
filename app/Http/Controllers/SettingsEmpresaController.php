<?php

namespace App\Http\Controllers;

use App\Models\Empresa;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;

class SettingsEmpresaController extends Controller
{
    /**
     * Mostrar formulario de edición de empresa
     */
    public function edit()
    {
        $user = Auth::user();
        $empresa = $user->empresa;

        // Verificar que el usuario tiene empresa asignada
        if (!$empresa) {
            return redirect('/settings/profile')
                ->with('error', 'No tienes una empresa asignada.');
        }

        // El permiso 'empresas.edit' se valida en la ruta (routes/settings.php)

        return Inertia::render('settings/empresa', [
            'empresa' => [
                'id' => $empresa->id,
                'nombre_comercial' => $empresa->nombre_comercial,
                'razon_social' => $empresa->razon_social,
                'nit' => $empresa->nit,
                'telefono' => $empresa->telefono,
                'email' => $empresa->email,
                'sitio_web' => $empresa->sitio_web,
                'direccion' => $empresa->direccion,
                'ciudad' => $empresa->ciudad,
                'pais' => $empresa->pais,
                'logo_principal' => $empresa->logo_principal,
                // Logo de impresiones: el que sale en la cabecera de tickets y hojas A4 (columna logo_footer)
                'logo_footer' => $empresa->logo_footer,
                'qr_pago' => $empresa->qr_pago,
                'mensaje_footer' => $empresa->mensaje_footer,
                'mensaje_legal' => $empresa->mensaje_legal,
                // Funcionalidades habilitadas
                'permite_productos_fraccionados' => (bool) $empresa->permite_productos_fraccionados,
                'es_farmacia' => (bool) $empresa->es_farmacia,
                'permite_vender_sin_stock' => (bool) $empresa->permite_vender_sin_stock,
                'permite_productos_alquilables' => (bool) $empresa->permite_productos_alquilables,
                'permite_productos_comida' => (bool) $empresa->permite_productos_comida,
                'permite_productos_combo' => (bool) $empresa->permite_productos_combo,
                'permite_productos_adicionales' => (bool) $empresa->permite_productos_adicionales,
                'permite_productos_produccion' => (bool) $empresa->permite_productos_produccion,
                'logistica_envios' => (bool) $empresa->logistica_envios,
                'imprimir_al_crear_venta' => (bool) $empresa->imprimir_al_crear_venta,
                'ventas_pantalla_completa' => (bool) $empresa->ventas_pantalla_completa,
            ],
        ]);
    }

    /**
     * Actualizar información de la empresa
     */
    public function update(Request $request)
    {
        $user = Auth::user();
        $empresa = $user->empresa;

        // Verificar que el usuario tiene empresa asignada
        if (!$empresa) {
            return redirect('/settings/profile')
                ->with('error', 'No tienes una empresa asignada.');
        }

        // El permiso 'empresas.edit' se valida en la ruta (routes/settings.php)

        // Validar datos
        $validated = $request->validate([
            'nombre_comercial' => ['required', 'string', 'max:255'],
            'razon_social' => ['required', 'string', 'max:255'],
            'nit' => ['nullable', 'string', 'max:20'],
            'telefono' => ['nullable', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'sitio_web' => ['nullable', 'url', 'max:255'],
            'direccion' => ['nullable', 'string', 'max:500'],
            'ciudad' => ['nullable', 'string', 'max:100'],
            'pais' => ['nullable', 'string', 'max:100'],
            'logo_principal' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'logo_footer' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'qr_pago' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'mensaje_footer' => ['nullable', 'string', 'max:500'],
            'mensaje_legal' => ['nullable', 'string'],
            'permite_productos_fraccionados' => ['nullable', 'boolean'],
            'es_farmacia' => ['nullable', 'boolean'],
            'permite_vender_sin_stock' => ['nullable', 'boolean'],
            'permite_productos_alquilables' => ['nullable', 'boolean'],
            'permite_productos_comida' => ['nullable', 'boolean'],
            'permite_productos_combo' => ['nullable', 'boolean'],
            'permite_productos_adicionales' => ['nullable', 'boolean'],
            'permite_productos_produccion' => ['nullable', 'boolean'],
            'logistica_envios' => ['nullable', 'boolean'],
            'imprimir_al_crear_venta' => ['nullable', 'boolean'],
            'ventas_pantalla_completa' => ['nullable', 'boolean'],
        ]);

        // Logos: principal (sistema) y de impresiones (logo_footer, cabecera de tickets y hojas A4).
        // Archivo nuevo → reemplaza (el anterior se borra del disco); <campo>_eliminar=1 → se quita; si no, no cambia
        foreach (['logo_principal', 'logo_footer', 'qr_pago'] as $campo) {
            if ($request->hasFile($campo)) {
                $this->borrarArchivoLogo($empresa->$campo);
                $validated[$campo] = '/storage/' . $request->file($campo)->store('empresas', 'public');
            } elseif ($request->boolean("{$campo}_eliminar")) {
                $this->borrarArchivoLogo($empresa->$campo);
                $validated[$campo] = null;
            } else {
                unset($validated[$campo]);
            }
        }

        // Actualizar empresa
        $empresa->update($validated);

        // Limpiar cache si es empresa principal (igual que EmpresaController)
        if ($empresa->es_principal) {
            \Illuminate\Support\Facades\Cache::forget('empresa_principal');
        }

        \Illuminate\Support\Facades\Log::info('📝 Empresa actualizada', [
            'empresa_id' => $empresa->id,
            'usuario_id' => $user->id,
            'campos' => array_keys($validated),
        ]);

        return back()
            ->with('success', 'Información de la empresa actualizada correctamente.');
    }

    /**
     * Borra del disco público un logo guardado como "/storage/empresas/x.png" o como URL completa.
     * (Antes quedaba "storage/empresas/x.png", que no existe en el disco public: el archivo viejo no se borraba.)
     */
    private function borrarArchivoLogo(?string $logo): void
    {
        if (! $logo) {
            return;
        }
        $path = strpos($logo, 'http') === 0 ? str_replace(Storage::disk('public')->url(''), '', $logo) : $logo;
        $path = preg_replace('#^/?storage/#', '', ltrim($path, '/'));
        Storage::disk('public')->delete($path);
    }
}
