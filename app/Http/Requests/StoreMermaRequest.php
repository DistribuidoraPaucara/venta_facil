<?php

namespace App\Http\Requests;

use App\Models\TipoMerma;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreMermaRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return $this->user()->can('inventario.mermas.registrar');
    }

    /**
     * Si no se especifica motivo, usar el nombre del tipo de merma
     */
    protected function prepareForValidation(): void
    {
        if (blank($this->input('motivo')) && filled($this->input('tipo_merma'))) {
            $this->merge([
                'motivo' => TipoMerma::where('clave', $this->input('tipo_merma'))->value('label') ?? $this->input('tipo_merma'),
            ]);
        }
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, \Illuminate\Contracts\Validation\ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // ✅ CRÍTICO: El almacén debe pertenecer a la empresa del usuario
            'almacen_id' => [
                'required',
                'integer',
                Rule::exists('almacenes', 'id')->where('empresa_id', $this->user()->empresa_id),
            ],
            'tipo_merma' => ['required', 'string', Rule::exists('tipo_mermas', 'clave')->where('activo', true)],
            'motivo' => ['required', 'string', 'max:500'],
            'observaciones' => ['nullable', 'string', 'max:1000'],
            'productos' => ['required', 'array', 'min:1'],
            // ✅ CRÍTICO: productos de la empresa; el lote debe ser del almacén elegido
            'productos.*.producto_id' => ['required', 'integer', 'distinct', Rule::exists('productos', 'id')->where('empresa_id', $this->user()->empresa_id)],
            'productos.*.stock_producto_id' => ['nullable', 'integer', Rule::exists('stock_productos', 'id')->where('almacen_id', (int) $this->input('almacen_id'))->whereNull('deleted_at')],
            'productos.*.cantidad' => ['required', 'numeric', 'min:0.01'],
            'productos.*.costo_unitario' => ['nullable', 'numeric', 'min:0'],
            'productos.*.lote' => ['nullable', 'string', 'max:100'],
            'productos.*.fecha_vencimiento' => ['nullable', 'date'],
            'productos.*.observaciones' => ['nullable', 'string', 'max:500'],
        ];
    }

    /**
     * Get custom messages for validator errors.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'almacen_id.required' => 'El almacén es requerido',
            'almacen_id.exists' => 'El almacén seleccionado no existe',
            'tipo_merma.required' => 'El tipo de merma es requerido',
            'tipo_merma.exists' => 'El tipo de merma no existe o está inactivo',
            'productos.*.producto_id.distinct' => 'Hay un producto repetido',
            'productos.*.stock_producto_id.exists' => 'El lote elegido no pertenece al almacén',
            'motivo.required' => 'El motivo de la merma es requerido',
            'productos.required' => 'Debe agregar al menos un producto',
            'productos.*.producto_id.required' => 'El producto es requerido',
            'productos.*.producto_id.exists' => 'El producto seleccionado no existe',
            'productos.*.cantidad.required' => 'La cantidad es requerida',
            'productos.*.cantidad.min' => 'La cantidad debe ser mayor a 0',
        ];
    }

    /**
     * Get custom attributes for validator errors.
     *
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return [
            'almacen_id' => 'almacén',
            'tipo_merma' => 'tipo de merma',
            'motivo' => 'motivo',
            'observaciones' => 'observaciones',
            'productos' => 'productos',
        ];
    }
}
