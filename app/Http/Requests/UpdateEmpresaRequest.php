<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateEmpresaRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Get the validation rules that apply to the request.
     */
    public function rules(): array
    {
        return [
            'nombre_comercial' => ['required', 'string', 'max:255'],
            'razon_social' => ['required', 'string', 'max:255'],
            'nit' => ['nullable', 'string', 'max:20'],
            'telefono' => ['nullable', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'sitio_web' => ['nullable', 'string', 'max:255'],
            'direccion' => ['nullable', 'string', 'max:500'],
            'ciudad' => ['nullable', 'string', 'max:100'],
            'pais' => ['nullable', 'string', 'max:100'],
            'logo_principal' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'logo_compacto' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'logo_footer' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'qr_pago' => ['nullable', 'file', 'image', 'max:4096', 'mimes:jpeg,png,jpg,gif'],
            'fav_ico' => ['nullable', 'file', 'max:2048', 'mimes:x-icon,image/png,image/svg+xml,png,svg'],
            'mensaje_footer' => ['nullable', 'string', 'max:500'],
            'mensaje_legal' => ['nullable', 'string'],
            'activo' => ['nullable', 'boolean'],
            'es_principal' => ['nullable', 'boolean'],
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
        ];
    }

    /**
     * Prepare the data for validation.
     * Convierte valores de FormData a booleanos correctamente.
     */
    protected function prepareForValidation(): void
    {
        // Convertir strings "true"/"false" a boolean
        if ($this->has('activo')) {
            $this->merge([
                'activo' => $this->activo === true || $this->activo === 'true' || $this->activo === '1' || $this->activo === 1,
            ]);
        }

        if ($this->has('es_principal')) {
            $this->merge([
                'es_principal' => $this->es_principal === true || $this->es_principal === 'true' || $this->es_principal === '1' || $this->es_principal === 1,
            ]);
        }

        // ✨ NUEVO: Convertir permite_productos_fraccionados
        if ($this->has('permite_productos_fraccionados')) {
            $this->merge([
                'permite_productos_fraccionados' => $this->permite_productos_fraccionados === true || $this->permite_productos_fraccionados === 'true' || $this->permite_productos_fraccionados === '1' || $this->permite_productos_fraccionados === 1,
            ]);
        }

        // ✨ NUEVO: Convertir es_farmacia
        if ($this->has('es_farmacia')) {
            $this->merge([
                'es_farmacia' => $this->es_farmacia === true || $this->es_farmacia === 'true' || $this->es_farmacia === '1' || $this->es_farmacia === 1,
            ]);
        }

        // ✨ NUEVO: Convertir permite_vender_sin_stock
        if ($this->has('permite_vender_sin_stock')) {
            $this->merge([
                'permite_vender_sin_stock' => $this->permite_vender_sin_stock === true || $this->permite_vender_sin_stock === 'true' || $this->permite_vender_sin_stock === '1' || $this->permite_vender_sin_stock === 1,
            ]);
        }

        // ✨ NUEVO: Convertir permite_productos_alquilables
        if ($this->has('permite_productos_alquilables')) {
            $this->merge([
                'permite_productos_alquilables' => $this->permite_productos_alquilables === true || $this->permite_productos_alquilables === 'true' || $this->permite_productos_alquilables === '1' || $this->permite_productos_alquilables === 1,
            ]);
        }

        // ✨ NUEVO: Convertir permite_productos_comida
        if ($this->has('permite_productos_comida')) {
            $this->merge([
                'permite_productos_comida' => $this->permite_productos_comida === true || $this->permite_productos_comida === 'true' || $this->permite_productos_comida === '1' || $this->permite_productos_comida === 1,
            ]);
        }

        // ✨ NUEVO: Convertir permite_productos_combo
        if ($this->has('permite_productos_combo')) {
            $this->merge([
                'permite_productos_combo' => $this->permite_productos_combo === true || $this->permite_productos_combo === 'true' || $this->permite_productos_combo === '1' || $this->permite_productos_combo === 1,
            ]);
        }

        // ✨ NUEVO: Convertir permite_productos_adicionales
        if ($this->has('permite_productos_adicionales')) {
            $this->merge([
                'permite_productos_adicionales' => $this->permite_productos_adicionales === true || $this->permite_productos_adicionales === 'true' || $this->permite_productos_adicionales === '1' || $this->permite_productos_adicionales === 1,
            ]);
        }

        if ($this->has('logistica_envios')) {
            $this->merge(['logistica_envios' => $this->boolean('logistica_envios')]);
        }

        if ($this->has('imprimir_al_crear_venta')) {
            $this->merge(['imprimir_al_crear_venta' => $this->boolean('imprimir_al_crear_venta')]);
        }

        if ($this->has('ventas_pantalla_completa')) {
            $this->merge(['ventas_pantalla_completa' => $this->boolean('ventas_pantalla_completa')]);
        }

        // ✨ NUEVO: Convertir permite_productos_produccion
        if ($this->has('permite_productos_produccion')) {
            $this->merge([
                'permite_productos_produccion' => $this->permite_productos_produccion === true || $this->permite_productos_produccion === 'true' || $this->permite_productos_produccion === '1' || $this->permite_productos_produccion === 1,
            ]);
        }
    }

    /**
     * Custom validation messages
     */
    public function messages(): array
    {
        return [
            'nombre_comercial.required' => 'El nombre comercial es obligatorio.',
            'nombre_comercial.max' => 'El nombre comercial no puede exceder 255 caracteres.',
            'razon_social.required' => 'La razón social es obligatoria.',
            'razon_social.max' => 'La razón social no puede exceder 255 caracteres.',
            'nit.max' => 'El NIT no puede exceder 20 caracteres.',
            'telefono.max' => 'El teléfono no puede exceder 20 caracteres.',
            'email.email' => 'El correo electrónico no es válido.',
            'email.max' => 'El correo no puede exceder 255 caracteres.',
            'sitio_web.url' => 'El sitio web debe ser una URL válida.',
            'sitio_web.max' => 'El sitio web no puede exceder 255 caracteres.',
            'direccion.max' => 'La dirección no puede exceder 500 caracteres.',
            'ciudad.max' => 'La ciudad no puede exceder 100 caracteres.',
            'pais.max' => 'El país no puede exceder 100 caracteres.',
            'logo_principal.file' => 'El logo principal debe ser un archivo válido.',
            'logo_principal.image' => 'El logo principal debe ser una imagen válida.',
            'logo_principal.max' => 'El logo principal no puede exceder 4MB.',
            'logo_principal.mimes' => 'El logo principal debe ser JPEG, PNG, JPG o GIF.',
            'logo_compacto.file' => 'El logo compacto debe ser un archivo válido.',
            'logo_compacto.image' => 'El logo compacto debe ser una imagen válida.',
            'logo_compacto.max' => 'El logo compacto no puede exceder 4MB.',
            'logo_compacto.mimes' => 'El logo compacto debe ser JPEG, PNG, JPG o GIF.',
            'logo_footer.file' => 'El logo de footer debe ser un archivo válido.',
            'logo_footer.image' => 'El logo de footer debe ser una imagen válida.',
            'logo_footer.max' => 'El logo de footer no puede exceder 4MB.',
            'logo_footer.mimes' => 'El logo de footer debe ser JPEG, PNG, JPG o GIF.',
            'qr_pago.image' => 'El QR de pago debe ser una imagen válida.',
            'qr_pago.max' => 'El QR de pago no puede exceder 4MB.',
            'qr_pago.mimes' => 'El QR de pago debe ser JPEG, PNG, JPG o GIF.',
            'fav_ico.file' => 'El favicon debe ser un archivo válido.',
            'fav_ico.max' => 'El favicon no puede exceder 2MB.',
            'fav_ico.mimes' => 'El favicon debe ser ICO, PNG o SVG.',
            'mensaje_footer.max' => 'El mensaje de footer no puede exceder 500 caracteres.',
            'activo.boolean' => 'El estado activo debe ser verdadero o falso.',
            'es_principal.boolean' => 'El indicador de empresa principal debe ser verdadero o falso.',
            'permite_productos_fraccionados.boolean' => 'La opción de productos fraccionados debe ser verdadera o falsa.',
            'es_farmacia.boolean' => 'La opción de farmacia debe ser verdadera o falsa.'
        ];
    }

    /**
     * Custom attribute names for better error messages
     */
    public function attributes(): array
    {
        return [
            'nombre_comercial' => 'nombre comercial',
            'razon_social' => 'razón social',
            'nit' => 'NIT',
            'telefono' => 'teléfono',
            'email' => 'correo electrónico',
            'sitio_web' => 'sitio web',
            'direccion' => 'dirección',
            'ciudad' => 'ciudad',
            'pais' => 'país',
            'logo_principal' => 'logo principal',
            'logo_compacto' => 'logo compacto',
            'logo_footer' => 'logo de footer',
            'fav_ico' => 'favicon',
            'mensaje_footer' => 'mensaje de footer',
            'mensaje_legal' => 'mensaje legal',
            'activo' => 'estado activo',
            'es_principal' => 'empresa principal',
            'permite_productos_fraccionados' => 'productos fraccionados',
            'es_farmacia' => 'farmacia',
        ];
    }
}
