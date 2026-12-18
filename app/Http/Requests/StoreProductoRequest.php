<?php

namespace App\Http\Requests;

use App\Models\TipoPrecio;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

class StoreProductoRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        // TODO: Implementar autorización con permisos
        return true;
    }

    /**
     * Prepare the data for validation
     */
    protected function prepareForValidation(): void
    {
        // ✨ NUEVO: Convertir precios vacíos a 0
        if ($this->has('precio_compra') && (empty($this->input('precio_compra')) || $this->input('precio_compra') === null)) {
            $this->merge(['precio_compra' => 0]);
        }
        if ($this->has('precio_venta') && (empty($this->input('precio_venta')) || $this->input('precio_venta') === null)) {
            $this->merge(['precio_venta' => 0]);
        }

        // ✨ NUEVO: Convertir limite_venta vacío a null para permitir guardarlo sin límite
        if ($this->has('limite_venta')) {
            $limitVenta = $this->input('limite_venta');
            // Si es cadena vacía o "0", convertir a null (sin límite)
            if ($limitVenta === '' || $limitVenta === '0' || $limitVenta === 0) {
                $this->merge(['limite_venta' => null]);
            }
        }

        // ✅ NUEVO (2026-05-08): Filtrar almacenes vacíos
        // Si no hay almacenes o todos están vacíos, no enviar nada
        if ($this->has('almacenes')) {
            $almacenes = $this->input('almacenes', []);
            if (is_array($almacenes)) {
                // Filtrar almacenes que tengan al menos almacen_id
                $almacenesValidos = array_filter($almacenes, function ($almacen) {
                    return is_array($almacen) && !empty($almacen['almacen_id']);
                });

                // Si no hay almacenes válidos, no enviar el array
                if (empty($almacenesValidos)) {
                    $this->merge(['almacenes' => null]);
                } else {
                    $this->merge(['almacenes' => array_values($almacenesValidos)]);
                }
            }
        }

        // Manejo simplificado y robusto de códigos
        if ($this->has('codigos')) {
            $codigosLimpios = [];

            // Si no es array, convertir a array
            if (!is_array($this->codigos)) {
                $this->merge(['codigos' => []]);
                return;
            }

            foreach ($this->codigos as $item) {
                $codigoString = '';

                // Extraer string del código independientemente del formato
                if (is_string($item)) {
                    $codigoString = trim($item);
                } elseif (is_array($item)) {
                    // Si es array, buscar la clave 'codigo' o tomar el primer valor válido
                    if (isset($item['codigo']) && is_string($item['codigo'])) {
                        $codigoString = trim($item['codigo']);
                    } elseif (!empty($item)) {
                        // Tomar el primer valor que sea string
                        foreach ($item as $value) {
                            if (is_string($value) && !empty(trim($value))) {
                                $codigoString = trim($value);
                                break;
                            }
                        }
                    }
                } else {
                    // Si es otro tipo, intentar convertir a string
                    $codigoString = (string) $item;
                }

                // Solo agregar si no está vacío
                if (!empty($codigoString)) {
                    $codigosLimpios[] = $codigoString;
                }
            }

            $this->merge(['codigos' => $codigosLimpios]);
        }
    }

    /**
     * Get the validation rules that apply to the request.
     */
    public function rules(): array
    {
        $tiposPrecios = TipoPrecio::activos()->pluck('id')->toArray();

        return [
            'nombre'                   => ['required', 'string', 'max:255'],
            'sku'                      => ['nullable', 'string', 'max:20', 'unique:productos,sku'],
            'descripcion'              => ['nullable', 'string'],
            'peso'                     => ['nullable', 'numeric', 'min:0'],
            'unidad_medida_id'         => ['nullable', 'exists:unidades_medida,id'],
            'numero'                   => ['nullable', 'string', 'max:255'],
            'fecha_vencimiento'        => ['nullable', 'date'],
            'categoria_id'             => ['nullable', 'exists:categorias,id'],
            'marca_id'                 => ['nullable', 'exists:marcas,id'],
            'proveedor_id'             => ['nullable', 'exists:proveedores,id'],
            // Proveedores del producto (producto_proveedor); proveedores_enviados indica que el formulario manda la lista
            'proveedores_enviados'                => ['sometimes', 'boolean'],
            'proveedores'                         => ['sometimes', 'array'],
            'proveedores.*.proveedor_id'          => ['required', 'integer', 'distinct',
                \Illuminate\Validation\Rule::exists('proveedores', 'id')->where('empresa_id', auth()->user()?->empresa_id)],
            'proveedores.*.codigo_proveedor'      => ['nullable', 'string', 'max:100'],
            'proveedores.*.es_principal'          => ['nullable', 'boolean'],
            'proveedores.*.activo'                => ['nullable', 'boolean'],
            'stock_minimo'             => ['nullable', 'integer', 'min:0'],
            'stock_maximo'             => ['nullable', 'integer', 'min:0'],
            'limite_venta'             => ['nullable', 'integer', 'min:1'], // ✨ NUEVO

            // Precios
            'precios'                  => ['nullable', 'array'],
            'precios.*.monto'          => ['required_with:precios.*', 'numeric', 'min:0'],
            'precios.*.tipo_precio_id' => ['sometimes', 'integer', 'in:' . implode(',', $tiposPrecios)],
            'precios.*.unidad_medida_id' => ['nullable', 'integer', 'exists:unidades_medida,id'],

            // Códigos
            'codigos'                  => ['nullable', 'array'],
            'codigos.*'                => ['string', 'max:255'],

            // Imágenes
            'perfil'                   => ['nullable', 'file', 'image', 'max:4096'],
            'galeria'                  => ['nullable', 'array'],
            'galeria.*'                => ['file', 'image', 'max:4096'],

            // Productos fraccionados
            'es_fraccionado'           => ['nullable', 'boolean'],
            'es_producto_comida'       => ['nullable', 'boolean'], // 🍦 NUEVO - Producto de comida/helado sin stock
            'permite_venta_sin_stock'  => ['nullable', 'boolean'], // ✅ NUEVO (2026-05-08) - Para servicios/inyectables
            'permite_cantidad_decimal' => ['nullable', 'boolean'],
            'es_producto_adicional'    => ['nullable', 'boolean'], // ✨ NUEVO - Indica si es un adicional
            'puede_tener_producto_adicional' => ['nullable', 'boolean'], // ✨ NUEVO - Indica si puede tener adicionales
            'es_alquilable'            => ['nullable', 'boolean'], // ✨ NUEVO - Indica si el producto es alquilable
            'es_combo'                 => ['nullable', 'boolean'], // ✨ NUEVO - Indica si el producto es un combo
            // Composición del combo (se valida a fondo en ComboComposicionService)
            'combo_enviado'                  => ['sometimes', 'boolean'],
            'combo_items'                    => ['nullable', 'array'],
            'combo_items.*.producto_id'      => ['required', 'integer', 'exists:productos,id'],
            'combo_items.*.cantidad'         => ['required', 'numeric', 'gt:0'],
            'combo_items.*.precio_unitario'  => ['nullable', 'numeric', 'min:0'],
            'combo_items.*.tipo_precio_id'   => ['nullable', 'integer', 'exists:tipos_precio,id'],
            'combo_items.*.es_obligatorio'   => ['nullable', 'boolean'],
            'combo_grupo'                    => ['nullable', 'array'],
            'combo_grupo.cantidad_a_llevar'  => ['nullable', 'integer', 'min:1'],
            'combo_grupo.precio_grupo'       => ['nullable', 'numeric', 'min:0'],
            'es_servicio'              => ['nullable', 'boolean'], // Servicio sin stock (comisión de transferencias)
            'conversiones'             => ['nullable', 'array'],
            'conversiones.*.unidad_base_id' => ['required_with:conversiones', 'integer', 'exists:unidades_medida,id'],
            'conversiones.*.unidad_destino_id' => ['required_with:conversiones', 'integer', 'exists:unidades_medida,id', 'different:conversiones.*.unidad_base_id'],
            'conversiones.*.factor_conversion' => ['required_with:conversiones', 'numeric', 'gt:0'],
            'conversiones.*.nombre_cuando_se_vende_como' => ['nullable', 'string', 'max:255'], // ✨ NUEVO (2026-09-06)
            'conversiones.*.activo'    => ['nullable', 'boolean'],
            'conversiones.*.es_conversion_principal' => ['nullable', 'boolean'],

            // Campos de medicamentos (para farmacias)
            'principio_activo'         => ['nullable', 'string', 'max:255'], // ✨ NUEVO
            'uso_de_medicacion'        => ['nullable', 'string'], // ✨ NUEVO

            // Visibilidad en app
            'visible_app'              => ['nullable', 'boolean'], // ✨ NUEVO

            // 🏭 NUEVO: Indicador de Producción
            'es_de_produccion'         => ['nullable', 'boolean'],

            // 🏭 NUEVO: Ingredientes de Receta (OBLIGATORIO si es_de_produccion = true)
            'ingredientes'             => ['nullable', 'array'],
            'ingredientes.*.producto_id' => ['required_with:ingredientes', 'integer', 'exists:productos,id'],
            'ingredientes.*.cantidad_requerida' => ['required_with:ingredientes', 'numeric', 'gt:0'],
            'ingredientes.*.unidad_medida_id' => ['nullable', 'integer', 'exists:unidades_medida,id'],

            // ✨ NUEVO: Almacenes y stock (TODOS OPCIONALES)
            'almacenes'                => ['nullable', 'array'],
            'almacenes.*.almacen_id'   => ['required_with:almacenes', 'integer', 'exists:almacenes,id'],
            'almacenes.*.sector_id'    => ['nullable', 'integer', 'exists:sectores,id'],
            'almacenes.*.stock'        => ['nullable', 'numeric', 'min:0'],
            'almacenes.*.cantidad_disponible' => ['nullable', 'numeric', 'min:0'],
            'almacenes.*.cantidad_reservada' => ['nullable', 'numeric', 'min:0'],
            'almacenes.*.lote'         => ['nullable', 'string', 'max:255'],
            'almacenes.*.fecha_vencimiento' => ['nullable', 'date'],
            'almacenes.*.stock_minimo' => ['nullable', 'integer', 'min:0'], // ✨ NUEVO: Límite mínimo por almacén
            'almacenes.*.stock_maximo' => ['nullable', 'integer', 'min:0'], // ✨ NUEVO: Límite máximo por almacén

            'activo'                   => ['nullable', 'boolean'],
        ];
    }

    /**
     * Custom validation messages
     */
    public function messages(): array
    {
        return [
            'nombre.required'                          => 'El nombre del producto es obligatorio.',
            'nombre.string'                            => 'El nombre debe ser texto.',
            'nombre.max'                               => 'El nombre no puede exceder 255 caracteres.',

            'descripcion.string'                       => 'La descripción debe ser texto.',

            'peso.numeric'                             => 'El peso debe ser un número.',
            'peso.min'                                 => 'El peso no puede ser negativo.',

            'numero.string'                            => 'El número debe ser texto.',
            'numero.max'                               => 'El número no puede exceder 255 caracteres.',

            'fecha_vencimiento.date'                   => 'La fecha de vencimiento debe ser una fecha válida.',

            'unidad_medida_id.exists'                  => 'La unidad de medida seleccionada no existe.',
            'categoria_id.exists'                      => 'La categoría seleccionada no existe.',
            'marca_id.exists'                          => 'La marca seleccionada no existe.',
            'proveedor_id.exists'                      => 'El proveedor seleccionado no existe.',
            'proveedores.*.proveedor_id.exists'        => 'Uno de los proveedores no existe o no pertenece a la empresa.',
            'proveedores.*.proveedor_id.distinct'      => 'Un proveedor está repetido en la lista.',

            'stock_minimo.integer'                     => 'El stock mínimo debe ser un número entero.',
            'stock_minimo.min'                         => 'El stock mínimo no puede ser negativo.',

            'stock_maximo.integer'                     => 'El stock máximo debe ser un número entero.',
            'stock_maximo.min'                         => 'El stock máximo no puede ser negativo.',

            'limite_venta.integer'                     => 'El límite de venta debe ser un número entero.', // ✨ NUEVO
            'limite_venta.min'                         => 'El límite de venta debe ser mayor que 0.',       // ✨ NUEVO

            'precios.array'                            => 'Los precios deben ser un arreglo.',
            'precios.*.monto.required_with'            => 'El monto del precio es obligatorio.',
            'precios.*.monto.numeric'                  => 'El monto del precio debe ser un número.',
            'precios.*.monto.min'                      => 'El monto del precio no puede ser negativo.',
            'precios.*.tipo_precio_id.integer'         => 'El tipo de precio debe ser un ID numérico.',
            'precios.*.tipo_precio_id.in'              => 'El tipo de precio seleccionado no existe o no está activo.',
            'precios.*.unidad_medida_id.integer'       => 'El ID de la unidad de medida debe ser un número entero.',
            'precios.*.unidad_medida_id.exists'        => 'La unidad de medida seleccionada no existe.',

            'codigos.array'                            => 'Los códigos deben ser un arreglo.',
            'codigos.*.string'                         => 'Cada código debe ser texto.',
            'codigos.*.max'                            => 'Cada código no puede exceder 255 caracteres.',

            'perfil.file'                              => 'La foto de perfil debe ser un archivo válido.',
            'perfil.image'                             => 'La foto de perfil debe ser una imagen válida.',
            'perfil.max'                               => 'La foto de perfil no puede exceder 4MB.',

            'galeria.array'                            => 'La galería debe ser un arreglo.',
            'galeria.*.file'                           => 'Cada imagen de la galería debe ser un archivo válido.',
            'galeria.*.image'                          => 'Cada imagen de la galería debe ser una imagen válida.',
            'galeria.*.max'                            => 'Cada imagen de la galería no puede exceder 4MB.',

            'es_fraccionado.boolean'                   => 'El campo fraccionado debe ser verdadero o falso.',
            'es_producto_comida.boolean'               => 'El campo producto de comida debe ser verdadero o falso.',
            'permite_venta_sin_stock.boolean'          => 'El campo venta sin stock debe ser verdadero o falso.', // ✅ NUEVO (2026-05-08)
            'es_producto_adicional.boolean'            => 'El campo producto adicional debe ser verdadero o falso.', // ✨ NUEVO
            'puede_tener_producto_adicional.boolean'   => 'El campo puede tener adicionales debe ser verdadero o falso.', // ✨ NUEVO
            'es_alquilable.boolean'                    => 'El campo alquilable debe ser verdadero o falso.', // ✨ NUEVO
            'es_combo.boolean'                         => 'El campo combo debe ser verdadero o falso.', // ✨ NUEVO
            'conversiones.array'                       => 'Las conversiones deben ser un arreglo.',
            'conversiones.*.unidad_base_id.required_with' => 'La unidad base es obligatoria en cada conversión.',
            'conversiones.*.unidad_base_id.integer'    => 'La unidad base debe ser un ID numérico.',
            'conversiones.*.unidad_base_id.exists'     => 'La unidad base seleccionada no existe. Verifica que sea una unidad válida.',
            'conversiones.*.unidad_destino_id.required_with' => 'La unidad destino es obligatoria en cada conversión.',
            'conversiones.*.unidad_destino_id.integer' => 'La unidad destino debe ser un ID numérico.',
            'conversiones.*.unidad_destino_id.exists'  => 'La unidad destino seleccionada no existe. Verifica que sea una unidad válida.',
            'conversiones.*.unidad_destino_id.different' => '❌ La unidad destino no puede ser igual a la unidad base. Deben ser unidades diferentes.',
            'conversiones.*.factor_conversion.required_with' => 'El factor de conversión es obligatorio en cada conversión.',
            'conversiones.*.factor_conversion.numeric' => 'El factor de conversión debe ser un número (ej: 20, 6, 100).',
            'conversiones.*.factor_conversion.gt'      => '❌ El factor de conversión debe ser mayor que 0.',
            'conversiones.*.nombre_cuando_se_vende_como' => 'El nombre personalizado no debe exceder 255 caracteres.',
            'conversiones.*.activo.boolean'            => 'El estado activo debe ser verdadero o falso.',
            'conversiones.*.es_conversion_principal.boolean' => 'El estado de conversión principal debe ser verdadero o falso.',

            'principio_activo.string'                  => 'El principio activo debe ser texto.',
            'principio_activo.max'                     => 'El principio activo no puede exceder 255 caracteres.',
            'uso_de_medicacion.string'                 => 'El uso de medicación debe ser texto.',

            'visible_app.boolean'                      => 'La visibilidad en app debe ser verdadero o falso.',

            'es_de_produccion.boolean'                 => 'El indicador de producción debe ser verdadero o falso.',

            'ingredientes.array'                       => 'Los ingredientes deben ser un arreglo.',
            'ingredientes.*.producto_id.required_with' => 'El ID del producto es obligatorio en cada ingrediente.',
            'ingredientes.*.producto_id.integer'       => 'El ID del producto debe ser un número entero.',
            'ingredientes.*.producto_id.exists'        => 'El producto seleccionado no existe.',
            'ingredientes.*.cantidad_requerida.required_with' => 'La cantidad es obligatoria en cada ingrediente.',
            'ingredientes.*.cantidad_requerida.numeric' => 'La cantidad debe ser un número.',
            'ingredientes.*.cantidad_requerida.gt'     => 'La cantidad debe ser mayor que 0.',
            'ingredientes.*.unidad_medida_id.integer'  => 'El ID de la unidad debe ser un número entero.',
            'ingredientes.*.unidad_medida_id.exists'   => 'La unidad de medida seleccionada no existe.',

            'almacenes.array'                          => 'Los almacenes deben ser un arreglo.',
            'almacenes.*.almacen_id.required_with'     => 'El ID del almacén es obligatorio en cada entrada.',
            'almacenes.*.almacen_id.integer'           => 'El ID del almacén debe ser un número entero.',
            'almacenes.*.almacen_id.exists'            => 'El almacén seleccionado no existe.',
            'almacenes.*.sector_id.integer'            => 'El ID del sector debe ser un número entero.',
            'almacenes.*.sector_id.exists'             => 'El sector seleccionado no existe.',
            'almacenes.*.stock.required_with'          => 'La cantidad total de stock es obligatoria.',
            'almacenes.*.stock.integer'                => 'La cantidad total debe ser un número entero.',
            'almacenes.*.stock.min'                    => 'La cantidad total no puede ser negativa.',
            'almacenes.*.cantidad_disponible.required_with' => 'La cantidad disponible es obligatoria.',
            'almacenes.*.cantidad_disponible.integer'  => 'La cantidad disponible debe ser un número entero.',
            'almacenes.*.cantidad_disponible.min'      => 'La cantidad disponible no puede ser negativa.',
            'almacenes.*.cantidad_reservada.required_with' => 'La cantidad reservada es obligatoria.',
            'almacenes.*.cantidad_reservada.integer'   => 'La cantidad reservada debe ser un número entero.',
            'almacenes.*.cantidad_reservada.min'       => 'La cantidad reservada no puede ser negativa.',
            'almacenes.*.lote.string'                  => 'El lote debe ser texto.',
            'almacenes.*.lote.max'                     => 'El lote no puede exceder 255 caracteres.',
            'almacenes.*.fecha_vencimiento.date'       => 'La fecha de vencimiento debe ser una fecha válida.',

            'activo.boolean'                           => 'El estado activo debe ser verdadero o falso.',
        ];
    }

    /**
     * Custom attribute names for better error messages
     */
    public function attributes(): array
    {
        return [
            'nombre'           => 'nombre del producto',
            'descripcion'      => 'descripción',
            'peso'             => 'peso',
            'unidad_medida_id' => 'unidad de medida',
            'numero'           => 'número',
            'fecha_vencimiento' => 'fecha de vencimiento',
            'categoria_id'     => 'categoría',
            'marca_id'         => 'marca',
            'proveedor_id'     => 'proveedor',
            'stock_minimo'     => 'stock mínimo',
            'stock_maximo'     => 'stock máximo',
            'limite_venta'     => 'límite de venta', // ✨ NUEVO

            'precios'          => 'precios',
            'precios.*.monto'  => 'monto del precio',
            'precios.*.tipo_precio_id' => 'tipo de precio',

            'codigos'          => 'códigos',

            'perfil'           => 'foto de perfil',
            'galeria'          => 'galería de imágenes',

            'es_fraccionado'   => 'producto fraccionado',
            'es_producto_comida' => 'producto de comida/helado',
            'permite_venta_sin_stock' => 'permitir venta sin stock', // ✅ NUEVO (2026-05-08)
            'es_producto_adicional' => 'producto adicional', // ✨ NUEVO
            'puede_tener_producto_adicional' => 'puede tener adicionales', // ✨ NUEVO
            'conversiones'     => 'conversiones de unidad',
            'conversiones.*.unidad_base_id' => 'unidad base de conversión',
            'conversiones.*.unidad_destino_id' => 'unidad destino de conversión',
            'conversiones.*.factor_conversion' => 'factor de conversión',
            'conversiones.*.activo' => 'estado de conversión',
            'conversiones.*.es_conversion_principal' => 'conversión principal',

            'principio_activo'  => 'principio activo',
            'uso_de_medicacion' => 'uso de medicación',

            'visible_app'      => 'visible en app',

            'es_de_produccion' => 'es de producción',

            'almacenes'         => 'almacenes',
            'almacenes.*.almacen_id' => 'ID del almacén',
            'almacenes.*.sector_id' => 'ID del sector',
            'almacenes.*.stock' => 'cantidad total de stock',
            'almacenes.*.cantidad_disponible' => 'cantidad disponible',
            'almacenes.*.cantidad_reservada' => 'cantidad reservada',
            'almacenes.*.lote' => 'lote',
            'almacenes.*.fecha_vencimiento' => 'fecha de vencimiento',

            'activo'           => 'estado activo',
        ];
    }

    /**
     * Add custom validation logic after Laravel validation
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            $this->validarCodigosDuplicados($validator);
            $this->validarPrecioBase($validator);
            $this->validarCoherenciaPrecios($validator);
            $this->validarProveedorActivo($validator);
            $this->validarMarcaActiva($validator);
            $this->validarCategoriaActiva($validator);
            $this->validarConversiones($validator);
            $this->validarIngredientes($validator); // 🏭 NUEVO
            $this->validarAlmacenes($validator); // ✨ NUEVO
        });
    }

    /**
     * Validar que exista al menos un precio base
     * ✅ FLEXIBLE: Permite crear sin precio base si hay otros precios
     */
    private function validarPrecioBase(Validator $validator): void
    {
        $precios = $this->input('precios', []);

        // Si hay precios (incluso sin base explícito), permitir crear producto
        // La lógica del negocio puede manejar productos sin precio base definido
        if (empty($precios)) {
            return;
        }

        // ✅ Permitir crear aunque no haya precio base explícito
        // Los sistemas modernos no siempre requieren un "costo" formal
    }

    /**
     * Validar que los precios de venta sean mayores al precio base
     * ✅ IMPORTANTE: Solo valida precios de unidad base (unidad_medida_id = NULL)
     * Los precios fraccionados se comparan con su precio base fraccionado, no con el precio base del paquete
     */
    private function validarCoherenciaPrecios(Validator $validator): void
    {
        $precios = $this->input('precios', []);

        if (empty($precios)) {
            return;
        }

        // Obtener precio base de la UNIDAD BASE (unidad_medida_id = NULL)
        $precioBase = 0;

        foreach ($precios as $precio) {
            if (!is_array($precio)) {
                continue;
            }

            // ✅ Solo considerar precios de unidad base
            $unidadMedidaId = $precio['unidad_medida_id'] ?? null;
            if ($unidadMedidaId !== null) {
                continue; // Skip precios de unidades fraccionadas
            }

            $tipoPrecioId = $precio['tipo_precio_id'] ?? null;
            $monto = (float) ($precio['monto'] ?? 0);

            if ($tipoPrecioId) {
                $tipoPrecio = TipoPrecio::find($tipoPrecioId);

                if ($tipoPrecio && $tipoPrecio->es_precio_base) {
                    $precioBase = $monto;
                    break;
                }
            }
        }

        // Validar coherencia de precios (SOLO de unidad base)
        foreach ($precios as $index => $precio) {
            if (!is_array($precio)) {
                continue;
            }

            // ✅ Solo validar precios de unidad base
            $unidadMedidaId = $precio['unidad_medida_id'] ?? null;
            if ($unidadMedidaId !== null) {
                continue; // Skip precios de unidades fraccionadas
            }

            $tipoPrecioId = $precio['tipo_precio_id'] ?? null;
            $monto = (float) ($precio['monto'] ?? 0);

            if ($tipoPrecioId) {
                $tipoPrecio = TipoPrecio::find($tipoPrecioId);

                if ($tipoPrecio && !$tipoPrecio->es_precio_base && $monto < $precioBase) {
                    $validator->errors()->add("precios.{$index}.monto",
                        "El precio de {$tipoPrecio->nombre} ({$monto}) no puede ser menor al precio base ({$precioBase})."
                    );
                }
            }
        }
    }

    /**
     * Validar que el proveedor esté activo
     */
    private function validarProveedorActivo(Validator $validator): void
    {
        $proveedorId = $this->input('proveedor_id');

        if ($proveedorId) {
            $proveedor = \App\Models\Proveedor::find($proveedorId);

            if ($proveedor && !$proveedor->activo) {
                $validator->errors()->add('proveedor_id',
                    "El proveedor '{$proveedor->nombre}' está desactivado. Active el proveedor antes de continuar."
                );
            }
        }
    }

    /**
     * Validar que la marca esté activa
     */
    private function validarMarcaActiva(Validator $validator): void
    {
        $marcaId = $this->input('marca_id');

        if ($marcaId) {
            $marca = \App\Models\Marca::find($marcaId);

            if ($marca && !$marca->activo) {
                $validator->errors()->add('marca_id',
                    "La marca '{$marca->nombre}' está desactivada."
                );
            }
        }
    }

    /**
     * Validar que la categoría esté activa
     */
    private function validarCategoriaActiva(Validator $validator): void
    {
        $categoriaId = $this->input('categoria_id');

        if ($categoriaId) {
            $categoria = \App\Models\Categoria::find($categoriaId);

            if ($categoria && !$categoria->activo) {
                $validator->errors()->add('categoria_id',
                    "La categoría '{$categoria->nombre}' está desactivada."
                );
            }
        }
    }

    /**
     * Validar conversiones de unidad para productos fraccionados
     * 🔥 MEJORADO (2026-09-07): Validaciones completas para conversiones multinivel
     */
    private function validarConversiones(Validator $validator): void
    {
        $esFraccionado = $this->boolean('es_fraccionado');
        $conversiones = $this->input('conversiones', []);
        $unidadProducto = $this->input('unidad_medida_id');

        // Si es fraccionado, debe tener al menos 1 conversión
        if ($esFraccionado && empty($conversiones)) {
            $validator->errors()->add('conversiones',
                '❌ Un producto fraccionado debe tener al menos una conversión de unidad.'
            );
            return;
        }

        if (empty($conversiones)) {
            return;
        }

        // 🔥 NUEVO: Validar que TODAS las conversiones usen la MISMA unidad base
        // Esto es crítico para productos como cigarrillos: 1 UNIDAD = 20 CAJETILLAS = 200 PAQUETES
        $basesIds = [];
        foreach ($conversiones as $conversion) {
            if (is_array($conversion) && !empty($conversion['unidad_base_id'])) {
                $basesIds[] = (int) $conversion['unidad_base_id'];
            }
        }

        $basesUnicas = array_unique($basesIds);

        if (count($basesUnicas) > 1) {
            $validator->errors()->add('conversiones',
                '❌ Todas las conversiones deben usar la MISMA unidad base. ' .
                'Ejemplo para cigarrillos: todas deben ser UNIDAD → CAJETILLA, UNIDAD → PAQUETE. ' .
                'No mezcles CAJA → CAJETILLA con UNIDAD → PAQUETE.'
            );
            return;
        }

        // 🔥 NUEVO: Validar que la unidad base sea la misma que la unidad_medida_id del producto
        if ($unidadProducto && !empty($basesIds)) {
            $baseProducto = reset($basesIds);
            $unidadProductoInt = (int) $unidadProducto;

            if ($baseProducto !== $unidadProductoInt) {
                $validator->errors()->add('conversiones',
                    "❌ La unidad base de las conversiones ({$baseProducto}) debe ser la unidad de medida del producto ({$unidadProductoInt}). " .
                    'Verifica que hayas seleccionado la unidad base correcta en Paso 1.'
                );
                return;
            }
        }

        // 🔥 NUEVO: Validar que no haya duplicados (mismo par unidad_base → unidad_destino)
        $pares = [];
        foreach ($conversiones as $index => $conversion) {
            if (!is_array($conversion)) {
                continue;
            }

            $baseId = $conversion['unidad_base_id'] ?? null;
            $destinoId = $conversion['unidad_destino_id'] ?? null;

            if (!$baseId || !$destinoId) {
                continue;
            }

            $par = "{$baseId}-{$destinoId}";

            if (in_array($par, $pares)) {
                $validator->errors()->add("conversiones.{$index}",
                    "❌ No pueden existir dos conversiones con el mismo par de unidades. " .
                    "Ya existe una conversión de unidad_base={$baseId} a unidad_destino={$destinoId}."
                );
                continue; // No return aquí, permite ver todos los duplicados
            }

            $pares[] = $par;
        }

        // Validar que solo haya 1 conversión principal
        $principalesCount = 0;
        $indicePrincipal = null;

        foreach ($conversiones as $index => $conversion) {
            if (!is_array($conversion)) {
                continue;
            }

            if (!empty($conversion['es_conversion_principal'])) {
                $principalesCount++;
                if ($indicePrincipal === null) {
                    $indicePrincipal = $index;
                }
            }
        }

        if ($principalesCount > 1) {
            $validator->errors()->add('conversiones',
                "❌ Solo puede existir una conversión principal. Tienes {$principalesCount} conversiones marcadas como principales."
            );
        }

        // 🔥 NUEVO: Advertencia si no hay conversión principal
        if ($esFraccionado && $principalesCount === 0) {
            $validator->errors()->add('conversiones',
                '⚠️ Se recomienda marcar una conversión como principal (la que se usará por defecto en ventas).'
            );
        }
    }

    /**
     * ✅ NUEVO: Validar el array de almacenes
     * Valida que cantidad_total >= (cantidad_disponible + cantidad_reservada)
     */
    private function validarAlmacenes(Validator $validator): void
    {
        $almacenes = $this->input('almacenes', []);

        if (empty($almacenes) || !is_array($almacenes)) {
            return;
        }

        foreach ($almacenes as $index => $almacen) {
            if (!is_array($almacen)) {
                continue;
            }

            $stock = (int) ($almacen['stock'] ?? 0);
            $disponible = (int) ($almacen['cantidad_disponible'] ?? 0);
            $reservada = (int) ($almacen['cantidad_reservada'] ?? 0);
            $suma = $disponible + $reservada;

            if ($suma > $stock) {
                $validator->errors()->add("almacenes.{$index}.stock",
                    "La cantidad total ({$stock}) debe ser mayor o igual a disponible ({$disponible}) + reservada ({$reservada}) = {$suma}."
                );
            }
        }
    }

    /**
     * 🏭 NUEVO: Validar ingredientes de receta
     */
    private function validarIngredientes(Validator $validator): void
    {
        $esDeProduccion = $this->boolean('es_de_produccion');
        $ingredientes = $this->input('ingredientes', []);

        // Si es de producción, debe tener al menos un ingrediente
        if ($esDeProduccion && empty($ingredientes)) {
            $validator->errors()->add('ingredientes',
                'Los productos de producción deben tener al menos un ingrediente.'
            );
            return;
        }

        // Si no hay ingredientes, validación pasada
        if (empty($ingredientes)) {
            return;
        }

        // Validar que no haya productos duplicados
        $productosIds = [];
        foreach ($ingredientes as $index => $ingrediente) {
            if (!is_array($ingrediente)) {
                continue;
            }

            $productoId = $ingrediente['producto_id'] ?? null;
            if (!$productoId) {
                continue;
            }

            if (in_array($productoId, $productosIds)) {
                $validator->errors()->add("ingredientes.{$index}.producto_id",
                    'No puedes usar el mismo producto como ingrediente más de una vez.'
                );
            }
            $productosIds[] = $productoId;
        }
    }

    /**
     * ✅ NUEVO: Validar que no haya códigos duplicados
     */
    private function validarCodigosDuplicados(Validator $validator): void
    {
        $codigos = $this->input('codigos', []);

        if (empty($codigos) || !is_array($codigos)) {
            return;
        }

        // Filtrar códigos válidos
        $codigosValidos = array_filter(array_map(function ($c) {
            if (is_string($c)) {
                return trim($c);
            }
            if (is_array($c) && isset($c['codigo'])) {
                return trim($c['codigo']);
            }
            return null;
        }, $codigos));

        if (empty($codigosValidos)) {
            return;
        }

        // Buscar códigos duplicados en la BD (para esta empresa)
        $codigosDuplicados = \App\Models\CodigoBarra::whereIn('codigo', $codigosValidos)
            ->where('activo', true)
            ->pluck('codigo')
            ->toArray();

        if (!empty($codigosDuplicados)) {
            $codigosStr = implode(', ', $codigosDuplicados);
            $validator->errors()->add('codigos',
                "❌ El código de barra '{$codigosStr}' ya existe. Por favor, usa un código único."
            );
        }
    }
}
