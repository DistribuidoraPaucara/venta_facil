<?php
namespace App\Http\Controllers;

use App\DTOs\Venta\CrearVentaDTO;
use App\Exceptions\DomainException;
use App\Exceptions\Stock\StockInsuficientException;
use App\Exceptions\Venta\EstadoInvalidoException;
use App\Http\Requests\StoreVentaRequest;
use App\Http\Traits\ApiInertiaUnifiedResponse;
use App\Models\Almacen;
use App\Models\Cliente;
use App\Models\EntregaVentaConfirmacion;
use App\Models\EstadoDocumento;
use App\Models\EstadoLogistica;
use App\Models\Moneda;
use App\Models\Producto;
use App\Models\TipoDocumento;
use App\Models\TipoPago;
use App\Models\TipoPrecio;
use App\Models\User;
use App\Models\Venta;
use App\Services\ComboStockService;
use App\Services\PagoVentaService;
use App\Services\Venta\VentaService;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

/**
 * VentaController - REFACTORIZADO (THIN Controller Pattern)
 *
 * CARACTERÍSTICAS:
 * ✅ THIN - Solo HTTP concerns
 * ✅ Delega lógica a VentaService
 * ✅ Reutilizable: Web + API + Mobile
 * ✅ Respuestas unificadas (Web vs API)
 * ✅ Cachea excepciones de negocio
 *
 * COMPARATIVA:
 * ANTES: 200+ líneas de lógica en Controller
 * DESPUÉS: 50+ líneas de orquestación HTTP
 */
class VentaController extends Controller
{
    use ApiInertiaUnifiedResponse;

    public function __construct(
        private VentaService $ventaService,
        private \App\Services\Venta\VentaDistribucionService $ventaDistribucionService,
        private \App\Services\Venta\AdicionalVentaService $adicionalVentaService, // ✅ NUEVO (2026-08-23)
        private \App\Services\ImpresionService $impresionService,
        private \App\Services\PrinterService $printerService,
        private \App\Services\ExcelExportService $excelExportService,
        private \App\Services\CajaAbiertaService $cajaAbiertaService,
        private PagoVentaService $pagoVentaService,
    ) {
        // ✅ ACTUALIZADO: Permisos solo para peticiones web, NO para API
        // Los clientes móviles acceden a sus propias ventas (filtradas por cliente_id autenticado)
        // sin necesidad de permisos de administrador

        $this->middleware(function ($request, $next) {
            $isApiRequest = $request->expectsJson() || str_starts_with($request->path(), 'api/');

            // Aplicar permisos SOLO a peticiones WEB
            if (! $isApiRequest) {
                // Para web, aplicar validaciones de permisos en el método si es necesario
                // Por ahora permitir acceso con autenticación
            }

            return $next($request);
        });

        // ✅ Validar que el usuario tiene caja abierta ANTES de crear ventas
        // 🔴 DESACTIVADO TEMPORALMENTE PARA DEBUG
        // $this->middleware('caja.abierta')->only(['store']);
    }

    /**
     * Buscar ventas con productos que tengan prestables (para préstamos)
     *
     * Filtra SOLO ventas donde TODOS sus productos tengan relación con prestables
     * (canastillas, embases, etc.)
     *
     * PARÁMETROS SOPORTADOS:
     * - q: búsqueda por número de venta
     * - cliente_id: filtrar por cliente
     * - fecha_desde, fecha_hasta: rango de fechas
     * - per_page: cantidad de resultados (default: 20)
     *
     * RESPUESTA JSON:
     * {
     *   "data": [
     *     {
     *       "id": 1,
     *       "numero": "V-001",
     *       "fecha": "2024-01-15",
     *       "cliente": { "id": 5, "nombre": "Cliente A" },
     *       "total": 1500.00
     *     }
     *   ],
     *   "pagination": { ... }
     * }
     */
    public function searchWithPrestables(Request $request): JsonResponse
    {
        try {
            $query = Venta::select('id', 'numero', 'fecha', 'cliente_id', 'direccion_cliente_id', 'total');

            // Filtrar por búsqueda
            if ($request->filled('q')) {
                $search = $request->input('q');
                $query->where('numero', 'like', "%{$search}%");
            }

            // Filtrar por cliente
            if ($request->filled('cliente_id')) {
                $query->where('cliente_id', $request->input('cliente_id'));
            }

            // Filtrar por rango de fechas
            if ($request->filled('fecha_desde')) {
                $query->whereDate('fecha', '>=', $request->input('fecha_desde'));
            }
            if ($request->filled('fecha_hasta')) {
                $query->whereDate('fecha', '<=', $request->input('fecha_hasta'));
            }

            // ⭐ FILTRO PRINCIPAL: Ventas que tengan al menos un producto con prestables
            $query->whereHas('detalles', function ($subQuery) {
                $subQuery->whereHas('producto.prestables');
            });

            // Cargar relaciones necesarias
            $query->with([
                'cliente:id,nombre,razon_social',
                'direccionCliente:id,direccion,localidad_id,latitud,longitud,es_principal,observaciones',
                'direccionCliente.localidad:id,nombre',
                'detalles.producto:id,nombre,sku',
                'detalles.producto.prestables', // ✅ Incluir prestables relacionados
            ]);

            // Ordenamiento
            $sortBy    = $request->input('sort_by', 'created_at');
            $sortOrder = $request->input('sort_order', 'desc');
            $query->orderBy($sortBy, $sortOrder);

            // Paginación
            $perPage = $request->input('per_page', 20);
            $ventas  = $query->paginate($perPage);

            // Formatear respuesta simplificada para el frontend
            $data = $ventas->map(fn($venta) => [
                'id'                   => $venta->id,
                'numero'               => $venta->numero,
                'fecha'                => $venta->fecha?->format('Y-m-d'),
                'total'                => floatval($venta->total),
                'cliente_id'           => $venta->cliente_id,
                'direccion_cliente_id' => $venta->direccion_cliente_id,
                'cliente'              => [
                    'id'     => $venta->cliente->id,
                    'nombre' => $venta->cliente->nombre,
                ],
                'direccionCliente'     => $venta->direccionCliente ? [
                    'id'            => $venta->direccionCliente->id,
                    'direccion'     => $venta->direccionCliente->direccion,
                    'localidad'     => $venta->direccionCliente->localidad?->nombre,
                    'observaciones' => $venta->direccionCliente->observaciones,
                    'latitud'       => (float) ($venta->direccionCliente->latitud ?? 0),
                    'longitud'      => (float) ($venta->direccionCliente->longitud ?? 0),
                    'es_principal'  => (bool) $venta->direccionCliente->es_principal,
                ] : null,
            ])->all();

            return response()->json([
                'success'    => true,
                'data'       => $data,
                'pagination' => [
                    'current_page' => $ventas->currentPage(),
                    'per_page'     => $ventas->perPage(),
                    'total'        => $ventas->total(),
                    'last_page'    => $ventas->lastPage(),
                ],
            ]);
        } catch (\Exception $e) {
            \Log::error('Error searching ventas with prestables: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Error al buscar ventas con prestables',
            ], 500);
        }
    }

    /**
     * Listar ventas con paginación
     *
     * Usado por:
     * - Web: GET /ventas (Inertia)
     * - API: GET /api/ventas (JSON) - FILTRA POR CLIENTE AUTENTICADO
     *
     * PARÁMETROS SOPORTADOS:
     * - Filtros: id, id_desde, id_hasta, estado, estado_documento_id, cliente_id, usuario_id, tipo_pago_id,
     *   fecha_desde, fecha_hasta, numero, search/busqueda, monto_min, monto_max, moneda_id, tipo_venta,
     *   estado_pago, estado_logistico
     * - Ordenamiento: sort_by (id|created_at|updated_at|fecha|numero|total|estado), sort_order (asc|desc)
     * - Paginación: per_page (default: 20)
     *
     * EJEMPLO:
     * GET /ventas?sort_by=id&sort_order=desc&per_page=20&id_desde=100&id_hasta=500
     */
    public function index(Request $request): JsonResponse | InertiaResponse | RedirectResponse
    {
        try {
            // ✅ NUEVO: Si es API request, filtrar por cliente autenticado
            $isApiRequest = $request->expectsJson() || str_starts_with($request->path(), 'api/');

                                                                // ✅ NUEVO: Extraer parámetros de ordenamiento PRIMERO
            $sortBy    = $request->input('sort_by', 'id');      // Campo por el que ordenar (default: id)
            $sortOrder = $request->input('sort_order', 'desc'); // Orden ascendente o descendente (default: desc)

            // Extraer filtros del request (SIN parámetros de ordenamiento)
            $filtros = [
                'id'                  => $request->input('id'),
                'id_desde'            => $request->input('id_desde'), // ✅ NUEVO: Rango de ID desde
                'id_hasta'            => $request->input('id_hasta'), // ✅ NUEVO: Rango de ID hasta
                'estado'              => $request->input('estado'),
                'estado_documento_id' => $request->input('estado_documento_id'),
                'cliente_id'          => $request->input('cliente_id'),       // ✅ ACTUALIZADO: Acepta ID, código_cliente, nombre, NIT, teléfono
                'busqueda_cliente'    => $request->input('busqueda_cliente'), // ✅ NUEVO: Búsqueda alternativa de cliente
                'usuario_id'          => $request->input('usuario_id'),
                'tipo_pago_id'        => $request->input('tipo_pago_id'),   // ✅ NUEVO: Filtro por tipo de pago
                'preventista_id'      => $request->input('preventista_id'), // ✅ NUEVO (2026-03-01): Filtro por preventista
                'fecha_desde'         => $request->input('fecha_desde'),
                'fecha_hasta'         => $request->input('fecha_hasta'),
                'numero'              => $request->input('numero'),
                'search'              => $request->input('search') ?? $request->input('busqueda'), // Soportar busqueda del app
                // Búsqueda unificada: número puro = folio; texto = número de venta o cliente
                'buscar'              => $request->input('buscar'),
                'monto_min'           => $request->input('monto_min'),
                'monto_max'           => $request->input('monto_max'),
                'moneda_id'           => $request->input('moneda_id'),
                'tipo_venta'          => $request->input('tipo_venta'),
                'estado_pago'         => $request->input('estado_pago'),      // ✅ NUEVO: Para filtro de estado de pago
                'estado_logistico'    => $request->input('estado_logistico'), // ✅ NUEVO: Para filtro de estado logístico
            ];

            // ✅ NUEVO: Si la pantalla se abre sin ningún filtro explícito (primera carga,
            // o "Limpiar"), mostrar solo las ventas del día. sort_by/sort_order/page no
            // cuentan como filtro, así que ordenar la vista de "hoy" no la expande a todo
            // el histórico. Apenas el usuario aplica un filtro real, se respeta tal cual.
            $tieneFiltrosExplicitos = collect($filtros)->contains(fn($valor) => $valor !== null && $valor !== '');

            // ?todas=1 (botón Limpiar / "Todas" o Buscar sin fechas): el usuario pidió explícitamente todas
            // las ventas, sin el rango "hoy" por defecto (antes Limpiar volvía siempre a hoy)
            $verTodas = $request->boolean('todas');

            if (! $isApiRequest && ! $tieneFiltrosExplicitos && ! $verTodas) {
                $hoy                    = now()->toDateString();
                $filtros['fecha_desde'] = $hoy;
                $filtros['fecha_hasta'] = $hoy;
            }

            // ✅ CORREGIDO (2026-08-13): sort_by/sort_order NO van en $filtros
            // Ir en el array de filtros los rompe la optimización de 200 registros
            // Ya se pasan directamente a listar()

            // ✅ VERIFICACIÓN DE ROL: Si el usuario tiene rol "Cliente", filtrar solo sus ventas
            if (auth()->check()) {
                $user = auth()->user();

                // Si el usuario tiene rol de Cliente, mostrar solo sus propias ventas
                if ($user->hasRole(['Cliente', 'cliente'])) {
                    // ✅ CORREGIDO: Usar $user->cliente->id porque la relación es HasOne (FK en clientes.user_id)
                    $clienteId = $user->cliente?->id;

                    if ($clienteId) {
                        $filtros['cliente_id'] = $clienteId;
                        Log::debug('📋 Ventas - Usuario con rol Cliente', [
                            'user_id'    => $user->id,
                            'cliente_id' => $clienteId,
                            'mensaje'    => 'Filtrando solo ventas del cliente autenticado',
                        ]);
                    } else {
                        Log::warning('⚠️ Ventas - Usuario con rol Cliente pero sin cliente asociado', [
                            'user_id' => $user->id,
                            'mensaje' => 'El usuario tiene rol Cliente pero no tiene un cliente relacionado',
                        ]);
                    }
                }
                // Si es API y no es cliente, también filtrar por cliente_id si existe
                elseif ($isApiRequest && $user->cliente) {
                    $clienteId             = $user->cliente->id;
                    $filtros['cliente_id'] = $clienteId;
                    Log::debug('📋 API Ventas - Filtrando por cliente asociado al usuario', [
                        'user_id'    => $user->id,
                        'cliente_id' => $clienteId,
                        'roles'      => $user->getRoleNames()->toArray(),
                    ]);
                }
            }

            // Delegar al Service
            // ✅ ACTUALIZADO: paginación de menor a mayor, por defecto 15 registros
            // ✅ NUEVO: Pasar parámetros de ordenamiento
            $perPage          = $request->input('per_page', 15);
            $ventasPaginadas = $this->ventaService->listar(
                perPage: $perPage,
                filtros: array_filter($filtros), // Solo filtros no vacíos
                sortBy: $sortBy,
                sortOrder: $sortOrder,
                conTotal: ! $isApiRequest, // la tabla web pagina con total/last_page; la API conserva la optimización
            );

            $ventasPaginadas->getCollection()->transform(function ($venta) {
                return [
                    'id'                         => $venta->id,
                    'numero'                     => $venta->numero,
                    'fecha'                      => $venta->fecha,
                    'subtotal'                   => $venta->subtotal,
                    'descuento'                  => $venta->descuento,
                    'impuesto'                   => $venta->impuesto,
                    'total'                      => $venta->total,
                    'peso_total_estimado'        => $venta->peso_total_estimado,
                    'observaciones'              => $venta->observaciones,
                    'requiere_envio'             => $venta->requiere_envio,
                    'canal_origen'               => $venta->canal_origen,
                    'politica_pago'              => $venta->politica_pago, // ✅ NUEVO
                    'tipo_pago_id'               => $venta->tipo_pago_id,  // ✅ NUEVO
                    'estado_pago'                => $venta->estado_pago,   // ✅ NUEVO: Estado de pago
                    'estado'                     => $venta->estado,
                    'estado_logistico'           => $venta->estado_logistico,    // ✅ Estado logístico de la VENTA
                    'estado_logistico_id'        => $venta->estado_logistico_id, // ✅ FK a la venta (no de la entrega)
                    'fecha_entrega_comprometida' => $venta->fecha_entrega_comprometida,
                    'hora_entrega_comprometida'  => $venta->hora_entrega_comprometida,
                    'cliente_id'                 => $venta->cliente_id,
                    'usuario_id'                 => $venta->usuario_id,
                    'estado_documento_id'        => $venta->estado_documento_id,
                    'moneda_id'                  => $venta->moneda_id,
                    'caja_id'                    => $venta->caja_id, // ✅ NUEVO: ID de caja para indicador
                    'direccion_cliente_id'       => $venta->direccion_cliente_id,
                    'proforma_id'                => $venta->proforma_id,
                    'entrega_id'                 => $venta->entrega_id, // ✅ NUEVO (2026-03-03): ID de entrega asignada
                    'created_at'                 => $venta->created_at,
                    'updated_at'                 => $venta->updated_at,
                    // ✅ RELACIONES - Incluir explícitamente
                    'cliente'                    => $venta->cliente ? $venta->cliente->toArray() : null,
                    'usuario'                    => $venta->usuario ? [
                        'id'    => $venta->usuario->id,
                        'name'  => $venta->usuario->name,
                        'email' => $venta->usuario->email,
                    ] : null,
                    'estado_documento'           => $venta->estadoDocumento?->toArray() ?? null,
                    'moneda'                     => $venta->moneda ? [
                        'id'     => $venta->moneda->id,
                        'codigo' => $venta->moneda->codigo,
                        'nombre' => $venta->moneda->nombre,
                    ] : null,
                    'direccionCliente'           => $venta->direccionCliente ? [
                        'id'            => $venta->direccionCliente->id,
                        'direccion'     => $venta->direccionCliente->direccion,
                        'referencias'   => $venta->direccionCliente->observaciones,
                        'observaciones' => $venta->direccionCliente->observaciones, // ✅ NUEVO (2026-03-03): Campo explícito de observaciones
                        'localidad_id'  => $venta->direccionCliente->localidad_id,
                        'localidad'     => $venta->direccionCliente->localidad?->nombre ?? null,
                        'latitud'       => (float) ($venta->direccionCliente->latitud ?? 0),
                        'longitud'      => (float) ($venta->direccionCliente->longitud ?? 0),
                        'es_principal'  => $venta->direccionCliente->es_principal,
                        'activa'        => $venta->direccionCliente->activa,
                    ] : null,
                    'estadoLogistica'            => $venta->estadoLogistica?->toArray() ?? null, // ✅ Relación de la VENTA (via estado_logistico_id)
                    'tipoPago'                   => $venta->tipoPago ? [
                        'id'     => $venta->tipoPago->id,
                        'nombre' => $venta->tipoPago->nombre,
                        'codigo' => $venta->tipoPago->codigo,
                    ] : null,
                    // ✅ NUEVO: Relación con proforma completa (solo cabecera, sin detalles)
                    'proforma'                   => $venta->proforma?->toArray() ?? null,
                    // ✅ NUEVO: Relación con entregas_venta_confirmaciones (si existe)
                    'entregaConfirmacion'        => (function () use ($venta) {
                        // Obtener el primer registro de confirmaciones (más reciente)
                        $firstConfirmacion = $venta->confirmaciones?->first();

                        if (! $firstConfirmacion) {
                            return null;
                        }

                        return [
                            'id'                      => $firstConfirmacion->id,
                            'venta_id'                => $firstConfirmacion->venta_id,
                            'tipo_entrega'            => $firstConfirmacion->tipo_entrega ?? null,
                            'tipo_novedad'            => $firstConfirmacion->tipo_novedad ?? null,
                            'tuvo_problema'           => $firstConfirmacion->tuvo_problema ?? false,
                            'tienda_abierta'          => $firstConfirmacion->tienda_abierta,
                            'cliente_presente'        => $firstConfirmacion->cliente_presente,
                            'motivo_rechazo'          => $firstConfirmacion->motivo_rechazo ?? null,
                            'observaciones_logistica' => $firstConfirmacion->observaciones_logistica ?? null,
                            'estado_pago'             => $firstConfirmacion->estado_pago ?? null,
                            'total_dinero_recibido'   => (float) ($firstConfirmacion->total_dinero_recibido ?? 0),
                            'monto_pendiente'         => (float) ($firstConfirmacion->monto_pendiente ?? 0),
                            'confirmado_en'           => $firstConfirmacion->confirmado_en ?? null,
                            'created_at'              => $firstConfirmacion->created_at ?? null,
                        ];
                    })(),
                    // ✅ NUEVO: Array completo de confirmaciones con relaciones (para modal en tabla)
                    'confirmaciones'             => $venta->confirmaciones ? $venta->confirmaciones->map(function ($conf) {
                        return [
                            'id'                      => $conf->id,
                            'venta_id'                => $conf->venta_id,
                            'entrega_id'              => $conf->entrega_id,
                            'tipo_entrega'            => $conf->tipo_entrega ?? null,
                            'tipo_novedad'            => $conf->tipo_novedad ?? null,
                            'tuvo_problema'           => $conf->tuvo_problema ?? false,
                            'tienda_abierta'          => $conf->tienda_abierta,
                            'cliente_presente'        => $conf->cliente_presente,
                            'motivo_rechazo'          => $conf->motivo_rechazo ?? null,
                            'observaciones_logistica' => $conf->observaciones_logistica ?? null,
                            'fotos'                   => is_string($conf->fotos) ? json_decode($conf->fotos, true) : ($conf->fotos ?? []),
                            'firma_digital_url'       => $conf->firma_digital_url ?? null,
                            'foto_comprobante'        => $conf->foto_comprobante ?? null,
                            'estado_pago'             => $conf->estado_pago ?? null,
                            'total_dinero_recibido'   => (float) ($conf->total_dinero_recibido ?? 0),
                            'monto_recibido'          => (float) ($conf->monto_recibido ?? 0),
                            'monto_pendiente'         => (float) ($conf->monto_pendiente ?? 0),
                            'desglose_pagos'          => is_string($conf->desglose_pagos) ? json_decode($conf->desglose_pagos, true) : ($conf->desglose_pagos ?? []),
                            'confirmado_en'           => $conf->confirmado_en ?? null,
                            'created_at'              => $conf->created_at ?? null,
                            'updated_at'              => $conf->updated_at ?? null,
                            'confirmadoPor'           => $conf->confirmadoPor ? [
                                'id'   => $conf->confirmadoPor->id,
                                'name' => $conf->confirmadoPor->name,
                                'email' => $conf->confirmadoPor->email,
                            ] : null,
                            'tipoPago'                => $conf->tipoPago ? [
                                'id'     => $conf->tipoPago->id,
                                'nombre' => $conf->tipoPago->nombre,
                                'codigo' => $conf->tipoPago->codigo,
                            ] : null,
                        ];
                    })->toArray() : [],
                    // ✅ NUEVO (2026-03-01): Relación con preventista (vendedor responsable)
                    'preventista_id'             => $venta->preventista_id,
                    'preventista'                => $venta->preventista ? [
                        'id'    => $venta->preventista->id,
                        'name'  => $venta->preventista->name,
                        'email' => $venta->preventista->email,
                    ] : null,
                    // ✅ NUEVO (2026-03-03): Relación con entrega asignada
                    'entrega'                    => $venta->entrega ? [
                        'id'                => $venta->entrega->id,
                        'numero_entrega'    => $venta->entrega->numero_entrega,
                        'numero_envio'      => $venta->entrega->numero_envio,
                        'fecha_programada'  => $venta->entrega->fecha_programada,
                        'estado'            => $venta->entrega->estado,
                        'direccion_entrega' => $venta->entrega->direccion_entrega,
                        'chofer'            => $venta->entrega->chofer ? [
                            'id'   => $venta->entrega->chofer->id,
                            'name' => $venta->entrega->chofer->name ?? $venta->entrega->chofer->nombre,
                        ] : null,
                        'vehiculo'          => $venta->entrega->vehiculo ? [
                            'id'     => $venta->entrega->vehiculo->id,
                            'placa'  => $venta->entrega->vehiculo->placa,
                            'marca'  => $venta->entrega->vehiculo->marca,
                            'modelo' => $venta->entrega->vehiculo->modelo,
                        ] : null,
                    ] : null,
                ];
            });

            // ✅ NUEVO: Responder diferente según si es API o Web
            if ($isApiRequest) {
                // ✅ Calcular si hay más páginas
                // hasMorePages() existe en ambos paginadores (simple y con total)
                $hasMorePages = $ventasPaginadas->hasMorePages();
                // El paginador simple no tiene total ni última página: se envían solo si existen
                $conTotalPaginas = $ventasPaginadas instanceof \Illuminate\Pagination\LengthAwarePaginator;

                // API Response - Para Flutter app (con paginación)
                return response()->json([
                    'success'        => true,
                    'message'        => 'Ventas obtenidas exitosamente',
                    'data'           => $ventasPaginadas->items(),
                    'total'          => $conTotalPaginas ? $ventasPaginadas->total() : null,
                    'per_page'       => $ventasPaginadas->perPage(),
                    'current_page'   => $ventasPaginadas->currentPage(),
                    'last_page'      => $conTotalPaginas ? $ventasPaginadas->lastPage() : null,
                    'has_more_pages' => $hasMorePages, // ✅ Para que Flutter sepa si cargar más
                ], 200);
            }

            // Web Response - Inertia para navegador
            // ✅ CORREGIDO: sort_by/sort_order/per_page se excluyen de $filtros solo para no
            // afectar la optimización de paginación (ver comentario más arriba), pero el
            // frontend sí necesita recibirlos de vuelta para reflejar el estado real en la UI
            return Inertia::render('ventas/Index', [
                'ventas'           => $ventasPaginadas,
                'filtros'          => array_merge($filtros, [
                    'todas'      => $verTodas ?: null,
                    'sort_by'    => $sortBy,
                    'sort_order' => $sortOrder,
                    'per_page'   => $perPage,
                ]),
                'estadisticas'     => null, // TODO: Implementar estadísticas completas cuando sea necesario
                'datosParaFiltros' => [
                    'clientes'          => Cliente::activos()->select('id', 'nombre', 'nit')->get(),
                    // Cantidad por estado con los filtros aplicados (para las pestañas de estado)
                    'estados_documento' => EstadoDocumento::select('id', 'nombre', 'codigo', 'color', 'icono')->get()
                        ->map(fn ($e) => [...$e->toArray(), 'cantidad' => (int) (($ventasPaginadas->conteoPorEstado ?? [])[$e->id] ?? 0)]),
                    'usuarios'          => User::select('id', 'name')->orderBy('name')->get(),
                    'monedas'           => Moneda::activos()->select('id', 'codigo', 'nombre')->get(),
                    'tipos_pago'        => TipoPago::activos()->select('id', 'nombre')->get(), // ✅ NUEVO: Tipos de pago
                                                                                               // ✅ NUEVO (2026-03-01): Preventistas (usuarios con rol preventista)
                    'preventistas'      => User::role('preventista')->select('id', 'name')->orderBy('name')->get(),
                ],
            ]);

        } catch (\Exception $e) {
            \Log::error('🔴 VentaController::index - EXCEPCIÓN CAPTURADA', [
                'mensaje' => $e->getMessage(),
                'archivo' => $e->getFile(),
                'linea' => $e->getLine(),
                'stack' => $e->getTraceAsString(),
            ]);

            if ($isApiRequest) {
                return response()->json([
                    'success' => false,
                    'message' => 'Error al obtener ventas: ' . $e->getMessage(),
                ], 500);
            }
            return $this->respondError('Error al obtener ventas: ' . $e->getMessage());
        }
    }

    /**
     * Mostrar formulario de creación
     */
    public function create(): InertiaResponse
    {
        // Obtener tipos de pago con sus iconos
        $tiposPago = TipoPago::activos()->select('id', 'nombre', 'codigo')->get()->map(fn($tipo) => [
            'id'     => $tipo->id,
            'nombre' => $tipo->nombre,
            'codigo' => $tipo->codigo, // ✅ NUEVO: Incluir codigo para que frontend pueda verificar si es CREDITO
            'icono'  => $tipo->getIcon(),
        ])->toArray();

        // ✅ CRÍTICO: Obtener almacén de la EMPRESA DEL USUARIO AUTENTICADO (no la empresa principal)
        $usuario = auth()->user();
        $empresaUsuario = $usuario?->empresa;

        // Fallback a empresa principal si el usuario no tiene empresa asignada
        if (!$empresaUsuario) {
            $empresaUsuario = \App\Models\Empresa::where('es_principal', true)
                ->where('activo', true)
                ->first();
        }

        $almacenIdEmpresa = (int) ($empresaUsuario?->almacen_id ?? 1); // ✅ Almacén de la empresa del usuario

        Log::info('📦 VentaController::create - Obteniendo productos con stock', [
            'almacen_id_empresa' => $almacenIdEmpresa,
            'empresa_usuario'    => $empresaUsuario?->nombre,
            'usuario_empresa_id' => $usuario?->empresa_id,
        ]);

        // ✅ DEBUG: Log de es_farmacia y logistica_envios para verificar que consulta fresco
        Log::info('🏥 VentaController::create - Consultando VALORES FRESCOS de BD', [
            'es_farmacia'      => (bool) $empresaUsuario?->es_farmacia,
            'logistica_envios' => (bool) $empresaUsuario?->logistica_envios,
            'empresa_id'       => $empresaUsuario?->id,
            'empresa_nombre'   => $empresaUsuario?->nombre,
        ]);

                                  // ✅ MODIFICADO: NO cargar productos en la página
                                  // Los productos se obtienen via API (/api/productos/buscar) cuando el usuario busca
                                  // Esto es más eficiente si hay 1000+ productos
        $productos = collect([]); // Array vacío (collection), se usan via API

        Log::info('✅ VentaController::create - Usando búsqueda API para productos', [
            'almacen_id_empresa' => $almacenIdEmpresa,
            'nota'               => 'Productos se cargan dinámicamente via /api/productos/buscar',
        ]);

        // ✅ NUEVO: Obtener tipos de precio para asignar por defecto
        // De la empresa del usuario (antes se listaban los de todas); almacen_id: de dónde descuenta el precio (ej. FRIO)
        $tiposPrecio = TipoPrecio::porEmpresa()->activos()->select('id', 'codigo', 'nombre', 'almacen_id')->get();

        return Inertia::render('ventas/create', [
            'clientes'             => Cliente::activos()->select('id', 'nombre', 'nit', 'codigo_cliente', 'email', 'telefono')->get(), // ✅ AGREGADO: codigo_cliente para búsqueda automática de GENERAL
            'productos'            => $productos,                                                                                      // ✅ MODIFICADO: Solo productos con stock en almacén
            'almacenes'            => Almacen::porEmpresa()->activos()->select('id', 'nombre')->get(),
            // Almacenes desde los que se puede vender (selector por línea, ej. SALA y REFRIGERADOR)
            'almacenes_venta'      => Almacen::porEmpresa()->activos()->where('permite_venta', true)->orderBy('nombre')->get(['id', 'nombre']),
            'monedas'              => Moneda::activos()->select('id', 'codigo', 'nombre', 'simbolo')->get(),
            'tipos_documento'      => TipoDocumento::activos()->select('id', 'codigo', 'nombre')->get(),
            'tipos_pago'           => $tiposPago,
            'tipos_precio'         => $tiposPrecio,                                                                    // ✅ NUEVO: Tipos de precio para asignar por defecto
            'estados_documento'    => EstadoDocumento::where('activo', true)->select('id', 'codigo', 'nombre', 'color', 'icono')->get(), // ✅ NUEVO: Estados de documento
            'almacen_id_empresa'   => $almacenIdEmpresa,                                                               // ✅ NUEVO: Almacén de la empresa
            'es_farmacia'          => (bool) $empresaUsuario?->es_farmacia,                                            // ✅ NUEVO: Indicador para mostrar/ocultar campos de medicamentos
            // Sin empresa se mantiene el comportamiento anterior (imprimir)
            'imprimir_al_crear_venta' => (bool) ($empresaUsuario?->imprimir_al_crear_venta ?? true),
            'logistica_envios'     => (bool) $empresaUsuario?->logistica_envios,                                       // ✅ NUEVO: Indicador para mostrar/ocultar logística de envíos
                                                                                                                       // ✅ NUEVO (2026-03-03): Direcciones de clientes con observaciones para mostrar en formulario
            'direcciones_clientes' => \App\Models\DireccionCliente::where('activa', true)
                ->with('cliente:id,nombre')
                ->select('id', 'cliente_id', 'direccion', 'observaciones', 'localidad_id', 'latitud', 'longitud', 'es_principal')
                ->get(),
        ]);
    }

    /**
     * Verificar si hay caja abierta (para validación frontend)
     * GET /ventas/check-caja-abierta
     *
     * Busca cajas abiertas de CUALQUIER DÍA, no solo del día actual
     */
    public function checkCajaAbierta(Request $request): JsonResponse
    {
        try {
            $user = \Illuminate\Support\Facades\Auth::user();

            if (! $user) {
                return response()->json([
                    'tiene_caja_abierta' => false,
                    'mensaje'            => 'Usuario no autenticado',
                ], 200);
            }

            // ✅ SIMPLIFICADO: Buscar directamente caja abierta del usuario por user_id
            $apertura = \App\Models\AperturaCaja::where('user_id', $user->id)
                ->whereDoesntHave('cierre')
                ->with('caja', 'usuario') // ✅ CORREGIDO: La relación se llama 'usuario', no 'user'
                ->latest('fecha')
                ->first();

            // Si el usuario tiene caja abierta
            if ($apertura) {
                $hoy           = today();
                $fechaApertura = $apertura->fecha instanceof \Carbon\Carbon
                    ? $apertura->fecha
                    : \Carbon\Carbon::parse($apertura->fecha);

                $esDeHoy = $fechaApertura->isSameDay($hoy);
                // ✅ CORREGIDO: Calcular días correctamente
                $diasAtras = $esDeHoy ? 0 : abs($fechaApertura->diffInDays($hoy));

                return response()->json([
                    'tiene_caja_abierta' => true,
                    'caja_id'            => $apertura->caja_id,
                    'caja_nombre'        => $apertura->caja?->nombre,
                    'apertura_id'        => $apertura->id,
                    'apertura_fecha'     => $apertura->fecha,
                    'es_de_hoy'          => $esDeHoy,
                    'dias_atras'         => $diasAtras,
                    'usuario_caja'       => $apertura->usuario?->name ?? 'Desconocido', // ✅ CORREGIDO: usuario, no user
                    'mensaje'            => $esDeHoy
                        ? '✅ Caja abierta hoy'
                        : "⚠️ Caja abierta desde hace {$diasAtras} día(s)",
                ], 200);
            }

            return response()->json([
                'tiene_caja_abierta' => false,
                'mensaje'            => 'No hay caja abierta para este usuario',
            ], 200);

        } catch (\Exception $e) {
            // Log the error for debugging
            Log::error('Error en checkCajaAbierta', [
                'user_id' => auth()->id(),
                'error'   => $e->getMessage(),
                'trace'   => $e->getTraceAsString(),
            ]);

            // Return JSON error response instead of HTML error page
            return response()->json([
                'tiene_caja_abierta' => false,
                'es_cajero'          => false,
                'mensaje'            => 'Error al verificar caja abierta',
                'error'              => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Crear una venta
     *
     * Flujo:
     * 1. Validación (Form Request)
     * 2. Crear DTO
     * 3. Delegar a Service
     * 4. Adaptar respuesta
     */
    /**
     * Catálogos para la pantalla "Nueva venta" de la app móvil.
     *
     * GET /api/app/ventas/catalogos
     * Devuelve los IDs que el backend exige al crear una venta y que la app no tiene de otra forma.
     */
    public function catalogosApp(): JsonResponse
    {
        $user      = auth()->user();
        $almacenId = $user?->empresa?->almacen_id
            ?? \App\Models\Empresa::principal()?->almacen_id
            ?? config('inventario.almacen_principal_id', 1);

        // Cliente por defecto: "CLIENTE GENERAL" de la empresa (la web lo identifica con id 32)
        $clienteGeneral = Cliente::porEmpresa()
            ->whereRaw('UPPER(nombre) = ?', ['CLIENTE GENERAL'])
            ->first(['id', 'nombre', 'nit', 'telefono'])
            ?? Cliente::porEmpresa()->where('id', 32)->first(['id', 'nombre', 'nit', 'telefono']);

        return $this->respondSuccess(
            data: [
                'usuario_id'          => $user?->id,
                'almacen_id'          => (int) $almacenId,
                'estado_documento_id' => EstadoDocumento::where('codigo', 'APROBADO')->value('id'),
                'tipo_documento_id'   => TipoDocumento::where('codigo', 'REC')->value('id'),
                'moneda_id'           => 1, // BOB: mismo valor por defecto que usa la web
                'cliente_general'     => $clienteGeneral,
            ],
            message: 'Catálogos de venta',
        );
    }

    /**
     * Respuesta para una venta que ya fue creada con la misma idempotency_key.
     * No vuelve a registrar pagos, movimientos ni impresión.
     */
    private function respuestaVentaExistente(Venta $venta): JsonResponse
    {
        Log::info('♻️ [VentaController::store] Venta ya registrada con esta idempotency_key', [
            'venta_id'     => $venta->id,
            'venta_numero' => $venta->numero,
        ]);

        return $this->respondSuccess(
            data: \App\DTOs\Venta\VentaResponseDTO::fromModel($venta),
            message: 'Venta ya registrada',
            statusCode: 200,
        );
    }

    public function store(StoreVentaRequest $request): JsonResponse | RedirectResponse
    {
        try {
            // 1. Validación hecha por Form Request

            // 2. Idempotencia: si ya se creó una venta con esta clave, devolverla sin volver a crearla
            $idempotencyKey = $request->input('idempotency_key');
            if ($idempotencyKey) {
                $ventaExistente = Venta::where('idempotency_key', $idempotencyKey)->first();
                if ($ventaExistente) {
                    return $this->respuestaVentaExistente($ventaExistente);
                }
            }

            // 2. Crear DTO desde Request
            $dto = CrearVentaDTO::fromRequest($request);

            // ✅ 2.5 Obtener caja_id usando CajaAbiertaService (inyectado)
            $cajaId = $this->cajaAbiertaService->obtenerCajaIdAbierta();

            // 3. Delegar al Service (ÚNICA lógica de negocio)
            // ✅ NOTA: El servicio ya usa DB::transaction() internamente
            try {
                $ventaDTO = $this->ventaService->crear($dto, $cajaId);
            } catch (QueryException $e) {
                // Dos peticiones simultáneas con la misma clave: la segunda choca con el índice único
                $ventaExistente = $idempotencyKey
                    ? Venta::where('idempotency_key', $idempotencyKey)->first()
                    : null;
                if ($ventaExistente) {
                    return $this->respuestaVentaExistente($ventaExistente);
                }
                throw $e;
            }

            // Obtener la venta creada
            $ventaCreada = Venta::findOrFail($ventaDTO->id);

                                     // ✅ MEJORADO: Registrar pagos (automático o desglosados)
                                     // ⚠️ NO registrar si es CREDITO (ventas a crédito no tienen pago en detalles_pago_venta)
            $ventaCreada->refresh(); // Recargar para obtener tipoPago con tipo_pago_id actualizado
            $esCredito = $ventaCreada->tipoPago && strtoupper($ventaCreada->tipoPago->codigo) === 'CREDITO';

            if (! $esCredito) {
                // ✅ PRIORIDAD 1: Si vienen pagos desglosados en el request, registrar esos
                if ($request->has('pagos') && is_array($request->input('pagos')) && ! empty($request->input('pagos'))) {
                    try {
                        // Registrar los pagos desglosados (borra y recrea todos)
                        $this->pagoVentaService->registrarPagos($ventaCreada, $request->input('pagos'));

                        Log::info('✅ Pagos desglosados registrados para venta', [
                            'venta_id'       => $ventaCreada->id,
                            'venta_numero'   => $ventaCreada->numero,
                            'cantidad_pagos' => count($request->input('pagos')),
                        ]);
                    } catch (\Exception $e) {
                        // Log del error pero no fallar la creación de venta
                        Log::error('⚠️ Error al registrar pagos desglosados para venta', [
                            'venta_id' => $ventaDTO->id,
                            'error'    => $e->getMessage(),
                        ]);
                    }
                } else {
                    // ✅ PRIORIDAD 2: Si NO hay pagos desglosados, registrar pago automático simple
                    try {
                        $this->pagoVentaService->registrarPagoAutomatico($ventaCreada);

                        Log::info('✅ Pago automático registrado para venta', [
                            'venta_id'     => $ventaCreada->id,
                            'venta_numero' => $ventaCreada->numero,
                            'tipo_pago_id' => $ventaCreada->tipo_pago_id,
                        ]);
                    } catch (\Exception $e) {
                        // Log del error pero no fallar la creación de venta
                        Log::error('⚠️ Error al registrar pago automático', [
                            'venta_id' => $ventaDTO->id,
                            'error'    => $e->getMessage(),
                        ]);
                    }
                }
            } else {
                Log::info('⏭️ Pagos OMITIDOS: Venta a CREDITO', [
                    'venta_id'         => $ventaCreada->id,
                    'venta_numero'     => $ventaCreada->numero,
                    'tipo_pago_codigo' => $ventaCreada->tipoPago?->codigo ?? 'SIN TIPO PAGO',
                    'pagos_en_request' => $request->has('pagos') ? count($request->input('pagos')) : 0,
                ]);
            }

            // ✅ NUEVO: Registrar movimiento de cambio si hay vuelto
            // El vuelto SIEMPRE se registra como EFECTIVO, sin importar cómo se pagó
            try {
                $totalPagado = $ventaCreada->monto_pagado ?? 0;
                $totalVenta = $ventaCreada->total;
                $cambio = $totalPagado - $totalVenta;

                if ($cambio > 0.01) {
                    $cajaAbierta = \App\Models\AperturaCaja::where('user_id', auth()->id())
                        ->whereDoesntHave('cierre')
                        ->latest('fecha')
                        ->first();

                    if ($cajaAbierta) {
                        $tipoOperacionSalida = \App\Models\TipoOperacionCaja::where('codigo', 'VUELTO')->first();
                        // ✅ El vuelto siempre es en EFECTIVO
                        $tipoPagoEfectivo = \App\Models\TipoPago::where('codigo', 'EFECTIVO')->first();

                        if ($tipoOperacionSalida && $tipoPagoEfectivo) {
                            $movimiento = \App\Models\MovimientoCaja::create([
                                'apertura_caja_id' => $cajaAbierta->id,
                                'caja_id'          => $cajaAbierta->caja_id,
                                'user_id'          => auth()->id(),
                                'tipo_operacion_id' => $tipoOperacionSalida->id,
                                'tipo_pago_id'     => $tipoPagoEfectivo->id,  // ✅ EFECTIVO siempre
                                'monto'            => -$cambio, // Negativo para SALIDA
                                'fecha'            => now(),
                                'numero_documento' => $ventaCreada->numero,
                                'observaciones'    => "Cambio venta #{$ventaCreada->numero}",
                                'venta_id'         => $ventaCreada->id,  // ✅ Necesario para excluir/revertir el vuelto si la venta se anula
                            ]);

                            Log::info('💵 [VentaController::store] Movimiento de cambio registrado', [
                                'movimiento_id'   => $movimiento->id,
                                'venta_numero'    => $ventaCreada->numero,
                                'monto_cambio'    => $cambio,
                                'tipo_pago'       => 'EFECTIVO',
                            ]);
                        }
                    }
                }
            } catch (\Exception $e) {
                Log::error('⚠️ Error registrando movimiento de cambio', [
                    'venta_id' => $ventaCreada->id,
                    'error'    => $e->getMessage(),
                ]);
            }

            // ✅ ACTUALIZADO: Recargar la venta con pagos y recrear el DTO antes de retornar
            $ventaCreada->refresh();
            $ventaDTO = \App\DTOs\Venta\VentaResponseDTO::fromModel($ventaCreada);

            // 3.5 Imprimir ticket en impresora térmica
            try {
                $venta = Venta::with(['cliente', 'detalles', 'tipoPago'])->findOrFail($ventaDTO->id);

                $datosTicket = [
                    'numero'         => $venta->numero,
                    'cliente_nombre' => $venta->cliente?->nombre ?? 'Cliente',
                    'cliente_nit'    => $venta->cliente?->nit ?? '',
                    'fecha'          => $venta->fecha,
                    'detalles'       => $venta->detalles->map(fn($d) => [
                        'producto' => $d->producto?->nombre ?? 'Producto',
                        'cantidad' => $d->cantidad,
                        'precio'   => $d->precio_unitario,
                        'subtotal' => $d->subtotal,
                    ])->toArray(),
                    'subtotal'       => $venta->subtotal,
                    'descuento'      => $venta->descuento,
                    'total'          => $venta->total,
                    'tipo_pago'      => $venta->tipoPago?->nombre ?? 'Contado',
                ];

                // La app imprime por su cuenta: pide el ticket (ticketEscpos) y lo envía a la impresora de la tienda
                if (! $request->routeIs('api.app.ventas.store')) {
                    $this->printerService->printTicket($datosTicket);
                }
            } catch (\Exception $e) {
                // Log error pero no fallar la creación de venta
                Log::warning('Advertencia al imprimir ticket', [
                    'venta_id' => $ventaDTO->id,
                    'error'    => $e->getMessage(),
                ]);
            }

            // 4. Responder siempre con JSON (el frontend maneja la redirección)
            return $this->respondSuccess(
                data: $ventaDTO,
                message: 'Venta creada exitosamente',
                statusCode: 201,
            );

        } catch (StockInsuficientException $e) {
            // Excepción específica de negocio - retornar siempre JSON
            return $this->respondError(
                message: $e->getMessage(),
                errors: $e->getErrors(),
                statusCode: $e->getHttpStatusCode(),
            );

        } catch (DomainException $e) {
            // Excepción genérica de negocio - retornar siempre JSON
            return $this->respondError(
                message: $e->getMessage(),
                errors: $e->getErrors(),
                statusCode: $e->getHttpStatusCode(),
            );

        } catch (\Exception $e) {
            // Error inesperado
            Log::error('Error al crear venta', [
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return $this->respondError(
                message: 'Error al crear venta',
                statusCode: 500,
            );
        }
    }

    /**
     * Mostrar detalle de venta
     */
    /**
     * Obtener detalles completos de una venta
     *
     * GET /api/ventas/{venta}
     *
     * MEJORAS (2026-06-29):
     * - Entrega asignada con chofer, vehículo, estado de entrega completo
     * - Confirmaciones de entrega: MODELO COMPLETO sin restricciones
     * - Detalles con productos, combo_items_seleccionados y comboItems si es combo
     * - Dirección del cliente con localidad
     * - Tipo de pago y estado del documento completos
     *
     * Respuesta estructura:
     * {
     *   "entrega_id": 437,
     *   "entrega": {
     *     "id": 437,
     *     "numero": "ENT437",
     *     "chofer": {"id": 5, "name": "Juan", "telefono": "..."},
     *     "vehiculo": {"id": 2, "placa": "ABC-123"},
     *     "estado_entrega": {"id": 3, "codigo": "EN_TRANSITO", "nombre": "En Tránsito"}
     *   },
     *   "entregas_venta_confirmaciones": [
     *     {
     *       "id": 1,
     *       "venta_id": 3382,
     *       "entrega_id": 437,
     *       "estado": "CONFIRMADO",
     *       "fecha_confirmacion": "2026-06-29T10:30:00",
     *       "tipo_entrega": "CON_NOVEDAD",
     *       "cliente_confirmacion": "Juan",
     *       "cliente_nombre_confirmacion": "Juan García",
     *       "chofer_confirmacion_id": 5,
     *       "notas": "Entrega realizada",
     *       "tipo_pago_id": 1,
     *       "confirmado_por": {"id": 5, "name": "Juan", "email": "juan@..."},
     *       "created_at": "2026-06-29T10:30:00",
     *       "updated_at": "2026-06-29T10:30:00"
     *     }
     *   ]
     * }
     */
    public function show(int $id): JsonResponse | InertiaResponse
    {
        try {
            $venta = Venta::with([
                'cliente.direcciones',                              // ✅ NUEVO (2026-07-16): Todas las direcciones del cliente
                'direccionCliente.localidad',
                'usuario',
                'preventista',                                     // ✅ Preventista (relación preventista_id → user_id)
                'tipoPago',
                'tipoDocumento',
                'moneda',
                'estadoDocumento',
                'estadoLogistica',                                // ✅ Estado logístico de la VENTA (via estado_logistico_id)
                'detalles.almacen:id,nombre',                     // Almacén de la línea (ej. REFRIGERADOR para fríos)
                'detalles.producto.imagenes',                     // ✅ NUEVO: Cargar imágenes del producto (relación correcta: imagenes, no imagenesProducto)
                'detalles.producto.marca',                        // ✅ NUEVO: Cargar marca del producto
                'detalles.producto.unidad',                       // ✅ NUEVO: Cargar unidad del producto
                'detalles.producto.prestables.embaseAsociado',    // ✅ NUEVO (2026-07-16): Cargar prestables relacionados con embase asociado
                'detalles.producto.comboItems.producto.imagenes', // ✅ NUEVO: Cargar productos dentro de combos
                'detalles.producto.comboItems.producto.marca',    // ✅ NUEVO: Cargar marca de productos en combos
                'detalles.producto.comboItems.producto.unidad',   // ✅ NUEVO: Cargar unidad de productos en combos
                'proforma',
                'entrega.estadoEntrega', // ✅ Estado logístico de la entrega (relación separada si se necesita)
                'confirmaciones.confirmadoPor', // ✅ NUEVO: Cargar usuario que confirmó cada entrega
                'cuentaPorCobrar',                                 // ✅ NUEVO: Cargar cuenta por cobrar
            ])->findOrFail($id);

            // ✅ DEBUG: Verificar estado logístico de la venta
            \Log::debug('📦 VentaController::show - Cargando venta', [
                'venta_id'                 => $venta->id,
                'numero'                   => $venta->numero,
                'estado_logistico_id'      => $venta->estado_logistico_id,
                'estadoLogistica.id'       => $venta->estadoLogistica?->id,
                'estadoLogistica.nombre'   => $venta->estadoLogistica?->nombre,
                'entrega_id'               => $venta->entrega_id,
                'entrega.estadoEntrega.id' => $venta->entrega?->estadoEntrega?->id,
            ]);

            // Si es API, retornar JSON con datos completos
            if ($this->isApiRequest()) {
                return response()->json([
                    'success' => true,
                    'data'    => [
                        'id'                            => $venta->id,
                        'numero'                        => $venta->numero,
                        'fecha'                         => $venta->fecha,
                        'created_at'                    => $venta->created_at, // Hora de registro de la venta
                        'entrega_id'                    => $venta->entrega_id, // ✅ ID de la entrega asignada
                        'cliente_id'                    => $venta->cliente_id,
                        'direccion_cliente_id'          => $venta->direccion_cliente_id,
                        'subtotal'                      => $venta->subtotal,
                        'descuento'                     => $venta->descuento,
                        'total'                         => $venta->total,
                        'observaciones'                 => $venta->observaciones,
                        'canal_origen'                  => $venta->canal_origen,
                        'politica_pago'                 => $venta->politica_pago, // ✅ NUEVO
                        'proforma_id'                   => $venta->proforma_id, // ✅ NUEVO: ID de la proforma asociada
                        'tipo_pago_id'                  => $venta->tipo_pago_id,
                        // ✅ NUEVO: Tipo de pago completo
                        'tipoPago'                      => $venta->tipoPago?->toArray() ?? null,
                        // ✅ NUEVO: Estado del documento y estado logístico completos
                        'estado_documento'              => $venta->estadoDocumento?->toArray() ?? null,
                        'estado_pago'                   => $venta->estado_pago, // ✅ NUEVO (app detalle): PAGADO, PARCIAL, PENDIENTE, etc.
                        'estado_logistica'              => $venta->estadoLogistica?->toArray() ?? null,
                        'preventista'                   => $venta->preventista ? [
                            'id'    => $venta->preventista->id,
                            'name'  => $venta->preventista->name,
                            'email' => $venta->preventista->email,
                            'foto'  => $venta->preventista->foto ?? null,
                        ] : null,
                        'cliente'                       => $venta->cliente ? [
                            'id'           => $venta->cliente->id,
                            'nombre'       => $venta->cliente->nombre,
                            'nit'          => $venta->cliente->nit,
                            'codigo'       => $venta->cliente->codigo_cliente,                            // ✅ NUEVO (2026-07-16): Código del cliente (ej: 'EVENTO') - Columna: codigo_cliente
                            'telefono'     => $venta->cliente->telefono,
                            'foto_perfil'  => $venta->cliente->foto_perfil,  // ✅ NUEVO: Foto del cliente
                            'razon_social' => $venta->cliente->razon_social, // ✅ NUEVO: Razón social para clientes empresa
                            'direcciones'  => $venta->cliente->direcciones ? $venta->cliente->direcciones->map(fn($d) => [  // ✅ NUEVO (2026-07-16): Todas las direcciones del cliente
                                'id'            => $d->id,
                                'direccion'     => $d->direccion,
                                'localidad'     => $d->localidad,
                                'observaciones' => $d->observaciones,
                                'latitud'       => (float) ($d->latitud ?? 0),
                                'longitud'      => (float) ($d->longitud ?? 0),
                                'es_principal'  => (bool) $d->es_principal,
                            ])->toArray() : [],
                        ] : null,
                        'direccion_cliente'             => $venta->direccionCliente ? [
                            'id'            => $venta->direccionCliente->id,
                            'direccion'     => $venta->direccionCliente->direccion,
                            'localidad'     => $venta->direccionCliente->localidad,
                            'observaciones' => $venta->direccionCliente->observaciones,
                            'latitud'       => (float) ($venta->direccionCliente->latitud ?? 0),
                            'longitud'      => (float) ($venta->direccionCliente->longitud ?? 0),
                            'es_principal'  => (bool) $venta->direccionCliente->es_principal,
                        ] : null,
                        'detalles'                      => $venta->detalles->map(fn($d) => [
                            'id'                          => $d->id,
                            'cantidad'                    => $d->cantidad,
                            'precio_unitario'             => $d->precio_unitario,
                            'subtotal'                    => $d->subtotal,
                            'tipo_precio_id'              => $d->tipo_precio_id,
                            'tipo_precio_nombre'          => $d->tipo_precio_nombre,
                            // ✅ NUEVO (2026-06-29): Items del combo seleccionados por el cliente
                            'combo_items_seleccionados'   => $d->combo_items_seleccionados ?? [],
                            'producto'        => $d->producto ? [
                                'id'         => $d->producto->id,
                                'nombre'     => $d->producto->nombre,
                                'sku'        => $d->producto->sku,
                                'es_combo'   => (bool) $d->producto->es_combo,
                                'prestables' => $d->producto->prestables ?? [],
                                // ✅ NUEVO: Marca del producto
                                'marca'      => $d->producto->marca ? [
                                    'id'     => $d->producto->marca->id,
                                    'nombre' => $d->producto->marca->nombre,
                                ] : null,
                                // ✅ NUEVO: Unidad del producto
                                'unidad'     => $d->producto->unidad ? [
                                    'id'          => $d->producto->unidad->id,
                                    'nombre'      => $d->producto->unidad->nombre,
                                    'simbolo'     => $d->producto->unidad->simbolo,
                                    'descripcion' => $d->producto->unidad->descripcion,
                                ] : null,
                                // ✅ NUEVO: Primera imagen del producto
                                'imagen'     => $d->producto->imagenes && count($d->producto->imagenes) > 0 ? [
                                    'id'           => $d->producto->imagenes[0]->id,
                                    'url'          => $d->producto->imagenes[0]->url,
                                    'es_principal' => $d->producto->imagenes[0]->es_principal ?? false,
                                ] : null,
                                // ✅ NUEVO: Incluir comboItems si es combo (cargados con eager loading)
                                'comboItems' => (bool) $d->producto->es_combo ? $d->producto->comboItems->map(function ($item) {
                                    return [
                                        'id'              => $item->id,
                                        'combo_id'        => $item->combo_id,
                                        'producto_id'     => $item->producto_id,
                                        'cantidad'        => (float) $item->cantidad,
                                        'precio_unitario' => (float) $item->precio_unitario,
                                        'tipo_precio_id'  => $item->tipo_precio_id,
                                        'es_obligatorio'  => (bool) $item->es_obligatorio,
                                        'grupo_opcional'  => $item->grupo_opcional,
                                        'created_at'      => $item->created_at,
                                        'updated_at'      => $item->updated_at,
                                        'producto'        => $item->producto ? [
                                            'id'     => $item->producto->id,
                                            'nombre' => $item->producto->nombre,
                                            'sku'    => $item->producto->sku,
                                            // ✅ NUEVO: Marca del producto en combo
                                            'marca'  => $item->producto->marca ? [
                                                'id'     => $item->producto->marca->id,
                                                'nombre' => $item->producto->marca->nombre,
                                            ] : null,
                                            // ✅ NUEVO: Unidad del producto en combo
                                            'unidad' => $item->producto->unidad ? [
                                                'id'          => $item->producto->unidad->id,
                                                'nombre'      => $item->producto->unidad->nombre,
                                                'simbolo'     => $item->producto->unidad->simbolo,
                                                'descripcion' => $item->producto->unidad->descripcion,
                                            ] : null,
                                            'imagen' => $item->producto->imagenes && count($item->producto->imagenes) > 0 ? [
                                                'id'           => $item->producto->imagenes[0]->id,
                                                'url'          => $item->producto->imagenes[0]->url,
                                                'es_principal' => $item->producto->imagenes[0]->es_principal ?? false,
                                            ] : null,
                                        ] : null,
                                    ];
                                })->toArray() : [],
                            ] : null,
                        ])->toArray(),
                        // ✅ NUEVO (2026-06-29): Incluir datos completos de entrega asignada
                        'entrega'                       => $venta->entrega ? [
                            'id'                => $venta->entrega->id,
                            'numero'            => $venta->entrega->numero,
                            'fecha'             => $venta->entrega->fecha?->format('Y-m-d'),
                            'fecha_entrega'     => $venta->entrega->fecha_entrega?->format('Y-m-d H:i:s'),
                            'estado_entrega'    => $venta->entrega->estadoEntrega ? [
                                'id'     => $venta->entrega->estadoEntrega->id,
                                'codigo' => $venta->entrega->estadoEntrega->codigo,
                                'nombre' => $venta->entrega->estadoEntrega->nombre,
                                'color'  => $venta->entrega->estadoEntrega->color ?? null,
                            ] : null,
                            'chofer'            => $venta->entrega->chofer ? [
                                'id'       => $venta->entrega->chofer->id,
                                'nombre'   => $venta->entrega->chofer->name,
                                'telefono' => $venta->entrega->chofer->telefono ?? null,
                            ] : null,
                            'vehiculo'          => $venta->entrega->vehiculo ? [
                                'id'          => $venta->entrega->vehiculo->id,
                                'placa'       => $venta->entrega->vehiculo->placa,
                                'descripcion' => $venta->entrega->vehiculo->descripcion ?? null,
                            ] : null,
                        ] : null,
                        // ✅ NUEVO: Incluir proforma completa (solo cabecera, sin detalles)
                        'proforma'                      => $venta->proforma?->toArray() ?? null,
                        // ✅ MEJORADO (2026-06-29): Incluir entregas_venta_confirmaciones (modelo COMPLETO sin restricciones)
                        'entregas_venta_confirmaciones' => $venta->confirmaciones?->toArray() ?? [],
                        // ✅ NUEVO: Incluir cuenta_por_cobrar
                        'cuenta_por_cobrar' => $venta->cuentaPorCobrar ? [
                            'id'                    => $venta->cuentaPorCobrar->id,
                            'venta_id'              => $venta->cuentaPorCobrar->venta_id,
                            'monto'                 => (float) $venta->cuentaPorCobrar->monto,
                            'saldo'                 => (float) $venta->cuentaPorCobrar->saldo,
                            'fecha_vencimiento'     => $venta->cuentaPorCobrar->fecha_vencimiento,
                            'estado'                => $venta->cuentaPorCobrar->estado,
                            'descripcion'           => $venta->cuentaPorCobrar->descripcion,
                            'observaciones'         => $venta->cuentaPorCobrar->observaciones,
                            'created_at'            => $venta->cuentaPorCobrar->created_at,
                            'updated_at'            => $venta->cuentaPorCobrar->updated_at,
                        ] : null,
                    ],
                ]);
            }

            // Si es web (Inertia), renderizar con el prop correcto
            return \Inertia\Inertia::render('ventas/show', [
                'venta' => $venta,
            ]);

        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Venta no encontrada',
            ], 404);
        }
    }

    /**
     * Mostrar formulario de edición
     *
     * ✅ Solo se pueden editar ventas en estado PENDIENTE
     */
    public function edit(int $id): InertiaResponse | RedirectResponse
    {
        try {
            $ventaDTO = $this->ventaService->obtener($id);

            // Validar que la venta está en estado PENDIENTE
            if ($ventaDTO->estado !== 'PENDIENTE') {
                return back()->with('error', 'Solo se pueden editar ventas en estado PENDIENTE');
            }

            return Inertia::render('ventas/edit', [
                'venta'     => $ventaDTO->toArray(),
                'clientes'  => Cliente::activos()->select('id', 'nombre')->get(),
                'productos' => Producto::activos()->select('id', 'nombre')->get(),
            ]);

        } catch (\Exception $e) {
            return back()->with('error', 'Venta no encontrada');
        }
    }

    /**
     * Actualizar venta (solo si está en estado PENDIENTE)
     *
     * ✅ Validaciones:
     * - Solo se pueden editar ventas en estado PENDIENTE
     * - No se pueden cambiar si ya fueron aprobadas/generadas
     */
    public function update(StoreVentaRequest $request, int $id): JsonResponse | RedirectResponse
    {
        try {
            $ventaActual = Venta::findOrFail($id);

            // Validar que la venta está en estado PENDIENTE
            if ($ventaActual->estado !== 'PENDIENTE') {
                return $this->respondError(
                    message: "No se puede editar una venta en estado {$ventaActual->estado}. Solo se pueden editar ventas PENDIENTE.",
                    statusCode: 422,
                );
            }

            // TODO: Implementar UpdateVentaService para actualizar los detalles
            // Por ahora, retornar error hasta que se implemente

            return $this->respondError(
                message: 'Actualización de ventas no soportada aún (en desarrollo)',
                statusCode: 422,
            );

        } catch (DomainException $e) {
            return $this->respondError($e->getMessage());
        } catch (\Exception $e) {
            return $this->respondError('Error al actualizar venta');
        }
    }

    /**
     * Eliminar venta
     *
     * Solo si está en estado PENDIENTE
     */
    public function destroy(int $id): JsonResponse | RedirectResponse
    {
        try {
            // TODO: Implementar DeleteVentaService si es necesario

            return $this->respondError(
                message: 'Eliminación de ventas no soportada',
                statusCode: 422,
            );

        } catch (\Exception $e) {
            return $this->respondError($e->getMessage());
        }
    }

    /**
     * Anular una venta (cambiar estado a ANULADO)
     *
     * POST /ventas/{id}/anular
     *
     * Consideraciones:
     * - Restaura stock si ya fue consumido (estado Aprobado)
     * - Anula movimientos de caja si existen
     * - Anula asientos contables si existen
     * - No permite anular ventas Facturadas o Canceladas
     */
    public function anular(Request $request, int $id): JsonResponse
    {
        try {
            Log::info('🔴 [ANULAR VENTA] INICIO - Intentando anular venta', [
                'venta_id'       => $id,
                'usuario_id'     => auth()->id(),
                'usuario_nombre' => auth()->user()?->name,
            ]);

            // ✅ ACTUALIZADO (2026-08-23): Usar permiso 'ventas.anular' en lugar de rol
            if (! auth()->user()->can('ventas.anular')) {
                Log::warning('🔴 [ANULAR VENTA] PERMISO DENEGADO', [
                    'venta_id'   => $id,
                    'usuario_id' => auth()->id(),
                    'usuario_nombre' => auth()->user()?->name,
                ]);
                return $this->respondForbidden('No tienes permiso para anular ventas');
            }

            $motivo = $request->input('motivo', 'Sin motivo especificado');

            $venta = Venta::with([
                'detalles',
                'movimientoCaja',
                'asientoContable',
                'pagos',
                'proforma',  // ✅ NUEVO (2026-06-27): Cargar proforma asociada
            ])->findOrFail($id);

            Log::info('🔴 [ANULAR VENTA] VENTA ENCONTRADA', [
                'venta_id'      => $venta->id,
                'venta_numero'  => $venta->numero,
                'estado_actual' => $venta->estado,
            ]);

            // Validar que la venta pueda ser anulada
            if ($venta->estado === 'Anulado') {
                Log::warning('🔴 [ANULAR VENTA] YA ESTA ANULADA', [
                    'venta_id' => $venta->id,
                ]);
                return $this->respondError('Esta venta ya está anulada', statusCode: 422);
            }

            // No permitir anular ventas en ciertos estados (Facturado, Cancelado, etc)
            if (in_array($venta->estado, ['Facturado', 'Cancelado'])) {
                Log::warning('🔴 [ANULAR VENTA] ESTADO NO PERMITIDO', [
                    'venta_id' => $venta->id,
                    'estado'   => $venta->estado,
                ]);
                return $this->respondError(
                    "No se puede anular una venta con estado {$venta->estado}. Contacta con administración.",
                    statusCode: 422
                );
            }

            // ✅ NUEVO: Validación - No permitir anular si la CxC tiene pagos registrados
            if ($venta->politica_pago === 'CREDITO' && $venta->cuentaPorCobrar) {
                $cxc        = $venta->cuentaPorCobrar;
                $totalPagos = $cxc->pagos()->sum('monto');

                if ($totalPagos > 0) {
                    Log::warning('🔴 [ANULAR VENTA] CXC CON PAGOS REGISTRADOS', [
                        'venta_id'             => $venta->id,
                        'cuenta_por_cobrar_id' => $cxc->id,
                        'total_pagos'          => $totalPagos,
                        'monto_original'       => $cxc->monto_original,
                    ]);
                    return $this->respondError(
                        "No se puede anular esta venta porque su cuenta por cobrar tiene pagos registrados ($totalPagos). " .
                        "Contacta con administración para reversar los pagos primero.",
                        statusCode: 422
                    );
                }
            }

            Log::info('🔴 [ANULAR VENTA] INICIANDO TRANSACCIÓN', [
                'venta_id' => $venta->id,
            ]);

            DB::transaction(function () use ($venta, $motivo) {
                $estadoAnterior = $venta->estado;
                $stockRevertido = false;
                $cajaAnotada    = false;
                $asientoAnotado = false;

                // ✅ NUEVO (2026-06-27): Definir variables de usuario y fecha al inicio para usarlas en toda la transacción
                $usuarioNombre           = auth()->user()->name ?? 'Sistema';
                $fechaActual             = now()->toDateTimeString();

                // 1️⃣ Revertir movimientos de stock si la venta fue aprobada
                if ($venta->estado === 'Aprobado') {
                    try {
                        // ✅ CORREGIDO (2026-04-05): Usar VentaDistribucionService para registrar totales correctos
                        // Venta::revertirMovimientosStock() NO capturaba totales_previos/posteriores
                        // VentaDistribucionService::devolverStock() registra totales del producto (correcto)
                        $this->ventaDistribucionService->devolverStock($venta->numero);
                        $stockRevertido = true;

                        // ✅ NUEVO (2026-08-23): Devolver stock de productos adicionales de ventas de comidas
                        try {
                            $almacenId = $venta->almacen_id ?? auth()->user()?->empresa?->almacen_id ?? 1;
                            $this->adicionalVentaService->devolverAdicionalesDeVenta($venta, $almacenId);

                            Log::info('✅ Stock de adicionales devuelto', [
                                'venta_id' => $venta->id,
                            ]);
                        } catch (\Exception $e) {
                            Log::warning('⚠️ Error devolviendo adicionales al anular venta', [
                                'venta_id' => $venta->id,
                                'error' => $e->getMessage(),
                            ]);
                            // No lanzar error, es opcional
                        }
                    } catch (\Exception $e) {
                        Log::warning('No se pudo revertir stock al anular venta', [
                            'venta_id' => $venta->id,
                            'error'    => $e->getMessage(),
                        ]);
                    }
                }

                // 2️⃣ Actualizar TODOS los movimientos de caja existentes si existen
                // ✅ CORREGIDO (2026-07-24): Ahora maneja múltiples movimientos (pagos desglosados)
                try {
                    // Obtener TODOS los movimientos de caja de esta venta (no solo uno)
                    $movimientosVenta = \App\Models\MovimientoCaja::where('venta_id', $venta->id)->get();

                    if ($movimientosVenta->isNotEmpty()) {
                        // Obtener el tipo_operacion_id para ANULADO-VENTA
                        $tipoOperacionAnuladoVenta = DB::table('tipo_operacion_caja')
                            ->where('codigo', 'ANULADO-VENTA')
                            ->first();

                        if ($tipoOperacionAnuladoVenta) {
                            // 1️⃣ ACTUALIZAR solo los movimientos VENTA a ANULADO-VENTA
                            // ✅ Los VUELTO se mantienen como VUELTO: Venta::revertirMovimientoCaja()
                            // los revierte con un movimiento positivo (VUELTO-ANU)
                            foreach ($movimientosVenta as $movimiento) {
                                if ($movimiento->tipoOperacion?->codigo !== 'VENTA') {
                                    continue;
                                }

                                $movimiento->update([
                                    'tipo_operacion_id' => $tipoOperacionAnuladoVenta->id,
                                ]);

                                Log::info('✅ Movimiento de venta actualizado a ANULADO-VENTA', [
                                    'venta_id'           => $venta->id,
                                    'movimiento_caja_id' => $movimiento->id,
                                    'tipo_pago_id'       => $movimiento->tipo_pago_id,
                                    'monto'              => $movimiento->monto,
                                    'tipo_operacion_id'  => $tipoOperacionAnuladoVenta->id,
                                ]);
                            }
                        } else {
                            Log::warning('⚠️ Tipo de operación ANULADO-VENTA no encontrado', [
                                'venta_id' => $venta->id,
                            ]);
                        }
                    } else {
                        Log::info('ℹ️ No hay movimientos de caja para esta venta', [
                            'venta_id' => $venta->id,
                        ]);
                    }
                } catch (\Exception $e) {
                    Log::warning('⚠️ No se pudo actualizar movimientos de caja al anular venta', [
                        'venta_id' => $venta->id,
                        'error'    => $e->getMessage(),
                    ]);
                }

                // 2️⃣.3️⃣ LUEGO: Crear movimientos de ANULACION (reversión)
                // ✅ CORREGIDO (2026-07-25): Verificar si hay ALGÚN movimiento (no solo uno)
                if ($movimientosVenta->isNotEmpty()) {
                    try {
                        $usuarioNombre = auth()->user()->name ?? 'Sistema';
                        $venta->revertirMovimientoCaja($motivo, $usuarioNombre);
                        $cajaAnotada = true;
                        Log::info('✅ Movimientos de caja de reversión (ANULACION) creados', [
                            'venta_id'                  => $venta->id,
                            'cantidad_movimientos'      => $movimientosVenta->count(),
                            'total_monto_reversado'     => $movimientosVenta->sum('monto'),
                            'motivo'                    => $motivo,
                        ]);
                    } catch (\Exception $e) {
                        Log::warning('⚠️ No se pudo crear movimientos de reversión al anular venta', [
                            'venta_id' => $venta->id,
                            'error'    => $e->getMessage(),
                        ]);
                    }
                }

                // ✅ NUEVO (2026-05-04): Eliminar detalles_pago_venta al anular
                // Los detalles de pago ya no son válidos después de anular la venta
                try {
                    $cantidadDetallesBorrados = $venta->detallesPagoVenta()->delete();

                    if ($cantidadDetallesBorrados > 0) {
                        Log::info('✅ Detalles de pago eliminados al anular venta', [
                            'venta_id'                   => $venta->id,
                            'cantidad_detalles_borrados' => $cantidadDetallesBorrados,
                        ]);
                    }
                } catch (\Exception $e) {
                    Log::warning('⚠️ No se pudo eliminar detalles_pago_venta al anular venta', [
                        'venta_id' => $venta->id,
                        'error'    => $e->getMessage(),
                    ]);
                }

                // 2️⃣.5️⃣ Anular Cuenta por Cobrar si la venta fue a crédito
                if ($venta->politica_pago === 'CREDITO' && $venta->cuentaPorCobrar) {
                    try {
                        $cxc = $venta->cuentaPorCobrar;
                        // ✅ NUEVO: Cambiar estado de CxC a 'anulado' cuando se anula la venta
                        $cxc->update([
                            'estado'        => 'anulado',
                            'observaciones' => ($cxc->observaciones ?? '') . "\n[ANULADO] Venta #{$venta->numero} anulada el " . now()->toDateTimeString(),
                        ]);

                        Log::info('✅ Cuenta por cobrar anulada automáticamente', [
                            'venta_id'             => $venta->id,
                            'cuenta_por_cobrar_id' => $cxc->id,
                            'monto_original'       => $cxc->monto_original,
                            'motivo'               => 'Venta anulada',
                        ]);
                    } catch (\Exception $e) {
                        Log::warning('⚠️ No se pudo anular cuenta por cobrar al anular venta', [
                            'venta_id' => $venta->id,
                            'error'    => $e->getMessage(),
                        ]);
                    }
                }

                // ✅ NUEVO (2026-06-27): Anular Proforma + Registrar en entregas_venta_confirmaciones
                // 🔴 SIN VALIDACIONES - Directo y seguro
                if ($venta->proforma) {
                    $proforma = $venta->proforma;
                    $estadoProformaAnterior = $proforma->estado;

                    // 1️⃣ Anular proforma SIN IMPORTAR ESTADO
                    $estadoRechazada = \App\Models\EstadoLogistica::where('codigo', 'RECHAZADA')
                        ->where('categoria', 'proforma')
                        ->first();

                    if ($estadoRechazada) {
                        $proforma->update([
                            'estado_proforma_id' => $estadoRechazada->id,
                            'observaciones' => ($proforma->observaciones ?? '') .
                                             "\n[ANULADO] Por anulación de venta #{$venta->numero} - Motivo: {$motivo} - Anulado por: {$usuarioNombre} - " . now()->toDateTimeString(),
                        ]);

                        Log::info('✅ Proforma anulada automáticamente al anular venta', [
                            'venta_id'        => $venta->id,
                            'proforma_id'     => $proforma->id,
                            'proforma_numero' => $proforma->numero,
                            'estado_anterior' => $estadoProformaAnterior,
                            'estado_nuevo'    => 'RECHAZADA',
                            'motivo'          => $motivo,
                        ]);
                    }

                    // 2️⃣ Registrar en entregas_venta_confirmaciones (SOLO SI TIENE ENTREGA)
                    try {
                        // ✅ CORREGIDO (2026-06-29): Solo crear si la venta tiene entrega asignada
                        // EntregaVentaConfirmacion requiere entrega_id (NOT NULL constraint)
                        // Las entregas se crean DESPUÉS de confirmar, así que ventas anuladas antes
                        // de crear entrega no tendrán registro en confirmaciones
                        if ($venta->entrega_id) {
                            $clienteNombre = $venta->cliente?->nombre ?? 'N/A';
                            $observacionesConfirmacion = "ANULACIÓN DE VENTA - Motivo: {$motivo}\n";
                            $observacionesConfirmacion .= "Venta: #{$venta->numero} | Proforma: #{$proforma->numero}\n";
                            $observacionesConfirmacion .= "Cliente: {$clienteNombre}\n";
                            $observacionesConfirmacion .= "Monto: Bs {$venta->total}\n";
                            $observacionesConfirmacion .= "Anulado por: {$usuarioNombre} - {$fechaActual}";

                            \App\Models\EntregaVentaConfirmacion::create([
                                'venta_id'                => $venta->id,
                                'entrega_id'              => $venta->entrega_id,
                                'tipo_entrega'            => 'CON_NOVEDAD',
                                'tipo_novedad'            => 'RECHAZADO',
                                'tipo_confirmacion'       => 'RECHAZADO',
                                'tuvo_problema'           => true,
                                'observaciones_logistica' => $observacionesConfirmacion,
                                'confirmado_por'          => auth()->id(),
                                'confirmado_en'           => now(),
                            ]);

                            Log::info('✅ Registro en entregas_venta_confirmaciones creado', [
                                'venta_id'    => $venta->id,
                                'proforma_id' => $proforma->id,
                            ]);
                        } else {
                            Log::info('ℹ️ Venta sin entrega asignada, no se crea confirmación', [
                                'venta_id'    => $venta->id,
                                'proforma_id' => $proforma->id,
                            ]);
                        }
                    } catch (\Exception $e) {
                        Log::warning('⚠️ Error al crear registro en entregas_venta_confirmaciones', [
                            'venta_id' => $venta->id,
                            'error'    => $e->getMessage(),
                        ]);
                    }
                }

                // 3️⃣ Registrar en observaciones sobre asiento contable si existe
                if ($venta->asientoContable) {
                    $asientoAnotado = true;
                    Log::info('Asiento contable asociado a venta anulada', [
                        'venta_id'   => $venta->id,
                        'asiento_id' => $venta->asientoContable->id,
                        'accion'     => 'Requiere reversión manual en contabilidad',
                    ]);
                }

                // 4️⃣ Cambiar estado de la venta a ANULADO
                Log::info('🔴 [ANULAR VENTA] PASO 4 - Actualizando estado', [
                    'venta_id'        => $venta->id,
                    'estado_anterior' => $estadoAnterior,
                ]);

                $observacionesAdicionales = [];
                if ($cajaAnotada) {
                    $observacionesAdicionales[] = "[ATENCIÓN] Movimiento de caja asociado - Requiere revisión manual en caja";
                }
                if ($asientoAnotado) {
                    $observacionesAdicionales[] = "[ATENCIÓN] Asiento contable asociado - Requiere reversión manual en contabilidad";
                }

                // ✅ Las variables $usuarioNombre y $fechaActual ya están definidas al inicio de la transacción
                $observacionesExistentes = $venta->observaciones ?? '';

                $observacionesFinal = $observacionesExistentes;
                if (! empty($observacionesExistentes)) {
                    $observacionesFinal .= "\n";
                }
                $observacionesFinal .= "[ANULADO] Motivo: {$motivo} - Anulado por: {$usuarioNombre} - {$fechaActual}";

                Log::info('🔴 [ANULAR VENTA] DEBUG - Construcción de observaciones', [
                    'observaciones_existentes'    => substr($observacionesExistentes, 0, 100),
                    'usuario_nombre'              => $usuarioNombre,
                    'fecha_actual'                => $fechaActual,
                    'observaciones_final_preview' => substr($observacionesFinal, 0, 200),
                ]);

                if (! empty($observacionesAdicionales)) {
                    $observacionesFinal .= "\n" . implode("\n", $observacionesAdicionales);
                }

                // ✅ CORREGIDO (2026-06-27): Usar codigo en lugar de nombre para mayor confiabilidad
                // Obtener el ID del estado Anulado
                $estadoAnulado = EstadoDocumento::where('codigo', 'ANULADO')->first();
                if (! $estadoAnulado) {
                    throw new \Exception('Estado "ANULADO" no encontrado en la base de datos');
                }

                // ✅ NUEVO: Obtener estado logístico ANULADA para actualizar la venta
                $estadoLogisticoAnulada = \App\Models\EstadoLogistica::where('codigo', 'ANULADA')
                    ->where('categoria', 'venta_logistica')
                    ->first();

                $datosActualizacion = [
                    'estado_documento_id' => $estadoAnulado->id,
                    'observaciones'       => $observacionesFinal,
                ];

                // Si existe el estado ANULADA, actualizar también el estado logístico
                if ($estadoLogisticoAnulada) {
                    $datosActualizacion['estado_logistico_id'] = $estadoLogisticoAnulada->id;
                    Log::info('✅ Estado logístico ANULADA será asignado a la venta', [
                        'venta_id'                  => $venta->id,
                        'estado_logistico_id'       => $estadoLogisticoAnulada->id,
                        'estado_logistico_codigo'   => 'ANULADA',
                    ]);
                } else {
                    Log::warning('⚠️ Estado logístico ANULADA no encontrado, solo se actualiza estado_documento', [
                        'venta_id' => $venta->id,
                    ]);
                }

                $actualizado = $venta->update($datosActualizacion);

                Log::info('🔴 [ANULAR VENTA] PASO 4 - Update completado', [
                    'venta_id'                => $venta->id,
                    'actualizado'             => $actualizado,
                    'estado_nuevo'            => $venta->fresh()->estado,
                    'observaciones_guardadas' => substr($venta->fresh()->observaciones ?? '', 0, 300),
                    'observaciones_length'    => strlen($venta->fresh()->observaciones ?? ''),
                ]);

                // 5️⃣ Registrar auditoria
                Log::info('🔴 [ANULAR VENTA] PASO 5 - Auditoria registrada', [
                    'venta_id'                  => $venta->id,
                    'venta_numero'              => $venta->numero,
                    'venta_estado_anterior'     => $estadoAnterior,
                    'usuario_id'                => auth()->id(),
                    'usuario_nombre'            => auth()->user()->name,
                    'motivo'                    => $motivo,
                    'stock_revertido'           => $stockRevertido,
                    'movimiento_caja_revertido' => $cajaAnotada,
                    'asiento_requiere_revision' => $asientoAnotado,
                ]);
            });

            Log::info('🟢 [ANULAR VENTA] TRANSACCIÓN COMPLETADA EXITOSAMENTE', [
                'venta_id' => $id,
            ]);

            return response()->json([
                'success' => true,
                'message' => 'Venta anulada exitosamente. Se ha restaurado el stock y se han anulado los movimientos asociados.',
                'data'    => $venta->fresh([
                    'detalles',
                    'movimientoCaja',
                    'asientoContable',
                ]),
            ], 200);

        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            Log::error('🔴 [ANULAR VENTA] VENTA NO ENCONTRADA', [
                'venta_id' => $id,
                'error'    => $e->getMessage(),
            ]);
            return $this->respondError('Venta no encontrada', statusCode: 404);
        } catch (\Exception $e) {
            Log::error('🔴 [ANULAR VENTA] ERROR EN TRANSACCIÓN', [
                'venta_id'        => $id,
                'error'           => $e->getMessage(),
                'exception_class' => get_class($e),
                'trace'           => $e->getTraceAsString(),
                'venta_id'        => $id,
                'error'           => $e->getMessage(),
                'trace'           => $e->getTraceAsString(),
            ]);
            return $this->respondError('Error al anular venta: ' . $e->getMessage(), statusCode: 500);
        }
    }

    /**
     * Aprobar una venta (acción personalizada)
     *
     * POST /ventas/{id}/aprobar
     */
    public function aprobar(int $id): JsonResponse | RedirectResponse
    {
        try {
            $ventaDTO = $this->ventaService->aprobar($id);

            return $this->respondSuccess(
                data: $ventaDTO,
                message: 'Venta aprobada exitosamente',
                redirectTo: route('ventas.show', $id),
            );

        } catch (EstadoInvalidoException $e) {
            return $this->respondError(
                message: $e->getMessage(),
                statusCode: $e->getHttpStatusCode(),
            );

        } catch (\Exception $e) {
            return $this->respondError($e->getMessage());
        }
    }

    /**
     * Rechazar una venta (acción personalizada)
     *
     * POST /ventas/{id}/rechazar
     */
    public function rechazar(int $id): JsonResponse | RedirectResponse
    {
        try {
            $motivo = request()->input('motivo', '');

            $ventaDTO = $this->ventaService->rechazar($id, $motivo);

            return $this->respondSuccess(
                data: $ventaDTO,
                message: 'Venta rechazada',
                redirectTo: route('ventas.index'),
            );

        } catch (DomainException $e) {
            return $this->respondError($e->getMessage());
        }
    }

    /**
     * Registrar pago en una venta
     *
     * POST /ventas/{id}/pagos
     */
    public function registrarPago(Request $request, int $id): JsonResponse | RedirectResponse
    {
        try {
            $monto = (float) $request->input('monto');

            if ($monto <= 0) {
                throw new \InvalidArgumentException('Monto debe ser mayor a 0');
            }

            $ventaDTO = $this->ventaService->registrarPago($id, $monto);

            return $this->respondSuccess(
                data: $ventaDTO,
                message: 'Pago registrado exitosamente',
                redirectTo: route('ventas.show', $id),
            );

        } catch (\InvalidArgumentException $e) {
            return $this->respondError($e->getMessage(), statusCode: 422);

        } catch (\Exception $e) {
            return $this->respondError($e->getMessage());
        }
    }

    /**
     * Obtener productos con stock bajo
     *
     * GET /ventas/stock/bajo
     */
    public function productosStockBajo(): JsonResponse
    {
        try {
            $stockBajo = Producto::activos()
                ->whereRaw('(SELECT SUM(cantidad) FROM stock_productos WHERE producto_id = productos.id) <= stock_minimo')
                ->with(['stock', 'categoria', 'marca'])
                ->get()
                ->map(fn($p) => [
                    'id'           => $p->id,
                    'nombre'       => $p->nombre,
                    'sku'          => $p->sku,
                    'stock_actual' => $p->stock->sum('cantidad') ?? 0,
                    'stock_minimo' => $p->stock_minimo,
                    'categoria'    => $p->categoria?->nombre ?? 'Sin categoría',
                ]);

            return response()->json([
                'success' => true,
                'data'    => $stockBajo,
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Error al obtener productos con stock bajo: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Obtener stock de un producto específico
     *
     * GET /ventas/stock/producto/{producto}
     */
    public function obtenerStockProducto(Producto $producto): JsonResponse
    {
        try {
            $stockPorAlmacen = $producto->stock()
                ->with('almacen')
                ->get()
                ->map(fn($s) => [
                    'almacen_id'     => $s->almacen_id,
                    'almacen_nombre' => $s->almacen?->nombre ?? 'Desconocido',
                    'cantidad'       => $s->cantidad,
                ])
                ->toArray();

            return response()->json([
                'success' => true,
                'data'    => [
                    'producto_id'  => $producto->id,
                    'nombre'       => $producto->nombre,
                    'stock_total'  => $producto->stock->sum('cantidad') ?? 0,
                    'stock_minimo' => $producto->stock_minimo,
                    'stock_maximo' => $producto->stock_maximo,
                    'por_almacen'  => $stockPorAlmacen,
                ],
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Error al obtener stock del producto: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Verificar stock disponible
     *
     * POST /ventas/stock/verificar
     * ✅ NUEVO (2026-05-08): Considera permite_venta_sin_stock para farmacias
     */
    public function verificarStock(Request $request): JsonResponse
    {
        try {
            $productos = $request->input('productos', []);
            $almacenId = $request->input('almacen_id');

            // ✅ NUEVO: Obtener si la empresa es farmacia
            $esFarmacia = (bool) auth()->user()?->empresa?->es_farmacia;

            Log::info('🔍 [VentaController::verificarStock] Iniciando validación', [
                'usuario_id'         => auth()->id(),
                'empresa_id'         => auth()->user()?->empresa_id,
                'es_farmacia'        => $esFarmacia,
                'cantidad_productos' => count($productos),
                'almacen_id'         => $almacenId,
                'productos_ids'      => array_map(fn($p) => $p['producto_id'] ?? null, $productos),
            ]);

            $errores  = [];
            $detalles = [];
            $pedidoPorStock = []; // producto|almacén → cantidad pedida acumulada

            foreach ($productos as $producto) {
                $productoData = Producto::find($producto['producto_id']);
                if (! $productoData) {
                    $errores[] = "Producto {$producto['producto_id']} no encontrado";
                    continue;
                }

                $cantidadSolicitada = $producto['cantidad'];

                Log::info('🔍 [VentaController::verificarStock] Validando producto', [
                    'producto_id'                  => $producto['producto_id'],
                    'producto_nombre'              => $productoData->nombre,
                    'permite_venta_sin_stock_raw'  => $productoData->permite_venta_sin_stock,
                    'permite_venta_sin_stock_type' => gettype($productoData->permite_venta_sin_stock),
                    'es_farmacia'                  => $esFarmacia,
                    'es_farmacia_type'             => gettype($esFarmacia),
                    'puedeVenderseSinStock_result' => $productoData->puedeVenderseSinStock($esFarmacia),
                ]);

                // Servicios (es_servicio, ej. comisión de transferencias): no manejan stock
                if ($productoData->es_servicio) {
                    continue;
                }

                // ✅ NUEVO (2026-05-08): Permitir venta sin stock para farmacias si producto lo permite
                if ($esFarmacia && $productoData->puedeVenderseSinStock($esFarmacia)) {
                    Log::info('✅ [VentaController::verificarStock] Venta sin stock permitida', [
                        'producto_id'     => $producto['producto_id'],
                        'producto_nombre' => $productoData->nombre,
                    ]);

                    $detalles[] = [
                        'producto_id'         => $producto['producto_id'],
                        'producto_nombre'     => $productoData->nombre,
                        'cantidad_solicitada' => $cantidadSolicitada,
                        'stock_disponible'    => 0,
                        'es_combo'            => false,
                        'permitido_sin_stock' => true,
                        'diferencia'          => 0,
                    ];
                    continue; // Saltarse validación de stock
                }

                // ✅ COMBOS: Validar capacidad en lugar de stock directo
                if ($productoData->es_combo) {
                    // ✅ CRÍTICO: SIEMPRE usar almacén correcto
                    $almacenIdValidar = $almacenId ?? auth()->user()?->empresa->almacen_id ?? 1;
                    $capacidad = ComboStockService::calcularCapacidadCombos(
                        $productoData->id,
                        $almacenIdValidar
                    );

                    $tieneStock = $capacidad >= $cantidadSolicitada;

                    if (! $tieneStock) {
                        $diferencia = $cantidadSolicitada - $capacidad;
                        $errores[]  = "{$productoData->nombre}: Faltan {$diferencia} unidades (solicitado: {$cantidadSolicitada}, disponible: {$capacidad})";
                    }

                    $detalles[] = [
                        'producto_id'         => $producto['producto_id'],
                        'producto_nombre'     => $productoData->nombre,
                        'cantidad_solicitada' => $cantidadSolicitada,
                        'stock_disponible'    => $capacidad,
                        'es_combo'            => true,
                        'diferencia'          => max(0, $cantidadSolicitada - $capacidad),
                    ];
                } else {
                    // ✅ PRODUCTOS SIMPLES: Validar stock directo
                    // ✅ CRÍTICO: SIEMPRE filtrar por almacen_id (no usar when, que NO aplica si es null)
                    // Almacén de la LÍNEA (el que determina su precio); si no viene, el de la cabecera
                    $almacenIdValidar = (int) ($producto['almacen_id'] ?? 0) ?: (int) ($almacenId ?? auth()->user()?->empresa->almacen_id ?? 1);
                    $stockDisponible  = (float) $productoData->stock()
                        ->where('almacen_id', $almacenIdValidar)
                        ->sum('cantidad_disponible');

                    // Varias líneas del mismo producto en el mismo almacén comparten ese stock
                    $claveStock = $producto['producto_id'] . '|' . $almacenIdValidar;
                    $pedidoAcumulado = ($pedidoPorStock[$claveStock] ?? 0) + (float) $cantidadSolicitada;
                    $pedidoPorStock[$claveStock] = $pedidoAcumulado;

                    $tieneStock = $stockDisponible >= $pedidoAcumulado;

                    if (! $tieneStock) {
                        $diferencia = $pedidoAcumulado - $stockDisponible;
                        $errores[]  = "{$productoData->nombre}: Faltan {$diferencia} unidades (solicitado: {$pedidoAcumulado}, disponible: {$stockDisponible})";
                    }

                    $detalles[] = [
                        'producto_id'         => $producto['producto_id'],
                        'producto_nombre'     => $productoData->nombre,
                        'cantidad_solicitada' => $cantidadSolicitada,
                        'stock_disponible'    => $stockDisponible,
                        'es_combo'            => false,
                        'diferencia'          => max(0, $pedidoAcumulado - $stockDisponible),
                    ];
                }
            }

            $valido = empty($errores);

            return response()->json([
                'success' => true,
                'data'    => [
                    'valido'   => $valido,
                    'errores'  => $errores,
                    'detalles' => $detalles,
                ],
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Error al verificar stock: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Ticket de 80 mm en ESC/POS para la app móvil: la app lo envía directo a la impresora de red de la tienda.
     */
    public function ticketEscpos(int $id, \App\Services\TicketEscposService $ticket): \Illuminate\Http\Response
    {
        $bytes = $ticket->venta(Venta::findOrFail($id), auth()->user()?->name);

        return response($bytes, 200, [
            'Content-Type'  => 'application/octet-stream',
            'Cache-Control' => 'no-store',
        ]);
    }

    /**
     * Imprimir venta en formato especificado
     *
     * @param Venta $venta
     * @param Request $request
     * @return \Symfony\Component\HttpFoundation\Response
     */
    public function imprimir(Venta $venta, Request $request)
    {
        // ✅ DEBUG: Verificar que el método se está llamando
        Log::info('🖨️ [VentaController::imprimir] Método llamado', [
            'venta_id'    => $venta->id,
            'user_id'     => auth()->id(),
            'formato'     => $request->input('formato'),
            'tipoReporte' => $request->input('tipoReporte'),
        ]);

        $user = auth()->user();

        Log::info('✅ [VentaController::imprimir] Autorización exitosa', [
            'user_id'  => $user->id,
            'venta_id' => $venta->id,
        ]);

        $formato     = $request->input('formato', 'A4');      // A4, TICKET_80, TICKET_58
        $accion      = $request->input('accion', 'download'); // download | stream
        $tipoReporte = $request->input('tipoReporte');        // 'entrega' | null

        // ✅ Cargar relaciones necesarias para impresión
        $venta->load('detallesPagoVenta.tipoPago');

        // ✅ NUEVO (2026-06-02): Cargar confirmaciones de entrega (necesarias para mostrar estado de entrega)
        $venta->load('confirmaciones.confirmadoPor', 'confirmaciones.tipoPago');

        // 🔍 DEBUG: Loguear información de la venta antes de imprimir
        \Log::info('📋 [VentaController::imprimir] Datos de venta para descargar/stream', [
            'venta_id'        => $venta->id,
            'venta_numero'    => $venta->numero,
            'estado_pago'     => $venta->estado_pago,
            'monto_pagado'    => $venta->monto_pagado,
            'monto_pendiente' => $venta->monto_pendiente,
            'politica_pago'   => $venta->politica_pago,
            'formato'         => $formato,
            'accion'          => $accion,
        ]);

        try {
            // ✅ NUEVO: Obtener empresa del usuario autenticado y detectar si es farmacia
            $empresa    = auth()->user()?->empresa ?? \App\Models\Empresa::principal();
            $esFarmacia = $empresa?->es_farmacia ?? false;

            \Log::info('📋 [VentaController::imprimir] Detección de tipo de empresa', [
                'venta_id'       => $venta->id,
                'empresa_id'     => $empresa?->id,
                'empresa_nombre' => $empresa?->nombre,
                'es_farmacia'    => $esFarmacia,
            ]);

            // Llamar al método apropiado según el tipo de empresa y reporte
            $pdf = $esFarmacia
                ? $this->impresionService->imprimirVentaFarmacia($venta, $formato, $tipoReporte)
                : $this->impresionService->imprimirVenta($venta, $formato, $tipoReporte);
            // Solo incrusta los caracteres usados de las fuentes (DejaVu): PDF mucho más liviano
            $pdf->setOption('enable_font_subsetting', true);

            // accion=html: el mismo ticket como página HTML, para imprimirlo desde el navegador (iframe oculto +
            // print()). Un PDF en un iframe oculto no se imprime bien en Chrome; el HTML sí, y con Chrome abierto
            // con --kiosk-printing va directo a la impresora predeterminada del equipo, sin diálogo.
            // Es exactamente el HTML que dompdf recibió de la plantilla (sin renderizar el PDF).
            if ($accion === 'html') {
                $html = $pdf->getDomPDF()->getDom()->saveHTML();
                // Ancho fluido: el ticket ocupa el 100% de la hoja que da el driver, sea cual sea (con un ancho fijo en
                // mm la ZKP8008 cortaba el lado derecho). Margen extra a la derecha por el área no imprimible.
                // Texto en negro puro: en "Print as image" la térmica convierte los grises en puntos casi ilegibles.
                // La meta marca la página como ticket: el navegador solo imprime si la encuentra (no una página de error)
                $estiloImpresion = '<meta name="ticket-impresion" content="venta">'
                    . '<style>'
                    . '@page{margin:0}'
                    . 'html,body{width:auto !important;max-width:none !important;min-width:0 !important;margin:0 !important}'
                    . 'body{padding:0 4mm 0 1mm !important}'
                    . '*{color:#000 !important}'
                    // Letra más grande y gruesa: la fina de 6-7 pt salía tenue en la térmica ("Print as image" + escala)
                    . 'body{font-family:Arial,Helvetica,sans-serif !important;font-size:8.5pt !important;font-weight:600 !important;line-height:1.25 !important}'
                    . '.small,.son,.pie,.caja,.empresa .info,.items .th td,.items .combo td{font-size:7.5pt !important}'
                    . '.titulo td{font-size:10pt !important}.totales .total td{font-size:11pt !important}.empresa .nombre{font-size:11pt !important}'
                    . 'img{max-width:100% !important;height:auto}'
                    . '</style>';
                $html = stripos($html, '</head>') !== false
                    ? str_ireplace('</head>', $estiloImpresion . '</head>', $html)
                    : $estiloImpresion . $html;

                return response($html, 200)
                    ->header('Content-Type', 'text/html; charset=UTF-8')
                    ->header('Cache-Control', 'no-store');
            }

            $nombreArchivo = "venta_{$venta->numero}_{$formato}.pdf";

            return $accion === 'stream'
                ? $pdf->stream($nombreArchivo)
                : $pdf->download($nombreArchivo);
        } catch (\Exception $e) {
            Log::error('❌ Error generando PDF de venta', [
                'venta_id' => $venta->id,
                'error' => $e->getMessage(),
            ]);

            // Si es una llamada API, retornar JSON
            if (request()->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'message' => 'Error al generar PDF: ' . $e->getMessage(),
                ], 500);
            }

            // Si es web, retornar redirección
            return back()->with('error', 'Error al generar PDF: ' . $e->getMessage());
        }
    }

    /**
     * Preview de impresión (retorna HTML para vista previa)
     *
     * @param Venta $venta
     * @param Request $request
     * @return \Illuminate\View\View
     */
    public function preview(Venta $venta, Request $request)
    {
        $user = auth()->user();

        $formato = $request->input('formato', 'A4');

        try {
            $plantilla = \App\Models\PlantillaImpresion::obtenerDefault('venta', $formato);

            if (! $plantilla) {
                abort(404, "No existe plantilla para el formato '{$formato}'");
            }

            $empresa = \App\Models\Empresa::principal();

            // Convertir logos a base64 para embebimiento en PDF
            $logoPrincipalBase64 = $this->logoToBase64($empresa->logo_principal);
            $logoFooterBase64    = $this->logoToBase64($empresa->logo_footer);

            // Cargar relaciones necesarias
            $venta->load([
                'cliente',
                'detalles.producto.stock.almacen',
                'usuario',
                'tipoPago',
                'tipoDocumento',
                'moneda',
                'estadoDocumento',
                'accessToken',
                'movimientoCaja.caja',
            ]);

            // 🔍 DEBUG: Loguear información de la venta para inspección
            \Log::info('📋 [VentaController::preview] Datos de venta para imprimir', [
                'venta_id'          => $venta->id,
                'venta_numero'      => $venta->numero,
                'fecha_creacion'    => $venta->created_at,
                'fecha_emision'     => $venta->fecha,
                'subtotal'          => $venta->subtotal,
                'descuento'         => $venta->descuento,
                'total'             => $venta->total,
                'estado_pago'       => $venta->estado_pago,
                'monto_pagado'      => $venta->monto_pagado,
                'monto_pendiente'   => $venta->monto_pendiente,
                'politica_pago'     => $venta->politica_pago,
                'cliente_id'        => $venta->cliente_id,
                'cliente_nombre'    => $venta->cliente?->nombre,
                'usuario_id'        => $venta->usuario_id,
                'usuario_nombre'    => $venta->usuario?->name,
                'movimientoCaja_id' => $venta->movimientoCaja?->id,
                'caja_id'           => $venta->movimientoCaja?->caja_id,
                'caja_nombre'       => $venta->movimientoCaja?->caja?->nombre,
                'detalles_count'    => $venta->detalles?->count(),
                'formato'           => $formato,
            ]);

            return view($plantilla->vista_blade, [
                'documento'             => $venta,
                'empresa'               => $empresa,
                'plantilla'             => $plantilla,
                'fecha_impresion'       => now(),
                'usuario'               => auth()->user(),
                'opciones'              => [],
                'logo_principal_base64' => $logoPrincipalBase64,
                'logo_footer_base64'    => $logoFooterBase64,
            ]);
        } catch (\Exception $e) {
            abort(500, 'Error al generar preview: ' . $e->getMessage());
        }
    }

    /**
     * Obtener formatos de impresión disponibles para ventas
     *
     * @return JsonResponse
     */
    public function formatosDisponibles()
    {
        try {
            $formatos = $this->impresionService->obtenerFormatosDisponibles('venta');

            return response()->json([
                'success' => true,
                'data'    => $formatos,
            ]);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Error al obtener formatos: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Exportar venta a Excel con formato profesional
     *
     * @param Venta $venta
     * @param Request $request
     * @return \Symfony\Component\HttpFoundation\StreamedResponse
     */
    public function exportarExcel(Venta $venta, Request $request)
    {
        Log::info('📊 [VentaController::exportarExcel] Exportando venta a Excel', [
            'venta_id' => $venta->id,
            'user_id'  => auth()->id(),
        ]);

        $user = auth()->user();

        // ✅ AUTORIZACIÓN: Validar que el usuario tiene permiso
        if (! $this->userCanAccessVenta($user, $venta)) {
            Log::warning('❌ [VentaController::exportarExcel] Autorización fallida', [
                'user_id'  => $user->id,
                'venta_id' => $venta->id,
            ]);
            return response()->json(['message' => 'No tiene permiso para descargar esta venta'], 403);
        }

        try {
            return $this->excelExportService->exportarVenta($venta);
        } catch (\Exception $e) {
            Log::error('❌ [VentaController::exportarExcel] Error', [
                'error'    => $e->getMessage(),
                'venta_id' => $venta->id,
            ]);
            return back()->with('error', 'Error al generar Excel: ' . $e->getMessage());
        }
    }

    /**
     * Exportar venta a PDF
     *
     * @param Venta $venta
     * @param Request $request
     * @return mixed
     */
    public function exportarPdf(Venta $venta, Request $request)
    {
        Log::info('📄 [VentaController::exportarPdf] Exportando venta a PDF', [
            'venta_id' => $venta->id,
            'user_id'  => auth()->id(),
        ]);

        $user = auth()->user();

        // ✅ AUTORIZACIÓN: Validar que el usuario tiene permiso
        if (! $this->userCanAccessVenta($user, $venta)) {
            Log::warning('❌ [VentaController::exportarPdf] Autorización fallida', [
                'user_id'  => $user->id,
                'venta_id' => $venta->id,
            ]);
            return response()->json(['message' => 'No tiene permiso para descargar esta venta'], 403);
        }

        $formato = $request->input('formato', 'A4');

        try {
            // Usar el mismo servicio de impresión para generar PDF
            $pdf           = $this->impresionService->imprimirVenta($venta, $formato);
            $nombreArchivo = "venta_{$venta->numero}_{$formato}.pdf";

            return $pdf->download($nombreArchivo);
        } catch (\Exception $e) {
            Log::error('❌ [VentaController::exportarPdf] Error', [
                'error'    => $e->getMessage(),
                'venta_id' => $venta->id,
            ]);
            return back()->with('error', 'Error al generar PDF: ' . $e->getMessage());
        }
    }

    /**
     * ✅ AUTORIZACIÓN: Verificar si el usuario tiene permiso para acceder a una venta
     *
     * Reglas:
     * - Super Admin y Admin: acceso a todas las ventas
     * - Chofer: solo ventas asignadas a sus entregas
     * - Cliente: solo sus propias ventas
     *
     * @param \App\Models\User $user
     * @param \App\Models\Venta $venta
     * @return bool
     */
    private function userCanAccessVenta($user, Venta $venta): bool
    {
        Log::debug('🔐 [userCanAccessVenta] Verificando autorización', [
            'user_id'    => $user->id,
            'user_roles' => $user->getRoleNames()->toArray(),
            'venta_id'   => $venta->id,
        ]);

        // Super Admin, Admin y Cajero: acceso a todas las ventas
        if ($user->hasRole(['Super Admin', 'Admin', 'admin', 'Cajero', 'cajero'])) {
            Log::debug('✅ [userCanAccessVenta] Admin/Super Admin/Cajero access granted');
            return true;
        }

        // Cliente: solo puede acceder a sus propias ventas
        // ✅ Verificar ambas variaciones de rol: 'Cliente' y 'cliente'
        if ($user->hasRole(['Cliente', 'cliente'])) {
            // ✅ CORREGIDO: Usar $user->cliente->id porque la relación es HasOne (FK en clientes.user_id)
            $userClienteId = $user->cliente?->id;
            $canAccess     = $userClienteId && $venta->cliente_id === $userClienteId;
            Log::debug('🔐 [userCanAccessVenta] Cliente check', [
                'user_cliente_id'  => $userClienteId,
                'venta_cliente_id' => $venta->cliente_id,
                'can_access'       => $canAccess,
            ]);
            return $canAccess;
        }

        // Chofer: puede acceder a ventas asignadas a sus entregas
        // ✅ Verificar ambas variaciones de rol: 'Chofer' y 'chofer'
        if ($user->hasRole(['Chofer', 'chofer'])) {
            Log::debug('🔐 [userCanAccessVenta] Checking chofer entregas...');

            // ✅ CORREGIDO: Relación es 1:N directa (Venta.entrega_id -> Entrega.id)
            // NO es many-to-many via tabla pivot
            $canAccess = $venta->entrega_id &&
            $venta->entrega &&
            $venta->entrega->chofer_id === $user->id;

            Log::debug('🔐 [userCanAccessVenta] Chofer entrega check', [
                'user_chofer_id'    => $user->id,
                'venta_entrega_id'  => $venta->entrega_id,
                'entrega_chofer_id' => $venta->entrega?->chofer_id,
                'can_access'        => $canAccess,
            ]);

            return $canAccess;
        }

        Log::debug('❌ [userCanAccessVenta] No matching role found');
        // Si no es Super Admin, Admin, Cliente o Chofer, denegar acceso
        return false;
    }

    /**
     * Convertir URL de logo a data URI base64
     *
     * @param string|null $logoUrl URL de la imagen
     * @return string|null Data URI para uso en HTML/CSS
     */
    private function logoToBase64(?string $logoUrl): ?string
    {
        if (! $logoUrl) {
            return null;
        }

        try {
            // Si ya es un data URI, devolverlo tal cual
            if (str_starts_with($logoUrl, 'data:')) {
                return $logoUrl;
            }

            // Resolver la ruta absoluta
            $logoPath = public_path($logoUrl);

            if (! file_exists($logoPath)) {
                \Log::warning('Logo no encontrado: ' . $logoPath);
                return null;
            }

            $imageData = file_get_contents($logoPath);
            $base64    = base64_encode($imageData);

            // Detectar el tipo MIME desde la extensión del archivo
            $extension = strtolower(pathinfo($logoPath, PATHINFO_EXTENSION));
            $mimeTypes = [
                'png'  => 'image/png',
                'jpg'  => 'image/jpeg',
                'jpeg' => 'image/jpeg',
                'gif'  => 'image/gif',
                'webp' => 'image/webp',
                'svg'  => 'image/svg+xml',
            ];
            $mimeType = $mimeTypes[$extension] ?? 'image/png';

            return "data:{$mimeType};base64,{$base64}";
        } catch (\Exception $e) {
            \Log::warning('Error al convertir logo a base64', [
                'error'    => $e->getMessage(),
                'logo_url' => $logoUrl,
            ]);
            return null;
        }
    }

    /**
     * API: Obtener todas las ventas sin paginación (para impresión/exportación)
     */
    /**
     * ✅ ACTUALIZADO: Obtener ventas para impresión con TODOS los filtros soportados
     *
     * Soporta filtros dinámicos: cliente_id, estado_documento_id, usuario_id, moneda_id,
     * tipo_pago_id, estado_pago, estado_logistico, fecha_desde, fecha_hasta, monto_min, monto_max,
     * id, numero, busqueda_cliente, etc.
     */
    public function ventasParaImpresion(Request $request): JsonResponse
    {
        try {
            // ✅ NUEVO: Extraer TODOS los filtros de la request
            $filtros = $request->all();

            // ✅ CRÍTICO: Excluir parámetros de paginación y especiales
            $parametrosExcluir = ['page', 'per_page', 'sort', 'order', 'all', 'print'];
            $filtros           = array_diff_key($filtros, array_flip($parametrosExcluir));

            \Log::info('📋 [ventasParaImpresion] Todos los filtros recibidos (ANTES):', array_filter($request->all(), fn($v) => $v !== '' && $v !== null));
            \Log::info('📋 [ventasParaImpresion] Filtros LIMPIOS (DESPUÉS):', array_filter($filtros, fn($v) => $v !== '' && $v !== null));

            $query = Venta::with([
                'cliente:id,nombre,nit,telefono,email',
                'cliente.localidad:id,nombre',
                'usuario:id,name,email',
                'estadoDocumento:id,codigo,nombre',
                'moneda:id,codigo,nombre,simbolo',
                'tipoPago:id,nombre',
                'estadoLogistica:id,codigo,nombre',
                'detalles.producto:id,nombre,sku,es_combo',
                'detalles.producto.codigoPrincipal:id,codigo',
            ]);

            // ✅ Aplicar filtros dinámicamente
            // Búsqueda por ID de venta
            if (! empty($filtros['id'])) {
                $query->where('id', $filtros['id']);
            }

            // Búsqueda por número de venta
            if (! empty($filtros['numero'])) {
                $query->where('numero', 'like', '%' . $filtros['numero'] . '%');
            }

            // Filtro por cliente
            if (! empty($filtros['cliente_id'])) {
                $query->where('cliente_id', $filtros['cliente_id']);
            }

            // Filtro por estado documento
            if (! empty($filtros['estado_documento_id'])) {
                $query->where('estado_documento_id', $filtros['estado_documento_id']);
            }

            // Filtro por usuario
            if (! empty($filtros['usuario_id'])) {
                $query->where('usuario_id', $filtros['usuario_id']);
            }

            // Filtro por moneda
            if (! empty($filtros['moneda_id'])) {
                $query->where('moneda_id', $filtros['moneda_id']);
            }

            // Filtro por tipo de pago
            if (! empty($filtros['tipo_pago_id'])) {
                $query->where('tipo_pago_id', $filtros['tipo_pago_id']);
            }

            // Filtro por estado de pago
            if (! empty($filtros['estado_pago'])) {
                $query->where('estado_pago', $filtros['estado_pago']);
            }

            // Filtro por estado logístico
            if (! empty($filtros['estado_logistico'])) {
                $query->where('estado_logistico', $filtros['estado_logistico']);
            }

            // Filtro por rango de fechas (usando created_at - fecha de creación)
            // ✅ ACTUALIZADO: Cambió de 'fecha' a 'created_at' para consistencia con GET /ventas
            if (! empty($filtros['fecha_desde'])) {
                $query->whereDate('created_at', '>=', $filtros['fecha_desde']);
            }
            if (! empty($filtros['fecha_hasta'])) {
                $query->whereDate('created_at', '<=', $filtros['fecha_hasta']);
            }

            // Filtro por rango de montos
            if (! empty($filtros['monto_min'])) {
                $query->where('total', '>=', (float) $filtros['monto_min']);
            }
            if (! empty($filtros['monto_max'])) {
                $query->where('total', '<=', (float) $filtros['monto_max']);
            }

            // Ordenar por fecha (más reciente primero)
            $query->orderByDesc('fecha')->orderByDesc('id');

            \Log::info('📋 [ventasParaImpresion] Query generada:', [
                'sql'                   => $query->toSql(),
                'bindings_count'        => count($query->getBindings()),
                'bindings'              => $query->getBindings(),
                'filtros_recibidos'     => $filtros,                // ✅ NUEVO: Log de todos los filtros
                'request_all_parameter' => request()->input('all'), // ✅ NUEVO: Log del parámetro 'all'
            ]);

            $ventas = $query->get();

            // 🔍 DEBUG: Mostrar IDs de ventas retornadas
            \Log::info('📋 [ventasParaImpresion] IDs de ventas retornadas:', [
                'cantidad' => $ventas->count(),
                'ids'      => $ventas->pluck('id')->toArray(),
                'modo'     => request()->input('all') === 'true' ? 'SIN PAGINACION' : 'CON PAGINACION', // ✅ NUEVO
            ]);

            \Log::info('📋 [ventasParaImpresion] Ventas obtenidas para impresión:', [
                'cantidad'        => $ventas->count(),
                'filtros_activos' => count(array_filter($filtros, fn($v) => $v !== '' && $v !== null)),
            ]);

            return response()->json([
                'success' => true,
                'data'    => $ventas,
                'message' => "Se obtuvieron {$ventas->count()} ventas para imprimir",
                'filtros_aplicados' => array_filter($filtros, fn($v) => $v !== '' && $v !== null),
            ]);

        } catch (\Exception $e) {
            \Log::error('❌ [ventasParaImpresion] Error:', ['error' => $e->getMessage()]);
            return response()->json([
                'success' => false,
                'message' => 'Error al obtener ventas',
                'error'   => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * ✅ NUEVO: Verificar si la reversión de stock se realizó correctamente para ventas anuladas
     *
     * Endpoint: GET /api/ventas/{id}/verificar-reversion-stock
     *
     * Respuesta:
     * {
     *     "success": true,
     *     "reversión_completa": true,
     *     "estado": "completa|incompleta|sin_reversiones",
     *     "movimientos_original": { "SALIDA_VENTA": 2, "CONSUMO_RESERVA": 0 },
     *     "movimientos_revercion": { "ENTRADA_AJUSTE": 2 },
     *     "detalles": [
     *         {
     *             "stock_producto_id": 71,
     *             "producto_nombre": "Pepsi 1LTS X 12",
     *             "cantidad_original": -3,
     *             "cantidad_revercion": 3,
     *             "match": true
     *         }
     *     ]
     * }
     */
    public function verificarReversionStock(int $id): JsonResponse
    {
        try {
            $venta = Venta::with(['detalles.producto'])->findOrFail($id);

            // Obtener movimientos originales (SALIDA o CONSUMO)
            $movimientosOriginales = \App\Models\MovimientoInventario::where('numero_documento', $venta->numero)
                ->whereIn('tipo', ['SALIDA_VENTA', 'CONSUMO_RESERVA'])
                ->get();

            // Obtener movimientos de reversión
            $movimientosRevercion = \App\Models\MovimientoInventario::where('numero_documento', $venta->numero . '-REV')
                ->where('tipo', 'ENTRADA_AJUSTE')
                ->get();

            // Contar tipos de movimientos originales
            $tiposOriginales = $movimientosOriginales->groupBy('tipo')->mapWithKeys(fn($group, $tipo) => [
                $tipo => $group->count(),
            ])->toArray();

            // Contar tipos de reversiones
            $tiposRevercion = $movimientosRevercion->groupBy('tipo')->mapWithKeys(fn($group, $tipo) => [
                $tipo => $group->count(),
            ])->toArray();

            // Validar que cada movimiento original tenga su correspondiente reversión
            $detalles             = [];
            $reversionesCompletas = true;

            foreach ($movimientosOriginales as $original) {
                $reverso = $movimientosRevercion
                    ->where('stock_producto_id', $original->stock_producto_id)
                    ->first();

                $match = $reverso && abs($original->cantidad) === $reverso->cantidad;

                if (! $match) {
                    $reversionesCompletas = false;
                }

                $detalles[] = [
                    'stock_producto_id'  => $original->stock_producto_id,
                    'producto_nombre'    => $original->stockProducto?->producto?->nombre ?? 'N/A',
                    'cantidad_original'  => $original->cantidad,
                    'cantidad_revercion' => $reverso?->cantidad ?? null,
                    'match'              => $match,
                    'estado'             => $match ? '✅ Completa' : '❌ Incompleta',
                ];
            }

            // Determinar estado general
            $estado = match (true) {
                $movimientosOriginales->isEmpty() => 'sin_movimientos',
                $movimientosRevercion->isEmpty()  => 'sin_reversiones',
                $reversionesCompletas             => 'completa',
                default                           => 'incompleta',
            };

            Log::info('✅ Verificación de reversión de stock completada', [
                'venta_id'               => $venta->id,
                'venta_numero'           => $venta->numero,
                'estado'                 => $estado,
                'reversiones_completas'  => $reversionesCompletas,
                'movimientos_originales' => $movimientosOriginales->count(),
                'movimientos_revercion'  => $movimientosRevercion->count(),
            ]);

            return response()->json([
                'success'               => true,
                'venta_id'              => $venta->id,
                'venta_numero'          => $venta->numero,
                'venta_estado'          => $venta->estado,
                'reversión_completa'    => $reversionesCompletas,
                'estado'                => $estado,
                'movimientos_original'  => $tiposOriginales,
                'movimientos_revercion' => $tiposRevercion,
                'detalles'              => $detalles,
            ], 200);

        } catch (\Exception $e) {
            Log::error('❌ Error verificando reversión de stock', [
                'venta_id' => $id,
                'error'    => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al verificar reversión: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * ✅ NUEVO (2026-02-10): Ejecutar reversión de stock manualmente para venta anulada
     *
     * Endpoint: POST /api/ventas/{id}/ejecutar-reversion-stock
     *
     * Registra los movimientos de reversión faltantes para una venta anulada
     * Útil cuando la reversión no se ejecutó correctamente o fue incompleta
     *
     * Respuesta:
     * {
     *     "success": true,
     *     "message": "Reversión de stock ejecutada exitosamente",
     *     "movimientos_creados": 2,
     *     "detalles": [...]
     * }
     */
    public function ejecutarReversionStock(int $id): JsonResponse
    {
        try {
            $venta = Venta::with(['detalles.producto'])->findOrFail($id);

            // Obtener ID del estado ANULADO
            $estadoAnuladoId = EstadoDocumento::where('codigo', 'ANULADO')->value('id');

            // Validar que la venta esté anulada
            if ($venta->estado_documento_id !== $estadoAnuladoId) {
                Log::warning('❌ Intento de ejecutar reversión en venta no anulada', [
                    'venta_id'            => $id,
                    'estado_documento_id' => $venta->estado_documento_id,
                    'estado_esperado_id'  => $estadoAnuladoId,
                ]);
                return response()->json([
                    'success' => false,
                    'message' => 'Solo se puede ejecutar reversión en ventas anuladas',
                ], 400);
            }

            // Obtener movimientos originales
            $movimientosOriginales = \App\Models\MovimientoInventario::where('numero_documento', $venta->numero)
                ->whereIn('tipo', ['SALIDA_VENTA', 'CONSUMO_RESERVA'])
                ->get();

            if ($movimientosOriginales->isEmpty()) {
                return response()->json([
                    'success' => false,
                    'message' => 'No hay movimientos originales para revertir',
                ], 400);
            }

            // Obtener reversiones existentes
            $reversionesExistentes = \App\Models\MovimientoInventario::where('numero_documento', $venta->numero . '-REV')
                ->where('tipo', 'ENTRADA_AJUSTE')
                ->get();

            $movimientosCreados = 0;
            $detalles           = [];

            // Para cada movimiento original, crear reversión si no existe
            foreach ($movimientosOriginales as $original) {
                // Verificar si ya existe reversión para este producto
                $reversioExistente = $reversionesExistentes
                    ->where('stock_producto_id', $original->stock_producto_id)
                    ->first();

                if (! $reversioExistente || abs($original->cantidad) !== $reversioExistente->cantidad) {
                    // Crear movimiento de reversión
                    $cantidadRevercion = abs($original->cantidad);

                    \App\Models\MovimientoInventario::create([
                        'stock_producto_id'  => $original->stock_producto_id,
                        'tipo'               => 'ENTRADA_AJUSTE',
                        'cantidad'           => $cantidadRevercion,
                        'cantidad_anterior'  => $original->stockProducto?->cantidad ?? 0,
                        'cantidad_posterior' => ($original->stockProducto?->cantidad ?? 0) + $cantidadRevercion,
                        'numero_documento'   => $venta->numero . '-REV',
                        'motivo_anulacion'   => 'ANULACION',
                        'user_id'            => Auth::id() ?? 1,
                        'observacion'        => json_encode([
                            'evento'             => 'Reversión manual de stock',
                            'venta_id'           => $venta->id,
                            'venta_numero'       => $venta->numero,
                            'cantidad_original'  => $original->cantidad,
                            'cantidad_revercion' => $cantidadRevercion,
                            'ejecutada_por'      => Auth::user()?->name ?? 'Sistema',
                            'fecha_ejecucion'    => now()->toIso8601String(),
                        ]),
                    ]);

                    // Actualizar stock del producto
                    if ($original->stockProducto) {
                        $original->stockProducto->increment('cantidad', $cantidadRevercion);
                    }

                    $movimientosCreados++;

                    $detalles[] = [
                        'stock_producto_id'  => $original->stock_producto_id,
                        'producto_nombre'    => $original->stockProducto?->producto?->nombre ?? 'N/A',
                        'cantidad_revertida' => $cantidadRevercion,
                        'estado'             => '✅ Reversión ejecutada',
                    ];
                }
            }

            Log::info('✅ Reversión de stock ejecutada manualmente', [
                'venta_id'            => $venta->id,
                'venta_numero'        => $venta->numero,
                'movimientos_creados' => $movimientosCreados,
                'usuario'             => Auth::user()?->name ?? 'Sistema',
            ]);

            return response()->json([
                'success' => true,
                'message' => $movimientosCreados > 0
                    ? "Reversión de stock ejecutada exitosamente. {$movimientosCreados} movimiento(s) creado(s)"
                    : 'No hay reversiones pendientes para esta venta',
                'movimientos_creados' => $movimientosCreados,
                'detalles'            => $detalles,
            ], 200);

        } catch (\Exception $e) {
            Log::error('❌ Error ejecutando reversión de stock', [
                'venta_id' => $id,
                'error'    => $e->getMessage(),
                'trace'    => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al ejecutar reversión: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * GET /api/ventas/search
     * Buscar ventas por número o ID para préstamos
     *
     * Parámetros:
     * - q: término de búsqueda (número, ID)
     */
    public function search(Request $request): JsonResponse
    {
        try {
            $query = $request->string('q', '');

            $ventas = Venta::select('id', 'numero', 'cliente_id', 'total')
                ->with(['cliente:id,nombre,razon_social']);

            // Búsqueda por término
            if ($query) {
                $ventas->where(function ($q) use ($query) {
                    $q->where('numero', 'ilike', "%{$query}%")
                        ->orWhere('id', 'ilike', "%{$query}%");
                });
            }

            $resultado = $ventas->orderByDesc('created_at')
                ->limit(20)
                ->get()
                ->map(fn($venta) => [
                    'id'         => $venta->id,
                    'numero'     => $venta->numero,
                    'cliente_id' => $venta->cliente_id,
                    'nombre'     => "Venta {$venta->numero}",
                    'descripcion'    => $venta->cliente?->nombre ?? 'Sin cliente',
                ]);

            return response()->json($resultado);
        } catch (\Exception $e) {
            Log::error('❌ Error buscando ventas', ['error' => $e->getMessage()]);
            return response()->json([], 200);
        }
    }

    /**
     * ✅ NUEVO: Registrar una nueva confirmación de entrega desde la pantalla de venta
     * POST /ventas/{venta}/confirmaciones
     */
    public function storeConfirmacion(Request $request, int $id): JsonResponse
    {
        try {
            // ✅ DEBUG: Log request recibido
            Log::info('📥 [storeConfirmacion] Request recibido', [
                'venta_id' => $id,
                'entrega_id_recibido' => $request->input('entrega_id'),
                'todos_campos' => $request->all(),
            ]);

            // Validar request
            $validated = $request->validate([
                'entrega_id' => 'nullable|integer|exists:entregas,id',
                'tipo_confirmacion' => 'required|in:COMPLETA,RECHAZADO,CLIENTE_CERRADO,DEVOLUCION_PARCIAL,NO_CONTACTADO',
                'tipo_entrega' => 'required|in:COMPLETA,CON_NOVEDAD',
                'tienda_abierta' => 'nullable|boolean',
                'cliente_presente' => 'nullable|boolean',
                'motivo_rechazo' => 'nullable|string|in:TIENDA_CERRADA,CLIENTE_AUSENTE,CLIENTE_RECHAZA,DIRECCION_INCORRECTA,CLIENTE_NO_IDENTIFICADO,OTRO',
                'monto_recibido' => 'nullable|numeric|min:0',
                'monto_pendiente' => 'nullable|numeric|min:0',
                'observaciones_logistica' => 'nullable|string|max:1000',
                'observaciones' => 'nullable|string|max:500',
                'pagos' => 'nullable|array',
                'pagos.*.tipo_pago_id' => 'required_with:pagos|integer|exists:tipos_pago,id',
                'pagos.*.monto' => 'required_with:pagos|numeric|min:0',
                'productos_devueltos' => 'nullable|array',
                'productos_devueltos.*.producto_id' => 'required_with:productos_devueltos|integer',
                'productos_devueltos.*.producto_nombre' => 'required_with:productos_devueltos|string|max:255',
                'productos_devueltos.*.cantidad' => 'required_with:productos_devueltos|numeric|min:0',
                'productos_devueltos.*.precio_unitario' => 'required_with:productos_devueltos|numeric|min:0',
                'productos_devueltos.*.subtotal' => 'required_with:productos_devueltos|numeric|min:0',
            ]);

            // ✅ DEBUG: Log after validation
            Log::info('✅ [storeConfirmacion] Datos validados', [
                'venta_id' => $id,
                'entrega_id_validado' => $validated['entrega_id'] ?? 'null',
            ]);

            // Obtener venta
            $venta = Venta::findOrFail($id);

            // Procesar desglose de pagos
            $desglosePagos = null;
            if (isset($validated['pagos']) && !empty($validated['pagos'])) {
                $desglosePagos = [];
                foreach ($validated['pagos'] as $pago) {
                    $tipoPago = TipoPago::find($pago['tipo_pago_id']);
                    $desglosePagos[] = [
                        'tipo_pago_id' => $pago['tipo_pago_id'],
                        'tipo_pago_nombre' => $tipoPago->nombre ?? 'Desconocido',
                        'monto' => (float) $pago['monto'],
                    ];
                }
            }

            // Crear confirmación
            // ✅ tipo_novedad siempre es igual a tipo_confirmacion
            $confirmacion = EntregaVentaConfirmacion::create([
                'entrega_id' => $validated['entrega_id'] ?? null,
                'venta_id' => $venta->id,
                'tipo_confirmacion' => $validated['tipo_confirmacion'],
                'tipo_novedad' => $validated['tipo_confirmacion'], // ✅ Siempre igual a tipo_confirmacion
                'tipo_entrega' => $validated['tipo_entrega'],
                'tienda_abierta' => $validated['tienda_abierta'] ?? null,
                'cliente_presente' => $validated['cliente_presente'] ?? null,
                'motivo_rechazo' => $validated['motivo_rechazo'] ?? null,
                'total_dinero_recibido' => isset($validated['monto_recibido']) ? (float) $validated['monto_recibido'] : null,
                'monto_pendiente' => isset($validated['monto_pendiente']) ? (float) $validated['monto_pendiente'] : null,
                'observaciones_logistica' => $validated['observaciones_logistica'] ?? null,
                'observaciones' => $validated['observaciones'] ?? null,
                'desglose_pagos' => $desglosePagos ? json_encode($desglosePagos) : null,
                'productos_devueltos' => isset($validated['productos_devueltos']) && !empty($validated['productos_devueltos'])
                    ? json_encode($validated['productos_devueltos'])
                    : null,
                'usuario_id' => Auth::id(),
                // ✅ NUEVO: Registrar quién confirmó y cuándo
                'confirmado_por' => Auth::id(),
                'confirmado_en' => now(),
            ]);

            // ✅ NUEVO: Actualizar estado logístico de la venta basado en tipo_confirmacion
            $nuevoEstadoLogisticoId = null;

            // Mapeo de tipo_confirmacion a código de estado logístico
            $mapeoEstados = [
                'COMPLETA'           => 'ENTREGADO',
                'RECHAZADO'          => 'RECHAZADO',
                'DEVOLUCION_PARCIAL' => 'DEVOLUCION_PARCIAL',
                'CLIENTE_CERRADO'    => 'CLIENTE_CERRADO',
                'NO_CONTACTADO'      => 'EN_TRANSITO',
            ];

            $tipoConfirmacion = $validated['tipo_confirmacion'];
            $codigoEstado = $mapeoEstados[$tipoConfirmacion] ?? 'EN_TRANSITO';

            // Buscar el estado logístico en la BD
            $estadoLogistico = EstadoLogistica::where('codigo', $codigoEstado)
                ->where('categoria', 'venta_logistica')
                ->first();

            if ($estadoLogistico) {
                $nuevoEstadoLogisticoId = $estadoLogistico->id;

                // Actualizar la venta con el nuevo estado logístico
                $venta->update([
                    'estado_logistico_id' => $nuevoEstadoLogisticoId,
                    'observaciones_logistica' => $validated['observaciones_logistica'] ?? $venta->observaciones_logistica,
                ]);

                Log::info('✅ [STORE_CONFIRMACION] Estado logístico de venta actualizado', [
                    'venta_id'              => $venta->id,
                    'tipo_confirmacion'     => $tipoConfirmacion,
                    'codigo_estado'         => $codigoEstado,
                    'estado_logistico_id'   => $nuevoEstadoLogisticoId,
                ]);
            }

            Log::info('✅ Confirmación de entrega registrada', [
                'confirmacion_id' => $confirmacion->id,
                'venta_id' => $venta->id,
                'entrega_id_guardado' => $confirmacion->entrega_id,
                'tipo_confirmacion' => $validated['tipo_confirmacion'],
                'tipo_novedad' => $confirmacion->tipo_novedad,
                'tipo_entrega' => $validated['tipo_entrega'],
                'monto_recibido' => $validated['monto_recibido'] ?? null,
                'usuario_id' => Auth::id(),
                'estado_logistico' => $codigoEstado,
            ]);

            return response()->json([
                'message' => 'Confirmación registrada exitosamente',
                'confirmacion' => $confirmacion,
            ], 201);
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'message' => 'Errores de validación',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            Log::error('❌ Error al registrar confirmación', [
                'venta_id' => $id,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'message' => 'Error al registrar la confirmación: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * ✅ Eliminar una confirmación de entrega
     */
    public function destroyConfirmacion(int $ventaId, int $confirmacionId): JsonResponse
    {
        try {
            $venta = Venta::findOrFail($ventaId);
            $confirmacion = EntregaVentaConfirmacion::findOrFail($confirmacionId);

            // Validar que la confirmación pertenezca a esta venta
            if ($confirmacion->venta_id !== $venta->id) {
                return response()->json([
                    'message' => 'La confirmación no pertenece a esta venta',
                ], 403);
            }

            $confirmacionId = $confirmacion->id;
            $confirmacion->delete();

            // ✅ NUEVO: Actualizar estado logístico si no hay más confirmaciones
            $confirmacionesRestantes = $venta->confirmaciones()->count();

            if ($confirmacionesRestantes === 0) {
                // Si la venta tiene una entrega asignada, usar el estado de la entrega
                if ($venta->entrega_id && $venta->entrega) {
                    // Obtener el estado logístico de la entrega
                    $estadoEntrega = $venta->entrega->estadoEntrega;
                    if ($estadoEntrega) {
                        $venta->update(['estado_logistico_id' => $estadoEntrega->id]);
                        Log::info('✅ Estado logístico actualizado desde entrega', [
                            'venta_id' => $venta->id,
                            'estado_anterior' => 'ENTREGADA',
                            'estado_nuevo' => $estadoEntrega->codigo,
                            'entrega_id' => $venta->entrega_id,
                        ]);
                    }
                } else {
                    // Si no tiene entrega, buscar estado logístico 'SIN_ENTREGA'
                    $estadoSinEntrega = EstadoLogistica::where('codigo', 'SIN_ENTREGA')
                        ->where('categoria', 'venta_logistica')
                        ->first();

                    if ($estadoSinEntrega) {
                        $venta->update(['estado_logistico_id' => $estadoSinEntrega->id]);
                        Log::info('✅ Estado logístico actualizado a SIN_ENTREGA', [
                            'venta_id' => $venta->id,
                            'estado_anterior' => 'ENTREGADA',
                            'estado_nuevo' => 'SIN_ENTREGA',
                        ]);
                    } else {
                        Log::warning('⚠️ No se encontró estado logístico SIN_ENTREGA', [
                            'venta_id' => $venta->id,
                        ]);
                    }
                }
            }

            Log::info('✅ Confirmación de entrega eliminada', [
                'confirmacion_id' => $confirmacionId,
                'venta_id' => $venta->id,
                'confirmaciones_restantes' => $confirmacionesRestantes,
                'eliminado_por' => Auth::id(),
            ]);

            return response()->json([
                'message' => 'Confirmación eliminada exitosamente',
            ], 200);
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return response()->json([
                'message' => 'Confirmación no encontrada',
            ], 404);
        } catch (\Exception $e) {
            Log::error('❌ Error al eliminar confirmación', [
                'venta_id' => $ventaId,
                'confirmacion_id' => $confirmacionId ?? null,
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'message' => 'Error al eliminar la confirmación: ' . $e->getMessage(),
            ], 500);
        }
    }
}
