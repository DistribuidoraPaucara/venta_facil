<?php
namespace App\Http\Controllers;

use App\Helpers\ApiResponse;
use App\Http\Requests\StoreProductoRequest;
use App\Http\Requests\UpdateProductoRequest;
use App\Models\Almacen;
use App\Models\CargoCSVProducto;
use App\Models\Categoria;
use App\Models\CodigoBarra;
use App\Models\Empresa;
use App\Models\HistorialPrecio;
use App\Models\ImagenProducto;
use App\Models\Marca;
use App\Models\MovimientoInventario;
use App\Models\PrecioProducto;
use App\Models\Producto;
use App\Models\ProductoProveedor;
use App\Models\Proveedor;
use App\Models\Receta;
use App\Models\RecetaIngrediente;
use App\Models\StockLimite;
use App\Models\Sector;
use App\Models\StockProducto;
use App\Models\TipoAjusteInventario;
use App\Models\TipoPrecio;
use App\Models\UnidadMedida;
use App\Services\Compra\ProductoProveedorService;
use App\Services\ComboComposicionService;
use App\Services\ComboStockService;
use App\Services\ProductoStockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;

class ProductoController extends Controller
{
    // ✅ Cache del tipo de precio de venta para evitar múltiples queries
    private static $tipoPrecioVentaCache = null;

    /**
     * Obtiene el ID del tipo de precio de venta de la empresa del usuario
     * Se cachea para evitar N+1 queries
     */
    private function getTipoPrecioVentaId(): int
    {
        if (self::$tipoPrecioVentaCache === null) {
            // ✨ NUEVO: Filtrar por empresa del usuario autenticado
            $empresaId = auth()->user()?->empresa_id;
            $tipoPrecio = TipoPrecio::where('codigo', 'VENTA')
                ->where('empresa_id', $empresaId)
                ->first();

            if (! $tipoPrecio) {
                // ✨ Fallback: buscar sin filtro de empresa (para compatibilidad)
                $tipoPrecio = TipoPrecio::where('codigo', 'VENTA')->first();
            }

            if (! $tipoPrecio) {
                Log::error('❌ Tipo de precio VENTA no encontrado en la BD', [
                    'empresa_id' => $empresaId,
                ]);
                throw new \Exception('Tipo de precio VENTA no encontrado en la base de datos');
            }
            self::$tipoPrecioVentaCache = $tipoPrecio->id;
        }
        return self::$tipoPrecioVentaCache;
    }

    /**
     * DELETE /api/productos/stock/{stockProducto}
     * Elimina (soft delete) un registro de stock_productos vacío, ej. un lote duplicado.
     * Soft delete: movimientos_inventario conserva su referencia (FK) y el historial queda intacto.
     */
    public function eliminarStockProducto(Request $request, StockProducto $stockProducto): JsonResponse
    {
        // El scope de empresa de Producto impide eliminar stock de otra empresa
        $producto = Producto::find($stockProducto->producto_id);
        if (! $producto) {
            return ApiResponse::error('Registro de stock no encontrado', 404);
        }

        $cantidad   = (float) $stockProducto->cantidad;
        $disponible = (float) $stockProducto->cantidad_disponible;
        $reservada  = (float) $stockProducto->cantidad_reservada;
        // forzar=true: permite eliminar un lote con stock, dejándolo antes en 0 con una SALIDA_AJUSTE
        $forzar     = $request->boolean('forzar');

        // Lo reservado pertenece a proformas/pedidos: nunca se elimina de forma forzada
        if ($reservada != 0) {
            return ApiResponse::error(
                "No se puede eliminar: el lote tiene {$reservada} unidad(es) reservada(s) para proformas o pedidos. Libera la reserva primero.",
                422
            );
        }

        if (($cantidad != 0 || $disponible != 0) && ! $forzar) {
            return ApiResponse::error(
                "No se puede eliminar: el lote aún tiene stock (total {$cantidad}, disponible {$disponible}, reservada {$reservada}). Déjalo en 0 antes de eliminarlo.",
                422
            );
        }

        try {
            DB::transaction(function () use ($stockProducto, $cantidad) {
                // Registrar la salida del stock que tenía para que el inventario y el historial cuadren
                if ($cantidad != 0) {
                    MovimientoInventario::registrar(
                        StockProducto::lockForUpdate()->findOrFail($stockProducto->id),
                        -$cantidad,
                        MovimientoInventario::TIPO_SALIDA_AJUSTE,
                        "Eliminación del lote #{$stockProducto->id}" . ($stockProducto->lote ? " ({$stockProducto->lote})" : ' (sin lote)'),
                        null,
                        auth()->id(),
                        referenciaTipo: 'eliminacion_lote',
                        referenciaId: $stockProducto->id
                    );
                }

                $stockProducto->delete();
            });
        } catch (\Exception $e) {
            Log::error('❌ Error al eliminar lote', ['stock_producto_id' => $stockProducto->id, 'error' => $e->getMessage()]);

            return ApiResponse::error('No se pudo eliminar el lote: ' . $e->getMessage(), 422);
        }

        Log::info('🗑️ StockProducto eliminado (soft delete)', [
            'stock_producto_id' => $stockProducto->id,
            'producto_id'       => $stockProducto->producto_id,
            'almacen_id'        => $stockProducto->almacen_id,
            'lote'              => $stockProducto->lote,
            'cantidad_ajustada' => $cantidad,
            'user_id'           => auth()->id(),
        ]);

        return ApiResponse::success(
            ['id' => $stockProducto->id, 'cantidad_ajustada' => $cantidad],
            $cantidad != 0 ? "Lote eliminado (se registró la salida de {$cantidad})" : 'Lote eliminado'
        );
    }

    public function historialPrecios(Request $request, Producto $producto): JsonResponse
    {
        // ✅ NUEVO (2026-10-30): ?incluir_inactivos=1 incluye el historial de precios quitados o reemplazados
        $incluirInactivos = $request->boolean('incluir_inactivos');

        $producto->load(['precios' => function ($q) use ($incluirInactivos) {
            $q->when(! $incluirInactivos, fn($q) => $q->where('activo', true))
                ->with(['tipoPrecio', 'unidadMedida', 'historialPrecios' => function ($h) {
                    $h->orderByDesc('fecha_cambio');
                }]);
        }]);
        $historial = [];
        foreach ($producto->precios as $precio) {
            foreach ($precio->historialPrecios as $h) {
                $historial[] = [
                    'id'                 => $h->id,
                    'precio_producto_id' => $precio->id,
                    'precio_activo'      => (bool) $precio->activo,
                    'unidad_medida'      => $precio->unidadMedida?->nombre,
                    'tipo_precio_id'     => $precio->tipo_precio_id,
                    'tipo_precio_nombre' => $precio->tipoPrecio?->nombre,
                    'valor_anterior'     => $h->valor_anterior,
                    'valor_nuevo'        => $h->valor_nuevo,
                    'fecha_cambio'       => $h->fecha_cambio?->format('Y-m-d H:i'),
                    'motivo'             => $h->motivo,
                    'usuario'            => $h->usuario,
                    'porcentaje_cambio'  => $h->porcentaje_cambio,
                ];
            }
        }

        // Todos los tipos de precio juntos, del cambio más reciente al más antiguo
        usort($historial, fn($a, $b) => [$b['fecha_cambio'], $b['id']] <=> [$a['fecha_cambio'], $a['id']]);

        return ApiResponse::success($historial);
    }

    public function index(Request $request): Response
    {
        $q           = (string) $request->string('q');
        $categoriaId = $request->integer('categoria_id');
        $marcaId     = $request->integer('marca_id');
        $proveedorId = $request->integer('proveedor_id');
        $sectorId    = $request->integer('sector_id'); // ✨ NUEVO: Filtro de sector
        $sinPrecio   = $request->boolean('sin_precio');
        $visibleApp  = $request->has('visible_app') ? $request->boolean('visible_app') : null; // ✨ NUEVO
        $esFraccionado = $request->filled('es_fraccionado') ? $request->boolean('es_fraccionado') : null;
        $activo      = $request->filled('activo') ? $request->boolean('activo') : null; // null = activos e inactivos
        $orderBy     = $request->string('order_by')->toString();
        $orderDir    = strtolower($request->string('order_dir')->toString()) === 'asc' ? 'asc' : 'desc';

        $allowedOrder   = ['id' => 'productos.id', 'nombre' => 'productos.nombre', 'precio_base' => 'precio_base', 'fecha_creacion' => 'productos.fecha_creacion', 'stock_total' => 'stock_total_calc', 'es_fraccionado' => 'productos.es_fraccionado'];
        $orderColumnRaw = $allowedOrder[$orderBy] ?? 'productos.id';

        $userEmpresaId = auth()->user()?->empresa_id;
        $items         = Producto::query()
        // ✨ NUEVO: Filtrar por empresa del usuario (si tiene empresa_id asignada)
        // Si es admin sin empresa_id, mostrar todos los productos
            ->when($userEmpresaId, fn($q) => $q->where('productos.empresa_id', $userEmpresaId))
            ->with([
                'categoria:id,nombre',
                'marca:id,nombre',
                'proveedor:id,nombre,razon_social',
                'unidad:id,codigo,nombre',
                // ✨ NUEVO: Cargar stock_limites con información de sector y almacén
                'stockLimites' => function ($q) {
                    $q->select('id', 'producto_id', 'almacen_id', 'sector_id', 'stock_minimo', 'stock_maximo')
                      ->with([
                          'sector:id,nombre',
                          'almacen:id,nombre',
                      ]);
                },
                // Cargar todas las imágenes para poder mostrar galería en modal rápido
                'imagenes:id,producto_id,url,es_principal,orden',
                // Cargar todos los precios activos (no sólo el base) para modal rápido
                'precios'      => function ($q) {
                    $q->where('activo', true)
                        ->select('id', 'producto_id', 'nombre', 'precio', 'es_precio_base', 'tipo_precio_id', 'activo');
                },
                // Códigos de barra activos para modal rápido
                'codigosBarra' => function ($q) {
                    $q->where('activo', true)
                        ->orderByDesc('es_principal')
                        ->select('id', 'producto_id', 'codigo', 'tipo', 'es_principal', 'activo');
                },
                'stock:producto_id,cantidad,cantidad_disponible',
            ])
            ->when($q, function ($qq) use ($q) {
                $q           = trim($q);
                $searchLower = mb_strtolower($q);
                $like        = "%$searchLower%";
                // El ID solo coincide EXACTO (97 no trae 197 ni 970). Antes se usaba CAST(id AS CHAR), que en
                // PostgreSQL recorta a 1 carácter ("9"), así que la búsqueda por ID nunca encontraba nada.
                $idExacto    = ctype_digit($q) && strlen($q) <= 18 ? (int) $q : null;

                $qq->where(function ($sub) use ($like, $idExacto) {
                    $sub->when($idExacto !== null, fn($s) => $s->orWhere('productos.id', $idExacto))
                        ->orWhereRaw('LOWER(productos.sku) like ?', [$like])
                        ->orWhereRaw('LOWER(productos.nombre) like ?', [$like])
                        ->orWhereRaw('LOWER(productos.descripcion) like ?', [$like])
                        ->orWhereHas('codigosBarra', fn($c) => $c->whereRaw('LOWER(codigo) like ?', [$like]))
                        ->orWhereHas('proveedor', fn($p) => $p->whereRaw('LOWER(nombre) like ?', [$like]));
                })
                // 📊 Prioridad: ID exacto > SKU o código de barras exactos > nombre que empieza con el texto
                //    > SKU parcial > nombre parcial > descripción > resto (código parcial / proveedor)
                    ->orderByRaw("
                    CASE
                        WHEN productos.id = ? THEN 9
                        WHEN LOWER(productos.sku) = ? THEN 8
                        WHEN EXISTS (SELECT 1 FROM codigos_barra cb WHERE cb.producto_id = productos.id AND LOWER(cb.codigo) = ?) THEN 7
                        WHEN LOWER(productos.nombre) LIKE ? THEN 6
                        WHEN LOWER(productos.sku) LIKE ? THEN 5
                        WHEN LOWER(productos.nombre) LIKE ? THEN 4
                        WHEN LOWER(productos.descripcion) LIKE ? THEN 3
                        ELSE 1
                    END DESC, productos.nombre ASC
                ", [$idExacto ?? -1, $searchLower, $searchLower, "$searchLower%", $like, $like, $like]);
            })
            ->when($categoriaId, fn($qq) => $qq->where('productos.categoria_id', $categoriaId))
            ->when($marcaId, fn($qq) => $qq->where('productos.marca_id', $marcaId))
            ->when($proveedorId, fn($qq) => $qq->where('productos.proveedor_id', $proveedorId))
            ->when($sinPrecio, function ($qq) {
                $qq->whereDoesntHave('precios', function ($precioQuery) {
                    $precioQuery->where('activo', true)
                        ->where('precio', '>', 0);
                });
            })
            ->when($visibleApp !== null, fn($qq) => $qq->where('productos.visible_app', $visibleApp)) // ✨ NUEVO
            ->when($esFraccionado !== null, fn($qq) => $qq->where('productos.es_fraccionado', $esFraccionado))
            ->when($activo !== null, fn($qq) => $qq->where('productos.activo', $activo))
            ->when($sectorId, function ($qq) use ($sectorId) {
                // ✨ NUEVO: Filtrar por sector mediante stock_limites
                $qq->whereHas('stockLimites', function ($q) use ($sectorId) {
                    $q->where('sector_id', $sectorId);
                });
            })
            ->select('productos.*')
            ->leftJoinSub(
                'select producto_id, sum(cantidad) as stock_total_calc, sum(cantidad_disponible) as stock_disponible_calc from stock_productos where deleted_at is null group by producto_id',
                'stock_totales',
                'stock_totales.producto_id',
                '=',
                'productos.id'
            )
            ->addSelect(
                DB::raw('coalesce(stock_totales.stock_total_calc,0) as stock_total_calc'),
                DB::raw('coalesce(stock_totales.stock_disponible_calc,0) as stock_disponible_calc')
            )
        // 📊 Solo aplicar ordenamiento personalizado si NO hay búsqueda
            ->when(! $q, fn($qq) => $qq->orderBy($orderColumnRaw === 'precio_base' ? DB::raw('(select precio from precios_producto p where p.producto_id = productos.id and p.activo = true and p.es_precio_base = true limit 1)') : $orderColumnRaw, $orderDir))
            ->paginate(12)
            ->through(function ($producto) {
                // Perfil y galería
                $perfil  = $producto->imagenes->firstWhere('es_principal', true) ?: $producto->imagenes->first();
                $galeria = $producto->imagenes->where('id', '!=', optional($perfil)->id)->values()->map(fn($img) => ['id' => $img->id, 'url' => $img->url])->toArray();

                // Precios activos completos para modal rápido
                $preciosActivos = $producto->precios->map(function ($p) {
                    return [
                        'id'             => $p->id,
                        'nombre'         => $p->nombre,
                        'monto'          => (float) $p->precio,
                        'tipo_precio_id' => $p->tipo_precio_id,
                        'es_precio_base' => (bool) $p->es_precio_base,
                    ];
                })->values();
                $precioBase = optional($producto->precios->firstWhere('es_precio_base', true))->precio;

                // Códigos de barra - enviar relación completa
                $codigosBarra = $producto->codigosBarra->map(function ($cb) {
                    return [
                        'id'           => $cb->id,
                        'codigo'       => $cb->codigo,
                        'tipo'         => $cb->tipo,
                        'es_principal' => (bool) $cb->es_principal,
                        'activo'       => (bool) $cb->activo,
                    ];
                })->values();

                // Fraccionados conservan decimales (ej. 2.5 kg); el resto se muestra en unidades enteras
                $stockTotal      = (float) ($producto->stock_total_calc ?? $producto->stock?->sum('cantidad') ?? 0);
                $stockDisponible = (float) ($producto->stock_disponible_calc ?? 0);
                if (! $producto->es_fraccionado) {
                    $stockTotal      = (int) $stockTotal;
                    $stockDisponible = (int) $stockDisponible;
                }

                // Stock límites con sectores
                $stockLimitesConSectores = $producto->stockLimites->map(function ($sl) {
                    return [
                        'id'               => $sl->id,
                        'producto_id'      => $sl->producto_id,
                        'almacen_id'       => $sl->almacen_id,
                        'sector_id'        => $sl->sector_id,
                        'stock_minimo'     => $sl->stock_minimo,
                        'stock_maximo'     => $sl->stock_maximo,
                        'almacen'          => $sl->almacen ? ['id' => $sl->almacen->id, 'nombre' => $sl->almacen->nombre] : null,
                        'sector'           => $sl->sector ? ['id' => $sl->sector->id, 'nombre' => $sl->sector->nombre] : null,
                    ];
                })->values();

                return [
                    'id'                    => $producto->id,
                    'nombre'                => $producto->nombre,
                    'sku'                   => $producto->sku,
                    'descripcion'           => $producto->descripcion,
                    'peso'                  => $producto->peso,
                    'unidad_medida_id'      => $producto->unidad_medida_id,
                    'codigo_barras'         => $producto->codigo_barras,
                    'codigo_qr'             => $producto->codigo_qr,
                    'stock_minimo'          => $producto->stock_minimo,
                    'stock_maximo'          => $producto->stock_maximo,
                    'stock_total'           => $stockTotal,
                    'stock_disponible_calc' => $stockDisponible,
                    'activo'                => (bool) $producto->activo,
                    'visible_app'           => (bool) $producto->visible_app, // ✨ NUEVO
                    'fecha_creacion'        => $producto->fecha_creacion,
                    'es_alquilable'         => $producto->es_alquilable,
                    'es_combo'              => (bool) $producto->es_combo,
                    'es_fraccionado'        => (bool) $producto->es_fraccionado,
                    'capacidad'             => $producto->es_combo ? ComboStockService::calcularCapacidadCombos($producto->id) : null,
                    'categoria_id'          => $producto->categoria_id,
                    'marca_id'              => $producto->marca_id,
                    'proveedor_id'          => $producto->proveedor_id,
                    'categoria'             => $producto->categoria,
                    'marca'                 => $producto->marca,
                    'proveedor'             => $producto->proveedor,
                    'unidad'                => $producto->unidad,
                    'perfil'                => $perfil ? ['id' => $perfil->id, 'url' => $perfil->url] : null,
                    'galeria'               => $galeria,
                    'precios'               => $preciosActivos,
                    'codigos'               => $codigosBarra, // Array completo de códigos de barra con metadata
                    'codigosBarra'          => $codigosBarra, // Para compatibilidad
                    'historial_precios'     => [],            // se puede cargar diferido si se requiere
                    'precio_base'           => $precioBase,
                    'stockLimites'          => $stockLimitesConSectores, // ✨ NUEVO: Relación con sectores
                ];
            })
            ->withQueryString();

        // ✨ NUEVO: Filtrar categorías y marcas por empresa del usuario
        $categorias  = Categoria::porEmpresa()->orderBy('nombre')->get(['id', 'nombre']);
        $marcas      = Marca::porEmpresa()->orderBy('nombre')->get(['id', 'nombre']);
        $proveedores = \App\Models\Proveedor::query()->orderBy('nombre')->get(['id', 'nombre', 'razon_social']);

        // ✨ NUEVO: Cargar sectores únicos de stock_limites
        $sectores = Sector::query()
            ->orderBy('nombre')
            ->get(['id', 'nombre'])
            ->map(fn($s) => ['id' => $s->id, 'nombre' => $s->nombre])
            ->values();

        return Inertia::render('productos/index', [
            'productos'    => $items,
            'filters'      => [
                'q'            => $q,
                'categoria_id' => $categoriaId ?: null,
                'marca_id'     => $marcaId ?: null,
                'proveedor_id' => $request->integer('proveedor_id') ?: null,
                'sector_id'    => $sectorId ?: null, // ✨ NUEVO
                'sin_precio'   => $sinPrecio ?: null,
                'visible_app'  => $visibleApp, // ✨ NUEVO
                'es_fraccionado' => $esFraccionado === null ? null : ($esFraccionado ? '1' : '0'), // formato del select booleano
                'activo'       => $activo === null ? null : ($activo ? '1' : '0'),
                'order_by'     => $orderBy ?: null,
                'order_dir'    => $orderDir,
            ],
            'categorias'   => $categorias,
            'marcas'       => $marcas,
            'proveedores'  => $proveedores,
            'sectores'     => $sectores, // ✨ NUEVO
            'unidades'     => UnidadMedida::orderBy('nombre')->get(['id', 'codigo', 'nombre']),
            'tipos_precio' => TipoPrecio::porEmpresa()->activos()->ordenados()->get()->map(function ($tipo) {
                return [
                    'value'               => $tipo->id,
                    'code'                => $tipo->codigo,
                    'label'               => $tipo->nombre,
                    'description'         => $tipo->descripcion,
                    'color'               => $tipo->color,
                    'es_ganancia'         => $tipo->es_ganancia,
                    'es_precio_base'      => $tipo->es_precio_base,
                    'icono'               => $tipo->getIcono(),
                    'tooltip'             => $tipo->getTooltip(),
                    'almacen_id'          => $tipo->almacen_id, // Almacén del que descuenta este precio (ej. FRIO → REFRIGERADOR)
                    'almacen_nombre'      => $tipo->almacen?->nombre,
                ];
            })->toArray(),

        ]);
    }

    public function create(): Response
    {
        $empresa = auth()->user()?->empresa;

        // ✨ Cargar almacenes activos con sus sectores (eager loading eficiente)
        $almacenes = Almacen::porEmpresa()  // ✅ Filtrar por empresa
            ->where('activo', true)
            ->with(['sectores' => function ($q) {
                $q->orderBy('es_generico', 'desc')
                    ->orderBy('nombre', 'asc');
            }])
            ->orderBy('nombre')
            ->get(['id', 'nombre', 'ubicacion_fisica']);

        // Transformar sectores a formato esperado por frontend con información enriquecida
        $sectoresPorAlmacen = [];
        foreach ($almacenes as $almacen) {
            $sectoresPorAlmacen[$almacen->id] = $almacen->sectores
                ->map(fn($s) => [
                    'value'        => $s->id,
                    'label'        => $s->nombre,
                    'descripcion'  => $s->descripcion,
                    'es_generico'  => (bool) $s->es_generico,
                    'stock_minimo' => $s->stock_minimo,
                    'stock_maximo' => $s->stock_maximo,
                    'badge'        => $s->es_generico ? '📦 General' : null, // Marcador visual para sector genérico
                ])
                ->toArray();
        }

        // Simplificar almacenes para select (solo id y nombre)
        $almacenesSelect = $almacenes->map(fn($a) => [
            'id'               => $a->id,
            'nombre'           => $a->nombre,
            'ubicacion_fisica' => $a->ubicacion_fisica,
        ]);

        // ✨ OPTIMIZACIÓN: No cargar todos los productos (puede haber cientos/miles)
        // El frontend buscará dinámicamente via /api/app/productos/buscar
        Log::info('🏭 Productos - Lazy loading habilitado via API');

        return Inertia::render('productos/form', [
            'producto'                       => null,
            'categorias'                     => [], // ✨ Vacío - búsqueda dinámica via /api/app/categorias-crud?q=
            'marcas'                         => [], // ✨ Vacío - búsqueda dinámica via /api/app/marcas?q=
            'proveedores'                    => \App\Models\Proveedor::porEmpresa()->orderBy('nombre')->get(['id', 'nombre', 'razon_social']),  // ✅ Filtrado
            'unidades'                       => UnidadMedida::porEmpresa()->orderBy('nombre')->get(['id', 'codigo', 'nombre']),  // ✅ Filtrado
            'tipos_precio'                   => TipoPrecio::getOptions(),
            'configuraciones_ganancias'      => \App\Models\ConfiguracionGlobal::configuracionesGanancias(),
            'almacenes'                      => $almacenesSelect,    // ✨ MEJORADO: Solo almacenes activos
            'sectores'                       => $sectoresPorAlmacen, // ✨ MEJORADO: Con descripción, stock limits e indicador de genérico
            'permite_productos_fraccionados' => $empresa?->permite_productos_fraccionados ?? false,
            'es_farmacia'                    => $empresa?->es_farmacia ?? false,
            'permite_vender_sin_stock'       => $empresa?->permite_vender_sin_stock ?? false,  // ✅ NUEVO
            'permite_productos_alquilables'  => $empresa?->permite_productos_alquilables ?? false,  // ✅ NUEVO
            'permite_productos_comida'       => $empresa?->permite_productos_comida ?? false,  // ✅ NUEVO
            'permite_productos_combo'        => $empresa?->permite_productos_combo ?? false,  // ✅ NUEVO
            'permite_productos_adicionales'  => $empresa?->permite_productos_adicionales ?? false,  // ✅ NUEVO
            'permite_productos_produccion'   => $empresa?->permite_productos_produccion ?? false,  // ✅ NUEVO
            'productos'                      => [], // ✨ Vacío - búsqueda dinámica via /api/app/productos/buscar
        ]);
    }

    /**
     * Formulario moderno simplificado para crear productos
     */
    public function createModerno(): Response
    {
        return Inertia::render('productos/form-moderno', [
            'producto'                  => null,
            'categorias'                => Categoria::porEmpresa()->orderBy('nombre')->get(['id', 'nombre']),  // ✅ Filtrado
            'marcas'                    => Marca::porEmpresa()->orderBy('nombre')->get(['id', 'nombre']),  // ✅ Filtrado
            'unidades'                  => UnidadMedida::porEmpresa()->orderBy('nombre')->get(['id', 'codigo', 'nombre']),  // ✅ Filtrado
            'tipos_precio'              => TipoPrecio::porEmpresa()->activos()->ordenados()->get()->map(function ($tipo) {
                return [
                    'value'               => $tipo->id,
                    'code'                => $tipo->codigo,
                    'label'               => $tipo->nombre,
                    'description'         => $tipo->descripcion,
                    'color'               => $tipo->color,
                    'es_ganancia'         => $tipo->es_ganancia,
                    'es_precio_base'      => $tipo->es_precio_base,
                    'icono'               => $tipo->getIcono(),
                    'tooltip'             => $tipo->getTooltip(),
                    'almacen_id'          => $tipo->almacen_id, // Almacén del que descuenta este precio (ej. FRIO → REFRIGERADOR)
                    'almacen_nombre'      => $tipo->almacen?->nombre,
                ];
            })->toArray(),  // ✅ Filtrado
            'configuraciones_ganancias' => \App\Models\ConfiguracionGlobal::configuracionesGanancias(),
            'permite_vender_sin_stock'       => auth()->user()?->empresa?->permite_vender_sin_stock ?? false,  // ✅ NUEVO
            'permite_productos_alquilables'  => auth()->user()?->empresa?->permite_productos_alquilables ?? false,  // ✅ NUEVO
            'permite_productos_comida'       => auth()->user()?->empresa?->permite_productos_comida ?? false,  // ✅ NUEVO
            'permite_productos_combo'        => auth()->user()?->empresa?->permite_productos_combo ?? false,  // ✅ NUEVO
            'permite_productos_adicionales'  => auth()->user()?->empresa?->permite_productos_adicionales ?? false,  // ✅ NUEVO
            'permite_productos_produccion'   => auth()->user()?->empresa?->permite_productos_produccion ?? false,  // ✅ NUEVO
        ]);
    }

    public function store(StoreProductoRequest $request): RedirectResponse
    {
        // Data already validated and prepared by StoreProductoRequest
        $data = $request->validated();

        $producto = null;

        try {
            DB::transaction(function () use ($data, $request, &$producto) {
                // Filtrar y limpiar códigos válidos de manera más robusta
                $codigosValidos = [];
                if (isset($data['codigos']) && is_array($data['codigos'])) {
                    foreach ($data['codigos'] as $codigo) {
                        // Asegurarse de que el código sea un string y no esté vacío
                        if (is_string($codigo) && ! empty(trim($codigo))) {
                            $codigosValidos[] = trim($codigo);
                        }
                    }
                }

                // 🔥 HELPER: Convertir strings vacíos a null para campos nullable
                $sanitize = fn($value) => (is_string($value) && $value === '') ? null : $value;

                // Crear el producto
                $producto = Producto::create([
                    'nombre'                  => $data['nombre'],
                    'sku'                     => $sanitize($data['sku'] ?? null),
                    'descripcion'             => $sanitize($data['descripcion'] ?? null),
                    'peso'                    => $data['peso'] ?? 0,
                    'unidad_medida_id'        => $sanitize($data['unidad_medida_id'] ?? null),
                    'codigo_barras'           => null,
                    'codigo_qr'               => null,
                    'stock_minimo'            => $data['stock_minimo'] ?? 0,
                    'stock_maximo'            => $data['stock_maximo'] ?? 0,
                    'activo'                  => $data['activo'] ?? true,
                    'es_alquilable'           => false,
                    'es_producto_comida'      => $data['es_producto_comida'] ?? false,      // 🍦 NUEVO - Producto de comida/helado sin stock
                    'permite_venta_sin_stock' => $data['permite_venta_sin_stock'] ?? false, // ✅ NUEVO (2026-05-08) - Para servicios/inyectables
                    'es_servicio'             => $data['es_servicio'] ?? false,             // Servicio sin stock (comisión de transferencias)
                    'permite_cantidad_decimal' => $data['permite_cantidad_decimal'] ?? false,
                    'es_producto_adicional'   => $data['es_producto_adicional'] ?? false,     // ✨ NUEVO - Indica si es un adicional
                    'puede_tener_producto_adicional' => $data['puede_tener_producto_adicional'] ?? false, // ✨ NUEVO - Indica si puede tener adicionales
                    'categoria_id'            => $sanitize($data['categoria_id'] ?? null),  // 🔥 FIX: Permitir null
                    'marca_id'                => $sanitize($data['marca_id'] ?? null),     // 🔥 FIX: Permitir null
                    'proveedor_id'            => $sanitize($data['proveedor_id'] ?? null), // 🔥 FIX: Permitir null
                    'empresa_id'              => auth()->user()?->empresa_id,        // ✨ NUEVO: Asignar empresa del usuario autenticado
                    'limite_venta'            => $sanitize($data['limite_venta'] ?? null),      // ✨ NUEVO
                    'principio_activo'        => $sanitize($data['principio_activo'] ?? null),  // ✨ NUEVO - Campo para farmacias
                    'uso_de_medicacion'       => $sanitize($data['uso_de_medicacion'] ?? null), // ✨ NUEVO - Campo para farmacias
                    'visible_app'             => $data['visible_app'] ?? true,        // ✨ NUEVO - Visible en app
                    'es_de_produccion'        => $data['es_de_produccion'] ?? false,   // 🏭 NUEVO - Indicador de producción
                    'es_combo'                => (bool) ($data['es_combo'] ?? false),
                ]);

                $this->sincronizarProveedores($producto, $data);

                // Composición del combo (componentes + grupo opcional)
                if ($producto->es_combo) {
                    ComboComposicionService::sincronizar($producto, $data['combo_items'] ?? [], $data['combo_grupo'] ?? null);
                }

                // Gestionar códigos de barra usando la nueva tabla
                if (! empty($codigosValidos)) {
                    foreach ($codigosValidos as $index => $codigo) {
                        CodigoBarra::create([
                            'producto_id'  => $producto->id,
                            'codigo'       => trim($codigo),
                            'tipo'         => 'EAN',        // Por defecto EAN
                            'es_principal' => $index === 0, // El primero es principal
                            'activo'       => true,
                        ]);
                    }
                    // Actualizar el campo legacy con el código principal
                    $codigoPrincipal = $codigosValidos[0];
                    $producto->update([
                        'codigo_barras' => $codigoPrincipal,
                        'codigo_qr'     => $codigoPrincipal, // Mismo valor para código QR
                    ]);
                } else {
                    // Si no hay códigos, crear uno con el ID del producto
                    $codigoGenerado = (string) $producto->id;
                    CodigoBarra::create([
                        'producto_id'  => $producto->id,
                        'codigo'       => $codigoGenerado,
                        'tipo'         => 'INTERNAL',
                        'es_principal' => true,
                        'activo'       => true,
                    ]);
                    // Actualizar el campo legacy
                    $producto->update([
                        'codigo_barras' => $codigoGenerado,
                        'codigo_qr'     => $codigoGenerado, // Mismo valor para código QR
                    ]);
                }

                // Precios mejorados usando la nueva tabla de tipos de precio
                if (! empty($data['precios']) && is_array($data['precios'])) {
                    // Obtener monto del precio base (costo) del payload para calcular márgenes
                    $montoBase = 0.0;
                    foreach ($data['precios'] as $pp) {
                        $tpIdTmp = $pp['tipo_precio_id'] ?? $this->determinarTipoPrecioId($pp['nombre'] ?? '');
                        $tpTmp   = TipoPrecio::find($tpIdTmp);
                        if ($tpTmp && $tpTmp->es_precio_base) {
                            $montoBase = (float) ($pp['monto'] ?? 0);
                            break;
                        }
                    }

                    foreach ($data['precios'] as $p) {
                        // Validar que tenga monto válido
                        if (empty($p['monto']) || ! is_numeric($p['monto'])) {
                            continue;
                        }

                        // Determinar tipo de precio ID
                        $tipoPrecioId = $p['tipo_precio_id'] ?? null;
                        $tipoPrecio   = TipoPrecio::find($tipoPrecioId);

                        if (! $tipoPrecio) {
                            continue; // Si no existe el tipo de precio, saltarlo
                        }

                        // ✅ IMPORTANTE: Validar que no exista un precio activo para ESTA COMBINACIÓN
                        // producto_id + tipo_precio_id + unidad_medida_id (NULL para base)
                        $precioExistente = PrecioProducto::where('producto_id', $producto->id)
                            ->where('tipo_precio_id', $tipoPrecioId)
                            ->where('unidad_medida_id', $p['unidad_medida_id'] ?? null)
                            ->where('activo', true)
                            ->first();

                        if ($precioExistente) {
                            // Si existe, actualizar el existente en lugar de crear uno nuevo
                            $monto      = (float) $p['monto'];
                            $esBase     = (bool) $tipoPrecio->es_precio_base;
                            $margen     = $esBase ? 0.0 : max(0.0, $monto - $montoBase);
                            $porcentaje = ($esBase || $montoBase <= 0) ? 0.0 : (($monto - $montoBase) / max($montoBase, 1)) * 100;
                            $nombre     = $p['nombre'] ?? $tipoPrecio->nombre;


                            $precioExistente->update([
                                'nombre'                     => $nombre,
                                'precio'                     => $monto,
                                'unidad_medida_id'           => $p['unidad_medida_id'] ?? null,
                                'es_precio_base'             => $esBase,
                                'margen_ganancia'            => $margen,
                                'porcentaje_ganancia'        => $porcentaje,
                                'fecha_ultima_actualizacion' => now(),
                            ]);
                            continue;
                        }

                        $monto      = (float) $p['monto'];
                        $esBase     = (bool) $tipoPrecio->es_precio_base;
                        $margen     = $esBase ? 0.0 : max(0.0, $monto - $montoBase);
                        $porcentaje = ($esBase || $montoBase <= 0) ? 0.0 : (($monto - $montoBase) / max($montoBase, 1)) * 100;

                        // Generar nombre automáticamente basado en el tipo de precio
                        $nombre = $p['nombre'] ?? $tipoPrecio->nombre;


                        PrecioProducto::create([
                            'producto_id'                => $producto->id,
                            'nombre'                     => $nombre,
                            'precio'                     => $monto,
                            'tipo_precio_id'             => $tipoPrecioId,
                            'unidad_medida_id'           => $p['unidad_medida_id'] ?? null,
                            'es_precio_base'             => $esBase,
                            'margen_ganancia'            => $margen,
                            'porcentaje_ganancia'        => $porcentaje,
                            'activo'                     => true,
                            'fecha_ultima_actualizacion' => now(),
                        ]);
                    }
                }

                // 🏭 NUEVO: Crear receta y ingredientes si es_de_produccion = true
                if ($data['es_de_produccion'] ?? false) {
                    $ingredientes = $data['ingredientes'] ?? [];
                    if (!empty($ingredientes)) {
                        // Crear la receta
                        $receta = Receta::create([
                            'producto_id'   => $producto->id,
                            'descripcion'   => $data['descripcion'] ?? '',
                            'instrucciones' => $data['instrucciones'] ?? null,
                            'activa'        => true,
                        ]);

                        // Crear ingredientes
                        foreach ($ingredientes as $index => $ing) {
                            if (empty($ing['producto_id'])) {
                                continue;
                            }

                            RecetaIngrediente::create([
                                'receta_id'          => $receta->id,
                                'producto_id'        => $ing['producto_id'],
                                'cantidad_requerida' => $ing['cantidad_requerida'] ?? 1,
                                'unidad_medida_id'   => $ing['unidad_medida_id'] ?? null, // 🏭 NUEVO: Guardar unidad de medida
                            ]);
                        }

                        Log::info('🏭 Receta creada con ingredientes', [
                            'producto_id'      => $producto->id,
                            'receta_id'        => $receta->id,
                            'ingredientes_qty' => count(array_filter(array_column($ingredientes, 'producto_id'))),
                        ]);
                    }
                }

                // ✅ NUEVO (2026-05-08): Crear stock automático en todos los almacenes si no se proporcionan
                // Si no hay almacenes especificados, crear uno por cada almacén de la empresa
                if (empty($data['almacenes'])) {
                    $empresa = auth()->user()?->empresa;
                    if ($empresa) {
                        // Obtener todos los almacenes de la empresa
                        $almacenes = Almacen::where('empresa_id', $empresa->id)
                            ->where('activo', true)
                            ->get();

                        foreach ($almacenes as $almacen) {
                            StockProducto::create([
                                'producto_id'         => $producto->id,
                                'almacen_id'          => $almacen->id,
                                'sector_id'           => null, // Sin sector específico
                                'cantidad'            => 0,
                                'cantidad_disponible' => 0,
                                'cantidad_reservada'  => 0,
                                'lote'                => null,
                                'fecha_vencimiento'   => null,
                                'fecha_actualizacion' => now(),
                            ]);
                        }

                        Log::info('✅ Stock automático creado en todos los almacenes', [
                            'producto_id'     => $producto->id,
                            'producto_nombre' => $producto->nombre,
                            'almacenes_count' => $almacenes->count(),
                            'empresa_id'      => $empresa->id,
                        ]);
                    }
                }

                // 4. Guardar conversiones de unidad (si es fraccionado)
                if ($data['es_fraccionado'] ?? false) {
                    $conversiones = $data['conversiones'] ?? [];

                    foreach ($conversiones as $idx => $conv) {
                        $datosCrear = [
                            'producto_id'             => $producto->id,
                            'unidad_base_id'          => $conv['unidad_base_id'],
                            'unidad_destino_id'       => $conv['unidad_destino_id'],
                            'producto_destino_id'     => $conv['producto_destino_id'] ?? null, // ✨ NUEVO: Producto destino para fraccionamientos
                            'factor_conversion'       => $conv['factor_conversion'],
                            'nombre_cuando_se_vende_como' => $conv['nombre_cuando_se_vende_como'] ?? null, // ✨ NUEVO (2026-09-06)
                            'activo'                  => $conv['activo'] ?? true,
                            'es_conversion_principal' => $conv['es_conversion_principal'] ?? false,
                        ];
                        Log::info("✨ Creando conversión [$idx]:", $datosCrear);
                        \App\Models\ConversionUnidadProducto::create($datosCrear);
                    }

                    Log::info('Conversiones de unidad guardadas', [
                        'producto_id' => $producto->id,
                        'cantidad'    => count($conversiones),
                    ]);

                    // Actualizar es_fraccionado en el producto
                    $producto->update(['es_fraccionado' => true]);
                }

                // imágenes: perfil + galería
                $orden = 0;
                if ($request->hasFile('perfil')) {
                    $file = $request->file('perfil');
                    $path = $file->store('productos', 'public');
                    ImagenProducto::create([
                        'producto_id'  => $producto->id,
                        'url'          => Storage::disk('public')->url($path),
                        'es_principal' => true,
                        'orden'        => $orden++,
                    ]);
                }
                if ($request->hasFile('galeria')) {
                    foreach ($request->file('galeria') as $file) {
                        $path = $file->store('productos', 'public');
                        ImagenProducto::create([
                            'producto_id'  => $producto->id,
                            'url'          => Storage::disk('public')->url($path),
                            'es_principal' => false,
                            'orden'        => $orden++,
                        ]);
                    }
                }

                // ✨ NUEVO: Procesar array de almacenes para crear StockProducto records
                if (! empty($data['almacenes']) && is_array($data['almacenes'])) {
                    // ✨ NUEVO: Verificar permiso para crear stocks con cantidades
                    $canEditQuantities = auth()->user()?->hasPermissionTo('stock-productos.editar-cantidad');

                    if (! $canEditQuantities) {
                        Log::warning('❌ Usuario intenta crear producto con StockProducto sin permisos:', [
                            'user_id'         => auth()->id(),
                            'producto_id'     => $producto->id,
                            'almacenes_count' => count($data['almacenes']),
                        ]);
                    } else {
                        foreach ($data['almacenes'] as $almacenData) {
                            // Validar datos requeridos
                            if (empty($almacenData['almacen_id'])) {
                                continue; // Saltar almacenes sin ID
                            }

                            $almacenId = (int) $almacenData['almacen_id'];
                            $sectorId  = $this->sectorDelAlmacen($almacenData['sector_id'] ?? null, $almacenId);

                            // Convertir stock a números
                            $cantidadTotal      = (int) ($almacenData['stock'] ?? 0);
                            $cantidadDisponible = (int) ($almacenData['cantidad_disponible'] ?? $cantidadTotal);
                            $cantidadReservada  = (int) ($almacenData['cantidad_reservada'] ?? 0);

                            // Validar que cantidad_total >= (disponible + reservada)
                            $suma = $cantidadDisponible + $cantidadReservada;
                            if ($suma > $cantidadTotal) {
                                Log::warning('StockProducto: Invariante roto en creación', [
                                    'producto_id'         => $producto->id,
                                    'almacen_id'          => $almacenId,
                                    'cantidad_total'      => $cantidadTotal,
                                    'cantidad_disponible' => $cantidadDisponible,
                                    'cantidad_reservada'  => $cantidadReservada,
                                ]);
                                // Ajustar disponible para cumplir invariante
                                $cantidadDisponible = $cantidadTotal - $cantidadReservada;
                            }

                            // Crear StockProducto
                            $stockProducto = StockProducto::create([
                                'producto_id'         => $producto->id,
                                'almacen_id'          => $almacenId,
                                'sector_id'           => $sectorId, // El boot del modelo asignará genérico si es null
                                'cantidad'            => $cantidadTotal,
                                'cantidad_disponible' => $cantidadDisponible,
                                'cantidad_reservada'  => $cantidadReservada,
                                'lote'                => $almacenData['lote'] ?? null,
                                'fecha_vencimiento'   => ! empty($almacenData['fecha_vencimiento']) ? $almacenData['fecha_vencimiento'] : null,
                                'fecha_actualizacion' => now(),
                            ]);

                            // ✨ NUEVO: Guardar los límites de stock en stock_limites
                            // ✨ IMPORTANTE: Un producto en un almacén solo puede estar en UN sector
                            $stockMinimo = isset($almacenData['stock_minimo']) ? (int) $almacenData['stock_minimo'] : 0;
                            $stockMaximo = isset($almacenData['stock_maximo']) ? (int) $almacenData['stock_maximo'] : 999999;

                            if ($stockMinimo > 0 || $stockMaximo < 999999) {
                                // 🔥 LIMPIEZA: Eliminar TODOS los límites anteriores para este producto-almacén
                                StockLimite::where('producto_id', $producto->id)
                                    ->where('almacen_id', $almacenId)
                                    ->delete();

                                // ✨ Crear el nuevo registro con el sector actual
                                StockLimite::create([
                                    'producto_id'  => $producto->id,
                                    'almacen_id'   => $almacenId,
                                    'sector_id'    => $stockProducto->sector_id,
                                    'stock_minimo' => $stockMinimo,
                                    'stock_maximo' => $stockMaximo,
                                ]);

                                Log::info('✅ StockLimite creado (sin duplicados)', [
                                    'producto_id' => $producto->id,
                                    'almacen_id'  => $almacenId,
                                    'sector_id'   => $stockProducto->sector_id,
                                    'stock_minimo' => $stockMinimo,
                                    'stock_maximo' => $stockMaximo,
                                ]);
                            }
                        }
                    }
                }
            });
        } catch (\Exception $e) {
            // Capturar excepciones de validación de precios (margen de ganancia)
            if (str_contains($e->getMessage(), 'margen de ganancia')) {
                return back()->withErrors(['precios' => $e->getMessage()]);
            }
            // Re-lanzar otras excepciones
            throw $e;
        }

        return redirect()->route('productos.index')->with('success', 'Producto creado correctamente');
    }

    public function edit(Producto $producto): Response
    {
        // ✨ NUEVO: Verificar que el producto pertenece a la empresa del usuario autenticado
        $userEmpresaId = auth()->user()?->empresa_id;
        // Si el usuario no tiene empresa_id (ej: admin global) o coincide, permitir acceso
        if ($userEmpresaId && $producto->empresa_id !== $userEmpresaId) {
            abort(403, 'No tienes permiso para editar este producto');
        }

        $producto->load([
            'imagenes'     => function ($q) {
                $q->orderBy('orden');
            },
            'codigosBarra' => function ($q) {
                $q->where('activo', true)->orderBy('es_principal', 'desc');
            },
            'proveedor:id,nombre,razon_social',
            'marca:id,nombre',      // ✨ NUEVO: Cargar marca del producto
            'categoria:id,nombre',  // ✨ NUEVO: Cargar categoría del producto
            'productoProveedores' => fn ($q) => $q->orderByDesc('es_principal')->orderBy('ultimo_precio')->orderBy('id'),
            'productoProveedores.proveedor:id,nombre,razon_social,codigo_proveedor',
            'productoProveedores.unidadMedida:id,codigo',
            'productoProveedores.ultimaCompra:id,numero',
        ]);

        // Adapt payload for frontend form structure
        $perfil  = $producto->imagenes->firstWhere('es_principal', true);
        $galeria = $producto->imagenes->where('es_principal', false)->values()->map(function ($img) {
            return ['id' => $img->id, 'url' => $img->url];
        })->toArray(); // ✨ IMPORTANTE: Convertir a array para Inertia

        // Obtener todos los códigos de barra activos para el frontend
        $codigos = $producto->codigosBarra->map(function ($cb) {
            return [
                'codigo'       => $cb->codigo,
                'es_principal' => (bool) $cb->es_principal,
                'tipo'         => $cb->tipo,
            ];
        })->values()->toArray();

        // Si no hay códigos, incluir uno vacío para poder agregar
        if (empty($codigos)) {
            $codigos = [['codigo' => '']];
        }

        // Obtener precios en formato simple que espera el frontend
        $precios = $producto->precios()
            ->where('activo', true)
            ->with('tipoPrecio')
            ->get()
            ->sortBy(function ($precio) {
                return $precio->tipoPrecio ? $precio->tipoPrecio->orden : 999;
            })
            ->map(function ($pr) {
                // ✅ IMPORTANTE: Preservar precisión de 6 decimales para productos fraccionados
                $monto = (float) $pr->precio;

                // DEBUG: Log para verificar valor de conversión
                if ($pr->unidad_medida_id && $monto > 0 && $monto < 0.1) {
                    Log::info("📦 [edit] Precio conversión detectado", [
                        'precio_id' => $pr->id,
                        'precio_raw' => $pr->precio,
                        'precio_float' => $monto,
                        'unidad_medida_id' => $pr->unidad_medida_id,
                    ]);
                }

                return [
                    'id'               => $pr->id,
                    'monto'            => $monto,
                    'tipo_precio_id'   => (int) $pr->tipo_precio_id,
                    'unidad_medida_id' => $pr->unidad_medida_id,
                ];
            })
            ->values()
        // ✅ Ordenar secundariamente por unidad_medida_id (NULL primero = precio base)
            ->sort(function ($a, $b) {
                // Si tienen diferente tipo_precio_id, mantener el orden anterior
                if ($a['tipo_precio_id'] !== $b['tipo_precio_id']) {
                    return $a['tipo_precio_id'] <=> $b['tipo_precio_id'];
                }

                // Mismo tipo_precio_id: ordenar por unidad_medida_id
                // NULL (base) primero (-1), luego los números en orden ascendente
                $aUnidad = $a['unidad_medida_id'] ?? -1;
                $bUnidad = $b['unidad_medida_id'] ?? -1;

                return $aUnidad <=> $bUnidad;
            })
            ->values();

        // Obtener historial de precios agrupado por tipo de precio
        $historialPrecios = [];
        $preciosActivos   = $producto->precios()->with(['tipoPrecio', 'historialPrecios' => function ($q) {
            $q->orderByDesc('fecha_cambio');
        }])->where('activo', true)->get();
        foreach ($preciosActivos as $precio) {
            $historialPrecios[] = [
                'tipo_precio_id'     => $precio->tipo_precio_id,
                'tipo_precio_nombre' => $precio->tipoPrecio?->nombre,
                'historial'          => $precio->historialPrecios->map(function ($h) {
                    return [
                        'id'                => $h->id,
                        'valor_anterior'    => $h->valor_anterior,
                        'valor_nuevo'       => $h->valor_nuevo,
                        'fecha_cambio'      => $h->fecha_cambio?->format('Y-m-d H:i'),
                        'motivo'            => $h->motivo,
                        'usuario'           => $h->usuario,
                        'porcentaje_cambio' => $h->porcentaje_cambio,
                    ];
                })->toArray()];
        }

        $payload = [
            'id'                => $producto->id,
            'nombre'            => $producto->nombre,
            'descripcion'       => $producto->descripcion,
            'sku'               => $producto->sku ?? null,
            'numero'            => null,
            'categoria_id'      => (int) $producto->categoria_id,
            'marca_id'          => (int) $producto->marca_id,
            'proveedor_id'      => $producto->proveedor_id ? (int) $producto->proveedor_id : null,
            'proveedor'         => $producto->proveedor ? [
                'id'           => $producto->proveedor->id,
                'nombre'       => $producto->proveedor->nombre,
                'razon_social' => $producto->proveedor->razon_social,
            ] : null,
            'proveedores'       => $producto->productoProveedores->map(fn ($pp) => [
                'proveedor_id'         => $pp->proveedor_id,
                'nombre'               => $pp->proveedor?->nombre,
                'razon_social'         => $pp->proveedor?->razon_social,
                'codigo'               => $pp->proveedor?->codigo_proveedor, // código del proveedor en el sistema (PRV0001)
                'codigo_proveedor'     => $pp->codigo_proveedor,             // código del producto en el catálogo del proveedor
                'es_principal'         => $pp->es_principal,
                'activo'               => $pp->activo,
                'ultimo_precio'        => $pp->ultimo_precio,
                'unidad'               => $pp->unidadMedida?->codigo,
                'fecha_ultima_compra'  => $pp->fecha_ultima_compra?->format('Y-m-d'),
                'ultima_compra_id'     => $pp->ultima_compra_id,
                'ultima_compra_numero' => $pp->ultimaCompra?->numero,
            ])->values(),
            'peso'              => $producto->peso ? (float) $producto->peso : null,
            'unidad_medida_id'  => $producto->unidad_medida_id ? (int) $producto->unidad_medida_id : null,
            'fecha_vencimiento' => null,
            'activo'                    => (bool) $producto->activo,
            'es_producto_comida'        => (bool) $producto->es_producto_comida,
            'permite_venta_sin_stock'   => (bool) $producto->permite_venta_sin_stock,
            'es_servicio'               => (bool) $producto->es_servicio,
            'permite_cantidad_decimal'  => (bool) $producto->permite_cantidad_decimal,
            'es_producto_adicional'     => (bool) $producto->es_producto_adicional,           // ✨ NUEVO
            'puede_tener_producto_adicional' => (bool) $producto->puede_tener_producto_adicional, // ✨ NUEVO
            'stock_minimo'              => $producto->stock_minimo ? (int) $producto->stock_minimo : null,
            'stock_maximo'              => $producto->stock_maximo ? (int) $producto->stock_maximo : null,
            'limite_venta'              => $producto->limite_venta ? (int) $producto->limite_venta : null, // ✨ NUEVO
            'principio_activo'          => $producto->principio_activo ?? null,                            // ✨ NUEVO - Medicamento
            'uso_de_medicacion'         => $producto->uso_de_medicacion ?? null,                           // ✨ NUEVO - Medicamento
            'perfil'            => $perfil ? ['id' => $perfil->id, 'url' => $perfil->url] : null,
            'galeria'           => $galeria,
            'precios'           => $precios,
            'codigos'           => $codigos,                    // Array de códigos de barra con metadata
                                                                // mapear stock por almacén para el frontend (con información enriquecida del sector)
            'stock_almacenes'   => StockProducto::where('producto_id', $producto->id) // ✅ CORREGIDO: Solo registros NO eliminados
                ->with([
                    'almacen:id,nombre,ubicacion_fisica',
                    'sector:id,nombre,descripcion,es_generico,stock_minimo,stock_maximo',
                ])
                ->get(['id', 'producto_id', 'almacen_id', 'sector_id', 'cantidad', 'cantidad_disponible', 'cantidad_reservada', 'lote', 'fecha_vencimiento'])
                ->map(function ($s) {
                    return [
                        'id'                       => (int) $s->id, // ✨ ASEGURADO: ID numérico de StockProducto
                        'almacen_id'               => (int) $s->almacen_id,
                        'almacen_nombre'           => $s->almacen?->nombre,
                        'almacen_ubicacion_fisica' => $s->almacen?->ubicacion_fisica,
                        'sector_id'                => (int) $s->sector_id,
                        'sector_nombre'            => $s->sector?->nombre,
                        'sector_descripcion'       => $s->sector?->descripcion,
                        'sector_es_generico'       => (bool) ($s->sector?->es_generico ?? false),
                        'sector_stock_minimo'      => $s->sector?->stock_minimo,
                        'sector_stock_maximo'      => $s->sector?->stock_maximo,
                        'cantidad'                 => (float) $s->cantidad, // ✨ CORREGIDO: usar 'cantidad' del modelo
                        'cantidad_disponible'      => (float) $s->cantidad_disponible,
                        'cantidad_reservada'       => (float) $s->cantidad_reservada,
                        'lote'                     => $s->lote,
                        'fecha_vencimiento'        => $s->fecha_vencimiento ? $s->fecha_vencimiento->format('Y-m-d') : null,
                        'is_deleted'               => (bool) $s->deleted_at, // ✨ NUEVO: Indicar si está soft-deleted
                    ];
                })->toArray(),
            // Lotes dados de baja (soft delete): solo para consulta en el formulario
            'stock_eliminados' => StockProducto::onlyTrashed()
                ->where('producto_id', $producto->id)
                ->with(['sector:id,nombre'])
                ->orderByDesc('deleted_at')
                ->get(['id', 'producto_id', 'almacen_id', 'sector_id', 'cantidad', 'lote', 'fecha_vencimiento', 'deleted_at'])
                ->map(fn ($s) => [
                    'id'                => (int) $s->id,
                    'almacen_id'        => (int) $s->almacen_id,
                    'sector_nombre'     => $s->sector?->nombre,
                    'lote'              => $s->lote,
                    'fecha_vencimiento' => $s->fecha_vencimiento ? $s->fecha_vencimiento->format('Y-m-d') : null,
                    'cantidad'          => (float) $s->cantidad,
                    'dado_de_baja_at'   => $s->deleted_at?->format('d/m/Y H:i'),
                ])
                ->values()
                ->all(),
            'historial_precios' => $historialPrecios,
        ];

        // Cargar conversiones de unidad
        $payload['conversiones'] = $this->conversionesParaRespuesta($producto);

        $payload['es_fraccionado'] = (bool) $producto->es_fraccionado;
        $payload['es_combo']       = (bool) $producto->es_combo;
        if ($producto->es_combo) {
            $payload = array_merge($payload, ComboComposicionService::paraFormulario($producto));
        }
        $payload['es_alquilable']  = (bool) $producto->es_alquilable; // ✨ NUEVO - Producto alquilable
        $payload['es_de_produccion'] = (bool) $producto->es_de_produccion; // 🏭 NUEVO
        $payload['visible_app']    = (bool) $producto->visible_app; // ✨ NUEVO - Visible en app

        // 🏭 NUEVO: Cargar receta con ingredientes si es de producción
        $receta = $producto->receta;
        if ($receta) {
            $payload['receta'] = [
                'id'           => $receta->id,
                'descripcion'  => $receta->descripcion,
                'instrucciones' => $receta->instrucciones,
                'activa'       => (bool) $receta->activa,
                'ingredientes' => $receta->ingredientes()
                    ->with('ingrediente:id,nombre')
                    ->get()
                    ->map(function ($ing) {
                        return [
                            'producto_id'        => $ing->producto_id,
                            'producto_nombre'    => $ing->ingrediente?->nombre,
                            'cantidad_requerida' => (float) $ing->cantidad_requerida,
                            'unidad_medida_id'   => $ing->unidad_medida_id,
                        ];
                    })->toArray(),
            ];
        }

        $empresa = auth()->user()?->empresa;

        // ✨ Cargar almacenes activos con sus sectores (eager loading eficiente)
        $almacenes = Almacen::porEmpresa()  // ✅ Filtrar por empresa
            ->where('activo', true)
            ->with(['sectores' => function ($q) {
                $q->orderBy('es_generico', 'desc')
                    ->orderBy('nombre', 'asc');
            }])
            ->orderBy('nombre')
            ->get(['id', 'nombre', 'ubicacion_fisica']);

        // Transformar sectores a formato esperado por frontend con información enriquecida
        $sectoresPorAlmacen = [];
        foreach ($almacenes as $almacen) {
            $sectoresPorAlmacen[$almacen->id] = $almacen->sectores
                ->map(fn($s) => [
                    'value'        => $s->id,
                    'label'        => $s->nombre,
                    'descripcion'  => $s->descripcion,
                    'es_generico'  => (bool) $s->es_generico,
                    'stock_minimo' => $s->stock_minimo,
                    'stock_maximo' => $s->stock_maximo,
                    'badge'        => $s->es_generico ? '📦 General' : null,
                ])
                ->toArray();
        }

        // Simplificar almacenes para select (solo id y nombre)
        $almacenesSelect = $almacenes->map(fn($a) => [
            'id'               => $a->id,
            'nombre'           => $a->nombre,
            'ubicacion_fisica' => $a->ubicacion_fisica,
        ]);

        // ✨ OPTIMIZACIÓN: No cargar todos los productos (puede haber cientos/miles)
        // El frontend buscará dinámicamente via /api/app/productos/buscar
        Log::info('🏭 Productos - Lazy loading habilitado via API', ['producto_id' => $producto->id]);

        // ✨ MEJORADO: Incluir marca y categoría del producto en el payload si existen
        if ($producto->marca) {
            $payload['marca'] = [
                'id'     => $producto->marca->id,
                'nombre' => $producto->marca->nombre,
            ];
        }

        if ($producto->categoria) {
            $payload['categoria'] = [
                'id'     => $producto->categoria->id,
                'nombre' => $producto->categoria->nombre,
            ];
        }

        // ✨ NUEVO: Cargar stock_limites por almacén para Section 3
        // El formulario edita UN límite por almacén (el más reciente). Si hay más en el mismo almacén
        // (p. ej. uno por sector) van aparte en stock_limites_repetidos, para poder verlos y eliminarlos.
        $todosLosLimites = StockLimite::with(['almacen:id,nombre', 'sector:id,nombre'])
            ->where('producto_id', $producto->id)
            ->orderBy('updated_at')
            ->orderBy('id')
            ->get(['id', 'almacen_id', 'sector_id', 'stock_minimo', 'stock_maximo', 'updated_at']);
        $porAlmacen = $todosLosLimites->keyBy('almacen_id'); // se queda con el último (el más reciente)

        $stockLimites = $porAlmacen
            ->map(function ($limites) {
                return [
                    'id'           => $limites->id,
                    'sector_id'    => $limites->sector_id,
                    'stock_minimo' => (int) $limites->stock_minimo,
                    'stock_maximo' => (int) $limites->stock_maximo,
                ];
            })
            ->toArray();

        $payload['stock_limites'] = $stockLimites;
        $payload['stock_limites_repetidos'] = $todosLosLimites
            ->reject(fn($l) => $porAlmacen[$l->almacen_id]->id === $l->id)
            ->map(fn($l) => [
                'id'           => $l->id,
                'almacen_id'   => $l->almacen_id,
                'almacen'      => $l->almacen?->nombre,
                'sector_id'    => $l->sector_id,
                'sector'       => $l->sector?->nombre,
                'stock_minimo' => (int) $l->stock_minimo,
                'stock_maximo' => (int) $l->stock_maximo >= 999999 ? null : (int) $l->stock_maximo,
            ])
            ->values()
            ->toArray();

        return Inertia::render('productos/form', [
            'producto'                       => $payload,
            'categorias'                     => [], // ✨ Búsqueda dinámica via /api/app/categorias-crud?q= (la categoría actual está en producto.categoria)
            'marcas'                         => [], // ✨ Búsqueda dinámica via /api/app/marcas?q= (la marca actual está en producto.marca)
            'proveedores'                    => \App\Models\Proveedor::porEmpresa()->orderBy('nombre')->get(['id', 'nombre', 'razon_social']),  // ✅ Filtrado
            'unidades'                       => UnidadMedida::porEmpresa()->orderBy('nombre')->get(['id', 'codigo', 'nombre']),  // ✅ Filtrado
            'tipos_precio'                   => TipoPrecio::getOptions(),  // ✅ Usa getOptions() que incluye porcentaje_ganancia
            'configuraciones_ganancias'      => \App\Models\ConfiguracionGlobal::configuracionesGanancias(),
            'almacenes'                      => $almacenesSelect,    // ✨ MEJORADO: Solo almacenes activos
            'sectores'                       => $sectoresPorAlmacen, // ✨ MEJORADO: Con descripción, stock limits e indicador de genérico
            'permite_productos_fraccionados' => $empresa?->permite_productos_fraccionados ?? false,
            'es_farmacia'                    => $empresa?->es_farmacia ?? false,
            'permite_vender_sin_stock'       => $empresa?->permite_vender_sin_stock ?? false,  // ✅ NUEVO
            'permite_productos_alquilables'  => $empresa?->permite_productos_alquilables ?? false,  // ✅ NUEVO
            'permite_productos_comida'       => $empresa?->permite_productos_comida ?? false,  // ✅ NUEVO
            'permite_productos_combo'        => $empresa?->permite_productos_combo ?? false,  // ✅ NUEVO
            'permite_productos_adicionales'  => $empresa?->permite_productos_adicionales ?? false,  // ✅ NUEVO
            'permite_productos_produccion'   => $empresa?->permite_productos_produccion ?? false,  // ✅ NUEVO
            'productos'                      => [], // ✨ Vacío - búsqueda dinámica via /api/app/productos/buscar
        ]);
    }

    /**
     * DELETE productos/{producto}/stock-limites/{limite}: elimina un límite de stock del producto.
     * No toca el stock; solo quita el mín/máx de esa ubicación.
     */
    public function eliminarStockLimite(Producto $producto, int $limite): JsonResponse
    {
        $almacenIds = Almacen::where('empresa_id', auth()->user()->empresa_id)->pluck('id');
        $registro   = StockLimite::where('producto_id', $producto->id)
            ->whereIn('almacen_id', $almacenIds)
            ->findOrFail($limite);

        $registro->delete();

        Log::info('🗑️ [ProductoController] Límite de stock eliminado desde el formulario', [
            'stock_limite_id' => $registro->id,
            'producto_id'     => $producto->id,
            'almacen_id'      => $registro->almacen_id,
            'sector_id'       => $registro->sector_id,
            'stock_minimo'    => $registro->stock_minimo,
            'stock_maximo'    => $registro->stock_maximo,
            'user_id'         => auth()->id(),
        ]);

        return response()->json(['success' => true, 'message' => 'Límite de stock eliminado']);
    }

    public function update(UpdateProductoRequest $request, Producto $producto): RedirectResponse
    {
        // ✨ NUEVO: Verificar que el producto pertenece a la empresa del usuario autenticado
        $userEmpresaId = auth()->user()?->empresa_id;
        // Si el usuario no tiene empresa_id (ej: admin global) o coincide, permitir acceso
        if ($userEmpresaId && $producto->empresa_id !== $userEmpresaId) {
            abort(403, 'No tienes permiso para editar este producto');
        }

        // Data already validated and prepared by UpdateProductoRequest
        $data = $request->validated();

        try {
            DB::transaction(function () use ($data, $request, $producto) {
                // 🔥 HELPER: Convertir strings vacíos a null para campos nullable
                $sanitize = fn($value) => (is_string($value) && $value === '') ? null : $value;

                $producto->update([
                    'nombre'                  => $data['nombre'],
                    'sku'                     => array_key_exists('sku', $data) ? $sanitize($data['sku']) : $producto->sku,
                    'descripcion'             => array_key_exists('descripcion', $data) ? $sanitize($data['descripcion']) : $producto->descripcion,
                    'peso'                    => $data['peso'] ?? $producto->peso,
                    'unidad_medida_id'        => $data['unidad_medida_id'] ?? $producto->unidad_medida_id,
                    'categoria_id'            => array_key_exists('categoria_id', $data) ? $sanitize($data['categoria_id']) : $producto->categoria_id,
                    'marca_id'                => array_key_exists('marca_id', $data) ? $sanitize($data['marca_id']) : $producto->marca_id,
                    'proveedor_id'            => array_key_exists('proveedor_id', $data) ? $sanitize($data['proveedor_id']) : $producto->proveedor_id,
                    'stock_minimo'            => $data['stock_minimo'] ?? $producto->stock_minimo,
                    'stock_maximo'            => $data['stock_maximo'] ?? $producto->stock_maximo,
                    'limite_venta'            => array_key_exists('limite_venta', $data) ? $sanitize($data['limite_venta']) : $producto->limite_venta,
                    'es_producto_comida'      => array_key_exists('es_producto_comida', $data) ? $data['es_producto_comida'] : $producto->es_producto_comida,
                    'permite_venta_sin_stock' => array_key_exists('permite_venta_sin_stock', $data) ? $data['permite_venta_sin_stock'] : $producto->permite_venta_sin_stock,
                    'permite_cantidad_decimal' => array_key_exists('permite_cantidad_decimal', $data) ? $data['permite_cantidad_decimal'] : $producto->permite_cantidad_decimal,
                    'es_producto_adicional'   => array_key_exists('es_producto_adicional', $data) ? $data['es_producto_adicional'] : $producto->es_producto_adicional,
                    'puede_tener_producto_adicional' => array_key_exists('puede_tener_producto_adicional', $data) ? $data['puede_tener_producto_adicional'] : $producto->puede_tener_producto_adicional,
                    'es_alquilable'           => array_key_exists('es_alquilable', $data) ? $data['es_alquilable'] : $producto->es_alquilable, // ✨ NUEVO
                    'es_combo'                => array_key_exists('es_combo', $data) ? $data['es_combo'] : $producto->es_combo, // ✨ NUEVO
                    'es_servicio'             => array_key_exists('es_servicio', $data) ? (bool) $data['es_servicio'] : $producto->es_servicio,
                    'principio_activo'        => array_key_exists('principio_activo', $data) ? $sanitize($data['principio_activo']) : $producto->principio_activo,
                    'uso_de_medicacion'       => array_key_exists('uso_de_medicacion', $data) ? $sanitize($data['uso_de_medicacion']) : $producto->uso_de_medicacion,
                    'visible_app'             => $data['visible_app'] ?? $producto->visible_app,                  // ✨ NUEVO - Visible en app
                    'es_de_produccion'        => $data['es_de_produccion'] ?? $producto->es_de_produccion,          // 🏭 NUEVO - Indicador de producción
                    'activo'                  => $data['activo'] ?? $producto->activo,
                ]);

                $this->sincronizarProveedores($producto, $data);

                // 🔥 Gestión de códigos de barra - Permitir eliminación completa
                // Detectar si el usuario intencionalmente quiere eliminar los códigos (array vacío)
                $codigosVacioIntencional = $request->has('codigos_vacío_intencional');
                $hayCodigosEnRequest = $request->has('codigos');

                if ($hayCodigosEnRequest || $codigosVacioIntencional) {
                    $codigosValidos = [];
                    if (! empty($data['codigos']) && is_array($data['codigos'])) {
                        $codigosValidos = array_values(array_filter(array_map(fn($c) => is_string($c) ? trim($c) : '', $data['codigos']), fn($c) => $c !== ''));
                    }

                    if (! empty($codigosValidos)) {
                        // Obtener códigos existentes para comparar
                        $codigosExistentes = $producto->codigosBarra()->get();
                        $codigosNuevos = array_map('strtolower', $codigosValidos);

                        // Eliminar códigos que ya no están en los datos enviados (hard delete)
                        foreach ($codigosExistentes as $codigoExistente) {
                            if (!in_array(strtolower($codigoExistente->codigo), $codigosNuevos)) {
                                $codigoExistente->forceDelete(); // Hard delete
                            }
                        }

                        // Crear o actualizar códigos válidos
                        foreach ($codigosValidos as $index => $codigo) {
                            $existente = $producto->codigosBarra()->whereRaw('LOWER(codigo) = ?', [strtolower($codigo)])->first();
                            if ($existente) {
                                $existente->update(['es_principal' => $index === 0, 'activo' => true]);
                            } else {
                                CodigoBarra::create([
                                    'producto_id'  => $producto->id,
                                    'codigo'       => $codigo,
                                    'tipo'         => 'EAN',
                                    'es_principal' => $index === 0,
                                    'activo'       => true,
                                ]);
                            }
                        }
                        $principal = $codigosValidos[0];
                        $producto->update(['codigo_barras' => $principal, 'codigo_qr' => $principal]);
                    } else {
                        // 🔥 Si no hay códigos válidos Y el usuario lo hizo intencionalmente:
                        // ELIMINAR COMPLETAMENTE todos los códigos de barra existentes
                        if ($codigosVacioIntencional || (empty($data['codigos']) && $hayCodigosEnRequest)) {
                            Log::info('🔥 Eliminando TODOS los códigos de barra del producto', [
                                'producto_id' => $producto->id,
                                'producto_sku' => $producto->sku,
                                'motivo' => 'Usuario eliminó todos los códigos',
                            ]);
                            $producto->codigosBarra()->forceDelete(); // Hard delete - eliminar completamente
                            $producto->update(['codigo_barras' => null, 'codigo_qr' => null]);
                        }
                    }
                }

                // Precios s��lo si vienen
                if ($request->has('precios')) {
                    // ✅ NUEVO (2026-10-30): Recordar los precios activos para registrar en historial los que se quitan
                    $preciosActivosAntes = $producto->precios()->where('activo', true)->get();
                    $producto->precios()->update(['activo' => false]);
                    if (! empty($data['precios']) && is_array($data['precios'])) {
                        $montoBase = 0.0;
                        foreach ($data['precios'] as $pp) {
                            $tpIdTmp = $pp['tipo_precio_id'] ?? $this->determinarTipoPrecioId($pp['nombre'] ?? '');
                            $tpTmp   = TipoPrecio::find($tpIdTmp);
                            if ($tpTmp && $tpTmp->es_precio_base) {
                                $montoBase = (float) ($pp['monto'] ?? 0);
                                break;
                            }
                        }
                        foreach ($data['precios'] as $precioData) {
                            // Validar que tenga monto válido
                            if (empty($precioData['monto']) || ! is_numeric($precioData['monto'])) {
                                continue;
                            }

                            $tipoPrecioId = $precioData['tipo_precio_id'] ?? null;
                            $tipoPrecio   = TipoPrecio::find($tipoPrecioId);

                            if (! $tipoPrecio) {
                                continue; // Si no existe el tipo de precio, saltarlo
                            }

                            // ✅ IMPORTANTE: Validar que no exista un precio activo para ESTA COMBINACIÓN
                            // producto_id + tipo_precio_id + unidad_medida_id (NULL para base)
                            $precioExistente = PrecioProducto::where('producto_id', $producto->id)
                                ->where('tipo_precio_id', $tipoPrecioId)
                                ->where('unidad_medida_id', $precioData['unidad_medida_id'] ?? null)
                                ->where('activo', false) // Buscamos el que ya desactivamos arriba
                                ->first();

                            if ($precioExistente) {
                                // Si existe, reactivarlo y actualizar
                                $monto      = (float) $precioData['monto'];
                                $esBase     = (bool) $tipoPrecio->es_precio_base;
                                $margen     = $esBase ? 0.0 : max(0.0, $monto - $montoBase);
                                $porcentaje = ($esBase || $montoBase <= 0) ? 0.0 : (($monto - $montoBase) / max($montoBase, 1)) * 100;
                                $nombre     = $precioData['nombre'] ?? $tipoPrecio->nombre;


                                $precioExistente->update([
                                    'nombre'                     => $nombre,
                                    'precio'                     => $monto,
                                    'unidad_medida_id'           => $precioData['unidad_medida_id'] ?? null,
                                    'es_precio_base'             => $esBase,
                                    'margen_ganancia'            => $margen,
                                    'porcentaje_ganancia'        => $porcentaje,
                                    'activo'                     => true,
                                    'motivo_cambio'              => 'Edición de producto', // Lo usa PrecioProductoObserver en historial_precios
                                    // ✅ NOTA: updated_at se actualiza automáticamente por Laravel
                                ]);
                                continue;
                            }

                            $monto      = (float) $precioData['monto'];
                            $esBase     = (bool) $tipoPrecio->es_precio_base;
                            $margen     = $esBase ? 0.0 : max(0.0, $monto - $montoBase);
                            $porcentaje = ($esBase || $montoBase <= 0) ? 0.0 : (($monto - $montoBase) / max($montoBase, 1)) * 100;

                            // Generar nombre automáticamente basado en el tipo de precio
                            $nombre = $precioData['nombre'] ?? $tipoPrecio->nombre;


                            $precioNuevo = PrecioProducto::create([
                                'producto_id'                => $producto->id,
                                'nombre'                     => $nombre,
                                'precio'                     => $monto,
                                'tipo_precio_id'             => $tipoPrecioId,
                                'unidad_medida_id'           => $precioData['unidad_medida_id'] ?? null,
                                'es_precio_base'             => $esBase,
                                'margen_ganancia'            => $margen,
                                'porcentaje_ganancia'        => $porcentaje,
                                'activo'                     => true,
                                'fecha_ultima_actualizacion' => now(),
                            ]);

                            // ✅ NUEVO (2026-10-30): El observer solo registra actualizaciones; registrar también el alta
                            $this->registrarHistorialPrecio($precioNuevo, 0, $monto, 'Precio agregado en edición de producto');
                        }
                    }

                    // ✅ NUEVO (2026-10-30): Precios que estaban activos y se quitaron en el formulario
                    $idsQuitados = $preciosActivosAntes->pluck('id')
                        ->diff($producto->precios()->where('activo', true)->pluck('id'));
                    foreach ($preciosActivosAntes->whereIn('id', $idsQuitados) as $precioQuitado) {
                        $this->registrarHistorialPrecio($precioQuitado, (float) $precioQuitado->precio, 0, 'Precio quitado en edición de producto');
                    }
                }

                // 4. Actualizar conversiones de unidad (si es fraccionado)
                if ($data['es_fraccionado'] ?? false) {
                    // Eliminar conversiones actuales
                    $producto->conversiones()->delete();

                    // Crear nuevas conversiones
                    $conversiones = $data['conversiones'] ?? [];
                    Log::info('📋 Conversiones recibidas en backend:', [
                        'cantidad' => count($conversiones),
                        'conversiones' => $conversiones,
                    ]);
                    foreach ($conversiones as $idx => $conv) {
                        $datosCrear = [
                            'producto_id'             => $producto->id,
                            'unidad_base_id'          => $conv['unidad_base_id'],
                            'unidad_destino_id'       => $conv['unidad_destino_id'],
                            'producto_destino_id'     => $conv['producto_destino_id'] ?? null, // ✨ NUEVO: Producto destino para fraccionamientos
                            'factor_conversion'       => $conv['factor_conversion'],
                            'nombre_cuando_se_vende_como' => $conv['nombre_cuando_se_vende_como'] ?? null, // ✨ NUEVO (2026-09-06)
                            'activo'                  => $conv['activo'] ?? true,
                            'es_conversion_principal' => $conv['es_conversion_principal'] ?? false,
                        ];
                        Log::info("✨ Creando conversión [$idx]:", $datosCrear);
                        \App\Models\ConversionUnidadProducto::create($datosCrear);
                    }

                    // Actualizar es_fraccionado en el producto
                    $producto->update(['es_fraccionado' => true]);

                    Log::info('Conversiones de unidad actualizadas', [
                        'producto_id' => $producto->id,
                    ]);
                } else {
                    // Si ya no es fraccionado, eliminar conversiones existentes
                    $producto->conversiones()->delete();
                    $producto->update(['es_fraccionado' => false]);
                }

                // Eliminar imágenes de galería marcadas
                $galeriaEliminar = $request->input('galeria_eliminar', []);
                if (is_array($galeriaEliminar) && ! empty($galeriaEliminar)) {
                    $imagenes = ImagenProducto::whereIn('id', $galeriaEliminar)->where('producto_id', $producto->id)->get();
                    foreach ($imagenes as $img) {
                        $path = str_replace(Storage::disk('public')->url('/'), '', $img->url);
                        if ($path) {
                            Storage::disk('public')->delete($path);
                        }
                        $img->delete();
                    }
                }

                // Quitar perfil si se solicitó
                if ($request->boolean('remove_perfil')) {
                    $perfilActual = $producto->imagenes()->where('es_principal', true)->first();
                    if ($perfilActual) {
                        $path = str_replace(Storage::disk('public')->url('/'), '', $perfilActual->url);
                        if ($path) {
                            Storage::disk('public')->delete($path);
                        }
                        $perfilActual->delete();
                    }
                }

                // Reemplazar perfil si viene nuevo
                if ($request->hasFile('perfil')) {
                    ImagenProducto::where('producto_id', $producto->id)->update(['es_principal' => false]);
                    $file = $request->file('perfil');
                    $path = $file->store('productos', 'public');
                    ImagenProducto::create([
                        'producto_id'  => $producto->id,
                        'url'          => Storage::disk('public')->url($path),
                        'es_principal' => true,
                        'orden'        => 0,
                    ]);
                }
                // anexar nuevas galería
                if ($request->hasFile('galeria')) {
                    $currentMaxOrden = (int) ($producto->imagenes()->max('orden') ?? -1);
                    foreach ($request->file('galeria') as $idx => $file) {
                        $path = $file->store('productos', 'public');
                        ImagenProducto::create([
                            'producto_id'  => $producto->id,
                            'url'          => Storage::disk('public')->url($path),
                            'es_principal' => false,
                            'orden'        => $currentMaxOrden + 1 + $idx,
                        ]);
                    }
                }

                // ✨ NUEVO: Procesar array de almacenes para actualizar/crear StockProducto records
                if (! empty($data['almacenes']) && is_array($data['almacenes'])) {
                    Log::info('📦 UPDATE PRODUCTO - Almacenes recibidos del frontend:', [
                        'producto_id'     => $producto->id,
                        'almacenes_count' => count($data['almacenes']),
                    ]);

                    foreach ($data['almacenes'] as $idx => $almacenRaw) {
                        Log::info("🔍 Almacén [$idx] datos crudos del request:", [
                            'keys' => array_keys((array) $almacenRaw),
                            'full' => $almacenRaw,
                        ]);
                    }

                    // Obtener IDs de almacenes en el nuevo array para identificar cuáles se eliminaron
                    $nuevosAlmacenIds = array_filter(array_map(function ($a) {
                        return ! empty($a['almacen_id']) ? (int) $a['almacen_id'] : null;
                    }, $data['almacenes']));

                    // Soft delete almacenes que no están en el nuevo array
                    // ✅ ACTUALIZADO (2026-10-30): Registrar la salida del stock que se quita en movimientos_inventario
                    $stocksQuitados = StockProducto::where('producto_id', $producto->id)
                        ->whereNotIn('almacen_id', $nuevosAlmacenIds)
                        ->get();
                    foreach ($stocksQuitados as $stockQuitado) {
                        $antes = $stockQuitado->only(['cantidad', 'cantidad_disponible', 'cantidad_reservada']);
                        $stockQuitado->delete(); // SoftDelete
                        $this->registrarMovimientoEdicionStock(
                            $stockQuitado,
                            $antes,
                            ['cantidad' => 0, 'cantidad_disponible' => 0, 'cantidad_reservada' => 0],
                            'Almacén quitado en edición de producto'
                        );
                    }

                    // Stocks que el formulario ya identifica por id (no deben emparejarse con filas nuevas)
                    $idsStockEnRequest = array_values(array_filter(array_map(
                        fn($a) => ! empty($a['id']) ? (int) $a['id'] : null,
                        $data['almacenes']
                    )));

                    // Crear o actualizar StockProducto para cada almacén en el array
                    foreach ($data['almacenes'] as $almacenData) {
                        if (empty($almacenData['almacen_id'])) {
                            continue; // Saltar almacenes sin ID
                        }

                        $almacenId = (int) $almacenData['almacen_id'];
                        $sectorId  = $this->sectorDelAlmacen($almacenData['sector_id'] ?? null, $almacenId);

                        // Convertir stock a números
                        // Con decimales: guardar el producto no debe truncar un stock como 8.9091
                        $cantidadTotal      = (float) ($almacenData['stock'] ?? 0);
                        $cantidadDisponible = (float) ($almacenData['cantidad_disponible'] ?? $cantidadTotal);
                        $cantidadReservada  = (float) ($almacenData['cantidad_reservada'] ?? 0);

                        // Validar que cantidad_total >= (disponible + reservada)
                        $suma = $cantidadDisponible + $cantidadReservada;
                        if ($suma > $cantidadTotal) {
                            Log::warning('StockProducto: Invariante roto en actualización', [
                                'producto_id'         => $producto->id,
                                'almacen_id'          => $almacenId,
                                'cantidad_total'      => $cantidadTotal,
                                'cantidad_disponible' => $cantidadDisponible,
                                'cantidad_reservada'  => $cantidadReservada,
                            ]);
                            // Ajustar disponible para cumplir invariante
                            $cantidadDisponible = $cantidadTotal - $cantidadReservada;
                        }

                        // Buscar StockProducto existente (incluyendo soft-deleted)
                        // ✨ IMPORTANTE: Si viene con ID del frontend, usarlo directamente. Si no, buscar por la combinación
                        $lote                = $almacenData['lote'] ?? '';
                        $stockIdFromFrontend = $almacenData['id'] ?? null; // ✨ NUEVO: Obtener ID del frontend si existe

                        Log::info('🔍 Buscando StockProducto:', [
                            'stock_id_from_frontend' => $stockIdFromFrontend,
                            'producto_id'            => $producto->id,
                            'almacen_id'             => $almacenId,
                            'sector_id'              => $sectorId,
                            'lote'                   => $lote,
                        ]);

                        // Si viene el ID del frontend, usarlo para búsqueda directa (más eficiente y seguro)
                        if ($stockIdFromFrontend) {
                            // Solo stock de ESTE producto (evita modificar un stock ajeno si llega un id equivocado)
                            $stockExistente = StockProducto::withTrashed()
                                ->where('producto_id', $producto->id)
                                ->find($stockIdFromFrontend);
                            Log::info('✅ Búsqueda por ID:', [
                                'stock_id'   => $stockIdFromFrontend,
                                'encontrado' => $stockExistente ? 'SÍ' : 'NO',
                                'deleted_at' => $stockExistente?->deleted_at,
                            ]);
                        } else {
                            // Si no viene ID, buscar SOLO por producto, almacén y lote (NO por sector)
                            // Esto permite actualizar el sector de lotes existentes sin crear duplicados
                            // ✅ CORREGIDO (2026-10-30): "sin lote" se guarda como NULL; buscar '' no lo encontraba y
                            // se creaba un StockProducto duplicado. Se excluyen los stocks que vienen con id en este request.
                            $stockExistente = StockProducto::withTrashed()
                                ->where('producto_id', $producto->id)
                                ->where('almacen_id', $almacenId)
                                ->when(
                                    $lote === '' || $lote === null,
                                    fn($q) => $q->where(fn($q) => $q->whereNull('lote')->orWhere('lote', '')),
                                    fn($q) => $q->where('lote', $lote)
                                )
                                ->whereNotIn('id', $idsStockEnRequest)
                                ->orderByRaw('deleted_at IS NOT NULL') // preferir el activo
                                ->orderBy('id')
                                ->first();
                            Log::info('✅ Búsqueda por combinación (sin sector):', [
                                'encontrado'    => $stockExistente ? 'SÍ' : 'NO',
                                'sector_anterior' => $stockExistente?->sector_id,
                                'sector_nuevo' => $sectorId,
                                'coincidencias' => StockProducto::withTrashed()
                                    ->where('producto_id', $producto->id)
                                    ->where('almacen_id', $almacenId)
                                    ->where('lote', $lote)
                                    ->count(),
                            ]);
                        }

                        if ($stockExistente) {
                            Log::info('✅ StockProducto encontrado - ACTUALIZANDO:', [
                                'stock_id'          => $stockExistente->id,
                                'sector_anterior'   => $stockExistente->sector_id,
                                'sector_nuevo'      => $sectorId,
                                'anterior_cantidad' => $stockExistente->cantidad,
                                'nueva_cantidad'    => $cantidadTotal,
                            ]);
                            // ✅ NUEVO (2026-10-30): Un stock eliminado no cuenta; su salida ya se registró al quitarlo
                            $stockAntes = $stockExistente->trashed()
                                ? ['cantidad' => 0, 'cantidad_disponible' => 0, 'cantidad_reservada' => 0]
                                : $stockExistente->only(['cantidad', 'cantidad_disponible', 'cantidad_reservada']);

                            // Restaurar si estaba soft-deleted, luego actualizar
                            $stockExistente->restore();

                            $updateData = [
                                // Sin sector válido: el actual si es de este almacén, si no el genérico (repara filas con sector de otro almacén)
                                'sector_id'           => $sectorId
                                    ?? $this->sectorDelAlmacen($stockExistente->sector_id, $almacenId)
                                    ?? \App\Models\Almacen::find($almacenId)?->sectorGenerico()?->id,
                                'lote'                => $almacenData['lote'] ?? $stockExistente->lote,
                                'fecha_vencimiento'   => ! empty($almacenData['fecha_vencimiento']) ? $almacenData['fecha_vencimiento'] : $stockExistente->fecha_vencimiento,
                                'fecha_actualizacion' => now(),
                                'cantidad'            => $cantidadTotal,
                                'cantidad_disponible' => $cantidadDisponible,
                                'cantidad_reservada'  => $cantidadReservada,
                            ];

                            Log::debug('🔄 Datos a actualizar en StockProducto:', $updateData);
                            $stockExistente->update($updateData);
                            $this->registrarMovimientoEdicionStock(
                                $stockExistente,
                                $stockAntes,
                                $stockExistente->only(['cantidad', 'cantidad_disponible', 'cantidad_reservada']),
                                'Stock modificado en edición de producto'
                            );
                            Log::info('✅ StockProducto actualizado exitosamente:', [
                                'stock_id' => $stockExistente->id,
                                'sector_actualizado' => $stockExistente->fresh()->sector_id,
                            ]);

                            // ✨ NUEVO: Actualizar los límites de stock en stock_limites
                            // ✨ IMPORTANTE: Un producto en un almacén solo puede estar en UN sector
                            // Si el sector cambió, eliminar TODOS los registros anteriores
                            $stockMinimo = isset($almacenData['stock_minimo']) ? (int) $almacenData['stock_minimo'] : 0;
                            $stockMaximo = isset($almacenData['stock_maximo']) ? (int) $almacenData['stock_maximo'] : 999999;

                            if ($stockMinimo > 0 || $stockMaximo < 999999) {
                                // 🔥 LIMPIEZA: Eliminar TODOS los límites anteriores para este producto-almacén
                                // porque solo puede haber uno (el sector cambió o hay duplicados)
                                StockLimite::where('producto_id', $producto->id)
                                    ->where('almacen_id', $almacenId)
                                    ->delete();

                                // ✨ Crear el nuevo registro con el sector actual
                                StockLimite::create([
                                    'producto_id'  => $producto->id,
                                    'almacen_id'   => $almacenId,
                                    'sector_id'    => $sectorId ?? $stockExistente->sector_id,
                                    'stock_minimo' => $stockMinimo,
                                    'stock_maximo' => $stockMaximo,
                                ]);

                                Log::info('✅ StockLimite actualizado (sin duplicados)', [
                                    'producto_id' => $producto->id,
                                    'almacen_id'  => $almacenId,
                                    'sector_id'   => $sectorId ?? $stockExistente->sector_id,
                                    'stock_minimo' => $stockMinimo,
                                    'stock_maximo' => $stockMaximo,
                                ]);
                            }
                        } else {
                            Log::info('➕ StockProducto NO encontrado - CREANDO:', [
                                'producto_id' => $producto->id,
                                'almacen_id'  => $almacenId,
                                'sector_id'   => $sectorId,
                                'lote'        => $lote,
                            ]);

                            // Crear nuevo StockProducto
                            $nuevoStock = StockProducto::create([
                                'producto_id'         => $producto->id,
                                'almacen_id'          => $almacenId,
                                'sector_id'           => $sectorId,
                                'cantidad'            => $cantidadTotal,
                                'cantidad_disponible' => $cantidadDisponible,
                                'cantidad_reservada'  => $cantidadReservada,
                                'lote'                => $almacenData['lote'] ?? null,
                                'fecha_vencimiento'   => ! empty($almacenData['fecha_vencimiento']) ? $almacenData['fecha_vencimiento'] : null,
                                'fecha_actualizacion' => now(),
                            ]);

                            $this->registrarMovimientoEdicionStock(
                                $nuevoStock,
                                ['cantidad' => 0, 'cantidad_disponible' => 0, 'cantidad_reservada' => 0],
                                $nuevoStock->only(['cantidad', 'cantidad_disponible', 'cantidad_reservada']),
                                'Almacén agregado en edición de producto'
                            );

                            Log::info('✅ StockProducto CREADO EXITOSAMENTE:', [
                                'stock_id'            => $nuevoStock->id,
                                'producto_id'         => $nuevoStock->producto_id,
                                'almacen_id'          => $nuevoStock->almacen_id,
                                'sector_id'           => $nuevoStock->sector_id,
                                'cantidad'            => $nuevoStock->cantidad,
                                'lote'                => $nuevoStock->lote,
                                'fecha_vencimiento'   => $nuevoStock->fecha_vencimiento,
                            ]);

                            // ✨ NUEVO: Guardar los límites de stock en stock_limites para el nuevo registro
                            $stockMinimo = isset($almacenData['stock_minimo']) ? (int) $almacenData['stock_minimo'] : 0;
                            $stockMaximo = isset($almacenData['stock_maximo']) ? (int) $almacenData['stock_maximo'] : 999999;

                            if ($stockMinimo > 0 || $stockMaximo < 999999) {
                                StockLimite::updateOrCreate(
                                    [
                                        'producto_id'  => $producto->id,
                                        'almacen_id'   => $almacenId,
                                        'sector_id'    => $nuevoStock->sector_id,
                                    ],
                                    [
                                        'stock_minimo' => $stockMinimo,
                                        'stock_maximo' => $stockMaximo,
                                    ]
                                );
                            }
                        }
                    }

                    Log::info('✅ PROCESAMIENTO DE ALMACENES COMPLETADO:', [
                        'producto_id'     => $producto->id,
                        'almacenes_procesados' => count($data['almacenes']),
                    ]);
                }

                // 🏭 NUEVO: Actualizar receta e ingredientes si es_de_produccion = true
                if ($data['es_de_produccion'] ?? false) {
                    $ingredientes = $data['ingredientes'] ?? [];
                    $receta = $producto->receta;

                    if (!empty($ingredientes)) {
                        // Si no existe receta, crearla
                        if (!$receta) {
                            $receta = Receta::create([
                                'producto_id' => $producto->id,
                                'empresa_id'  => $producto->empresa_id,
                                'nombre'      => "{$producto->nombre} - Receta",
                                'descripcion' => $data['descripcion'] ?? '',
                                'activo'      => true,
                            ]);
                        } else {
                            // Actualizar descripción de la receta
                            $receta->update([
                                'descripcion'   => $data['descripcion'] ?? '',
                                'instrucciones' => $data['instrucciones'] ?? null,
                            ]);
                        }

                        // Eliminar ingredientes actuales
                        $receta->ingredientes()->delete();

                        // Crear nuevos ingredientes
                        foreach ($ingredientes as $ing) {
                            if (empty($ing['producto_id'])) {
                                continue;
                            }

                            RecetaIngrediente::create([
                                'receta_id'          => $receta->id,
                                'producto_id'        => $ing['producto_id'],
                                'cantidad_requerida' => $ing['cantidad_requerida'] ?? 1,
                                'unidad_medida_id'   => $ing['unidad_medida_id'] ?? null, // 🏭 NUEVO: Guardar unidad de medida
                            ]);
                        }

                        Log::info('🏭 Receta actualizada con ingredientes', [
                            'producto_id'      => $producto->id,
                            'receta_id'        => $receta->id,
                            'ingredientes_qty' => count(array_filter(array_column($ingredientes, 'producto_id'))),
                        ]);
                    } elseif ($receta) {
                        // Si es_de_produccion=true pero no hay ingredientes, eliminar la receta
                        $receta->ingredientes()->delete();
                        $receta->delete();
                        Log::info('🏭 Receta eliminada (no hay ingredientes)', [
                            'producto_id' => $producto->id,
                        ]);
                    }
                } else {
                    // Si es_de_produccion=false, eliminar receta si existe
                    $receta = $producto->receta;
                    if ($receta) {
                        $receta->ingredientes()->delete();
                        $receta->delete();
                        Log::info('🏭 Receta eliminada (producto no es de producción)', [
                            'producto_id' => $producto->id,
                        ]);
                    }
                }

                // Composición del combo: solo si el formulario la mandó (otros clientes no la tocan)
                if (! empty($data['combo_enviado'])) {
                    if ($producto->es_combo) {
                        ComboComposicionService::sincronizar($producto, $data['combo_items'] ?? [], $data['combo_grupo'] ?? null);
                    } else {
                        ComboComposicionService::limpiar($producto);
                    }
                }
            });
        } catch (\Exception $e) {
            // Capturar excepciones de validación de precios (margen de ganancia)
            if (str_contains($e->getMessage(), 'margen de ganancia')) {
                return back()->withErrors(['precios' => $e->getMessage()]);
            }
            // Re-lanzar otras excepciones
            throw $e;
        }

        return redirect()->route('productos.edit', $producto->id)->with('success', 'Producto actualizado correctamente');
    }

    public function destroy(Producto $producto): RedirectResponse
    {
        // delete images files too
        foreach ($producto->imagenes as $img) {
            $path = str_replace(Storage::disk('public')->url('/'), '', $img->url);
            if ($path) {
                Storage::disk('public')->delete($path);
            }
        }
        $producto->imagenes()->delete();
        $producto->delete();

        return redirect()->route('productos.index')->with('success', 'Producto eliminado');
    }

    /**
     * ✅ NUEVO (2026-10-30): Registrar en movimientos_inventario un cambio de stock hecho desde la edición del producto.
     * No hace nada si la cantidad total no cambió.
     */
    private function registrarMovimientoEdicionStock(StockProducto $stock, array $antes, array $despues, string $observacion): void
    {
        $diferencia = (float) $despues['cantidad'] - (float) $antes['cantidad'];
        if (abs($diferencia) < 0.0001) {
            return;
        }

        $tipoAjuste = TipoAjusteInventario::where('clave', 'CORRECCION')->first();

        MovimientoInventario::create([
            'stock_producto_id'             => $stock->id,
            'cantidad'                      => $diferencia,
            'cantidad_anterior'             => $antes['cantidad'],
            'cantidad_posterior'            => $despues['cantidad'],
            'cantidad_total_anterior'       => $antes['cantidad'],
            'cantidad_total_posterior'      => $despues['cantidad'],
            'cantidad_disponible_anterior'  => $antes['cantidad_disponible'],
            'cantidad_disponible_posterior' => $despues['cantidad_disponible'],
            'cantidad_reservada_anterior'   => $antes['cantidad_reservada'],
            'cantidad_reservada_posterior'  => $despues['cantidad_reservada'],
            'fecha'                         => now(),
            'observacion'                   => $observacion,
            'tipo'                          => $diferencia > 0 ? MovimientoInventario::TIPO_ENTRADA_AJUSTE : MovimientoInventario::TIPO_SALIDA_AJUSTE,
            'user_id'                       => Auth::id(),
            'tipo_ajuste_inventario_id'     => $tipoAjuste?->id,
            'referencia_tipo'               => 'EDICION_PRODUCTO',
            'referencia_id'                 => $stock->producto_id,
            'ip_dispositivo'                => request()->ip(),
        ]);
    }

    /**
     * ✅ NUEVO (2026-10-30): Registrar en historial_precios el alta o baja de un precio desde la edición del producto.
     * Las modificaciones de un precio existente las registra PrecioProductoObserver.
     */
    private function registrarHistorialPrecio(PrecioProducto $precio, float $anterior, float $nuevo, string $motivo): void
    {
        HistorialPrecio::create([
            'precio_producto_id' => $precio->id,
            'valor_anterior'     => $anterior,
            'valor_nuevo'        => $nuevo,
            'porcentaje_cambio'  => $anterior != 0 ? (($nuevo - $anterior) / $anterior) * 100 : 100,
            'fecha_cambio'       => now(),
            'motivo'             => $motivo,
            'usuario'            => Auth::user()?->name ?? 'sistema',
            'tipo_precio_id'     => $precio->tipo_precio_id,
        ]);
    }

    /**
     * Determinar el ID del tipo de precio basado en el nombre
     */
    private function determinarTipoPrecioId(string $nombre): int
    {
        $nombre = strtolower($nombre);

        if (str_contains($nombre, 'costo') || str_contains($nombre, 'compra')) {
            return TipoPrecio::porCodigo('COSTO')?->id ?? 1;
        }
        if (str_contains($nombre, 'mayor') || str_contains($nombre, 'mayorista')) {
            return TipoPrecio::porCodigo('POR_MAYOR')?->id ?? 3;
        }
        if (str_contains($nombre, 'distribuidor')) {
            return TipoPrecio::porCodigo('DISTRIBUIDOR')?->id ?? 5;
        }
        if (str_contains($nombre, 'promocional') || str_contains($nombre, 'promoción')) {
            return TipoPrecio::porCodigo('PROMOCIONAL')?->id ?? 6;
        }
        if (str_contains($nombre, 'facturado')) {
            return TipoPrecio::porCodigo('FACTURADO')?->id ?? 4;
        }

        // Por defecto, precio de venta
        return TipoPrecio::porCodigo('VENTA')?->id ?? 2;
    }

    // ================================
    // MÉTODOS API
    // ================================

    /**
     * API: Listar productos
     *
     * Parámetros query:
     * - per_page: Cantidad de registros por página (default: 20)
     * - q: Búsqueda por nombre, código de barras, SKU o descripción
     * - categoria_id: Filtrar por categoría
     * - marca_id: Filtrar por marca
     * - proveedor_id: Filtrar por proveedor
     * - activo: Filtrar por estado (default: true)
     *
     * ✅ NOTA IMPORTANTE DE SEGURIDAD:
     * El almacén se obtiene SIEMPRE de empresa.almacen_id del usuario autenticado.
     * Se IGNORA COMPLETAMENTE cualquier parámetro 'almacen_id' en el request para
     * evitar que usuarios accedan a productos de otros almacenes.
     *
     * Respuesta:
     * - productos: Array paginado de productos con sus precios
     * - total: Total de productos encontrados
     */
    public function indexApi(Request $request): JsonResponse
    {
        $user = auth()->user();

        Log::info('🔍 [indexApi] INICIO', [
            'user_id'   => $user->id,
            'user_name' => $user->name,
        ]);

        $perPage     = $request->integer('per_page', 12);
        $q           = $request->string('q');
        $categoriaId = $request->integer('categoria_id');
        $marcaId     = $request->integer('marca_id');
        $proveedorId = $request->integer('proveedor_id');
        $activo      = $request->boolean('activo', true);

        // ✅ VALIDACIÓN 2: Obtener empresa del usuario autenticado
        $empresa = $user->empresa;

        // ✅ VALIDACIÓN 3: Obtener almacén de venta de la empresa del usuario autenticado
        // Se IGNORA COMPLETAMENTE cualquier parámetro 'almacen_id' en el request
        // El almacén se obtiene exclusivamente de: empresa->almacen_id
        $almacenId = $empresa->almacen_id;

        if (! $almacenId) {
            Log::warning('❌ [indexApi] Empresa sin almacén de venta');
            return response()->json([
                'message' => 'La empresa no tiene un almacén de venta asignado',
                'data'    => [],
            ], 403);
        }

        // Precargar el almacén para evitar N+1 queries
        $almacenPrincipal = Almacen::find($almacenId);

        // Convertir búsqueda a minúsculas para hacer búsqueda case-insensitive
        $searchLower = $q ? strtolower($q) : '';

        // ✅ Obtener ID del tipo de precio de venta dinámicamente por código
        try {
            $tipoPrecioVentaId = $this->getTipoPrecioVentaId();
            Log::info('✅ [indexApi] Tipo de precio VENTA obtenido', [
                'tipo_precio_id' => $tipoPrecioVentaId,
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [indexApi] ' . $e->getMessage());
            return response()->json([
                'message' => $e->getMessage(),
                'data'    => [],
            ], 500);
        }

        // 🔍 DEBUGGEO: Verificar stock y precios
        $productosConStock = Producto::whereHas('stock', function ($q) use ($almacenId) {
            $q->where('almacen_id', $almacenId)->where('cantidad_disponible', '>', 0);
        })->count();

        $productosConPrecio = Producto::whereHas('precios', function ($q) use ($tipoPrecioVentaId) {
            $q->where('tipo_precio_id', $tipoPrecioVentaId)->where('activo', true)->where('precio', '>', 0);
        })->count();

        Log::info('📊 [indexApi] DEBUGGEO STOCK Y PRECIO', [
            'almacen_id'                 => $almacenId,
            'tipo_precio_venta_id'       => $tipoPrecioVentaId,
            'productos_con_stock'        => $productosConStock,
            'productos_con_precio_venta' => $productosConPrecio,
            'empresa_id'                 => $empresa->id,
        ]);

                                   // 🔍 DEBUG: Construir query base para testear ILIKE
        $searchTerm = (string) $q; // Convertir Stringable a string

        $query = Producto::with([
            'categoria:id,nombre',
            'marca:id,nombre',
            'proveedor:id,nombre,razon_social',
            'imagenes:id,producto_id,url,es_principal,orden',
            'precios'    => function ($precioQuery) {
                $precioQuery->where('activo', true)
                    ->select('id', 'producto_id', 'tipo_precio_id', 'unidad_medida_id', 'nombre', 'precio', 'es_precio_base', 'margen_ganancia', 'porcentaje_ganancia')
                    ->with('tipoPrecio:id,nombre,codigo');
            },
            'stock.almacen:id,nombre',
            'unidad:id,codigo,nombre',
            // ✅ NUEVO: Cargar combos con productos relacionados
            'comboItems' => fn($query) => $query->with('producto:id,nombre,sku,descripcion'),
            // 'comboGrupos' => fn($query) => $query->with('items.producto:id,nombre,sku,descripcion'),
        ])->where('empresa_id', $empresa->id);

        // ✅ BÚSQUEDA: Aplicar ILIKE
        if ($searchTerm) {
            $query = $query->where(function ($subQuery) use ($searchTerm) {
                $subQuery->whereRaw('nombre ILIKE ?', ["%{$searchTerm}%"])
                    ->orWhereRaw('sku ILIKE ?', ["%{$searchTerm}%"])
                    ->orWhereRaw('descripcion ILIKE ?', ["%{$searchTerm}%"])
                    ->orWhereHas('codigosBarra', function ($codigosQuery) use ($searchTerm) {
                        $codigosQuery->whereRaw('codigo ILIKE ?', ["%{$searchTerm}%"])
                            ->where('activo', true);
                    })
                    ->orWhereHas('marca', function ($marcaQuery) use ($searchTerm) {
                        $marcaQuery->whereRaw('nombre ILIKE ?', ["%{$searchTerm}%"]);
                    })
                    ->orWhereHas('categoria', function ($categoriaQuery) use ($searchTerm) {
                        $categoriaQuery->whereRaw('nombre ILIKE ?', ["%{$searchTerm}%"]);
                    });
            });
            Log::info('🔍 [indexApi] BÚSQUEDA', ['searchTerm' => $searchTerm]);
        }

        // ✅ FILTROS HABILITADOS (2026-03-17):
        // 1. Stock > 0 en el almacén (para productos normales)
        // 2. Precio de venta activo > 0 (para productos normales)
        // 3. Combos: solo requieren ser activos y visibles (su capacidad se calcula dinámicamente)
        // 4. Productos activos
        // 5. Productos visibles en app (✨ NUEVO - 2026-03-22)
        $query = $query
            ->when($categoriaId, fn($q) => $q->where('categoria_id', $categoriaId))
            ->when($marcaId, fn($q) => $q->where('marca_id', $marcaId))
            ->when($proveedorId, fn($q) => $q->where('proveedor_id', $proveedorId))
            // ✅ MEJORADO (2026-04-24): COMBOS NO requieren stock record
            // Los combos son productos virtuales, su disponibilidad se calcula desde sus componentes
            ->where(function ($q) use ($almacenId, $tipoPrecioVentaId) {
                // Combos: deben ser activos y visibles
                // Su capacidad se calcula dinámicamente en ComboStockService
                $q->where(function ($comboQ) {
                    $comboQ->where('es_combo', true);
                })
                // O productos normales: con stock y precio
                    ->orWhere(function ($subQ) use ($almacenId, $tipoPrecioVentaId) {
                        $subQ->where('es_combo', false)
                            ->whereHas('stock', function ($stockQuery) use ($almacenId) {
                                $stockQuery->where('almacen_id', $almacenId)
                                    ->where('cantidad_disponible', '>', 0);
                            })
                            ->whereHas('precios', function ($precioQuery) use ($tipoPrecioVentaId) {
                                $precioQuery->where('tipo_precio_id', $tipoPrecioVentaId)
                                    ->where('activo', true)
                                    ->where('precio', '>', 0);
                            });
                    });
            })
            ->where('activo', $activo)
            ->where('visible_app', true); // ✨ NUEVO - Solo productos visibles en app

        $productos = $query
        // ✅ NUEVO: Ordenar combos primero (es_combo DESC), luego por nombre
            ->orderByDesc('es_combo')
            ->orderBy('nombre')
            ->paginate($perPage)
            ->through(function ($producto) use ($almacenId, $almacenPrincipal, $tipoPrecioVentaId) {
                // ✅ Cargar relaciones necesarias (similar a mapearProductos)
                $producto->load([
                    'codigosBarra' => function ($q) {
                        $q->where('activo', true)->select('id', 'producto_id', 'codigo', 'tipo', 'es_principal');
                    },
                    'comboItems'   => function ($q) {
                        $q->select('id', 'combo_id', 'producto_id', 'cantidad', 'precio_unitario', 'tipo_precio_id', 'es_obligatorio')
                            ->with([
                                'producto' => function ($pq) {
                                    $pq->select('id', 'nombre', 'sku', 'descripcion', 'peso', 'codigo_barras', 'codigo_qr', 'activo', 'es_combo', 'es_fraccionado', 'unidad_medida_id', 'categoria_id', 'marca_id', 'proveedor_id');
                                },
                                'producto.unidad:id,nombre,codigo',
                                'producto.categoria:id,nombre',
                                'producto.marca:id,nombre',
                                'producto.proveedor:id,nombre',
                                'producto.imagenes:id,producto_id,url,es_principal,orden',
                                'tipoPrecio:id,nombre,codigo',
                            ]);
                    },
                    'comboGrupos'  => function ($q) {
                        $q->select('id', 'combo_id', 'nombre_grupo', 'cantidad_a_llevar', 'precio_grupo')
                            ->with('items.producto:id,nombre,sku');
                    },
                ]);

                // ✅ Obtener stock consolidado (maneja productos normales y combos)
                $stockInfo          = ProductoStockService::obtenerStockProducto($producto->id, $almacenId);
                $cantidadTotal      = $stockInfo['stock_total'];
                $cantidadDisponible = $stockInfo['stock_disponible'];
                $cantidadReservada  = $stockInfo['stock_reservado'];
                $capacidad          = $stockInfo['capacidad'];

                // Obtener segundo código de barra
                $segundoCodigoBarra = CodigoBarra::obtenerSegundoCodigoActivo($producto->id) ?? $producto->codigo_barras ?? '';

                // ✅ NUEVO: Preparar items del combo con detalles correctos
                $comboItems = [];
                if ($producto->es_combo && $producto->comboItems->count() > 0) {
                    $capacidadInfo = ComboStockService::calcularCapacidadConDetalles($producto->id, $almacenId);

                    $comboItems = $producto->comboItems
                        ->map(function ($item) use ($capacidadInfo, $almacenId) {
                            $itemStockInfo   = ProductoStockService::obtenerStockProducto($item->producto_id, $almacenId);
                            $stockDisponible = $itemStockInfo['stock_disponible'];
                            $stockTotal      = $itemStockInfo['stock_total'];

                            $detalle = collect($capacidadInfo['detalles'])
                                ->firstWhere('producto_id', $item->producto_id);

                            $stockReservado = $itemStockInfo['stock_reservado'];
                            $productoItem   = $item->producto;

                            return [
                                'id'                => $item->id,
                                'combo_id'          => $item->combo_id,
                                'producto_id'       => $item->producto_id,
                                'cantidad'          => (float) $item->cantidad,
                                'precio_unitario'   => (float) $item->precio_unitario,
                                'tipo_precio_id'    => $item->tipo_precio_id,
                                'tipo_precio'       => $item->tipoPrecio ? [
                                    'id'     => $item->tipoPrecio->id,
                                    'nombre' => $item->tipoPrecio->nombre,
                                    'codigo' => $item->tipoPrecio->codigo,
                                ] : null,
                                'es_obligatorio'    => (bool) $item->es_obligatorio,
                                'es_cuello_botella' => $detalle['es_cuello_botella'] ?? false,
                                'combos_posibles'   => $detalle['combos_posibles'] ?? 0,
                                'producto'          => [
                                    'id'                   => $productoItem?->id,
                                    'nombre'               => $productoItem?->nombre,
                                    'sku'                  => $productoItem?->sku,
                                    'descripcion'          => $productoItem?->descripcion,
                                    'peso'                 => $productoItem?->peso,
                                    'activo'               => $productoItem?->activo,
                                    'es_combo'             => $productoItem?->es_combo,
                                    'es_fraccionado'       => $productoItem?->es_fraccionado,
                                    'unidad_medida_id'     => $productoItem?->unidad_medida_id,
                                    'unidad_medida_nombre' => $productoItem?->unidad?->nombre,
                                    'categoria_id'         => $productoItem?->categoria_id,
                                    'categoria'            => $productoItem?->categoria?->nombre,
                                    'marca_id'             => $productoItem?->marca_id,
                                    'marca'                => $productoItem?->marca?->nombre,
                                    'proveedor_id'         => $productoItem?->proveedor_id,
                                    'proveedor'            => $productoItem?->proveedor?->nombre,
                                    'imagenes'             => $productoItem?->imagenes ?? [],
                                    'stock'                => (int) $stockDisponible,
                                    'stock_disponible'     => (int) $stockDisponible,
                                    'stock_total'          => (int) $stockTotal,
                                    'stock_reservado'      => (int) $stockReservado,
                                ],
                            ];
                        })
                        ->values()
                        ->all();
                }

                $almacenNombre = $producto->stock
                    ->where('almacen_id', $almacenId)
                    ->first()?->almacen?->nombre ?? 'Almacénesss Principal';

                return [
                    'id'                        => $producto->id,
                    'nombre'                    => $producto->nombre,
                    'sku'                       => $producto->sku,
                    'descripcion'               => $producto->descripcion,
                    'peso'                      => $producto->peso,
                    'unidad_medida_id'          => $producto->unidad_medida_id,
                    'unidad_medida_nombre'      => $producto->unidad?->nombre,
                    'activo'                    => $producto->activo,
                    'limite_venta'              => $producto->limite_venta,
                    'categoria_id'              => $producto->categoria_id,
                    'categoria'                 => $producto->categoria?->nombre,
                    'marca_id'                  => $producto->marca_id,
                    'marca'                     => $producto->marca?->nombre,
                    'proveedor_id'              => $producto->proveedor_id,
                    'proveedor'                 => $producto->proveedor?->nombre,
                    'imagenes'                  => $producto->imagenes ?? [],
                    'codigos_barra'             => $segundoCodigoBarra,
                    'precios'                   => $producto->precios,

                    // ✅ STOCK: Consolidado considerando combos
                    'stock'                     => (int) ($producto->es_combo ? $capacidad : $cantidadDisponible),
                    'stock_disponible'          => (int) ($producto->es_combo ? $capacidad : $cantidadDisponible),
                    'stock_total'               => (int) ($producto->es_combo ? $capacidad : $cantidadTotal),
                    'stock_reservado'           => (int) ($producto->es_combo ? 0 : $cantidadReservada),

                    // ✅ COMBO: Campos mejorados
                    'es_combo'                  => (bool) $producto->es_combo,
                    'combo_items'               => $comboItems,
                    'combo_items_seleccionados' => [],
                    'capacidad'                 => $capacidad,
                    'almacen_id'                => $almacenId,
                    'almacen_nombre'            => $almacenNombre,
                ];

            });

        // ✅ Guardar datos de paginación ANTES de filtrar
        $paginationData = [
            'current_page' => $productos->currentPage(),
            'per_page'     => $productos->perPage(),
            'total'        => $productos->total(),
            'last_page'    => $productos->lastPage(),
        ];

        // ✅ Filtrar combos sin capacidad (igual que productos normales sin stock)
        $productosFiltered = $productos->filter(function ($producto) {
            if ($producto['es_combo'] && ($producto['capacidad'] ?? 0) <= 0) {
                return false;
            }
            return true;
        })->values();

        Log::info('✅ [indexApi] PRODUCTOS FINALES', [
            'total_con_capacidad' => $productosFiltered->count(),
            'por_pagina'          => $perPage,
        ]);

        return ApiResponse::success([
            'data'         => $productosFiltered->toArray(),
            'current_page' => $paginationData['current_page'],
            'per_page'     => $paginationData['per_page'],
            'total'        => $paginationData['total'],
            'last_page'    => $paginationData['last_page'],
        ]);
    }

    /**
     * API: Buscar producto por código de barra
     * Retorna el producto si lo encuentra por código de barra
     */
    public function buscarPorCodigoBarras(Request $request): JsonResponse
    {
        try {
            $codigo = $request->string('codigo');

            if (!$codigo) {
                return response()->json([
                    'success' => false,
                    'message' => 'Código de barra requerido',
                ], 400);
            }

            // ✅ Buscar por código de barra
            $producto = Producto::whereHas('codigosBarra', function ($query) use ($codigo) {
                $query->where('codigo', $codigo)->where('activo', true);
            })
            ->with([
                'categoria:id,nombre',
                'marca:id,nombre',
                'proveedor:id,nombre,razon_social',
                'unidad:id,nombre,codigo',
                'imagenes:id,producto_id,url,es_principal,orden',
                'stock:id,producto_id,almacen_id,sector_id,cantidad,cantidad_disponible',
                'stock.almacen:id,nombre',
                'stock.sector:id,nombre',
                'stockLimites:id,producto_id,almacen_id,sector_id,stock_minimo,stock_maximo,capacidad_advertencia',
            ])
            ->first();

            if (!$producto) {
                print('❌ Producto no encontrado con código: ' . $codigo);
                return response()->json([
                    'success' => false,
                    'message' => 'Producto no encontrado',
                ], 404);
            }

            print('✅ Producto encontrado: ' . $producto->nombre);

            // Formatear respuesta con información de stock
            $stocksPorUbicacion = $producto->stock?->map(function ($stock) {
                return [
                    'id' => $stock->id,
                    'almacen_id' => $stock->almacen_id,
                    'almacen_nombre' => $stock->almacen?->nombre,
                    'sector_id' => $stock->sector_id,
                    'sector_nombre' => $stock->sector?->nombre,
                    'cantidad' => (float) $stock->cantidad,
                    'cantidad_disponible' => (float) $stock->cantidad_disponible,
                ];
            })->toArray() ?? [];

            $limitesPorUbicacion = $producto->stockLimites?->map(function ($limite) {
                return [
                    'id' => $limite->id,
                    'almacen_id' => $limite->almacen_id,
                    'sector_id' => $limite->sector_id,
                    'stock_minimo' => (int) $limite->stock_minimo,
                    'stock_maximo' => (int) $limite->stock_maximo,
                    'capacidad_advertencia' => (int) $limite->capacidad_advertencia,
                ];
            })->toArray() ?? [];

            $productoFormato = [
                'id' => $producto->id,
                'nombre' => $producto->nombre,
                'sku' => $producto->sku,
                'unidad_medida_id' => $producto->unidad_medida_id,
                'unidad_nombre' => $producto->unidad?->nombre ?? 'Unidad',
                'stocks' => $stocksPorUbicacion,
                'limites' => $limitesPorUbicacion,
                'stock_total' => collect($stocksPorUbicacion)->sum('cantidad'),
            ];

            return response()->json([
                'success' => true,
                'status' => 200,
                'message' => 'Producto encontrado',
                'data' => $productoFormato,
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [buscarPorCodigoBarras] Error', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al buscar producto',
            ], 500);
        }
    }

    /**
     * API: Obtener TODOS los productos sin filtros (para gestor de inventario)
     *
     * ✅ Sin filtro de empresa
     * ✅ Sin filtro de almacén
     * ✅ Devuelve TODOS los productos
     *
     * Úsalo cuando necesites ver todos los productos del sistema
     */
    public function indexApiAll(Request $request): JsonResponse
    {
        try {
            $perPage = $request->integer('per_page', 20);
            $q = $request->string('q');
            $categoriaId = $request->integer('categoria_id');
            $marcaId = $request->integer('marca_id');
            $proveedorId = $request->integer('proveedor_id');
            $activo = $request->boolean('activo', true);

            $searchTerm = (string) $q;

            $query = Producto::with([
                'categoria:id,nombre',
                'marca:id,nombre',
                'proveedor:id,nombre,razon_social',
                'imagenes:id,producto_id,url,es_principal,orden',
                'precios' => function ($precioQuery) {
                    $precioQuery->where('activo', true)
                        ->select('id', 'producto_id', 'tipo_precio_id', 'unidad_medida_id', 'nombre', 'precio', 'es_precio_base', 'margen_ganancia', 'porcentaje_ganancia')
                        ->with('tipoPrecio:id,nombre,codigo');
                },
                'codigosBarra:id,producto_id,codigo,tipo,es_principal,activo',
                'unidad:id,codigo,nombre',
                'stock' => function ($stockQuery) {
                    $stockQuery->select('id', 'producto_id', 'almacen_id', 'sector_id', 'cantidad', 'cantidad_disponible', 'lote', 'fecha_vencimiento')
                        ->with([
                            'almacen:id,nombre',
                            'sector:id,nombre,almacen_id'
                        ]);
                },
                // ✨ NUEVO: Cargar stock_limites con información de sector y almacén
                'stockLimites' => function ($q) {
                    $q->select('id', 'producto_id', 'almacen_id', 'sector_id', 'stock_minimo', 'stock_maximo')
                      ->with([
                          'sector:id,nombre',
                          'almacen:id,nombre',
                      ]);
                },
            ]);

            // ✅ BÚSQUEDA: Aplicar ILIKE
            if ($searchTerm) {
                $query = $query->where(function ($subQuery) use ($searchTerm) {
                    $subQuery->whereRaw('nombre ILIKE ?', ["%{$searchTerm}%"])
                        ->orWhereRaw('sku ILIKE ?', ["%{$searchTerm}%"])
                        ->orWhereRaw('descripcion ILIKE ?', ["%{$searchTerm}%"]);
                });
            }

            // ✅ FILTROS OPCIONALES
            if ($categoriaId) {
                $query->where('categoria_id', $categoriaId);
            }

            if ($marcaId) {
                $query->where('marca_id', $marcaId);
            }

            if ($proveedorId) {
                $query->where('proveedor_id', $proveedorId);
            }

            if ($activo) {
                $query->where('activo', true);
            }

            // ✅ ORDENAR POR ID DESC (productos más nuevos primero)
            $query->orderBy('id', 'desc');

            // ✅ PAGINAR
            $productos = $query->paginate($perPage);

            return response()->json([
                'success' => true,
                'status' => 200,
                'message' => 'Operación exitosa',
                'data' => $productos,
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [indexApiAll] Error', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener productos',
            ], 500);
        }
    }

    /**
     * API: Obtener filtros disponibles (categorías y marcas)
     *
     * Retorna todas las categorías y marcas con productos activos
     * disponibles en el almacén de la empresa del usuario autenticado
     */
    public function filtros(): JsonResponse
    {
        $user = auth()->user();

        if (! $user) {
            return response()->json([
                'message' => 'No autenticado',
                'data'    => [],
            ], 401);
        }

        try {
            // Obtener empresa del usuario autenticado
            $empresa = $user->empresa;
            if (! $empresa) {
                return response()->json([
                    'message' => 'El usuario no tiene asociada una empresa',
                    'data'    => [],
                ], 403);
            }

            $almacenId = $empresa->almacen_id;
            if (! $almacenId) {
                return response()->json([
                    'message' => 'La empresa no tiene un almacén de venta asignado',
                    'data'    => [],
                ], 403);
            }

            // Obtener ID del tipo de precio de venta
            $tipoPrecioVentaId = $this->getTipoPrecioVentaId();

            // Obtener categorías con productos activos que tienen stock y precio
            $categorias = Categoria::whereHas('productos', function ($query) use ($almacenId, $tipoPrecioVentaId, $empresa) {
                $query->where('productos.activo', true)
                    ->where('productos.empresa_id', $empresa->id)
                    ->whereHas('stock', function ($q) use ($almacenId) {
                        $q->where('almacen_id', $almacenId)
                            ->where('cantidad_disponible', '>', 0);
                    })
                    ->whereHas('precios', function ($q) use ($tipoPrecioVentaId) {
                        $q->where('tipo_precio_id', $tipoPrecioVentaId)
                            ->where('activo', true)
                            ->where('precio', '>', 0);
                    });
            })
                ->orderBy('nombre')
                ->select('id', 'nombre')
                ->get();

            // Obtener marcas con productos activos que tienen stock y precio
            $marcas = Marca::whereHas('productos', function ($query) use ($almacenId, $tipoPrecioVentaId, $empresa) {
                $query->where('productos.activo', true)
                    ->where('productos.empresa_id', $empresa->id)
                    ->whereHas('stock', function ($q) use ($almacenId) {
                        $q->where('almacen_id', $almacenId)
                            ->where('cantidad_disponible', '>', 0);
                    })
                    ->whereHas('precios', function ($q) use ($tipoPrecioVentaId) {
                        $q->where('tipo_precio_id', $tipoPrecioVentaId)
                            ->where('activo', true)
                            ->where('precio', '>', 0);
                    });
            })
                ->orderBy('nombre')
                ->select('id', 'nombre')
                ->get();

            return response()->json([
                'success' => true,
                'data'    => [
                    'categorias' => $categorias,
                    'marcas'     => $marcas,
                ],
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [filtros] Error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Error al obtener filtros: ' . $e->getMessage(),
                'data'    => [],
            ], 500);
        }
    }

    /**
     * API: Mostrar producto específico
     *
     * Parámetros query:
     * - almacen_id: ID del almacén para consultar stock (default: almacén principal de config)
     *
     * Respuesta incluye stock desglosado por almacenes
     */
    public function showApi(Producto $producto, Request $request): JsonResponse
    {
        // ✨ NUEVO: Verificar que el producto pertenece a la empresa del usuario autenticado
        $userEmpresaId = auth()->user()?->empresa_id;
        // Si el usuario no tiene empresa_id (ej: admin global) o coincide, permitir acceso
        if ($userEmpresaId && $producto->empresa_id !== $userEmpresaId) {
            return response()->json([
                'message' => 'No tienes permiso para ver este producto',
                'data'    => [],
            ], 403);
        }

        // Almacén dinámico: desde request o config
        // Nota: $request->integer() retorna 0 si no existe, no null, así que usamos has()
        $almacenId = $request->has('almacen_id')
            ? $request->integer('almacen_id')
            : config('inventario.almacen_principal_id', 1);

        // Precargar el almacén para evitar N+1 queries (solo almacenes de la empresa)
        $almacenPrincipal = Almacen::porEmpresa()->find($almacenId);

        $producto->load([
            'categoria:id,nombre',
            'marca:id,nombre',
            'proveedor:id,nombre,razon_social',
            'unidad:id,nombre',
            'stock' => function ($q) {
                $q->with(['almacen:id,nombre', 'sector:id,nombre']);
            },
            // ✨ NUEVO: Cargar stock_limites con información de almacén y sector
            'stockLimites' => function ($q) {
                $q->select('id', 'producto_id', 'almacen_id', 'sector_id', 'stock_minimo', 'stock_maximo')
                  ->with([
                      'sector:id,nombre',
                      'almacen:id,nombre',
                  ]);
            },
            'precios'      => function ($q) {
                // Cargar SOLO precios activos con relación a tipo de precio
                $q->where('activo', true)
                    ->select('id', 'producto_id', 'tipo_precio_id', 'unidad_medida_id', 'nombre', 'precio', 'es_precio_base', 'margen_ganancia', 'porcentaje_ganancia')
                    ->with('tipoPrecio:id,nombre,codigo');
            },
            'codigosBarra' => function ($q) {
                // Cargar códigos de barra activos
                $q->where('activo', true)
                    ->select('id', 'producto_id', 'codigo', 'tipo', 'es_principal');
            },
            'imagenes',
            // ✅ NUEVO: Cargar combos con productos relacionados
            'comboItems'   => fn($query)   => $query->with('producto:id,nombre,sku,descripcion'),
            'comboGrupos'  => fn($query)  => $query->with('items.producto:id,nombre,sku,descripcion'),
        ]);

        // Consolidar stock por almacén (suma de lotes)
        $stockConsolidado = $producto->stock->groupBy('almacen_id')->map(function ($stocks) {
            $primero = $stocks->first();
            return [
                'almacen_id'          => $primero->almacen_id,
                'almacen_nombre'      => $primero->almacen?->nombre ?? 'Almacén Desconocido',
                'cantidad'            => (int) $stocks->sum('cantidad'),
                'cantidad_disponible' => (int) $stocks->sum('cantidad_disponible'),
                'cantidad_reservada'  => (int) $stocks->sum('cantidad_reservada'),
            ];
        })->values();

        // Stock del almacén principal/seleccionado (consolidado)
        $stockPrincipalConsolidado = $stockConsolidado->firstWhere('almacen_id', $almacenId);

        if (! $stockPrincipalConsolidado) {
            $stockPrincipalConsolidado = [
                'almacen_id'          => $almacenId,
                'almacen_nombre'      => $almacenPrincipal->nombre ?? 'Almacén Principal',
                'cantidad'            => 0,
                'cantidad_disponible' => 0,
                'cantidad_reservada'  => 0,
            ];
        }

        // Detalle de stock por lotes (para gestionar inventario)
        $stockPorLotes = $producto->stock
            ->where('almacen_id', $almacenId)
            ->map(fn($s) => [
                'id'                  => $s->id,
                'almacen_id'          => $s->almacen_id,
                'lote'                => $s->lote,
                'fecha_vencimiento'   => $s->fecha_vencimiento?->format('Y-m-d'),
                'cantidad'            => (int) $s->cantidad,
                'cantidad_disponible' => (int) $s->cantidad_disponible,
                'cantidad_reservada'  => (int) $s->cantidad_reservada,
            ])->values();

        // ✅ Obtener precio de venta para mostrar al cliente (dinámico por código 'VENTA')
        $tipoPrecioVentaId = $this->getTipoPrecioVentaId();
        $precioVenta       = $producto->precios->firstWhere('tipo_precio_id', $tipoPrecioVentaId);

        // Obtener solo el string del segundo código de barra
        $segundoCodigoBarra = CodigoBarra::obtenerSegundoCodigoActivo($producto->id) ?? $producto->codigo_barras ?? '';

        // ✅ NUEVO: Calcular capacidad del combo si aplica
        $capacidadCombo = null;
        if ($producto->es_combo && $producto->comboItems && $producto->comboItems->isNotEmpty()) {
            // Capacidad = mínimo de (stock_disponible / cantidad_requerida) para items obligatorios
            $capacidades = $producto->comboItems
                ->filter(fn($item) => $item->es_obligatorio)
                ->map(function ($item) {
                    $stock    = $item->stock_disponible ?? 0;
                    $cantidad = $item->cantidad > 0 ? $item->cantidad : 1;
                    return intdiv((int) $stock, (int) $cantidad);
                });

            $capacidadCombo = $capacidades->isNotEmpty() ? $capacidades->min() : 0;
        }

        // Retornar producto con estructura mejorada de stock
        return ApiResponse::success([
            'id'                  => $producto->id,
            'nombre'              => $producto->nombre,
            'sku'                 => $producto->sku,
            'descripcion'         => $producto->descripcion,
            'peso'                => $producto->peso,
            'unidad_medida_id'    => $producto->unidad_medida_id,
            'codigo_barras'       => $producto->codigo_barras,
            'codigo_qr'           => $producto->codigo_qr,
            'stock_minimo'        => $producto->stock_minimo,
            'stock_maximo'        => $producto->stock_maximo,
            'activo'              => $producto->activo,
            'fecha_creacion'      => $producto->fecha_creacion,
            'es_alquilable'       => $producto->es_alquilable,
            'categoria_id'        => $producto->categoria_id,
            'marca_id'            => $producto->marca_id,
            'proveedor_id'        => $producto->proveedor_id,
            'categoria'           => $producto->categoria,
            'marca'               => $producto->marca,
            'proveedor'           => $producto->proveedor,
            'unidad'              => $producto->unidad,
            'precios'             => $producto->precios,
            'codigosBarra'        => $producto->codigosBarra, // Relación completa (array de objetos)
            'imagenes'            => $producto->imagenes,

            // Para mostrar al cliente
            'precio'              => $precioVenta ? (float) $precioVenta->precio : 0,
            'cantidad_disponible' => $stockPrincipalConsolidado['cantidad_disponible'],

            // Stock consolidado del almacén principal/seleccionado
            'stock_principal'     => [
                'almacen_id'          => $stockPrincipalConsolidado['almacen_id'],
                'almacen_nombre'      => $stockPrincipalConsolidado['almacen_nombre'],
                'cantidad'            => $stockPrincipalConsolidado['cantidad'],
                'cantidad_disponible' => $stockPrincipalConsolidado['cantidad_disponible'],
                'cantidad_reservada'  => $stockPrincipalConsolidado['cantidad_reservada'],
            ],

            // Stock por almacenes consolidado (para reportes/dashboards)
            'stock_por_almacenes' => $stockConsolidado,

            // Detalle de lotes del almacén seleccionado (para gestionar inventario)
            'stock_por_lotes'     => $stockPorLotes,

            // ✅ Relación stock completa (para el modelo Producto de Flutter)
            'stock' => $producto->stock->map(fn($s) => [
                'id'                  => $s->id,
                'producto_id'         => $s->producto_id,
                'almacen_id'          => $s->almacen_id,
                'sector_id'           => $s->sector_id,
                'cantidad'            => (int) $s->cantidad,
                'cantidad_disponible' => (int) $s->cantidad_disponible,
                'lote'                => $s->lote,                              // ✨ NUEVO
                'fecha_vencimiento'   => $s->fecha_vencimiento?->format('Y-m-d'), // ✨ NUEVO
                'almacen'             => $s->almacen ? ['id' => $s->almacen->id, 'nombre' => $s->almacen->nombre] : null,
                'sector'              => $s->sector ? ['id' => $s->sector->id, 'nombre' => $s->sector->nombre] : null,
            ])->toArray(),

            // ✨ NUEVO: Relación stock_limites con información de almacén y sector
            'stock_limites' => $producto->stockLimites ? $producto->stockLimites->map(fn($sl) => [
                'id'               => $sl->id,
                'producto_id'      => $sl->producto_id,
                'almacen_id'       => $sl->almacen_id,
                'sector_id'        => $sl->sector_id,
                'stock_minimo'     => (int) $sl->stock_minimo,
                'stock_maximo'     => (int) $sl->stock_maximo,
                'almacen'          => $sl->almacen ? ['id' => $sl->almacen->id, 'nombre' => $sl->almacen->nombre] : null,
                'sector'           => $sl->sector ? ['id' => $sl->sector->id, 'nombre' => $sl->sector->nombre] : null,
            ])->toArray() : [],

            // Fraccionamiento: conversiones de unidad y productos hijo
            'es_fraccionado'      => (bool) $producto->es_fraccionado,
            'conversiones'        => $this->conversionesParaRespuesta($producto),

            // ✅ NUEVO: Campos de COMBO
            'es_combo'            => (bool) $producto->es_combo,
            'combo_items'         => $producto->comboItems ? $producto->comboItems->map(fn($item) => $item->toArray())->toArray() : [],
            'combo_grupos'        => $producto->comboGrupos ? $producto->comboGrupos->map(fn($grupo) => $grupo->toArray())->toArray() : [],
            'capacidad'           => $capacidadCombo,
        ]);
    }

    /**
     * Reglas de validación de conversiones de unidad (fraccionamiento) para la app móvil.
     * Mismo formato que el formulario web (StoreProductoRequest/UpdateProductoRequest).
     */
    private function reglasConversionesApi(): array
    {
        return [
            'es_fraccionado'                             => ['sometimes', 'boolean'],
            'conversiones'                               => ['nullable', 'array'],
            'conversiones.*.unidad_base_id'              => ['required', 'integer', 'exists:unidades_medida,id'],
            'conversiones.*.unidad_destino_id'           => ['required', 'integer', 'exists:unidades_medida,id'],
            'conversiones.*.producto_destino_id'         => ['nullable', 'integer', 'exists:productos,id'],
            'conversiones.*.factor_conversion'           => ['required', 'numeric', 'gt:0'],
            'conversiones.*.nombre_cuando_se_vende_como' => ['nullable', 'string', 'max:255'],
            'conversiones.*.activo'                      => ['nullable', 'boolean'],
            'conversiones.*.es_conversion_principal'     => ['nullable', 'boolean'],
        ];
    }

    /**
     * Valida las reglas de negocio de las conversiones (las mismas que aplica la web).
     * Solo actúa si la petición trae `es_fraccionado`: las versiones de la app que no
     * lo envían no tocan las conversiones existentes.
     *
     * @return string|null Mensaje de error, o null si es válido
     */
    private function validarConversionesApi(array $data, ?int $unidadProductoId, ?int $productoId = null): ?string
    {
        if (! array_key_exists('es_fraccionado', $data) || ! $data['es_fraccionado']) {
            return null;
        }

        $conversiones = $data['conversiones'] ?? [];
        if (empty($conversiones)) {
            return 'Un producto fraccionado debe tener al menos una conversión de unidad.';
        }

        $pares       = [];
        $principales = 0;
        $destinosIds = [];
        foreach ($conversiones as $conv) {
            $baseId    = (int) $conv['unidad_base_id'];
            $destinoId = (int) $conv['unidad_destino_id'];

            if ($unidadProductoId && $baseId !== $unidadProductoId) {
                return 'La unidad base de las conversiones debe ser la unidad de medida del producto.';
            }
            if ($baseId === $destinoId) {
                return 'La unidad destino no puede ser igual a la unidad base.';
            }
            if (in_array("{$baseId}-{$destinoId}", $pares, true)) {
                return 'No pueden existir dos conversiones con el mismo par de unidades.';
            }
            $pares[] = "{$baseId}-{$destinoId}";

            if (! empty($conv['producto_destino_id'])) {
                if ($productoId && (int) $conv['producto_destino_id'] === $productoId) {
                    return 'Un producto no puede fraccionarse en sí mismo.';
                }
                $destinosIds[] = (int) $conv['producto_destino_id'];
            }
            if (! empty($conv['es_conversion_principal'])) {
                $principales++;
            }
        }

        if ($principales !== 1) {
            return 'Debe haber exactamente una conversión marcada como principal.';
        }

        // Los productos hijo deben pertenecer a la misma empresa
        $destinosIds = array_unique($destinosIds);
        if ($destinosIds) {
            $empresaId = auth()->user()?->empresa_id;
            $propios   = Producto::whereIn('id', $destinosIds)->where('empresa_id', $empresaId)->count();
            if ($propios !== count($destinosIds)) {
                return 'El producto destino seleccionado no es válido.';
            }
        }

        return null;
    }

    /**
     * Reemplaza las conversiones del producto (igual que el update web: borra y recrea).
     * No hace nada si la petición no trae `es_fraccionado`.
     */
    private function guardarConversionesApi(Producto $producto, array $data): void
    {
        if (! array_key_exists('es_fraccionado', $data)) {
            return;
        }

        DB::transaction(function () use ($producto, $data) {
            $producto->conversiones()->delete();

            $esFraccionado = (bool) $data['es_fraccionado'];
            if ($esFraccionado) {
                foreach ($data['conversiones'] ?? [] as $conv) {
                    \App\Models\ConversionUnidadProducto::create([
                        'producto_id'                 => $producto->id,
                        'unidad_base_id'              => $conv['unidad_base_id'],
                        'unidad_destino_id'           => $conv['unidad_destino_id'],
                        'producto_destino_id'         => $conv['producto_destino_id'] ?? null,
                        'factor_conversion'           => $conv['factor_conversion'],
                        'nombre_cuando_se_vende_como' => $conv['nombre_cuando_se_vende_como'] ?? null,
                        'activo'                      => $conv['activo'] ?? true,
                        'es_conversion_principal'     => $conv['es_conversion_principal'] ?? false,
                    ]);
                }
            }

            $producto->update(['es_fraccionado' => $esFraccionado]);
        });
    }

    /**
     * Conversiones del producto con unidades y producto destino (hijo), para las respuestas.
     */
    private function conversionesParaRespuesta(Producto $producto): array
    {
        return $producto->conversiones()
            ->with([
                'unidadBase:id,nombre,codigo',
                'unidadDestino:id,nombre,codigo',
                'productoDestino:id,nombre,sku',
            ])
            ->get()
            ->map(fn($conv) => [
                'id'                          => $conv->id,
                'unidad_base_id'              => $conv->unidad_base_id,
                'unidad_destino_id'           => $conv->unidad_destino_id,
                'producto_destino_id'         => $conv->producto_destino_id,
                'factor_conversion'           => (float) $conv->factor_conversion,
                'nombre_cuando_se_vende_como' => $conv->nombre_cuando_se_vende_como,
                'activo'                      => (bool) $conv->activo,
                'es_conversion_principal'     => (bool) $conv->es_conversion_principal,
                'unidad_base'                 => $conv->unidadBase
                    ? ['id' => $conv->unidadBase->id, 'nombre' => $conv->unidadBase->nombre, 'codigo' => $conv->unidadBase->codigo]
                    : null,
                'unidad_destino'              => $conv->unidadDestino
                    ? ['id' => $conv->unidadDestino->id, 'nombre' => $conv->unidadDestino->nombre, 'codigo' => $conv->unidadDestino->codigo]
                    : null,
                'producto_destino'            => $conv->productoDestino
                    ? ['id' => $conv->productoDestino->id, 'nombre' => $conv->productoDestino->nombre, 'sku' => $conv->productoDestino->sku]
                    : null,
            ])
            ->toArray();
    }

    /**
     * Detecta lotes duplicados en stock_productos antes de guardar (app móvil: storeApi/updateApi).
     * Duplicado = mismo almacén + mismo lote (null y '' cuentan como "sin lote") + misma fecha de vencimiento:
     *  1) repetido dentro de la misma petición, o
     *  2) (al actualizar) una entrada SIN id que coincide con un registro existente, que debería editarse.
     * Devuelve el mensaje de advertencia o null si no hay duplicados.
     */
    private function detectarLotesDuplicados(array $almacenes, ?Producto $producto = null): ?string
    {
        $nombreAlmacen = fn(int $id) => Almacen::find($id)?->nombre ?? "Almacén {$id}";
        $describir = function (int $almacenId, ?string $lote, ?string $vence) use ($nombreAlmacen) {
            return $nombreAlmacen($almacenId) . ($lote ? " (lote {$lote}" : ' (sin lote')
                . ($vence ? ", vence {$vence})" : ')');
        };

        $vistos = [];
        foreach ($almacenes as $a) {
            if (empty($a['almacen_id'])) {
                continue;
            }
            $almacenId = (int) $a['almacen_id'];
            $lote      = isset($a['lote']) && trim((string) $a['lote']) !== '' ? trim((string) $a['lote']) : null;
            $vence     = ! empty($a['fecha_vencimiento']) ? substr((string) $a['fecha_vencimiento'], 0, 10) : null;
            $clave     = $almacenId . '|' . ($lote ?? '') . '|' . ($vence ?? '');

            if (isset($vistos[$clave])) {
                return "Estás duplicando el lote: {$describir($almacenId, $lote, $vence)} está agregado más de una vez. "
                    . 'Edita la cantidad del existente en lugar de agregar otro.';
            }
            $vistos[$clave] = true;

            // Entrada nueva (sin id) que ya existe en la base de datos
            if ($producto && empty($a['id'])) {
                $existente = StockProducto::where('producto_id', $producto->id)
                    ->where('almacen_id', $almacenId)
                    ->when(
                        $lote === null,
                        fn($q) => $q->where(fn($w) => $w->whereNull('lote')->orWhere('lote', '')),
                        fn($q) => $q->where('lote', $lote)
                    )
                    ->when(
                        $vence === null,
                        fn($q) => $q->whereNull('fecha_vencimiento'),
                        fn($q) => $q->whereDate('fecha_vencimiento', $vence)
                    )
                    ->first();

                if ($existente) {
                    return "Estás duplicando el lote: el producto ya tiene {$describir($almacenId, $lote, $vence)} "
                        . "(registro #{$existente->id}). Edita ese lote en lugar de agregar uno nuevo.";
                }
            }
        }

        return null;
    }

    /**
     * API: Crear producto
     */
    /**
     * Tipos de precio activos de la empresa para el formulario de la app.
     */
    public function tiposPrecioApi(): JsonResponse
    {
        $tipos = TipoPrecio::porEmpresa()->activos()->ordenados()->get()->map(fn ($tipo) => [
            'id'                  => $tipo->id,
            'codigo'              => $tipo->codigo,
            'nombre'              => $tipo->nombre,
            'es_precio_base'      => (bool) $tipo->es_precio_base,
            'porcentaje_ganancia' => (float) $tipo->porcentaje_ganancia,
        ]);

        return response()->json(['data' => $tipos]);
    }

    /**
     * Valida los precios de unidad base que manda la app. Igual que la web:
     * ningún tipo que no sea costo puede quedar por debajo del costo.
     */
    private function validarPreciosApi(?array $precios): ?string
    {
        if (empty($precios)) {
            return null;
        }

        $costo = null;
        foreach ($precios as $pp) {
            $tipo = TipoPrecio::find((int) ($pp['tipo_precio_id'] ?? 0));
            if ($tipo?->es_precio_base && (float) ($pp['monto'] ?? 0) > 0) {
                $costo = (float) $pp['monto'];
                break;
            }
        }
        if ($costo === null) {
            return null;
        }

        foreach ($precios as $pp) {
            $tipo  = TipoPrecio::find((int) ($pp['tipo_precio_id'] ?? 0));
            $monto = (float) ($pp['monto'] ?? 0);
            if ($tipo && ! $tipo->es_precio_base && $monto > 0 && $monto < $costo) {
                return "El precio de {$tipo->nombre} ({$monto}) no puede ser menor al costo ({$costo}).";
            }
        }

        return null;
    }

    /**
     * Sincroniza los precios de unidad base del producto con la lista de la app.
     * Solo toca precios sin unidad_medida_id: los precios de fraccionamiento no se alteran.
     * Un tipo que no viene en la lista (o viene con monto 0) se desactiva.
     */
    private function sincronizarPreciosApi(Producto $producto, array $precios): void
    {
        $validos = array_values(array_filter(
            $precios,
            fn ($pp) => isset($pp['tipo_precio_id']) && (float) ($pp['monto'] ?? 0) > 0
        ));
        $tiposEnviados = array_map(fn ($pp) => (int) $pp['tipo_precio_id'], $validos);

        $montoBase = 0.0;
        foreach ($validos as $pp) {
            if (TipoPrecio::find((int) $pp['tipo_precio_id'])?->es_precio_base) {
                $montoBase = (float) $pp['monto'];
                break;
            }
        }

        // 1) Quitar los precios base activos que ya no vienen en la lista
        // Base = sin unidad o en la unidad del propio producto (igual que la app al leer)
        $filtroBase = fn ($q) => $q->whereNull('unidad_medida_id')
            ->orWhere('unidad_medida_id', $producto->unidad_medida_id);

        $activosAntes = PrecioProducto::where('producto_id', $producto->id)
            ->where($filtroBase)
            ->where('activo', true)
            ->get();
        foreach ($activosAntes as $precioAnterior) {
            if (! in_array((int) $precioAnterior->tipo_precio_id, $tiposEnviados, true)) {
                // Query directa: la baja se registra en el historial abajo, sin duplicar
                PrecioProducto::whereKey($precioAnterior->id)->update(['activo' => false]);
                $this->registrarHistorialPrecio($precioAnterior, (float) $precioAnterior->precio, 0, 'Precio quitado desde la app');
            }
        }

        // 2) Crear o actualizar los precios enviados
        foreach ($validos as $pp) {
            $tipo = TipoPrecio::find((int) $pp['tipo_precio_id']);
            if (! $tipo) {
                continue;
            }

            $monto      = (float) $pp['monto'];
            $esBase     = (bool) $tipo->es_precio_base;
            $margen     = $esBase ? 0.0 : max(0.0, $monto - $montoBase);
            $porcentaje = ($esBase || $montoBase <= 0) ? 0.0 : (($monto - $montoBase) / max($montoBase, 1)) * 100;

            $existente = PrecioProducto::where('producto_id', $producto->id)
                ->where('tipo_precio_id', $tipo->id)
                ->where($filtroBase)
                ->first();

            if ($existente) {
                $existente->update([
                    'nombre'                     => $tipo->nombre,
                    'precio'                     => $monto,
                    'es_precio_base'             => $esBase,
                    'margen_ganancia'            => $margen,
                    'porcentaje_ganancia'        => $porcentaje,
                    'activo'                     => true,
                    'motivo_cambio'              => 'Edición desde la app',
                    'fecha_ultima_actualizacion' => now(),
                ]);
                continue;
            }

            $nuevo = PrecioProducto::create([
                'producto_id'                => $producto->id,
                'nombre'                     => $tipo->nombre,
                'precio'                     => $monto,
                'tipo_precio_id'             => $tipo->id,
                'es_precio_base'             => $esBase,
                'margen_ganancia'            => $margen,
                'porcentaje_ganancia'        => $porcentaje,
                'activo'                     => true,
                'fecha_ultima_actualizacion' => now(),
            ]);
            $this->registrarHistorialPrecio($nuevo, 0, $monto, 'Precio agregado desde la app');
        }
    }

    public function storeApi(Request $request): JsonResponse
    {
        $data = $request->validate([
            'nombre'                      => ['required', 'string', 'max:255'],
            'codigo'                      => ['nullable', 'string', 'max:100', 'unique:productos,codigo'],
            'precios'                     => ['nullable', 'array'],
            'precios.*.tipo_precio_id'    => ['required', 'integer', \Illuminate\Validation\Rule::exists('tipos_precio', 'id')->where('empresa_id', auth()->user()?->empresa_id)->where('activo', true)],
            'precios.*.monto'             => ['required', 'numeric', 'min:0'],
            'descripcion'                 => ['nullable', 'string'],
            'categoria_id'                => ['nullable', 'exists:categorias,id'],
            'marca_id'                    => ['nullable', 'exists:marcas,id'],
            'proveedor_id'                => ['nullable', 'exists:proveedores,id'],
            'unidad_medida_id'            => ['nullable', 'exists:unidades_medida,id'],
            'precio_compra'               => ['nullable', 'numeric', 'min:0'],
            'precio_venta'                => ['nullable', 'numeric', 'min:0'],
            'stock_minimo'                => ['nullable', 'integer', 'min:0'],
            'stock_maximo'                => ['nullable', 'integer', 'min:0'],
            'activo'                      => ['boolean'],
            'codigos_barra'               => ['nullable', 'string', 'max:255'],  // Legacy
            'codigos'                     => ['nullable', 'array'],              // 🔥 NUEVO: Array de códigos (Flutter)
            'codigos.*'                   => ['string', 'max:255'],
            'almacenes'                   => ['nullable', 'array'],              // ✨ NUEVO: Almacenes con stock
            'almacenes.*.almacen_id'      => ['required_with:almacenes', 'integer', 'exists:almacenes,id'],
            'almacenes.*.sector_id'       => ['nullable', 'integer', 'exists:sectores,id'],
            'almacenes.*.stock'           => ['required_with:almacenes', 'integer', 'min:0'],
            'almacenes.*.cantidad_disponible' => ['nullable', 'integer', 'min:0'],
            'almacenes.*.lote'            => ['nullable', 'string'],
            'almacenes.*.fecha_vencimiento' => ['nullable', 'date'],
            'almacenes.*.stock_minimo'    => ['nullable', 'integer', 'min:0'],
            'almacenes.*.stock_maximo'    => ['nullable', 'integer', 'min:0'],
        ] + $this->reglasConversionesApi());

        if ($advertencia = $this->detectarLotesDuplicados($data['almacenes'] ?? [])) {
            return response()->json([
                'success' => false,
                'message' => $advertencia,
                'errors'  => ['almacenes' => [$advertencia]],
            ], 422);
        }

        if ($error = $this->validarPreciosApi($data['precios'] ?? null)) {
            return response()->json([
                'success' => false,
                'message' => $error,
                'errors'  => ['precios' => [$error]],
            ], 422);
        }

        // Sin unidad, el producto se crea con "UN" (ver abajo): validar contra esa
        $unidadProductoId = (int) ($data['unidad_medida_id']
            ?? UnidadMedida::where('codigo', 'UN')->where('activo', true)->value('id'));
        if ($error = $this->validarConversionesApi($data, $unidadProductoId ?: null)) {
            return response()->json([
                'success' => false,
                'message' => $error,
                'errors'  => ['conversiones' => [$error]],
            ], 422);
        }

        try {
            $producto = DB::transaction(function () use ($data, $request) {
                // ✅ Asignar empresa_id del usuario autenticado
                $data['empresa_id'] = auth()->user()->empresa_id ?? auth()->user()->id;

                // ✅ Si no hay unidad_medida_id, asignar la unidad con código "UN"
                if (empty($data['unidad_medida_id'])) {
                    $unidadUN = UnidadMedida::where('codigo', 'UN')->where('activo', true)->first();
                    if ($unidadUN) {
                        $data['unidad_medida_id'] = $unidadUN->id;
                    }
                }

                // 🔥 HELPER: Convertir strings vacíos a null para campos nullable
                $sanitize = fn($value) => (is_string($value) && $value === '') ? null : $value;

                // 🔥 Remover campos que no van a la tabla productos
                $dataProducto = $data;
                unset($dataProducto['codigos'], $dataProducto['codigos_barra'], $dataProducto['conversiones'], $dataProducto['precios']);

                // 🔥 FIX: Aplicar sanitize a campos nullable para permitir eliminación
                $dataProducto['descripcion'] = $sanitize($dataProducto['descripcion'] ?? null);
                $dataProducto['categoria_id'] = $sanitize($dataProducto['categoria_id'] ?? null);
                $dataProducto['marca_id'] = $sanitize($dataProducto['marca_id'] ?? null);
                $dataProducto['proveedor_id'] = $sanitize($dataProducto['proveedor_id'] ?? null);

                $producto = Producto::create($dataProducto);

                // Crear precio base (siempre, incluso si es 0)
                if (! isset($data['precios']) && isset($data['precio_venta']) && $data['precio_venta'] !== null) {
                    // ✨ NUEVO: Obtener tipo de precio VENTA de la EMPRESA del usuario
                    $tipoPrecioVenta = TipoPrecio::porEmpresa($data['empresa_id'])
                        ->where('codigo', 'VENTA')
                        ->first();

                    $tipoPrecioId = $tipoPrecioVenta?->id ?? 2;

                    Log::info('💰 [storeApi] Tipo de precio VENTA:', [
                        'empresa_id' => $data['empresa_id'],
                        'tipo_precio_id' => $tipoPrecioId,
                        'encontrado' => $tipoPrecioVenta ? 'SÍ' : 'NO (usando fallback 2)',
                    ]);

                    PrecioProducto::create([
                        'producto_id'    => $producto->id,
                        'tipo_precio_id' => $tipoPrecioId,
                        'precio'         => $data['precio_venta'] ?? 0,
                        'activo'         => true,
                        'empresa_id'     => $data['empresa_id'],
                    ]);
                }

                if (isset($data['precios'])) {
                    $this->sincronizarPreciosApi($producto, $data['precios']);
                }

                // 🔥 NUEVO: Procesar códigos como array (compatible con Flutter)
                $codigosValidos = [];
                if (!empty($data['codigos']) && is_array($data['codigos'])) {
                    $codigosValidos = array_values(array_filter(
                        array_map(fn($c) => is_string($c) ? trim($c) : '', $data['codigos']),
                        fn($c) => $c !== ''
                    ));
                }

                // Si hay códigos en array, crearlos
                if (!empty($codigosValidos)) {
                    foreach ($codigosValidos as $index => $codigo) {
                        CodigoBarra::create([
                            'producto_id'  => $producto->id,
                            'codigo'       => $codigo,
                            'tipo'         => 'EAN',
                            'es_principal' => $index === 0,
                            'activo'       => true,
                        ]);
                    }
                    // Actualizar campo legacy
                    $producto->update([
                        'codigo_barras' => $codigosValidos[0],
                        'codigo_qr'     => $codigosValidos[0],
                    ]);
                } else if (!empty($data['codigos_barra'])) {
                    // Legacy: si viene codigos_barra como string
                    CodigoBarra::create([
                        'producto_id'  => $producto->id,
                        'codigo'       => $data['codigos_barra'],
                        'tipo'         => 'BARCODE',
                        'es_principal' => true,
                        'activo'       => true,
                    ]);
                    $producto->update([
                        'codigo_barras' => $data['codigos_barra'],
                        'codigo_qr'     => $data['codigos_barra'],
                    ]);
                }

                // ✨ NUEVO: Procesar almacenes/stocks si se proporcionan
                if (! empty($data['almacenes']) && is_array($data['almacenes'])) {
                    Log::info('📦 CREAR API PRODUCTO - Almacenes recibidos del frontend:', [
                        'producto_id'     => $producto->id,
                        'almacenes_count' => count($data['almacenes']),
                    ]);

                    // Track processed almacen/sector combinations para evitar actualizar StockLimite múltiples veces
                    $almacenesLimitesYaProcesados = [];

                    foreach ($data['almacenes'] as $almacenData) {
                        if (empty($almacenData['almacen_id'])) {
                            continue;
                        }

                        $almacenId = (int) $almacenData['almacen_id'];
                        $sectorId  = $this->sectorDelAlmacen($almacenData['sector_id'] ?? null, $almacenId);
                        // Con decimales: guardar el producto no debe truncar un stock como 8.9091
                        $cantidadTotal      = (float) ($almacenData['stock'] ?? 0);
                        $cantidadDisponible = (float) ($almacenData['cantidad_disponible'] ?? $cantidadTotal);
                        $cantidadReservada  = (float) ($almacenData['cantidad_reservada'] ?? 0);

                        StockProducto::create([
                            'producto_id'         => $producto->id,
                            'almacen_id'          => $almacenId,
                            'sector_id'           => $sectorId,
                            'cantidad'            => $cantidadTotal,
                            'cantidad_disponible' => $cantidadDisponible,
                            'cantidad_reservada'  => $cantidadReservada,
                            'lote'                => $almacenData['lote'] ?? null,
                            'fecha_vencimiento'   => ! empty($almacenData['fecha_vencimiento']) ? $almacenData['fecha_vencimiento'] : null,
                            'fecha_actualizacion' => now(),
                        ]);

                        Log::info('✅ StockProducto CREADO en storeApi:', [
                            'producto_id' => $producto->id,
                            'almacen_id'  => $almacenId,
                            'sector_id'   => $sectorId,
                            'cantidad'    => $cantidadTotal,
                            'lote'        => $almacenData['lote'] ?? null,
                        ]);

                        // ✨ NUEVO: Procesar stock_minimo y stock_maximo para crear/actualizar stock_limites
                        // Solo UNA VEZ por almacén/sector para evitar sobrescrituras cuando hay múltiples lotes/stocks
                        $lote = $almacenData['lote'] ?? '';
                        $almacenSectorKey = "{$almacenId}_{$sectorId}";
                        if (! isset($almacenesLimitesYaProcesados[$almacenSectorKey]) &&
                            (! empty($almacenData['stock_minimo']) || ! empty($almacenData['stock_maximo']))) {

                            $stockMinimo = (int) ($almacenData['stock_minimo'] ?? 0);
                            $stockMaximo = (int) ($almacenData['stock_maximo'] ?? 0);

                            StockLimite::updateOrCreate(
                                [
                                    'producto_id' => $producto->id,
                                    'almacen_id'  => $almacenId,
                                    'sector_id'   => $sectorId,
                                ],
                                [
                                    'stock_minimo' => $stockMinimo,
                                    'stock_maximo' => $stockMaximo,
                                ]
                            );

                            // Marcar como ya procesado para este almacén/sector
                            $almacenesLimitesYaProcesados[$almacenSectorKey] = true;

                            Log::info('✅ StockLimite CREADO/ACTUALIZADO en storeApi:', [
                                'producto_id'  => $producto->id,
                                'almacen_id'   => $almacenId,
                                'sector_id'    => $sectorId,
                                'lote'         => $lote,
                                'stock_minimo' => $stockMinimo,
                                'stock_maximo' => $stockMaximo,
                            ]);
                        } else if ((! empty($almacenData['stock_minimo']) || ! empty($almacenData['stock_maximo'])) &&
                                   isset($almacenesLimitesYaProcesados[$almacenSectorKey])) {
                            Log::warning('⚠️ StockLimite NO actualizado - ya procesado para este almacén/sector:', [
                                'producto_id'  => $producto->id,
                                'almacen_id'   => $almacenId,
                                'sector_id'    => $sectorId,
                                'lote'         => $lote,
                                'stock_minimo' => $almacenData['stock_minimo'],
                                'stock_maximo' => $almacenData['stock_maximo'],
                                'nota'         => 'Los límites por almacén/sector son globales y ya fueron establecidos',
                            ]);
                        }
                    }
                }

                // Conversiones de unidad / fraccionamiento (si la app las envía)
                $this->guardarConversionesApi($producto, $data);

                return $producto;
            });

            return response()->json([
                'success' => true,
                'status'  => 201,
                'message' => 'Producto creado exitosamente',
                'data'    => $producto->load(['categoria', 'marca', 'proveedor', 'unidad', 'codigosBarra', 'stock']),
            ], 201);

        } catch (\Illuminate\Validation\ValidationException $e) {
            Log::error('❌ [storeApi] Validación fallida', [
                'errors' => $e->errors(),
            ]);

            return response()->json([
                'success' => false,
                'status'  => 422,
                'code'    => 'VALIDATION_ERROR',
                'message' => 'Error de validación',
                'errors'  => $e->errors(),
            ], 422);

        } catch (\Exception $e) {
            Log::error('❌ [storeApi] Error al crear producto', [
                'message'   => $e->getMessage(),
                'exception' => get_class($e),
                'code'      => $e->getCode(),
                'file'      => $e->getFile(),
                'line'      => $e->getLine(),
            ]);

            return response()->json([
                'success' => false,
                'status'  => 500,
                'code'    => 'PRODUCTO_CREATION_ERROR',
                'message' => 'Error al crear producto',
                'error'   => [
                    'type'    => class_basename($e),
                    'message' => $e->getMessage(),
                ],
            ], 500);
        }
    }

    /**
     * API: Actualizar producto
     */
    public function updateApi(Request $request, Producto $producto): JsonResponse
    {
        $data = $request->validate([
            'nombre'                      => ['sometimes', 'required', 'string', 'max:255'],
            'sku'                         => ['nullable', 'string', 'max:20', 'unique:productos,sku,' . $producto->id],
            'codigo'                      => ['nullable', 'string', 'max:100', 'unique:productos,codigo,' . $producto->id],
            'precios'                     => ['nullable', 'array'],
            'precios.*.tipo_precio_id'    => ['required', 'integer', \Illuminate\Validation\Rule::exists('tipos_precio', 'id')->where('empresa_id', auth()->user()?->empresa_id)->where('activo', true)],
            'precios.*.monto'             => ['required', 'numeric', 'min:0'],
            'descripcion'                 => ['nullable', 'string'],
            'categoria_id'                => ['nullable', 'exists:categorias,id'],
            'marca_id'                    => ['nullable', 'exists:marcas,id'],
            'proveedor_id'                => ['nullable', 'exists:proveedores,id'],
            'unidad_medida_id'            => ['nullable', 'exists:unidades_medida,id'],
            'precio_compra'               => ['nullable', 'numeric', 'min:0'],
            'precio_venta'                => ['nullable', 'numeric', 'min:0'],
            'stock_minimo'                => ['nullable', 'integer', 'min:0'],
            'stock_maximo'                => ['nullable', 'integer', 'min:0'],
            'activo'                      => ['boolean'],
            'codigos_barra'               => ['nullable', 'string', 'max:255'],  // Para compatibilidad legacy
            'codigos'                     => ['nullable', 'array'],              // 🔥 NUEVO: Array de códigos
            'codigos.*'                   => ['string', 'max:255'],
            'codigos_vacío_intencional'   => ['nullable', 'boolean'],            // 🔥 NUEVO: Marcador para eliminar
            'almacenes'                   => ['nullable', 'array'],              // ✨ NUEVO: Almacenes con stock
            'almacenes.*.id'              => ['nullable', 'integer', 'exists:stock_productos,id'],  // ✨ NUEVO: ID del stock existente (para actualizar)
            'almacenes.*.almacen_id'      => ['required_with:almacenes', 'integer', 'exists:almacenes,id'],
            'almacenes.*.sector_id'       => ['nullable', 'integer', 'exists:sectores,id'],
            'almacenes.*.stock'           => ['required_with:almacenes', 'integer', 'min:0'],
            'almacenes.*.cantidad_disponible' => ['nullable', 'integer', 'min:0'],
            'almacenes.*.lote'            => ['nullable', 'string'],
            'almacenes.*.fecha_vencimiento' => ['nullable', 'date'],
            'almacenes.*.stock_minimo'    => ['nullable', 'integer', 'min:0'],
            'almacenes.*.stock_maximo'    => ['nullable', 'integer', 'min:0'],
        ] + $this->reglasConversionesApi());

        if ($advertencia = $this->detectarLotesDuplicados($data['almacenes'] ?? [], $producto)) {
            return response()->json([
                'success' => false,
                'message' => $advertencia,
                'errors'  => ['almacenes' => [$advertencia]],
            ], 422);
        }

        if ($error = $this->validarPreciosApi($data['precios'] ?? null)) {
            return response()->json([
                'success' => false,
                'message' => $error,
                'errors'  => ['precios' => [$error]],
            ], 422);
        }

        $unidadProductoId = (int) ($data['unidad_medida_id'] ?? $producto->unidad_medida_id);
        if ($error = $this->validarConversionesApi($data, $unidadProductoId ?: null, $producto->id)) {
            return response()->json([
                'success' => false,
                'message' => $error,
                'errors'  => ['conversiones' => [$error]],
            ], 422);
        }

        try {
            // Remover campos que no van a productos table
            $dataProducto = $data;
            unset(
                $dataProducto['codigos'],
                $dataProducto['codigos_barra'],
                $dataProducto['codigos_vacío_intencional'],
                $dataProducto['conversiones'],
                $dataProducto['es_fraccionado'], // lo maneja guardarConversionesApi
                $dataProducto['precios'],        // lo maneja sincronizarPreciosApi
            );

            $producto->update($dataProducto);

            // ✅ Actualizar precio_venta en precios_producto si se proporciona
            if (isset($data['precios'])) {
                $this->sincronizarPreciosApi($producto, $data['precios']);
            } elseif (isset($data['precio_venta'])) {
                $precioVenta = $data['precio_venta'] ?? 0;
                // ✨ NUEVO: Filtrar por empresa del usuario autenticado
                $empresaId = auth()->user()?->empresa_id;
                $tipoPrecioVenta = TipoPrecio::where('codigo', 'VENTA')
                    ->where('empresa_id', $empresaId)
                    ->first();

                if (! $tipoPrecioVenta) {
                    // Fallback: buscar sin filtro de empresa
                    $tipoPrecioVenta = TipoPrecio::porCodigo('VENTA');
                }

                if ($tipoPrecioVenta) {
                    PrecioProducto::where('producto_id', $producto->id)
                        ->where('tipo_precio_id', $tipoPrecioVenta->id)
                        ->update(['precio' => $precioVenta]);
                }
            }

            // 🔥 NUEVO: Gestión mejorada de códigos de barra (compatible con web y móvil)
            $codigosVacioIntencional = $request->has('codigos_vacío_intencional') && $request->get('codigos_vacío_intencional');
            $hayCodigosEnRequest = $request->has('codigos');

            if ($hayCodigosEnRequest || $codigosVacioIntencional) {
                $codigosValidos = [];
                if (!empty($data['codigos']) && is_array($data['codigos'])) {
                    $codigosValidos = array_values(array_filter(array_map(fn($c) => is_string($c) ? trim($c) : '', $data['codigos']), fn($c) => $c !== ''));
                }

                if (!empty($codigosValidos)) {
                    // Obtener códigos existentes para comparar
                    $codigosExistentes = $producto->codigosBarra()->get();
                    $codigosNuevos = array_map('strtolower', $codigosValidos);

                    // Eliminar códigos que ya no están en los datos enviados (hard delete)
                    foreach ($codigosExistentes as $codigoExistente) {
                        if (!in_array(strtolower($codigoExistente->codigo), $codigosNuevos)) {
                            $codigoExistente->forceDelete();
                        }
                    }

                    // Crear o actualizar códigos válidos
                    foreach ($codigosValidos as $index => $codigo) {
                        $existente = $producto->codigosBarra()->whereRaw('LOWER(codigo) = ?', [strtolower($codigo)])->first();
                        if ($existente) {
                            $existente->update(['es_principal' => $index === 0, 'activo' => true]);
                        } else {
                            CodigoBarra::create([
                                'producto_id'  => $producto->id,
                                'codigo'       => $codigo,
                                'tipo'         => 'EAN',
                                'es_principal' => $index === 0,
                                'activo'       => true,
                            ]);
                        }
                    }
                    $principal = $codigosValidos[0];
                    $producto->update(['codigo_barras' => $principal, 'codigo_qr' => $principal]);
                } else {
                    // 🔥 Si no hay códigos válidos Y el usuario lo hizo intencionalmente: ELIMINAR TODOS
                    if ($codigosVacioIntencional || (empty($data['codigos']) && $hayCodigosEnRequest)) {
                        Log::info('🔥 [updateApi] Eliminando TODOS los códigos de barra', [
                            'producto_id' => $producto->id,
                            'producto_sku' => $producto->sku,
                        ]);
                        $producto->codigosBarra()->forceDelete();
                        $producto->update(['codigo_barras' => null, 'codigo_qr' => null]);
                    } else if (!empty($data['codigos_barra'])) {
                        // Legacy: Si viene codigos_barra como string (para compatibilidad)
                        $codigoBarra = $producto->codigosBarra()->where('es_principal', true)->first();
                        if ($codigoBarra) {
                            $codigoBarra->update(['codigo' => $data['codigos_barra'], 'activo' => true]);
                        } else {
                            CodigoBarra::create([
                                'producto_id'  => $producto->id,
                                'codigo'       => $data['codigos_barra'],
                                'tipo'         => 'BARCODE',
                                'es_principal' => true,
                                'activo'       => true,
                            ]);
                        }
                    }
                }
            } else if (!empty($data['codigos_barra'])) {
                // Legacy: Si viene codigos_barra como string (para compatibilidad)
                $codigoBarra = $producto->codigosBarra()->where('es_principal', true)->first();
                if ($codigoBarra) {
                    $codigoBarra->update(['codigo' => $data['codigos_barra'], 'activo' => true]);
                } else {
                    CodigoBarra::create([
                        'producto_id'  => $producto->id,
                        'codigo'       => $data['codigos_barra'],
                        'tipo'         => 'BARCODE',
                        'es_principal' => true,
                        'activo'       => true,
                    ]);
                }
            }

            // ✨ NUEVO: Procesar almacenes/stocks si se proporcionan
            if (! empty($data['almacenes']) && is_array($data['almacenes'])) {
                Log::info('📦 UPDATE API PRODUCTO - Almacenes recibidos del frontend:', [
                    'producto_id'     => $producto->id,
                    'almacenes_count' => count($data['almacenes']),
                ]);

                // Obtener IDs de almacenes en el nuevo array para identificar cuáles se eliminaron
                $nuevosAlmacenIds = array_filter(array_map(function ($a) {
                    return ! empty($a['almacen_id']) ? (int) $a['almacen_id'] : null;
                }, $data['almacenes']));

                // Soft delete almacenes que no están en el nuevo array
                StockProducto::where('producto_id', $producto->id)
                    ->whereNotIn('almacen_id', $nuevosAlmacenIds)
                    ->delete(); // SoftDelete

                // Track processed almacen/sector combinations para evitar actualizar StockLimite múltiples veces
                $almacenesLimitesYaProcesados = [];

                // Crear o actualizar StockProducto para cada almacén en el array
                foreach ($data['almacenes'] as $almacenData) {
                    if (empty($almacenData['almacen_id'])) {
                        continue; // Saltar almacenes sin ID
                    }

                    $almacenId = (int) $almacenData['almacen_id'];
                    $sectorId  = $this->sectorDelAlmacen($almacenData['sector_id'] ?? null, $almacenId);

                    // Convertir stock a números
                    $cantidadTotal      = (int) ($almacenData['stock'] ?? 0);
                    $cantidadDisponible = (int) ($almacenData['cantidad_disponible'] ?? $cantidadTotal);
                    $cantidadReservada  = (int) ($almacenData['cantidad_reservada'] ?? 0);

                    // Validar que cantidad_total >= (disponible + reservada)
                    $suma = $cantidadDisponible + $cantidadReservada;
                    if ($suma > $cantidadTotal) {
                        Log::warning('StockProducto: Invariante roto en actualización', [
                            'producto_id'         => $producto->id,
                            'almacen_id'          => $almacenId,
                            'cantidad_total'      => $cantidadTotal,
                            'cantidad_disponible' => $cantidadDisponible,
                            'cantidad_reservada'  => $cantidadReservada,
                        ]);
                        // Ajustar disponible para cumplir invariante
                        $cantidadDisponible = $cantidadTotal - $cantidadReservada;
                    }

                    $lote                = $almacenData['lote'] ?? '';
                    $stockIdFromFrontend = $almacenData['id'] ?? null;

                    Log::info('🔍 DEBUG updateApi - Buscando stock:', [
                        'stock_id_from_frontend' => $stockIdFromFrontend,
                        'stock_id_type' => gettype($stockIdFromFrontend),
                        'almacen_id' => $almacenId,
                        'sector_id' => $sectorId,
                        'lote' => $lote,
                        'all_almacen_data' => $almacenData,
                    ]);

                    // Buscar StockProducto existente
                    if ($stockIdFromFrontend) {
                        $stockExistente = StockProducto::withTrashed()->find($stockIdFromFrontend);
                        Log::info('🔍 DEBUG updateApi - Búsqueda por ID:', [
                            'id_buscado' => $stockIdFromFrontend,
                            'encontrado' => $stockExistente ? 'SÍ (id: ' . $stockExistente->id . ')' : 'NO',
                            'resultado' => $stockExistente ? 'Éxito' : 'No existe',
                        ]);
                    } else {
                        Log::info('🔍 DEBUG updateApi - Sin ID, buscando por combinación');
                        $stockExistente = StockProducto::withTrashed()
                            ->where('producto_id', $producto->id)
                            ->where('almacen_id', $almacenId)
                            ->where('sector_id', $sectorId)
                            ->where('lote', $lote)
                            ->first();
                    }

                    if ($stockExistente) {
                        Log::info('✅ StockProducto encontrado - ACTUALIZANDO:', [
                            'stock_id'          => $stockExistente->id,
                            'anterior_cantidad' => $stockExistente->cantidad,
                            'nueva_cantidad'    => $cantidadTotal,
                        ]);
                        // Restaurar si estaba soft-deleted, luego actualizar
                        $stockExistente->restore();

                        $updateData = [
                            'sector_id'           => $sectorId,
                            'lote'                => $almacenData['lote'] ?? $stockExistente->lote,
                            'fecha_vencimiento'   => ! empty($almacenData['fecha_vencimiento']) ? $almacenData['fecha_vencimiento'] : $stockExistente->fecha_vencimiento,
                            'fecha_actualizacion' => now(),
                            'cantidad'            => $cantidadTotal,
                            'cantidad_disponible' => $cantidadDisponible,
                            'cantidad_reservada'  => $cantidadReservada,
                        ];

                        $stockExistente->update($updateData);
                    } else {
                        Log::info('➕ StockProducto NO encontrado - CREANDO:', [
                            'producto_id' => $producto->id,
                            'almacen_id'  => $almacenId,
                            'sector_id'   => $sectorId,
                            'lote'        => $lote,
                        ]);

                        // Crear nuevo StockProducto
                        $nuevoStock = StockProducto::create([
                            'producto_id'         => $producto->id,
                            'almacen_id'          => $almacenId,
                            'sector_id'           => $sectorId,
                            'cantidad'            => $cantidadTotal,
                            'cantidad_disponible' => $cantidadDisponible,
                            'cantidad_reservada'  => $cantidadReservada,
                            'lote'                => $almacenData['lote'] ?? null,
                            'fecha_vencimiento'   => ! empty($almacenData['fecha_vencimiento']) ? $almacenData['fecha_vencimiento'] : null,
                            'fecha_actualizacion' => now(),
                        ]);

                        Log::info('✅ StockProducto CREADO EXITOSAMENTE:', [
                            'stock_id'            => $nuevoStock->id,
                            'producto_id'         => $nuevoStock->producto_id,
                            'almacen_id'          => $nuevoStock->almacen_id,
                            'sector_id'           => $nuevoStock->sector_id,
                            'cantidad'            => $nuevoStock->cantidad,
                            'lote'                => $nuevoStock->lote,
                            'fecha_vencimiento'   => $nuevoStock->fecha_vencimiento,
                        ]);
                    }

                    // ✨ NUEVO: Procesar stock_minimo y stock_maximo para crear/actualizar stock_limites
                    // Solo UNA VEZ por almacén/sector para evitar sobrescrituras cuando hay múltiples lotes/stocks
                    $almacenSectorKey = "{$almacenId}_{$sectorId}";
                    if (! isset($almacenesLimitesYaProcesados[$almacenSectorKey]) &&
                        (! empty($almacenData['stock_minimo']) || ! empty($almacenData['stock_maximo']))) {

                        $stockMinimo = (int) ($almacenData['stock_minimo'] ?? 0);
                        $stockMaximo = (int) ($almacenData['stock_maximo'] ?? 0);

                        StockLimite::updateOrCreate(
                            [
                                'producto_id' => $producto->id,
                                'almacen_id'  => $almacenId,
                                'sector_id'   => $sectorId,
                            ],
                            [
                                'stock_minimo' => $stockMinimo,
                                'stock_maximo' => $stockMaximo,
                            ]
                        );

                        // Marcar como ya procesado para este almacén/sector
                        $almacenesLimitesYaProcesados[$almacenSectorKey] = true;

                        Log::info('✅ StockLimite CREADO/ACTUALIZADO en updateApi:', [
                            'producto_id'  => $producto->id,
                            'almacen_id'   => $almacenId,
                            'sector_id'    => $sectorId,
                            'lote'         => $lote,
                            'stock_minimo' => $stockMinimo,
                            'stock_maximo' => $stockMaximo,
                        ]);
                    } else if ((! empty($almacenData['stock_minimo']) || ! empty($almacenData['stock_maximo'])) &&
                               isset($almacenesLimitesYaProcesados[$almacenSectorKey])) {
                        Log::warning('⚠️ StockLimite NO actualizado - ya procesado para este almacén/sector:', [
                            'producto_id'  => $producto->id,
                            'almacen_id'   => $almacenId,
                            'sector_id'    => $sectorId,
                            'lote'         => $lote,
                            'stock_minimo' => $almacenData['stock_minimo'],
                            'stock_maximo' => $almacenData['stock_maximo'],
                            'nota'         => 'Los límites por almacén/sector son globales y ya fueron establecidos',
                        ]);
                    }
                }

                Log::info('✅ PROCESAMIENTO DE ALMACENES COMPLETADO:', [
                    'producto_id'     => $producto->id,
                    'almacenes_procesados' => count($data['almacenes']),
                ]);
            }

            // Conversiones de unidad / fraccionamiento (si la app las envía)
            $this->guardarConversionesApi($producto, $data);

            // ✅ Cargar relaciones necesarias incluyendo stock
            $producto = $producto->fresh([
                'categoria',
                'marca',
                'proveedor',
                'unidad',
                'codigosBarra',
                'stock' => function ($q) {
                    $q->with(['almacen', 'sector']);
                }
            ]);

            return response()->json([
                'success' => true,
                'status'  => 200,
                'message' => 'Producto actualizado exitosamente',
                'data'    => $producto,
            ], 200);

        } catch (\Illuminate\Validation\ValidationException $e) {
            Log::error('❌ [updateApi] Validación fallida', [
                'producto_id' => $producto->id,
                'errors'      => $e->errors(),
            ]);

            return response()->json([
                'success' => false,
                'status'  => 422,
                'code'    => 'VALIDATION_ERROR',
                'message' => 'Error de validación',
                'errors'  => $e->errors(),
            ], 422);

        } catch (\Exception $e) {
            Log::error('❌ [updateApi] Error al actualizar producto', [
                'producto_id' => $producto->id,
                'message'     => $e->getMessage(),
                'exception'   => get_class($e),
                'code'        => $e->getCode(),
            ]);

            return response()->json([
                'success' => false,
                'status'  => 500,
                'code'    => 'PRODUCTO_UPDATE_ERROR',
                'message' => 'Error al actualizar producto',
                'error'   => [
                    'type'    => class_basename($e),
                    'message' => $e->getMessage(),
                ],
            ], 500);
        }
    }

    /**
     * API: Eliminar producto
     */
    public function destroyApi(Producto $producto): JsonResponse
    {
        try {
            $tieneStock = $producto->stock()->where('cantidad', '>', 0)->exists();
            if ($tieneStock) {
                return response()->json([
                    'success' => false,
                    'status'  => 409,
                    'code'    => 'PRODUCTO_HAS_STOCK',
                    'message' => 'No se puede eliminar un producto con stock',
                    'detalles' => [
                        'producto_id'   => $producto->id,
                        'producto_nombre' => $producto->nombre,
                        'cantidad_stock' => $producto->stock()->sum('cantidad'),
                    ],
                ], 409);
            }

            $tieneMovimientos = $producto->stock()->whereHas('movimientos')->exists();
            if ($tieneMovimientos) {
                $producto->update(['activo' => false]);

                return response()->json([
                    'success' => true,
                    'status'  => 200,
                    'message' => 'Producto desactivado (tiene historial de movimientos)',
                    'data'    => [
                        'producto_id' => $producto->id,
                        'activo'      => $producto->activo,
                    ],
                ], 200);
            }

            $producto->delete();

            return response()->json([
                'success' => true,
                'status'  => 200,
                'message' => 'Producto eliminado exitosamente',
                'data'    => [
                    'producto_id' => $producto->id,
                ],
            ], 200);

        } catch (\Exception $e) {
            Log::error('❌ [destroyApi] Error al eliminar producto', [
                'producto_id' => $producto->id,
                'message'     => $e->getMessage(),
                'exception'   => get_class($e),
            ]);

            return response()->json([
                'success' => false,
                'status'  => 500,
                'code'    => 'PRODUCTO_DELETE_ERROR',
                'message' => 'Error al eliminar producto',
                'error'   => [
                    'type'    => class_basename($e),
                    'message' => $e->getMessage(),
                ],
            ], 500);
        }
    }

    /**
     * API: Buscar productos para autocompletado
     *
     * Parámetros query:
     * - q: Término de búsqueda (mínimo 2 caracteres)
     * - limite: Máximo número de resultados (default: 10)
     * - almacen_id: ID del almacén para consultar stock (default: almacén principal de config)
     *
     * Respuesta incluye stock del almacén seleccionado
     */
    public function buscarApi(Request $request): JsonResponse
    {
        $q                = $request->string('q');
        $limite           = min(max($request->integer('limite', 10), 1), 100); // Tope de seguridad: 100
        // toString(): con Stringable, "=== 'exacta'" siempre era false y el escáner nunca buscaba exacto
        $tipoBusqueda     = $request->string('tipo_busqueda', 'parcial')->toString(); // ✅ exacta o parcial
        // todos=1: catálogo completo de la empresa (listado de productos de la app), sin reglas de venta
        $tipo             = $request->boolean('todos') ? 'todos' : $request->string('tipo', 'venta');              // ✅ 'venta' o 'compra'
        $clienteId        = $request->integer('cliente_id', null);          // ✅ NUEVO: Cliente para filtrar tipos_precio
        $permitirSinStock = $request->boolean('permitir_sin_stock', false); // ✅ NUEVO (2026-05-26): Permitir sin stock
        $empresaIdRequest = $request->integer('empresa_id', null);          // ✅ NUEVO: Permitir pasar empresa_id explícitamente

        // Obtener empresa del usuario (CRÍTICO: siempre validar que pertenezca al usuario)
        $empresa = $this->obtenerEmpresa($request);

        // Obtener almacén: desde request > empresa autenticada > empresa principal > config
        // Prioridad: 1) parámetro explícito, 2) empresa del usuario, 3) empresa principal, 4) config
        if ($request->has('almacen_id')) {
            $almacenId = $request->integer('almacen_id');

            // ✅ CRÍTICO: Validar que el almacén pertenece a la empresa del usuario
            if ($empresa) {
                $almacenValido = Almacen::where('id', $almacenId)
                    ->where('empresa_id', $empresa->id)
                    ->where('activo', true)
                    ->exists();

                if (!$almacenValido) {
                    Log::warning('🚫 [buscarApi] Intento de acceso a almacén no permitido', [
                        'usuario_id'    => auth()->id(),
                        'empresa_id'    => $empresa->id,
                        'almacen_id_solicitado' => $almacenId,
                    ]);

                    // Usar almacén de la empresa como fallback
                    $almacenId = $empresa->almacen_id ?? config('inventario.almacen_principal_id', 1);
                }
            }
        } else {
            // Usar almacén de la empresa
            $almacenId = $empresa?->almacen_id ?? config('inventario.almacen_principal_id', 1);
        }

        // Sin texto y con "page": listado paginado de productos de venta (scroll infinito en la app)
        $listadoPaginado = (string) $q === '' && $request->has('page');

        if (! $listadoPaginado && (! $q || strlen($q) < 2)) {
            return ApiResponse::success([]);
        }

        // Almacenes cuyo stock habilita el producto. Pantalla de ventas con venta por almacén (ej. SALA y FRIO):
        // basta con que tenga stock en cualquiera de los almacenes de venta de la empresa
        $almacenesConStock = [$almacenId];
        if ($empresa && $request->boolean('incluir_almacenes_venta')) {
            $almacenesConStock = Almacen::where('empresa_id', $empresa->id)
                ->where('activo', true)
                ->where('permite_venta', true)
                ->pluck('id')
                ->push($almacenId)
                ->unique()
                ->values()
                ->all();
        }

        // Convertir búsqueda a minúsculas para hacer búsqueda case-insensitive
        $searchLower   = strtolower($q);
        // ✅ CRÍTICO: Usar empresa_id de la empresa validada (ya se validó arriba)
        $userEmpresaId = $empresa?->id;

        Log::info('🔍 ProductoController::buscarApi', [
            'q'                  => $q,
            'tipo_busqueda'      => $tipoBusqueda,
            'tipo'               => $tipo,
            'almacen_id'         => $almacenId,
            'cliente_id'         => $clienteId ?? 'sin especificar', // ✅ NUEVO: Log cliente_id
            'permitir_sin_stock' => $permitirSinStock,               // ✅ NUEVO (2026-05-26): Log permitir_sin_stock
            'empresa_id'         => $userEmpresaId ?? 'sin asignar', // ✅ NUEVO: Log empresa_id
            'empresa_id_request' => $empresaIdRequest ?? 'no enviada',
            'user_empresa_id'    => auth()->user()?->empresa_id ?? 'no asignada',
            'limite'             => $limite,
        ]);

        // ✅ NUEVO (2026-05-08): Obtener es_farmacia del usuario para permitir venta sin stock
        // ✅ MODIFICADO (2026-05-26): Permitir sin stock si parámetro es true O si es farmacia
        $esFarmacia                = (bool) auth()->user()?->empresa?->es_farmacia;
        // Empresa con "Vender sin stock": la búsqueda de venta muestra también productos sin stock
        $empresaVendeSinStock      = Producto::empresaVendeSinStock();
        $permitirProductosSinStock = $permitirSinStock || $esFarmacia || $empresaVendeSinStock;

        // ✅ NUEVO: Determinar tipo de búsqueda
        $esExacta = $tipoBusqueda === 'exacta';

        // ✅ Función auxiliar para construir la query base
        // Incluye es_combo para permitir búsqueda automática sin parámetro adicional
        $construirQueryBase = function ($query) use ($userEmpresaId, $almacenesConStock, $tipo, $clienteId, $permitirProductosSinStock, $empresaVendeSinStock) {
            $q = $query
                ->select([
                    'id', 'nombre', 'codigo_barras', 'sku', 'categoria_id', 'marca_id',
                    'descripcion', 'peso', 'unidad_medida_id', 'proveedor_id',
                    'stock_minimo', 'stock_maximo', 'limite_venta', 'activo', 'es_fraccionado', 'empresa_id', 'es_combo',
                    'principio_activo', 'uso_de_medicacion', 'permite_venta_sin_stock', 'es_servicio',// ✅ NUEVO (2026-05-08): Agregar permite_venta_sin_stock
                    'permite_cantidad_decimal',
                ])
                ->where('activo', true);

            // ✅ CRÍTICO: SIEMPRE aplicar filtro de empresa_id si está disponible
            if ($userEmpresaId) {
                $q->where('empresa_id', $userEmpresaId);
            }

            return $q
                ->when($tipo === 'venta' && ! $permitirProductosSinStock, function ($q) use ($almacenesConStock) {
                    // ✅ MODIFICADO (2026-05-26): Si permitirProductosSinStock es false, filtrar por stock
                    // Si permitirProductosSinStock es true, NO filtrar por stock (permitir todos)
                    return $q->where(function ($subQ) use ($almacenesConStock) {
                        // Productos con stock disponible
                        $subQ->whereHas('stock', function ($sq) use ($almacenesConStock) {
                            // ✅ CRÍTICO: Filtrar solo stock NO eliminado (soft delete)
                            $sq->whereIn('almacen_id', $almacenesConStock)
                               ->where('cantidad_disponible', '>', 0)
                               ->whereNull('deleted_at');
                        })
                        // O productos con permiso de venta sin stock
                            ->orWhere('permite_venta_sin_stock', true)
                        // O servicios (comisión de transferencias): no manejan stock
                            ->orWhere('es_servicio', true);
                    });
                })
                // Empresa con "Vender sin stock": tampoco se exige el tipo de precio (el precio se escribe en la venta)
                ->when($tipo === 'venta' && ! $empresaVendeSinStock, function ($q) use ($clienteId) {
                    // Servicios: vendibles aunque no tengan precio VENTA (su precio se escribe en la venta)
                    return $q->where(fn ($sq) => $sq->where('es_servicio', true)->orWhereHas('precios', function ($pq) use ($clienteId) {
                        // ✅ NUEVO: Filtrar por tipo_precio según el cliente
                        // Si cliente_id = 32 (CLIENTE GENERAL) → mostrar LICORERIA
                        // Si es otro cliente → mostrar VENTA
                        $tipoPrecioCode = ($clienteId == 32) ? 'LICORERIA' : 'VENTA';

                        $pq->where('activo', true)->whereHas('tipoPrecio', function ($tq) use ($tipoPrecioCode) {
                            $tq->where('codigo', $tipoPrecioCode);
                        });
                    }));
                });
        };

        if ($listadoPaginado) {
            // Solo productos con stock en los almacenes de venta; los servicios (sin stock) siempre aparecen.
            // A diferencia de la búsqueda, no aplica el permiso de venta sin stock ni el de farmacia.
            $paginado = $construirQueryBase(Producto::query())
                ->where(function ($q) use ($almacenesConStock) {
                    $q->where('es_servicio', true)
                        ->orWhereHas('stock', function ($sq) use ($almacenesConStock) {
                            $sq->whereIn('almacen_id', $almacenesConStock)
                                ->where('cantidad_disponible', '>', 0)
                                ->whereNull('deleted_at');
                        });
                })
                ->orderBy('nombre')
                ->paginate($limite, ['*'], 'page', max(1, $request->integer('page', 1)));

            // mapearProductos devuelve la misma forma que la búsqueda; se toma su lista "data"
            $items = $this->mapearProductos($paginado->getCollection(), $almacenId, $tipo, $clienteId)
                ->getData(true)['data'] ?? [];

            return response()->json([
                'success'    => true,
                'data'       => $items,
                'pagination' => [
                    'current_page' => $paginado->currentPage(),
                    'last_page'    => $paginado->lastPage(),
                    'total'        => $paginado->total(),
                    'has_more'     => $paginado->hasMorePages(),
                ],
            ]);
        }

        // ✅ PRIORIDAD 1 - ID exacto (solo si el texto son dígitos).
        // $q es Stringable: is_numeric($q) siempre daba false y el ID nunca se buscaba; se usa el texto.
        // - Búsqueda escrita: el producto con ese ID va PRIMERO pero junto al resto de coincidencias
        //   (no como resultado único: el buscador agrega solo los resultados únicos).
        // - Búsqueda exacta (escáner): manda el código de barras/SKU; el ID solo si no hay coincidencia.
        $texto         = (string) $q;
        $productoPorId = (new Producto)->newCollection();
        if (ctype_digit($texto) && strlen($texto) <= 18) { // tope: que no desborde el bigint
            $productoPorId = $construirQueryBase(Producto::query())
                ->where('id', (int) $texto)
                ->limit(1)
                ->get();
        }

        // ✅ PRIORIDAD 2 - Buscar por SKU exacto (case-insensitive)
        // Busca automáticamente en productos y combos, retorna es_combo en respuesta
        $queryProductoPorSku = Producto::query()
            ->select([
                'id', 'nombre', 'codigo_barras', 'sku', 'categoria_id', 'marca_id',
                'descripcion', 'peso', 'unidad_medida_id', 'proveedor_id',
                'stock_minimo', 'stock_maximo', 'limite_venta', 'activo', 'es_fraccionado', 'empresa_id', 'es_combo',
                'principio_activo', 'uso_de_medicacion', 'permite_venta_sin_stock', 'es_servicio',// ✅ NUEVO (2026-05-08): Agregar permite_venta_sin_stock
                'permite_cantidad_decimal',
            ])
            ->where('activo', true)
            ->whereRaw('LOWER(sku) = ?', [$searchLower]);

        // ✅ CRÍTICO: SIEMPRE aplicar filtro de empresa_id si está disponible
        if ($userEmpresaId) {
            $queryProductoPorSku->where('empresa_id', $userEmpresaId);
        }

        // ✅ SIMPLIFICADO: Permitir búsqueda de combos automáticamente
        // El backend determina si es combo basándose en es_combo field
        // No se requiere parámetro adicional del frontend
        // ✅ MODIFICADO (2026-05-26): Si permitirProductosSinStock es true, NO filtrar por stock
        if ($tipo === 'venta' && ! $permitirProductosSinStock) {
            $queryProductoPorSku->where(function ($query) use ($almacenesConStock) {
                // Productos con stock disponible
                $query->whereHas('stock', function ($sq) use ($almacenesConStock) {
                    $sq->whereIn('almacen_id', $almacenesConStock)->where('cantidad_disponible', '>', 0);
                })
                // O productos con permiso de venta sin stock
                    ->orWhere('permite_venta_sin_stock', true);
            });
        }

        $productoPorSku = $queryProductoPorSku->limit(1)->get();

        // ✅ DEBUG: Log para verificar búsqueda por SKU
        Log::info('🔍 Búsqueda por SKU', [
            'sku'                    => $searchLower,
            'resultados_encontrados' => $productoPorSku->count(),
            'es_combo'               => $productoPorSku->first()?->es_combo ?? false,
            'tipo'                   => $tipo,
            'empresa_id'             => $userEmpresaId,
        ]);

        if ($productoPorSku && $productoPorSku->count() > 0) {
            Log::info('✅ Producto encontrado por SKU: ' . $q);
            // En la búsqueda escrita, el producto con ese ID (si lo hay) también se muestra, primero
            $resultado = $esExacta ? $productoPorSku : $productoPorId->concat($productoPorSku)->unique('id')->values();
            return $this->mapearProductos($resultado, $almacenId, $tipo, $clienteId);
        }

        // ✅ PRIORIDAD 3 - Búsqueda normal (por nombre, código_barras, descripción, etc)
        // ✅ SIMPLIFICADO: Permite combos automáticamente en búsqueda normal
        // Compras: también por el código del producto en el catálogo de sus proveedores (producto_proveedor)
        $esCompra = (string) $tipo === 'compra';
        // Texto sin tildes ni mayúsculas, igual en PHP (lo buscado) y en SQL (las columnas, con translate de PostgreSQL)
        $conTilde          = 'áéíóúàèìòùäëïöüâêîôûñç';
        $sinTilde          = 'aeiouaeiouaeiouaeiounc';
        $normalizar        = fn (string $columna) => "translate(lower(coalesce({$columna}, '')), '{$conTilde}', '{$sinTilde}')";
        $textoNormalizado  = strtr(mb_strtolower(trim((string) $q)), array_combine(mb_str_split($conTilde), mb_str_split($sinTilde)));
        // Hasta 6 palabras; los % y _ escritos se toman literales
        $tokens = array_slice(array_values(array_filter(preg_split('/\s+/u', $textoNormalizado))), 0, 6);
        $tokens = array_map(fn ($t) => addcslashes($t, '%_\\'), $tokens);
        $productos = $construirQueryBase(Producto::query())
            ->where(function ($query) use ($searchLower, $esExacta, $esCompra, $tokens, $normalizar) {
                if ($esExacta) {
                    // ✅ BÚSQUEDA EXACTA: Para código de barras (escáner). Sin distinguir mayúsculas:
                    // $searchLower va en minúsculas y hay códigos/SKU con letras ("ORN-12-CM", "PRO0097")
                    $query->whereRaw('LOWER(codigo_barras) = ?', [$searchLower])
                        ->orWhereRaw('LOWER(sku) = ?', [$searchLower])
                        ->orWhereHas('codigosBarra', function ($codigoQuery) use ($searchLower) {
                            $codigoQuery->where('activo', true)->whereRaw('LOWER(codigo) = ?', [$searchLower]);
                        })
                        ->when($esCompra, fn ($q) => $q->orWhereHas('productoProveedores', fn ($pp) => $pp->whereRaw('LOWER(codigo_proveedor) = ?', [$searchLower])));
                } else {
                    // BÚSQUEDA PARCIAL (texto escrito): cada palabra debe aparecer en algún campo, en cualquier orden,
                    // sin distinguir tildes ni mayúsculas ("coca 2l" → "COCA COLA 2L", "azucar" → "AZÚCAR")
                    if (empty($tokens)) {
                        $query->whereRaw('false'); // solo espacios: no listar todo el catálogo
                    }
                    foreach ($tokens as $token) {
                        $like = "%{$token}%";
                        $query->where(function ($w) use ($like, $esCompra, $normalizar) {
                            $w->whereRaw($normalizar('nombre') . ' like ?', [$like])
                                ->orWhereRaw($normalizar('codigo_barras') . ' like ?', [$like])
                                ->orWhereRaw($normalizar('sku') . ' like ?', [$like])
                                ->orWhereRaw($normalizar('descripcion') . ' like ?', [$like])
                                ->orWhereHas('codigosBarra', fn ($cq) => $cq->whereRaw('LOWER(codigo) like ?', [$like]))
                                ->when($esCompra, fn ($q) => $q->orWhereHas('productoProveedores', fn ($pp) => $pp->whereRaw('LOWER(codigo_proveedor) like ?', [$like])));
                        });
                    }
                }
            })
            // Relevancia: nombre exacto > empieza con el texto > alguna palabra empieza con el texto > contiene la frase > el resto
            ->orderByRaw(
                'CASE
                    WHEN ' . $normalizar('nombre') . ' = ? THEN 0
                    WHEN ' . $normalizar('nombre') . ' LIKE ? THEN 1
                    WHEN ' . $normalizar('nombre') . ' LIKE ? THEN 2
                    WHEN ' . $normalizar('nombre') . ' LIKE ? THEN 3
                    ELSE 4
                END',
                [$textoNormalizado, "$textoNormalizado%", "% $textoNormalizado%", "%$textoNormalizado%"]
            )
            // Desempate: nombre más corto = más parecido a lo buscado ("BLACK 330ml" antes que "Black Erva Sab. ...")
            ->orderByRaw('CHAR_LENGTH(nombre) ASC')
            ->orderBy('id', 'desc')
            ->limit($limite)
            ->get();

        if ($productoPorId->isNotEmpty()) {
            if ($esExacta) {
                // Escáner: el ID es solo el último recurso, si ningún código coincidió
                if ($productos->isEmpty()) {
                    Log::info('✅ Producto encontrado por ID (sin código coincidente): ' . $q);
                    $productos = $productoPorId;
                }
            } else {
                Log::info('✅ Producto con ID ' . $q . ' puesto primero en los resultados');
                $productos = $productoPorId->concat($productos)->unique('id')->take($limite)->values();
            }
        }

        return $this->mapearProductos($productos, $almacenId, $tipo, $clienteId);
    }

    /**
     * Guarda los proveedores del producto (producto_proveedor) y deja productos.proveedor_id = el principal.
     * - Con proveedores_enviados (formulario de productos): la lista manda; se quitan los que no vienen.
     *   Los datos de última compra no se tocan (vienen de las compras); al agregar uno se buscan en su historial.
     * - Sin ella (formularios que solo mandan proveedor_id): ese proveedor queda asociado como principal.
     */
    private function sincronizarProveedores(Producto $producto, array $data): void
    {
        $servicio = app(ProductoProveedorService::class);

        if (empty($data['proveedores_enviados'])) {
            if ($producto->proveedor_id) {
                $relacion = ProductoProveedor::firstOrCreate(
                    ['producto_id' => $producto->id, 'proveedor_id' => $producto->proveedor_id],
                    ['empresa_id' => $producto->empresa_id, 'activo' => true]
                );
                if ($relacion->wasRecentlyCreated) {
                    $servicio->recalcular($relacion);
                }
                $servicio->marcarPrincipal($relacion);
            }
            return;
        }

        $lista = collect($data['proveedores'] ?? [])->keyBy(fn ($p) => (int) $p['proveedor_id']);

        ProductoProveedor::where('producto_id', $producto->id)
            ->whereNotIn('proveedor_id', $lista->keys())
            ->delete();

        $relaciones = collect();
        $principal  = null;
        foreach ($lista as $proveedorId => $p) {
            $relacion = ProductoProveedor::firstOrNew(['producto_id' => $producto->id, 'proveedor_id' => $proveedorId]);
            $nueva    = ! $relacion->exists;
            $codigo   = trim((string) ($p['codigo_proveedor'] ?? ''));
            $relacion->fill([
                'empresa_id'       => $producto->empresa_id,
                'codigo_proveedor' => $codigo !== '' ? $codigo : null,
                'activo'           => (bool) ($p['activo'] ?? true),
            ])->save();

            if ($nueva) {
                $servicio->recalcular($relacion);
            }
            if (! $principal && ! empty($p['es_principal'])) {
                $principal = $relacion;
            }
            $relaciones->push($relacion);
        }

        $principal ??= $relaciones->firstWhere('activo', true) ?? $relaciones->first();

        if ($principal) {
            $servicio->marcarPrincipal($principal);
        } else {
            Producto::withoutGlobalScopes()->whereKey($producto->id)->update(['proveedor_id' => null]);
        }
    }

    /**
     * Sector válido para una fila de stock: solo si pertenece a ese almacén.
     * Un sector de otro almacén (ej. "FRIO" de la SALA en el almacén FRIO) se descarta y
     * StockProducto::creating asigna el genérico del almacén.
     */
    private function sectorDelAlmacen($sectorId, int $almacenId): ?int
    {
        if (empty($sectorId)) {
            return null;
        }

        return \App\Models\Sector::where('id', (int) $sectorId)->where('almacen_id', $almacenId)->exists()
            ? (int) $sectorId
            : null;
    }

    /**
     * ✅ NUEVO: Método auxiliar para mapear productos con todas sus relaciones
     */
    /**
     * Ventas: adjunta a cada producto su familia de fraccionamiento, ya mapeada con la misma forma:
     * - padres: productos con una conversión que apunta a este producto (de donde sale)
     * - hijos: productos destino de sus conversiones (en lo que se fracciona)
     * Usa una consulta de enlaces y una de productos relacionados (sin familia anidada).
     */
    private function adjuntarFamiliaFraccionamiento(array $items, $almacenId, $clienteId = null): array
    {
        $ids = collect($items)->pluck('id')->map(fn ($id) => (int) $id)->unique()->values();
        $vacia = ['padres' => [], 'hijos' => []];
        if ($ids->isEmpty()) {
            return $items;
        }

        // Recorre la familia conectada (padre → hijo → nieto...) para que cada integrante tenga sus propios padres e hijos.
        // Límites: 5 niveles y 100 productos, para acotar la consulta.
        $conocidos = $ids->mapWithKeys(fn ($id) => [$id => true])->all();
        $enlaces   = collect();
        $frontera  = $ids;
        for ($nivel = 0; $nivel < 5 && $frontera->isNotEmpty() && count($conocidos) < 100; $nivel++) {
            $nuevos   = \App\Models\ConversionUnidadProducto::query()
                ->where('activo', true)
                ->whereNotNull('producto_destino_id')
                ->where(fn ($q) => $q->whereIn('producto_id', $frontera)->orWhereIn('producto_destino_id', $frontera))
                ->get(['producto_id', 'producto_destino_id']);

            $frontera = collect();
            foreach ($nuevos as $c) {
                $padreId = (int) $c->producto_id;
                $hijoId  = (int) $c->producto_destino_id;
                if ($padreId === $hijoId) {
                    continue;
                }
                $enlaces["{$padreId}-{$hijoId}"] = $c;
                foreach ([$padreId, $hijoId] as $nodo) {
                    if (! isset($conocidos[$nodo])) {
                        $conocidos[$nodo] = true;
                        $frontera->push($nodo);
                    }
                }
            }
        }

        $enlaces = $enlaces->values();
        if ($enlaces->isEmpty()) {
            return array_map(fn ($item) => $item + ['familia_fraccionamiento' => $vacia], $items);
        }

        // Cada producto de la familia se mapea una sola vez (sin familia anidada)
        $relacionados = Producto::query()->whereIn('id', array_keys($conocidos))->where('activo', true)->get();
        $mapeados     = collect(
            $relacionados->isEmpty()
                ? []
                : ($this->mapearProductos($relacionados, $almacenId, 'venta', $clienteId, false)->getData(true)['data'] ?? [])
        )->keyBy(fn ($p) => (int) $p['id']);

        // Familia de cada integrante como IDs (no anidada: el grafo puede tener ciclos)
        $familiaIds = function (int $id) use ($enlaces, $mapeados): array {
            $padres = $enlaces->where('producto_destino_id', $id)->pluck('producto_id')
                ->map(fn ($pid) => (int) $pid)->filter(fn ($pid) => $mapeados->has($pid))->unique()->values()->all();
            $hijos = $enlaces->where('producto_id', $id)->pluck('producto_destino_id')
                ->map(fn ($hid) => (int) $hid)->filter(fn ($hid) => $mapeados->has($hid))->unique()->values()->all();

            return ['padres' => $padres, 'hijos' => $hijos];
        };

        // Diccionario plano con todos los integrantes de la familia (objetos completos), compartido por las filas
        $diccionario = $mapeados->map(fn ($nodo, $id) => $nodo + ['familia_fraccionamiento' => $familiaIds((int) $id)])
            ->mapWithKeys(fn ($nodo, $id) => [(string) $id => $nodo])
            ->all();

        return array_map(function ($item) use ($familiaIds, $diccionario) {
            $familia = $familiaIds((int) $item['id']);
            if (empty($familia['padres']) && empty($familia['hijos'])) {
                return $item + ['familia_fraccionamiento' => $familia];
            }

            return $item + ['familia_fraccionamiento' => $familia, 'familia_productos' => $diccionario];
        }, $items);
    }

    private function mapearProductos($productos, $almacenId, $tipo, $clienteId = null, bool $conFamilia = true): JsonResponse
    {
        // Cargar relaciones necesarias
        $productosConRelaciones = $productos
            ->load([
                'codigosBarra' => function ($q) {
                    $q->where('activo', true)->select('id', 'producto_id', 'codigo', 'tipo', 'es_principal');
                },
                'imagenes' => function ($q) {
                    $q->select('id', 'producto_id', 'url', 'es_principal', 'orden')
                        ->orderBy('es_principal', 'desc')
                        ->orderBy('orden', 'asc');
                },
                'categoria:id,nombre',
                'marca:id,nombre',
                'proveedor:id,nombre,razon_social',
                // Compras: código del producto en el catálogo de cada proveedor y su último precio
                'productoProveedores' => fn ($q) => $q->select('id', 'producto_id', 'proveedor_id', 'codigo_proveedor', 'ultimo_precio', 'unidad_medida_id', 'fecha_ultima_compra', 'activo')
                    ->with('proveedor:id,nombre'),
                'unidad:id,nombre,codigo',
                'conversiones' => function ($q) {
                    $q->where('activo', true)
                        ->select('id', 'producto_id', 'unidad_base_id', 'unidad_destino_id', 'factor_conversion', 'nombre_cuando_se_vende_como', 'activo', 'es_conversion_principal', 'producto_destino_id') // ✅ CORREGIDO: Agregar nombre_cuando_se_vende_como
                        ->with('unidadDestino:id,nombre,codigo');
                },
                'precios'      => function ($q) {
                    $q->where('activo', true)
                        ->select('id', 'producto_id', 'tipo_precio_id', 'nombre', 'precio', 'es_precio_base', 'unidad_medida_id')
                        ->with('tipoPrecio:id,nombre,codigo,porcentaje_ganancia');
                },
                'stock'        => function ($q) {
                    // ✅ CRÍTICO: Filtrar solo registros NO eliminados (active records)
                    $q->whereNull('deleted_at')
                        ->select('id', 'producto_id', 'almacen_id', 'cantidad', 'cantidad_disponible', 'cantidad_reservada')
                        ->with('almacen:id,nombre');
                },
                'comboItems'   => function ($q) use ($almacenId) {
                    $q->select('id', 'combo_id', 'producto_id', 'cantidad', 'precio_unitario', 'tipo_precio_id', 'es_obligatorio') // ✅ AGREGADO: es_obligatorio
                        ->with([
                            'producto' => function ($pq) use ($almacenId) {
                                $pq->select('id', 'nombre', 'sku', 'codigo_barras', 'precio_venta', 'unidad_medida_id')
                                    // Stock de todos los almacenes: construirComboItems toma el del almacén principal
                                    // y además arma stock_por_almacen (ventas con almacén por línea)
                                    ->with(['stock' => function ($sq) {
                                        $sq->select('id', 'producto_id', 'almacen_id', 'cantidad', 'cantidad_disponible');
                                    }]);
                            },
                            'producto.unidad:id,nombre,codigo',
                            'tipoPrecio:id,nombre,codigo',
                        ]);
                },
                // ✅ NUEVO: Cargar comboGrupos con sus items (para grupo_opcional referencial)
                'comboGrupos'  => function ($q) {
                    $q->select('id', 'combo_id', 'nombre_grupo', 'cantidad_a_llevar', 'precio_grupo')
                        ->with('items.producto:id,nombre,sku');
                },
            ])
            ->map(function ($producto) use ($almacenId, $tipo, $clienteId) {
                $codigosTexto = $producto->codigosBarra->pluck('codigo')->toArray();

                // ✅ MEJORADO: Calcular stock consolidado considerando múltiples lotes
                // Obtener stock ESPECÍFICO del almacén solicitado
                $stockAlmacen = $producto->stock ? $producto->stock->firstWhere('almacen_id', $almacenId) : null;

                // ✅ CORRECCIÓN IMPORTANTE:
                // - cantidad_total: suma de TODO el stock en el almacén (todos los lotes)
                // - cantidad_disponible: suma de stock NO reservado
                // - cantidad_reservada: suma de stock reservado
                $stocksAlmacen = $producto->stock ? $producto->stock->filter(fn($s) => $s->almacen_id == $almacenId)->values() : collect();

                // Consolidar cantidades de múltiples lotes
                $cantidadTotal      = (int) $stocksAlmacen->sum('cantidad');
                $cantidadDisponible = (int) $stocksAlmacen->sum('cantidad_disponible');
                $cantidadReservada  = (int) $stocksAlmacen->sum('cantidad_reservada');

                // Validación: cantidad_disponible + cantidad_reservada debe = cantidad_total
                if (($cantidadDisponible + $cantidadReservada) !== $cantidadTotal) {
                    Log::warning("⚠️ [mapearProductos] Inconsistencia de stock", [
                        'producto_id'               => $producto->id,
                        'almacen_id'                => $almacenId,
                        'cantidad_total'            => $cantidadTotal,
                        'cantidad_disponible'       => $cantidadDisponible,
                        'cantidad_reservada'        => $cantidadReservada,
                        'suma_disponible_reservada' => $cantidadDisponible + $cantidadReservada,
                    ]);
                }

                // ✅ DEBUG: Log detallado para verificar cálculo de stock
                Log::debug("📊 [mapearProductos] Producto {$producto->id} ({$producto->nombre}) - Almacén {$almacenId}", [
                    'lotes_count'    => $stocksAlmacen->count(),
                    'lotes_detalles' => $stocksAlmacen->map(fn($s) => [
                        'lote_id'             => $s->id,
                        'cantidad'            => $s->cantidad,
                        'cantidad_disponible' => $s->cantidad_disponible,
                        'cantidad_reservada'  => $s->cantidad_reservada,
                    ])->all(),
                    'totales'        => [
                        'cantidad_total'      => $cantidadTotal,
                        'cantidad_disponible' => $cantidadDisponible,
                        'cantidad_reservada'  => $cantidadReservada,
                    ],
                    'tipo_documento' => $tipo,
                ]);

                // ✅ NUEVO: Obtener capacidad para combos usando ProductoStockService
                $capacidad = $producto->es_combo
                    ? ProductoStockService::obtenerStockProducto($producto->id, $almacenId)['capacidad']
                    : null;

                // ✅ NUEVO (2026-02-18): Para COMBOS, usar capacidad como stock_disponible (sincronizar con ProformaResponseDTO)
                // Los combos NO son productos físicos - solo tienen capacidad de manufactura
                if ($producto->es_combo) {
                    $cantidadTotal      = (int) ($capacidad ?? 0); // Usar capacidad como total
                    $cantidadDisponible = (int) ($capacidad ?? 0); // Usar capacidad como disponible
                    $cantidadReservada  = 0;                       // Combos no se reservan
                }

                // ✅ MEJORADO: Buscar precio de venta con múltiples estrategias
                $precioVentaObj = null;

                // Estrategia 1: Buscar por tipoPrecio->codigo === 'VENTA'
                $precioVentaObj = $producto->precios
                    ->first(fn($p) => $p->tipoPrecio?->codigo === 'VENTA');

                // Estrategia 2: Si no encontró, buscar por tipoPrecio->nombre que contenga 'VENTA' (case-insensitive)
                if (! $precioVentaObj) {
                    $precioVentaObj = $producto->precios
                        ->first(fn($p) => stripos($p->tipoPrecio?->nombre ?? '', 'VENTA') !== false);
                }

                // Estrategia 3: Si no encontró, buscar por nombre del precio que contenga 'VENTA'
                if (! $precioVentaObj) {
                    $precioVentaObj = $producto->precios
                        ->first(fn($p) => stripos($p->nombre ?? '', 'VENTA') !== false);
                }

                // Estrategia 4: Si no encontró, buscar por es_precio_base
                if (! $precioVentaObj) {
                    $precioVentaObj = $producto->precios
                        ->firstWhere('es_precio_base', true);
                }

                // Estrategia 5: Último recurso - usar el primer precio
                if (! $precioVentaObj) {
                    $precioVentaObj = $producto->precios->first();
                }

                $precioVenta = $precioVentaObj?->precio ?? 0;
                $precioBase  = $precioVenta;

                // ✅ MEJORADO: Buscar precio de costo con múltiples estrategias
                $precioCostoObj = null;

                // Estrategia 1: Buscar por tipoPrecio->codigo === 'COSTO'
                $precioCostoObj = $producto->precios
                    ->first(fn($p) => $p->tipoPrecio?->codigo === 'COSTO');

                // Estrategia 2: Si no encontró, buscar por tipoPrecio->nombre que contenga 'COSTO'
                if (! $precioCostoObj) {
                    $precioCostoObj = $producto->precios
                        ->first(fn($p) => stripos($p->tipoPrecio?->nombre ?? '', 'COSTO') !== false);
                }

                // Estrategia 3: Si no encontró, buscar por nombre del precio que contenga 'COSTO'
                if (! $precioCostoObj) {
                    $precioCostoObj = $producto->precios
                        ->first(fn($p) => stripos($p->nombre ?? '', 'COSTO') !== false);
                }

                $precioCosto = $precioCostoObj?->precio ?? 0;

                // ✅ NUEVO: Obtener tipo_precio_id recomendado según el cliente
                $tipoPrecioIdRecomendado     = null;
                $tipoPrecioNombreRecomendado = null;

                // ✅ NUEVO (2026-02-17): Determinar qué tipo de precio buscar según cliente_id y tipo de documento
                // Para COMPRAS: buscar 'COSTO'
                // Para VENTAS: Si cliente_id = 32 (CLIENTE GENERAL) → buscar LICORERIA, Si otro cliente → buscar VENTA
                $tipoStr = (string) $tipo;  // ✅ Convertir Stringable a string
                if ($tipoStr === 'compra') {
                    $tipoPrecioPrincipal = 'COSTO';  // ✅ NUEVO: Para compras, buscar tipo de precio COSTO
                } else {
                    $tipoPrecioPrincipal = ($clienteId == 32) ? 'LICORERIA' : 'VENTA';
                }

                // Estrategia 1: Buscar por tipoPrecio->codigo === $tipoPrecioPrincipal
                foreach ($producto->precios as $precio) {
                    if ($precio->id == 1253 || $producto->id == 996) {
                        \Log::info("🔍 [mapearProductos] Verificando precio para producto {$producto->id}", [
                            'precio_id' => $precio->id,
                            'tipo_precio_principal' => $tipoPrecioPrincipal,
                            'tipoPrecio' => $precio->tipoPrecio ? ['id' => $precio->tipoPrecio->id, 'codigo' => $precio->tipoPrecio->codigo] : null,
                            'tipo_precio_id' => $precio->tipo_precio_id,
                            'precio' => $precio->precio,
                            'unidad_medida_id' => $precio->unidad_medida_id,
                        ]);
                    }

                    if ($precio->tipoPrecio && $precio->tipoPrecio->codigo === $tipoPrecioPrincipal) {
                        $tipoPrecioIdRecomendado = $precio->tipo_precio_id;
                        // ✅ CONSISTENCIA: Usar tipo_precio.nombre para evitar nombres genéricos
                        $tipoPrecioNombreRecomendado = $precio->tipoPrecio->nombre;
                        if ($producto->id == 996) {
                            \Log::info("✅ [mapearProductos] Estrategia 1 encontró para producto {$producto->id}", [
                                'tipo_precio_id_recomendado' => $tipoPrecioIdRecomendado,
                                'tipo_precio_nombre_recomendado' => $tipoPrecioNombreRecomendado,
                            ]);
                        }
                        break;
                    }
                }

                // Estrategia 2: Si no encontró por código, buscar por nombre que contenga el tipo principal (case-insensitive)
                if (! $tipoPrecioIdRecomendado) {
                    // ✅ ACTUALIZADO: Considerar $tipo para determinar qué buscar en nombre
                    if ($tipoStr === 'compra') {
                        $buscarEnNombre = 'COSTO';
                    } else {
                        $buscarEnNombre = ($clienteId == 32) ? 'LICORERIA' : 'VENTA';
                    }

                    foreach ($producto->precios as $precio) {
                        $nombre = strtoupper($precio->nombre ?? '');
                        // ✅ Para compra, buscar COSTO; para venta, buscar LICORERIA o VENTA
                        $buscarCondicion = ($tipoStr === 'compra')
                            ? strpos($nombre, $buscarEnNombre) !== false
                            : (strpos($nombre, $buscarEnNombre) !== false && strpos($nombre, 'COSTO') === false);

                        if ($buscarCondicion) {
                            $tipoPrecioIdRecomendado = $precio->tipo_precio_id;
                            // ✅ CONSISTENCIA: Usar tipo_precio.nombre si está disponible
                            $tipoPrecioNombreRecomendado = $precio->tipoPrecio ? $precio->tipoPrecio->nombre : $precio->nombre;
                            break;
                        }
                    }
                }

                // ✅ NUEVO: Estrategia 3 - Fallback según tipo de documento
                if (! $tipoPrecioIdRecomendado) {
                    $tipoFallback = ($tipoStr === 'compra') ? 'COSTO' : 'VENTA';
                    foreach ($producto->precios as $precio) {
                        if ($precio->tipoPrecio && $precio->tipoPrecio->codigo === $tipoFallback) {
                            $tipoPrecioIdRecomendado     = $precio->tipo_precio_id;
                            $tipoPrecioNombreRecomendado = $precio->tipoPrecio->nombre;
                            break;
                        }
                    }
                }

                // ✅ NUEVO: Estrategia 4 para COMBOS - Si aún no encontró, buscar LICORERIA
                if (! $tipoPrecioIdRecomendado && $producto->es_combo) {
                    foreach ($producto->precios as $precio) {
                        if ($precio->tipoPrecio && $precio->tipoPrecio->codigo === 'LICORERIA') {
                            $tipoPrecioIdRecomendado = $precio->tipo_precio_id;
                            // ✅ CORREGIDO: Usar tipo_precio.nombre para mostrar "Precio de Licorería" en lugar de "Precio General"
                            $tipoPrecioNombreRecomendado = $precio->tipoPrecio->nombre;
                            break;
                        }
                    }
                    // Si tampoco encontró por código, buscar por nombre que contenga 'LICORERIA'
                    if (! $tipoPrecioIdRecomendado) {
                        foreach ($producto->precios as $precio) {
                            if (stripos($precio->nombre ?? '', 'LICORERIA') !== false) {
                                $tipoPrecioIdRecomendado = $precio->tipo_precio_id;
                                // ✅ CORREGIDO: Usar tipo_precio.nombre si está disponible
                                $tipoPrecioNombreRecomendado = $precio->tipoPrecio ? $precio->tipoPrecio->nombre : $precio->nombre;
                                break;
                            }
                        }
                    }
                }

                // Log para debugging
                Log::info("🏷️ mapearProductos - Producto {$producto->id} ({$producto->nombre})", [
                    'cliente_id'                  => $clienteId,
                    'tipo_precio_buscado'         => $tipoPrecioPrincipal,
                    'tipoPrecioIdRecomendado'     => $tipoPrecioIdRecomendado,
                    'tipoPrecioNombreRecomendado' => $tipoPrecioNombreRecomendado,
                    'precios_count'               => $producto->precios->count(),
                    'precios_nombres'             => $producto->precios->pluck('nombre')->toArray(),
                ]);

                $almacenNombre      = $stockAlmacen?->almacen?->nombre ?? 'Almacén Principal';
                $segundoCodigoBarra = CodigoBarra::obtenerSegundoCodigoActivo($producto->id) ?? $producto->codigo_barras ?? '';

                // ✅ NUEVO: Usar ComboResponseService para construir combo_items
                // Centraliza la lógica en un servicio reutilizable
                $comboItems = \App\Services\ComboResponseService::construirComboItems($producto, $almacenId);

                return [
                    'id'                             => $producto->id,
                    'nombre'                         => $producto->nombre,
                    'codigo'                         => $producto->codigo,
                    'sku'                            => $producto->sku,
                    'codigo_barras'                  => $producto->codigo_barras,
                    'codigos_barras'                 => $codigosTexto,
                    'codigos_barra'                  => $segundoCodigoBarra,
                    'codigosBarra'                   => $producto->codigosBarra->map(fn($cb) => [
                        'id' => $cb->id,
                        'codigo' => $cb->codigo,
                        'tipo' => $cb->tipo,
                        'es_principal' => $cb->es_principal,
                        'activo' => $cb->activo,
                    ])->all(),
                    'imagenes'                       => $producto->imagenes->map(fn($img) => [
                        'id' => $img->id,
                        'producto_id' => $img->producto_id,
                        'url' => $img->url,
                        'es_principal' => $img->es_principal,
                        'orden' => $img->orden,
                    ])->all(),
                    'precio_base'                    => (float) $precioBase,
                    'precio_venta'                   => (float) $precioBase,
                    'precio_costo'                   => (float) $precioCosto,
                    'precios'                        => $producto->precios->map(function ($p) {
                        return [
                            'id'             => $p->id,
                            // ✅ CORREGIDO: Usar tipo_precio.nombre si el precio.nombre es genérico
                            'nombre'         => $p->tipoPrecio ? $p->tipoPrecio->nombre : ($p->nombre ?? 'Precio'),
                            'precio'         => (float) $p->precio,
                            'tipo_precio_id' => $p->tipo_precio_id,
                            'es_precio_base' => $p->es_precio_base,
                            'unidad_medida_id' => $p->unidad_medida_id,
                            'tipo_precio'    => $p->tipoPrecio ? [
                                'id'     => $p->tipoPrecio->id,
                                'nombre' => $p->tipoPrecio->nombre,
                                'codigo' => $p->tipoPrecio->codigo,
                                'porcentaje_ganancia' => (float) $p->tipoPrecio->porcentaje_ganancia, // ganancia por defecto (compras)
                            ] : null,
                        ];
                    })->all(),
                    // Compras: proveedores del producto con su código de catálogo y último precio (se elige el de la compra)
                    'proveedores_producto'           => $producto->productoProveedores->map(fn ($pp) => [
                        'proveedor_id'        => $pp->proveedor_id,
                        'proveedor_nombre'    => $pp->proveedor?->nombre,
                        'codigo_proveedor'    => $pp->codigo_proveedor,
                        'ultimo_precio'       => $pp->ultimo_precio,
                        'unidad_medida_id'    => $pp->unidad_medida_id,
                        'fecha_ultima_compra' => $pp->fecha_ultima_compra?->format('Y-m-d'),
                        'activo'              => $pp->activo,
                    ])->values()->all(),
                    // ✅ NUEVO: Tipo de precio recomendado basado en código VENTA
                    'tipo_precio_id_recomendado'     => $tipoPrecioIdRecomendado,
                    'tipo_precio_nombre_recomendado' => $tipoPrecioNombreRecomendado,
                                                                                   // ✅ MEJORADO: Stock consolidado considerando múltiples lotes
                    'cantidad'                       => (int) $cantidadTotal,      // Total de stock en el almacén (todos los lotes)
                    'cantidad_disponible'            => (int) $cantidadDisponible, // Stock NO reservado
                    'cantidad_reservada'             => (int) $cantidadReservada,  // Stock reservado
                    'stock_disponible'               => (int) $cantidadDisponible, // Alias para compatibilidad
                    // Disponible por almacén (ventas con almacén por línea, ej. REFRIGERADOR para precio FRIO)
                    'stock_por_almacen'              => ($producto->stock ?? collect())
                        ->groupBy('almacen_id')
                        ->map(fn ($filas) => (float) $filas->sum('cantidad_disponible')),
                    'stock'                          => $stocksAlmacen->map(fn($s) => [
                        'id' => $s->id,
                        'producto_id' => $s->producto_id,
                        'almacen_id' => $s->almacen_id,
                        'sector_id' => $s->sector_id,
                        'cantidad' => $s->cantidad,
                        'cantidad_disponible' => $s->cantidad_disponible,
                        'lote' => $s->lote,
                        'fecha_vencimiento' => $s->fecha_vencimiento,
                        'almacen' => $s->almacen ? ['id' => $s->almacen->id, 'nombre' => $s->almacen->nombre] : null,
                        'sector' => $s->sector ? ['id' => $s->sector->id, 'nombre' => $s->sector->nombre, 'almacen_id' => $s->sector->almacen_id] : null,
                    ])->all(),
                    'stock_reservado'                => (int) $cantidadReservada,  // Alias para compatibilidad
                    'stock_total'                    => (int) $cantidadTotal,      // Alias para compatibilidad
                    'capacidad'                      => $capacidad,
                    'almacen_id'                     => $almacenId,
                    'almacen_nombre'                 => $almacenNombre,
                    'limite_venta'                   => $producto->limite_venta ? (int) $producto->limite_venta : null,
                    'limite_productos'               => $producto->limite_productos ? (int) $producto->limite_productos : null,
                    'peso'                           => $producto->peso,
                    'categoria'                      => $producto->categoria ? [
                        'id'     => $producto->categoria->id,
                        'nombre' => $producto->categoria->nombre,
                    ] : null, // ✅ MEJORADO: Retornar objeto completo en lugar de string
                    'marca'                          => $producto->marca ? [
                        'id'     => $producto->marca->id,
                        'nombre' => $producto->marca->nombre,
                    ] : null, // ✅ MEJORADO: Retornar objeto completo en lugar de string
                    'es_fraccionado'                 => (bool) $producto->es_fraccionado,
                    'es_combo'                       => (bool) $producto->es_combo,
                    'unidad_medida_id'               => $producto->unidad_medida_id,
                    'unidad'                         => $producto->unidad ? [
                        'id'     => $producto->unidad->id,
                        'nombre' => $producto->unidad->nombre,
                        'codigo' => $producto->unidad->codigo,
                    ] : null, // ✅ NUEVO: Retornar objeto completo de unidad
                    'unidad_medida_nombre'           => $producto->unidad?->nombre ?? null,
                    'principio_activo'               => $producto->principio_activo,               // ✅ NUEVO: Campo para medicamentos (farmacia)
                    'uso_de_medicacion'              => $producto->uso_de_medicacion,              // ✅ NUEVO: Campo para medicamentos (farmacia)
                    'permite_venta_sin_stock'        => (bool) $producto->permite_venta_sin_stock, // ✅ NUEVO (2026-05-08): Para productos de farmacia sin stock
                    'es_servicio'                    => (bool) $producto->es_servicio,             // Servicio sin stock (comisión de transferencias)
                    'permite_cantidad_decimal'       => (bool) $producto->permite_cantidad_decimal,
                    'conversiones'                   => $producto->conversiones
                        ->where('activo', true)
                        ->map(fn($c) => [
                            'id'                      => $c->id,
                            'unidad_base_id'          => $c->unidad_base_id,
                            'unidad_destino_id'       => $c->unidad_destino_id,
                            'factor_conversion'       => (float) $c->factor_conversion,
                            'nombre_cuando_se_vende_como' => $c->nombre_cuando_se_vende_como, // ✅ AGREGADO
                            'producto_destino_id'     => $c->producto_destino_id, // La unidad es otro producto: la venta usa la unidad propia
                            'unidad_destino_nombre'   => $c->unidadDestino?->nombre ?? null,
                            'unidad_destino'          => $c->unidadDestino ? [ // ✅ AGREGADO: objeto completo
                                'id'     => $c->unidadDestino->id,
                                'nombre' => $c->unidadDestino->nombre,
                                'codigo' => $c->unidadDestino->codigo,
                            ] : null,
                            'es_conversion_principal' => (bool) $c->es_conversion_principal,
                            'activo'                  => (bool) $c->activo,
                        ])
                        ->values()
                        ->all(),
                    'combo_items'                    => $comboItems,
                    // ✅ NUEVO (2026-02-18): combo_items_seleccionados para compatibilidad con ProformaResponseDTO
                    // Para productos nuevos (sin proforma), inicia vacío. El usuario seleccionará qué items llevar en ProductosTable
                    'combo_items_seleccionados'      => [],
                    // ✅ NUEVO: Información referencial del grupo opcional (cantidad_a_llevar)
                    'grupo_opcional'                 => $producto->comboGrupos->isNotEmpty() ? [
                        'nombre_grupo'      => $producto->comboGrupos->first()->nombre_grupo,
                        'cantidad_a_llevar' => $producto->comboGrupos->first()->cantidad_a_llevar,
                        'precio_grupo'      => (float) $producto->comboGrupos->first()->precio_grupo,
                        'productos'         => $producto->comboGrupos->first()->items->pluck('producto_id')->toArray(),
                        'productos_detalle' => $producto->comboGrupos->first()->items->map(fn($item) => [
                            'producto_id'     => $item->producto_id,
                            'producto_nombre' => $item->producto?->nombre,
                            'producto_sku'    => $item->producto?->sku,
                        ])->toArray(),
                    ] : null,
                ];
            });

        // 📤 LOG: Mostrar lo que se retorna al frontend
        $resultado                  = $productosConRelaciones->values()->all();
        // (string): $tipo puede llegar como Stringable desde $request->string(), y === 'venta' fallaría
        if ($conFamilia && (string) $tipo === 'venta') {
            $resultado = $this->adjuntarFamiliaFraccionamiento($resultado, $almacenId, $clienteId);
        }
        $permiteSinStockEnRespuesta = collect($resultado)
            ->where('permite_venta_sin_stock', true)
            ->count();

        Log::info('📤 [listarApi] RESPUESTA A ENVIAR AL FRONTEND', [
            'total_productos'             => count($resultado),
            'con_permite_venta_sin_stock' => $permiteSinStockEnRespuesta,
            'primeros_5'                  => array_slice(array_map(fn($p) => [
                'id'                      => $p['id'],
                'nombre'                  => $p['nombre'],
                'permite_venta_sin_stock' => $p['permite_venta_sin_stock'] ?? false,
                'precios_count'           => count($p['precios'] ?? [])
            ], $resultado), 0, 5)
        ]);

        return ApiResponse::success($resultado);
    }

    /**
     * Importar productos masivamente desde CSV
     */
    public function importarProductosMasivos(Request $request): JsonResponse
    {
        try {
                                 // ⚡ OPTIMIZACIONES PARA CARGA MASIVA
            set_time_limit(300); // 5 minutos para carga masiva
            ini_set('memory_limit', '512M');

            // Validar request
            $validated = $request->validate([
                'nombre_archivo'                   => 'required|string|max:255',
                'datos_csv'                        => 'required|string',
                'productos'                        => 'required|array|min:1|max:5000',
                'productos.*.nombre'               => 'required|string|max:255',
                'productos.*.cantidad'             => 'required|numeric|min:0',
                'productos.*.precio_costo'         => 'nullable|numeric|min:0',
                'productos.*.precio_venta'         => 'nullable|numeric|min:0',
                'productos.*.codigo_barra'         => 'nullable|string|max:50',
                'productos.*.sku'                  => 'nullable|string|max:20',
                'productos.*.proveedor_nombre'     => 'nullable|string|max:255',
                'productos.*.unidad_medida_nombre' => 'nullable|string|max:100',
                'productos.*.lote'                 => 'nullable|string|max:50',
                'productos.*.fecha_vencimiento'    => 'nullable|date',
                'productos.*.descripcion'          => 'nullable|string|max:500',
                'productos.*.principio_activo'     => 'nullable|string|max:255',
                'productos.*.uso_de_medicacion'    => 'nullable|string',
                'productos.*.categoria_nombre'     => 'nullable|string|max:100',
                'productos.*.marca_nombre'         => 'nullable|string|max:100',
                'productos.*.almacen_id'           => 'nullable|integer|min:1',
                'productos.*.almacen_nombre'       => 'nullable|string|max:255',
                'productos.*.accion_stock'         => 'nullable|in:sumar,reemplazar',
            ]);

            // Generar hash del CSV para deduplicación
            $hashArchivo = hash('sha256', $validated['datos_csv']);

            // Verificar si el archivo ya fue procesado
            $cargaExistente = CargoCSVProducto::where('hash_archivo', $hashArchivo)->first();
            if ($cargaExistente) {
                return ApiResponse::error(
                    'Este archivo ya fue procesado',
                    409,
                    ['cargo_id' => $cargaExistente->id]
                );
            }

            // Crear registro de carga
            $cargo = CargoCSVProducto::create([
                'usuario_id'     => Auth::id(),
                'nombre_archivo' => $validated['nombre_archivo'],
                'hash_archivo'   => $hashArchivo,
                'cantidad_filas' => count($validated['productos']),
                'estado'         => 'pendiente',
                'datos_json'     => $validated['datos_csv'],
            ]);

            // ⚡ Flag para deshabilitar logging en observadores durante carga masiva
            $GLOBALS['cargando_masiva'] = true;

            // Iniciar transacción
            DB::beginTransaction();

            try {

                $cambios         = [];
                $errores         = [];
                $cantidadValidas = 0;

                // Obtener almacén principal con fallback inteligente
                $empresa            = $this->obtenerEmpresa($request);
                $almacenPrincipalId = $empresa?->almacen_id_principal;

                if (! $almacenPrincipalId) {
                    // Fallback 1: buscar almacén llamado "Almacén Principal"
                    $almacenPrincipal = Almacen::porEmpresa()->whereRaw('LOWER(nombre) = ?', ['almacén principal'])
                        ->where('activo', true)
                        ->first();

                    if ($almacenPrincipal) {
                        $almacenPrincipalId = $almacenPrincipal->id;
                    } else {
                        // Fallback 2: obtener el primer almacén activo ordenado por ID
                        $almacenFallback = Almacen::porEmpresa()->where('activo', true)
                            ->orderBy('id')
                            ->first();
                        $almacenPrincipalId = $almacenFallback?->id;
                    }
                }

                $tipoAjuste = TipoAjusteInventario::where('clave', 'INVENTARIO_INICIAL')->first();

                // Crear tipo de ajuste si no existe
                if (! $tipoAjuste) {
                    $tipoAjuste = TipoAjusteInventario::create([
                        'clave'       => 'INVENTARIO_INICIAL',
                        'label'       => 'Inventario Inicial',
                        'descripcion' => 'Carga inicial de inventario al importar productos',
                        'color'       => 'purple',
                        'activo'      => true,
                    ]);
                }

                // ⚡ PRE-CARGAR TODAS LAS REFERENCIAS EN CACHÉ (Optimización crítica)
                // IMPORTANTE: NO usar toArray() para mantener objetos Eloquent
                $cacheMarcas = Marca::where('activo', true)->get()->keyBy(function ($m) {
                    return $this->normalizarTexto($m->nombre);
                });

                $cacheUnidades = UnidadMedida::where('activo', true)->get()->keyBy(function ($u) {
                    return $this->normalizarTexto($u->nombre);
                });

                $cacheCategorias = Categoria::where('activo', true)->get()->keyBy(function ($c) {
                    return $this->normalizarTexto($c->nombre);
                });

                $cacheProveedores = Proveedor::get()->keyBy(function ($p) {
                    return $this->normalizarTexto($p->nombre);
                });

                $cacheAlmacenes = Almacen::porEmpresa()->where('activo', true)->get()->keyBy(function ($a) {
                    return strtolower(trim($a->nombre));
                });

                // Procesar cada producto
                foreach ($validated['productos'] as $index => $datosFila) {
                    // Crear savepoint para cada fila (permite rollback parcial)
                    $savepointName = 'producto_' . $index;
                    DB::statement("SAVEPOINT {$savepointName}");

                    try {
                        // Limpiar campos de texto para evitar errores de UTF-8 en JSON
                        $camposTexto = [
                            'nombre', 'descripcion', 'principio_activo', 'uso_de_medicacion',
                            'sku', 'codigo_barra', 'proveedor_nombre', 'unidad_medida_nombre',
                            'lote', 'categoria_nombre', 'marca_nombre', 'almacen_nombre',
                        ];
                        foreach ($camposTexto as $campo) {
                            if (isset($datosFila[$campo])) {
                                $datosFila[$campo] = $this->limpiarUTF8($datosFila[$campo]);
                            }
                        }
                        // ⚡ Buscar en caché primero, luego en BD si no está
                        $proveedor = null;
                        if (! empty($datosFila['proveedor_nombre'])) {
                            $provNorm = $this->normalizarTexto($datosFila['proveedor_nombre']);
                            if (isset($cacheProveedores[$provNorm])) {
                                $proveedor = $cacheProveedores[$provNorm];
                            } else {
                                $proveedor                   = $this->buscarOCrearProveedor($datosFila['proveedor_nombre']);
                                $cacheProveedores[$provNorm] = $proveedor;
                            }
                        }

                        // ⚡ Buscar unidad en caché
                        $unidadMedida = null;
                        if (! empty($datosFila['unidad_medida_nombre'])) {
                            $unitNorm = $this->normalizarTexto($datosFila['unidad_medida_nombre']);
                            if (isset($cacheUnidades[$unitNorm])) {
                                $unidadMedida = $cacheUnidades[$unitNorm];
                            } else {
                                $unidadMedida = $this->buscarOCrearUnidadMedida($datosFila['unidad_medida_nombre']);
                                if ($unidadMedida) {
                                    $cacheUnidades[$unitNorm] = $unidadMedida;
                                }
                            }
                        }

                        // ⚡ Buscar categoría en caché
                        $categoria = null;
                        if (! empty($datosFila['categoria_nombre'])) {
                            $catNorm = $this->normalizarTexto($datosFila['categoria_nombre']);
                            if (isset($cacheCategorias[$catNorm])) {
                                $categoria = $cacheCategorias[$catNorm];
                            } else {
                                $categoria = $this->buscarOCrearCategoria($datosFila['categoria_nombre']);
                                if ($categoria) {
                                    $cacheCategorias[$catNorm] = $categoria;
                                }
                            }
                        }

                        // ⚡ Buscar marca en caché
                        $marca = null;
                        if (! empty($datosFila['marca_nombre'])) {
                            $marcaNorm = $this->normalizarTexto($datosFila['marca_nombre']);
                            if (isset($cacheMarcas[$marcaNorm])) {
                                $marca = $cacheMarcas[$marcaNorm];
                            } else {
                                $marca = $this->buscarOCrearMarca($datosFila['marca_nombre']);
                                if ($marca) {
                                    $cacheMarcas[$marcaNorm] = $marca;
                                }
                            }
                        }

                        // Buscar almacén (con búsqueda inteligente por ID, nombre)
                        $almacenId = $almacenPrincipalId;
                        if (! empty($datosFila['almacen_id'])) {
                            $almacenBuscado = $this->buscarAlmacen((string) $datosFila['almacen_id']);
                            if ($almacenBuscado) {
                                $almacenId = $almacenBuscado->id;
                            }
                        } elseif (! empty($datosFila['almacen_nombre'])) {
                            $almacenBuscado = $this->buscarAlmacen($datosFila['almacen_nombre']);
                            if ($almacenBuscado) {
                                $almacenId = $almacenBuscado->id;
                            }
                        }

                        // Buscar producto por código de barra o nombre
                        $producto = null;
                        $esNuevo  = true;

                        if (! empty($datosFila['codigo_barra'])) {
                            $producto = Producto::whereHas('codigosBarra', function ($q) use ($datosFila) {
                                $q->where('codigo', $datosFila['codigo_barra'])->where('activo', true);
                            })->first();
                        }

                        if (! $producto && ! empty($datosFila['nombre'])) {
                            $nombreNormalizado = $this->normalizarTexto($datosFila['nombre']);
                            $producto          = Producto::whereRaw('LOWER(nombre) = ?', [$nombreNormalizado])->first();
                        }

                        if ($producto) {
                            $esNuevo = false;

                            // Actualizar SKU si viene en el CSV
                            if (! empty($datosFila['sku'])) {
                                $producto->update(['sku' => $datosFila['sku']]);
                            }

                            // Actualizar precios si existe
                            if (! empty($datosFila['precio_costo']) || ! empty($datosFila['precio_venta'])) {
                                $this->actualizarPreciosProducto($producto, $datosFila);
                            }
                        } else {
                            // Crear nuevo producto
                            $producto = Producto::create([
                                'nombre'            => $datosFila['nombre'],
                                'descripcion'       => $datosFila['descripcion'] ?? null,
                                'principio_activo'  => $datosFila['principio_activo'] ?? null,
                                'uso_de_medicacion' => $datosFila['uso_de_medicacion'] ?? null,
                                'sku'               => $datosFila['sku'] ?? null, // Se genera automáticamente si es null
                                'categoria_id'      => $categoria?->id,
                                'marca_id'          => $marca?->id,
                                'proveedor_id'      => $proveedor?->id,
                                'unidad_medida_id'  => $unidadMedida?->id,
                                'empresa_id'        => auth()->user()?->empresa_id,
                                'activo'            => true,
                            ]);

                            // Crear precios
                            if (! empty($datosFila['precio_costo']) || ! empty($datosFila['precio_venta'])) {
                                $this->crearPreciosProducto($producto, $datosFila);
                            }
                        }

                        // Crear/actualizar código de barra
                        if (! empty($datosFila['codigo_barra'])) {
                            $codigoBarra = CodigoBarra::where('codigo', $datosFila['codigo_barra'])
                                ->where('producto_id', $producto->id)
                                ->first();

                            if (! $codigoBarra) {
                                // Marcar otros códigos como no principal
                                CodigoBarra::where('producto_id', $producto->id)
                                    ->update(['es_principal' => false]);

                                // Crear nuevo código
                                CodigoBarra::create([
                                    'producto_id'  => $producto->id,
                                    'codigo'       => $datosFila['codigo_barra'],
                                    'tipo'         => 'EAN',
                                    'es_principal' => true,
                                    'activo'       => true,
                                ]);
                            }
                        }

                        // Validar cantidad - permitir 0, pero rechazar null o negativo
                        $cantidad = $datosFila['cantidad'] ?? 0;
                        if ($cantidad < 0) {
                            // Saltar productos con cantidad negativa (no válida)
                            $cambios[] = [
                                'fila'            => $index + 2,
                                'producto_id'     => $producto->id,
                                'producto_nombre' => $this->limpiarUTF8($producto->nombre),
                                'accion'          => 'saltado',
                                'motivo'          => 'Cantidad negativa (no válida)',
                            ];
                            continue;
                        }
                        // Asignar la cantidad validada (0 si es null/vacía)
                        $datosFila['cantidad'] = $cantidad;

                        // Crear/actualizar stock en almacén seleccionado
                        $stockAnterior = 0;
                        $stock         = StockProducto::where('producto_id', $producto->id)
                            ->where('almacen_id', $almacenId)
                            ->where('lote', $datosFila['lote'] ?? null)
                            ->first();

                        // Obtener acción de stock (default: sumar)
                        $accionStock = $datosFila['accion_stock'] ?? 'sumar';

                        if ($stock) {
                            $stockAnterior = $stock->cantidad;

                            if ($accionStock === 'reemplazar') {
                                // Validar que no hay reservas mayores a la nueva cantidad
                                if ($stock->cantidad_reservada > 0 && $datosFila['cantidad'] < $stock->cantidad_reservada) {
                                    throw new \Exception(
                                        "No se puede reemplazar el stock del producto '{$producto->nombre}' " .
                                        "porque tiene {$stock->cantidad_reservada} unidades reservadas " .
                                        "y el nuevo stock ({$datosFila['cantidad']}) es menor."
                                    );
                                }
                                $stock->cantidad = $datosFila['cantidad'];
                            } else {
                                // Sumar cantidad al stock existente (comportamiento por defecto)
                                $stock->cantidad += $datosFila['cantidad'];
                            }

                            $stock->cantidad_disponible = $stock->cantidad - ($stock->cantidad_reservada ?? 0);
                            // Actualizar fecha de vencimiento si se proporciona
                            if (! empty($datosFila['fecha_vencimiento'])) {
                                $stock->fecha_vencimiento = $this->parsearFechaVencimiento($datosFila['fecha_vencimiento']);
                            }
                            $stock->fecha_actualizacion = now();
                            $stock->save();
                        } else {
                            // Crear nuevo registro de stock
                            $stock = StockProducto::create([
                                'producto_id'         => $producto->id,
                                'almacen_id'          => $almacenId,
                                'cantidad'            => $datosFila['cantidad'],
                                'cantidad_reservada'  => 0,
                                'cantidad_disponible' => $datosFila['cantidad'],
                                'lote'                => $datosFila['lote'] ?? null,
                                'fecha_vencimiento'   => $this->parsearFechaVencimiento($datosFila['fecha_vencimiento'] ?? null),
                            ]);
                            $stockAnterior = 0;
                        }

                        // Validar que el stock tenga ID antes de crear movimiento
                        if (! $stock || ! $stock->id) {
                            throw new \Exception("Error al guardar stock del producto '{$producto->nombre}': No se generó el ID del registro");
                        }

                        // Crear movimiento de inventario
                        $observacionAccion = $accionStock === 'reemplazar'
                            ? " (Reemplazo: {$stockAnterior} → {$stock->cantidad})"
                            : " (Suma: {$stockAnterior} + {$datosFila['cantidad']} = {$stock->cantidad})";

                        MovimientoInventario::create([
                            'stock_producto_id'  => $stock->id,
                            'cantidad_anterior'  => $stockAnterior,
                            'cantidad'           => $accionStock === 'reemplazar'
                                ? ($stock->cantidad - $stockAnterior)
                                : $datosFila['cantidad'],
                            'cantidad_posterior' => $stock->cantidad,
                            'fecha'              => now(),
                            'observacion'        => "Carga masiva: {$validated['nombre_archivo']}" . $observacionAccion,
                            'tipo'                      => 'ENTRADA_AJUSTE',
                            'user_id'                   => Auth::id(),
                            'tipo_ajuste_inventario_id' => $tipoAjuste->id,
                            'referencia_tipo'           => 'CARGA_CSV_PRODUCTOS',
                            'referencia_id'             => $cargo->id,
                        ]);

                        // Registrar cambio
                        $cambios[] = [
                            'fila'            => $index + 2, // +2 porque fila 1 es encabezado
                            'producto_id'     => $producto->id,
                            'producto_nombre' => $this->limpiarUTF8($producto->nombre),
                            'accion'          => $esNuevo ? 'creado' : 'actualizado',
                            'stock_anterior'  => $stockAnterior,
                            'stock_nuevo'     => $stock->cantidad,
                        ];

                        $cantidadValidas++;
                        // Confirmar savepoint si todo va bien
                        DB::statement("RELEASE SAVEPOINT {$savepointName}");
                    } catch (\Exception $e) {
                        // Rollback al savepoint en caso de error
                        DB::statement("ROLLBACK TO SAVEPOINT {$savepointName}");

                        $errores[] = [
                            'fila'    => $index + 2,
                            'mensaje' => $this->limpiarUTF8("Error procesando fila: {$e->getMessage()}"),
                        ];
                        Log::error("Error procesando producto en carga CSV: {$e->getMessage()}", [
                            'cargo_id' => $cargo->id,
                            'fila'     => $index + 2,
                            'datos'    => $datosFila,
                        ]);
                    }
                }

                // Actualizar cargo con resultados
                $cargo->update([
                    'cantidad_validas' => $cantidadValidas,
                    'cantidad_errores' => count($errores),
                    'estado'           => 'procesado',
                    'cambios_json'     => $cambios,
                    'errores_json'     => $errores,
                ]);

                DB::commit();

                // ⚡ Limpiar flag de carga masiva
                unset($GLOBALS['cargando_masiva']);

                // Separar cambios procesados y saltados
                $cambiosProcesados = array_filter($cambios, function ($c) {
                    return $c['accion'] !== 'saltado';
                });
                $cambiosSaltados = array_filter($cambios, function ($c) {
                    return $c['accion'] === 'saltado';
                });

                $cantidadSaltadas = count($cambiosSaltados);

                // Construir resumen
                $resumen = [
                    'cantidad_total'      => count($validated['productos']),
                    'cantidad_procesados' => $cantidadValidas,
                    'cantidad_saltadas'   => $cantidadSaltadas,
                    'cantidad_errores'    => count($errores),
                ];

                return ApiResponse::success([
                    'cargo_id'         => $cargo->id,
                    'resumen'          => $resumen,
                    'errores'          => $errores,
                    'cambios_detalle'  => array_values($cambiosProcesados),
                    'saltados_detalle' => array_values($cambiosSaltados), // ✅ NUEVO: Detalle de saltados
                    'mensajes'         => [
                        'exitoso' => "✅ {$cantidadValidas} productos creados/actualizados",
                        'saltado'          => "⏭️ {$cantidadSaltadas} productos saltados",
                        'errores' => count($errores) > 0 ? "❌ " . count($errores) . " productos con error" : "✅ Sin errores",
                    ],
                    'mensaje' => "Carga completada: {$cantidadValidas} procesados, {$cantidadSaltadas} saltados" . (count($errores) > 0 ? ", " . count($errores) . " errores" : ""),
                ]);
            } catch (\Exception $e) {
                DB::rollBack();

                // ⚡ Limpiar flag de carga masiva en caso de error
                unset($GLOBALS['cargando_masiva']);
                Log::error("Error en importación de productos: {$e->getMessage()}", [
                    'cargo_id' => $cargo->id,
                    'trace'    => $e->getTraceAsString(),
                ]);

                $cargo->update([
                    'estado'       => 'cancelado',
                    'errores_json' => [['mensaje' => "Error crítico: {$e->getMessage()}"]],
                ]);

                return ApiResponse::error(
                    "Error procesando carga masiva: {$e->getMessage()}",
                    500
                );
            }
        } catch (\Illuminate\Validation\ValidationException $e) {
            return ApiResponse::error('Validación fallida', 422, $e->errors());
        } catch (\Exception $e) {
            Log::error("Error en importarProductosMasivos: {$e->getMessage()}");
            return ApiResponse::error("Error inesperado: {$e->getMessage()}", 500);
        }
    }

    /**
     * Validar productos CSV - Detectar existentes + Stock
     */
    public function validarProductosCSV(Request $request): JsonResponse
    {
        try {
            $validated = $request->validate([
                'productos'                  => 'required|array',
                'productos.*.nombre'         => 'required|string',
                'productos.*.codigo_barra'   => 'nullable|string',
                'productos.*.cantidad'       => 'required|numeric|min:0',
                'productos.*.almacen_id'     => 'nullable|integer',
                'productos.*.almacen_nombre' => 'nullable|string',
                'productos.*.lote'           => 'nullable|string',
            ]);

            $resultados = [];

            foreach ($validated['productos'] as $index => $datosFila) {
                // 1. Detectar producto existente (mismo criterio que importación)
                $producto          = null;
                $criterioDeteccion = null;

                // Buscar por código de barra primero
                if (! empty($datosFila['codigo_barra'])) {
                    $producto = Producto::whereHas('codigosBarra', function ($q) use ($datosFila) {
                        $q->where('codigo', $datosFila['codigo_barra'])->where('activo', true);
                    })->first();
                    if ($producto) {
                        $criterioDeteccion = 'codigo_barra';
                    }
                }

                // Buscar por nombre si no encontró por código
                if (! $producto && ! empty($datosFila['nombre'])) {
                    $nombreNormalizado = $this->normalizarTexto($datosFila['nombre']);
                    $producto          = Producto::whereRaw('LOWER(nombre) = ?', [$nombreNormalizado])->first();
                    if ($producto) {
                        $criterioDeteccion = 'nombre';
                    }
                }

                $resultado = [
                    'index'  => $index,
                    'existe' => (bool) $producto,
                ];

                if ($producto) {
                    // 2. Calcular stock total en todos los almacenes
                    $stockTotal = $producto->stock()->sum('cantidad');

                    // 3. Calcular stock en el almacén específico (si aplica)
                    $almacenId      = $this->resolverAlmacenIdValidacion($datosFila);
                    $stockEnAlmacen = 0;

                    if ($almacenId) {
                        $stockEnAlmacen = $producto->stock()
                            ->where('almacen_id', $almacenId)
                            ->sum('cantidad');
                    }

                    // 4. Detalles por almacén
                    $detallesPorAlmacen = $producto->stock()
                        ->with('almacen:id,nombre')
                        ->get()
                        ->groupBy('almacen_id')
                        ->map(function ($stocks) {
                            return [
                                'almacen'  => $stocks->first()->almacen?->nombre ?? 'Almacén Desconocido',
                                'cantidad' => (int) $stocks->sum('cantidad'),
                                'lotes'    => $stocks->count(),
                            ];
                        })
                        ->values();

                    $resultado['producto_existente'] = [
                        'id'                    => $producto->id,
                        'nombre'                => $producto->nombre,
                        'sku'                   => $producto->sku,
                        'criterio_deteccion'    => $criterioDeteccion,
                        'stock_total'           => (int) $stockTotal,
                        'stock_almacen_destino' => (int) $stockEnAlmacen,
                        'detalles_por_almacen'  => $detallesPorAlmacen->toArray(),
                        // Valores para preview
                        'preview_suma'          => (int) ($stockTotal + $datosFila['cantidad']),
                        'preview_reemplazo'     => (int) $datosFila['cantidad'],
                    ];
                }

                $resultados[] = $resultado;
            }

            return response()->json([
                'success'    => true,
                'resultados' => $resultados,
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    /**
     * Resolver ID del almacén para validación
     */
    private function resolverAlmacenIdValidacion(array $datosFila): ?int
    {
        if (! empty($datosFila['almacen_id'])) {
            return (int) $datosFila['almacen_id'];
        }

        if (! empty($datosFila['almacen_nombre'])) {
            $almacen = Almacen::porEmpresa()->where('nombre', $datosFila['almacen_nombre'])->first();
            return $almacen?->id;
        }

        return config('inventario.almacen_principal_id', 1);
    }

    /**
     * Listar cargas masivas con historial
     */
    public function listarCargasMasivas(Request $request): JsonResponse
    {
        try {
            $estado    = $request->string('estado')->toString();
            $pagina    = $request->integer('page', 1);
            $porPagina = $request->integer('per_page', 15);

            $query = CargoCSVProducto::with(['usuario', 'usuarioReversion'])
                ->orderByDesc('created_at');

            if (! empty($estado) && in_array($estado, ['pendiente', 'procesado', 'cancelado', 'revertido'])) {
                $query->where('estado', $estado);
            }

            $cargas = $query->paginate($porPagina, ['*'], 'page', $pagina);

            return ApiResponse::success($cargas);
        } catch (\Exception $e) {
            Log::error("Error listando cargas masivas: {$e->getMessage()}");
            return ApiResponse::error("Error listando cargas: {$e->getMessage()}", 500);
        }
    }

    /**
     * Ver detalle de una carga masiva
     */
    public function verCargaMasiva(CargoCSVProducto $cargo): JsonResponse
    {
        try {
            $cargo->load(['usuario', 'usuarioReversion']);

            return ApiResponse::success($cargo);
        } catch (\Exception $e) {
            Log::error("Error viendo carga masiva: {$e->getMessage()}");
            return ApiResponse::error("Error obteniendo carga: {$e->getMessage()}", 500);
        }
    }

    /**
     * Revertir una carga masiva de productos
     */
    public function revertirCargaMasiva(Request $request, CargoCSVProducto $cargo): JsonResponse
    {
        try {
            // Validar que pueda revertirse
            if (! $cargo->puedeRevertir()) {
                $razon = $cargo->obtenerRazonNoRevertible();
                return ApiResponse::error($razon ?? 'No se puede revertir esta carga', 422);
            }

            $motivo = $request->string('motivo', 'Sin motivo especificado')->toString();

            DB::beginTransaction();

            try {
                $productosAfectados = $cargo->obtenerProductosAfectados();

                foreach ($productosAfectados as $cambio) {
                    $producto = Producto::find($cambio['id']);
                    if (! $producto) {
                        continue;
                    }

                    if ($cambio['accion'] === 'creado') {
                        // Eliminar movimientos de inventario
                        MovimientoInventario::where('referencia_tipo', 'CARGA_CSV_PRODUCTOS')
                            ->where('referencia_id', $cargo->id)
                            ->delete();

                        // Eliminar stock
                        StockProducto::where('producto_id', $producto->id)->delete();

                        // Eliminar precios
                        PrecioProducto::where('producto_id', $producto->id)->delete();

                        // Eliminar códigos de barra
                        CodigoBarra::where('producto_id', $producto->id)->delete();

                        // Eliminar producto
                        $producto->delete();
                    } else if ($cambio['accion'] === 'actualizado') {
                        // Revertir stock a valor anterior
                        $movimientos = MovimientoInventario::where('referencia_tipo', 'CARGA_CSV_PRODUCTOS')
                            ->where('referencia_id', $cargo->id)
                            ->get();

                        foreach ($movimientos as $movimiento) {
                            $stock = StockProducto::find($movimiento->stock_producto_id);
                            if ($stock) {
                                $stock->cantidad            = $cambio['stock_anterior'];
                                $stock->cantidad_disponible = $cambio['stock_anterior'] - ($stock->cantidad_reservada ?? 0);
                                $stock->save();
                            }
                            $movimiento->delete();
                        }
                    }
                }

                // Marcar como revertida
                $cargo->marcarComoRevertida(Auth::user(), $motivo);

                DB::commit();

                return ApiResponse::success([
                    'mensaje'             => 'Carga revertida exitosamente',
                    'cargo_id'            => $cargo->id,
                    'productos_afectados' => count($productosAfectados),
                ]);
            } catch (\Exception $e) {
                DB::rollBack();
                throw $e;
            }
        } catch (\Exception $e) {
            Log::error("Error revirtiendo carga masiva: {$e->getMessage()}");
            return ApiResponse::error("Error revirtiendo carga: {$e->getMessage()}", 500);
        }
    }

    /**
     * Métodos helper privados
     */

    /**
     * Normalizar texto para búsqueda (eliminar acentos)
     */
    private function normalizarTexto(string $texto): string
    {
        return strtolower(trim(
            (string) preg_replace('~&([a-z]{1,2})(?:acute|cedil|circ|grave|lig|orn|ring|slash|th|tilde|uml);~i', '$1',
                htmlentities($texto, ENT_QUOTES, 'UTF-8'))
        ));
    }

    /**
     * Buscar o crear proveedor por nombre
     */
    private function buscarOCrearProveedor(string $nombre): Proveedor
    {
        $nombreNormalizado = $this->normalizarTexto($nombre);

        $proveedor = Proveedor::whereRaw('LOWER(nombre) = ?', [$nombreNormalizado])->first();

        if (! $proveedor) {
            $proveedor = Proveedor::create([
                'nombre'         => $nombre,
                'activo'         => true,
                'fecha_registro' => now(),
            ]);
        }

        return $proveedor;
    }

    /**
     * Buscar o crear unidad de medida (inteligencia: ID, código, nombre)
     */
    private function buscarOCrearUnidadMedida(string $valor): ?UnidadMedida
    {
        if (empty($valor)) {
            return null;
        }

        $valorNormalizado = $this->normalizarTexto($valor);

        // Intentar buscar por ID si es numérico
        if (is_numeric($valor)) {
            $unidad = UnidadMedida::find((int) $valor);
            if ($unidad && $unidad->activo) {
                return $unidad;
            }
        }

        // Buscar por nombre (comparación normalizada para evitar duplicados con acentos)
        $unidades = UnidadMedida::where('activo', true)->get();
        foreach ($unidades as $unidad) {
            if ($this->normalizarTexto($unidad->nombre) === $valorNormalizado ||
                $this->normalizarTexto($unidad->codigo) === $valorNormalizado) {
                return $unidad;
            }
        }

        // ⚡ Crear nueva unidad de medida con código UTF-8 seguro
        // Usar mb_substr para respetar caracteres multi-byte
        $codigo = strtoupper(mb_substr($this->limpiarUTF8($valor) ?? $valor, 0, 3));

        // Verificar que el código no exista (evitar violación de unique)
        $codigoExiste = UnidadMedida::where('codigo', $codigo)->exists();
        if ($codigoExiste) {
            // Si el código existe, buscar la unidad existente
            return UnidadMedida::where('codigo', $codigo)->first();
        }

        $unidad = UnidadMedida::create([
            'codigo' => $codigo,
            'nombre' => $valor,
            'activo' => true,
        ]);

        return $unidad;
    }

    /**
     * Buscar o crear categoría (inteligencia: ID, nombre)
     */
    private function buscarOCrearCategoria(string $valor): ?Categoria
    {
        if (empty($valor)) {
            return null;
        }

        $valorNormalizado = $this->normalizarTexto($valor);

        // Intentar buscar por ID si es numérico
        if (is_numeric($valor)) {
            $categoria = Categoria::find((int) $valor);
            if ($categoria && $categoria->activo) {
                return $categoria;
            }
        }

        // Buscar por nombre (comparación normalizada para evitar duplicados con acentos)
        $categorias = Categoria::where('activo', true)->get();
        foreach ($categorias as $categoria) {
            if ($this->normalizarTexto($categoria->nombre) === $valorNormalizado) {
                return $categoria;
            }
        }

        // Crear nueva categoría
        $categoria = Categoria::create([
            'nombre' => $valor,
            'activo' => true,
        ]);

        return $categoria;
    }

    /**
     * Buscar o crear marca (inteligencia: ID, nombre)
     */
    private function buscarOCrearMarca(string $valor): ?Marca
    {
        if (empty($valor)) {
            return null;
        }

        $valorNormalizado = $this->normalizarTexto($valor);

        // Intentar buscar por ID si es numérico
        if (is_numeric($valor)) {
            $marca = Marca::find((int) $valor);
            if ($marca && $marca->activo) {
                return $marca;
            }
        }

        // Buscar por nombre (comparación normalizada para evitar duplicados con acentos)
        $marcas = Marca::where('activo', true)->get();
        foreach ($marcas as $marca) {
            if ($this->normalizarTexto($marca->nombre) === $valorNormalizado) {
                return $marca;
            }
        }

        // Crear nueva marca
        $marca = Marca::create([
            'nombre' => $valor,
            'activo' => true,
        ]);

        return $marca;
    }

    /**
     * Buscar almacén (inteligencia: ID, nombre) - NO CREA
     */
    private function buscarAlmacen(string $valor): ?Almacen
    {
        if (empty($valor)) {
            return null;
        }

        $valorNormalizado = $this->normalizarTexto($valor);

        // Intentar buscar por ID si es numérico
        if (is_numeric($valor)) {
            $almacen = Almacen::porEmpresa()->where('id', (int) $valor)
                ->where('activo', true)
                ->first();
            if ($almacen) {
                return $almacen;
            }
        }

        // Buscar por nombre (case-insensitive)
        $almacen = Almacen::porEmpresa()->whereRaw('LOWER(nombre) = ?', [$valorNormalizado])
            ->where('activo', true)
            ->first();

        return $almacen;
    }

    /**
     * Crear precios para un producto
     */
    private function crearPreciosProducto(Producto $producto, array $datosFila): void
    {
        // Precio de costo (tipo_precio id=1)
        if (! empty($datosFila['precio_costo'])) {
            PrecioProducto::create([
                'producto_id'    => $producto->id,
                'tipo_precio_id' => 1, // COSTO
                'nombre'         => 'Precio de Costo',
                'precio'         => (float) $datosFila['precio_costo'],
                'es_precio_base' => true,
                'activo'         => true,
                'fecha_inicio'   => now()->toDateString(),
            ]);
        }

        // Precio de venta (tipo_precio id=2)
        if (! empty($datosFila['precio_venta'])) {
            PrecioProducto::create([
                'producto_id'    => $producto->id,
                'tipo_precio_id' => 2, // VENTA
                'nombre'         => 'Precio de Venta',
                'precio'         => (float) $datosFila['precio_venta'],
                'es_precio_base' => false,
                'activo'         => true,
                'fecha_inicio'   => now()->toDateString(),
            ]);
        }
    }

    /**
     * Actualizar precios de un producto existente
     */
    private function actualizarPreciosProducto(Producto $producto, array $datosFila): void
    {
        // Actualizar/crear precio de costo
        if (! empty($datosFila['precio_costo'])) {
            $precioCosto = PrecioProducto::where('producto_id', $producto->id)
                ->where('tipo_precio_id', 1)
                ->first();

            if ($precioCosto) {
                $precioCosto->update(['precio' => (float) $datosFila['precio_costo']]);
            } else {
                PrecioProducto::create([
                    'producto_id'    => $producto->id,
                    'tipo_precio_id' => 1,
                    'nombre'         => 'Precio de Costo',
                    'precio'         => (float) $datosFila['precio_costo'],
                    'es_precio_base' => true,
                    'activo'         => true,
                    'fecha_inicio'   => now()->toDateString(),
                ]);
            }
        }

        // Actualizar/crear precio de venta
        if (! empty($datosFila['precio_venta'])) {
            $precioVenta = PrecioProducto::where('producto_id', $producto->id)
                ->where('tipo_precio_id', 2)
                ->first();

            if ($precioVenta) {
                $precioVenta->update(['precio' => (float) $datosFila['precio_venta']]);
            } else {
                PrecioProducto::create([
                    'producto_id'    => $producto->id,
                    'tipo_precio_id' => 2,
                    'nombre'         => 'Precio de Venta',
                    'precio'         => (float) $datosFila['precio_venta'],
                    'es_precio_base' => false,
                    'activo'         => true,
                    'fecha_inicio'   => now()->toDateString(),
                ]);
            }
        }
    }

    /**
     * Parsear fecha de vencimiento con soporte a formato MM/YYYY (farmacéutico)
     *
     * Soporta múltiples formatos:
     * - DD/MM/YYYY o DD-MM-YYYY (fecha completa)
     * - YYYY-MM-DD (ISO)
     * - MM/YYYY o MM-YYYY (farmacéutico - convierte a último día del mes)
     * - M/YYYY o M-YYYY (mes sin padding)
     *
     * Para formatos de mes/año (ej: 05-2027), convierte al último día del mes
     * porque es cuando el medicamento realmente expira
     */
    private function parsearFechaVencimiento(?string $fechaStr): ?string
    {
        if (empty($fechaStr)) {
            return null;
        }

        $fechaStr = trim($fechaStr);

        // Formato 1: DD/MM/YYYY o DD-MM-YYYY (fecha completa)
        if (preg_match('/^(\d{1,2})([\/-])(\d{1,2})\2(\d{4})$/', $fechaStr, $matches)) {
            [$_, $dia, , $mes, $año] = $matches;
            return sprintf('%s-%s-%s', $año, str_pad($mes, 2, '0', STR_PAD_LEFT), str_pad($dia, 2, '0', STR_PAD_LEFT));
        }

        // Formato 2: YYYY-MM-DD (ISO, retornar tal cual)
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaStr)) {
            return $fechaStr;
        }

        // Formato 3: MM/YYYY o MM-YYYY o M/YYYY o M-YYYY (mes/año farmacéutico)
        // Convertir al ÚLTIMO día del mes
        if (preg_match('/^(\d{1,2})([\/-])(\d{4})$/', $fechaStr, $matches)) {
            [$_, $mes, , $año] = $matches;
            $mesNum             = intval($mes);
            $añoNum            = intval($año);

            // Calcular último día del mes
            // Usar día 0 del siguiente mes para obtener el último día del mes actual
            $ultimoDia = (int) date('d', mktime(0, 0, 0, $mesNum + 1, 0, $añoNum));

            return sprintf(
                '%s-%s-%s',
                $año,
                str_pad($mes, 2, '0', STR_PAD_LEFT),
                str_pad($ultimoDia, 2, '0', STR_PAD_LEFT)
            );
        }

        // Si no coincide con ningún formato válido, retornar null
        return null;
    }

    /**
     * Obtener la empresa del contexto actual
     *
     * Prioridad de obtención:
     * 1. Parámetro empresa_id en request
     * 2. Usuario autenticado (si existe)
     * 3. Empresa principal del sistema
     * 4. null si no hay empresa disponible
     *
     * @param Request $request
     * @return Empresa|null
     */
    private function obtenerEmpresa(Request $request): ?Empresa
    {
        $user = Auth::user();

        // ✅ CRÍTICO: Usar empresa_id del usuario autenticado PRIMERO
        if ($user && $user->empresa_id) {
            return Empresa::find($user->empresa_id);
        }

        // 2. Si el usuario no tiene empresa asignada, usar empresa principal
        if ($user) {
            return Empresa::principal();
        }

        // 3. Sin usuario autenticado, retornar empresa principal como fallback
        return Empresa::principal();
    }

    /**
     * Limpia y valida caracteres UTF-8 en una cadena
     * Evita errores de "Malformed UTF-8 characters" durante serialización JSON
     *
     * @param string|null $valor Valor a limpiar
     * @return string|null Valor limpio o null si estaba vacío
     */
    private function limpiarUTF8(?string $valor): ?string
    {
        if (empty($valor)) {
            return null;
        }

        // Verificar si ya es UTF-8 válido
        if (mb_check_encoding($valor, 'UTF-8')) {
            return $valor;
        }

        // Si no es UTF-8 válido, intentar convertir desde latin1 (encoding más común)
        $convertido = iconv('ISO-8859-1', 'UTF-8//IGNORE', $valor);
        if ($convertido !== false) {
            return $convertido;
        }

        // Fallback: eliminar caracteres inválidos
        return mb_convert_encoding($valor, 'UTF-8', 'UTF-8');
    }

    /**
     * Obtener productos paginados para carga de inventario inicial
     */
    public function getPaginados(Request $request): JsonResponse
    {
        $perPage = $request->get('per_page', 30);
        $page    = $request->get('page', 1);
        $search  = $request->get('search', '');
        $barcode = $request->get('barcode', null);

        // Nuevos filtros
        $proveedorId  = $request->get('proveedor_id');
        $marcaId      = $request->get('marca_id');
        $categoriaId  = $request->get('categoria_id');
        $stockStatus  = $request->get('stock_status');  // 'bajo', 'alto', 'sin_stock'
        $precioStatus = $request->get('precio_status'); // 'con_precio', 'sin_precio'

        $query = Producto::where('activo', true)
            ->with(['categoria:id,nombre', 'marca:id,nombre', 'proveedor:id,nombre', 'unidad:id,codigo,nombre', 'stocks']);

        // Búsqueda por código de barras si se proporciona
        if ($barcode) {
            $query->orWhereHas('codigosBarra', function ($q) use ($barcode) {
                $q->where('codigo', 'like', "%{$barcode}%");
            });
        }

        // Búsqueda por nombre, SKU o código
        if (! empty($search)) {
            $query->where(function ($q) use ($search) {
                $q->where('nombre', 'like', "%{$search}%")
                    ->orWhere('sku', 'like', "%{$search}%")
                    ->orWhereHas('codigosBarra', function ($subQ) use ($search) {
                        $subQ->where('codigo', 'like', "%{$search}%");
                    });
            });
        }

        // Filtro por proveedor
        if ($proveedorId) {
            $query->where('proveedor_id', $proveedorId);
        }

        // Filtro por marca
        if ($marcaId) {
            $query->where('marca_id', $marcaId);
        }

        // Filtro por categoría
        if ($categoriaId) {
            $query->where('categoria_id', $categoriaId);
        }

        // Filtro por precio
        if ($precioStatus === 'sin_precio') {
            $query->whereNull('precio_venta');
        } elseif ($precioStatus === 'con_precio') {
            $query->whereNotNull('precio_venta');
        }

        // Paginar primero
        $productos = $query
            ->select('id', 'nombre', 'sku', 'categoria_id', 'marca_id', 'proveedor_id', 'unidad_medida_id', 'stock_minimo', 'precio_venta')
            ->orderBy('nombre')
            ->paginate($perPage, ['*'], 'page', $page);

        // Filtro por estado de stock (post-paginación, en memory)
        if ($stockStatus) {
            $items = $productos->items();
            $items = array_filter($items, function ($producto) use ($stockStatus) {
                $stockTotal  = $producto->stocks?->sum('cantidad') ?? 0;
                $stockMinimo = $producto->stock_minimo ?? 0;

                switch ($stockStatus) {
                    case 'bajo':
                        return $stockTotal > 0 && $stockTotal <= $stockMinimo;
                    case 'sin_stock':
                        return $stockTotal <= 0;
                    case 'alto':
                        return $stockTotal > $stockMinimo;
                    default:
                        return true;
                }
            });
            $productos->setCollection(collect($items));
        }

        // Mapear resultados
        $items = $productos->items();
        $items = collect($items)->map(function ($producto) {
            // Calcular stock total
            $stockTotal = $producto->stocks?->sum('cantidad') ?? 0;

            return [
                'id'           => $producto->id,
                'nombre'       => $producto->nombre,
                'sku'          => $producto->sku,
                'categoria'    => $producto->categoria?->nombre,
                'marca'        => $producto->marca?->nombre,
                'proveedor'    => $producto->proveedor?->nombre,
                'unidad'       => $producto->unidad?->codigo,
                'stock_minimo' => $producto->stock_minimo,
                'stock_total'  => $stockTotal,
                'precio_venta' => $producto->precio_venta,
            ];
        })->toArray();

        return response()->json([
            'data'         => $items,
            'total'        => $productos->total(),
            'per_page'     => $productos->perPage(),
            'current_page' => $productos->currentPage(),
            'last_page'    => $productos->lastPage(),
            'from'         => $productos->firstItem(),
            'to'           => $productos->lastItem(),
        ]);
    }

    /**
     * Obtener datos para los filtros (proveedores, marcas, categorías)
     */
    public function getFiltrosData(): JsonResponse
    {
        return response()->json([
            'proveedores' => \App\Models\Proveedor::where('activo', true)
                ->select('id', 'nombre')
                ->orderBy('nombre')
                ->get(),
            'marcas'      => \App\Models\Marca::where('activo', true)
                ->select('id', 'nombre')
                ->orderBy('nombre')
                ->get(),
            'categorias'  => \App\Models\Categoria::where('activo', true)
                ->select('id', 'nombre')
                ->orderBy('nombre')
                ->get(),
        ]);
    }

    /**
     * Obtener stock disponible de un producto específico
     * GET /api/productos/{producto}/stock
     */
    public function obtenerStock(Producto $producto, Request $request): JsonResponse
    {
        $almacenId = $request->integer('almacen_id');

        $stock = ProductoStockService::obtenerStockProducto(
            $producto->id,
            $almacenId ?: null
        );

        return response()->json([
            'success'         => true,
            'producto_id'     => $producto->id,
            'producto_nombre' => $producto->nombre,
            'producto_sku'    => $producto->sku,
            'es_combo'        => (bool) $producto->es_combo,
            'es_fraccionado'  => (bool) $producto->es_fraccionado,
            ...$stock,
            'almacen_id'      => $almacenId ?: null,
        ]);
    }

    /**
     * Obtener stock disponible de múltiples productos
     * POST /api/productos/stock/multiples
     */
    public function obtenerStockMultiples(Request $request): JsonResponse
    {
        $productoIds = $request->input('producto_ids', []);
        $almacenId   = $request->integer('almacen_id');

        if (empty($productoIds)) {
            return response()->json([
                'success' => false,
                'message' => 'Se requieren IDs de productos',
            ], 400);
        }

        $stocks = ProductoStockService::obtenerStockMultiples(
            $productoIds,
            $almacenId ?: null
        );

        return response()->json([
            'success'    => true,
            'total'      => $stocks->count(),
            'stocks'     => $stocks,
            'almacen_id' => $almacenId ?: null,
        ]);
    }

    /**
     * ✅ NIVEL 2 (Fuse.js): Listar TODOS los productos para búsqueda local
     * Usado por el frontend para cargar el índice Fuse.js una sola vez
     * Retorna todos los productos sin filtro de búsqueda
     */
    public function listarApi(Request $request): JsonResponse
    {
        $limite    = min($request->integer('limite', 2000), 5000); // Max 5000
        $tipo      = $request->string('tipo', 'venta');            // 'venta' o 'compra'
        $clienteId = $request->integer('cliente_id', null);

        // Obtener almacén desde request o empresa del usuario
        if ($request->has('almacen_id')) {
            $almacenId = $request->integer('almacen_id');
        } else {
            $empresa   = $this->obtenerEmpresa($request);
            $almacenId = $empresa?->almacen_id_principal ?? config('inventario.almacen_principal_id', 1);
        }

        $userEmpresaId = auth()->user()?->empresa_id;
        $esFarmacia    = (bool) auth()->user()?->empresa?->es_farmacia;

        // 📤 LOG: Mostrar exactamente qué se recibió del frontend
        Log::info('📤 [listarApi] PARÁMETROS RECIBIDOS DEL FRONTEND', [
            'limite'      => $limite,
            'tipo'        => $tipo,
            'almacen_id'  => $almacenId,
            'cliente_id'  => $clienteId ?? 'sin especificar',
            'empresa_id'  => $userEmpresaId,
            'es_farmacia' => $esFarmacia,
            'usuario'     => auth()->user()?->name,
        ]);

        \Log::info('🔍 [listarApi] DEBUG REQUEST', $request->all());

        // ✅ Query base reutilizable
        $query = Producto::query()
            ->select([
                'id', 'nombre', 'codigo_barras', 'sku', 'categoria_id', 'marca_id',
                'descripcion', 'peso', 'unidad_medida_id', 'proveedor_id',
                'stock_minimo', 'stock_maximo', 'limite_venta', 'activo', 'es_fraccionado', 'empresa_id', 'es_combo',
                'principio_activo', 'uso_de_medicacion', 'permite_venta_sin_stock',
            ])
            ->when($userEmpresaId, fn($q) => $q->where('empresa_id', $userEmpresaId))
            ->where('activo', true)
            // Empresa con "Vender sin stock": no se filtra por stock
            ->when($tipo === 'venta' && ! Producto::empresaVendeSinStock(), function ($q) use ($almacenId, $esFarmacia) {
                // ✅ Para ventas: productos con stock disponible
                // ✅ O productos de farmacia con permite_venta_sin_stock = true (servicios sin stock)
                return $q->where(function ($subQ) use ($almacenId, $esFarmacia) {
                    // Opción 1: Productos con stock disponible
                    $subQ->whereHas('stock', function ($sq) use ($almacenId) {
                        $sq->where('almacen_id', $almacenId)->where('cantidad_disponible', '>', 0);
                    });

                    // Opción 2: Servicios de farmacia sin stock (permite_venta_sin_stock = true)
                    if ($esFarmacia) {
                        $subQ->orWhere('permite_venta_sin_stock', true);
                    }
                });
            })
            ->when($tipo === 'venta', function ($q) use ($clienteId) {
                // ✅ Filtrar por tipo_precio del cliente
                return $q->whereHas('precios', function ($pq) use ($clienteId) {
                    $tipoPrecioCode = ($clienteId == 32) ? 'LICORERIA' : 'VENTA';
                    $pq->where('activo', true)->whereHas('tipoPrecio', function ($tq) use ($tipoPrecioCode) {
                        $tq->where('codigo', $tipoPrecioCode);
                    });
                });
            })
            ->limit($limite)
            ->get();

        // 📥 LOG: Mostrar resultados obtenidos
        $permiteSinStock = $query->filter(fn($p) => $p->permite_venta_sin_stock)->count();
        Log::info('📥 [listarApi] RESULTADOS DE LA BÚSQUEDA', [
            'total_productos'             => $query->count(),
            'con_permite_venta_sin_stock' => $permiteSinStock,
            'sin_stock_pero_permitidos'   => $query->filter(fn($p) => $p->permite_venta_sin_stock)->count(),
            'primeros_5'                  => $query->take(5)->map(fn($p) => [
                'id'                      => $p->id,
                'nombre'                  => $p->nombre,
                'permite_venta_sin_stock' => $p->permite_venta_sin_stock,
                'activo'                  => $p->activo,
            ])->toArray(),
        ]);

        // ✅ Mapear productos con todas las relaciones
        return $this->mapearProductos($query, $almacenId, $tipo, $clienteId);
    }

    /**
     * GET /api/productos/sin-restriccion
     * Obtener todos los productos SIN restricción de stock
     * Usado en: Formularios como Prestables
     * ✅ NO filtra por stock disponible
     * ✅ Devuelve activos e inactivos
     */
    public function obtenerTodosSinRestriccion(Request $request): JsonResponse
    {
        try {
            $q       = $request->string('q', '');
            $perPage = $request->integer('per_page', 1000);

            $query = Producto::with([
                'categoria:id,nombre',
                'marca:id,nombre',
                'unidad:id,nombre',
            ]);

            // Búsqueda por nombre, SKU o descripción
            if ($q) {
                $query->where(function ($subQuery) use ($q) {
                    $subQuery->whereRaw('LOWER(nombre) LIKE ?', ['%' . strtolower($q) . '%'])
                        ->orWhereRaw('LOWER(sku) LIKE ?', ['%' . strtolower($q) . '%'])
                        ->orWhereRaw('LOWER(descripcion) LIKE ?', ['%' . strtolower($q) . '%']);
                });
            }

            $productos = $query
                ->orderBy('nombre')
                ->paginate($perPage)
                ->through(function ($producto) {
                    return [
                        'id'          => $producto->id,
                        'nombre'      => $producto->nombre,
                        'sku'         => $producto->sku,
                        'codigo'      => $producto->codigo,
                        'descripcion' => $producto->descripcion,
                        'categoria'   => $producto->categoria,
                        'marca'       => $producto->marca,
                        'unidad'      => $producto->unidad,
                        'activo'      => $producto->activo,
                    ];
                });

            return response()->json([
                'success' => true,
                'data'    => $productos,
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * ✅ NUEVO: Buscar productos de comidas (permite venta sin stock)
     *
     * GET /api/productos-comidas/buscar?q=helado
     *
     * Carga TODOS los productos que:
     * 1. Tengan stock disponible EN almacén actual
     * 2. O tengan permite_venta_sin_stock = true
     *
     * Especialmente diseñado para:
     * - Ventas de comidas/helados (resort)
     * - Productos que pueden venderse sin inventario
     */
    public function buscarProductosComidas(Request $request): JsonResponse
    {
        $q                = $request->string('q');
        $limite           = $request->integer('limite', 20);
        $tipoBusqueda     = $request->string('tipo_busqueda', 'parcial');
        $clienteId        = $request->integer('cliente_id', null);

        // Obtener almacén del usuario
        $empresa   = $this->obtenerEmpresa($request);
        $almacenId = $empresa?->almacen_id_principal ?? config('inventario.almacen_principal_id', 1);

        if (!$q || strlen($q) < 2) {
            return ApiResponse::success([]);
        }

        Log::info('🍦 [ProductoController::buscarProductosComidas] Buscando productos de comidas', [
            'q'              => $q,
            'tipo_busqueda'  => $tipoBusqueda,
            'almacen_id'     => $almacenId,
            'cliente_id'     => $clienteId,
            'limite'         => $limite,
        ]);

        $searchLower   = strtolower($q);
        $userEmpresaId = auth()->user()?->empresa_id;
        $esExacta      = $tipoBusqueda === 'exacta';

        // ✅ CLAVE: Siempre permitir productos sin stock para comidas
        $permitirProductosSinStock = true;

        // Función auxiliar para construir query
        $construirQueryBase = function ($query) use ($userEmpresaId, $almacenId, $permitirProductosSinStock) {
            return $query
                ->select([
                    'id', 'nombre', 'codigo_barras', 'sku', 'categoria_id', 'marca_id',
                    'descripcion', 'peso', 'unidad_medida_id', 'proveedor_id',
                    'stock_minimo', 'stock_maximo', 'limite_venta', 'activo', 'es_fraccionado',
                    'empresa_id', 'es_combo', 'permite_venta_sin_stock', 'es_producto_comida'
                ])
                ->when($userEmpresaId, fn($q) => $q->where('empresa_id', $userEmpresaId))
                ->where('activo', true)
                // ✅ Para comidas: NO filtrar por stock (permitir todos)
                ->when(!$permitirProductosSinStock, function ($q) use ($almacenId) {
                    return $q->where(function ($subQ) use ($almacenId) {
                        // Productos con stock disponible
                        $subQ->whereHas('stock', function ($sq) use ($almacenId) {
                            // ✅ CRÍTICO: Filtrar solo stock NO eliminado (soft delete)
                            $sq->where('almacen_id', $almacenId)
                               ->where('cantidad_disponible', '>', 0)
                               ->whereNull('deleted_at');
                        })
                        // O productos con permiso de venta sin stock
                            ->orWhere('permite_venta_sin_stock', true);
                    });
                });
        };

        // PRIORIDAD 1: Buscar por ID exacto
        if (is_numeric($q)) {
            $productoPorId = $construirQueryBase(Producto::query())
                ->where('id', $q)
                ->limit(1)
                ->get();

            if ($productoPorId && $productoPorId->count() > 0) {
                Log::info('✅ Producto comida encontrado por ID: ' . $q);
                return $this->mapearProductos($productoPorId, $almacenId, 'venta', $clienteId);
            }
        }

        // PRIORIDAD 2: Buscar por SKU exacto
        $queryProductoPorSku = Producto::query()
            ->select([
                'id', 'nombre', 'codigo_barras', 'sku', 'categoria_id', 'marca_id',
                'descripcion', 'peso', 'unidad_medida_id', 'proveedor_id',
                'stock_minimo', 'stock_maximo', 'limite_venta', 'activo', 'es_fraccionado',
                'empresa_id', 'es_combo', 'permite_venta_sin_stock', 'es_producto_comida'
            ])
            ->where('activo', true)
            ->when($userEmpresaId, fn($q) => $q->where('empresa_id', $userEmpresaId))
            ->whereRaw('LOWER(sku) = ?', [$searchLower]);

        $productoPorSku = $queryProductoPorSku->limit(1)->get();

        if ($productoPorSku && $productoPorSku->count() > 0) {
            Log::info('✅ Producto comida encontrado por SKU: ' . $q);
            return $this->mapearProductos($productoPorSku, $almacenId, 'venta', $clienteId);
        }

        // PRIORIDAD 3: Búsqueda normal por nombre, código, descripción
        $productos = $construirQueryBase(Producto::query())
            ->where(function ($query) use ($searchLower, $esExacta) {
                if ($esExacta) {
                    $query->where('codigo_barras', $searchLower)
                        ->orWhere('sku', $searchLower);
                } else {
                    // Búsqueda parcial: nombre, descripción, código_barras, sku
                    $query->whereRaw('LOWER(nombre) LIKE ?', ['%' . $searchLower . '%'])
                        ->orWhereRaw('LOWER(descripcion) LIKE ?', ['%' . $searchLower . '%'])
                        ->orWhereRaw('LOWER(codigo_barras) LIKE ?', ['%' . $searchLower . '%'])
                        ->orWhereRaw('LOWER(sku) LIKE ?', ['%' . $searchLower . '%']);
                }
            })
            ->limit($limite)
            ->get();

        Log::info('✅ [ProductoController::buscarProductosComidas] Búsqueda completada', [
            'q'       => $q,
            'resultados' => $productos->count(),
            'almacen_id' => $almacenId,
        ]);

        return $this->mapearProductos($productos, $almacenId, 'venta', $clienteId);
    }

    /**
     * Obtener todos los productos con cantidad total para actualizar stock
     *
     * GET /api/productos/para-actualizar-stock
     */
    public function obtenerProductosParaActualizarStock(Request $request): JsonResponse
    {
        try {
            $empresa          = auth()->user()->empresa;
            $almacenDefecto   = $empresa->almacen_id ?? 1;
            $almacenesEmpresa = Almacen::where('empresa_id', $empresa?->id)->pluck('nombre', 'id');
            if (! $almacenesEmpresa->has($almacenDefecto)) {
                $almacenesEmpresa[$almacenDefecto] = Almacen::find($almacenDefecto)?->nombre ?? 'Sin almacén';
            }

            $productos = Producto::query()
                ->select(['id', 'sku', 'nombre', 'categoria_id', 'activo', 'unidad_medida_id', 'es_fraccionado'])
                ->where('activo', true)
                // Filtros opcionales (app móvil). Sin ellos la web recibe el listado completo, como siempre.
                ->when($request->filled('ids'), fn($q) => $q->whereIn(
                    'id',
                    array_map('intval', explode(',', (string) $request->input('ids')))
                ))
                ->when($request->filled('search'), function ($q) use ($request) {
                    $termino = trim((string) $request->input('search'));
                    $q->where(function ($w) use ($termino) {
                        if (ctype_digit($termino)) {
                            $w->where('id', (int) $termino);
                        }
                        $w->orWhere('nombre', 'ILIKE', "%{$termino}%")
                            ->orWhere('sku', 'ILIKE', "%{$termino}%")
                            ->orWhereHas('codigosBarra', fn($c) => $c->where('codigo', 'ILIKE', "%{$termino}%"));
                    });
                })
                ->when($request->filled('limite'), fn($q) => $q->limit(min(100, max(1, (int) $request->input('limite')))))
                ->with([
                    'categoria:id,nombre',
                    'unidad:id,nombre,codigo',
                    // Stock de TODOS los almacenes (una fila por almacén en la pantalla)
                    'stock' => function ($query) {
                        $query->select('id', 'producto_id', 'almacen_id', 'sector_id', 'lote', 'fecha_vencimiento', 'cantidad', 'cantidad_disponible');
                    },
                    'stock.sector:id,nombre',
                    'conversiones' => function ($query) {
                        $query->where('activo', true)->select('id', 'producto_id', 'producto_destino_id', 'unidad_destino_id', 'factor_conversion');
                    },
                    'conversiones.unidadDestino:id,nombre,codigo',
                    'conversiones.productoDestino:id,nombre',
                    'codigosBarra' => function ($query) {
                        $query->where('activo', true)
                            ->orderByDesc('es_principal')
                            ->select('id', 'producto_id', 'codigo', 'es_principal');
                    },
                    'stockLimites.sector:id,nombre',
                    // Proveedores del producto (todos, no solo el principal) para filtrar la tabla
                    'productoProveedores:id,producto_id,proveedor_id,es_principal',
                    'productoProveedores.proveedor:id,nombre',
                ])
                ->orderBy('nombre')
                ->get()
                ->flatMap(function ($producto) use ($almacenesEmpresa, $almacenDefecto) {
                    $codigoBarraPrincipal = $producto->codigosBarra?->first()?->codigo;
                    $proveedores = $producto->productoProveedores
                        ->sortByDesc('es_principal')
                        ->map(fn ($pp) => ['id' => $pp->proveedor_id, 'nombre' => $pp->proveedor?->nombre ?? "Proveedor #{$pp->proveedor_id}"])
                        ->values()
                        ->toArray();
                    $conversiones = $producto->conversiones->map(function ($conv) {
                        return [
                            'id' => $conv->id,
                            'unidad_destino_id' => $conv->unidad_destino_id,
                            'unidad_destino_nombre' => $conv->unidadDestino?->nombre ?? 'UN',
                            'factor_conversion' => $conv->factor_conversion,
                            'producto_hijo_id' => $conv->producto_destino_id,
                            'producto_hijo_nombre' => $conv->productoDestino?->nombre,
                        ];
                    })->toArray();

                    // Almacenes donde el producto tiene registro (stock o límite), aunque esté en 0.
                    // Sin ningún registro: se muestra en el almacén por defecto para poder cargarle stock.
                    $almacenIds = $producto->stock->pluck('almacen_id')
                        ->merge($producto->stockLimites->pluck('almacen_id'))
                        ->filter(fn($id) => $almacenesEmpresa->has($id))
                        ->unique()
                        ->values();
                    if ($almacenIds->isEmpty()) {
                        $almacenIds = collect([$almacenDefecto]);
                    }

                    return $almacenIds->map(function ($almacenId) use ($producto, $almacenesEmpresa, $codigoBarraPrincipal, $conversiones, $proveedores) {
                        $stocks   = $producto->stock->where('almacen_id', $almacenId);
                        $sectores = $stocks->pluck('sector.nombre')
                            ->merge($producto->stockLimites->where('almacen_id', $almacenId)->pluck('sector.nombre'))
                            ->filter()
                            ->unique()
                            ->implode(', ');

                        return [
                            'id' => $producto->id,
                            'sku' => $producto->sku,
                            'codigo_barras' => $codigoBarraPrincipal,
                            'nombre' => $producto->nombre,
                            'es_fraccionado' => (bool) $producto->es_fraccionado,
                            'sector' => $sectores ?: 'Sin sector',
                            'almacen_id' => (int) $almacenId,
                            'almacen' => $almacenesEmpresa[$almacenId] ?? 'Sin almacén',
                            'cantidad_total' => (float) $stocks->sum('cantidad'),
                            'unidad_medida_id' => $producto->unidad_medida_id,
                            'unidad_nombre' => $producto->unidad?->nombre ?? 'UN',
                            'conversiones' => $conversiones,
                            'proveedores' => $proveedores, // el principal primero
                            // Registros de stock de este almacén (para transferir desde un lote/sector concreto)
                            'stocks' => $stocks->map(fn($s) => [
                                'id' => $s->id,
                                'sector_id' => $s->sector_id,
                                'sector' => $s->sector?->nombre,
                                'lote' => $s->lote,
                                'fecha_vencimiento' => $s->fecha_vencimiento ? \Illuminate\Support\Carbon::parse($s->fecha_vencimiento)->format('Y-m-d') : null,
                                'cantidad' => (float) $s->cantidad,
                                'cantidad_disponible' => (float) $s->cantidad_disponible,
                            ])->values()->toArray(),
                        ];
                    });
                })
                ->values();

            return response()->json([
                'success' => true,
                'data' => $productos,
                // Almacenes de la empresa (destinos posibles de una transferencia)
                'almacenes' => $almacenesEmpresa->map(fn($nombre, $id) => ['id' => (int) $id, 'nombre' => $nombre])->values(),
            ]);
        } catch (\Exception $e) {
            Log::error('❌ Error obtienendo productos para actualizar stock', [
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * GET /api/productos/sectores-disponibles
     * Obtiene los sectores disponibles con productos que tienen stock_limites
     */
    public function obtenerSectoresDisponibles(Request $request): JsonResponse
    {
        try {
            $empresaId = auth()->user()?->empresa_id;

            $sectores = Sector::query()
                ->whereHas('almacen', function ($query) use ($empresaId) {
                    $query->where('empresa_id', $empresaId);
                })
                ->whereHas('stockLimites.producto', function ($query) {
                    $query->where('activo', true);
                })
                ->select('id', 'nombre')
                ->orderBy('nombre')
                ->distinct()
                ->get()
                ->map(function ($sector) {
                    return ['id' => $sector->id, 'nombre' => $sector->nombre];
                });

            return response()->json([
                'success' => true,
                'data' => $sectores,
            ]);
        } catch (\Exception $e) {
            Log::error('❌ Error obteniendo sectores disponibles', [
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * GET /api/productos/almacenes-disponibles
     * Obtiene los almacenes disponibles con productos que tienen stock_limites
     */
    public function obtenerAlmacenesDisponibles(Request $request): JsonResponse
    {
        try {
            $almacenes = Almacen::porEmpresa()
                ->whereHas('stockLimites.producto', function ($query) {
                    $query->where('activo', true);
                })
                ->select('id', 'nombre')
                ->orderBy('nombre')
                ->distinct()
                ->get()
                ->map(function ($almacen) {
                    return ['nombre' => $almacen->nombre];
                });

            return response()->json([
                'success' => true,
                'data' => $almacenes,
            ]);
        } catch (\Exception $e) {
            Log::error('❌ Error obteniendo almacenes disponibles', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener productos',
            ], 500);
        }
    }

    /**
     * Obtiene conversiones comunes (de BD + predefinidas)
     * Prioriza conversiones de BD pero siempre muestra conversiones típicas
     */
    public function conversionesComunes(Request $request): JsonResponse
    {
        try {
            $unidadBaseId = $request->integer('unidad_base_id');
            $unidadDestinoId = $request->integer('unidad_destino_id');

            // Conversiones comunes predefinidas (factor típico)
            $conversionesPredefinidas = [
                ['base' => 2, 'destino' => 3, 'factor' => 1000],      // KG → G
                ['base' => 4, 'destino' => 8, 'factor' => 1000],      // LT → ML
                ['base' => 7, 'destino' => 1, 'factor' => 12],        // CAJA → UN
                ['base' => 7, 'destino' => 6, 'factor' => 4],         // CAJA → PAQ
            ];

            // Filtrar predefinidas si se especifica unidad base o destino
            $predefinidas = collect($conversionesPredefinidas)
                ->when($unidadBaseId > 0, fn($c) => $c->where('base', $unidadBaseId))
                ->when($unidadDestinoId > 0, fn($c) => $c->where('destino', $unidadDestinoId))
                ->map(function ($conv) {
                    $unidadBase = UnidadMedida::find($conv['base']);
                    $unidadDestino = UnidadMedida::find($conv['destino']);

                    return [
                        'unidad_base_id' => $conv['base'],
                        'unidad_base_nombre' => $unidadBase?->nombre,
                        'unidad_base_codigo' => $unidadBase?->codigo,
                        'unidad_destino_id' => $conv['destino'],
                        'unidad_destino_nombre' => $unidadDestino?->nombre,
                        'unidad_destino_codigo' => $unidadDestino?->codigo,
                        'factor_conversion' => (float) $conv['factor'],
                        'frecuencia' => 999,  // Marcar como predefinida
                        'label' => sprintf(
                            '1 %s = %s %s (📌 común)',
                            $unidadBase?->codigo ?? 'UNK',
                            $conv['factor'],
                            $unidadDestino?->codigo ?? 'UNK'
                        ),
                    ];
                })
                ->values();

            // Obtener conversiones de la BD
            $query = DB::table('conversiones_unidad_producto')
                ->select(
                    'unidad_base_id',
                    'unidad_destino_id',
                    'factor_conversion',
                    DB::raw('COUNT(*) as frecuencia')
                )
                ->where('activo', true)
                ->groupBy('unidad_base_id', 'unidad_destino_id', 'factor_conversion')
                ->orderByDesc('frecuencia');

            if ($unidadBaseId > 0) {
                $query->where('unidad_base_id', $unidadBaseId);
            }
            if ($unidadDestinoId > 0) {
                $query->where('unidad_destino_id', $unidadDestinoId);
            }

            $conversiones = $query
                ->limit(100)
                ->get()
                ->map(function ($conv) {
                    $unidadBase = UnidadMedida::find($conv->unidad_base_id);
                    $unidadDestino = UnidadMedida::find($conv->unidad_destino_id);

                    return [
                        'unidad_base_id' => $conv->unidad_base_id,
                        'unidad_base_nombre' => $unidadBase?->nombre,
                        'unidad_base_codigo' => $unidadBase?->codigo,
                        'unidad_destino_id' => $conv->unidad_destino_id,
                        'unidad_destino_nombre' => $unidadDestino?->nombre,
                        'unidad_destino_codigo' => $unidadDestino?->codigo,
                        'factor_conversion' => (float) $conv->factor_conversion,
                        'frecuencia' => $conv->frecuencia,
                        'label' => sprintf(
                            '1 %s = %s %s (%d×)',
                            $unidadBase?->codigo ?? 'UNK',
                            $conv->factor_conversion,
                            $unidadDestino?->codigo ?? 'UNK',
                            $conv->frecuencia
                        ),
                    ];
                });

            // Combinar: primero las de BD (si las hay), luego las predefinidas
            $resultado = $conversiones->concat($predefinidas)->values();

            return response()->json([
                'success' => true,
                'data' => $resultado,
                'total' => $resultado->count(),
            ]);
        } catch (\Exception $e) {
            Log::error('❌ Error obteniendo conversiones comunes', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener conversiones',
            ], 500);
        }
    }

    // ✅ NUEVO: Endpoint para subir imágenes de productos
    public function uploadImagenApi(Request $request, Producto $producto): JsonResponse
    {
        $request->validate([
            'imagen' => ['required', 'image', 'max:5120'], // 5MB max
            'es_principal' => ['boolean'],
            'orden' => ['nullable', 'integer'],
        ]);

        try {
            // Guardar imagen en storage
            $path = $request->file('imagen')->store('productos', 'public');
            $url = asset('storage/' . $path);

            // Crear registro en imagenes_producto
            $imagen = ImagenProducto::create([
                'producto_id' => $producto->id,
                'url' => $url,
                'es_principal' => $request->boolean('es_principal', false),
                'orden' => $request->integer('orden', 0),
            ]);

            return response()->json([
                'success' => true,
                'status' => 201,
                'message' => 'Imagen subida exitosamente',
                'data' => $imagen,
            ], 201);

        } catch (\Exception $e) {
            Log::error('❌ [uploadImagenApi] Error al subir imagen', [
                'producto_id' => $producto->id,
                'message' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'status' => 500,
                'message' => 'Error al subir imagen',
            ], 500);
        }
    }

    // ✨ NUEVO: Obtener stock total de múltiples productos
    public function obtenerStockTotal(Request $request): JsonResponse
    {
        try {
            $productIds = $request->string('product_ids', '');

            if (empty($productIds)) {
                return response()->json([
                    'success' => true,
                    'data' => [],
                ]);
            }

            // Parsear los IDs
            $ids = array_filter(array_map('intval', explode(',', $productIds)));

            if (empty($ids)) {
                return response()->json([
                    'success' => true,
                    'data' => [],
                ]);
            }

            // Con almacen_id: DISPONIBLE en ese almacén (lo que se puede usar, p. ej. al fraccionar), solo productos
            // de la empresa. Sin él, como siempre: stock total de todos los almacenes.
            $almacenId = $request->integer('almacen_id');
            if ($almacenId) {
                $ids = Producto::whereIn('id', $ids)->pluck('id')->all(); // scope de empresa
            }
            $stocks = StockProducto::whereIn('producto_id', $ids)
                ->when($almacenId, fn ($q) => $q->where('almacen_id', $almacenId))
                ->selectRaw($almacenId ? 'producto_id, SUM(cantidad_disponible) as stock_total' : 'producto_id, SUM(cantidad) as stock_total')
                ->groupBy('producto_id')
                ->pluck('stock_total', 'producto_id')
                ->toArray();

            // Asegurar que todos los IDs tengan un valor (0 si no tiene stock)
            $resultado = [];
            foreach ($ids as $id) {
                $resultado[$id] = $stocks[$id] ?? 0;
            }

            return response()->json([
                'success' => true,
                'data' => $resultado,
            ]);

        } catch (\Exception $e) {
            Log::error('❌ Error obteniendo stock total', [
                'error' => $e->getMessage(),
                'product_ids' => $request->string('product_ids'),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener stock',
            ], 500);
        }
    }
}
