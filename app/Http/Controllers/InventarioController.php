<?php
namespace App\Http\Controllers;

use App\Helpers\ApiResponse;
use App\Http\Requests\CreateMovimientoRequest;
use App\Http\Requests\StoreAjusteInventarioRequest;
use App\Http\Requests\StoreMermaRequest;
use App\Http\Requests\StoreTransferenciaInventarioRequest;
use App\Models\Almacen;
use App\Models\AjusteInventario;
use App\Models\Categoria;
use App\Models\DetalleTransferenciaInventario;
use App\Models\EstadoMerma;
use App\Models\MermaInventario;
use App\Models\MovimientoInventario;
use App\Models\Producto;
use App\Models\Sector;
use App\Models\StockProducto;
use App\Models\TipoAjusteInventario;
use App\Models\TipoMerma;
use App\Models\TipoOperacion;
use App\Models\TransferenciaInventario;
use App\Models\User;
use App\Models\Venta;
use App\Models\Vehiculo;
use App\Services\Ajuste\AjusteDistribucionService;
use App\Services\ExcelExportService;
use App\Services\Merma\MermaDistribucionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;

class InventarioController extends Controller
{
    // Tope de filas por página en movimientos (incluye "Mostrar todos")
    private const MAX_MOVIMIENTOS_PAGINA = 1000;

    private ExcelExportService $excelExportService;
    private AjusteDistribucionService $ajusteDistribucionService;
    private MermaDistribucionService $mermaDistribucionService;

    public function __construct(
        ExcelExportService $excelExportService,
        AjusteDistribucionService $ajusteDistribucionService,
        MermaDistribucionService $mermaDistribucionService
    )
    {
        $this->excelExportService = $excelExportService;
        $this->ajusteDistribucionService = $ajusteDistribucionService;
        $this->mermaDistribucionService = $mermaDistribucionService;
    }
    /**
     * Generar número secuencial para ajuste de inventario
     * Formato: AJ + YYYYMMDD + XXXX (ejemplo: AJ202510290001)
     */
    private function generarNumeroAjuste(): string
    {
        $fecha       = now()->format('Ymd');
        $maxIntentos = 5;
        $intento     = 0;

        while ($intento < $maxIntentos) {
            try {
                // Buscar el último movimiento de ajuste del día
                $ultimoAjuste = MovimientoInventario::where('numero_documento', 'like', "AJ{$fecha}%")
                    ->orderBy('numero_documento', 'desc')
                    ->lockForUpdate()
                    ->first();

                if ($ultimoAjuste) {
                    $numeroSecuencial = intval(substr($ultimoAjuste->numero_documento, -4)) + 1;
                } else {
                    $numeroSecuencial = 1;
                }

                $numero = 'AJ' . $fecha . str_pad($numeroSecuencial, 4, '0', STR_PAD_LEFT);

                \Illuminate\Support\Facades\Log::info('Número de ajuste generado', [
                    'numero'  => $numero,
                    'intento' => $intento + 1,
                ]);

                return $numero;

            } catch (\Illuminate\Database\QueryException $e) {
                $intento++;
                if ($intento >= $maxIntentos) {
                    throw new \Exception('No se pudo generar el número de ajuste después de ' . $maxIntentos . ' intentos');
                }
                usleep(100000); // Esperar 100ms antes de reintentar
            }
        }

        throw new \Exception('Error al generar número de ajuste');
    }

    /**
     * Dashboard principal de inventario
     */
    public function dashboard(): Response
    {
        // ✅ CRÍTICO: Obtener empresa del usuario para filtrar almacenes y productos
        $userEmpresaId = auth()->user()?->empresa_id;

        // Estadísticas generales - SOLO de la empresa del usuario
        $totalProductos          = Producto::where('activo', true)
            ->where('empresa_id', $userEmpresaId)  // ✅ CRÍTICO: Filtrar por empresa
            ->count();
        // Mismas consultas que los listados a los que llevan los indicadores (cuentan filas de stock)
        $productosStockBajo      = $this->consultaStockBajo()->count();
        $productosProximosVencer = $this->consultaProximosVencer(30)->count();
        $productosVencidos       = $this->consultaVencidos()->count();

        // El listado de stock ya no se carga aquí: StockYProductos lo pide paginado a /api/inventario/stock-filtrado

        // Movimientos recientes (últimos 7 días)
        // ✅ MEJORADO (2026-02-18): Incluir información de conversiones de unidades
        $movimientosRecientes  = MovimientoInventario::with([
            'stockProducto.producto',
            'stockProducto.almacen',
            'user',
            'unidadVenta:id,nombre',   // Relación con unidades_medida para conversiones (unidad de venta)
            'unidadBase:id,nombre',     // ✅ NUEVO (2026-02-18): Relación para unidad base
        ])
            ->whereBetween('fecha', [now()->subDays(7), now()])
            ->whereHas('stockProducto', function ($q) use ($userEmpresaId) {
                // ✅ CRÍTICO: Filtrar por almacenes de la empresa del usuario
                $q->whereHas('almacen', function ($aq) use ($userEmpresaId) {
                    if ($userEmpresaId) {
                        $aq->where('empresa_id', $userEmpresaId);
                    }
                });
            })
            ->whereHas('stockProducto.producto')
            ->orderByDesc('fecha')
            ->limit(10)
            ->get()
            ->filter(function ($movimiento) {
                // Filtrar movimientos que tengan relaciones válidas
                return $movimiento->stockProducto && $movimiento->stockProducto->producto && $movimiento->stockProducto->almacen;
            })
            ->map(function ($movimiento) {
                // ✅ NUEVO (2026-02-18): Agregar información de conversión para el frontend
                return [
                    'id'                      => $movimiento->id,
                    'stock_producto_id'       => $movimiento->stock_producto_id,
                    'cantidad'                => $movimiento->cantidad,
                    'tipo'                    => $movimiento->tipo,
                    'fecha'                   => $movimiento->fecha->format('d/m/Y H:i'),
                    'numero_documento'        => $movimiento->numero_documento,
                    // Conversión info
                    'es_conversion_aplicada'  => (bool) $movimiento->es_conversion_aplicada,
                    'cantidad_solicitada'     => $movimiento->cantidad_solicitada,
                    'factor_conversion'       => $movimiento->factor_conversion,
                    'unidad_venta_nombre'     => $movimiento->unidadVenta?->nombre,
                    'unidad_base_nombre'      => $movimiento->unidadBase?->nombre, // ✅ NUEVO (2026-02-18): Unidad base
                    // Relaciones
                    'stockProducto' => [
                        'id'       => $movimiento->stockProducto?->id,
                        'producto' => [
                            'id'     => $movimiento->stockProducto?->producto?->id,
                            'nombre' => $movimiento->stockProducto?->producto?->nombre,
                        ],
                        'almacen' => [
                            'id'     => $movimiento->stockProducto?->almacen?->id,
                            'nombre' => $movimiento->stockProducto?->almacen?->nombre,
                        ],
                    ],
                    'user' => [
                        'id'   => $movimiento->user?->id,
                        'name' => $movimiento->user?->name,
                    ],
                ];
            })
            ->values();

        // Top productos con más movimientos en el mes
        $productosMasMovidosData = MovimientoInventario::select([
            'stock_productos.producto_id',
            DB::raw('COUNT(*) as total_movimientos'),
            DB::raw('SUM(ABS(movimientos_inventario.cantidad)) as cantidad_total'),
        ])
            ->join('stock_productos', 'movimientos_inventario.stock_producto_id', '=', 'stock_productos.id')
            ->join('almacenes', 'stock_productos.almacen_id', '=', 'almacenes.id')  // ✅ CRÍTICO: Join con almacenes
            ->whereBetween('movimientos_inventario.fecha', [now()->startOfMonth(), now()])
            ->when($userEmpresaId, function ($q) use ($userEmpresaId) {
                // ✅ CRÍTICO: Filtrar por empresa del usuario
                return $q->where('almacenes.empresa_id', $userEmpresaId);
            })
            ->groupBy('stock_productos.producto_id')
            ->orderByRaw('COUNT(*) DESC')
            ->limit(10)
            ->get();

        // Obtener productos en una sola query - SOLO de la empresa del usuario
        $productoIds = $productosMasMovidosData->pluck('producto_id')->unique();
        $productos   = Producto::whereIn('id', $productoIds)
            ->where('empresa_id', $userEmpresaId)  // ✅ CRÍTICO: Filtrar por empresa
            ->select('id', 'nombre')->get()->keyBy('id');

        $productosMasMovidos = $productosMasMovidosData->map(function ($item) use ($productos) {
            $producto = $productos->get($item->producto_id);
            return [
                'producto_id'       => $item->producto_id,
                'nombre_producto'   => $producto?->nombre ?? 'Producto desconocido',
                'total_movimientos' => $item->total_movimientos,
            ];
        });

        // ✅ CRÍTICO: Obtener solo almacenes de la empresa del usuario para los filtros
        $almacenesLista = Almacen::select('id', 'nombre')
            ->where('empresa_id', $userEmpresaId)
            ->where('activo', true)
            ->orderBy('nombre')
            ->get();

        return Inertia::render('inventario/index', [
            'estadisticas'          => [
                'total_productos'           => $totalProductos,
                'productos_stock_bajo'      => $productosStockBajo,
                'productos_proximos_vencer' => $productosProximosVencer,
                'productos_vencidos'        => $productosVencidos,
            ],
            'movimientos_recientes' => $movimientosRecientes,
            'productos_mas_movidos' => $productosMasMovidos,
            'almacenes'             => $almacenesLista,
        ]);
    }

    /**
     * Filas de stock (lote por almacén) con cantidad hasta el mínimo del producto.
     * La usan el listado "stock bajo" y su indicador del dashboard, para que coincidan.
     * La empresa la filtra el scope global de Producto (whereHas).
     */
    private function consultaStockBajo()
    {
        return StockProducto::query()
            ->where('cantidad', '>', 0)
            ->whereHas('producto', fn ($q) => $q->where('activo', true)->where('stock_minimo', '>', 0))
            ->whereRaw('cantidad <= (SELECT stock_minimo FROM productos WHERE productos.id = stock_productos.producto_id)');
    }

    /** Filas de stock que vencen después de hoy y dentro de $dias días (listado + indicador). */
    private function consultaProximosVencer(int $dias = 30)
    {
        return StockProducto::query()
            ->whereNotNull('fecha_vencimiento')
            ->where('fecha_vencimiento', '>', now()->toDateString())
            ->where('fecha_vencimiento', '<=', now()->addDays($dias)->toDateString())
            ->where('cantidad', '>', 0)
            ->whereHas('producto', fn ($q) => $q->where('activo', true));
    }

    /** Filas de stock ya vencidas con cantidad (listado + indicador). */
    private function consultaVencidos()
    {
        return StockProducto::query()
            ->whereNotNull('fecha_vencimiento')
            ->where('fecha_vencimiento', '<', now()->toDateString())
            ->where('cantidad', '>', 0)
            ->whereHas('producto', fn ($q) => $q->where('activo', true));
    }

    /**
     * Productos con stock bajo
     */
    public function stockBajo(Request $request): Response
    {
        $q         = (string) $request->string('q');
        $almacenId = $request->integer('almacen_id');

        // Obtener productos con stock bajo directamente desde StockProducto
        $query = $this->consultaStockBajo()->with(['producto.categoria', 'producto.marca', 'producto.unidad:id,nombre', 'almacen']);

        // Búsqueda por nombre, SKU o ID del producto
        if ($q) {
            $query->whereHas('producto', function ($productQuery) use ($q) {
                $productQuery->where(function ($w) use ($q) {
                    $w->where('nombre', 'ilike', "%{$q}%")->orWhere('sku', 'ilike', "%{$q}%");
                    if (ctype_digit($q)) {
                        $w->orWhere('id', (int) $q);
                    }
                });
            });
        }

        if ($almacenId) {
            $query->where('almacen_id', $almacenId);
        }

        $productos = $query->get()
            ->map(function ($stock) {
                return [
                    'id'                => $stock->id,
                    'producto'          => [
                        'id'        => $stock->producto->id,
                        'nombre'    => $stock->producto->nombre,
                        'sku'       => $stock->producto->sku,
                        'marca'     => $stock->producto->marca?->nombre,
                        'unidad'    => $stock->producto->unidad?->nombre,
                        'categoria' => [
                            'nombre' => $stock->producto->categoria->nombre ?? 'Sin categoría',
                        ],
                    ],
                    'almacen'           => [
                        'id'     => $stock->almacen->id,
                        'nombre' => $stock->almacen->nombre,
                    ],
                    'lote'              => $stock->lote,
                    // Como números (antes llegaban como texto "3.0000")
                    'stock_actual'      => (float) $stock->cantidad,
                    'stock_minimo'      => (float) $stock->producto->stock_minimo,
                    'fecha_vencimiento' => $stock->fecha_vencimiento?->format('d/m/Y'),
                ];
            });

        $almacenes = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);

        return Inertia::render('inventario/stock-bajo', [
            'productos' => $productos,
            'almacenes' => $almacenes,
            'filters'   => [
                'q'          => $q,
                'almacen_id' => $almacenId,
            ],
        ]);
    }

    /**
     * Productos próximos a vencer
     */
    public function proximosVencer(Request $request): Response
    {
        $diasAnticipacion = $request->integer('dias', 30);
        $almacenId        = $request->integer('almacen_id');

        // Lotes que vencen después de hoy y dentro de los días pedidos
        $query = $this->consultaProximosVencer($diasAnticipacion)->with(['producto.categoria', 'producto.marca', 'almacen']);

        if ($almacenId) {
            $query->where('almacen_id', $almacenId);
        }

        $productos = $query->orderBy('fecha_vencimiento')
            ->get()
            ->map(function ($stock) {
                return [
                    'id'                => $stock->id,
                    'producto'          => [
                        'id'        => $stock->producto->id,
                        'nombre'    => $stock->producto->nombre,
                        'sku'       => $stock->producto->sku,
                        'categoria' => [
                            'nombre' => $stock->producto->categoria->nombre ?? 'Sin categoría',
                        ],
                    ],
                    'almacen'           => [
                        'id'     => $stock->almacen->id,
                        'nombre' => $stock->almacen->nombre,
                    ],
                    'stock_actual'      => $stock->cantidad,
                    'fecha_vencimiento' => $stock->fecha_vencimiento,
                    'dias_para_vencer'  => now()->diffInDays($stock->fecha_vencimiento, false),
                ];
            });

        $almacenes = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);

        return Inertia::render('inventario/proximos-vencer', [
            'productos' => $productos,
            'almacenes' => $almacenes,
            'filters'   => [
                'dias'       => $diasAnticipacion,
                'almacen_id' => $almacenId,
            ],
        ]);
    }

    /**
     * Productos vencidos
     */
    public function vencidos(Request $request): Response
    {
        $almacenId = $request->integer('almacen_id');

        // Obtener productos vencidos directamente desde StockProducto
        $query = $this->consultaVencidos()->with(['producto.categoria', 'producto.marca', 'almacen']);

        if ($almacenId) {
            $query->where('almacen_id', $almacenId);
        }

        $productos = $query->orderBy('fecha_vencimiento')
            ->get()
            ->map(function ($stock) {
                return [
                    'id'                => $stock->id,
                    'producto'          => [
                        'id'        => $stock->producto->id,
                        'nombre'    => $stock->producto->nombre,
                        'categoria' => [
                            'nombre' => $stock->producto->categoria->nombre ?? 'Sin categoría',
                        ],
                    ],
                    'almacen'           => [
                        'id'     => $stock->almacen->id,
                        'nombre' => $stock->almacen->nombre,
                    ],
                    'stock_actual'      => $stock->cantidad,
                    'fecha_vencimiento' => $stock->fecha_vencimiento,
                    'dias_vencido'      => now()->diffInDays($stock->fecha_vencimiento, false) * -1,
                ];
            });

        $almacenes = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);

        return Inertia::render('inventario/vencidos', [
            'productos' => $productos,
            'almacenes' => $almacenes,
            'filters'   => [
                'almacen_id' => $almacenId,
            ],
        ]);
    }

    /**
     * Control de vencimientos - Vista completa de todos los productos con fecha de vencimiento
     */
    public function controlVencimientos(Request $request): Response
    {
        // ✅ MODIFICADO: Filtrar por empresa del usuario autenticado
        $empresaId = auth()->user()->empresa_id;

        $almacenId = $request->integer('almacen_id');
        $sectorId = $request->integer('sector_id');
        $estado = (string) $request->string('estado', ''); // vencido, critico, urgente, atencion, vigente, todos
        $busqueda = (string) $request->string('busqueda', '');
        $soloConStock = $request->boolean('solo_con_stock', true); // Por defecto: mostrar solo con stock

        $query = StockProducto::with(['producto.categoria', 'producto.codigoPrincipal', 'producto.stockLimites.sector', 'almacen'])
            ->withoutTrashed()
            ->whereNotNull('fecha_vencimiento')
            ->whereHas('almacen', function ($q) use ($empresaId) {
                $q->where('empresa_id', $empresaId);
            })
            ->whereHas('producto', function ($q) {
                $q->where('activo', true);
            });

        // Orden: columna y dirección (lista blanca; por defecto vencimiento ascendente)
        $orden = (string) $request->string('orden', 'vencimiento');
        if (! in_array($orden, ['vencimiento', 'producto', 'almacen', 'stock'], true)) {
            $orden = 'vencimiento';
        }
        $direccion = $request->string('direccion', 'asc')->toString() === 'desc' ? 'desc' : 'asc';

        // Filtro por almacén
        if ($almacenId) {
            $query->where('almacen_id', $almacenId);
        }

        // Filtro por sector
        if ($sectorId) {
            $query->where('sector_id', $sectorId);
        }

        // Filtro por búsqueda de producto (nombre, código de barra, SKU o ID)
        if ($busqueda) {
            $query->whereHas('producto', function ($q) use ($busqueda) {
                // ilike: Postgres distingue mayúsculas con like
                $q->where('nombre', 'ilike', "%{$busqueda}%")
                  ->orWhere('sku', 'ilike', "%{$busqueda}%")
                  ->orWhereHas('codigosBarra', fn ($c) => $c->where('codigo', 'ilike', "%{$busqueda}%"));

                // Si la búsqueda es un número, también buscar por ID
                if (is_numeric($busqueda)) {
                    $q->orWhere('id', intval($busqueda));
                }
            });
        }

        // Filtro por stock disponible
        if ($soloConStock) {
            $query->where('cantidad', '>', 0);
        }

        // Contadores globales por estado: mismos filtros que la lista, sin el de estado.
        // Se calculan sobre la consulta completa (no sobre la página actual).
        $hoy = now()->startOfDay();
        $estadisticas = [];
        foreach (['vencido', 'critico', 'urgente', 'atencion', 'vigente'] as $estadoKey) {
            $estadisticas[$estadoKey] = $this->aplicarRangoEstado(clone $query, $estadoKey, $hoy)->count();
        }

        // Filtro por estado en SQL, para que la paginación cuente bien
        if ($estado && $estado !== 'todos') {
            $this->aplicarRangoEstado($query, $estado, $hoy);
        }

        $this->aplicarOrdenVencimientos($query, $orden, $direccion);

        // Paginación: 25 por defecto, opciones acotadas
        $perPage = $request->integer('per_page', 25);
        if (! in_array($perPage, [25, 50, 100], true)) {
            $perPage = 25;
        }

        $productos = $query->paginate($perPage)
            ->withQueryString()
            ->through(function ($stock) use ($hoy) {
                // Días calculados entre fechas (medianoche a medianoche): no depende de la hora del día
                $diasParaVencer = (int) round($hoy->diffInDays($stock->fecha_vencimiento, false));

                // Obtener sector desde StockLimite (producto -> stockLimites -> sector)
                $stockLimiteParaEsteAlmacenSector = $stock->producto->stockLimites
                    ->where('almacen_id', $stock->almacen_id)
                    ->where('sector_id', $stock->sector_id)
                    ->first();

                $sectorData = [
                    'id'     => null,
                    'nombre' => null,
                ];

                if ($stockLimiteParaEsteAlmacenSector && $stockLimiteParaEsteAlmacenSector->sector) {
                    $sectorData = [
                        'id'     => $stockLimiteParaEsteAlmacenSector->sector->id,
                        'nombre' => $stockLimiteParaEsteAlmacenSector->sector->nombre,
                    ];
                }

                return [
                    'id'                => $stock->id,
                    'producto'          => [
                        'id'        => $stock->producto->id,
                        'nombre'    => $stock->producto->nombre,
                        'sku'       => $stock->producto->sku,
                        'codigo_barra' => $stock->producto->codigoPrincipal?->codigo,
                        'categoria' => [
                            'nombre' => $stock->producto->categoria->nombre ?? 'Sin categoría',
                        ],
                    ],
                    'almacen'           => [
                        'id'     => $stock->almacen->id,
                        'nombre' => $stock->almacen->nombre,
                    ],
                    'sector'            => $sectorData,
                    'lote'              => $stock->lote,
                    'stock_actual'      => $stock->cantidad,
                    'cantidad_disponible' => $stock->cantidad_disponible,
                    'cantidad_reservada' => $stock->cantidad_reservada,
                    // Como fecha sola (Y-m-d): sin hora, el navegador no la corre de día según su zona
                    'fecha_vencimiento' => $stock->fecha_vencimiento?->format('Y-m-d'),
                    'dias_para_vencer'  => $diasParaVencer,
                    'estado_vencimiento' => $this->obtenerEstadoVencimiento($diasParaVencer),
                ];
            });

        // ✅ MODIFICADO: Filtrar almacenes por empresa del usuario autenticado
        $almacenes = Almacen::where('activo', true)
            ->where('empresa_id', $empresaId)
            ->orderBy('nombre')
            ->get(['id', 'nombre']);

        // Obtener sectores desde StockLimites
        $sectores = Sector::whereHas('stockLimites', function ($q) use ($empresaId) {
            $q->whereHas('almacen', function ($qA) use ($empresaId) {
                $qA->where('empresa_id', $empresaId);
            });
        })
            ->orderBy('nombre')
            ->get(['id', 'nombre']);

        return Inertia::render('inventario/control-vencimientos', [
            'productos' => $productos,
            'estadisticas' => $estadisticas,
            'almacenes' => $almacenes,
            'sectores'  => $sectores,
            'filters'   => [
                'almacen_id' => $almacenId,
                'sector_id'  => $sectorId,
                'estado'     => $estado,
                'busqueda'   => $busqueda,
                'solo_con_stock' => $soloConStock,
                'per_page'   => $perPage,
                'orden'      => $orden,
                'direccion'  => $direccion,
            ],
        ]);
    }

    /**
     * Helper: Obtener estado de vencimiento
     */
    /**
     * Ordena la lista de control de vencimientos. Sin joins (evita columnas ambiguas):
     * el nombre de producto y de almacén se toma con subconsultas. $direccion ya viene validada.
     */
    private function aplicarOrdenVencimientos($query, string $orden, string $direccion): void
    {
        match ($orden) {
            'producto' => $query->orderByRaw("(SELECT nombre FROM productos WHERE productos.id = stock_productos.producto_id) {$direccion}"),
            'almacen'  => $query->orderByRaw("(SELECT nombre FROM almacenes WHERE almacenes.id = stock_productos.almacen_id) {$direccion}"),
            'stock'    => $query->orderBy('stock_productos.cantidad', $direccion),
            default    => $query->orderBy('stock_productos.fecha_vencimiento', $direccion),
        };

        // Desempate estable: el paginador necesita un orden total
        $query->orderBy('stock_productos.id');
    }

    /**
     * Restringe la consulta a un estado de vencimiento, usando fechas.
     * Los rangos coinciden con obtenerEstadoVencimiento():
     * vencido < hoy · crítico 0-7 · urgente 8-15 · atención 16-30 · vigente > 30 días.
     */
    private function aplicarRangoEstado($query, string $estado, \Carbon\Carbon $hoy)
    {
        $col = 'fecha_vencimiento';
        $f = fn (int $dias) => $hoy->copy()->addDays($dias)->toDateString();

        return match ($estado) {
            'vencido'  => $query->where($col, '<', $hoy->toDateString()),
            'critico'  => $query->whereBetween($col, [$f(0), $f(7)]),
            'urgente'  => $query->whereBetween($col, [$f(8), $f(15)]),
            'atencion' => $query->whereBetween($col, [$f(16), $f(30)]),
            'vigente'  => $query->where($col, '>', $f(30)),
            default    => $query,
        };
    }

    private function obtenerEstadoVencimiento(int $dias): string
    {
        if ($dias < 0) {
            return 'vencido';
        } elseif ($dias <= 7) {
            return 'critico';
        } elseif ($dias <= 15) {
            return 'urgente';
        } elseif ($dias <= 30) {
            return 'atencion';
        } else {
            return 'vigente';
        }
    }

    /**
     * Historial de movimientos
     */
    public function movimientos(Request $request): Response
    {
        $fechaInicio = $request->date('fecha_inicio') ?? now()->startOfDay();
        $fechaFin    = $request->date('fecha_fin') ?? now();
        $tipo        = $request->filled('tipo') ? $request->string('tipo') : null;
        $almacenId   = $request->filled('almacen_id') ? $request->integer('almacen_id') : null;
        $productoId  = $request->filled('producto_id') ? $request->integer('producto_id') : null;
        $productoBusqueda = $request->filled('producto_busqueda') ? $request->string('producto_busqueda') : null;
        $observaciones = $request->filled('observaciones') ? $request->string('observaciones') : null;
        $numeroDocumento = $request->filled('numero_documento') ? $request->string('numero_documento') : null;
        $anulado     = $request->filled('anulado') ? $request->boolean('anulado') : null;
        $esReversión = $request->filled('es_reversión') ? $request->boolean('es_reversión') : null;  // ✅ NUEVO: Filtro de reversiones
        $referenciaTipo = $request->filled('referencia_tipo') ? $request->string('referencia_tipo') : null;  // ✅ NUEVO (2026-03-27): Filtro por tipo de referencia (proforma, venta, etc)
        $usuarioId   = $request->filled('usuario_id') ? $request->integer('usuario_id') : null; // Quién hizo el movimiento
        $perPage     = $request->integer('per_page', 15); // ✅ Dinámico: permite cambiar items por página
        $mostrarTodos = $perPage >= 999999; // ✅ NUEVO: Flag para mostrar todos sin paginación

        $query = $this->queryMovimientosFiltrados($request);

        // Estadísticas reales del filtro (antes eran conteos por prefijo y el resto quedaba fijo en 0)
        $stats = $this->estadisticasMovimientos($query);

        // Orden por id: desc (más recientes primero, por defecto) o asc (clic en la columna Id)
        // "Mostrar todos" se limita a MAX_MOVIMIENTOS_PAGINA: con rangos grandes cargaba miles de filas de una vez
        $direccion = $request->input('direccion') === 'asc' ? 'asc' : 'desc';
        $pageSize = $mostrarTodos ? self::MAX_MOVIMIENTOS_PAGINA : min(max($perPage, 1), self::MAX_MOVIMIENTOS_PAGINA);
        $movimientosPaginados = $query->orderBy('id', $direccion)
            ->paginate($pageSize);

        $urlDocumento = $this->resolvedorUrlDocumento($movimientosPaginados->getCollection());

        // Lo que se vendió en la unidad de la venta (ej. 8 UND de un producto que se guarda en CJT y descuenta -0.08):
        // los campos de conversión del movimiento no se llenan, así que se toma del detalle de la venta.
        $ventaIds = $movimientosPaginados->getCollection()
            ->filter(fn ($m) => in_array($m->referencia_tipo, ['venta', 'venta_devolucion', 'venta_anulacion'], true) && $m->referencia_id)
            ->pluck('referencia_id')->unique();
        $detallesVenta = $ventaIds->isEmpty() ? collect() : DB::table('detalle_ventas as d')
            ->leftJoin('unidades_medida as u', 'u.id', '=', 'd.unidad_medida_id')
            ->whereIn('d.venta_id', $ventaIds)
            ->groupBy('d.venta_id', 'd.producto_id', 'd.unidad_medida_id', 'u.codigo')
            ->selectRaw('d.venta_id, d.producto_id, d.unidad_medida_id, u.codigo, SUM(d.cantidad) as cantidad')
            ->get()
            ->keyBy(fn ($d) => "{$d->venta_id}|{$d->producto_id}");

        // Motivo legible de ajustes, mermas, transferencias, devoluciones... (en ventas no aporta: siempre "Venta directa")
        $tiposAjuste = \App\Models\TipoAjusteInventario::pluck('label', 'id');
        $tiposMerma  = \App\Models\TipoMerma::pluck('label', 'id');
        $motivoLegible = function ($m) use ($tiposAjuste, $tiposMerma): ?string {
            if (in_array($m->tipo, ['SALIDA_VENTA', 'CONSUMO_RESERVA'], true)) {
                return null;
            }
            $obs   = $m->observacion;
            $texto = $obs;
            if ($obs && str_starts_with(ltrim($obs), '{')) {
                $json  = json_decode($obs, true);
                $texto = is_array($json)
                    ? ($json['metadata']['razon'] ?? $json['motivo'] ?? $json['metadata']['motivo']
                        ?? (($json['evento'] ?? $m->tipo) !== $m->tipo ? $json['evento'] : null))
                    : null;
            }
            $tipo = $tiposAjuste[$m->tipo_ajuste_inventario_id] ?? $tiposMerma[$m->tipo_merma_id] ?? null;

            return implode(' · ', array_filter([$tipo, $texto])) ?: null;
        };

        // Stock mínimo por producto y almacén (stock_limites; si no hay, el mínimo general del producto)
        // para avisar cuando una salida deja el stock agotado o bajo el mínimo
        $paresPagina = $movimientosPaginados->getCollection()->map(fn ($m) => $m->stockProductoHistorico)->filter();
        $minimosAlmacen = $paresPagina->isEmpty() ? collect() : \App\Models\StockLimite::whereIn('producto_id', $paresPagina->pluck('producto_id')->unique())
            ->whereIn('almacen_id', $paresPagina->pluck('almacen_id')->unique())
            ->groupBy('producto_id', 'almacen_id')
            ->selectRaw('producto_id, almacen_id, SUM(stock_minimo) as minimo')
            ->get()
            ->mapWithKeys(fn ($l) => ["{$l->producto_id}|{$l->almacen_id}" => (float) $l->minimo]);
        $minimosProducto = Producto::whereIn('id', $paresPagina->pluck('producto_id')->unique())->pluck('stock_minimo', 'id');

        // Mapear datos de movimientos
        $movimientos = $movimientosPaginados->map(function ($movimiento) use ($urlDocumento, $detallesVenta, $motivoLegible, $minimosAlmacen, $minimosProducto) {
            // ✅ Validar que stockProducto existe (puede ser null si se eliminó el lote)
            $stockProducto = $movimiento->stockProductoHistorico;

            if (!$stockProducto) {
                // Si el stock_producto fue eliminado, crear datos fallback
                $cantidadesExtraidas = $this->extraerCantidadesDelJSON($movimiento->observacion);

                return [
                    'id'                => $movimiento->id,
                    'tipo'              => $movimiento->tipo,  // ✅ CAMBIO: Enviar tipo directo sin transformación
                    'tipo_ajuste_id'    => $movimiento->tipo_ajuste_inventario_id,
                    'tipo_merma_id'     => $movimiento->tipo_merma_id,
                    'estado_merma_id'   => $movimiento->estado_merma_id,
                    'motivo'            => $this->obtenerMotivoMovimiento($movimiento->tipo),
                    'cantidad'          => $movimiento->cantidad,
                    'cantidad_anterior' => $movimiento->cantidad_anterior,  // ✅ Nombre correcto
                    'cantidad_posterior' => $movimiento->cantidad_posterior,  // ✅ Nombre correcto
                    // ✅ NUEVO (2026-03-26): Información adicional de cantidades - Usar columnas directas
                    'cantidad_total_anterior' => $movimiento->cantidad_total_anterior ?? $cantidadesExtraidas['cantidad_total_anterior'],
                    'cantidad_total_posterior' => $movimiento->cantidad_total_posterior ?? $cantidadesExtraidas['cantidad_total_posterior'],
                    'cantidad_disponible_anterior' => $movimiento->cantidad_disponible_anterior ?? 0,
                    'cantidad_disponible_posterior' => $movimiento->cantidad_disponible_posterior ?? 0,
                    'cantidad_reservada_anterior' => $movimiento->cantidad_reservada_anterior ?? $cantidadesExtraidas['cantidad_reservada_anterior'],
                    'cantidad_reservada_posterior' => $movimiento->cantidad_reservada_posterior ?? $cantidadesExtraidas['cantidad_reservada_posterior'],
                    // ✅ NUEVO (2026-06-28): TOTALES de todos los lotes (centralizado)
                    'disponible_total_anterior' => $movimiento->disponible_total_anterior ?? 0,
                    'disponible_total_posterior' => $movimiento->disponible_total_posterior ?? 0,
                    'reservada_total_anterior' => $movimiento->reservada_total_anterior ?? 0,
                    'reservada_total_posterior' => $movimiento->reservada_total_posterior ?? 0,
                    'fecha'             => $movimiento->fecha->toISOString(),
                    'created_at'        => $movimiento->created_at->toISOString(),  // ✅ NUEVO (2026-02-11): Fecha de creación
                    'usuario'           => [
                        'id'   => $movimiento->user_id,
                        'name' => $movimiento->user?->name ?? 'Sistema',
                        'rol'  => $movimiento->user?->roles?->first()?->name ?? 'Sin rol',  // ✅ NUEVO: Agregar rol
                    ],
                    'producto'          => [
                        'id'        => null,
                        'nombre'    => '[Producto Eliminado]',
                        'sku'       => 'N/A',
                        'categoria' => [
                            'nombre' => 'General',
                        ],
                    ],
                    'almacen'           => [
                        'id'     => null,
                        'nombre' => '[Almacén No Disponible]',
                    ],
                    'stock_producto_id' => null,  // ✅ NUEVO (2026-02-12): ID del stock no disponible
                    'lote'              => '-',  // ✅ NUEVO (2026-02-12): Número de lote no disponible
                    'numero_documento'  => $movimiento->numero_documento,  // ✅ NUEVO: Identificador de venta/proforma
                    'referencia'        => $movimiento->numero_documento,
                    'referencia_tipo'   => $movimiento->referencia_tipo,
                    'referencia_id'     => $movimiento->referencia_id,
                    'documento_url'     => $urlDocumento($movimiento),
                    'observaciones'     => $movimiento->observacion,
                    'anulado'           => (bool) $movimiento->anulado,
                    'motivo_anulacion'  => $movimiento->motivo_anulacion,
                    'user_anulacion_id' => $movimiento->user_anulacion_id,
                    'fecha_anulacion'   => $movimiento->fecha_anulacion ? \Carbon\Carbon::parse($movimiento->fecha_anulacion)->toISOString() : null,
                    'ip_dispositivo'    => $movimiento->ip_dispositivo,
                ];
            }

            $cantidadesExtraidas = $this->extraerCantidadesDelJSON($movimiento->observacion);

            // Venta en otra unidad que la del stock: se muestra "8 UND → -0.08 CJT"
            $detalle = $detallesVenta["{$movimiento->referencia_id}|{$stockProducto->producto->id}"] ?? null;
            $ventaEnOtraUnidad = $detalle && $detalle->unidad_medida_id
                && (int) $detalle->unidad_medida_id !== (int) $stockProducto->producto->unidad_medida_id;

            // Alerta solo en salidas: el stock del almacén quedó agotado o bajo su mínimo
            $minimo = $minimosAlmacen["{$stockProducto->producto_id}|{$stockProducto->almacen_id}"]
                ?? ((float) ($minimosProducto[$stockProducto->producto_id] ?? 0) ?: null);
            $despues = (float) ($movimiento->cantidad_total_posterior ?? $movimiento->cantidad_posterior ?? 0);
            $alertaStock = null;
            if ((float) $movimiento->cantidad < 0 && ! $movimiento->anulado) {
                $alertaStock = $despues <= 0 ? 'agotado' : ($minimo && $despues < $minimo ? 'bajo_minimo' : null);
            }

            return [
                'id'                => $movimiento->id,
                'tipo'              => $movimiento->tipo,  // ✅ CAMBIO: Enviar tipo directo sin transformación
                'unidad'            => $stockProducto->producto->unidad?->codigo,
                'cantidad_vendida'  => $ventaEnOtraUnidad ? (float) $detalle->cantidad : null,
                'unidad_vendida'    => $ventaEnOtraUnidad ? $detalle->codigo : null,
                'motivo_texto'      => $motivoLegible($movimiento),
                'stock_minimo'      => $minimo,
                'alerta_stock'      => $alertaStock,
                'tipo_ajuste_id'    => $movimiento->tipo_ajuste_inventario_id,
                'tipo_merma_id'     => $movimiento->tipo_merma_id,
                'estado_merma_id'   => $movimiento->estado_merma_id,
                'motivo'            => $this->obtenerMotivoMovimiento($movimiento->tipo),
                'cantidad'          => $movimiento->cantidad,
                'cantidad_anterior' => $movimiento->cantidad_anterior,  // ✅ Nombre correcto
                'cantidad_posterior' => $movimiento->cantidad_posterior,  // ✅ Nombre correcto
                // ✅ NUEVO (2026-03-26): Información adicional de cantidades - Usar columnas directas
                'cantidad_total_anterior' => $movimiento->cantidad_total_anterior ?? $cantidadesExtraidas['cantidad_total_anterior'],
                'cantidad_total_posterior' => $movimiento->cantidad_total_posterior ?? $cantidadesExtraidas['cantidad_total_posterior'],
                'cantidad_disponible_anterior' => $movimiento->cantidad_disponible_anterior ?? 0,
                'cantidad_disponible_posterior' => $movimiento->cantidad_disponible_posterior ?? 0,
                'cantidad_reservada_anterior' => $movimiento->cantidad_reservada_anterior ?? $cantidadesExtraidas['cantidad_reservada_anterior'],
                'cantidad_reservada_posterior' => $movimiento->cantidad_reservada_posterior ?? $cantidadesExtraidas['cantidad_reservada_posterior'],
                // ✅ NUEVO (2026-06-28): TOTALES de todos los lotes (centralizado)
                'disponible_total_anterior' => $movimiento->disponible_total_anterior ?? 0,
                'disponible_total_posterior' => $movimiento->disponible_total_posterior ?? 0,
                'reservada_total_anterior' => $movimiento->reservada_total_anterior ?? 0,
                'reservada_total_posterior' => $movimiento->reservada_total_posterior ?? 0,
                'fecha'             => $movimiento->fecha?->toISOString() ?? now()->toISOString(),
                'created_at'        => $movimiento->created_at?->toISOString() ?? now()->toISOString(),  // ✅ NUEVO (2026-02-11): Fecha de creación
                'usuario'           => [
                    'id'   => $movimiento->user_id,
                    'name' => $movimiento->user?->name ?? 'Sistema',
                    'rol'  => $movimiento->user?->roles?->first()?->name ?? 'Sin rol',  // ✅ NUEVO: Agregar rol
                ],
                'producto'          => [
                    'id'        => $stockProducto->producto->id,
                    'nombre'    => $stockProducto->producto->nombre,
                    'sku'       => $stockProducto->producto->sku,
                    'categoria' => [
                        'nombre' => 'General',
                    ],
                ],
                'almacen'           => [
                    'id'     => $stockProducto->almacen?->id ?? null,
                    'nombre' => $stockProducto->almacen?->nombre ?? '[Almacén Eliminado]',
                ],
                'stock_producto_id' => $stockProducto->id,  // ✅ NUEVO (2026-02-12): ID del stock
                'lote'              => $stockProducto->lote ?? '-',  // ✅ NUEVO (2026-02-12): Número de lote
                'numero_documento'  => $movimiento->numero_documento,  // ✅ NUEVO: Identificador de venta/proforma
                'referencia'        => $movimiento->numero_documento,
                'referencia_tipo'   => $movimiento->referencia_tipo,
                'referencia_id'     => $movimiento->referencia_id,
                'documento_url'     => $urlDocumento($movimiento),
                'observaciones'     => $movimiento->observacion,
                'anulado'           => (bool) $movimiento->anulado,
                'motivo_anulacion'  => $movimiento->motivo_anulacion,
                'user_anulacion_id' => $movimiento->user_anulacion_id,
                'fecha_anulacion'   => $movimiento->fecha_anulacion ? \Carbon\Carbon::parse($movimiento->fecha_anulacion)->toISOString() : null,
                'ip_dispositivo'    => $movimiento->ip_dispositivo,
                // ✅ NUEVO (2026-02-18): Información de conversiones de unidades
                'es_conversion_aplicada' => (bool) $movimiento->es_conversion_aplicada,
                'cantidad_solicitada'    => $movimiento->cantidad_solicitada,
                'factor_conversion'      => $movimiento->factor_conversion,
                'unidad_venta_nombre'    => $movimiento->unidadVenta?->nombre,
                'unidad_base_nombre'     => $movimiento->unidadBase?->nombre,
            ];
        });

        // ✅ NUEVO (2026-06-02): Detectar inconsistencias en los movimientos
        $movimientos = $this->detectarInconsistenciasMovimientos($movimientos);

        // ✅ NUEVO: Obtener productos vendidos hoy (APROBADOS)
        $productosVendidosHoy = [];
        $ventasHoy = Venta::with([
            'detalles.producto:id,nombre,sku',
            'estadoDocumento:id,codigo,nombre',
        ])
        ->whereHas('estadoDocumento', fn($q) => $q->where('codigo', 'APROBADO'))
        ->whereDate('created_at', today())
        ->get();

        // Agrupar por producto
        $productosSumario = [];
        foreach ($ventasHoy as $venta) {
            foreach ($venta->detalles as $detalle) {
                $productoId = $detalle->producto_id;
                if (!isset($productosSumario[$productoId])) {
                    $productosSumario[$productoId] = [
                        'id'                 => $productoId,
                        'nombre'             => $detalle->producto?->nombre ?? 'Producto sin nombre',
                        'sku'                => $detalle->producto?->sku ?? '-',
                        'cantidad_total'     => 0,
                        'precio_unitario'    => $detalle->precio_unitario,
                        'subtotal'           => 0,
                        'stock_actual'       => 0,
                        'stock_inicial'      => 0,
                    ];
                }
                $cantidad = $detalle->cantidad ?? 0;
                $precio = $detalle->precio_unitario ?? 0;
                $productosSumario[$productoId]['cantidad_total'] += $cantidad;
                $productosSumario[$productoId]['subtotal'] += ($cantidad * $precio);
            }
        }

        // ✅ NUEVO: Obtener stock actual y calcular stock inicial
        foreach ($productosSumario as &$producto) {
            // Stock actual = suma de stock disponible en todos los almacenes
            $stockActual = StockProducto::where('producto_id', $producto['id'])
                ->sum('cantidad_disponible');

            // Stock inicial = stock actual + cantidad vendida
            $stockInicial = $stockActual + $producto['cantidad_total'];

            $producto['stock_actual'] = (int) $stockActual;
            $producto['stock_inicial'] = (int) $stockInicial;
        }
        unset($producto);

        // Convertir a array indexado y ordenar por nombre
        $productosVendidosHoy = array_values($productosSumario);
        usort($productosVendidosHoy, fn($a, $b) => strcmp($a['nombre'], $b['nombre']));

        // Datos para filtros
        $almacenes = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);
        $productos = Producto::where('activo', true)
            ->orderBy('nombre')
            ->get(['id', 'nombre'])
            ->take(100); // Limitar para performance

        $tipo_mermas              = TipoMerma::all();
        $tipos_ajueste_inventario = TipoAjusteInventario::where('activo', true)
            ->select('id', 'clave', 'label')
            ->orderBy('label')
            ->get();
        $estado_mermas = EstadoMerma::all();

        return Inertia::render('inventario/movimientos', [
            'movimientos'             => [
                'data'         => $movimientos,
                'current_page' => $movimientosPaginados->currentPage(),
                'per_page'     => $movimientosPaginados->perPage(),
                'total'        => $movimientosPaginados->total(),
                'last_page'    => $movimientosPaginados->lastPage(),
                'from'         => $movimientosPaginados->firstItem(),
                'to'           => $movimientosPaginados->lastItem(),
            ],
            'stats'                   => $stats,
            'filtros'                 => [
                'fecha_inicio'      => $fechaInicio->toDateString(),
                'fecha_fin'         => $fechaFin->toDateString(),
                'tipo'              => $tipo,
                'almacen_id'        => $almacenId,
                // ✅ FIX: No preseleccionar producto por defecto - null para ambos
                'producto_id'       => null,
                'producto_busqueda' => $productoBusqueda,  // ✅ FIXED (2026-03-27): Preservar búsqueda actual en navegación
                'numero_documento'  => $numeroDocumento,
                'observaciones'     => $observaciones,
                'anulado'           => $anulado,
                'es_reversión'      => $esReversión,  // ✅ NUEVO: Pasar filtro de reversiones al frontend
                'referencia_tipo'   => $referenciaTipo,  // ✅ NUEVO (2026-03-27): Pasar filtro de referencia_tipo para mantenerlo en navegación
                'usuario_id'        => $usuarioId,
                'direccion'         => $direccion === 'asc' ? 'asc' : null, // null = orden por defecto (desc)
            ],
            'almacenes'               => $almacenes,
            // Usuarios de la empresa para el filtro "Usuario"
            'usuarios'                => \App\Models\User::where('empresa_id', auth()->user()?->empresa_id)
                ->orderBy('name')
                ->get(['id', 'name']),
            // Solo se calcula al abrir la pestaña "Por producto" (recarga parcial con only=['resumen_productos'])
            'resumen_productos'       => Inertia::optional(fn () => $this->resumenMovimientosPorProducto(
                $this->queryMovimientosFiltrados($request),
                $almacenId
            )),
            // Kardex: solo al abrir esa pestaña (recarga parcial con only=['kardex'] y kardex_producto_id)
            'kardex'                  => Inertia::optional(fn () => $request->filled('kardex_producto_id')
                ? $this->kardexProducto($request->integer('kardex_producto_id'), $almacenId, $fechaInicio, $fechaFin)
                : null),
            'productos'               => $productos,
            'productosVendidosHoy'    => $productosVendidosHoy,
            'tipo_mermas'             => $tipo_mermas,
            'tipos_ajuste_inventario' => $tipos_ajueste_inventario,
            'estado_mermas'           => $estado_mermas,
        ]);
    }

    /**
     * ✅ NUEVO (2026-03-26): Extraer información de cantidad desde JSON de observacion
     * Devuelve: cantidad_total_anterior, cantidad_total_posterior, cantidad_reservada_anterior, cantidad_reservada_posterior
     */
    private function extraerCantidadesDelJSON(?string $observacion): array
    {
        $datos = [
            'cantidad_total_anterior' => null,
            'cantidad_total_posterior' => null,
            'cantidad_reservada_anterior' => null,
            'cantidad_reservada_posterior' => null,
        ];

        if (!$observacion) {
            return $datos;
        }

        try {
            $json = json_decode($observacion, true);
            if (is_array($json)) {
                return [
                    'cantidad_total_anterior' => $json['cantidad_total_anterior'] ?? null,
                    'cantidad_total_posterior' => $json['cantidad_total_posterior'] ?? null,
                    'cantidad_reservada_anterior' => $json['cantidad_reservada_anterior'] ?? null,
                    'cantidad_reservada_posterior' => $json['cantidad_reservada_posterior'] ?? null,
                ];
            }
        } catch (\Exception $e) {
            // Si hay error al parsear JSON, devolver nulls
        }

        return $datos;
    }

    /**
     * Mapear tipo de movimiento a formato simple
     */
    private function mapearTipoMovimiento(string $tipo): string
    {
        if (str_starts_with($tipo, 'ENTRADA_')) {
            return 'ENTRADA';
        } elseif (str_starts_with($tipo, 'SALIDA_')) {
            return 'SALIDA';
        } elseif (str_starts_with($tipo, 'RESERVA') || str_starts_with($tipo, 'LIBERACION') || str_starts_with($tipo, 'CONSUMO')) {
            return 'RESERVA';
        } elseif ($tipo === 'AJUSTE_ASIGNACION_COMPRA' || $tipo === 'ENTRADA_AJUSTE_COMPRA') {
            return 'AJUSTE_COMPRA';
        } else {
            return 'AJUSTE';
        }
    }

    /**
     * Obtener motivo legible del movimiento
     */
    private function obtenerMotivoMovimiento(string $tipo): string
    {
        $tipos = [
            'ENTRADA_COMPRA'     => 'Compra',
            'ENTRADA_AJUSTE'     => 'Ajuste de inventario',
            'ENTRADA_AJUSTE_COMPRA' => 'Ajuste de lotes de compra',
            'AJUSTE_ASIGNACION_COMPRA' => 'Ajuste de cantidad en asignación de compra',
            'ENTRADA_DEVOLUCION' => 'Devolución de venta',
            'ENTRADA_TRANSFERENCIA' => 'Transferencia recibida',
            'SALIDA_VENTA'       => 'Venta',
            'SALIDA_MERMA'       => 'Merma',
            'SALIDA_AJUSTE'      => 'Ajuste de inventario',
            'SALIDA_TRANSFERENCIA' => 'Transferencia enviada',
            // ✅ NUEVO: Tipos de reserva
            'RESERVA_PROFORMA'   => 'Reserva de proforma',
            'LIBERACION_RESERVA' => 'Liberación de reserva',
            'CONSUMO_RESERVA'    => 'Consumo de reserva',  // ✅ NUEVO (2026-02-12): Consumo de reserva al convertir proforma
        ];

        return $tipos[$tipo] ?? 'Movimiento desconocido';
    }

    /**
     * Formulario de ajuste de inventario
     */
    public function ajusteForm(Request $request): Response
    {
        $empresaId = auth()->user()?->empresa_id;
        $perPage = in_array($request->integer('per_page', 15), [15, 30, 50], true) ? $request->integer('per_page', 15) : 15;
        $deEmpresa = fn () => AjusteInventario::whereHas('almacen', fn ($q) => $q->where('empresa_id', $empresaId));

        $query = $deEmpresa()->with(['almacen:id,nombre', 'user:id,name']);

        if ($request->integer('almacen_id')) {
            $query->where('almacen_id', $request->integer('almacen_id'));
        }
        $estado = strtolower((string) $request->string('estado'));
        if (in_array($estado, [AjusteInventario::ESTADO_PROCESADO, AjusteInventario::ESTADO_ANULADO], true)) {
            $query->where('estado', $estado);
        }
        // Sentido neto: solo con entradas / solo con salidas
        if ($request->string('sentido') == 'entrada') {
            $query->where('cantidad_entradas', '>', 0);
        } elseif ($request->string('sentido') == 'salida') {
            $query->where('cantidad_salidas', '>', 0);
        }
        if ($request->filled('fecha_desde')) {
            $query->whereDate('created_at', '>=', $request->date('fecha_desde'));
        }
        if ($request->filled('fecha_hasta')) {
            $query->whereDate('created_at', '<=', $request->date('fecha_hasta'));
        }
        if ($request->filled('search')) {
            $t = trim((string) $request->string('search'));
            $query->where(fn ($q) => $q->where('numero', 'ilike', "%{$t}%")
                ->orWhere('observacion', 'ilike', "%{$t}%")
                ->orWhereHas('movimientos.stockProductoHistorico.producto', fn ($p) => $p->where('nombre', 'ilike', "%{$t}%")->orWhere('sku', 'ilike', "%{$t}%")));
        }

        $ajustes = $query->orderByDesc('created_at')->orderByDesc('id')->paginate($perPage)->withQueryString();

        // Productos de cada ajuste de la página (para mostrarlos en la fila)
        $ids = $ajustes->getCollection()->pluck('id');
        $productos = MovimientoInventario::whereIn('ajuste_inventario_id', $ids)
            ->with(['stockProductoHistorico:id,producto_id', 'stockProductoHistorico.producto:id,nombre', 'tipoAjusteInventario:id,label'])
            ->get(['id', 'ajuste_inventario_id', 'stock_producto_id', 'tipo_ajuste_inventario_id'])
            ->groupBy('ajuste_inventario_id');

        $ajustes->getCollection()->transform(function ($a) use ($productos) {
            $movs = $productos->get($a->id, collect());
            $nombres = $movs->map(fn ($m) => $m->stockProductoHistorico?->producto?->nombre)->filter()->unique()->values();
            // La observación guarda "texto | Tipos: A, B" (y "| [ANULADO] ..." al anular)
            $partes = array_map('trim', explode(' | ', (string) $a->observacion));

            return [
                'id'                 => $a->id,
                'numero'             => $a->numero,
                'estado'             => $a->estado,
                'observacion'        => $partes[0] !== '' ? $partes[0] : null,
                'tipos'              => $movs->map(fn ($m) => $m->tipoAjusteInventario?->label)->filter()->unique()->values()
                    ->whenEmpty(fn () => collect(preg_match('/Tipos: ([^|]+)/', (string) $a->observacion, $mm) ? array_map('trim', explode(',', $mm[1])) : [])),
                'cantidad_productos' => (int) $a->cantidad_productos,
                'cantidad_entradas'  => (float) $a->cantidad_entradas,
                'cantidad_salidas'   => (float) $a->cantidad_salidas,
                'productos'          => $nombres->take(2)->values(),
                'productos_mas'      => max(0, $nombres->count() - 2),
                'created_at'         => $a->created_at?->toIso8601String(),
                'almacen'            => $a->almacen?->only(['id', 'nombre']),
                'user'               => $a->user?->only(['id', 'name']),
            ];
        });

        $inicioMes = now()->startOfMonth();
        $delMes = fn () => $deEmpresa()->where('estado', AjusteInventario::ESTADO_PROCESADO)->where('created_at', '>=', $inicioMes);

        return Inertia::render('inventario/ajuste', [
            'ajustes'      => $ajustes,
            'almacenes'    => Almacen::where('empresa_id', $empresaId)->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']),
            'estadisticas' => [
                'mes'          => $delMes()->count(),
                'entradas_mes' => (float) $delMes()->sum('cantidad_entradas'),
                'salidas_mes'  => (float) $delMes()->sum('cantidad_salidas'),
                'anulados'     => $deEmpresa()->where('estado', AjusteInventario::ESTADO_ANULADO)->count(),
            ],
            'filtros'      => (object) array_filter([
                'search'      => (string) $request->string('search'),
                'almacen_id'  => $request->integer('almacen_id') ?: null,
                'estado'      => $estado ?: null,
                'sentido'     => (string) $request->string('sentido'),
                'fecha_desde' => (string) $request->string('fecha_desde'),
                'fecha_hasta' => (string) $request->string('fecha_hasta'),
                'per_page'    => $perPage !== 15 ? $perPage : null,
            ]),
            'puede_anular' => (bool) auth()->user()?->hasAnyRole(['admin', 'Super Admin']),
        ]);
    }

    /**
     * Formulario para registrar un ajuste (los productos se buscan con /api/productos/buscar)
     * GET /inventario/ajuste/nuevo
     */
    public function ajusteCrearForm(): Response
    {
        return Inertia::render('inventario/ajustes/crear', [
            'almacenes' => Almacen::where('empresa_id', auth()->user()?->empresa_id)->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']),
            'tipos'     => TipoAjusteInventario::where('activo', true)->orderBy('label')->get(['id', 'label', 'descripcion', 'tipo_operacion']),
        ]);
    }

    /**
     * Ver detalle de un ajuste de inventario: por producto, de qué lotes entró/salió y el stock antes → después.
     * Si fue anulado, incluye la reversión (movimientos {numero}-REV).
     * GET /inventario/ajustes/{ajuste}
     */
    public function verAjuste($id): Response
    {
        // ✅ CRÍTICO: Solo ajustes de almacenes de la empresa del usuario
        $ajuste = AjusteInventario::whereHas('almacen', fn ($q) => $q->where('empresa_id', auth()->user()?->empresa_id))
            ->with([
                'almacen:id,nombre',
                'user:id,name',
                'userAnulacion:id,name',
                'movimientos' => fn ($q) => $q->with(['tipoAjusteInventario:id,label'])->orderBy('id'),
            ])
            ->findOrFail($id);

        $reversion = MovimientoInventario::where('numero_documento', $ajuste->numero . '-REV')->orderBy('id')->get();

        // Lotes que tocó cada movimiento (observacion.detalles_lotes); si no hay, el lote del movimiento
        $lotesDe = function ($mov) {
            $obs = json_decode((string) $mov->observacion, true) ?: [];
            $lotes = collect($obs['detalles_lotes'] ?? [])->filter(fn ($d) => ! empty($d['stock_producto_id']));

            return $lotes->isNotEmpty()
                ? $lotes->map(fn ($d) => [
                    'stock_producto_id' => (int) $d['stock_producto_id'],
                    'cantidad'          => (float) ($d['cantidad'] ?? 0),
                    'antes'             => isset($d['cantidad_total_anterior']) ? (float) $d['cantidad_total_anterior'] : (isset($d['cantidad_anterior']) ? (float) $d['cantidad_anterior'] : null),
                    'despues'           => isset($d['cantidad_total_posterior']) ? (float) $d['cantidad_total_posterior'] : (isset($d['cantidad_posterior']) ? (float) $d['cantidad_posterior'] : null),
                ])->values()
                : collect([['stock_producto_id' => (int) $mov->stock_producto_id, 'cantidad' => (float) $mov->cantidad, 'antes' => (float) $mov->cantidad_anterior, 'despues' => (float) $mov->cantidad_posterior]]);
        };

        $todos = $ajuste->movimientos->concat($reversion);
        $idsStock = $todos->flatMap(fn ($m) => $lotesDe($m)->pluck('stock_producto_id'))->merge($todos->pluck('stock_producto_id'))->filter()->unique();
        $stocks = StockProducto::withTrashed()->with(['producto:id,nombre,sku', 'sector:id,nombre'])->whereIn('id', $idsStock)
            ->get(['id', 'producto_id', 'sector_id', 'lote', 'fecha_vencimiento'])->keyBy('id');

        $loteInfo = fn ($l) => [
            'lote'     => $stocks->get($l['stock_producto_id'])?->lote,
            'vence'    => $stocks->get($l['stock_producto_id'])?->fecha_vencimiento?->format('Y-m-d'),
            'sector'   => $stocks->get($l['stock_producto_id'])?->sector?->nombre,
            'cantidad' => $l['cantidad'],
            'antes'    => $l['antes'],
            'despues'  => $l['despues'],
        ];

        // Stock del producto en el almacén (todos sus lotes): disponible_total + reservada_total; en registros viejos, cantidad_total
        $totalProducto = fn ($mov, $cuando) => $mov->{"disponible_total_{$cuando}"} !== null
            ? (float) $mov->{"disponible_total_{$cuando}"} + (float) $mov->{"reservada_total_{$cuando}"}
            : (float) ($mov->{"cantidad_total_{$cuando}"} ?? $mov->{"cantidad_{$cuando}"} ?? 0);

        // Ajustes viejos no guardaban el tipo en el movimiento: si la observación tiene un único "Tipos: X", se usa ese
        $tiposObs = preg_match('/Tipos: ([^|]+)/', (string) $ajuste->observacion, $mm) ? array_map('trim', explode(',', $mm[1])) : [];
        $tipoRespaldo = count($tiposObs) === 1 ? $tiposObs[0] : null;

        $detalles = $ajuste->movimientos->map(function ($mov) use ($lotesDe, $stocks, $loteInfo, $totalProducto, $tipoRespaldo) {
            $producto = $stocks->get($mov->stock_producto_id)?->producto;
            $obs = json_decode((string) $mov->observacion, true) ?: [];

            return [
                'id'          => $mov->id,
                'producto'    => $producto?->only(['id', 'nombre', 'sku']) ?? ['id' => $obs['producto_id'] ?? null, 'nombre' => $obs['producto_nombre'] ?? 'Producto eliminado', 'sku' => null],
                'tipo_ajuste' => $mov->tipoAjusteInventario?->label ?? $tipoRespaldo,
                'diferencia'  => (float) $mov->cantidad,
                // Totales del producto en el almacén (todos sus lotes)
                'antes'       => $totalProducto($mov, 'anterior'),
                'despues'     => $totalProducto($mov, 'posterior'),
                'lotes'       => $lotesDe($mov)->map($loteInfo)->values(),
            ];
        })->values();

        $reversionDetalles = $reversion->map(fn ($mov) => [
            'id'         => $mov->id,
            'producto'   => $stocks->get($mov->stock_producto_id)?->producto?->nombre ?? 'Producto',
            'diferencia' => (float) $mov->cantidad,
            'antes'      => $totalProducto($mov, 'anterior'),
            'despues'    => $totalProducto($mov, 'posterior'),
            'fecha'      => $mov->created_at?->toIso8601String(),
        ])->values();

        // La observación guarda "texto | Tipos: A, B | [ANULADO] por: ..."
        $partes = array_map('trim', explode(' | ', (string) $ajuste->observacion));

        return Inertia::render('inventario/ajustes/ver', [
            'ajuste' => [
                'id'                 => $ajuste->id,
                'numero'             => $ajuste->numero,
                'estado'             => $ajuste->estado,
                'observacion'        => $partes[0] !== '' ? $partes[0] : null,
                'created_at'         => $ajuste->created_at?->toIso8601String(),
                'cantidad_productos' => (int) $ajuste->cantidad_productos,
                'cantidad_entradas'  => (float) $ajuste->cantidad_entradas,
                'cantidad_salidas'   => (float) $ajuste->cantidad_salidas,
                'almacen'            => $ajuste->almacen?->only(['id', 'nombre']),
                'user'               => $ajuste->user?->only(['id', 'name']),
                'fecha_anulacion'    => $ajuste->fecha_anulacion?->toIso8601String(),
                'motivo_anulacion'   => $ajuste->motivo_anulacion,
                'user_anulacion'     => $ajuste->userAnulacion?->only(['id', 'name']),
                'detalles'           => $detalles,
                'reversion'          => $reversionDetalles,
            ],
            'puede_anular' => $ajuste->estado === AjusteInventario::ESTADO_PROCESADO && (bool) auth()->user()?->hasAnyRole(['admin', 'Super Admin']),
        ]);
    }

    /**
     * Formulario de merma de inventario - Histórico
     */
    public function mermaForm(Request $request): Response
    {
        $almacenId = $request->integer('almacen_id');
        $tipoMerma = $request->string('tipo_merma', ''); // Filtro por tipo de merma
        $perPage   = $request->integer('per_page', 15);

        $stockProductos = collect();
        if ($almacenId) {
            $stockProductos = StockProducto::where('almacen_id', $almacenId)
                ->withoutTrashed()
                ->with(['producto:id,nombre,sku,codigo_barras,codigo_qr', 'producto.codigosBarra', 'almacen:id,nombre'])
                ->orderBy('cantidad_disponible', 'desc')
                ->get();
        }

        // Obtener mermas realizadas desde tabla maestra MermaInventario
        $query = MermaInventario::with([
            'almacen:id,nombre',
            'user:id,name',
            'movimientos' => function ($q) {
                $q->with(['stockProducto.producto:id,nombre,sku']);
            },
        ]);

        // Filtrar por almacén si se proporciona
        if ($almacenId) {
            $query->where('almacen_id', $almacenId);
        }

        // Filtrar por tipo de merma si se proporciona
        if ($tipoMerma) {
            $query->where('tipo_merma', $tipoMerma);
        }

        $mermasInventario = $query
            ->orderBy('created_at', 'desc')
            ->paginate($perPage);

        // ✅ Transformar datos de la merma maestra para presentación
        $mermasInventario->getCollection()->transform(function ($merma) {
            if (!$merma) {
                return null;
            }

            return [
                'id'                  => $merma->id ?? null,
                'numero'              => $merma->numero ?? 'SIN NÚMERO',
                'almacen_id'          => $merma->almacen_id ?? null,
                'user_id'             => $merma->user_id ?? null,
                'tipo_merma'          => $merma->tipo_merma ?? 'SIN TIPO',
                'cantidad_productos'  => $merma->cantidad_productos ?? 0,
                'costo_total'         => (float) ($merma->costo_total ?? 0),
                'observacion'         => $merma->observacion ?? null,
                'estado'              => $merma->estadoClave(),
                'created_at'          => $merma->created_at ? $merma->created_at->toIso8601String() : now()->toIso8601String(),
                'updated_at'          => $merma->updated_at ? $merma->updated_at->toIso8601String() : now()->toIso8601String(),
                // ✅ Relaciones explícitamente incluidas
                'almacen'             => $merma->almacen ? [
                    'id'    => $merma->almacen->id,
                    'nombre' => $merma->almacen->nombre,
                ] : null,
                'user'                => $merma->user ? [
                    'id'   => $merma->user->id,
                    'name' => $merma->user->name,
                ] : null,
                // ✅ Movimientos asociados
                'movimientos'         => $merma->movimientos ? $merma->movimientos->map(function ($mov) {
                    return [
                        'id'            => $mov->id ?? null,
                        'cantidad'      => (float) ($mov->cantidad ?? 0),
                        'numero_documento' => $mov->numero_documento ?? '-',
                        'producto'      => $mov->stockProducto?->producto ? [
                            'id'     => $mov->stockProducto->producto->id,
                            'nombre' => $mov->stockProducto->producto->nombre,
                            'sku'    => $mov->stockProducto->producto->sku,
                        ] : null,
                    ];
                })->toArray() : [],
            ];
        })->filter(function ($item) {
            return $item !== null;
        });

        $almacenes = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);

        return Inertia::render('inventario/merma', [
            'almacenes'             => $almacenes,
            'stock_productos'       => $stockProductos,
            'almacen_seleccionado'  => $almacenId,
            'tipo_merma_filtro'     => $tipoMerma,
            'mermas_inventario'     => $mermasInventario,
        ]);
    }

    /**
     * Procesar ajuste de inventario (Web)
     */
    public function procesarAjuste(StoreAjusteInventarioRequest $request): RedirectResponse|JsonResponse
    {
        $ajustes = $request->validated()['ajustes'];

        try {
            // El almacén es el de los lotes ajustados (antes se usaba siempre el principal de la empresa y fallaba en los demás)
            $resultado = $this->procesarAjustesInventario($ajustes, $this->almacenDeAjustes($ajustes));
            $total = count($resultado['movimientos']);
            $numero = AjusteInventario::whereKey($resultado['ajuste_inventario_id'])->value('numero');
            $mensaje = "Ajuste {$numero} registrado: {$total} producto(s)";

            if ($request->wantsJson()) {
                return ApiResponse::success(['ajuste_inventario_id' => $resultado['ajuste_inventario_id'], 'numero' => $numero], $mensaje);
            }

            return redirect()->route('inventario.ajuste.form')
                ->with('success', $mensaje)
                ->with('ajuste_inventario_id', $resultado['ajuste_inventario_id']);
        } catch (\Exception $e) {
            Log::error('Error al procesar ajuste de inventario: ' . $e->getMessage(), ['ajustes' => $ajustes]);
            $mensaje = $e instanceof \Illuminate\Database\Eloquent\ModelNotFoundException
                ? 'El producto no existe. Recarga la página e intenta nuevamente.'
                : $e->getMessage();

            if ($request->wantsJson()) {
                return ApiResponse::error($mensaje, 422);
            }

            return redirect()->back()->withInput()->withErrors(['error' => $mensaje]);
        }
    }

    /**
     * Almacén de un grupo de ajustes (todos deben ser del mismo)
     */
    private function almacenDeAjustes(array $ajustes): int
    {
        $almacenes = StockProducto::whereIn('id', array_column($ajustes, 'stock_producto_id'))->distinct()->pluck('almacen_id');
        if ($almacenes->count() !== 1) {
            throw new \RuntimeException('Todos los productos del ajuste deben ser del mismo almacén.');
        }

        return (int) $almacenes->first();
    }

    /**
     * API: Procesar ajuste de inventario
     */
    public function procesarAjusteApi(StoreAjusteInventarioRequest $request): JsonResponse
    {
        try {
            $ajustes = $request->validated()['ajustes'];
            $resultado = $this->procesarAjustesInventario($ajustes, $this->almacenDeAjustes($ajustes));
            $movimientos = $resultado['movimientos'];
            $ajusteId = $resultado['ajuste_inventario_id'];

            return ApiResponse::success(
                [
                    'movimientos' => $movimientos,
                    'ajuste_inventario_id' => $ajusteId,
                ],
                'Se procesaron ' . count($movimientos) . ' ajustes de inventario'
            );
        } catch (\Exception $e) {
            return ApiResponse::error(
                'Error al procesar ajustes: ' . $e->getMessage(),
                500
            );
        }
    }

    /**
     * API: Procesar ajuste de inventario desde tabla editable
     * Ahora usa el método maestro-detalle con AjusteInventario cabecera
     */
    public function procesarAjusteTabla(Request $request): JsonResponse
    {
        try {
            // Validar datos básicos
            $validated = $request->validate([
                'almacen_id' => 'required|integer|exists:almacenes,id',
                'ajustes' => 'required|array|min:1',
                'ajustes.*.stock_producto_id' => 'required|integer',
                'ajustes.*.nueva_cantidad' => 'required|numeric|min:0',
                'ajustes.*.observacion' => 'nullable|string|max:500',
                'ajustes.*.tipo_ajuste' => 'nullable|in:entrada,salida',
                'ajustes.*.tipo_ajuste_inventario_id' => 'nullable|integer|exists:tipos_ajuste_inventario,id',
            ], [
                'almacen_id.required' => 'El almacén es requerido',
                'almacen_id.exists' => 'El almacén no existe',
                'ajustes.required' => 'Debes agregar al menos un ajuste',
                'ajustes.min' => 'Debes agregar al menos un ajuste',
                'ajustes.*.stock_producto_id.required' => 'El producto es requerido en todas las filas',
                'ajustes.*.nueva_cantidad.required' => 'La cantidad es requerida',
                'ajustes.*.nueva_cantidad.numeric' => 'La cantidad debe ser un número',
                'ajustes.*.nueva_cantidad.min' => 'La cantidad no puede ser negativa',
            ]);

            // ✅ CRÍTICO: Validar que todos los stock_productos pertenecen al almacén seleccionado
            $stockIds = array_column($validated['ajustes'], 'stock_producto_id');
            $stockProductos = StockProducto::whereIn('id', $stockIds)
                ->where('almacen_id', $validated['almacen_id'])
                ->pluck('id')
                ->toArray();

            if (count($stockProductos) !== count($stockIds)) {
                $faltantes = array_diff($stockIds, $stockProductos);
                \Log::warning('Productos no pertenecen al almacén seleccionado', [
                    'almacen_id' => $validated['almacen_id'],
                    'stock_ids_faltantes' => $faltantes,
                ]);
                return ApiResponse::error(
                    'Los productos [' . implode(', ', $faltantes) . '] no pertenecen al almacén seleccionado',
                    422
                );
            }

            // ✅ CRÍTICO: Pasar almacen_id al método privado para obtener cantidades correctas
            $resultado = $this->procesarAjustesInventario($validated['ajustes'], $validated['almacen_id']);

            // El resultado ya contiene movimientos + ajuste_inventario_id
            return ApiResponse::success(
                [
                    'movimientos' => $resultado['movimientos'],
                    'ajuste_inventario_id' => $resultado['ajuste_inventario_id'],
                ],
                'Se procesaron ' . count($resultado['movimientos']) . ' ajustes de inventario exitosamente'
            );
        } catch (\Illuminate\Validation\ValidationException $e) {
            return ApiResponse::error(
                'Error en los datos: ' . json_encode($e->errors()),
                422
            );
        } catch (\Exception $e) {
            \Log::error('Error al procesar ajuste de tabla:', [
                'error' => $e->getMessage(),
                'ajustes' => $request->input('ajustes'),
                'almacen_id' => $request->input('almacen_id'),
            ]);

            return ApiResponse::error(
                'Error al procesar ajustes: ' . $e->getMessage(),
                500
            );
        }
    }

    /**
     * ✅ REFACTORIZADO (2026-03-27): Método privado compartido para procesar ajustes AGRUPADOS
     *
     * Ahora usa AjusteDistribucionService para crear movimientos AGRUPADOS por producto
     * En lugar de UN movimiento por lote, crea UN movimiento por producto
     *
     * @param array $ajustes Array de ajustes a procesar
     * @param int|null $almacenId ID del almacén (si null, usa el del usuario autenticado)
     * @return array Array de movimientos creados (AGRUPADOS por producto)
     * @throws \Exception Si hay error al procesar
     */
    private function procesarAjustesInventario(array $ajustes, ?int $almacenId = null): array
    {
        $movimientos = [];
        $ajusteInventarioId = null;

        DB::transaction(function () use ($ajustes, &$movimientos, &$ajusteInventarioId, $almacenId) {
            // ✅ CRÍTICO: Usar almacén del parámetro, o caer back al del usuario
            $almacenSeleccionado = $almacenId ?? auth()->user()->empresa->almacen_id ?? 1;

            // Contadores para el ajuste maestro
            $cantidadEntradas = 0;
            $cantidadSalidas = 0;
            $cantidadProductos = count($ajustes);

            // ✅ NUEVO: Recolectar tipos de ajuste y observación general
            $tiposAjusteResumen = [];
            $observacionGeneral = $ajustes[0]['observacion'] ?? 'Ajuste de inventario';

            // Crear el registro maestro de AjusteInventario (sin número aún)
            $ajuste = AjusteInventario::create([
                'numero' => 'TEMP',
                'almacen_id' => $almacenSeleccionado,
                'user_id' => auth()->id(),
                'cantidad_entradas' => 0,
                'cantidad_salidas' => 0,
                'cantidad_productos' => $cantidadProductos,
                'observacion' => $observacionGeneral,
                'estado' => AjusteInventario::ESTADO_PROCESADO,
            ]);

            $ajusteInventarioId = $ajuste->id;

            // Generar número usando el ID del registro recién creado
            $numeroFinal = AjusteInventario::generarNumero($ajusteInventarioId);
            $ajuste->update(['numero' => $numeroFinal]);

            Log::info('✅ [InventarioController] Ajuste maestro creado', [
                'ajuste_id' => $ajusteInventarioId,
                'ajuste_numero' => $numeroFinal,
                'cantidad_detalles' => count($ajustes),
            ]);

            // ✅ REFACTORIZADO (2026-03-27): Usar servicio centralizado para registrar movimientos AGRUPADOS
            try {
                $movimientos = $this->ajusteDistribucionService->registrarAjustesAgrupados(
                    ajustes: $ajustes,
                    numeroAjuste: $numeroFinal,
                    almacenId: $almacenSeleccionado,
                    usuarioId: auth()->id() ?? 1,
                    ajusteId: $ajusteInventarioId  // ✅ NUEVO (2026-06-29): Pasar ajuste_id para referencia_id
                );

                Log::info('✅ [InventarioController] Movimientos agrupados registrados', [
                    'ajuste_numero' => $numeroFinal,
                    'movimientos_creados' => count($movimientos),
                    'nota' => 'Movimientos AGRUPADOS por producto (no por lote)',
                ]);
            } catch (\Exception $e) {
                Log::error('❌ [InventarioController] Error al registrar movimientos agrupados', [
                    'ajuste_numero' => $numeroFinal,
                    'error' => $e->getMessage(),
                ]);
                throw $e;
            }

            // ✅ Asociar movimientos al ajuste maestro y contar entradas/salidas
            foreach ($movimientos as $movimiento) {
                $movimiento->update(['ajuste_inventario_id' => $ajusteInventarioId]);

                // Contar entradas y salidas según tipo de movimiento
                if ($movimiento->tipo === MovimientoInventario::TIPO_ENTRADA_AJUSTE) {
                    $cantidadEntradas += abs($movimiento->cantidad);
                } else {
                    $cantidadSalidas += abs($movimiento->cantidad);
                }
            }

            // ✅ Recolectar tipos de ajuste desde los detalles originales para observación
            foreach ($ajustes as $ajusteItem) {
                $tipoAjusteInventarioId = $ajusteItem['tipo_ajuste_inventario_id'] ?? $ajusteItem['tipo_ajuste_id'] ?? null;
                if ($tipoAjusteInventarioId) {
                    $tipoAjuste = TipoAjusteInventario::find($tipoAjusteInventarioId);
                    if ($tipoAjuste && !in_array($tipoAjuste->label, $tiposAjusteResumen)) {
                        $tiposAjusteResumen[] = $tipoAjuste->label;
                    }
                }
            }

            // Construir observación final
            $observacionFinal = $observacionGeneral;
            if (!empty($tiposAjusteResumen)) {
                $observacionFinal .= ' | Tipos: ' . implode(', ', $tiposAjusteResumen);
            }

            // Actualizar el ajuste maestro con los totales reales
            $ajuste->update([
                'cantidad_entradas' => $cantidadEntradas,
                'cantidad_salidas' => $cantidadSalidas,
                'observacion' => $observacionFinal,
            ]);

            Log::info('✅ [InventarioController] Ajuste finalizado', [
                'ajuste_numero' => $numeroFinal,
                'cantidad_entradas' => $cantidadEntradas,
                'cantidad_salidas' => $cantidadSalidas,
            ]);
        });

        // Retornar tanto movimientos como ajuste_inventario_id
        return [
            'movimientos' => $movimientos,
            'ajuste_inventario_id' => $ajusteInventarioId,
        ];
    }

    /**
     * API: Listar movimientos de inventario
     */
    public function movimientosApi(Request $request): JsonResponse
    {
        $perPage     = $request->integer('per_page', 15);
        $almacenId   = $request->integer('almacen_id') ?: null;
        $productoId  = $request->integer('producto_id') ?: null;
        $tipo        = $request->filled('tipo') ? $request->string('tipo') : null;
        $fechaInicio = $request->date('fecha_inicio');
        $fechaFin    = $request->date('fecha_fin');

        $movimientos = MovimientoInventario::with([
            'stockProducto.producto:id,nombre,sku',
            'stockProducto.producto.codigoPrincipal:id,codigo',
            'stockProducto.almacen:id,nombre',
            'user:id,name',
        ])
            ->when($almacenId, fn($q) => $q->whereHas('stockProducto', fn($sq) => $sq->where('almacen_id', $almacenId)))
            ->when($productoId, fn($q) => $q->whereHas('stockProducto', fn($sq) => $sq->where('producto_id', $productoId)))
            ->when($tipo, fn($q) => $q->where('tipo', $tipo))
            ->when($fechaInicio, fn($q) => $q->whereDate('fecha', '>=', $fechaInicio))
            ->when($fechaFin, fn($q) => $q->whereDate('fecha', '<=', $fechaFin))
            // ✅ ORDENAMIENTO (2026-02-11): Ordenar por created_at DESC (más recientes primero)
            ->orderByDesc('created_at')
            ->paginate($perPage);

        return ApiResponse::success($movimientos);
    }

    /**
     * API: Obtener todos los movimientos sin paginación (para impresión/exportación)
     */
    public function movimientosParaImpresion(Request $request): JsonResponse
    {
        $almacenId   = $request->integer('almacen_id') ?: null;
        $productoId  = $request->integer('producto_id') ?: null;
        $tipo        = $request->filled('tipo') ? $request->string('tipo') : null;
        $fechaInicio = $request->date('fecha_inicio');
        $fechaFin    = $request->date('fecha_fin');

        \Log::info('📋 [movimientosParaImpresion] Parámetros recibidos:', [
            'almacen_id'   => $almacenId,
            'producto_id'  => $productoId,
            'tipo'         => $tipo,
            'fecha_inicio' => $fechaInicio?->format('Y-m-d'),
            'fecha_fin'    => $fechaFin?->format('Y-m-d'),
        ]);

        $query = MovimientoInventario::with([
            'stockProducto.producto:id,nombre,sku',
            'stockProducto.producto.codigoPrincipal:id,codigo',
            'stockProducto.almacen:id,nombre',
            'user:id,name',
        ])
            ->when($almacenId, fn($q) => $q->whereHas('stockProducto', fn($sq) => $sq->where('almacen_id', $almacenId)))
            ->when($productoId, fn($q) => $q->whereHas('stockProducto', fn($sq) => $sq->where('producto_id', $productoId)))
            ->when($tipo, fn($q) => $q->where('tipo', $tipo))
            ->when($fechaInicio, fn($q) => $q->whereDate('fecha', '>=', $fechaInicio))
            ->when($fechaFin, fn($q) => $q->whereDate('fecha', '<=', $fechaFin))
            // ✅ ORDENAMIENTO (2026-02-11): Ordenar por created_at DESC (más recientes primero)
            ->orderByDesc('created_at');

        // Log de query sin ejecutar
        \Log::info('📋 [movimientosParaImpresion] Query SQL:', ['sql' => $query->toSql(), 'bindings' => $query->getBindings()]);

        $movimientos = $query->get();

        \Log::info('📋 [movimientosParaImpresion] Resultados obtenidos:', ['cantidad' => $movimientos->count()]);

        return ApiResponse::success($movimientos, 'Movimientos obtenidos');
    }

    /**
     * API: Crear movimiento manual de inventario
     */
    public function crearMovimiento(CreateMovimientoRequest $request): JsonResponse
    {
        // Data already validated by CreateMovimientoRequest
        $data = $request->validated();

        try {
            $stockProducto = StockProducto::findOrFail($data['stock_producto_id']);

            $movimiento = MovimientoInventario::registrar(
                $stockProducto,
                $data['cantidad'],
                $data['tipo'],
                $data['observacion']
            );

            return ApiResponse::success(
                $movimiento->load(['stockProducto.producto', 'stockProducto.almacen', 'user']),
                'Movimiento registrado exitosamente'
            );

        } catch (\Exception $e) {
            return ApiResponse::error(
                'Error al registrar movimiento: ' . $e->getMessage(),
                500
            );
        }
    }

    /**
     * API: Buscar productos para ajustes
     */
    public function buscarProductos(Request $request): JsonResponse
    {
        $q         = $request->string('q');
        $almacenId = $request->integer('almacen_id');

        if (! $q || strlen($q) < 2) {
            return ApiResponse::success([]);
        }

        $searchLower = strtolower($q);
        $productos   = Producto::whereRaw('LOWER(nombre) like ?', ["%$searchLower%"])
            ->where('activo', true)
            ->with(['stock' => function ($query) use ($almacenId) {
                if ($almacenId) {
                    $query->where('almacen_id', $almacenId);
                }
                $query->with('almacen');
            }])
            ->limit(20)
            ->get();

        return ApiResponse::success($productos);
    }

    /**
     * API: Obtener stock de un producto específico
     */
    public function stockProducto(Producto $producto, Request $request): JsonResponse
    {
        $almacenId = $request->integer('almacen_id');

        $stock = $producto->stock()
            ->when($almacenId, fn($q) => $q->where('almacen_id', $almacenId))
            ->with('almacen')
            ->get();

        return ApiResponse::success([
            'producto'          => [
                'id'           => $producto->id,
                'nombre'       => $producto->nombre,
                'stock_minimo' => $producto->stock_minimo,
                'stock_maximo' => $producto->stock_maximo,
                'stock_total'  => $producto->stockTotal(),
                'stock_bajo'   => $producto->stockBajo(),
            ],
            'stock_por_almacen' => $stock,
        ]);
    }

    /**
     * Página de reportes de inventario
     */
    public function reportes(): Response
    {
        $categorias = Categoria::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);
        $almacenes  = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre']);

        return Inertia::render('inventario/reportes', [
            'categorias' => $categorias,
            'almacenes'  => $almacenes,
        ]);
    }

    /**
     * Listado de transferencias entre almacenes
     * ✅ MEJORADO: Filtra solo transferencias de la empresa del usuario autenticado
     */
    public function transferencias(Request $request): Response
    {
        $empresaId = auth()->user()->empresa_id;

        // Solo transferencias entre almacenes de la empresa del usuario
        $deLaEmpresa = fn () => TransferenciaInventario::query()
            ->whereHas('almacenOrigen', fn ($q) => $q->where('empresa_id', $empresaId))
            ->whereHas('almacenDestino', fn ($q) => $q->where('empresa_id', $empresaId));

        // Filtros comunes (todo menos el estado, para que los contadores por estado respeten el resto)
        $aplicarFiltros = function ($query) use ($request) {
            if ($request->filled('search')) {
                $t = trim((string) $request->string('search'));
                $query->where(function ($q) use ($t) {
                    $q->where('numero', 'ilike', "%{$t}%")
                      ->orWhere('observaciones', 'ilike', "%{$t}%")
                      ->orWhereHas('detalles.producto', fn ($p) => $p->where('nombre', 'ilike', "%{$t}%")->orWhere('sku', 'ilike', "%{$t}%"));
                });
            }
            if ($request->filled('almacen_origen')) {
                $query->where('almacen_origen_id', $request->integer('almacen_origen'));
            }
            if ($request->filled('almacen_destino')) {
                $query->where('almacen_destino_id', $request->integer('almacen_destino'));
            }
            if ($request->filled('almacen_id')) {
                $query->porAlmacen($request->integer('almacen_id'));
            }
            if ($request->filled('fecha_desde')) {
                $query->whereDate('fecha', '>=', (string) $request->string('fecha_desde'));
            }
            if ($request->filled('fecha_hasta')) {
                $query->whereDate('fecha', '<=', (string) $request->string('fecha_hasta'));
            }

            return $query;
        };

        $query = $aplicarFiltros($deLaEmpresa())->with([
            'almacenOrigen:id,nombre',
            'almacenDestino:id,nombre',
            'usuario:id,name',
        ]);

        $porEstado = $aplicarFiltros($deLaEmpresa())
            ->selectRaw('estado, count(*) as total')
            ->groupBy('estado')
            ->pluck('total', 'estado');

        $estado = (string) $request->string('estado');
        if ($estado !== '' && $estado !== 'todos') {
            $query->porEstado($estado);
        }

        $transferencias = $query->orderByDesc('fecha')
            ->orderByDesc('id')
            ->paginate(15)
            ->withQueryString();

        $almacenes = Almacen::where('empresa_id', $empresaId)
            ->where('activo', true)
            ->orderBy('nombre')
            ->get(['id', 'nombre']);

        return Inertia::render('inventario/transferencias/index', [
            'transferencias' => $transferencias,
            'almacenes'      => $almacenes,
            'porEstado'      => [
                'BORRADOR'  => (int) ($porEstado['BORRADOR'] ?? 0),
                'ENVIADO'   => (int) ($porEstado['ENVIADO'] ?? 0),
                'RECIBIDO'  => (int) ($porEstado['RECIBIDO'] ?? 0),
                'CANCELADO' => (int) ($porEstado['CANCELADO'] ?? 0),
            ],
            'filtros'        => $request->only(['search', 'estado', 'almacen_origen', 'almacen_destino', 'fecha_desde', 'fecha_hasta']),
        ]);
    }

    /**
     * La transferencia debe ser entre almacenes de la empresa del usuario (si no, 404: no revelar que existe)
     */
    private function asegurarTransferenciaDeLaEmpresa(TransferenciaInventario $transferencia): void
    {
        $empresaId = auth()->user()?->empresa_id;
        $propios = Almacen::whereIn('id', [$transferencia->almacen_origen_id, $transferencia->almacen_destino_id])
            ->where('empresa_id', $empresaId)
            ->count();

        $esperados = $transferencia->almacen_origen_id === $transferencia->almacen_destino_id ? 1 : 2;
        abort_unless($propios === $esperados, 404);
    }

    /**
     * Crear nueva transferencia de inventario
     */
    public function crearTransferencia(StoreTransferenciaInventarioRequest $request): RedirectResponse
    {
        $data = $request->validated();

        try {
            $transferencia = DB::transaction(function () use ($data) {
                // Generar número
                $ultimoNumero = TransferenciaInventario::max('numero') ?? 'TRF-000000';
                $numero       = (int) substr($ultimoNumero, 4);
                $nuevoNumero  = 'TRF-' . str_pad($numero + 1, 6, '0', STR_PAD_LEFT);

                // Crear transferencia
                $transferencia = TransferenciaInventario::create([
                    'numero'             => $nuevoNumero,
                    'fecha'              => now(),
                    'almacen_origen_id'  => $data['almacen_origen_id'],
                    'almacen_destino_id' => $data['almacen_destino_id'],
                    'usuario_id'         => Auth::id(),
                    'estado'             => TransferenciaInventario::ESTADO_BORRADOR,
                    'vehiculo_id'        => $data['vehiculo_id'] ?? null,
                    'chofer_id'          => $data['chofer_id'] ?? null,
                    'observaciones'      => $data['observaciones'] ?? null,
                    'total_productos'    => count($data['detalles']),
                    'total_cantidad'     => array_sum(array_column($data['detalles'], 'cantidad')),
                ]);

                // Crear detalles
                foreach ($data['detalles'] as $detalle) {
                    DetalleTransferenciaInventario::create([
                        'transferencia_id'  => $transferencia->id,
                        'producto_id'       => $detalle['producto_id'],
                        'cantidad'          => $detalle['cantidad'],
                        'lote'              => $detalle['lote'] ?? null,
                        'fecha_vencimiento' => $detalle['fecha_vencimiento'] ?? null,
                    ]);
                }

                // ✅ NUEVO: Ejecutar automáticamente ENVIAR + RECIBIR
                // Esto hace la transferencia inmediatamente sin pasos intermedios
                $transferencia->enviar();
                $transferencia->recibir();

                return $transferencia;
            });

            return redirect()
                ->route('inventario.transferencias.show', $transferencia)
                ->with('success', "✅ Transferencia {$transferencia->numero} completada exitosamente. Stock actualizado en ambos almacenes.");

        } catch (\Exception $e) {
            return redirect()
                ->back()
                ->withInput()
                ->withErrors(['error' => 'Error al crear transferencia: ' . $e->getMessage()]);
        }
    }

    /**
     * Registrar merma de inventario
     */
    public function registrarMerma(StoreMermaRequest $request): JsonResponse
    {
        $data = $request->validated();

        // ✅ Si el tipo requiere aprobación y el usuario no puede aprobar, la merma queda PENDIENTE sin tocar stock.
        // Quien tiene inventario.mermas.aprobar (manager, MANAGER_TIENDA, Super Admin) la deja aprobada directamente.
        $tipoMerma = TipoMerma::where('clave', $data['tipo_merma'])->first();
        $quedaPendiente = (bool) $tipoMerma?->requiere_aprobacion && ! $request->user()->can('inventario.mermas.aprobar');

        try {
            DB::beginTransaction();

            Log::info('🟠 [REGISTRAR MERMA] INICIO', [
                'almacen_id'      => $data['almacen_id'],
                'tipo_merma'      => $data['tipo_merma'],
                'total_productos' => count($data['productos']),
                'queda_pendiente' => $quedaPendiente,
            ]);

            // PASO 1: Crear registro maestro en mermas_inventario
            // Concatenar motivo específico + observaciones
            $observacionCompleta = $data['motivo'];
            if (!empty($data['observaciones'])) {
                $observacionCompleta .= "\n\n📝 Observaciones adicionales:\n" . $data['observaciones'];
            }

            $mermaInventario = MermaInventario::create([
                'numero'               => 'TEMP',
                'almacen_id'           => $data['almacen_id'],
                'user_id'              => auth()->id(),
                'tipo_merma'           => $data['tipo_merma'],
                'cantidad_productos'   => count($data['productos']),
                // Pendiente: costo estimado con lo ingresado; se recalcula al descontar el stock
                'costo_total'          => collect($data['productos'])->sum(fn($p) => (float) $p['cantidad'] * (float) ($p['costo_unitario'] ?? 0)),
                'observacion'          => $observacionCompleta,
                'productos_pendientes' => $quedaPendiente ? $data['productos'] : null,
                'estado'               => $quedaPendiente ? MermaInventario::ESTADO_PENDIENTE : MermaInventario::ESTADO_PROCESADO,
                'aprobado_por_id'      => $quedaPendiente ? null : auth()->id(),
                'fecha_aprobacion'     => $quedaPendiente ? null : now(),
            ]);

            $numeroMerma = MermaInventario::generarNumero($mermaInventario->id);
            $mermaInventario->update(['numero' => $numeroMerma]);

            // PASO 2: Descontar stock (solo si no queda pendiente de aprobación)
            $movimientosRegistrados = [];
            if (! $quedaPendiente) {
                try {
                    $movimientosRegistrados = $this->aplicarMerma($mermaInventario, $data['productos'], $data['motivo']);
                } catch (\Exception $e) {
                    DB::rollBack();
                    Log::error('❌ [REGISTRAR MERMA] Error al registrar mermas agrupadas', [
                        'error' => $e->getMessage(),
                    ]);
                    return ApiResponse::error(
                        'Error al registrar merma: ' . $e->getMessage(),
                        422
                    );
                }
            }

            DB::commit();

            Log::info('🟢 [REGISTRAR MERMA] COMPLETADO', [
                'merma_id'          => $mermaInventario->id,
                'numero'            => $numeroMerma,
                'estado'            => $mermaInventario->estado,
                'total_movimientos' => count($movimientosRegistrados),
                'costo_total'       => $mermaInventario->costo_total,
            ]);

            return ApiResponse::success(
                [
                    'merma_inventario_id' => $mermaInventario->id,
                    'numero_merma'        => $numeroMerma,
                    'estado'              => $mermaInventario->estadoClave(),
                    'movimientos'         => MovimientoInventario::where('merma_inventario_id', $mermaInventario->id)
                        ->with(['stockProducto.producto', 'stockProducto.almacen'])
                        ->get(),
                    'costo_total'         => (float) $mermaInventario->costo_total,
                    'cantidad_productos'  => count($data['productos']),
                ],
                $quedaPendiente ? 'Merma registrada, pendiente de aprobación' : 'Merma registrada exitosamente'
            );

        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('❌ [REGISTRAR MERMA] ERROR', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            return ApiResponse::error(
                'Error al registrar merma: ' . $e->getMessage(),
                500
            );
        }
    }

    /**
     * Descontar el stock de una merma (FIFO por lote) y asociar los movimientos a ella.
     * Se usa al registrar una merma que no requiere aprobación y al aprobar una pendiente.
     * Debe llamarse dentro de una transacción.
     */
    private function aplicarMerma(MermaInventario $merma, array $productos, string $motivo): array
    {
        $resultado = $this->mermaDistribucionService->registrarMermasAgrupadas(
            productos: $productos,
            numeroMerma: $merma->numero,
            almacenId: $merma->almacen_id,
            motivo: $motivo,
            usuarioId: auth()->id() ?? 1
        );

        $estadoAprobadoId = EstadoMerma::where('clave', 'APROBADO')->value('id');

        foreach ($resultado['movimientos'] as $movimiento) {
            $movimiento->update([
                'merma_inventario_id' => $merma->id,
                'numero_documento'    => $merma->numero,
                'estado_merma_id'     => $estadoAprobadoId,
            ]);
        }

        $merma->update(['costo_total' => $resultado['costo_total']]);

        return $resultado['movimientos'];
    }

    /**
     * Mostrar formulario para crear transferencia
     * ✅ MEJORADO: Solo muestra almacenes de la empresa del usuario autenticado
     */
    public function formularioCrearTransferencia(): Response
    {
        $empresaId = auth()->user()->empresa_id;

        // ✅ CRÍTICO: Filtrar almacenes por empresa_id del usuario
        $almacenes = Almacen::where('empresa_id', $empresaId)
            ->where('activo', true)
            ->select('id', 'nombre', 'direccion', 'ubicacion_fisica', 'requiere_transporte_externo')
            ->get();

        // ✅ OPTIMIZACIÓN (2026-09-05): Productos se cargan via API /api/productos/buscar
        // No se envían en el page load inicial para mejorar performance
        return Inertia::render('inventario/transferencias/crear', [
            'almacenes' => $almacenes,
        ]);
    }

    /**
     * Ver detalles de una transferencia
     */
    public function verTransferencia(TransferenciaInventario $transferencia): Response
    {
        $this->asegurarTransferenciaDeLaEmpresa($transferencia);

        $transferencia->load([
            'almacenOrigen:id,nombre',
            'almacenDestino:id,nombre',
            'creadoPor:id,name',
            'detalles.producto:id,nombre,sku,unidad_medida_id',
            'detalles.producto.unidad:id,nombre,codigo',
        ]);

        // Movimientos de stock que generó (de qué lote/sector salió y a cuál entró), incluida la devolución si se canceló
        // withTrashed: el registro de stock pudo borrarse después (p. ej. al quedar en cero) y el historial debe verse igual
        $movimientos = MovimientoInventario::with(['stockProducto' => fn ($q) => $q->withTrashed()->select('id', 'producto_id', 'almacen_id', 'sector_id', 'lote', 'fecha_vencimiento'), 'stockProducto.almacen:id,nombre', 'stockProducto.sector:id,nombre', 'stockProducto.producto:id,nombre'])
            ->whereIn('numero_documento', [$transferencia->numero, "CANCEL-{$transferencia->numero}"])
            ->orderBy('fecha')
            ->orderBy('id')
            ->get()
            ->map(fn ($m) => [
                'id'       => $m->id,
                'tipo'     => $m->tipo,
                'cantidad' => (float) $m->cantidad,
                'fecha'    => $m->fecha,
                'producto' => $m->stockProducto?->producto?->nombre,
                'almacen'  => $m->stockProducto?->almacen?->nombre,
                'sector'   => $m->stockProducto?->sector?->nombre,
                'lote'     => $m->stockProducto?->lote,
                'vence'    => $m->stockProducto?->fecha_vencimiento?->format('Y-m-d'),
            ]);

        $user = auth()->user();
        $estado = $transferencia->estado;

        return Inertia::render('inventario/transferencias/ver', [
            'transferencia' => $transferencia,
            'movimientos'   => $movimientos,
            'puede'         => [
                'editar'   => $estado === TransferenciaInventario::ESTADO_BORRADOR && $user->can('inventario.transferencias.edit'),
                'enviar'   => $estado === TransferenciaInventario::ESTADO_BORRADOR && $user->can('inventario.transferencias.enviar'),
                'recibir'  => $estado === TransferenciaInventario::ESTADO_ENVIADO && $user->can('inventario.transferencias.recibir'),
                'cancelar' => in_array($estado, [TransferenciaInventario::ESTADO_BORRADOR, TransferenciaInventario::ESTADO_ENVIADO], true) && $user->can('inventario.transferencias.cancelar'),
            ],
        ]);
    }

    /**
     * Enviar transferencia
     */
    public function enviarTransferencia(Request $request, TransferenciaInventario $transferencia): JsonResponse
    {
        $this->asegurarTransferenciaDeLaEmpresa($transferencia);

        try {
            $transferencia->enviar();

            return ApiResponse::success(
                $transferencia->load(['almacenOrigen', 'almacenDestino']),
                'Transferencia enviada exitosamente'
            );

        } catch (\Exception $e) {
            return ApiResponse::error(
                'Error al enviar transferencia: ' . $e->getMessage(),
                400
            );
        }
    }

    /**
     * Recibir transferencia
     */
    public function recibirTransferencia(Request $request, TransferenciaInventario $transferencia): JsonResponse
    {
        $this->asegurarTransferenciaDeLaEmpresa($transferencia);

        try {
            $transferencia->recibir();

            return ApiResponse::success(
                $transferencia->load(['almacenOrigen', 'almacenDestino']),
                'Transferencia recibida exitosamente'
            );

        } catch (\Exception $e) {
            return ApiResponse::error(
                'Error al recibir transferencia: ' . $e->getMessage(),
                400
            );
        }
    }

    /**
     * Cancelar transferencia
     */
    public function cancelarTransferencia(Request $request, TransferenciaInventario $transferencia): JsonResponse
    {
        $this->asegurarTransferenciaDeLaEmpresa($transferencia);

        $data = $request->validate([
            'motivo_cancelacion' => ['required', 'string', 'max:500'],
        ]);

        try {
            $transferencia->cancelar($data['motivo_cancelacion']);

            return ApiResponse::success(
                $transferencia->load(['almacenOrigen', 'almacenDestino']),
                'Transferencia cancelada exitosamente'
            );

        } catch (\Exception $e) {
            return ApiResponse::error(
                'Error al cancelar transferencia: ' . $e->getMessage(),
                400
            );
        }
    }

    /**
     * Listar mermas
     */
    public function mermas(Request $request): Response
    {
        $almacenId = $request->integer('almacen_id', 0);
        $tipoMerma = (string) $request->string('tipo_merma', '');
        $perPage   = $request->integer('per_page', 15);
        $perPage   = in_array($perPage, [15, 30, 50], true) ? $perPage : 15;

        // Solo mermas de almacenes de la empresa del usuario
        $userEmpresaId = auth()->user()?->empresa_id;
        $mermasEmpresa = fn() => MermaInventario::whereHas('almacen', function ($q) use ($userEmpresaId) {
            $q->where('empresa_id', $userEmpresaId);
        });

        $query = $mermasEmpresa()->with([
            'almacen:id,nombre',
            'user:id,name',
            'movimientos' => function ($q) {
                $q->with(['stockProducto' => fn ($s) => $s->withTrashed()->select('id', 'producto_id'), 'stockProducto.producto:id,nombre,sku']);
            },
        ]);

        if ($almacenId > 0) {
            $query->where('almacen_id', $almacenId);
        }

        if ($tipoMerma !== '') {
            $query->where('tipo_merma', $tipoMerma);
        }

        // Estado (PENDIENTE / APROBADO / RECHAZADO)
        $estadoFiltro = match (strtoupper((string) $request->string('estado', ''))) {
            'PENDIENTE' => MermaInventario::ESTADO_PENDIENTE,
            'APROBADO'  => MermaInventario::ESTADO_PROCESADO,
            'RECHAZADO' => MermaInventario::ESTADO_RECHAZADO,
            default     => null,
        };
        if ($estadoFiltro) {
            $query->where('estado', $estadoFiltro);
        }

        if ($request->filled('fecha_desde')) {
            $query->whereDate('created_at', '>=', $request->date('fecha_desde'));
        }
        if ($request->filled('fecha_hasta')) {
            $query->whereDate('created_at', '<=', $request->date('fecha_hasta'));
        }

        // Búsqueda: número, motivo/observación o producto (de los movimientos o de los productos pendientes)
        if ($request->filled('search')) {
            $t = trim((string) $request->string('search'));
            $query->where(function ($q) use ($t) {
                $q->where('numero', 'ilike', "%{$t}%")
                  ->orWhere('observacion', 'ilike', "%{$t}%")
                  ->orWhereHas('movimientos.stockProducto.producto', fn ($p) => $p->where('nombre', 'ilike', "%{$t}%")->orWhere('sku', 'ilike', "%{$t}%"));
                $ids = Producto::where('empresa_id', auth()->user()?->empresa_id)
                    ->where(fn ($p) => $p->where('nombre', 'ilike', "%{$t}%")->orWhere('sku', 'ilike', "%{$t}%"))
                    ->limit(200)->pluck('id');
                foreach ($ids as $id) {
                    $q->orWhereJsonContains('productos_pendientes', [['producto_id' => (int) $id]]);
                }
            });
        }

        $mermasData = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage)
            ->withQueryString();

        // Nombres de los productos de las pendientes (aún sin movimientos)
        $idsPendientes = $mermasData->getCollection()
            ->flatMap(fn ($m) => collect($m->productos_pendientes ?? [])->pluck('producto_id'))
            ->unique()->filter()->values();
        $nombresPendientes = $idsPendientes->isEmpty() ? collect() : Producto::whereIn('id', $idsPendientes)->pluck('nombre', 'id');

        $mermasData->getCollection()->transform(function ($merma) use ($nombresPendientes) {
            $pendiente = $merma->estado === MermaInventario::ESTADO_PENDIENTE && ! empty($merma->productos_pendientes);

            // Productos y unidades: de los movimientos (aprobada) o de lo registrado (pendiente)
            if ($pendiente) {
                $items = collect($merma->productos_pendientes);
                $unidades = (float) $items->sum(fn ($p) => (float) ($p['cantidad'] ?? 0));
                $nombres = $items->map(fn ($p) => $nombresPendientes[$p['producto_id'] ?? 0] ?? null)->filter()->unique()->values();
            } else {
                $unidades = (float) $merma->movimientos->sum(fn ($m) => abs((float) $m->cantidad));
                $nombres = $merma->movimientos->map(fn ($m) => $m->stockProducto?->producto?->nombre)->filter()->unique()->values();
            }

            // La observación guarda "motivo" + "\n\n📝 Observaciones adicionales:\n..."; en el listado va solo el motivo
            $motivo = trim(explode("\n\n📝", (string) $merma->observacion)[0]);

            return [
                'id'                 => $merma->id,
                'numero'             => $merma->numero ?? 'SIN NÚMERO',
                'tipo_merma'         => $merma->tipo_merma,
                'cantidad_productos' => (int) ($merma->cantidad_productos ?? 0),
                'unidades'           => $unidades,
                'productos'          => $nombres->take(2)->values(),
                'productos_mas'      => max(0, $nombres->count() - 2),
                'costo_total'        => (float) ($merma->costo_total ?? 0),
                'motivo'             => $motivo !== '' ? $motivo : null,
                'estado'             => $merma->estadoClave(),
                'created_at'         => $merma->created_at?->toIso8601String(),
                'almacen'            => $merma->almacen?->only(['id', 'nombre']),
                'user'               => $merma->user?->only(['id', 'name']),
            ];
        });

        $almacenes = Almacen::where('empresa_id', $userEmpresaId)
            ->where('activo', true)
            ->orderBy('nombre')
            ->get(['id', 'nombre']);

        $inicioMes = now()->startOfMonth();
        $estadisticas = [
            'total_mermas'     => $mermasEmpresa()->count(),
            'total_pendientes' => $mermasEmpresa()->where('estado', MermaInventario::ESTADO_PENDIENTE)->count(),
            'total_aprobadas'  => $mermasEmpresa()->where('estado', MermaInventario::ESTADO_PROCESADO)->count(),
            'total_rechazadas' => $mermasEmpresa()->where('estado', MermaInventario::ESTADO_RECHAZADO)->count(),
            // Solo aprobadas (las pendientes y rechazadas no descontaron stock), del mes y AÑO actuales
            'costo_total_mes'  => (float) $mermasEmpresa()->where('estado', MermaInventario::ESTADO_PROCESADO)->where('created_at', '>=', $inicioMes)->sum('costo_total'),
        ];

        return Inertia::render('inventario/mermas/index', [
            'mermas'       => $mermasData,
            'almacenes'    => $almacenes,
            'tipos'        => TipoMerma::where('activo', true)->orderBy('label')->get(['clave', 'label']),
            'estadisticas' => $estadisticas,
            'filtros'      => (object) array_filter([
                'search'      => (string) $request->string('search', ''),
                'tipo_merma'  => $tipoMerma,
                'estado'      => strtoupper((string) $request->string('estado', '')),
                'almacen_id'  => $almacenId ?: null,
                'fecha_desde' => (string) $request->string('fecha_desde', ''),
                'fecha_hasta' => (string) $request->string('fecha_hasta', ''),
                'per_page'    => $perPage !== 15 ? $perPage : null,
            ]),
        ]);
    }

    /**
     * Mostrar formulario para registrar merma
     */
    public function formularioRegistrarMerma(): Response
    {
        // ✅ CRÍTICO: Solo almacenes de la empresa del usuario
        $almacenes = Almacen::where('empresa_id', auth()->user()?->empresa_id)
            ->where('activo', true)
            ->orderBy('nombre')
            ->get(['id', 'nombre']);

        return Inertia::render('inventario/mermas/registrar', [
            'almacenes'     => $almacenes,
            'tipos'         => TipoMerma::where('activo', true)->orderBy('label')->get(['clave', 'label', 'descripcion', 'requiere_aprobacion']),
            // Quien puede aprobar registra la merma ya aprobada (descuenta al instante)
            'puede_aprobar' => (bool) auth()->user()?->can('inventario.mermas.aprobar'),
        ]);
    }

    /**
     * API: Obtener vehículos activos
     */
    public function apiVehiculos(): JsonResponse
    {
        $vehiculos = Vehiculo::activos()->get();

        return ApiResponse::success($vehiculos);
    }

    /**
     * API: Obtener choferes
     */
    public function apiChoferes(): JsonResponse
    {
        $choferes = User::role('Chofer')->get(['id', 'name'])->map(function ($user) {
            return [
                'id'     => $user->id,
                'nombre' => $user->name,
                'activo' => true, // Los usuarios en el sistema están activos
            ];
        });

        return ApiResponse::success($choferes);
    }

    /**
     * Formulario para editar transferencia
     */
    public function editarTransferencia(TransferenciaInventario $transferencia): Response|RedirectResponse
    {
        $this->asegurarTransferenciaDeLaEmpresa($transferencia);

        if ($transferencia->estado !== TransferenciaInventario::ESTADO_BORRADOR) {
            return redirect()->route('inventario.transferencias.show', $transferencia)
                ->withErrors(['error' => 'Solo se pueden editar transferencias en borrador']);
        }

        $transferencia->load(['detalles.producto:id,nombre,sku,unidad_medida_id', 'detalles.producto.unidad:id,nombre', 'detalles.producto.codigosBarra:id,producto_id,codigo']);

        // Disponible por almacén de cada producto, y del lote del detalle en el origen (lo que se puede transferir)
        $productoIds = $transferencia->detalles->pluck('producto_id')->unique();
        $stocks = StockProducto::whereIn('producto_id', $productoIds)
            ->whereHas('almacen', fn ($q) => $q->where('empresa_id', auth()->user()->empresa_id))
            ->get(['producto_id', 'almacen_id', 'lote', 'cantidad_disponible']);

        $detalles = $transferencia->detalles->map(function ($d) use ($stocks, $transferencia) {
            $delProducto = $stocks->where('producto_id', $d->producto_id);

            return [
                'producto_id'       => $d->producto_id,
                'nombre'            => $d->producto?->nombre,
                'sku'               => $d->producto?->sku,
                'codigo'            => $d->producto?->codigosBarra?->first()?->codigo,
                'unidad'            => $d->producto?->unidad?->nombre,
                'lote'              => $d->lote,
                'fecha_vencimiento' => $d->fecha_vencimiento?->format('Y-m-d'),
                'cantidad'          => (int) $d->cantidad,
                'disponible_lote'   => (float) $delProducto->where('almacen_id', $transferencia->almacen_origen_id)
                    ->filter(fn ($s) => (string) ($s->lote ?? '') === (string) ($d->lote ?? ''))
                    ->sum('cantidad_disponible'),
                'stock_por_almacen' => $delProducto->groupBy('almacen_id')->map(fn ($g) => (float) $g->sum('cantidad_disponible')),
            ];
        });

        $almacenes = Almacen::where('empresa_id', auth()->user()->empresa_id)
            ->where('activo', true)
            ->orderBy('nombre')
            ->get(['id', 'nombre', 'direccion', 'ubicacion_fisica', 'requiere_transporte_externo']);

        return Inertia::render('inventario/transferencias/editar', [
            'transferencia' => $transferencia->only(['id', 'numero', 'fecha', 'almacen_origen_id', 'almacen_destino_id', 'observaciones']),
            'detalles'      => $detalles,
            'almacenes'     => $almacenes,
        ]);
    }

    /**
     * Actualizar una transferencia en borrador (origen fijo; destino, observaciones y productos editables)
     */
    public function actualizarTransferencia(Request $request, TransferenciaInventario $transferencia): RedirectResponse
    {
        $this->asegurarTransferenciaDeLaEmpresa($transferencia);

        $empresaId = auth()->user()->empresa_id;
        $data = $request->validate([
            'almacen_destino_id'           => ['required', 'integer', \Illuminate\Validation\Rule::exists('almacenes', 'id')->where('empresa_id', $empresaId), \Illuminate\Validation\Rule::notIn([$transferencia->almacen_origen_id])],
            'observaciones'                => ['nullable', 'string', 'max:500'],
            'detalles'                     => ['required', 'array', 'min:1'],
            'detalles.*.producto_id'       => ['required', 'integer', \Illuminate\Validation\Rule::exists('productos', 'id')->where('empresa_id', $empresaId)],
            'detalles.*.cantidad'          => ['required', 'integer', 'min:1'],
            'detalles.*.lote'              => ['nullable', 'string', 'max:50'],
            'detalles.*.fecha_vencimiento' => ['nullable', 'date'],
        ], [
            'almacen_destino_id.not_in' => 'El almacén de destino debe ser diferente al de origen',
            'detalles.required'         => 'Debe agregar al menos un producto a la transferencia',
            'detalles.*.cantidad.min'   => 'La cantidad debe ser al menos 1',
        ]);

        try {
            DB::transaction(function () use ($transferencia, $data) {
                // Bloquear y comprobar el estado real (otro usuario pudo enviarla mientras se editaba)
                $estado = TransferenciaInventario::whereKey($transferencia->id)->lockForUpdate()->value('estado');
                if ($estado !== TransferenciaInventario::ESTADO_BORRADOR) {
                    throw new \Exception('Solo se pueden editar transferencias en borrador');
                }

                $transferencia->update([
                    'almacen_destino_id' => $data['almacen_destino_id'],
                    'observaciones'      => $data['observaciones'] ?? null,
                    'total_productos'    => count($data['detalles']),
                    'total_cantidad'     => array_sum(array_column($data['detalles'], 'cantidad')),
                ]);

                $transferencia->detalles()->delete();
                foreach ($data['detalles'] as $detalle) {
                    DetalleTransferenciaInventario::create([
                        'transferencia_id'  => $transferencia->id,
                        'producto_id'       => $detalle['producto_id'],
                        'cantidad'          => $detalle['cantidad'],
                        'lote'              => $detalle['lote'] ?? null,
                        'fecha_vencimiento' => $detalle['fecha_vencimiento'] ?? null,
                    ]);
                }
            });
        } catch (\Exception $e) {
            return back()->withInput()->withErrors(['error' => $e->getMessage()]);
        }

        return redirect()->route('inventario.transferencias.show', $transferencia)
            ->with('success', "Transferencia {$transferencia->numero} actualizada");
    }

    /**
     * Listado de mermas
     */
    public function indexMermas(Request $request): Response
    {
        try {
            // Obtener todos los movimientos de tipo MERMA con sus relaciones
            $movimientos = MovimientoInventario::with([
                'stockProducto.producto',
                'stockProducto.almacen',
                'user',
            ])
                ->where('tipo', MovimientoInventario::TIPO_SALIDA_MERMA)
                ->orderByDesc('fecha')
                ->get();

            // Agrupar por numero_documento (cada número de merma puede tener múltiples movimientos)
            $mermasAgrupadas = $movimientos->groupBy('numero_documento')->map(function ($grupo) {
                $primerMovimiento = $grupo->first();
                $totalProductos   = $grupo->count();
                $totalCantidad    = $grupo->sum(function ($mov) {
                    return abs($mov->cantidad);
                });
                $costoTotal = $grupo->sum(function ($mov) {
                    $costoUnitario = $mov->stockProducto?->precio_promedio ?? 0;
                    return abs($mov->cantidad) * $costoUnitario;
                });

                return [
                    'id'              => $primerMovimiento->numero_documento,
                    'numero'          => $primerMovimiento->numero_documento,
                    'almacen'         => $primerMovimiento->stockProducto?->almacen ? [
                        'id'     => $primerMovimiento->stockProducto->almacen->id,
                        'nombre' => $primerMovimiento->stockProducto->almacen->nombre,
                    ] : null,
                    'motivo'          => $primerMovimiento->observacion ?? 'Sin motivo',
                    'tipo_merma'      => 'MERMA',
                    'estado'          => 'Registrada',
                    'total_productos' => $totalProductos,
                    'total_cantidad'  => $totalCantidad,
                    'costo_total'     => $costoTotal,
                    'fecha'           => $primerMovimiento->fecha,
                    'usuario'         => $primerMovimiento->user ? [
                        'id'   => $primerMovimiento->user->id,
                        'name' => $primerMovimiento->user->name,
                    ] : null,
                    'movimientos'     => $grupo->toArray(),
                ];
            });

            // Convertir a array y paginar
            $mermasArray = $mermasAgrupadas->values()->toArray();
            $perPage     = 15;
            $currentPage = $request->get('page', 1);
            $total       = count($mermasArray);
            $mermas      = array_slice($mermasArray, ($currentPage - 1) * $perPage, $perPage);

            // Calcular estadísticas
            $estadisticas = [
                'total_mermas'        => $total,
                'valor_total_perdido' => collect($mermasArray)->sum('costo_total'),
                'mermas_pendientes'   => 0,
                'mermas_aprobadas'    => 0,
                'mermas_rechazadas'   => 0,
            ];

            Log::info('📊 [INDEX MERMAS] Datos cargados', [
                'total_mermas'      => $total,
                'total_movimientos' => $movimientos->count(),
                'valor_total'       => $estadisticas['valor_total_perdido'],
            ]);

            return Inertia::render('inventario/mermas/index', [
                'mermas'       => [
                    'data'         => $mermas,
                    'total'        => $total,
                    'per_page'     => $perPage,
                    'current_page' => $currentPage,
                    'last_page'    => ceil($total / $perPage),
                ],
                'estadisticas' => $estadisticas,
                'filtros'      => $request->all(),
                'almacenes'    => Almacen::porEmpresa()->where('activo', true)->get(),
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [INDEX MERMAS] Error', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return Inertia::render('inventario/mermas/index', [
                'mermas'       => [
                    'data'         => [],
                    'total'        => 0,
                    'per_page'     => 15,
                    'current_page' => 1,
                    'last_page'    => 0,
                ],
                'estadisticas' => [
                    'total_mermas'        => 0,
                    'valor_total_perdido' => 0,
                    'mermas_pendientes'   => 0,
                    'mermas_aprobadas'    => 0,
                    'mermas_rechazadas'   => 0,
                ],
                'filtros'      => $request->all(),
                'almacenes'    => Almacen::porEmpresa()->where('activo', true)->get(),
            ]);
        }
    }

    /**
     * Formulario para registrar mermas
     */
    public function registrarMermasForm(): Response
    {
        $almacenes = Almacen::porEmpresa()->where('activo', true)->get();

        return Inertia::render('inventario/mermas/registrar', [
            'almacenes' => $almacenes,
        ]);
    }

    /**
     * Ver detalle de una merma: productos, lotes de los que salió y costos con los que se registró
     */
    public function verMerma(MermaInventario $merma): Response
    {
        // ✅ CRÍTICO: Solo mermas de almacenes de la empresa del usuario
        $merma = $this->mermaDeLaEmpresa($merma->id);
        $merma->load(['almacen:id,nombre', 'user:id,name', 'aprobadoPor:id,name', 'movimientos']);

        $pendiente = $merma->estado === MermaInventario::ESTADO_PENDIENTE && ! empty($merma->productos_pendientes);

        if ($pendiente) {
            // Aún no descontó stock: se muestran los productos tal como se registraron
            $items = collect($merma->productos_pendientes)->values();
            $productos = Producto::whereIn('id', $items->pluck('producto_id'))->get(['id', 'nombre', 'sku'])->keyBy('id');
            $stocks = StockProducto::withTrashed()->whereIn('id', $items->pluck('stock_producto_id')->filter())->get(['id', 'lote', 'fecha_vencimiento'])->keyBy('id');

            $detalles = $items->map(function ($item, $i) use ($productos, $stocks) {
                $cantidad = (float) $item['cantidad'];
                $costo = (float) ($item['costo_unitario'] ?? 0);
                $stock = $stocks->get($item['stock_producto_id'] ?? 0);

                return [
                    'id'             => $i + 1,
                    'producto'       => $productos->get($item['producto_id'])?->only(['id', 'nombre', 'sku']) ?? ['id' => $item['producto_id'], 'nombre' => 'Producto eliminado', 'sku' => null],
                    'cantidad'       => $cantidad,
                    'costo_unitario' => $costo,
                    'costo_total'    => $cantidad * $costo,
                    'observaciones'  => $item['observaciones'] ?? null,
                    // Lote elegido al registrar (si no, se descontará del primero en vencer)
                    'lotes'          => $stock ? [['lote' => $stock->lote, 'vence' => $stock->fecha_vencimiento?->format('Y-m-d'), 'cantidad' => $cantidad, 'antes' => null, 'despues' => null]] : [],
                ];
            });
        } else {
            // Ya descontó stock: cada movimiento guarda el costo usado y de qué lotes salió
            $obs = $merma->movimientos->mapWithKeys(fn ($m) => [$m->id => json_decode((string) $m->observacion, true) ?: []]);
            $idsStock = $obs->flatMap(fn ($o) => collect($o['detalles_lotes'] ?? [])->pluck('stock_producto_id'))
                ->merge($merma->movimientos->pluck('stock_producto_id'))->filter()->unique();
            $stocks = StockProducto::withTrashed()->with('producto:id,nombre,sku')->whereIn('id', $idsStock)->get(['id', 'producto_id', 'lote', 'fecha_vencimiento'])->keyBy('id');

            $detalles = $merma->movimientos->values()->map(function ($m, $i) use ($obs, $stocks) {
                $o = $obs[$m->id];
                $cantidad = abs((float) $m->cantidad);
                $costo = (float) ($o['costo_unitario'] ?? 0);
                $producto = $stocks->get($m->stock_producto_id)?->producto;
                $lotes = collect($o['detalles_lotes'] ?? [])->map(function ($d) use ($stocks) {
                    $stock = $stocks->get($d['stock_producto_id'] ?? 0);

                    return [
                        'lote'     => $d['lote'] ?? $stock?->lote,
                        'vence'    => $stock?->fecha_vencimiento?->format('Y-m-d'),
                        'cantidad' => (float) ($d['cantidad'] ?? 0),
                        'antes'    => isset($d['cantidad_total_anterior']) ? (float) $d['cantidad_total_anterior'] : null,
                        'despues'  => isset($d['cantidad_total_posterior']) ? (float) $d['cantidad_total_posterior'] : null,
                    ];
                })->values();

                return [
                    'id'             => $m->id,
                    'producto'       => $producto?->only(['id', 'nombre', 'sku']) ?? ['id' => $o['producto_id'] ?? null, 'nombre' => $o['producto_nombre'] ?? 'Producto eliminado', 'sku' => null],
                    'cantidad'       => $cantidad,
                    'costo_unitario' => $costo,
                    'costo_total'    => (float) ($o['costo_total_producto'] ?? $cantidad * $costo),
                    'observaciones'  => null,
                    'lotes'          => $lotes,
                ];
            });
        }

        // La observación guarda "motivo" + "\n\n📝 Observaciones adicionales:\n..."
        $partes = explode("\n\n📝 Observaciones adicionales:\n", (string) $merma->observacion, 2);
        $user = auth()->user();

        return Inertia::render('inventario/mermas/ver', [
            'merma' => [
                'id'                     => $merma->id,
                'numero'                 => $merma->numero,
                'fecha'                  => $merma->created_at?->toIso8601String(),
                'tipo_merma'             => (string) $merma->tipo_merma,
                'tipo_label'             => TipoMerma::where('clave', $merma->tipo_merma)->value('label') ?? (string) $merma->tipo_merma,
                'motivo'                 => trim($partes[0]) ?: null,
                'observaciones'          => isset($partes[1]) ? trim($partes[1]) : null,
                'estado'                 => $merma->estadoClave(),
                'cantidad_productos'     => $detalles->count(),
                'unidades'               => (float) $detalles->sum('cantidad'),
                'costo_total'            => (float) ($pendiente ? $detalles->sum('costo_total') : $merma->costo_total),
                'fecha_aprobacion'       => $merma->fecha_aprobacion?->toIso8601String(),
                'observacion_aprobacion' => $merma->observacion_aprobacion,
                'almacen'                => $merma->almacen?->only(['id', 'nombre']),
                'usuario'                => $merma->user?->only(['id', 'name']),
                'aprobado_por'           => $merma->aprobadoPor?->only(['id', 'name']),
                'detalles'               => $detalles->values(),
            ],
            'puede' => [
                'aprobar'  => $pendiente && $user->can('inventario.mermas.aprobar'),
                'rechazar' => $pendiente && $user->can('inventario.mermas.rechazar'),
            ],
        ]);
    }

    /**
     * Aprobar merma pendiente: recién aquí se descuenta el stock
     */
    public function aprobarMerma(Request $request, $id): JsonResponse
    {
        $request->validate([
            'observaciones_aprobacion' => 'nullable|string|max:500',
        ]);

        $merma = $this->mermaDeLaEmpresa($id);

        if ($merma->estado !== MermaInventario::ESTADO_PENDIENTE) {
            return ApiResponse::error('Solo se pueden aprobar mermas pendientes', 400);
        }

        try {
            DB::transaction(function () use ($merma, $request) {
                // Bloquear la merma para que dos aprobaciones simultáneas no descuenten el stock dos veces
                $merma = MermaInventario::lockForUpdate()->findOrFail($merma->id);
                if ($merma->estado !== MermaInventario::ESTADO_PENDIENTE) {
                    throw new \RuntimeException('La merma ya fue procesada');
                }

                // Al movimiento va solo el motivo (sin las observaciones adicionales)
                $motivo = trim(explode("\n\n📝", (string) $merma->observacion)[0]);
                $this->aplicarMerma($merma, $merma->productos_pendientes ?? [], $motivo !== '' ? $motivo : 'Merma aprobada');

                $merma->update([
                    'estado'                 => MermaInventario::ESTADO_PROCESADO,
                    'aprobado_por_id'        => auth()->id(),
                    'fecha_aprobacion'       => now(),
                    'observacion_aprobacion' => $request->input('observaciones_aprobacion'),
                ]);
            });
        } catch (\Exception $e) {
            Log::error('❌ [APROBAR MERMA] ' . $e->getMessage(), ['merma_id' => $merma->id]);
            // Típicamente: ya no hay stock suficiente para descontar
            return ApiResponse::error('No se pudo aprobar la merma: ' . $e->getMessage(), 422);
        }

        return ApiResponse::success([
            'merma_id' => $merma->id,
            'estado'   => 'APROBADO',
        ], 'Merma aprobada exitosamente');
    }

    /**
     * Rechazar merma pendiente: se cierra sin tocar el stock
     */
    public function rechazarMerma(Request $request, $id): JsonResponse
    {
        $request->validate([
            'observaciones_rechazo' => 'required|string|max:500',
        ]);

        $merma = $this->mermaDeLaEmpresa($id);

        if ($merma->estado !== MermaInventario::ESTADO_PENDIENTE) {
            return ApiResponse::error('Solo se pueden rechazar mermas pendientes', 400);
        }

        // Bloquear y volver a leer: una aprobación simultánea pudo descontar el stock mientras tanto
        $rechazada = DB::transaction(function () use ($merma, $request) {
            $actual = MermaInventario::lockForUpdate()->findOrFail($merma->id);
            if ($actual->estado !== MermaInventario::ESTADO_PENDIENTE) {
                return false;
            }
            $actual->update([
                'estado'                 => MermaInventario::ESTADO_RECHAZADO,
                'aprobado_por_id'        => auth()->id(),
                'fecha_aprobacion'       => now(),
                'observacion_aprobacion' => $request->input('observaciones_rechazo'),
            ]);

            return true;
        });
        if (! $rechazada) {
            return ApiResponse::error('La merma ya fue procesada', 400);
        }

        return ApiResponse::success([
            'merma_id'       => $merma->id,
            'estado'         => 'RECHAZADO',
            'motivo_rechazo' => $request->input('observaciones_rechazo'),
        ], 'Merma rechazada exitosamente');
    }

    /**
     * Buscar una merma solo dentro de los almacenes de la empresa del usuario
     */
    private function mermaDeLaEmpresa($id): MermaInventario
    {
        return MermaInventario::whereHas('almacen', fn($q) => $q->where('empresa_id', auth()->user()?->empresa_id))
            ->findOrFail($id);
    }

    /**
     * Mostrar formulario para ajuste masivo
     */
    public function ajusteMasivoForm(Request $request): Response
    {
        $almacenes      = Almacen::porEmpresa()->where('activo', true)->orderBy('nombre')->get(['id', 'nombre', 'activo']);
        $tiposAjuste    = TipoAjusteInventario::where('activo', true)->get();
        $tiposMerma     = TipoMerma::where('activo', true)->get();
        $tiposOperacion = TipoOperacion::where('activo', true)->get();
        $productos      = Producto::all(['id', 'sku', 'nombre'])->take(1000);
        $proveedores    = \App\Models\Proveedor::where('activo', true)->orderBy('nombre')->get(['id', 'nombre', 'razon_social', 'nit'])->take(500);
        $clientes       = \App\Models\Cliente::where('activo', true)->orderBy('nombre')->get(['id', 'nombre', 'razon_social', 'nit'])->take(500);

        return Inertia::render('inventario/ajuste-masivo', [
            'almacenes'       => $almacenes,
            'tipos_ajuste'    => $tiposAjuste,
            'tipos_merma'     => $tiposMerma,
            'tipos_operacion' => $tiposOperacion,
            'productos'       => $productos,
            'proveedores'     => $proveedores,
            'clientes'        => $clientes,
        ]);
    }

    /**
     * Procesar ajustes masivos desde CSV
     */
    public function importarAjustesMasivos(Request $request): JsonResponse
    {
        $request->validate([
            'ajustes'                     => 'required|array|min:1',
            'ajustes.*.stock_producto_id' => 'required|integer|exists:stock_productos,id',
            'ajustes.*.tipo_operacion_id' => 'required|integer|exists:tipo_operaciones,id',
            'ajustes.*.tipo_motivo_id'    => 'nullable|integer', // Puede ser null para operaciones sin tipo motivo específico
            'ajustes.*.almacen_id'        => 'required|integer|exists:almacenes,id',
            'ajustes.*.cantidad'          => 'required|integer|min:1', // Siempre positiva
            'ajustes.*.observacion'       => 'required|string|max:500',
            'ajustes.*.tipo_motivo_valor' => 'nullable|string|max:255', // Para proveedor/cliente
            'nombre_archivo'              => 'required|string|max:255',
            'datos_csv'                   => 'required|array', // Datos originales del CSV para almacenamiento
        ]);

        try {
            DB::beginTransaction();

            $ajustes            = $request->input('ajustes');
            $nombreArchivo      = $request->input('nombre_archivo');
            $datosCsv           = $request->input('datos_csv');
            $procesados         = 0;
            $errores            = [];
            $movimientosCreados = [];

            // Calcular hash del archivo para detectar duplicados
            $hashArchivo = hash('sha256', json_encode($datosCsv));

            // Verificar si el archivo ya fue cargado (deduplicación)
            $cargaPrevious = \App\Models\CargoCSVInventario::where('hash_archivo', $hashArchivo)->first();
            if ($cargaPrevious) {
                DB::rollBack();
                return ApiResponse::error('Este archivo ya fue procesado anteriormente', 409);
            }

            // Crear registro de carga CSV
            $cargo = \App\Models\CargoCSVInventario::create([
                'usuario_id'       => Auth::id(),
                'nombre_archivo'   => $nombreArchivo,
                'hash_archivo'     => $hashArchivo,
                'cantidad_filas'   => count($datosCsv),
                'cantidad_validas' => count($ajustes),
                'cantidad_errores' => 0,
                'estado'           => 'pendiente',
                'datos_json'       => json_encode($datosCsv),
                'errores_json'     => json_encode([]),
                'cambios_json'     => json_encode([]),
            ]);

            // Procesar cada ajuste
            foreach ($ajustes as $index => $ajuste) {
                try {
                    // Obtener el stock del producto
                    $stock    = StockProducto::findOrFail($ajuste['stock_producto_id']);
                    $producto = $stock->producto;

                    // VALIDACIÓN CRÍTICA: Verificar que el stock pertenece al almacén especificado
                    if ($stock->almacen_id !== $ajuste['almacen_id']) {
                        throw new \Exception(
                            "El producto '{$producto->nombre}' no existe en el almacén especificado. " .
                            "Pertenece al almacén: {$stock->almacen->nombre}"
                        );
                    }

                    // Obtener la operación para determinar la dirección
                    $operacion = TipoOperacion::findOrFail($ajuste['tipo_operacion_id']);

                    // Generar número de ajuste
                    $numeroAjuste = $this->generarNumeroAjuste();

                    // Determinar tipo de movimiento según la dirección de la operación
                    // La cantidad siempre es positiva, la dirección viene del tipo de operación
                    $cantidad  = $ajuste['cantidad'];
                    $esEntrada = $operacion->direccion === 'entrada';

                    // ✅ CAMBIO: Usar clave directo sin transformación (centralizar a valores de BD)
                    // $operacion->clave será: ENTRADA_AJUSTE, SALIDA_AJUSTE, etc.
                    $tipoMovimiento = $operacion->clave;

                    // Capturar cantidad anterior ANTES de actualizar el stock
                    $cantidadAnterior = $stock->cantidad;

                    // Actualizar stock según la dirección
                    // IMPORTANTE: Mantener el invariante: cantidad = cantidad_disponible + cantidad_reservada
                    if ($esEntrada) {
                        $stock->cantidad            += $cantidad;
                        $stock->cantidad_disponible += $cantidad;
                    } else {
                        $stock->cantidad            -= $cantidad;
                        $stock->cantidad_disponible -= $cantidad;

                        // Evitar stock negativo
                        if ($stock->cantidad < 0) {
                            $stock->cantidad = 0;
                        }
                        if ($stock->cantidad_disponible < 0) {
                            $stock->cantidad_disponible = 0;
                        }
                    }

                    $stock->fecha_actualizacion  = now();
                    $stock->save();

                    // Ahora crear el movimiento CON los datos actualizados
                    $cantidadPosterior = $stock->cantidad;

                    $movimientoData = [
                        'numero_documento'   => $numeroAjuste,
                        'stock_producto_id'  => $ajuste['stock_producto_id'],
                        'cantidad'           => $cantidad,
                        'cantidad_anterior'  => $cantidadAnterior,
                        'cantidad_posterior' => $cantidadPosterior,
                        'tipo'               => $tipoMovimiento,
                        'observacion'        => $ajuste['observacion'],
                        'user_id'            => Auth::id(),
                        'fecha'              => now(),
                        'referencia_tipo'    => 'CARGA_CSV',
                        'referencia_id'      => $cargo->id, // Vincular al cargo CSV
                    ];

                    // Agregar campos específicos según el tipo de operación
                    if ($operacion->requiere_tipo_motivo === 'tipo_ajuste' && $ajuste['tipo_motivo_id']) {
                        $movimientoData['tipo_ajust_inventario_id'] = $ajuste['tipo_motivo_id'];
                    } else if ($operacion->requiere_tipo_motivo === 'tipo_merma' && $ajuste['tipo_motivo_id']) {
                        $movimientoData['tipo_merma_id'] = $ajuste['tipo_motivo_id'];
                    } else if ($operacion->requiere_proveedor || $operacion->requiere_cliente) {
                        // Guardar el nombre del proveedor/cliente en observación o campo adicional
                        $movimientoData['observacion'] .= ' (' . $ajuste['tipo_motivo_valor'] . ')';
                    }

                    $movimiento = MovimientoInventario::create($movimientoData);

                    $procesados++;
                    $movimientosCreados[] = $movimiento->id;
                } catch (\Exception $e) {
                    $errores[] = [
                        'fila'  => $index + 1,
                        'error' => $e->getMessage(),
                    ];
                }
            }

            // Actualizar errores en cargo
            if (! empty($errores)) {
                $cargo->update([
                    'cantidad_errores' => count($errores),
                    'errores_json'     => json_encode($errores),
                ]);
            }

            DB::commit();

            // Después de commit, vincular movimientos al cargo
            if (! empty($movimientosCreados)) {
                foreach ($movimientosCreados as $movimientoId) {
                    DB::table('cargo_csv_movimientos')->insert([
                        'cargo_csv_id'             => $cargo->id,
                        'movimiento_inventario_id' => $movimientoId,
                        'created_at'               => now(),
                        'updated_at'               => now(),
                    ]);
                }

                // Marcar cargo como procesado
                $cargo->update(['estado' => 'procesado']);
            }

            if ($errores) {
                \Log::warning('Errores en importación de ajustes masivos', [
                    'cargo_id' => $cargo->id,
                    'errores'  => $errores,
                ]);
            }

            return ApiResponse::success([
                'cargo_id'   => $cargo->id,
                'procesados' => $procesados,
                'total'      => count($ajustes),
                'errores'    => $errores,
                'mensaje'    => "Se procesaron {$procesados} de " . count($ajustes) . " ajustes",
            ]);
        } catch (\Exception $e) {
            DB::rollBack();
            \Log::error('Error al procesar ajustes masivos', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return ApiResponse::error('Error al procesar los ajustes masivos: ' . $e->getMessage(), 500);
        }
    }

    /**
     * Mostrar formulario de historial de cargas CSV
     */
    public function historialCargasForm()
    {
        return Inertia::render('inventario/historial-cargas', [
            'initialCargos' => [],
        ]);
    }

    /**
     * Obtener listado de cargas CSV
     */
    public function listarCargosCsv(Request $request): JsonResponse
    {
        try {
            $page    = $request->input('page', 1);
            $perPage = $request->input('per_page', 15);
            $estado  = $request->input('estado');  // Opcional: filtrar por estado
            $usuario = $request->input('usuario'); // Opcional: filtrar por usuario

            $query = \App\Models\CargoCSVInventario::with(['usuario', 'revertidoPorUsuario'])
                ->latest('created_at');

            if ($estado) {
                $query->where('estado', $estado);
            }

            if ($usuario) {
                $query->where('usuario_id', $usuario);
            }

            $cargos = $query->paginate($perPage, ['*'], 'page', $page);

            return ApiResponse::success([
                'data'       => $cargos->map(function ($cargo) {
                    return $cargo->getResumenAttribute();
                })->toArray(),
                'pagination' => [
                    'current_page' => $cargos->currentPage(),
                    'per_page'     => $cargos->perPage(),
                    'total'        => $cargos->total(),
                    'last_page'    => $cargos->lastPage(),
                ],
            ]);
        } catch (\Exception $e) {
            \Log::error('Error al obtener cargos CSV', [
                'error' => $e->getMessage(),
            ]);

            return ApiResponse::error('Error al obtener el historial de cargas', 500);
        }
    }

    /**
     * Obtener detalles de un cargo CSV
     */
    public function obtenerDetalleCargo(\App\Models\CargoCSVInventario $cargo): JsonResponse
    {
        try {
            $movimientos = $cargo->movimientos()
                ->with(['stockProducto.producto', 'almacen', 'tipoAjuste'])
                ->get()
                ->map(function ($mov) {
                    return [
                        'id'               => $mov->id,
                        'numero_documento' => $mov->numero_documento,
                        'producto'         => $mov->stockProducto->producto->nombre,
                        'sku'              => $mov->stockProducto->producto->sku,
                        'cantidad'         => $mov->cantidad,
                        'tipo'             => $mov->tipo,
                        'almacen'          => $mov->almacen->nombre,
                        'observacion'      => $mov->observacion,
                        'fecha'            => $mov->fecha_movimiento->format('d/m/Y H:i'),
                    ];
                });

            return ApiResponse::success([
                'cargo'            => $cargo->getResumenAttribute(),
                'movimientos'      => $movimientos,
                'puede_revertir'   => $cargo->estado === 'procesado',
                'datos_originales' => json_decode($cargo->datos_json, true),
                'errores'          => json_decode($cargo->errores_json, true),
            ]);
        } catch (\Exception $e) {
            \Log::error('Error al obtener detalles del cargo', [
                'cargo_id' => $cargo->id,
                'error'    => $e->getMessage(),
            ]);

            return ApiResponse::error('Error al obtener los detalles del cargo', 500);
        }
    }

    /**
     * Revertir un cargo CSV
     */
    public function revertirCargo(Request $request, \App\Models\CargoCSVInventario $cargo): JsonResponse
    {
        $request->validate([
            'motivo' => 'required|string|max:500',
        ]);

        try {
            // Verificar que el cargo pueda ser revertido
            if ($cargo->estado !== 'procesado') {
                return ApiResponse::error('Este cargo no puede ser revertido. Estado actual: ' . $cargo->estado, 400);
            }

            // Revertir el cargo
            $resultado = $cargo->revertir(Auth::user(), $request->input('motivo'));

            if (! $resultado) {
                return ApiResponse::error('Error al revertir el cargo', 500);
            }

            \Log::info('Cargo CSV revertido', [
                'cargo_id'              => $cargo->id,
                'usuario_id'            => Auth::id(),
                'movimientos_afectados' => $cargo->movimientos()->count(),
            ]);

            return ApiResponse::success([
                'cargo_id'               => $cargo->id,
                'mensaje'                => 'Cargo revertido exitosamente. Se han deshecho todos los cambios.',
                'movimientos_revertidos' => $cargo->movimientos()->count(),
            ]);
        } catch (\Exception $e) {
            \Log::error('Error al revertir cargo CSV', [
                'cargo_id' => $cargo->id,
                'error'    => $e->getMessage(),
                'trace'    => $e->getTraceAsString(),
            ]);

            return ApiResponse::error('Error al revertir el cargo: ' . $e->getMessage(), 500);
        }
    }

    /**
     * API: Obtener estadísticas de inventario
     */
    public function estadisticasApi(Request $request): JsonResponse
    {
        try {
            // Parámetros opcionales de filtro
            $almacenId   = $request->integer('almacen_id');
            $categoriaId = $request->integer('categoria_id');
            $fechaDesde  = $request->date('fecha_desde');
            $fechaHasta  = $request->date('fecha_hasta');

            // Solo movimientos de la empresa: lotes en sus almacenes (o el almacén filtrado, si es suyo)
            $almacenesEmpresa = Almacen::porEmpresa()->pluck('id')->all();
            $almacenes = $almacenId ? array_values(array_intersect($almacenesEmpresa, [$almacenId])) : $almacenesEmpresa;

            $movimientosQuery = MovimientoInventario::query()
                ->whereHas('stockProductoHistorico', fn ($q) => $q->whereIn('almacen_id', $almacenes)
                    ->whereHas('producto', fn ($p) => $categoriaId ? $p->where('categoria_id', $categoriaId) : $p))
                ->when($fechaDesde, fn ($q) => $q->whereDate('fecha', '>=', $fechaDesde))
                ->when($fechaHasta, fn ($q) => $q->whereDate('fecha', '<=', $fechaHasta));

            // Mismas reglas que la pantalla de movimientos: entradas/salidas sin transferencias ni reservas, sin anulados
            $s = $this->estadisticasMovimientos($movimientosQuery);

            $estadisticas = [
                'total_movimientos'      => $s['total_movimientos'],
                'total_entradas'         => $s['total_entradas'],
                'total_salidas'          => $s['total_salidas'],
                'total_transferencias'   => $s['total_transferencias'],
                'total_mermas'           => $s['total_mermas'],
                'total_ajustes'          => $s['total_ajustes'],
                // Unidades (no dinero): el inventario casi no tiene costos cargados para valorizar movimientos
                'valor_total_entradas'   => $s['unidades_entradas'],
                'valor_total_salidas'    => $s['unidades_salidas'],
                'valor_total_mermas'     => $s['unidades_mermas'],
                'unidades_vendidas'      => $s['unidades_vendidas'],
                'productos_afectados'    => $s['productos_afectados'],
                'almacenes_activos'      => Almacen::porEmpresa()->where('activo', true)->count(),
                // Producto ya filtra por empresa con su scope global
                'stock_bajo'             => Producto::where('activo', true)->stockBajo()->count(),
                'proximos_vencer'        => Producto::where('activo', true)->proximosVencer(30)->count(),
                'vencidos'               => Producto::where('activo', true)->vencidos()->count(),
                'movimientos_pendientes' => $s['total_anulados'],
                // Últimos 7 días con movimientos del período
                'tendencia_semanal'      => collect($s['tendencia'])->take(-7)->values()->map(fn ($d) => [
                    'fecha'          => $d['fecha'],
                    'entradas'       => round($d['entradas'], 2),
                    'salidas'        => round($d['salidas'], 2),
                    'transferencias' => round($d['transferencias'], 2),
                    'mermas'         => round($d['mermas'], 2),
                ]),
            ];

            return ApiResponse::success($estadisticas);

        } catch (\Exception $e) {
            \Log::error('Error al obtener estadísticas', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return ApiResponse::error('Error al obtener estadísticas: ' . $e->getMessage(), 500);
        }
    }

    /**
     * Exportar stock a Excel con formato profesional
     * GET /stock/{stock}/exportar-excel
     */
    public function exportarExcel(StockProducto $stock)
    {
        Log::info('📊 [InventarioController::exportarExcel] Exportando stock a Excel', [
            'stock_id' => $stock->id,
            'user_id'  => auth()->id(),
        ]);

        try {
            return $this->excelExportService->exportarInventario($stock);
        } catch (\Exception $e) {
            Log::error('❌ [InventarioController::exportarExcel] Error', [
                'error'    => $e->getMessage(),
                'stock_id' => $stock->id,
            ]);
            return back()->with('error', 'Error al generar Excel: ' . $e->getMessage());
        }
    }

    /**
     * Exportar stock a PDF
     * GET /stock/{stock}/exportar-pdf
     */
    public function exportarPdf(StockProducto $stock)
    {
        Log::info('📄 [InventarioController::exportarPdf] Exportando stock a PDF', [
            'stock_id' => $stock->id,
            'user_id'  => auth()->id(),
        ]);

        try {
            // Generar PDF usando DomPDF
            $stock->load(['producto.categoria', 'producto.marca', 'almacen']);

            $datos = [
                'stock'   => $stock,
                'empresa' => \App\Models\Empresa::first(),
                'usuario' => auth()->user()->name ?? 'Sistema',
            ];

            $pdf = \Barryvdh\DomPDF\Facade\Pdf::loadView('impresion.inventarios.reporte-a4', $datos);
            $pdf->setPaper('A4', 'portrait');

            return $pdf->download('stock_' . $stock->producto->codigo . '_' . now()->format('Y-m-d_H-i-s') . '.pdf');
        } catch (\Exception $e) {
            Log::error('❌ [InventarioController::exportarPdf] Error', [
                'error'    => $e->getMessage(),
                'stock_id' => $stock->id,
            ]);
            return back()->with('error', 'Error al generar PDF: ' . $e->getMessage());
        }
    }

    /**
     * API: Obtener stock filtrado y ordenado
     * Parámetros de query:
     * - busqueda: Buscar por nombre, código o SKU
     * - almacen_id: Filtrar por almacén
     * - rango_stock: 'todos', 'cero', 'bajo', 'normal', 'alto'
     * - ordenamiento: 'cantidad-asc', 'cantidad-desc', 'producto', 'almacen'
     */
    public function apiStockFiltrado(Request $request): JsonResponse
    {
        try {
            $busqueda      = (string) $request->string('busqueda', '')->lower();
            $almacenId     = (int) $request->integer('almacen_id', 0);
            $rangoStock    = (string) $request->string('rango_stock', 'todos');
            $ordenamiento  = (string) $request->string('ordenamiento', 'cantidad-desc');
            $soloConStock  = (bool) $request->boolean('solo_con_stock', false);
            $page          = (int) $request->integer('page', 1);
            $perPage       = (int) $request->integer('per_page', 20);

            // Definir rangos de stock
            $rangos = [
                'todos'  => ['min' => 0, 'max' => PHP_INT_MAX],
                'cero'   => ['min' => 0, 'max' => 0],
                'bajo'   => ['min' => 0.01, 'max' => 10],
                'normal' => ['min' => 10.01, 'max' => 100],
                'alto'   => ['min' => 100.01, 'max' => PHP_INT_MAX],
            ];

            $rango = $rangos[$rangoStock] ?? $rangos['todos'];

            // ✅ CRÍTICO: Filtrar todo por la empresa del usuario autenticado
            $empresaId = auth()->user()?->empresa_id;
            if (! $empresaId) {
                return response()->json(['success' => false, 'message' => 'Usuario sin empresa asignada'], 403);
            }

            // Obtener lista de almacenes activos de la empresa
            $almacenes = Almacen::where('activo', true)
                ->where('empresa_id', $empresaId)
                ->get();

            $stocks = [];

            // ✅ SIEMPRE comenzar desde Producto para incluir productos sin stock_productos
            // Esta lógica incluye:
            // - Productos con registros en stock_productos
            // - Productos que NUNCA han tenido registros en stock_productos (sin stock)
            $productoQuery = Producto::with([
                // Excluir soft deleted y solo stock en almacenes de la empresa
                'stock' => fn($q) => $q->withoutTrashed()
                    ->whereHas('almacen', fn($aq) => $aq->where('empresa_id', $empresaId)),
                'stock.almacen',
                'codigoPrincipal',
                'precios',
                'unidad',
                'conversiones.unidadDestino',
            ])
                ->where('activo', true) // Solo productos activos
                ->where('empresa_id', $empresaId); // ✅ Solo productos de la empresa del usuario

            // Aplicar filtro de búsqueda solo si hay término de búsqueda
            // Prioridad: ID > código de barras > SKU > nombre (ver Producto::scopeBuscarPrioridad)
            $relevancia = null;
            if ($busqueda) {
                $productoQuery->buscarPrioridad($busqueda);
            }

            // ✅ Paginación en SQL para el caso por defecto (orden por nombre, rango "todos", una fila por producto):
            // solo se cargan y procesan los productos de la página. El resto de combinaciones filtra por
            // cantidades de cada lote en PHP y sigue cargando todo para paginar al final.
            $agruparPorProducto = $request->string('agrupar')->toString() === 'producto';
            $paginador = null;

            if ($agruparPorProducto && $ordenamiento === 'producto' && $rangoStock === 'todos') {
                $stockEmpresa = fn($q) => $q->withoutTrashed()
                    ->whereHas('almacen', fn($aq) => $aq->where('empresa_id', $empresaId))
                    ->when($almacenId > 0, fn($aq) => $aq->where('almacen_id', $almacenId));

                if ($soloConStock) {
                    $productoQuery->whereHas('stock', fn($q) => $stockEmpresa($q)->where('cantidad', '>=', 1));
                } else {
                    // Mismo criterio que el bucle de abajo: lotes con cantidad >= 0, o productos sin ningún stock (filas virtuales en 0)
                    $productoQuery->where(function ($q) use ($stockEmpresa, $empresaId) {
                        $q->whereHas('stock', fn($sq) => $stockEmpresa($sq)->where('cantidad', '>=', 0))
                            ->orWhereDoesntHave('stock', fn($sq) => $sq->withoutTrashed()
                                ->whereHas('almacen', fn($aq) => $aq->where('empresa_id', $empresaId)));
                    });
                }

                $paginador     = $productoQuery->orderBy('nombre')->orderBy('id')->paginate($perPage, ['*'], 'page', $page);
                $productoQuery = $paginador->getCollection();
            } else {
                $productoQuery = $productoQuery->get();
            }

            // Posición de cada producto según la relevancia de la búsqueda
            if ($busqueda) {
                $relevancia = $productoQuery->pluck('id')->flip();
            }

            // Procesar productos encontrados
            foreach ($productoQuery as $producto) {
                if ($producto->stock && $producto->stock->count() > 0) {
                    // Producto tiene stock registrado
                    foreach ($producto->stock as $stock) {
                        // Aplicar filtros
                        if ($almacenId > 0 && $stock->almacen_id != $almacenId) {
                            continue;
                        }

                        // ✅ NUEVO: Filtrar solo productos con stock cantidad >= 1
                        if ($soloConStock && $stock->cantidad < 1) {
                            continue;
                        }

                        if ($rangoStock === 'cero' && $stock->cantidad != 0) {
                            continue;
                        } elseif ($rangoStock !== 'cero' && ! ($stock->cantidad >= $rango['min'] && $stock->cantidad <= $rango['max'])) {
                            continue;
                        }

                        $stocks[] = $stock;
                    }
                } else {
                    // Producto sin stock: crear registros virtuales (stock = 0)
                    // ✅ NUEVO: Si "solo_con_stock" está activado, NO mostrar productos sin stock
                    if ($soloConStock) {
                        // Saltar este producto porque no tiene stock
                        continue;
                    }

                    if ($rangoStock === 'cero' || $rangoStock === 'todos') {
                        // Mostrar en todos los almacenes o solo el seleccionado
                        $almacenesParaMostrar = $almacenId > 0
                            ? [$almacenes->find($almacenId)]
                            : $almacenes;

                        foreach ($almacenesParaMostrar as $almacen) {
                            if (! $almacen) {
                                continue;
                            }

                            // Crear objeto StockProducto virtual con todas las propiedades
                            $stockVirtual                      = new \stdClass();
                            $stockVirtual->id                  = null;
                            $stockVirtual->producto_id         = $producto->id;
                            $stockVirtual->almacen_id          = $almacen->id;
                            $stockVirtual->cantidad            = 0;
                            $stockVirtual->cantidad_disponible = 0;
                            $stockVirtual->cantidad_reservada  = 0;
                            $stockVirtual->lote                = null;
                            $stockVirtual->ubicacion           = null;
                            $stockVirtual->fecha_vencimiento   = null;
                            $stockVirtual->fecha_registro      = now();
                            $stockVirtual->producto            = $producto;
                            $stockVirtual->almacen             = $almacen;

                            $stocks[] = $stockVirtual;
                        }
                    }
                }
            }
            $stockProductos = [];

            // Construcción de datos con detalles de lote
            $stockProductos = [];
            $stockAgrupado  = []; // Para agrupar por producto+almacén

            foreach ($stocks as $stock) {
                // Obtener precio de venta base
                $precioVenta = 0;
                if ($stock->producto) {
                    $precioVentaObj = $stock->producto->precios?->firstWhere('es_precio_base', true);
                    $precioVenta    = $precioVentaObj?->precio ?? $stock->producto->precio_venta ?? 0;
                }

                // Procesar conversiones para productos fraccionados
                $conversiones = [];
                if ($stock->producto?->es_fraccionado && $stock->producto->conversiones) {
                    foreach ($stock->producto->conversiones as $conv) {
                        $conversiones[] = [
                            'id'                     => $conv->id,
                            'unidad_origen_id'       => $conv->unidad_origen_id,
                            'unidad_destino_id'      => $conv->unidad_destino_id,
                            'unidad_destino_nombre'  => $conv->unidadDestino?->nombre ?? '',
                            'factor_conversion'      => $conv->factor_conversion,
                            'cantidad_en_conversion' => round($stock->cantidad * $conv->factor_conversion, 2),
                        ];
                    }
                }

                // Clave única para agrupar
                $clave = $stock->producto_id . '_' . $stock->almacen_id;

                // Si no existe el grupo, crearlo
                if (! isset($stockAgrupado[$clave])) {
                    $stockAgrupado[$clave] = [
                        'id'                        => null, // No hay ID en grupo
                        'producto_id'               => $stock->producto_id,
                        'almacen_id'                => $stock->almacen_id,
                        'cantidad'                  => 0,
                        'cantidad_disponible'       => 0,
                        'cantidad_reservada'        => 0,
                        'precio_venta'              => $precioVenta,
                        'producto_nombre'           => $stock->producto?->nombre ?? 'Desconocido',
                        'producto_codigo'           => $stock->producto?->codigo ?? '',
                        'producto_codigo_barra'     => $stock->producto?->codigoPrincipal?->codigo ?? '',
                        'producto_sku'              => $stock->producto?->sku ?? '',
                        'almacen_nombre'            => $stock->almacen?->nombre ?? 'Desconocido',
                        'es_fraccionado'            => (bool) $stock->producto?->es_fraccionado,
                        'unidad_medida_nombre'      => $stock->producto?->unidad?->nombre ?? 'Unidades',
                        'fecha_vencimiento_proximo' => null, // Se calcula después
                        'detalles_lotes'            => [],
                    ];
                }

                // Acumular cantidades
                $stockAgrupado[$clave]['cantidad']            += $stock->cantidad;
                $stockAgrupado[$clave]['cantidad_disponible'] += $stock->cantidad_disponible;
                $stockAgrupado[$clave]['cantidad_reservada']  += $stock->cantidad_reservada;

                // Agregar detalle de lote
                $stockAgrupado[$clave]['detalles_lotes'][] = [
                    'id'                  => $stock->id,
                    'lote'                => $stock->lote ?? 'Sin lote',
                    'fecha_vencimiento'   => $stock->fecha_vencimiento ? \Carbon\Carbon::parse($stock->fecha_vencimiento)->format('d/m/Y') : null,
                    'cantidad'            => $stock->cantidad,
                    'cantidad_disponible' => $stock->cantidad_disponible,
                    'cantidad_reservada'  => $stock->cantidad_reservada,
                    'conversiones'        => $conversiones,
                ];

                // Actualizar próximo vencimiento (el más cercano)
                if ($stock->fecha_vencimiento) {
                    $fechaParsed = \Carbon\Carbon::parse($stock->fecha_vencimiento);
                    if (! $stockAgrupado[$clave]['fecha_vencimiento_proximo'] ||
                        $fechaParsed < $stockAgrupado[$clave]['fecha_vencimiento_proximo']) {
                        $stockAgrupado[$clave]['fecha_vencimiento_proximo'] = $fechaParsed;
                    }
                }
            }

            // Convertir a array de valores
            $stockProductos = array_values($stockAgrupado);

            // Formatear fecha de vencimiento de cada fila producto+almacén
            $stockProductos = array_map(function ($item) {
                if ($item['fecha_vencimiento_proximo'] instanceof \Carbon\Carbon) {
                    $item['fecha_vencimiento_proximo'] = $item['fecha_vencimiento_proximo']->format('d/m/Y');
                }
                return $item;
            }, $stockProductos);

            // ✅ NUEVO: ?agrupar=producto → una fila por producto con el detalle de cada almacén.
            // Cada elemento de 'almacenes' conserva el formato producto+almacén de siempre.
            if ($agruparPorProducto) {
                $stockProductos = $this->agruparStockPorProducto($stockProductos);
            }

            // Ordenamiento
            usort($stockProductos, function ($a, $b) use ($ordenamiento, $relevancia) {
                // Con búsqueda, la relevancia (ID > código de barras > SKU > nombre) manda
                if ($relevancia) {
                    $porRelevancia = ($relevancia[$a['producto_id']] ?? PHP_INT_MAX) <=> ($relevancia[$b['producto_id']] ?? PHP_INT_MAX);
                    if ($porRelevancia !== 0) {
                        return $porRelevancia;
                    }
                }

                return match ($ordenamiento) {
                    'cantidad-asc'  => (int) $a['cantidad'] <=> (int) $b['cantidad'],
                    'cantidad-desc' => (int) $b['cantidad'] <=> (int) $a['cantidad'],
                    'producto'      => strcmp((string) $a['producto_nombre'], (string) $b['producto_nombre']),
                    'almacen'       => strcmp((string) $a['almacen_nombre'], (string) $b['almacen_nombre']),
                    default         => (int) $b['cantidad'] <=> (int) $a['cantidad'],
                };
            });

            // Ya paginado en SQL: devolver la página tal cual con los totales del paginador
            if ($paginador) {
                return response()->json([
                    'success'      => true,
                    'data'         => $stockProductos,
                    'total'        => $paginador->total(),
                    'per_page'     => $paginador->perPage(),
                    'current_page' => $paginador->currentPage(),
                    'last_page'    => $paginador->lastPage(),
                    'from'         => $paginador->firstItem() ?? 0,
                    'to'           => $paginador->lastItem() ?? 0,
                ]);
            }

            // ✅ NUEVO (2026-09-09): Aplicar paginación
            $totalRegistros = count($stockProductos);
            $totalPaginas = ceil($totalRegistros / $perPage);
            $offset = ($page - 1) * $perPage;
            $stockPaginado = array_slice($stockProductos, $offset, $perPage);

            return response()->json([
                'success' => true,
                'data'    => $stockPaginado,
                'total'   => $totalRegistros,
                'per_page' => $perPage,
                'current_page' => $page,
                'last_page' => $totalPaginas,
                'from' => $totalRegistros > 0 ? $offset + 1 : 0,
                'to' => min($offset + $perPage, $totalRegistros),
            ]);

        } catch (\Exception $e) {
            Log::error('Error en apiStockFiltrado', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener stock filtrado: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Agrupa filas producto+almacén en una fila por producto.
     * - cantidad/disponible/reservada: suma de todos los almacenes
     * - fecha_vencimiento_proximo: la más cercana entre almacenes
     * - almacenes: las filas producto+almacén originales (mismo formato de siempre)
     * - detalles_lotes: todos los lotes, con el nombre de su almacén
     */
    private function agruparStockPorProducto(array $filas): array
    {
        $productos = [];

        foreach ($filas as $fila) {
            $pid = $fila['producto_id'];

            if (! isset($productos[$pid])) {
                $productos[$pid] = array_merge($fila, [
                    'almacen_id'                => null,
                    'almacen_nombre'            => '',
                    'cantidad'                  => 0,
                    'cantidad_disponible'       => 0,
                    'cantidad_reservada'        => 0,
                    'fecha_vencimiento_proximo' => null,
                    'detalles_lotes'            => [],
                    'almacenes'                 => [],
                ]);
            }

            $productos[$pid]['cantidad']            += $fila['cantidad'];
            $productos[$pid]['cantidad_disponible'] += $fila['cantidad_disponible'];
            $productos[$pid]['cantidad_reservada']  += $fila['cantidad_reservada'];
            $productos[$pid]['almacenes'][]          = $fila;

            foreach ($fila['detalles_lotes'] as $lote) {
                $productos[$pid]['detalles_lotes'][] = $lote + [
                    'almacen_id'     => $fila['almacen_id'],
                    'almacen_nombre' => $fila['almacen_nombre'],
                ];
            }

            // Vencimiento más cercano entre almacenes (formato d/m/Y)
            $fecha  = $fila['fecha_vencimiento_proximo'];
            $actual = $productos[$pid]['fecha_vencimiento_proximo'];
            if ($fecha && (! $actual
                || \Carbon\Carbon::createFromFormat('d/m/Y', $fecha)->lt(\Carbon\Carbon::createFromFormat('d/m/Y', $actual)))) {
                $productos[$pid]['fecha_vencimiento_proximo'] = $fecha;
            }
        }

        foreach ($productos as &$producto) {
            // Almacenes ordenados por nombre; el primero se usa para ordenar por "almacén"
            usort($producto['almacenes'], fn ($a, $b) => strcmp((string) $a['almacen_nombre'], (string) $b['almacen_nombre']));
            $producto['almacen_nombre'] = $producto['almacenes'][0]['almacen_nombre'] ?? '';
        }
        unset($producto);

        return array_values($productos);
    }

    /**
     * Obtener lotes disponibles para un producto en un almacén específico
     * GET /api/inventario/lotes?producto_id=X&almacen_id=Y
     */
    public function apiLotes(Request $request): JsonResponse
    {
        try {
            $productoId = (int) $request->integer('producto_id', 0);
            $almacenId = (int) $request->integer('almacen_id', 0);

            if (!$productoId || !$almacenId) {
                return response()->json([
                    'success' => false,
                    'message' => 'Los parámetros producto_id y almacen_id son requeridos',
                ], 400);
            }

            // ✅ CRÍTICO: Filtrar por la empresa del usuario autenticado
            $empresaId = auth()->user()?->empresa_id;
            if (! $empresaId) {
                return response()->json(['success' => false, 'message' => 'Usuario sin empresa asignada'], 403);
            }

            // Obtener lotes del producto en el almacén especificado
            $lotes = StockProducto::query()
                ->where('producto_id', $productoId)
                ->where('almacen_id', $almacenId)
                ->whereHas('almacen', fn($q) => $q->where('empresa_id', $empresaId))
                ->where('cantidad', '>', 0)
                ->withoutTrashed()
                ->select('id', 'lote', 'fecha_vencimiento', 'cantidad', 'cantidad_disponible')
                ->orderBy('fecha_vencimiento', 'asc')
                ->orderBy('lote', 'asc')
                ->get();

            $lotesFormateados = $lotes->map(function ($stock) {
                return [
                    'id' => $stock->id,
                    'numero' => $stock->lote ?? 'Sin lote',
                    'fecha_vencimiento' => $stock->fecha_vencimiento ? $stock->fecha_vencimiento->toDateString() : null,
                    'cantidad' => $stock->cantidad,
                    'cantidad_disponible' => $stock->cantidad_disponible,
                ];
            });

            return response()->json([
                'success' => true,
                'data' => $lotesFormateados,
                'total' => count($lotesFormateados),
            ]);

        } catch (\Exception $e) {
            Log::error('Error en apiLotes', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener lotes: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Buscar productos por almacén con términos de búsqueda
     * Prioriza búsqueda por SKU (ID.SKU), luego nombre
     * GET /api/inventario/productos-almacen/{almacen_id}?q=search_term
     */
    public function buscarProductosAlmacen(Request $request, $almacenId): JsonResponse
    {
        try {
            // ✅ CRÍTICO: Obtener empresa del usuario para validar almacén
            $userEmpresaId = auth()->user()?->empresa_id;

            $searchTerm = $request->input('q', '');
            $limit = (int) $request->input('limit', 10);

            // ✅ CRÍTICO: Validar que el almacén pertenece a la empresa del usuario
            $almacen = Almacen::where('id', $almacenId)
                ->where('empresa_id', $userEmpresaId)
                ->firstOrFail();

            if (empty($searchTerm)) {
                return response()->json([
                    'success' => true,
                    'data' => [],
                    'total' => 0,
                ]);
            }

            // ✅ Productos por relevancia: ID > código de barras > SKU > nombre (ver Producto::scopeBuscarPrioridad).
            // Si hay coincidencia exacta (ej. lector de códigos), solo se devuelve esa.
            $productos = \App\Models\Producto::buscarPrioridad((string) $searchTerm)
                ->where('productos.empresa_id', $userEmpresaId)  // ✅ CRÍTICO: Solo productos de su empresa
                ->with('codigosBarra')
                ->limit($limit)
                ->get(['productos.id', 'productos.nombre', 'productos.sku', 'productos.codigo_barras']);

            // Stock de esos productos en este almacén (solo lo necesario, NO soft-deleted)
            $stockPorProducto = StockProducto::where('almacen_id', $almacenId)
                ->whereIn('producto_id', $productos->pluck('id'))
                ->withoutTrashed()
                ->orderBy('id')
                ->get()
                ->groupBy('producto_id');

            // Respetar el orden de relevancia; un producto puede tener varios lotes en el almacén
            $resultados = collect();
            foreach ($productos as $producto) {
                $lotes = $stockPorProducto->get($producto->id, collect());
                // Stock total del producto en el almacén (suma de todos sus lotes)
                $stockTotalProducto = (float) $lotes->sum('cantidad');
                $disponibleTotalProducto = (float) $lotes->sum('cantidad_disponible');

                foreach ($lotes as $sp) {
                    $resultados->push([
                        'id' => $sp->id,
                        'stock_producto_id' => $sp->id,
                        'producto_id' => $producto->id,
                        'nombre' => $producto->nombre,
                        'sku' => $producto->sku,
                        'codigo_barras' => $producto->codigo_barras,
                        'cantidad_disponible' => $sp->cantidad_disponible,
                        'cantidad_actual' => $sp->cantidad,
                        'lote' => $sp->lote,
                        'fecha_vencimiento' => $sp->fecha_vencimiento?->format('Y-m-d'),
                        'stock_total_producto' => $stockTotalProducto,
                        'disponible_total_producto' => $disponibleTotalProducto,
                        'cantidad_lotes' => $lotes->count(),
                        'producto' => $producto,
                        'existe_en_almacen' => true,
                    ]);
                }

                if ($lotes->isEmpty()) {
                    $resultados->push([
                        'id' => null,  // No hay stock_producto aún
                        'stock_producto_id' => null,
                        'producto_id' => $producto->id,
                        'nombre' => $producto->nombre,
                        'sku' => $producto->sku,
                        'codigo_barras' => $producto->codigo_barras,
                        'cantidad_disponible' => 0,
                        'cantidad_actual' => 0,
                        'lote' => null,
                        'fecha_vencimiento' => null,
                        'stock_total_producto' => 0,
                        'disponible_total_producto' => 0,
                        'cantidad_lotes' => 0,
                        'producto' => $producto,
                        'existe_en_almacen' => false,  // Marca como nuevo en almacén
                    ]);
                }
            }

            // ¿El término coincide EXACTO con el ID, un código de barras activo o el SKU del único producto encontrado?
            // El frontend lo usa para agregar directo a la tabla sin Enter (lector de códigos / ID tecleado).
            $termino = mb_strtolower(trim((string) $searchTerm));
            $unico = $productos->count() === 1 ? $productos->first() : null;
            $exacta = $unico && (
                (string) $unico->id === $termino
                || mb_strtolower((string) $unico->sku) === $termino
                || $unico->codigosBarra->contains(fn($cb) => $cb->activo && mb_strtolower((string) $cb->codigo) === $termino)
            );

            return response()->json([
                'success' => true,
                'data' => $resultados->toArray(),
                'total' => $resultados->count(),
                'exacta' => $exacta,
            ]);

        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Almacén no encontrado',
            ], 404);
        } catch (\Exception $e) {
            Log::error('Error en buscarProductosAlmacen', [
                'error' => $e->getMessage(),
                'almacen_id' => $almacenId,
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al buscar productos: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Crear stock_producto para un producto nuevo en un almacén
     * POST /api/inventario/crear-stock-producto
     */
    public function crearStockProducto(Request $request): JsonResponse
    {
        try {
            $productoId = (int) $request->input('producto_id');
            $almacenId = (int) $request->input('almacen_id');
            $sectorId = (int) $request->input('sector_id', null);
            $cantidad = (int) $request->input('cantidad', 0);
            $lote = $request->input('lote');                    // ✨ NUEVO
            $fechaVencimiento = $request->input('fecha_vencimiento'); // ✨ NUEVO

            if (!$productoId || !$almacenId) {
                return response()->json([
                    'success' => false,
                    'message' => 'producto_id y almacen_id son requeridos',
                ], 400);
            }

            \Log::info('🔄 [InventarioController] Creando stock', [
                'producto_id' => $productoId,
                'almacen_id' => $almacenId,
                'sector_id' => $sectorId,
                'cantidad' => $cantidad,
                'lote' => $lote,                    // ✨ NUEVO
                'fecha_vencimiento' => $fechaVencimiento, // ✨ NUEVO
            ]);

            // Validar que existan producto y almacén
            $producto = Producto::findOrFail($productoId);
            $almacen = Almacen::porEmpresa()->findOrFail($almacenId); // solo almacenes de la empresa

            // Verificar si ya existe stock para este producto en este almacén
            $stock = StockProducto::where('producto_id', $productoId)
                ->where('almacen_id', $almacenId)
                ->first();

            if ($stock) {
                // ✅ Actualizar stock existente
                \Log::info('🔄 [InventarioController] Actualizando stock existente', [
                    'id' => $stock->id,
                    'cantidad_anterior' => $stock->cantidad,
                    'cantidad_nueva' => $cantidad,
                ]);

                $stock->update([
                    'cantidad' => $cantidad,
                    'cantidad_disponible' => $cantidad,
                    'lote' => $lote ?? $stock->lote,                    // ✨ NUEVO
                    'fecha_vencimiento' => $fechaVencimiento ?? $stock->fecha_vencimiento, // ✨ NUEVO
                ]);

                // Recargar con relaciones
                $stock->load(['almacen', 'sector']);

                return response()->json([
                    'success' => true,
                    'message' => 'Stock actualizado correctamente',
                    'data' => [
                        'id' => $stock->id,
                        'stock_producto_id' => $stock->id,
                        'producto_id' => $stock->producto_id,
                        'nombre' => $producto->nombre,
                        'sku' => $producto->sku,
                        'codigo_barras' => $producto->codigo_barras,
                        'cantidad_actual' => (string) $stock->cantidad,
                        'cantidad_disponible' => (string) $stock->cantidad_disponible,
                        'almacen' => $stock->almacen,
                        'sector' => $stock->sector,
                    ],
                ]);
            }

            // ✅ Crear nuevo stock_producto con la cantidad enviada
            $nuevoStock = StockProducto::create([
                'producto_id' => $productoId,
                'almacen_id' => $almacenId,
                'sector_id' => $sectorId,
                'cantidad' => $cantidad,
                'cantidad_disponible' => $cantidad,
                'lote' => $lote,                    // ✨ NUEVO
                'fecha_vencimiento' => $fechaVencimiento, // ✨ NUEVO
            ]);

            // Cargar relaciones
            $nuevoStock->load(['almacen', 'sector']);

            \Log::info('✅ [InventarioController] Stock creado', [
                'id' => $nuevoStock->id,
                'cantidad' => $cantidad,
            ]);

            return response()->json([
                'success' => true,
                'message' => 'Stock actualizado correctamente',
                'data' => [
                    'id' => $nuevoStock->id,
                    'stock_producto_id' => $nuevoStock->id,
                    'producto_id' => $nuevoStock->producto_id,
                    'nombre' => $producto->nombre,
                    'sku' => $producto->sku,
                    'codigo_barras' => $producto->codigo_barras,
                    'cantidad_actual' => (string) $nuevoStock->cantidad,
                    'cantidad_disponible' => (string) $nuevoStock->cantidad_disponible,
                    'almacen' => $nuevoStock->almacen,
                    'sector' => $nuevoStock->sector,
                ],
            ]);

        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Producto o almacén no encontrado',
            ], 404);
        } catch (\Exception $e) {
            Log::error('Error en crearStockProducto', [
                'error' => $e->getMessage(),
                'producto_id' => $productoId ?? null,
                'almacen_id' => $almacenId ?? null,
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al crear stock: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Imprimir ajustes de inventario en formato A4
     * GET /inventario/ajuste/imprimir?formato=A4&accion=stream|download
     */
    public function imprimirAjustes(Request $request)
    {
        try {
            $ajusteId = (int) $request->query('ajuste_id', 0);
            $ajustes = [];

            if ($ajusteId > 0) {
                // Imprimir ajuste específico por ID (histórico)
                $ajuste = AjusteInventario::with([
                    'movimientos.stockProducto.producto',
                    'movimientos.stockProducto.almacen',
                    'almacen',
                    'user'
                ])->findOrFail($ajusteId);

                // Convertir movimientos a formato de ajustes para la plantilla
                $ajustes = $ajuste->movimientos->map(function ($movimiento) {
                    return [
                        'numero_documento' => $movimiento->numero_documento ?? '-',
                        'fecha' => $movimiento->created_at ?? $movimiento->fecha,
                        'producto_nombre' => $movimiento->stockProducto->producto->nombre ?? 'N/A',
                        'producto_sku' => $movimiento->stockProducto->producto->sku ?? 'N/A',
                        'almacen_nombre' => $movimiento->stockProducto->almacen->nombre ?? 'N/A',
                        'tipo_operacion' => $movimiento->tipo,
                        'tipo_ajuste_label' => $this->obtenerMotivoMovimiento($movimiento->tipo),  // ✅ Usar motivo en lugar de mapearTipo
                        'cantidad' => $movimiento->cantidad,
                        'cantidad_anterior' => $movimiento->cantidad_anterior ?? 0,
                        'cantidad_posterior' => $movimiento->cantidad_posterior ?? 0,
                        'observacion' => $movimiento->observacion,
                        'usuario' => $movimiento->user->name ?? 'Sistema',
                    ];
                })->toArray();

                // Datos del ajuste maestro
                $cabecera = [
                    'id' => $ajuste->id,
                    'numero' => $ajuste->numero,
                    'almacen_nombre' => $ajuste->almacen->nombre ?? 'N/A',
                    'usuario' => $ajuste->user->name ?? 'Sistema',
                    'fecha_creacion' => $ajuste->created_at,
                    'cantidad_productos' => $ajuste->cantidad_productos ?? 0,
                    'cantidad_entradas' => $ajuste->cantidad_entradas ?? 0,
                    'cantidad_salidas' => $ajuste->cantidad_salidas ?? 0,
                    'observacion' => $ajuste->observacion,
                    'estado' => $ajuste->estado ?? 'procesado',
                ];

                $almacenFiltro = $ajuste->almacen->nombre ?? 'Todos';
                $tipoAjusteFiltro = null;
            } else {
                // Obtener datos de sesión (para impresión inmediata después de procesar)
                $ajustes = session('ajustes_impresion', []);
                $almacenFiltro = session('almacen_filtro_impresion', null);
                $tipoAjusteFiltro = session('tipo_ajuste_filtro_impresion', null);
                $cabecera = session('cabecera_impresion', null);

                if (empty($ajustes)) {
                    return back()->with('error', 'No hay ajustes para imprimir. Por favor, prepara los datos primero.');
                }
            }

            // Preparar datos para la vista
            $datos = [
                'cabecera'              => $cabecera ?? [],
                'ajustes'               => collect($ajustes),
                'almacenFiltro'         => $almacenFiltro ?? 'Todos',
                'tipoAjusteFiltro'      => $tipoAjusteFiltro,
                'fecha_generacion'      => now()->format('d/m/Y H:i'),
                'usuario'               => auth()->user()->name ?? 'Sistema',
                'empresa'               => auth()->user()->empresa ?? config('app.name'),
            ];

            // Generar PDF
            $pdf = \Barryvdh\DomPDF\Facade\Pdf::loadView('impresion.inventario.ajustes-a4', $datos);
            $pdf->setPaper('A4', 'portrait');

            // Determinar acción (stream o download)
            $accion = $request->input('accion', 'stream');
            $nombreArchivo = 'ajustes_inventario_' . now()->format('Y-m-d_H-i-s') . '.pdf';

            if ($accion === 'download') {
                return $pdf->download($nombreArchivo);
            } else {
                return $pdf->stream($nombreArchivo);
            }

        } catch (\Exception $e) {
            Log::error('❌ [InventarioController::imprimirAjustes] Error', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            return back()->with('error', 'Error al generar PDF: ' . $e->getMessage());
        }
    }

    /**
     * API: Preparar ajustes para impresión
     * POST /api/inventario/ajuste/preparar-impresion
     */
    public function prepararImpresionAjustes(Request $request)
    {
        try {
            $ajustes = $request->input('ajustes', []);
            $almacenFiltro = $request->input('almacen_filtro');
            $tipoAjusteFiltro = $request->input('tipo_ajuste_filtro');
            $cabecera = $request->input('cabecera');

            if (empty($ajustes)) {
                return response()->json([
                    'success' => false,
                    'message' => 'No hay ajustes para imprimir',
                ], 422);
            }

            // Normalizar estructura de ajustes para asegurar campos correctos
            $ajustesNormalizados = array_map(function ($ajuste) {
                // Asegurar que los campos tengan los nombres esperados por la plantilla
                return [
                    'numero_documento' => $ajuste['numero_documento'] ?? '-',
                    'fecha' => $ajuste['fecha'] ?? $ajuste['created_at'] ?? now()->format('Y-m-d'),
                    'producto_nombre' => $ajuste['producto_nombre'] ?? $ajuste['nombre'] ?? 'N/A',
                    'producto_sku' => $ajuste['producto_sku'] ?? $ajuste['sku'] ?? 'N/A',
                    'almacen_nombre' => $ajuste['almacen_nombre'] ?? $ajuste['almacen'] ?? 'Sin almacén',
                    'tipo_operacion' => $ajuste['tipo_operacion'] ?? $ajuste['tipo'] ?? 'AJUSTE',
                    'tipo_ajuste_label' => $this->obtenerMotivoMovimiento($ajuste['tipo_operacion'] ?? $ajuste['tipo'] ?? 'AJUSTE'),  // ✅ Usar motivo en lugar de mapearTipo
                    'cantidad' => (float)($ajuste['cantidad'] ?? 0),
                    'cantidad_anterior' => (float)($ajuste['cantidad_anterior'] ?? 0),
                    'cantidad_posterior' => (float)($ajuste['cantidad_posterior'] ?? 0),
                    'observacion' => $ajuste['observacion'] ?? '-',
                    'usuario' => $ajuste['usuario'] ?? auth()->user()->name ?? 'Sistema',
                ];
            }, $ajustes);

            // Normalizar cabecera si existe
            $cabeceraFormato = [];
            if ($cabecera && is_array($cabecera)) {
                $cabeceraFormato = [
                    'id' => $cabecera['id'] ?? 'N/A',
                    'numero' => $cabecera['numero'] ?? 'N/A',
                    'almacen_nombre' => $cabecera['almacen_nombre'] ?? $almacenFiltro ?? 'N/A',
                    'usuario' => $cabecera['usuario'] ?? auth()->user()->name ?? 'Sistema',
                    'fecha_creacion' => $cabecera['fecha_creacion'] ?? now(),
                    'cantidad_productos' => $cabecera['cantidad_productos'] ?? 0,
                    'cantidad_entradas' => $cabecera['cantidad_entradas'] ?? 0,
                    'cantidad_salidas' => $cabecera['cantidad_salidas'] ?? 0,
                    'observacion' => $cabecera['observacion'] ?? '',
                    'estado' => $cabecera['estado'] ?? 'procesado',
                ];
            }

            // Guardar en sesión
            session([
                'ajustes_impresion'                => $ajustesNormalizados,
                'almacen_filtro_impresion'         => $almacenFiltro,
                'tipo_ajuste_filtro_impresion'     => $tipoAjusteFiltro,
                'cabecera_impresion'               => $cabeceraFormato,
            ]);

            return response()->json([
                'success' => true,
                'message' => 'Ajustes preparados para impresión',
                'cantidad_ajustes' => count($ajustesNormalizados),
            ]);

        } catch (\Exception $e) {
            Log::error('❌ [InventarioController::prepararImpresionAjustes] Error', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al preparar impresión: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Anular un ajuste de inventario y revertir todos sus movimientos
     * POST /api/inventario/ajuste/{id}/anular
     */
    public function anularAjuste(Request $request, AjusteInventario $ajuste): JsonResponse
    {
        try {
            // 1. Validar que solo admin pueda anular
            if (! auth()->user()->hasAnyRole(['admin', 'Super Admin'])) {
                return response()->json([
                    'success' => false,
                    'message' => 'Sin permisos para anular ajustes',
                ], 403);
            }

            // ✅ CRÍTICO: Solo ajustes de almacenes de la empresa del usuario
            if ($ajuste->almacen?->empresa_id !== auth()->user()->empresa_id) {
                return response()->json([
                    'success' => false,
                    'message' => 'Ajuste no encontrado',
                ], 404);
            }

            // 2. No anular si ya está anulado
            if ($ajuste->estado === AjusteInventario::ESTADO_ANULADO) {
                return response()->json([
                    'success' => false,
                    'message' => 'El ajuste ya está anulado',
                ], 422);
            }

            $motivo = $request->input('motivo', '');
            $movimientoService = new \App\Services\Stock\MovimientoInventarioService();

            DB::transaction(function () use ($ajuste, $motivo, $movimientoService) {
                // Bloquear y volver a leer: dos anulaciones simultáneas revertirían el stock dos veces
                $estadoActual = AjusteInventario::whereKey($ajuste->id)->lockForUpdate()->value('estado');
                if ($estadoActual === AjusteInventario::ESTADO_ANULADO) {
                    throw new \RuntimeException('El ajuste ya está anulado');
                }

                // 3. Cargar movimientos con relaciones
                $ajuste->load('movimientos.stockProducto.producto', 'almacen');

                // Agrupar movimientos por producto para registrar un movimiento agrupado por producto
                $movimientosPorProducto = [];

                foreach ($ajuste->movimientos as $movimiento) {
                    // Cada movimiento es un producto; los lotes que tocó y cuánto (+/-) van en observacion.detalles_lotes.
                    // Se revierte lote por lote (antes se revertía todo sobre el primer lote).
                    $obs = json_decode((string) $movimiento->observacion, true) ?: [];
                    $lotes = collect($obs['detalles_lotes'] ?? [])
                        ->filter(fn ($d) => ! empty($d['stock_producto_id']) && (float) ($d['cantidad'] ?? 0) != 0)
                        ->map(fn ($d) => ['stock_producto_id' => (int) $d['stock_producto_id'], 'delta' => (float) $d['cantidad']])
                        ->values();
                    if ($lotes->isEmpty()) {
                        $lotes = collect([['stock_producto_id' => (int) $movimiento->stock_producto_id, 'delta' => (float) $movimiento->cantidad]]);
                    }

                    foreach ($lotes as $l) {
                        // withTrashed: el registro pudo quedar en cero y borrarse; se restaura para devolverle el stock
                        $stockProducto = \App\Models\StockProducto::withTrashed()->with('producto')->lockForUpdate()->find($l['stock_producto_id']);
                        if (! $stockProducto) {
                            throw new \RuntimeException('Uno de los lotes del ajuste ya no existe; no se puede anular.');
                        }
                        if ($stockProducto->trashed()) {
                            $stockProducto->restore();
                        }
                        $producto = $stockProducto->producto;
                        $productoId = $producto->id;
                        $inversa = -$l['delta'];

                        // Revertir una entrada saca stock: debe seguir disponible (no vendido ni reservado)
                        if ($inversa < 0 && (float) $stockProducto->cantidad_disponible + $inversa < -0.000001) {
                            throw new \RuntimeException("{$producto->nombre}: solo quedan " . round((float) $stockProducto->cantidad_disponible, 2) .
                                ' disponibles y anular requiere sacar ' . round(abs($inversa), 2) . '.');
                        }

                        if (! isset($movimientosPorProducto[$productoId])) {
                            $totales = \App\Models\StockProducto::where('producto_id', $productoId)->where('almacen_id', $ajuste->almacen_id)
                                ->selectRaw('COALESCE(SUM(cantidad),0) t, COALESCE(SUM(cantidad_disponible),0) d, COALESCE(SUM(cantidad_reservada),0) r')->first();
                            $movimientosPorProducto[$productoId] = [
                                'producto_id'                  => $productoId,
                                'producto'                     => $producto,
                                'almacen_id'                   => $ajuste->almacen_id,
                                'movimientos'                  => [],
                                'cantidad_total'               => 0,
                                'cantidad_total_anterior'      => (float) $totales->t,
                                'cantidad_disponible_anterior' => (float) $totales->d,
                                'cantidad_reservada_anterior'  => (float) $totales->r,
                            ];
                        }

                        $antes = [(float) $stockProducto->cantidad, (float) $stockProducto->cantidad_disponible, (float) $stockProducto->cantidad_reservada];

                        // UN SOLO UPDATE (chk_suma_consistente) y sin truncar decimales (productos fraccionados)
                        DB::table('stock_productos')->where('id', $stockProducto->id)->incrementEach([
                            'cantidad'            => $inversa,
                            'cantidad_disponible' => $inversa,
                        ]);
                        $stockProducto->refresh();

                        $movimientosPorProducto[$productoId]['cantidad_total'] += $inversa;
                        $movimientosPorProducto[$productoId]['movimientos'][] = [
                            'stock_producto_id'             => $stockProducto->id,
                            'lote'                          => $stockProducto->lote,
                            'cantidad'                      => $inversa,
                            'cantidad_total_anterior'       => $antes[0],
                            'cantidad_total_posterior'      => (float) $stockProducto->cantidad,
                            'cantidad_disponible_anterior'  => $antes[1],
                            'cantidad_disponible_posterior' => (float) $stockProducto->cantidad_disponible,
                            'cantidad_reservada_anterior'   => $antes[2],
                            'cantidad_reservada_posterior'  => (float) $stockProducto->cantidad_reservada,
                        ];
                    }
                }

                // ✅ CORREGIDO (2026-04-05): Capturar totales del PRODUCTO DESPUÉS para cada producto
                foreach ($movimientosPorProducto as &$productoData) {
                    $productoData['cantidad_total_posterior'] = (float) \App\Models\StockProducto::where('producto_id', $productoData['producto_id'])
                        ->where('almacen_id', $productoData['almacen_id'])
                        ->sum('cantidad');

                    $productoData['cantidad_disponible_posterior'] = (float) \App\Models\StockProducto::where('producto_id', $productoData['producto_id'])
                        ->where('almacen_id', $productoData['almacen_id'])
                        ->sum('cantidad_disponible');

                    $productoData['cantidad_reservada_posterior'] = (float) \App\Models\StockProducto::where('producto_id', $productoData['producto_id'])
                        ->where('almacen_id', $productoData['almacen_id'])
                        ->sum('cantidad_reservada');
                }
                unset($productoData);

                // ✅ Registrar movimientos agrupados por producto usando el servicio
                foreach ($movimientosPorProducto as $productoData) {
                    $movimientoService->registrarMovimientoAgrupado(
                        $productoData['producto_id'],
                        $productoData['almacen_id'],
                        MovimientoInventario::TIPO_AJUSTE, // Tipo genérico para anulación
                        'ajuste_inventario',  // ✅ CORREGIDO (2026-04-05): Parámetro requerido
                        $productoData['cantidad_total'],
                        $ajuste->numero . '-REV',
                        $productoData['movimientos'],
                        [
                            // 'referencia_tipo' => 'ajuste_inventario',  // ← Movido a parámetro directo
                            'referencia_id' => $ajuste->id,
                            // ✅ CORREGIDO (2026-04-05): Pasar totales del PRODUCTO COMPLETO
                            'totales_previos' => [
                                'cantidad_total_anterior' => $productoData['cantidad_total_anterior'],
                                'cantidad_disponible_anterior' => $productoData['cantidad_disponible_anterior'],
                                'cantidad_reservada_anterior' => $productoData['cantidad_reservada_anterior'],
                            ],
                            'totales_posteriores' => [
                                'cantidad_total_posterior' => $productoData['cantidad_total_posterior'],
                                'cantidad_disponible_posterior' => $productoData['cantidad_disponible_posterior'],
                                'cantidad_reservada_posterior' => $productoData['cantidad_reservada_posterior'],
                            ],
                            'observacion_extra' => [
                                'ajuste_numero' => $ajuste->numero,
                                'motivo_anulacion' => $motivo,
                                'usuario_anulacion' => auth()->user()->name,
                            ],
                        ]
                    );
                }

                // 4. Actualizar el ajuste maestro
                $ajuste->update([
                    'estado' => AjusteInventario::ESTADO_ANULADO,
                    'motivo_anulacion' => $motivo,
                    'user_anulacion_id' => auth()->id(),
                    'fecha_anulacion' => now(),
                    'observacion' => ($ajuste->observacion ? $ajuste->observacion . ' | ' : '') .
                        '[ANULADO] por: ' . auth()->user()->name . ' - ' . now()->format('d/m/Y H:i') .
                        ($motivo ? " - Motivo: $motivo" : ''),
                ]);

                Log::info('✅ [InventarioController::anularAjuste] Ajuste anulado exitosamente con servicio centralizado', [
                    'ajuste_id' => $ajuste->id,
                    'ajuste_numero' => $ajuste->numero,
                    'user_id' => auth()->id(),
                    'motivo' => $motivo,
                    'movimientos_revertidos' => $ajuste->movimientos->count(),
                    'productos_afectados' => count($movimientosPorProducto),
                ]);
            });

            return response()->json([
                'success' => true,
                'message' => 'Ajuste anulado exitosamente',
                'data' => [
                    'ajuste_id' => $ajuste->id,
                    'numero' => $ajuste->numero,
                    'estado' => $ajuste->fresh()->estado,
                ],
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [InventarioController::anularAjuste] Error al anular ajuste', [
                'error' => $e->getMessage(),
                'ajuste_id' => $ajuste->id ?? null,
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al anular ajuste: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Imprimir merma de inventario
     */
    public function imprimirMerma(Request $request, $id): Response | \Symfony\Component\HttpFoundation\Response
    {
        // Obtener merma por ID (solo de la empresa del usuario; si no, 404)
        $merma = $this->mermaDeLaEmpresa($id);

        // Cargar relaciones
        $merma->load([
            'movimientos' => function ($query) {
                $query->with([
                    'stockProducto' => function ($sq) {
                        $sq->with([
                            'producto' => function ($pq) {
                                // Cargar precios con su tipo para obtener el precio COSTO
                                $pq->with([
                                    'precios' => function ($prq) {
                                        $prq->with('tipoPrecio');
                                    },
                                ]);
                            },
                            'almacen',
                        ]);
                    },
                    'user',
                ]);
            },
            'almacen',
            'user',
        ]);

        // Transformar movimientos a detalles con costos
        $detalles = $merma->movimientos->map(function ($movimiento) {
            $producto = $movimiento->stockProducto?->producto;
            $stockProducto = $movimiento->stockProducto;

            // Obtener precio COSTO desde precios_producto
            $precioCosto = 0;
            if ($producto) {
                // Buscar el precio de tipo COSTO
                $precioCostoObj = $producto->obtenerPrecio('COSTO');
                if ($precioCostoObj) {
                    $precioCosto = (float) $precioCostoObj->precio;
                } elseif ($producto->precio_compra) {
                    // Fallback a precio_compra si existe
                    $precioCosto = (float) $producto->precio_compra;
                } elseif ($producto->precio_venta) {
                    // Último fallback a precio_venta
                    $precioCosto = (float) $producto->precio_venta;
                }
            }

            $cantidadAbs = abs($movimiento->cantidad);
            $costoTotal = $cantidadAbs * $precioCosto;

            \Log::debug('✅ [ImprimirMerma] Precio COSTO Obtenido', [
                'producto_id' => $producto?->id,
                'producto_nombre' => $producto?->nombre,
                'precio_costo_tabla' => $precioCosto,
                'cantidad' => $cantidadAbs,
                'costo_total' => $costoTotal,
            ]);

            return [
                'id' => $movimiento->id,
                'cantidad' => $cantidadAbs,
                'costo_unitario' => (float) $precioCosto,
                'costo_total' => (float) $costoTotal,
                'lote' => $movimiento->numero_documento ?? null,
                'producto' => [
                    'id' => $producto?->id ?? 0,
                    'nombre' => $producto?->nombre ?? 'Producto desconocido',
                    'sku' => $producto?->sku ?? 'SIN-SKU',
                    'codigo' => $producto?->codigo ?? null,
                ],
            ];
        })->toArray();

        // Calcular totales
        $totalCosto = 0;
        $totalCantidad = 0;
        foreach ($merma->movimientos as $mov) {
            $totalCantidad += abs($mov->cantidad);

            $producto = $mov->stockProducto?->producto;
            $precioCosto = 0;

            if ($producto) {
                // Obtener precio COSTO desde precios_producto
                $precioCostoObj = $producto->obtenerPrecio('COSTO');
                if ($precioCostoObj) {
                    $precioCosto = (float) $precioCostoObj->precio;
                } elseif ($producto->precio_compra) {
                    $precioCosto = (float) $producto->precio_compra;
                } elseif ($producto->precio_venta) {
                    $precioCosto = (float) $producto->precio_venta;
                }
            }

            $totalCosto += abs($mov->cantidad) * $precioCosto;
        }

        // Transformar merma para la vista
        $mermaTransformada = [
            'id' => $merma->id,
            'numero' => $merma->numero,
            'fecha' => $merma->created_at,
            'almacen' => [
                'id' => $merma->almacen?->id ?? null,
                'nombre' => $merma->almacen?->nombre ?? 'Sin almacén',
            ],
            'usuario' => [
                'id' => $merma->user?->id ?? 0,
                'name' => $merma->user?->name ?? 'Sistema',
            ],
            'tipo_merma' => (string) $merma->tipo_merma,
            'motivo' => $merma->observacion ?? '',
            'observaciones' => $merma->observacion ?? '',
            'total_productos' => $merma->cantidad_productos ?? count($detalles),
            'total_cantidad' => (int) $totalCantidad,
            'total_costo' => (float) $totalCosto,
            'estado' => strtoupper($merma->estado ?? 'PENDIENTE'),
            'detalles' => $detalles,
        ];

        // Determinar formato
        $formato = $request->input('formato', 'A4');
        $accion = $request->input('accion', 'stream');

        // Seleccionar view según formato
        $viewMap = [
            'A4' => 'impresion.inventario.mermas-a4',
            'TICKET_80' => 'impresion.inventario.mermas-ticket-80',
            'TICKET_58' => 'impresion.inventario.mermas-ticket-58',
        ];

        $view = $viewMap[$formato] ?? $viewMap['A4'];

        // Renderizar y generar PDF
        try {
            // Obtener empresa para mostrar en el documento
            $empresa = auth()->user()->empresa ?? \App\Models\Empresa::first();

            $html = view($view, [
                'merma' => $mermaTransformada,
                'empresa' => $empresa,
            ])->render();
            $pdf = \Barryvdh\DomPDF\Facade\Pdf::loadHTML($html);

            if ($accion === 'download') {
                return $pdf->download("merma-{$merma->numero}.pdf");
            }

            return $pdf->stream();
        } catch (\Exception $e) {
            Log::error('❌ [ImprimirMerma] Error al generar PDF', [
                'error' => $e->getMessage(),
                'merma_id' => $id,
            ]);

            abort(500, 'Error al generar documento de impresión');
        }
    }

    /**
     * ✅ NUEVO (2026-06-02): Recorrer stock desde un movimiento inicial y validar/corregir continuidad
     *
     * Recorre todos los movimientos desde el inicial hasta el final, verificando:
     * 1. Que posterior de un movimiento = anterior del siguiente
     * 2. Que anterior + cambio = posterior (según tipo de movimiento)
     * 3. Que el invariante Total = Disponible + Reserva se cumpla
     */
    public function recorrerStock(Request $request): JsonResponse
    {
        $movimientoId = $request->integer('movimiento_id');

        // Obtener el movimiento inicial
        $movimientoInicial = MovimientoInventario::with('stockProducto.producto:id,sku,nombre')
            ->find($movimientoId);

        if (!$movimientoInicial) {
            return response()->json(['error' => 'Movimiento no encontrado'], 404);
        }

        $productoId = $movimientoInicial->stockProducto->producto_id;

        // Obtener movimientos del PRODUCTO desde el movimiento seleccionado EN ADELANTE
        $movimientos = MovimientoInventario::whereHas('stockProducto', function($query) use ($productoId) {
                $query->where('producto_id', $productoId);
            })
            ->where('created_at', '>=', $movimientoInicial->created_at)
            ->orderBy('created_at', 'ASC')
            ->select('id', 'tipo', 'cantidad', 'cantidad_total_anterior', 'cantidad_disponible_anterior', 'cantidad_reservada_anterior', 'anulado', 'created_at')
            ->get();

        // Encontrar el índice del movimiento inicial en esta colección
        $indiceInicial = $movimientos->search(fn($m) => $m->id === $movimientoId);

        if ($indiceInicial === false) {
            return response()->json(['error' => 'Movimiento no existe'], 404);
        }

        // Función auxiliar para aplicar lógica de movimiento
        $aplicarMovimiento = function($cambio, $tipo, &$tot, &$dis, &$res) {
            switch (true) {
                // SALIDA_VENTA: Descuenta Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_SALIDA_VENTA):
                    $tot += $cambio;  // negativo
                    $dis += $cambio;  // negativo
                    break;

                // ANULACION_VENTA: Regresa (incrementa) Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_ANULACION_VENTA):
                    $tot += $cambio;  // positivo
                    $dis += $cambio;  // positivo
                    break;

                // CONSUMO_RESERVA: Disminuye Reservado y Total
                case str_contains($tipo, MovimientoInventario::TIPO_CONSUMO_RESERVA):
                    $tot += $cambio;  // negativo
                    $res += $cambio;  // negativo
                    break;

                // ANULACION_CONSUMO_RESERVA: Regresa Reservado y Total
                case str_contains($tipo, MovimientoInventario::TIPO_ANULACION_CONSUMO_RESERVA):
                    $tot += $cambio;  // positivo
                    $res += $cambio;  // positivo
                    break;

                // RESERVA_PROFORMA: Disminuye Disponible e incrementa Reservado
                case str_contains($tipo, MovimientoInventario::TIPO_RESERVA_PROFORMA):
                    $res -= $cambio;  // invierte signo para incrementar (cantidad negativa = resta negativa = suma)
                    $dis += $cambio;  // mantiene signo para decrementar
                    break;

                // ANULACION_PROFORMA: Disminuye Reservado e incrementa Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_ANULACION_PROFORMA):
                    $res -= $cambio;  // invierte signo para decrementar
                    $dis += $cambio;  // mantiene signo para incrementar
                    break;

                // ENTRADA_COMPRA: Incrementa Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_ENTRADA_COMPRA):
                    $tot += $cambio;  // positivo
                    $dis += $cambio;  // positivo
                    break;

                // ANULACION_COMPRA: Disminuye Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_ANULACION_COMPRA):
                    $tot -= $cambio;  // negativo
                    $dis -= $cambio;  // negativo
                    break;

                // AJUSTE_ENTRADA: Incrementa Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_ENTRADA_AJUSTE):
                    $tot += $cambio;
                    $dis += $cambio;
                    break;

                // AJUSTE_SALIDA: Disminuye Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_SALIDA_AJUSTE):
                    $tot -= $cambio;
                    $dis -= $cambio;
                    break;

                // AJUSTE genérico: incrementa Total y Disponible
                case str_contains($tipo, MovimientoInventario::TIPO_AJUSTE):
                    $tot += $cambio;
                    $dis += $cambio;
                    break;

                default:
                    $tot += $cambio;
                    $dis += $cambio;
            }
        };

        // ✅ USAR LOS VALORES DEL MOVIMIENTO SELECCIONADO COMO PUNTO DE INICIO (no los del primer movimiento)
        $totalCorrecto = $movimientoInicial->cantidad_total_anterior ?? 0;
        $disponibleCorrecto = $movimientoInicial->cantidad_disponible_anterior ?? 0;
        $reservadoCorrecto = $movimientoInicial->cantidad_reservada_anterior ?? 0;

        // ✅ VALIDACIÓN: Detectar si los valores iniciales tienen problemas
        $advertenciaInicial = [];
        if ($totalCorrecto < 0) {
            $advertenciaInicial[] = "Total inicial negativo: $totalCorrecto";
        }
        if ($disponibleCorrecto < 0) {
            $advertenciaInicial[] = "Disponible inicial negativo: $disponibleCorrecto";
        }
        if ($reservadoCorrecto < 0) {
            $advertenciaInicial[] = "Reservado inicial negativo: $reservadoCorrecto";
        }
        if (abs($totalCorrecto - ($disponibleCorrecto + $reservadoCorrecto)) > 0.01) {
            $advertenciaInicial[] = "Invariante roto en valores iniciales: T($totalCorrecto) ≠ D($disponibleCorrecto) + R($reservadoCorrecto)";
        }

        // Recorrer movimientos desde el seleccionado EN ADELANTE y crear trace
        $trace = [];
        $movimientosARecorrer = $movimientos->slice($indiceInicial);

        foreach ($movimientosARecorrer as $mov) {
            $cambio = $mov->cantidad ?? 0;
            $tipo = $mov->tipo;

            // Si está anulado, invertir el cambio y mapear al tipo de anulación correspondiente
            if ($mov->anulado) {
                $cambio = -$cambio;
                if (str_contains($tipo, MovimientoInventario::TIPO_SALIDA_VENTA)) {
                    $tipo = MovimientoInventario::TIPO_ANULACION_VENTA;
                } elseif (str_contains($tipo, MovimientoInventario::TIPO_CONSUMO_RESERVA)) {
                    $tipo = MovimientoInventario::TIPO_ANULACION_CONSUMO_RESERVA;
                } elseif (str_contains($tipo, MovimientoInventario::TIPO_RESERVA_PROFORMA)) {
                    $tipo = MovimientoInventario::TIPO_ANULACION_PROFORMA;
                } elseif (str_contains($tipo, MovimientoInventario::TIPO_ENTRADA_COMPRA)) {
                    $tipo = MovimientoInventario::TIPO_ANULACION_COMPRA;
                }
            }

            // Valores anteriores (los que deberían ser)
            $anteriorTotal = $totalCorrecto;
            $anteriorDisponible = $disponibleCorrecto;
            $anteriorReservada = $reservadoCorrecto;

            // Aplicar movimiento para obtener valores posteriores correctos
            $aplicarMovimiento($cambio, $tipo, $totalCorrecto, $disponibleCorrecto, $reservadoCorrecto);

            // Detectar si hay diferencia con la BD
            $hayError = abs(($mov->cantidad_total_anterior ?? 0) - $anteriorTotal) > 0.01 ||
                        abs(($mov->cantidad_disponible_anterior ?? 0) - $anteriorDisponible) > 0.01 ||
                        abs(($mov->cantidad_reservada_anterior ?? 0) - $anteriorReservada) > 0.01;

            $trace[] = [
                'id' => $mov->id,
                'tipo' => $mov->tipo,
                'cambio' => $cambio,
                'valores_anteriores' => [
                    'total' => round($anteriorTotal, 2),
                    'disponible' => round($anteriorDisponible, 2),
                    'reservada' => round($anteriorReservada, 2),
                ],
                'valores_posteriores' => [
                    'total' => round($totalCorrecto, 2),
                    'disponible' => round($disponibleCorrecto, 2),
                    'reservada' => round($reservadoCorrecto, 2),
                ],
                'invariante_ok' => round($totalCorrecto - ($disponibleCorrecto + $reservadoCorrecto), 2) === 0,
                'tiene_error' => $hayError,
            ];
        }

        $ultimoMovimiento = $movimientosARecorrer->last();

        return response()->json([
            'exito' => true,
            'advertencias' => $advertenciaInicial,
            'stock_final_correcto' => [
                'total' => round($totalCorrecto, 2),
                'disponible' => round($disponibleCorrecto, 2),
                'reservado' => round($reservadoCorrecto, 2),
                'invariante' => round($totalCorrecto - ($disponibleCorrecto + $reservadoCorrecto), 2) === 0,
            ],
            'movimiento_inicial' => [
                'id' => $movimientoInicial->id,
                'tipo' => $movimientoInicial->tipo,
                'sku' => $movimientoInicial->stockProducto->producto->sku,
                'nombre' => $movimientoInicial->stockProducto->producto->nombre,
            ],
            'movimiento_final' => [
                'id' => $ultimoMovimiento->id,
                'tipo' => $ultimoMovimiento->tipo,
                'fecha' => $ultimoMovimiento->created_at->toISOString(),
            ],
            'trace' => $trace,
            'total_movimientos' => count($trace),
        ]);
    }

    /**
     * ✅ NUEVO (2026-06-02): Detectar inconsistencias en movimientos de inventario - VALIDACIÓN DETALLADA
     *
     * Validaciones:
     * 1. Valores negativos
     * 2. Coherencia interna: anterior + cambio = posterior (para cada métrica)
     * 3. Validación según tipo de movimiento:
     *    - SALIDA_VENTA: Descuenta Total y Disponible (Reserva no cambia)
     *    - CONSUMO_RESERVA: Descuenta Total y Reserva (Disponible no cambia)
     *    - RESERVA_PROFORMA: Incrementa Reserva, Disponible disminuye (Total no cambia)
     *    - ENTRADA_COMPRA: Incrementa Total y Disponible (Reserva no cambia)
     *    - AJUSTES: Pueden cambiar cualquier métrica
     *    - TRANSFERENCIA: Solo cambios en disponible/reserva
     * 4. Continuidad entre filas (posterior anterior = anterior actual)
     * 5. Anulaciones: Verifica coherencia pero considera que invierte movimientos
     */
    /**
     * Resumen por producto de los movimientos filtrados: entradas, salidas, vendido, ajustes, transferencias y neto.
     * Mismas reglas que estadisticasMovimientos (entradas/salidas sin transferencias ni reservas; sin anulados).
     * stock_actual es el stock de hoy en el almacén filtrado (o en todos).
     */
    private function resumenMovimientosPorProducto($query, ?int $almacenId): array
    {
        $esTransferencia = "m.tipo LIKE '%TRANSFERENCIA%'";
        $esReserva       = "(m.tipo LIKE '%RESERVA%' AND m.tipo <> 'CONSUMO_RESERVA')";

        $filas = DB::query()
            ->fromSub((clone $query)->toBase()->select('stock_producto_id', 'tipo', 'cantidad', 'anulado'), 'm')
            ->join('stock_productos as sp', 'sp.id', '=', 'm.stock_producto_id')
            ->join('productos as p', 'p.id', '=', 'sp.producto_id')
            ->selectRaw("p.id, p.nombre, p.sku,
                COUNT(*) as movimientos,
                COALESCE(SUM(m.cantidad) FILTER (WHERE NOT m.anulado AND m.cantidad > 0 AND NOT {$esTransferencia} AND NOT {$esReserva}), 0) as entradas,
                COALESCE(-SUM(m.cantidad) FILTER (WHERE NOT m.anulado AND m.cantidad < 0 AND NOT {$esTransferencia} AND NOT {$esReserva}), 0) as salidas,
                COALESCE(-SUM(m.cantidad) FILTER (WHERE NOT m.anulado AND m.tipo IN ('SALIDA_VENTA', 'CONSUMO_RESERVA')), 0) as vendido,
                COALESCE(SUM(m.cantidad) FILTER (WHERE NOT m.anulado AND m.tipo LIKE '%AJUSTE%'), 0) as ajustes,
                COALESCE(SUM(m.cantidad) FILTER (WHERE NOT m.anulado AND {$esTransferencia}), 0) as transferencias")
            ->groupBy('p.id', 'p.nombre', 'p.sku')
            ->get();

        $stockActual = StockProducto::whereIn('producto_id', $filas->pluck('id'))
            ->when($almacenId, fn ($q) => $q->where('almacen_id', $almacenId))
            ->groupBy('producto_id')
            ->selectRaw('producto_id, SUM(cantidad) as total')
            ->pluck('total', 'producto_id');

        return $filas->map(fn ($f) => [
            'producto_id'    => (int) $f->id,
            'nombre'         => $f->nombre,
            'sku'            => $f->sku,
            'movimientos'    => (int) $f->movimientos,
            'entradas'       => (float) $f->entradas,
            'salidas'        => (float) $f->salidas,
            'vendido'        => (float) $f->vendido,
            'ajustes'        => (float) $f->ajustes,
            // Neto por transferencias: 0 viendo todos los almacenes; +/- al filtrar uno
            'transferencias' => (float) $f->transferencias,
            'neto'           => (float) $f->entradas - (float) $f->salidas + (float) $f->transferencias,
            'stock_actual'   => (float) ($stockActual[$f->id] ?? 0),
        ])->sortByDesc('vendido')->values()->all();
    }

    /**
     * Excel de los movimientos filtrados: hoja de movimientos, resumen por producto y resumen por tipo.
     */
    public function exportarMovimientos(Request $request)
    {
        $limite    = 50000;
        $almacenId = $request->filled('almacen_id') ? $request->integer('almacen_id') : null;
        $query     = $this->queryMovimientosFiltrados($request);

        $total = (clone $query)->count();
        abort_if($total > $limite, 422, "Hay {$total} movimientos con estos filtros; el Excel admite hasta {$limite}. Acorta el período.");

        $desde = ($request->date('fecha_inicio') ?? now())->format('d/m/Y');
        $hasta = ($request->date('fecha_fin') ?? now())->format('d/m/Y');
        $nombreTipo = fn (string $t) => MovimientoInventario::nombreTipoLegible($t);
        // Algunas observaciones se guardan como JSON técnico: en el Excel va solo su "evento"
        $observacionLegible = function (?string $obs): ?string {
            $json = $obs !== null && str_starts_with(ltrim($obs), '{') ? json_decode($obs, true) : null;

            return is_array($json) ? ($json['evento'] ?? $json['motivo'] ?? $obs) : $obs;
        };

        $libro = new \PhpOffice\PhpSpreadsheet\Spreadsheet();

        // Hoja 1: movimientos
        $hoja = $libro->getActiveSheet();
        $hoja->setTitle('Movimientos');
        $hoja->setCellValue('A1', "Movimientos de inventario del {$desde} al {$hasta}");
        $hoja->getStyle('A1')->getFont()->setBold(true)->setSize(13);
        $hoja->fromArray(['Fecha', 'Tipo', 'ID Producto', 'Producto', 'SKU', 'Almacén', 'Cantidad', 'Stock antes', 'Stock después',
            'Documento', 'Usuario', 'Observación', 'Anulado'], null, 'A3');
        $hoja->getStyle('A3:M3')->getFont()->setBold(true);

        $fila = 4;
        (clone $query)->orderBy('id')->chunk(2000, function ($movimientos) use ($hoja, &$fila, $nombreTipo, $observacionLegible) {
            foreach ($movimientos as $m) {
                $stock = $m->stockProductoHistorico;
                $hoja->fromArray([
                    $m->fecha ? \Carbon\Carbon::parse($m->fecha)->format('d/m/Y H:i') : '',
                    $nombreTipo((string) $m->tipo),
                    $stock?->producto?->id,
                    $stock?->producto?->nombre,
                    $stock?->producto?->sku,
                    $stock?->almacen?->nombre,
                    (float) $m->cantidad,
                    (float) ($m->cantidad_total_anterior ?? $m->cantidad_anterior),
                    (float) ($m->cantidad_total_posterior ?? $m->cantidad_posterior),
                    $m->numero_documento,
                    $m->user?->name,
                    $observacionLegible($m->observacion),
                    $m->anulado ? 'Sí' : '',
                ], null, "A{$fila}", true);
                $fila++;
            }
        });
        $hoja->getStyle('G4:I' . max(4, $fila))->getNumberFormat()->setFormatCode('#,##0.00');
        // Anchos fijos: el ajuste automático sobre miles de filas tardaba ~20 s
        foreach (['A' => 16, 'B' => 24, 'C' => 11, 'D' => 40, 'E' => 12, 'F' => 20, 'G' => 10, 'H' => 12, 'I' => 13,
            'J' => 30, 'K' => 20, 'L' => 50, 'M' => 9] as $col => $ancho) {
            $hoja->getColumnDimension($col)->setWidth($ancho);
        }
        $hoja->freezePane('A4');
        $hoja->setAutoFilter('A3:M' . max(3, $fila - 1));

        // Hoja 2: resumen por producto
        $hoja = $libro->createSheet();
        $hoja->setTitle('Por producto');
        $hoja->setCellValue('A1', "Resumen por producto del {$desde} al {$hasta}");
        $hoja->getStyle('A1')->getFont()->setBold(true)->setSize(13);
        $hoja->fromArray(['ID Producto', 'Producto', 'SKU', 'Movimientos', 'Entradas', 'Salidas', 'Vendido', 'Ajustes (neto)',
            'Transferencias (neto)', 'Neto del período', 'Stock actual'], null, 'A3');
        $hoja->getStyle('A3:K3')->getFont()->setBold(true);
        $fila = 4;
        foreach ($this->resumenMovimientosPorProducto($query, $almacenId) as $r) {
            $hoja->fromArray([$r['producto_id'], $r['nombre'], $r['sku'], $r['movimientos'], $r['entradas'], $r['salidas'],
                $r['vendido'], $r['ajustes'], $r['transferencias'], $r['neto'], $r['stock_actual']], null, "A{$fila}", true);
            $fila++;
        }
        $hoja->getStyle('E4:K' . max(4, $fila))->getNumberFormat()->setFormatCode('#,##0.00');
        foreach (range('A', 'K') as $col) {
            $hoja->getColumnDimension($col)->setAutoSize(true);
        }
        $hoja->freezePane('A4');
        $hoja->setAutoFilter('A3:K' . max(3, $fila - 1));

        // Hoja 3: resumen por tipo
        $hoja = $libro->createSheet();
        $hoja->setTitle('Por tipo');
        $hoja->fromArray(['Tipo', 'Movimientos', 'Anulados', 'Unidades que entran', 'Unidades que salen'], null, 'A1');
        $hoja->getStyle('A1:E1')->getFont()->setBold(true);
        $fila = 2;
        foreach ($this->estadisticasMovimientos($query)['por_tipo'] as $t) {
            $hoja->fromArray([$nombreTipo($t['tipo']), $t['movimientos'], $t['anulados'], $t['unidades_entrada'], $t['unidades_salida']], null, "A{$fila}", true);
            $fila++;
        }
        $hoja->getStyle('D2:E' . max(2, $fila))->getNumberFormat()->setFormatCode('#,##0.00');
        foreach (range('A', 'E') as $col) {
            $hoja->getColumnDimension($col)->setAutoSize(true);
        }

        $libro->setActiveSheetIndex(0);
        $nombre = 'movimientos_' . now()->format('Y-m-d_His') . '.xlsx';

        return response()->streamDownload(function () use ($libro) {
            (new \PhpOffice\PhpSpreadsheet\Writer\Xlsx($libro))->save('php://output');
        }, $nombre, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
    }

    /**
     * Kardex de un producto en un período (todos los almacenes o uno): stock inicial, cada movimiento con su saldo y stock final.
     *
     * Se reconstruye por lote con cantidad_anterior/cantidad_posterior (los campos cantidad_total_* no significan lo mismo
     * en todos los módulos). Si un movimiento empieza con un stock distinto al que dejó el anterior del mismo lote, hubo un
     * cambio sin movimiento registrado: se agrega una fila "salto" con la diferencia para que el saldo cuadre y se vea el hueco.
     */
    private function kardexProducto(int $productoId, ?int $almacenId, \Carbon\Carbon $desde, \Carbon\Carbon $hasta): ?array
    {
        $producto = \App\Models\Producto::find($productoId, ['id', 'nombre', 'sku']); // Scope de empresa: otro tenant da null
        if (! $producto) {
            return null;
        }

        $lotes = StockProducto::withTrashed()
            ->with('almacen:id,nombre')
            ->where('producto_id', $productoId)
            ->when($almacenId, fn ($q) => $q->where('almacen_id', $almacenId))
            ->get(['id', 'almacen_id', 'lote', 'cantidad', 'deleted_at'])
            ->keyBy('id');
        $ids    = $lotes->keys()->all();
        $inicio = $desde->copy()->startOfDay();
        $fin    = $hasta->copy()->endOfDay();

        // Estado de cada lote al inicio: último movimiento anterior; si no hay, el primero desde el inicio (su "antes");
        // si el lote nunca se movió, su cantidad actual.
        $ultimoAntes = MovimientoInventario::whereIn('stock_producto_id', $ids)->where('fecha', '<', $inicio)
            ->orderBy('stock_producto_id')->orderByDesc('id')
            ->selectRaw('DISTINCT ON (stock_producto_id) stock_producto_id, cantidad_posterior')
            ->pluck('cantidad_posterior', 'stock_producto_id');
        $primeroDesde = MovimientoInventario::whereIn('stock_producto_id', $ids)->where('fecha', '>=', $inicio)
            ->orderBy('stock_producto_id')->orderBy('id')
            ->selectRaw('DISTINCT ON (stock_producto_id) stock_producto_id, cantidad_anterior')
            ->pluck('cantidad_anterior', 'stock_producto_id');

        $estado = [];
        foreach ($lotes as $id => $lote) {
            $estado[$id] = (float) ($ultimoAntes[$id] ?? $primeroDesde[$id] ?? ($lote->trashed() ? 0 : $lote->cantidad));
        }
        $stockInicial = array_sum($estado);

        $limite      = 5000;
        $movimientos = MovimientoInventario::with('user:id,name')
            ->whereIn('stock_producto_id', $ids)
            ->whereBetween('fecha', [$inicio, $fin])
            ->orderBy('id') // Orden de registro: la fecha de una transferencia es la del documento, no la del cambio de stock
            ->limit($limite + 1)
            ->get();
        $truncado = $movimientos->count() > $limite;
        $movimientos = $movimientos->take($limite);

        $urlDocumento = $this->resolvedorUrlDocumento($movimientos);
        $nombreTipo   = fn (string $t) => MovimientoInventario::nombreTipoLegible($t);
        $saldo        = $stockInicial;
        $filas        = [];
        $entradas = $salidas = $saltos = 0.0;
        $numSaltos = 0;

        foreach ($movimientos as $m) {
            $lote     = $lotes[$m->stock_producto_id];
            $almacen  = $lote->almacen?->nombre;
            $antes    = $m->cantidad_anterior !== null ? (float) $m->cantidad_anterior : $estado[$m->stock_producto_id];
            $cantidad = (float) $m->cantidad;

            $diferencia = $antes - $estado[$m->stock_producto_id];
            if (abs($diferencia) > 0.0001) {
                $saldo += $diferencia;
                $saltos += $diferencia;
                $numSaltos++;
                $filas[] = [
                    'tipo_fila' => 'salto', 'fecha' => $m->fecha?->toISOString(), 'tipo' => null,
                    'descripcion' => 'Cambio sin movimiento registrado', 'almacen' => $almacen, 'lote' => $lote->lote,
                    'cantidad' => $diferencia, 'saldo' => $saldo,
                ];
            }

            $despues = $m->cantidad_posterior !== null ? (float) $m->cantidad_posterior : $antes + $cantidad;
            $estado[$m->stock_producto_id] = $despues;
            $saldo += $despues - $antes;
            $cantidad > 0 ? $entradas += $cantidad : $salidas -= $cantidad;

            $filas[] = [
                'tipo_fila'     => 'movimiento',
                'id'            => $m->id,
                'fecha'         => $m->fecha?->toISOString(),
                'tipo'          => $m->tipo,
                'descripcion'   => $nombreTipo((string) $m->tipo),
                'documento'     => $m->numero_documento,
                'documento_url' => $urlDocumento($m),
                'almacen'       => $almacen,
                'lote'          => $lote->lote,
                'cantidad'      => $cantidad,
                'saldo'         => $saldo,
                'usuario'       => $m->user?->name,
                'anulado'       => (bool) $m->anulado,
            ];
        }

        $stockActual = (float) $lotes->reject(fn ($l) => $l->trashed())->sum('cantidad');

        return [
            'producto'      => ['id' => $producto->id, 'nombre' => $producto->nombre, 'sku' => $producto->sku],
            'almacen_id'    => $almacenId,
            'desde'         => $inicio->toDateString(),
            'hasta'         => $fin->toDateString(),
            'stock_inicial' => $stockInicial,
            'entradas'      => $entradas,
            'salidas'       => $salidas,
            'saltos'        => $saltos,
            'num_saltos'    => $numSaltos,
            'stock_final'   => $saldo,
            // Solo comparable si el período llega a hoy: si difieren, hubo cambios sin movimiento después del último
            'stock_actual'  => $fin->isToday() || $fin->isFuture() ? $stockActual : null,
            'truncado'      => $truncado,
            'filas'         => $filas,
        ];
    }

    /**
     * Excel del kardex: de un producto (kardex_producto_id) o de todos los productos con movimientos según los filtros,
     * uno debajo de otro en la misma hoja. Período y almacén salen de los filtros de la pantalla.
     */
    public function exportarKardex(Request $request)
    {
        $limiteProductos = 300;
        $desde     = $request->date('fecha_inicio') ?? now()->startOfDay();
        $hasta     = $request->date('fecha_fin') ?? now();
        $almacenId = $request->filled('almacen_id') ? $request->integer('almacen_id') : null;

        if ($request->filled('kardex_producto_id')) {
            $productoIds = [$request->integer('kardex_producto_id')];
        } else {
            $productoIds = collect($this->resumenMovimientosPorProducto($this->queryMovimientosFiltrados($request), $almacenId))
                ->sortBy('nombre')->pluck('producto_id')->all();
            abort_if(count($productoIds) > $limiteProductos, 422,
                count($productoIds) . " productos con estos filtros; el Excel de kardex admite hasta {$limiteProductos}. Filtra por almacén, tipo o un período más corto.");
        }

        $libro = new \PhpOffice\PhpSpreadsheet\Spreadsheet();
        $hoja  = $libro->getActiveSheet();
        $hoja->setTitle('Kardex');
        $almacen = $almacenId ? Almacen::porEmpresa()->find($almacenId)?->nombre : 'Todos los almacenes';
        $hoja->setCellValue('A1', 'Kardex del ' . $desde->format('d/m/Y') . ' al ' . $hasta->format('d/m/Y') . " · {$almacen}");
        $hoja->getStyle('A1')->getFont()->setBold(true)->setSize(13);

        $fila = 3;
        foreach ($productoIds as $productoId) {
            $k = $this->kardexProducto($productoId, $almacenId, $desde, $hasta);
            if (! $k) {
                continue;
            }

            $hoja->setCellValue("A{$fila}", "#{$k['producto']['id']} {$k['producto']['nombre']}" . ($k['producto']['sku'] ? " ({$k['producto']['sku']})" : ''));
            $hoja->getStyle("A{$fila}")->getFont()->setBold(true)->setSize(12);
            $fila++;
            $hoja->fromArray(['Stock inicial', $k['stock_inicial'], 'Entradas', $k['entradas'], 'Salidas', $k['salidas'],
                'Sin movimiento registrado', $k['saltos'], 'Stock final', $k['stock_final'], 'Stock hoy', $k['stock_actual']], null, "A{$fila}", true);
            $hoja->getStyle("A{$fila}:L{$fila}")->getFont()->setItalic(true);
            $fila++;
            $hoja->fromArray(['Fecha', 'Movimiento', 'Documento', 'Almacén', 'Lote', 'Cantidad', 'Saldo', 'Usuario'], null, "A{$fila}");
            $hoja->getStyle("A{$fila}:H{$fila}")->getFont()->setBold(true);
            $hoja->getStyle("A{$fila}:H{$fila}")->getFill()->setFillType('solid')->getStartColor()->setRGB('E5E7EB');
            $fila++;

            $hoja->fromArray(['', 'Stock inicial', '', '', '', null, $k['stock_inicial']], null, "A{$fila}", true);
            $fila++;
            foreach ($k['filas'] as $f) {
                $hoja->fromArray([
                    $f['fecha'] ? \Carbon\Carbon::parse($f['fecha'])->timezone(config('app.timezone'))->format('d/m/Y H:i') : '',
                    ($f['tipo_fila'] === 'salto' ? '⚠ ' : '') . $f['descripcion'] . (! empty($f['anulado']) ? ' (anulado)' : ''),
                    $f['documento'] ?? '',
                    $f['almacen'],
                    $f['lote'],
                    $f['cantidad'],
                    $f['saldo'],
                    $f['usuario'] ?? '',
                ], null, "A{$fila}", true);
                if ($f['tipo_fila'] === 'salto') {
                    $hoja->getStyle("A{$fila}:H{$fila}")->getFill()->setFillType('solid')->getStartColor()->setRGB('FEF3C7');
                }
                $fila++;
            }
            $hoja->fromArray(['', 'Stock final del período', '', '', '', null, $k['stock_final']], null, "A{$fila}", true);
            $hoja->getStyle("A{$fila}:H{$fila}")->getFont()->setBold(true);
            $fila += 2;
        }

        $hoja->getStyle("B3:L{$fila}")->getNumberFormat()->setFormatCode('#,##0.00');
        $hoja->getStyle("A3:A{$fila}")->getNumberFormat()->setFormatCode('@');
        foreach (['A' => 16, 'B' => 30, 'C' => 24, 'D' => 18, 'E' => 10, 'F' => 11, 'G' => 11, 'H' => 22, 'I' => 11, 'J' => 10, 'K' => 10, 'L' => 10] as $col => $ancho) {
            $hoja->getColumnDimension($col)->setWidth($ancho);
        }

        $nombre = count($productoIds) === 1 ? "kardex_{$productoIds[0]}_" : 'kardex_productos_';

        return response()->streamDownload(function () use ($libro) {
            (new \PhpOffice\PhpSpreadsheet\Writer\Xlsx($libro))->save('php://output');
        }, $nombre . now()->format('Y-m-d_His') . '.xlsx', ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
    }

    /**
     * Devuelve una función que da el enlace al documento de origen de un movimiento (venta, compra, transferencia...).
     * Recibe los movimientos a resolver para buscar en una sola consulta los que solo guardan el número.
     */
    private function resolvedorUrlDocumento($movimientos): \Closure
    {
        // Enlace al documento de origen (venta, compra, proforma, ajuste...). Algunas compras y transferencias
        // solo guardan el número: se resuelven por número en una sola consulta por tipo.
        $sinId = $movimientos->filter(fn ($m) => ! $m->referencia_id && $m->numero_documento);
        $comprasPorNumero = \App\Models\Compra::whereIn('numero', $sinId->where('referencia_tipo', 'compra')->pluck('numero_documento')->unique())
            ->pluck('id', 'numero');
        $transferenciasPorNumero = \App\Models\TransferenciaInventario::whereIn('numero', $sinId->filter(fn ($m) => str_starts_with((string) $m->numero_documento, 'TRF-'))->pluck('numero_documento')->unique())
            ->pluck('id', 'numero');

        return function ($m) use ($comprasPorNumero, $transferenciasPorNumero): ?string {
            $id   = $m->referencia_id;
            $tipo = $m->referencia_tipo;
            if (! $id && $tipo === 'compra') {
                $id = $comprasPorNumero[$m->numero_documento] ?? null;
            }
            if (! $id && str_starts_with((string) $m->numero_documento, 'TRF-')) {
                $id   = $transferenciasPorNumero[$m->numero_documento] ?? null;
                $tipo = 'transferencia';
            }
            if (! $id) {
                return null;
            }

            return match ($tipo) {
                'venta', 'venta_devolucion', 'venta_anulacion' => "/ventas/{$id}",
                'compra'                                       => "/compras/{$id}",
                'proforma'                                     => "/proformas/{$id}",
                'ajuste', 'ajuste_inventario'                  => "/inventario/ajustes/{$id}",
                'transferencia'                                => "/inventario/transferencias/{$id}",
                'merma'                                        => "/inventario/mermas/{$id}",
                'EDICION_PRODUCTO'                             => "/productos/{$id}/edit",
                default                                        => null,
            };
        };
    }

    /**
     * Movimientos filtrados según la request (pantalla, resumen por producto y Excel usan la misma consulta).
     * Siempre limitado a la empresa del usuario.
     */
    private function queryMovimientosFiltrados(Request $request)
    {
        $fechaInicio = $request->date('fecha_inicio') ?? now()->startOfDay();
        $fechaFin    = $request->date('fecha_fin') ?? now();
        $tipo        = $request->filled('tipo') ? $request->string('tipo') : null;
        $almacenId   = $request->filled('almacen_id') ? $request->integer('almacen_id') : null;
        $productoId  = $request->filled('producto_id') ? $request->integer('producto_id') : null;
        $productoBusqueda = $request->filled('producto_busqueda') ? $request->string('producto_busqueda') : null;
        $observaciones = $request->filled('observaciones') ? $request->string('observaciones') : null;
        $numeroDocumento = $request->filled('numero_documento') ? $request->string('numero_documento') : null;
        $anulado     = $request->filled('anulado') ? $request->boolean('anulado') : null;
        $esReversión = $request->filled('es_reversión') ? $request->boolean('es_reversión') : null;
        $referenciaTipo = $request->filled('referencia_tipo') ? $request->string('referencia_tipo') : null;
        $usuarioId   = $request->filled('usuario_id') ? $request->integer('usuario_id') : null;

        // ✅ MEJORADO (2026-02-18): Incluir información de conversiones de unidades
        $query = MovimientoInventario::with([
            'stockProductoHistorico.producto:id,nombre,sku,unidad_medida_id',
            'stockProductoHistorico.producto.unidad:id,codigo',
            'stockProductoHistorico.almacen:id,nombre',
            'user:id,name,email',
            'user.roles:id,name',
            'unidadVenta:id,nombre',
            'unidadBase:id,nombre',
        ])->porFecha($fechaInicio, $fechaFin);

        if ($tipo && ! empty($tipo)) {
            $query->porTipo($tipo);
        }

        if ($almacenId && $almacenId > 0) {
            $query->porAlmacen($almacenId);
        }

        // Buscar por ID específico O por búsqueda flexible
        if ($productoId && $productoId > 0) {
            $query->porProducto($productoId);
        } elseif ($productoBusqueda && ! empty($productoBusqueda)) {
            // ✅ MODIFICADO (2026-03-27): Usar búsqueda con PRIORIDAD (ID primero, luego SKU)
            $query->porProductoBusquedaConPrioridad($productoBusqueda);
        }

        // Filtrar por observaciones
        if ($observaciones && ! empty($observaciones)) {
            $query->porObservaciones($observaciones);
        }

        // Filtrar por número de documento
        if ($numeroDocumento && ! empty($numeroDocumento)) {
            $query->where('numero_documento', 'LIKE', '%' . $numeroDocumento . '%');
        }

        // Filtrar por estado (anulado)
        if ($anulado !== null) {
            $query->where('anulado', $anulado);
        }

        // ✅ NUEVO: Filtrar por reversiones (es_reversión=true filtra solo ENTRADA_AJUSTE)
        if ($esReversión === true) {
            $query->where('tipo', 'ENTRADA_AJUSTE');
        }

        // ✅ NUEVO (2026-03-27): Filtrar por tipo de referencia (proforma, venta, etc)
        if ($referenciaTipo && ! empty($referenciaTipo)) {
            $query->where('referencia_tipo', $referenciaTipo);
        }

        if ($usuarioId) {
            $query->where('user_id', $usuarioId);
        }

        // ✅ CRÍTICO: Filtrar por empresa del usuario - Solo mostrar movimientos de su empresa
        $empresaUsuario = auth()->user()?->empresa;
        if ($empresaUsuario) {
            $query->whereHas('stockProductoHistorico.producto', function ($q) use ($empresaUsuario) {
                $q->where('empresa_id', $empresaUsuario->id);
            });
        }

        return $query;
    }

    /**
     * Estadísticas del filtro actual de movimientos: cantidad de movimientos y de unidades por grupo.
     * Entradas/Salidas excluyen transferencias (solo mueven stock entre almacenes) y reservas de proformas
     * (no cambian el total). Las unidades no cuentan movimientos anulados.
     */
    private function estadisticasMovimientos($query): array
    {
        $filas = (clone $query)->toBase()
            ->selectRaw("DATE(fecha) as dia, tipo,
                COUNT(*) as movimientos,
                COUNT(*) FILTER (WHERE anulado) as anulados,
                COUNT(*) FILTER (WHERE NOT anulado AND cantidad > 0) as mov_entrada,
                COUNT(*) FILTER (WHERE NOT anulado AND cantidad < 0) as mov_salida,
                COALESCE(SUM(cantidad) FILTER (WHERE NOT anulado AND cantidad > 0), 0) as uni_entrada,
                COALESCE(-SUM(cantidad) FILTER (WHERE NOT anulado AND cantidad < 0), 0) as uni_salida")
            ->groupByRaw('DATE(fecha), tipo')
            ->get();

        $grupo = function (string $tipo): string {
            return match (true) {
                str_contains($tipo, 'TRANSFERENCIA')                            => 'transferencia',
                str_contains($tipo, 'RESERVA') && $tipo !== 'CONSUMO_RESERVA' => 'reserva',
                $tipo === 'SALIDA_VENTA' || $tipo === 'CONSUMO_RESERVA'        => 'venta',
                str_contains($tipo, 'MERMA')                                    => 'merma',
                str_contains($tipo, 'AJUSTE')                                   => 'ajuste',
                str_contains($tipo, 'COMPRA')                                   => 'compra',
                default                                                         => 'otro',
            };
        };

        $s = [
            'total_movimientos'  => 0, 'total_anulados' => 0,
            'total_entradas'     => 0, 'unidades_entradas' => 0.0,
            'total_salidas'      => 0, 'unidades_salidas' => 0.0,
            'total_ventas'       => 0, 'unidades_vendidas' => 0.0,
            'total_compras'      => 0, 'unidades_compradas' => 0.0,
            'total_transferencias' => 0, 'unidades_transferidas' => 0.0,
            'total_ajustes'      => 0, 'total_mermas' => 0, 'unidades_mermas' => 0.0,
        ];
        $porTipo = [];
        $porDia  = [];

        foreach ($filas as $f) {
            $g          = $grupo($f->tipo);
            $movs       = (int) $f->movimientos;
            $uniEntrada = (float) $f->uni_entrada;
            $uniSalida  = (float) $f->uni_salida;

            $s['total_movimientos'] += $movs;
            $s['total_anulados']    += (int) $f->anulados;

            if (! in_array($g, ['transferencia', 'reserva'], true)) {
                $s['total_entradas']    += (int) $f->mov_entrada;
                $s['unidades_entradas'] += $uniEntrada;
                $s['total_salidas']     += (int) $f->mov_salida;
                $s['unidades_salidas']  += $uniSalida;
            }

            match ($g) {
                // Neto: una devolución con signo positivo resta de lo vendido
                'venta'         => [$s['total_ventas'] += $movs, $s['unidades_vendidas'] += $uniSalida - $uniEntrada],
                'compra'        => [$s['total_compras'] += $movs, $s['unidades_compradas'] += $uniEntrada - $uniSalida],
                // Cada transferencia genera una salida y una entrada: se cuenta la salida
                'transferencia' => [$s['total_transferencias'] += (int) $f->mov_salida, $s['unidades_transferidas'] += $uniSalida],
                'ajuste'        => $s['total_ajustes'] += $movs,
                'merma'         => [$s['total_mermas'] += $movs, $s['unidades_mermas'] += $uniSalida],
                default         => null,
            };

            $t = $porTipo[$f->tipo] ??= ['tipo' => $f->tipo, 'grupo' => $g, 'movimientos' => 0, 'anulados' => 0, 'unidades_entrada' => 0.0, 'unidades_salida' => 0.0];
            $t['movimientos']      += $movs;
            $t['anulados']         += (int) $f->anulados;
            $t['unidades_entrada'] += $uniEntrada;
            $t['unidades_salida']  += $uniSalida;
            $porTipo[$f->tipo] = $t;

            $d = $porDia[$f->dia] ??= ['fecha' => $f->dia, 'entradas' => 0.0, 'salidas' => 0.0, 'ventas' => 0.0, 'transferencias' => 0.0, 'mermas' => 0.0];
            if (! in_array($g, ['transferencia', 'reserva'], true)) {
                $d['entradas'] += $uniEntrada;
                $d['salidas']  += $uniSalida;
            }
            match ($g) {
                'venta'         => $d['ventas'] += $uniSalida - $uniEntrada,
                'transferencia' => $d['transferencias'] += $uniSalida,
                'merma'         => $d['mermas'] += $uniSalida,
                default         => null,
            };
            $porDia[$f->dia] = $d;
        }

        $alcance = DB::query()
            ->fromSub((clone $query)->toBase()->select('stock_producto_id'), 'm')
            ->join('stock_productos as sp', 'sp.id', '=', 'm.stock_producto_id')
            ->selectRaw('COUNT(DISTINCT sp.producto_id) as productos, COUNT(DISTINCT sp.almacen_id) as almacenes')
            ->first();

        usort($porTipo, fn ($a, $b) => $b['movimientos'] <=> $a['movimientos']);
        ksort($porDia);

        return $s + [
            'productos_afectados' => (int) ($alcance->productos ?? 0),
            'almacenes_activos'   => (int) ($alcance->almacenes ?? 0),
            'por_tipo'            => array_values($porTipo),
            'tendencia'           => array_values($porDia),
        ];
    }

    private function detectarInconsistenciasMovimientos($movimientosMapeos)
    {
        // Procesar cada movimiento para detectar inconsistencias
        $movimientosProcesados = $movimientosMapeos->map(function ($movimiento, $index) use ($movimientosMapeos) {
            $inconsistencias = [];
            $tieneInconsistencia = false;
            $tipo = $movimiento['tipo'] ?? '';
            $esAnulado = $movimiento['anulado'] ?? false;
            $cambio = $movimiento['cantidad'] ?? 0;

            // ✅ NUEVO (2026-06-28): Usar TOTALES de todos los lotes (no valores del lote específico)
            $totAnt = $movimiento['cantidad_total_anterior'] ?? 0;
            $totPos = $movimiento['cantidad_total_posterior'] ?? 0;
            $disAnt = $movimiento['disponible_total_anterior'] ?? 0;
            $disPos = $movimiento['disponible_total_posterior'] ?? 0;
            $resAnt = $movimiento['reservada_total_anterior'] ?? 0;
            $resPos = $movimiento['reservada_total_posterior'] ?? 0;

            // ✅ Validación 1: Valores negativos (casi nunca permitidos)
            if ($totAnt < 0 || $totPos < 0) {
                $inconsistencias[] = "❌ Total negativo (Ant: $totAnt, Pos: $totPos)";
                $tieneInconsistencia = true;
            }
            if ($disAnt < 0 || $disPos < 0) {
                $inconsistencias[] = "❌ Disponible negativo (Ant: $disAnt, Pos: $disPos)";
                $tieneInconsistencia = true;
            }
            if ($resAnt < 0 || $resPos < 0) {
                $inconsistencias[] = "❌ Reservada negativa (Ant: $resAnt, Pos: $resPos)";
                $tieneInconsistencia = true;
            }

            // ✅ Validación 2: Coherencia matemática básica (anterior + cambio = posterior)
            $totalEsperado = $totAnt + $cambio;
            $dispEsperado = $disAnt + $cambio;
            $resEsperado = $resAnt + $cambio;

            // ✅ Validación 3: Validación según tipo de movimiento
            switch (true) {
                // SALIDA_VENTA: descuenta Total y Disponible (Reserva NO cambia)
                case str_contains($tipo, 'SALIDA_VENTA'):
                    // Total debe cambiar
                    if (abs($totalEsperado - $totPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Total: {$totAnt} + {$cambio} ≠ {$totPos}";
                        $tieneInconsistencia = true;
                    }
                    // Disponible debe cambiar igual que Total
                    if (abs($dispEsperado - $disPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Disponible: {$disAnt} + {$cambio} ≠ {$disPos}";
                        $tieneInconsistencia = true;
                    }
                    // Reserva NO debe cambiar en ventas normales
                    if (abs($resAnt - $resPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Venta: Reserva cambió ({$resAnt} → {$resPos}), debería ser igual";
                        $tieneInconsistencia = true;
                    }
                    break;

                // CONSUMO_RESERVA: descuenta Total y Reserva (Disponible NO cambia, ya estaba reservado)
                case str_contains($tipo, 'CONSUMO_RESERVA'):
                    // Total debe cambiar
                    if (abs($totalEsperado - $totPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Total: {$totAnt} + {$cambio} ≠ {$totPos}";
                        $tieneInconsistencia = true;
                    }
                    // Disponible NO debe cambiar (ya estaba reservado)
                    if (abs($disAnt - $disPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Consumo Reserva: Disponible cambió ({$disAnt} → {$disPos}), debería ser igual";
                        $tieneInconsistencia = true;
                    }
                    // Reserva debe cambiar igual que el cambio
                    if (abs($resEsperado - $resPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Reserva: {$resAnt} + {$cambio} ≠ {$resPos}";
                        $tieneInconsistencia = true;
                    }
                    break;

                // RESERVA_PROFORMA: incrementa Reserva, disminuye Disponible (Total NO cambia)
                case str_contains($tipo, 'RESERVA_PROFORMA'):
                    // Total NO debe cambiar
                    if (abs($totAnt - $totPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Proforma: Total cambió ({$totAnt} → {$totPos}), debería ser igual";
                        $tieneInconsistencia = true;
                    }
                    // Disponible debe disminuir = Total - Reserva Posterior = Total - (Reserva Anterior + cambio)
                    // Si Disponible Anterior = Total - Reserva Anterior
                    // Entonces Disponible Posterior debería = Total - (Reserva Anterior + cambio) = Disponible Anterior - cambio
                    $dispEsperadoProforma = $disAnt - $cambio;
                    if (abs($dispEsperadoProforma - $disPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Disponible Proforma: {$disAnt} - {$cambio} ≠ {$disPos}";
                        $tieneInconsistencia = true;
                    }
                    // Reserva debe incrementar
                    if (abs($resEsperado - $resPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Reserva: {$resAnt} + {$cambio} ≠ {$resPos}";
                        $tieneInconsistencia = true;
                    }
                    // Total debe = Disponible + Reserva (invariante)
                    $totalInvariante = $disPos + $resPos;
                    if (abs($totPos - $totalInvariante) > 0.01) {
                        $inconsistencias[] = "⚠️ Invariante: Total({$totPos}) ≠ Disponible({$disPos}) + Reserva({$resPos})";
                        $tieneInconsistencia = true;
                    }
                    break;

                // ENTRADA_COMPRA: incrementa Total y Disponible (Reserva NO cambia)
                case str_contains($tipo, 'ENTRADA_COMPRA') || str_contains($tipo, 'ENTRADA'):
                    // Total debe cambiar
                    if (abs($totalEsperado - $totPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Total: {$totAnt} + {$cambio} ≠ {$totPos}";
                        $tieneInconsistencia = true;
                    }
                    // Disponible debe cambiar igual que Total
                    if (abs($dispEsperado - $disPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Disponible: {$disAnt} + {$cambio} ≠ {$disPos}";
                        $tieneInconsistencia = true;
                    }
                    // Reserva NO debe cambiar en entradas normales
                    if (abs($resAnt - $resPos) > 0.01) {
                        $inconsistencias[] = "⚠️ Entrada: Reserva cambió ({$resAnt} → {$resPos}), debería ser igual";
                        $tieneInconsistencia = true;
                    }
                    break;

                // AJUSTES: pueden cambiar cualquier métrica, pero debe haber coherencia
                case str_contains($tipo, 'AJUSTE') || str_contains($tipo, 'SALIDA_AJUSTE'):
                    // Verificar que al menos uno cambió (no todos pueden ser iguales en un ajuste real)
                    $totalCambio = abs($totPos - $totAnt);
                    $dispCambio = abs($disPos - $disAnt);
                    $resCambio = abs($resPos - $resAnt);

                    // Inventante debe mantenerse: Total = Disponible + Reserva
                    $invarianteAnt = $disAnt + $resAnt;
                    $invariantePos = $disPos + $resPos;
                    if (abs($totAnt - $invarianteAnt) > 0.01 || abs($totPos - $invariantePos) > 0.01) {
                        $inconsistencias[] = "⚠️ Invariante roto: Ant(Tot{$totAnt} ≠ Dis{$disAnt}+Res{$resAnt}), Pos(Tot{$totPos} ≠ Dis{$disPos}+Res{$resPos})";
                        $tieneInconsistencia = true;
                    }
                    break;

                // DEFAULT: Validar invariante (Total = Disponible + Reserva) para todos
                default:
                    $invarianteAnt = $disAnt + $resAnt;
                    $invariantePos = $disPos + $resPos;
                    if (abs($totAnt - $invarianteAnt) > 0.01) {
                        $inconsistencias[] = "⚠️ Invariante anterior: Total({$totAnt}) ≠ Disponible({$disAnt}) + Reserva({$resAnt})";
                        $tieneInconsistencia = true;
                    }
                    if (abs($totPos - $invariantePos) > 0.01) {
                        $inconsistencias[] = "⚠️ Invariante posterior: Total({$totPos}) ≠ Disponible({$disPos}) + Reserva({$resPos})";
                        $tieneInconsistencia = true;
                    }
            }

            // ✅ Validación 4: Continuidad entre filas (posterior anterior = anterior actual)
            // IMPORTANTE: El array viene en orden DESC (más reciente primero), pero en la tabla se ve en orden ASC (cronológico)
            // Entonces comparo con el índice ANTERIOR en el array (que es más reciente en tiempo, siguiente cronológico)
            if ($index > 0) {
                $movimientoAnterior = $movimientosMapeos[$index - 1]; // Más reciente en tiempo (siguiente cronológico)

                // Solo comparar si es del mismo stock_producto (mismo producto en mismo almacén)
                if (($movimiento['stock_producto_id'] ?? null) === ($movimientoAnterior['stock_producto_id'] ?? null)) {
                    $totAntSiguiente = $movimientoAnterior['cantidad_total_anterior'] ?? 0;
                    $disAntSiguiente = $movimientoAnterior['cantidad_disponible_anterior'] ?? 0;
                    $resAntSiguiente = $movimientoAnterior['cantidad_reservada_anterior'] ?? 0;

                    if (abs($totPos - $totAntSiguiente) > 0.01) {
                        $inconsistencias[] = "⚠️ Salto Total: fila posterior({$totPos}) ≠ siguiente anterior({$totAntSiguiente})";
                        $tieneInconsistencia = true;
                    }

                    if (abs($disPos - $disAntSiguiente) > 0.01) {
                        $inconsistencias[] = "⚠️ Salto Disponible: fila posterior({$disPos}) ≠ siguiente anterior({$disAntSiguiente})";
                        $tieneInconsistencia = true;
                    }

                    if (abs($resPos - $resAntSiguiente) > 0.01) {
                        $inconsistencias[] = "⚠️ Salto Reserva: fila posterior({$resPos}) ≠ siguiente anterior({$resAntSiguiente})";
                        $tieneInconsistencia = true;
                    }
                }
            }

            // Agregar información de inconsistencias
            $movimiento['tiene_inconsistencia'] = $tieneInconsistencia;
            $movimiento['inconsistencias'] = $inconsistencias;

            return $movimiento;
        });

        // ✅ NUEVO (2026-06-02): Detectar duplicados (mismo anterior/posterior en mismo stock_producto)
        $duplicadosMap = [];
        $movimientosProcesados->each(function($mov) use (&$duplicadosMap) {
            $stockId = $mov['stock_producto_id'] ?? 'sin-stock';
            $clave = "{$stockId}|{$mov['cantidad_total_anterior']}|{$mov['cantidad_total_posterior']}|{$mov['cantidad_disponible_anterior']}|{$mov['cantidad_disponible_posterior']}|{$mov['cantidad_reservada_anterior']}|{$mov['cantidad_reservada_posterior']}";

            if (!isset($duplicadosMap[$clave])) {
                $duplicadosMap[$clave] = [];
            }
            $duplicadosMap[$clave][] = $mov['id'];
        });

        // Marcar duplicados
        $movimientosProcesados = $movimientosProcesados->map(function($mov) use ($duplicadosMap) {
            $stockId = $mov['stock_producto_id'] ?? 'sin-stock';
            $clave = "{$stockId}|{$mov['cantidad_total_anterior']}|{$mov['cantidad_total_posterior']}|{$mov['cantidad_disponible_anterior']}|{$mov['cantidad_disponible_posterior']}|{$mov['cantidad_reservada_anterior']}|{$mov['cantidad_reservada_posterior']}";

            if (isset($duplicadosMap[$clave]) && count($duplicadosMap[$clave]) > 1) {
                $mov['tiene_inconsistencia'] = true;
                $mov['inconsistencias'][] = "🔴 DUPLICADO: Este movimiento es idéntico a otro (mismos anterior/posterior)";
            }

            return $mov;
        });

        // ✅ NUEVO (2026-06-02): Calcular stock CORRECTO esperado a partir del primer error
        // Identifica dónde comienzan valores negativos O saltos de continuidad
        $primerErrorIndex = null;
        $movimientosProcesados->each(function($mov, $idx) use (&$primerErrorIndex, $movimientosProcesados) {
            if ($primerErrorIndex === null) {
                // Detectar valores negativos
                if ($mov['cantidad_total_anterior'] < 0 || $mov['cantidad_total_posterior'] < 0 ||
                    $mov['cantidad_disponible_anterior'] < 0 || $mov['cantidad_disponible_posterior'] < 0 ||
                    $mov['cantidad_reservada_anterior'] < 0 || $mov['cantidad_reservada_posterior'] < 0) {
                    $primerErrorIndex = $idx;
                }

                // Detectar saltos de continuidad (posterior anterior ≠ anterior actual)
                // El "siguiente" en tiempo es el índice anterior (porque está en orden DESC)
                if ($primerErrorIndex === null && $idx > 0) {
                    $movAnterior = $movimientosProcesados[$idx - 1];

                    // Solo verificar si es mismo stock_producto
                    if (($mov['stock_producto_id'] ?? null) === ($movAnterior['stock_producto_id'] ?? null)) {
                        if (abs(($mov['cantidad_total_anterior'] ?? 0) - ($movAnterior['cantidad_total_posterior'] ?? 0)) > 0.01 ||
                            abs(($mov['cantidad_disponible_anterior'] ?? 0) - ($movAnterior['cantidad_disponible_posterior'] ?? 0)) > 0.01 ||
                            abs(($mov['cantidad_reservada_anterior'] ?? 0) - ($movAnterior['cantidad_reservada_posterior'] ?? 0)) > 0.01) {
                            $primerErrorIndex = $idx;
                        }
                    }
                }
            }
        });

        // Si hay error, calcular valores correctos desde ese punto
        if ($primerErrorIndex !== null && $primerErrorIndex > 0) {
            // Convertir a array para poder modificar
            $movimientosArray = $movimientosProcesados->toArray();

            // Obtener valores CORRECTOS del último movimiento antes del error
            $movAnteriorAlError = $movimientosArray[$primerErrorIndex - 1];
            $totCorrecto = $movAnteriorAlError['cantidad_total_posterior'] ?? 0;
            $disCorrecto = $movAnteriorAlError['cantidad_disponible_posterior'] ?? 0;
            $resCorrecto = $movAnteriorAlError['cantidad_reservada_posterior'] ?? 0;

            // Aplicar cambios desde el error hacia adelante
            for ($i = $primerErrorIndex; $i < count($movimientosArray); $i++) {
                $cambio = $movimientosArray[$i]['cantidad'] ?? 0;

                // Calcular qué DEBERÍA ser (sin actualizar lo actual)
                $movimientosArray[$i]['total_esperado_anterior'] = $totCorrecto;
                $movimientosArray[$i]['total_esperado_posterior'] = $totCorrecto + $cambio;
                $movimientosArray[$i]['disponible_esperado_anterior'] = $disCorrecto;
                $movimientosArray[$i]['disponible_esperado_posterior'] = $disCorrecto + $cambio;
                $movimientosArray[$i]['reserva_esperada_anterior'] = $resCorrecto;
                $movimientosArray[$i]['reserva_esperada_posterior'] = $resCorrecto + $cambio;

                // Actualizar para el siguiente movimiento
                $totCorrecto = $movimientosArray[$i]['total_esperado_posterior'];
                $disCorrecto = $movimientosArray[$i]['disponible_esperado_posterior'];
                $resCorrecto = $movimientosArray[$i]['reserva_esperada_posterior'];

                // Marcar que tiene error
                $movimientosArray[$i]['tiene_error_stock'] = true;
                $movimientosArray[$i]['inconsistencias'][] = "⚠️ Stock esperado calculado (ver detalles)";
            }

            // Convertir de vuelta a Collection
            $movimientosProcesados = collect($movimientosArray);
        }

        return $movimientosProcesados;
    }
}
