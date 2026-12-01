<?php
namespace App\Services\Venta;

use App\DTOs\Venta\CrearVentaDTO;
use App\DTOs\Venta\VentaResponseDTO;
use App\Exceptions\Stock\StockInsuficientException;
use App\Exceptions\Venta\EstadoInvalidoException;
use App\Models\EstadoDocumento;
use App\Models\Venta;
use App\Services\Stock\StockService;
use App\Services\ProductoComponenteService;
use App\Services\Traits\LogsOperations;
use App\Services\Traits\ManagesTransactions;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Pagination\Paginator;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
/**
 * VentaService - Lógica de negocio para Ventas
 *
 * RESPONSABILIDADES:
 * ✓ Crear ventas
 * ✓ Aprobar/rechazar ventas
 * ✓ Cambiar estado de ventas
 * ✓ Consultar ventas
 * ✓ Coordinar con Stock y Contabilidad
 *
 * NO RESPONSABILIDADES:
 * ✗ HTTP/Controllers (eso es del Controller)
 * ✗ Formateo de respuesta (eso es del Controller)
 * ✗ Validación de Request (eso es de Form Request)
 * ✗ Transacciones (las maneja, pero no crea)
 */
class VentaService
{
    use ManagesTransactions, LogsOperations;

    public function __construct(
        private StockService $stockService,
        private ContabilidadService $contabilidadService,
        private VentaDistribucionService $ventaDistribucionService,
        private ProductoComponenteService $componenteService, // ✅ NUEVO (2026-08-22)
    ) {}

    /**
     * Crear una venta
     *
     * FLUJO:
     * 1. Validar datos
     * 2. Validar stock disponible
     * 3. Crear Venta en DB (transacción)
     * 4. Crear DetalleVenta
     * 5. Consumir stock
     * 6. Crear asientos contables
     * 7. Emitir evento VentaCreada
     * 8. Retornar DTO
     *
     * @throws StockInsuficientException
     * @throws \InvalidArgumentException
     */
    public function crear(CrearVentaDTO $dto, ?int $cajaId = null): VentaResponseDTO
    {
        Log::info('🔄 [VentaService::crear] Iniciando creación de venta', [
            'cliente_id'                          => $dto->cliente_id,
            'cantidad_detalles'                   => count($dto->detalles),
            'total'                               => $dto->total,
            'almacen_id'                          => $dto->almacen_id,
            'estado_documento_id_recibido_en_dto' => $dto->estado_documento_id,
            'proforma_id'                         => $dto->proforma_id,
            'timestamp'                           => now()->toIso8601String(),
        ]);

        // 1. Validar datos
        Log::debug('✓ [VentaService::crear] Validando detalles DTO');
        $dto->validarDetalles();

        // 2. Validar stock ANTES de la transacción
        // ✅ CORREGIDO (2026-07-24): CRÉDITO debe validar stock como cualquier venta
        // Solo FARMACIAS pueden vender sin stock disponible
        $esFarmacia = (bool) auth()->user()?->empresa?->es_farmacia;

        // COMBO: expandir antes de validar y decrementar stock.
        // $dto->detalles se preserva sin cambios para DetalleVenta.
        $detallesParaStock = $this->stockService->expandirCombos($dto->detalles);

        // Servicios (es_servicio, ej. comisión de transferencias) no manejan stock: se quitan de la validación y del consumo
        $idsServicio = collect($detallesParaStock)
            ->map(fn ($d) => (int) ($d['producto_id'] ?? $d['id'] ?? 0))
            ->filter()
            ->unique()
            ->values()
            ->all();
        $idsServicio = \App\Models\Producto::whereIn('id', $idsServicio)->where('es_servicio', true)->pluck('id')->all();
        if (! empty($idsServicio)) {
            $detallesParaStock = array_values(array_filter(
                $detallesParaStock,
                fn ($d) => ! in_array((int) ($d['producto_id'] ?? $d['id'] ?? 0), $idsServicio, true)
            ));
        }

        Log::info('🔄 [VentaService::crear] Validando stock disponible con VentaDistribucionService', [
            'detalles_count' => count($dto->detalles),
            'politica_pago'  => $dto->politica_pago,
            'almacen_id'     => auth()->user()?->empresa?->almacen_id ?? 1,
            'es_farmacia'    => $esFarmacia,
        ]);

        // ✅ NUEVO (2026-02-11): Usar VentaDistribucionService para validar
        // ✅ CORREGIDO (2026-07-24): SIEMPRE validar stock (CRÉDITO no es excepción)
        // Solo permitir venta sin stock si es FARMACIA
        $validacionStock = $this->ventaDistribucionService->validarDisponible(
            $detallesParaStock,
            $esFarmacia
        );

        if (! $validacionStock['valido']) {
            Log::warning('❌ [VentaService::crear] Stock insuficiente', [
                'detalles' => $validacionStock['detalles'],
                'politica_pago' => $dto->politica_pago,
            ]);
            throw StockInsuficientException::create($validacionStock['detalles']);
        }

        Log::info('✅ [VentaService::crear] Stock validado exitosamente', [
            'politica_pago' => $dto->politica_pago,
            'es_farmacia' => $esFarmacia,
        ]);

        // 3. Crear dentro de transacción
        // ✅ CORREGIDO (2026-07-24): CRÉDITO ahora valida stock como cualquier venta
        $venta = $this->transaction(function () use ($dto, $cajaId, $detallesParaStock, $esFarmacia) {
            Log::debug('🔄 [VentaService::crear] Iniciando transacción', [
                'proforma_id' => $dto->proforma_id,
            ]);

            // ✅ NUEVO: Usar estado_documento_id del DTO si viene especificado
            // De lo contrario, usar el estado inicial (PENDIENTE)
            if ($dto->estado_documento_id) {
                $estadoDocumentoId = $dto->estado_documento_id;
                Log::info('📋 [VentaService::crear] Usando estado_documento_id del DTO', [
                    'estado_documento_id' => $estadoDocumentoId,
                ]);
            } else {
                $estadoDocumentoId = EstadoDocumento::obtenerEstadoInicial();
                Log::info('📋 [VentaService::crear] Usando estado inicial por defecto', [
                    'estado_documento_id' => $estadoDocumentoId,
                ]);
            }

            // Obtener moneda por defecto (BOB - Bolivianos)
            $monedaDefecto = \App\Models\Moneda::where('codigo', 'BOB')->first() ??
            \App\Models\Moneda::first();

            // ✅ CORREGIDO (2026-05-04): Asignar estado_logistico_id = SIN_ENTREGA si no viene especificado
            // Esto permite que la venta aparezca inmediatamente en searchVentas para crear entregas
            $estadoLogisticoId = $dto->estado_logistico_id;
            if (!$estadoLogisticoId) {
                $estadoSinEntrega = \App\Models\EstadoLogistica::where('codigo', 'SIN_ENTREGA')
                    ->where('categoria', 'venta_logistica')
                    ->first();
                $estadoLogisticoId = $estadoSinEntrega?->id;
                Log::info('📦 [VentaService::crear] Estado logístico asignado a SIN_ENTREGA (por defecto)', [
                    'estado_id' => $estadoLogisticoId,
                    'codigo'    => 'SIN_ENTREGA',
                    'razon'     => 'Permite que la venta aparezca en searchVentas para crear entregas',
                ]);
            }

                                       // ✅ MODIFICADO (2026-02-10): Estado pago siempre PENDIENTE para ventas nuevas
            // Las ventas se crean siempre sin pago (estado_pago = PENDIENTE)
            // El pago se registra después en movimientos_caja
            $estadoPago = 'PENDIENTE';
            Log::info('💰 [VentaService::crear] Estado pago: PENDIENTE (nuevas ventas siempre sin pago)', [
                'politica_pago' => $dto->politica_pago,
                'nota'          => 'El pago se registra después en movimientos_caja, no al crear',
            ]);

            // ✅ NUEVO (2026-03-02): Si tipo_pago NO es CRÉDITO y monto_pagado_inicial es 0
            // Automáticamente asignar monto_pagado = total
            // PERO: Si hay pagos_parciales, NO auto-asignar (será calculado desde los pagos)
            $montoPagado = $dto->monto_pagado_inicial ?? 0;
            $tipoPagoId = $dto->tipo_pago_id;

            // ✅ NUEVO (2026-03-09): Si hay pagos parciales, NO auto-asignar monto_pagado
            // Los movimientos se crearán desde los pagos parciales únicamente
            $tienePagesParciales = !empty($dto->pagos);

            if (!$tienePagesParciales && $tipoPagoId && $montoPagado <= 0) {
                $tipoPago = \App\Models\TipoPago::find($tipoPagoId);

                // ✅ CORREGIDO (2026-03-02): Si NO es CRÉDITO, auto-asignar total
                // Esto cubre: EFECTIVO, TRANSFERENCIA/QR, TARJETA, etc.
                if ($tipoPago && strtoupper($tipoPago->codigo) !== 'CREDITO') {
                    $montoPagado = $dto->total;
                    Log::info('💳 [VentaService::crear] Tipo pago NO-CRÉDITO sin monto → Auto-asignar total', [
                        'total'        => $dto->total,
                        'monto_pagado' => $montoPagado,
                        'tipo_pago_codigo' => $tipoPago->codigo,
                        'tipo_pago_nombre' => $tipoPago->nombre,
                        'nota' => 'Auto-asignado porque NO es CRÉDITO'
                    ]);
                }
            } else if ($tienePagesParciales) {
                Log::info('💳 [VentaService::crear] Hay pagos parciales → NO auto-asignar monto_pagado', [
                    'cantidad_pagos' => count($dto->pagos),
                    'nota' => 'Los movimientos se registrarán desde los pagos parciales'
                ]);
            }

            // 3.1 Crear Venta
            Log::debug('📝 [VentaService::crear] Creando registro de Venta en BD', [
                'cliente_id'          => $dto->cliente_id,
                'total'               => $dto->total,
                'monto_pagado'        => $montoPagado,
                'estado_documento_id' => $estadoDocumentoId,
            ]);

            $venta = Venta::create([
                'numero'                     => '0',  // ✅ TEMP: Se asignará al ID después de crear
                'cliente_id'                 => $dto->cliente_id,
                'usuario_id'                 => $dto->usuario_id ?? Auth::id(),
                'empresa_id'                 => Auth::user()?->empresa_id,  // ✅ MULTI-TENANCY: Empresa del usuario autenticado
                'preventista_id'             => $dto->preventista_id, // ✅ NUEVO (2026-03-01): Preventista responsable
                'fecha'                      => $dto->fecha,
                'subtotal'                   => $dto->subtotal,
                'descuento'                  => $dto->descuento,  // ✅ NUEVO: Registrar descuento del frontend
                'impuesto'                   => $dto->impuesto,
                'total'                      => $dto->total,
                'transferencia_monto'        => $dto->transferencia_monto > 0 ? $dto->transferencia_monto : null,
                'transferencia_tipo'         => $dto->transferencia_monto > 0 ? $dto->transferencia_tipo : null,
                'peso_total_estimado'        => $dto->peso_total_estimado ?? 0, // ✅ NUEVO: Peso total calculado
                'estado_documento_id'        => $estadoDocumentoId,
                'moneda_id'                  => $monedaDefecto?->id ?? 1,
                'observaciones'              => $dto->observaciones,
                'almacen_id'                 => $dto->almacen_id,
                'proforma_id'                => $dto->proforma_id, // ✅ CORREGIDO (2026-02-10): direccion_cliente_id solo se requiere si requiere_envio=true
                'direccion_cliente_id'       => ($dto->requiere_envio && $dto->direccion_cliente_id) ? $dto->direccion_cliente_id : null,
                // Campos de logística
                'requiere_envio'             => $dto->requiere_envio,
                'canal_origen'               => $dto->canal_origen ?? 'WEB',
                'estado_logistico_id'        => $estadoLogisticoId,  // ✅ MODIFICADO (2026-02-10): Usa variable calculada (SIN_ENTREGA por defecto)
                // Campos de política de pago
                'tipo_pago_id'               => $dto->tipo_pago_id,  // ✅ NUEVO: Tipo de pago seleccionado
                'politica_pago'              => $dto->politica_pago ?? 'CONTRA_ENTREGA',
                'estado_pago'                => $estadoPago,                                             // ✅ Dinámico según pago inicial
                'monto_pagado'               => $montoPagado,  // ✅ CORREGIDO (2026-03-02): Usa monto calculado (total si CONTADO sin pago)
                'monto_pendiente'            => max(0, ($dto->subtotal - ($dto->descuento ?? 0)) - $montoPagado), // Campos de SLA y compromisos de entrega
                'fecha_entrega_comprometida' => $dto->fecha_entrega_comprometida,
                'hora_entrega_comprometida'  => $dto->hora_entrega_comprometida,
                'ventana_entrega_ini'        => $dto->ventana_entrega_ini,
                'ventana_entrega_fin'        => $dto->ventana_entrega_fin,
                'idempotency_key'            => $dto->idempotency_key,
                'caja_id'                    => $cajaId, // ✅ NUEVO: Caja donde se registró la venta
                'entrega_id'                 => $dto->entrega_id, // ✅ NUEVO (2026-03-03): Entrega asignada (opcional)
            ]);

            // ✅ NUEVO: Asignar número de venta con formato VEN + FECHA + ID
            $numeroVenta = 'VEN' . now()->format('Ymd') . '-' . str_pad($venta->id, 4, '0', STR_PAD_LEFT);
            $venta->update(['numero' => $numeroVenta]);

            // Servicio de transferencias: efectivo que entra o sale de caja (dentro de la misma transacción)
            if ($dto->transferencia_monto > 0) {
                $this->registrarMovimientoTransferencia($venta, $cajaId, (float) $dto->transferencia_monto, (string) $dto->transferencia_tipo);
            }
            Log::info('✅ [VentaService::crear] Número de venta asignado con ID', [
                'venta_id'     => $venta->id,
                'venta_numero' => $numeroVenta,
            ]);

            // ✅ NOTA: cajaId ya está guardado en $venta->caja_id desde la creación (línea 221)
            // No necesitamos setAttribute(_caja_id) porque update() lo intenta persistir a BD

            // ✅ REFACTORIZADO (2026-04-30): NO crear MovimientoCaja aquí para pagos desglosados
            // Los pagos parciales se registran SOLO en detalles_pago_venta
            // UN SOLO MovimientoCaja se crea con el tipo_pago_id y monto total de la venta
            // Los detalles de pagos se manejan completamente en detalles_pago_venta

            if (!empty($dto->pagos)) {
                Log::info('💳 [VentaService::crear] Pagos desglosados recibi dos (se registran en detalles_pago_venta)', [
                    'venta_id' => $venta->id,
                    'cantidad_pagos' => count($dto->pagos),
                    'total_venta' => $venta->total,
                    'nota' => 'Los detalles se registran en VentaController mediante PagoVentaService',
                ]);

                // Calcular total pagado para validación
                $totalPagosRegistrados = array_sum(array_column($dto->pagos, 'monto'));

                if ($totalPagosRegistrados > 0) {
                    $venta->update([
                        'monto_pagado' => $totalPagosRegistrados,
                        'monto_pendiente' => max(0, $venta->total - $totalPagosRegistrados),
                    ]);

                    Log::info('✅ [VentaService::crear] Montos actualizados (pagos se registran en detalles_pago_venta)', [
                        'venta_id' => $venta->id,
                        'monto_pagado' => $totalPagosRegistrados,
                        'monto_pendiente' => max(0, $venta->total - $totalPagosRegistrados),
                        'cantidad_pagos_desglosados' => count($dto->pagos),
                    ]);
                }
            }

            // 3.2 Crear detalles
            Log::debug('📦 [VentaService::crear] Creando detalles de venta');
            $detallesCreados = [];  // ✅ NUEVO: Guardar detalles creados con sus IDs

            foreach ($dto->detalles as $detalle) {
                // ✅ MODIFICADO: Respetar el precio_unitario enviado desde el frontend
                // El descuento también se considera al calcular el subtotal
                $cantidad = $detalle['cantidad'] ?? 0;
                $precio = $detalle['precio_unitario'] ?? 0;
                $descuento = $detalle['descuento'] ?? 0;

                // ✅ NUEVO (2026-08-22): Procesar componentes/adicionales
                $componentesProcesados = [];
                $costoAdicional = 0;
                if (isset($detalle['componentes']) && is_array($detalle['componentes'])) {
                    $componentesProcesados = $this->componenteService->procesarComponentes(
                        $detalle['componentes'],
                        $detalle['producto_id'],
                        $cantidad
                    );
                    $costoAdicional = $this->componenteService->calcularCostoAdicional($componentesProcesados);

                    Log::info("💰 Costo adicional calculado por componentes", [
                        'producto_id' => $detalle['producto_id'],
                        'cantidad_componentes' => count($componentesProcesados),
                        'costo_adicional' => $costoAdicional,
                    ]);
                }

                $subtotal = ($cantidad * $precio) - $descuento + $costoAdicional;

                // ✅ NUEVO: Preparar combo_items_seleccionados si existen
                $comboItemsSeleccionados = null;
                if (isset($detalle['combo_items_seleccionados']) && is_array($detalle['combo_items_seleccionados'])) {
                    // ✅ DEBUG: Ver qué llega del frontend
                    Log::debug('📦 [VentaService::crear] combo_items_seleccionados recibidos del frontend', [
                        'producto_id' => $detalle['producto_id'],
                        'items_recibidos' => $detalle['combo_items_seleccionados'],
                    ]);

                    // Filtrar solo items que están incluidos (incluido = true)
                    $comboItemsSeleccionados = array_filter($detalle['combo_items_seleccionados'], function($item) {
                        return ($item['incluido'] ?? false) === true;
                    });
                    // Reindexar array después de filter
                    $comboItemsSeleccionados = array_values($comboItemsSeleccionados);

                    Log::debug('📦 [VentaService::crear] Items del combo seleccionados', [
                        'producto_id' => $detalle['producto_id'],
                        'cantidad_items_seleccionados' => count($comboItemsSeleccionados),
                        'total_items' => count($detalle['combo_items_seleccionados']),
                        'items_después_filtro' => $comboItemsSeleccionados,
                    ]);
                }

                $detalleVenta = \App\Models\DetalleVenta::create([
                    'venta_id'           => $venta->id,
                    'producto_id'        => $detalle['producto_id'],
                    'cantidad'           => $cantidad,
                    'precio_unitario'    => $precio,
                    'descuento'          => $descuento,
                    'subtotal'           => $subtotal,
                    'tipo_precio_id'     => $detalle['tipo_precio_id'] ?? null,    // ✅ NUEVO: Tipo de precio seleccionado
                    'tipo_precio_nombre' => $detalle['tipo_precio_nombre'] ?? null, // ✅ NUEVO: Nombre del tipo de precio
                    'unidad_medida_id'   => $detalle['unidad_venta_id'] ?? null,   // ✅ CORREGIDO (2026-09-07): Guardar unidad de venta en detalles
                    'almacen_id'         => $detalle['almacen_id'] ?? null,        // Almacén de la línea (ej. REFRIGERADOR para FRIO)
                    'combo_items_seleccionados' => $comboItemsSeleccionados ? array_map(function($item) {
                        return [
                            'combo_item_id' => $item['combo_item_id'] ?? null,
                            'producto_id' => $item['producto_id'] ?? null,
                            'cantidad' => $item['cantidad'] ?? 0, // ✅ NUEVO (2026-03-28): Incluir cantidad para impresión
                            'precio_unitario' => $item['precio_unitario'] ?? 0, // ✅ NUEVO (2026-06-02): Incluir precio para mostrar en detalles
                            'incluido' => $item['incluido'] ?? false,
                        ];
                    }, $comboItemsSeleccionados) : null, // ✅ NUEVO: Items del combo seleccionados
                    'componentes_seleccionados' => !empty($componentesProcesados) ? $componentesProcesados : null, // ✅ NUEVO (2026-08-22): Componentes/adicionales
                ]);

                // ✅ NUEVO (2026-07-24): Guardar detalle con su ID para pasar a consumirStock
                // Clave producto|almacén: un mismo producto puede ir en dos líneas (ej. 2 fríos y 1 natural)
                $detallesCreados[$detalle['producto_id'] . '|' . ($detalle['almacen_id'] ?? '')] = $detalleVenta->id;
            }
            Log::info('✅ [VentaService::crear] Detalles de venta creados', [
                'venta_id'          => $venta->id,
                'cantidad_detalles' => count($dto->detalles),
            ]);

            // ✅ NUEVO: Recalcular peso_total_estimado considerando combos
            // Si el DTO no vino con peso o vino con 0, calcular desde detalles
            if (($dto->peso_total_estimado ?? 0) <= 0) {
                $pesoTotalCalculado = 0;
                $detallesGuardados = $venta->detalles()->get();

                foreach ($detallesGuardados as $detalle) {
                    // Si el detalle tiene combo_items_seleccionados, calcular peso desde los items del combo
                    if (!empty($detalle->combo_items_seleccionados) && is_array($detalle->combo_items_seleccionados)) {
                        $pesoCombo = 0;
                        foreach ($detalle->combo_items_seleccionados as $comboItem) {
                            if (isset($comboItem['producto_id'])) {
                                $productoCombo = \App\Models\Producto::find($comboItem['producto_id']);
                                if ($productoCombo) {
                                    $pesoCombo += (float) ($productoCombo->peso_unitario ?? 0);
                                }
                            }
                        }
                        $pesoTotalCalculado += $pesoCombo * (float) $detalle->cantidad;
                    } else {
                        // Producto normal (no es combo o combo vacío)
                        $pesoProd = (float) ($detalle->producto?->peso_unitario ?? 0);
                        $pesoTotalCalculado += $pesoProd * (float) $detalle->cantidad;
                    }
                }

                Log::info("📊 [VentaService::crear] Peso recalculado para venta {$venta->id}: {$pesoTotalCalculado} kg (considerando combos)", [
                    'venta_id' => $venta->id,
                    'peso_anterior' => $dto->peso_total_estimado ?? 0,
                    'peso_calculado' => $pesoTotalCalculado,
                    'tiene_combos' => count(array_filter($detallesGuardados->all(), fn($d) => !empty($d->combo_items_seleccionados))) > 0,
                ]);

                // Actualizar peso en la venta
                $venta->update(['peso_total_estimado' => $pesoTotalCalculado]);
            }

            // 3.3 Consumir stock usando VentaDistribucionService (centralizado FIFO)
            // ✅ NUEVO (2026-02-11): Usar VentaDistribucionService centralizado
            Log::debug('🔄 [VentaService::crear] Procesando salida de stock con VentaDistribucionService', [
                'venta_id' => $venta->id,
                'venta_numero' => $venta->numero,
                'politica_pago' => $dto->politica_pago,
                'es_farmacia' => $esFarmacia,
            ]);

            // ✅ NUEVO (2026-07-24): Enriquecer detalles con detalle_venta_id y combo_padre_id para venta_por_lotes
            $detallesParaStockEnriquecidos = array_map(function($item) use ($detallesCreados, $dto) {
                $productoId = $item['producto_id'] ?? $item['id'];

                // Buscar el detalle_venta_id del producto original (antes de expandir combo)
                $detalleVentaId = $detallesCreados[$productoId . '|' . ($item['almacen_id'] ?? '')] ?? null;

                // Si es componente de un combo, buscar el combo padre en detalles originales
                $comboPadreId = null;
                if (isset($item['combo_padre_id'])) {
                    // Ya viene del expandirCombos con combo_padre_id
                    $comboPadreId = $item['combo_padre_id'];
                }

                return array_merge($item, [
                    'detalle_venta_id' => $detalleVentaId,
                    'combo_padre_id'   => $comboPadreId,
                ]);
            }, $detallesParaStock);

            // ✅ CORREGIDO (2026-07-24): CRÉDITO NO permite stock negativo (valida como cualquier venta)
            // Solo FARMACIA permite venta sin stock
            $movimientosStock = $this->ventaDistribucionService->consumirStock(
                $detallesParaStockEnriquecidos,  // ✅ MODIFICADO: Usar detalles enriquecidos
                $venta->numero,
                ventaId: $venta->id,                 // ✅ NUEVO (2026-06-29): Pasar venta_id para referencia_id
                permitirStockNegativo: false,        // ✅ CORREGIDO: CRÉDITO NO permite stock negativo
                esFarmacia: $esFarmacia              // ✅ NUEVO (2026-05-08): Permite venta sin stock en farmacia
            );

            // ✅ CORREGIDO (2026-06-29): Validar que todos los productos fueron procesados
            // Nota: Cantidad de movimientos ≠ cantidad de productos
            // Un producto puede estar en múltiples lotes → múltiples movimientos por un producto
            // Validar que se crearon movimientos (al menos uno por producto)
            $cantidadMovimientos = count($movimientosStock);
            $cantidadProductosUnicos = collect($detallesParaStock)
                ->pluck('producto_id')
                ->unique()
                ->count();

            // Validar que hay al menos tantos movimientos como productos
            // (pueden haber más si un producto está en múltiples lotes)
            if ($cantidadMovimientos < $cantidadProductosUnicos || $cantidadMovimientos === 0) {
                Log::error('❌ [VentaService::crear] Producto(s) sin movimiento de inventario', [
                    'venta_id' => $venta->id,
                    'venta_numero' => $venta->numero,
                    'productos_esperados' => $cantidadProductosUnicos,
                    'movimientos_creados' => $cantidadMovimientos,
                    'detalles' => $detallesParaStock,
                ]);

                throw new \Exception(
                    "Error crítico: Se esperaban {$cantidadProductosUnicos} producto(s) pero " .
                    "solo se crearon {$cantidadMovimientos} movimiento(s). " .
                    "Venta {$venta->numero} requiere revisión manual."
                );
            }

            Log::info('✅ [VentaService::crear] Stock procesado exitosamente con VentaDistribucionService', [
                'venta_id' => $venta->id,
                'venta_numero' => $venta->numero,
                'movimientos_creados' => count($movimientosStock),
                'productos_procesados' => $cantidadProductosUnicos,
                'politica_pago' => $dto->politica_pago,
            ]);

            // ✅ NUEVO (2026-08-22): Descontar stock de componentes/adicionales
            Log::debug('🔄 [VentaService::crear] Procesando stock de componentes');
            $detallesVentaCreados = $venta->detalles()->get();
            foreach ($detallesVentaCreados as $detalleVenta) {
                try {
                    $this->componenteService->descontarStockComponentes($detalleVenta);
                } catch (\Exception $e) {
                    Log::error('❌ Error al descontar stock de componentes', [
                        'detalle_venta_id' => $detalleVenta->id,
                        'error' => $e->getMessage(),
                    ]);
                    throw $e;
                }
            }

            // 3.4 Crear asiento contable (COMENTADO: Se habilitará cuando CuentasContables esté configurado)
            // \Log::debug('🔄 [VentaService::crear] Creando asiento contable');
            // $this->contabilidadService->crearAsientoVenta($venta);
            Log::info('✅ [VentaService::crear] Asiento contable omitido (será habilitado después)');

            // 3.5 Generar token de acceso público
            Log::debug('🔐 [VentaService::crear] Generando token de acceso público');
            \App\Models\VentaAccessToken::create([
                'venta_id'  => $venta->id,
                'token'     => \App\Models\VentaAccessToken::generateToken(),
                'is_active' => true,
            ]);
            Log::info('✅ [VentaService::crear] Token de acceso creado');

            // 3.6 Emitir evento (DESPUÉS de que todo esté persisted)
            Log::debug('📢 [VentaService::crear] Disparando evento VentaCreada');
            // ✅ NUEVO (2026-07-24): Pasar flag de pagos desglosados para que el listener lo sepa
            $tienePagosDesglosados = !empty($dto->pagos);
            event(new \App\Events\VentaCreada($venta, $tienePagosDesglosados));

            return $venta;
        });

        // 4. Log de éxito
        Log::info('✅ [VentaService::crear] Venta creada exitosamente', [
            'venta_id'   => $venta->id,
            'cliente_id' => $venta->cliente_id,
            'total'      => $venta->total,
            'timestamp'  => now()->toIso8601String(),
        ]);

        // 5. Retornar DTO
        return VentaResponseDTO::fromModel($venta);
    }

    /**
     * Aprobar una venta (cambiar de PENDIENTE a APROBADA)
     *
     * @throws EstadoInvalidoException
     */
    /**
     * Servicio de transferencias: registra en caja el efectivo que entra (ENTRADA, +) o sale (SALIDA, -).
     * Se ejecuta dentro de la transacción de crear(): si no se puede registrar, la venta no se crea.
     */
    private function registrarMovimientoTransferencia(Venta $venta, ?int $cajaId, float $monto, string $tipo): void
    {
        if (! $cajaId) {
            throw new \RuntimeException('Para registrar una transferencia debe haber una caja abierta.');
        }

        $codigo = $tipo === 'SALIDA' ? 'TRANSFERENCIA_SALIDA' : 'TRANSFERENCIA_ENTRADA';
        $tipoOperacion = \App\Models\TipoOperacionCaja::where('codigo', $codigo)->first();
        $tipoPagoEfectivo = \App\Models\TipoPago::where('codigo', 'EFECTIVO')->first();

        if (! $tipoOperacion || ! $tipoPagoEfectivo) {
            throw new \RuntimeException("Falta configurar el tipo de operación {$codigo} o el tipo de pago EFECTIVO.");
        }

        $apertura = \App\Models\AperturaCaja::where('user_id', Auth::id())
            ->whereDoesntHave('cierre')
            ->latest('fecha')
            ->first();

        \App\Models\MovimientoCaja::create([
            'apertura_caja_id'  => $apertura?->id,
            'caja_id'           => $cajaId,
            'user_id'           => Auth::id(),
            'fecha'             => now(),
            'monto'             => $tipo === 'SALIDA' ? -abs($monto) : abs($monto),
            'tipo_operacion_id' => $tipoOperacion->id,
            'tipo_pago_id'      => $tipoPagoEfectivo->id,
            'venta_id'          => $venta->id,
            'numero_documento'  => $venta->numero,
            'observaciones'     => ($tipo === 'SALIDA' ? 'Transferencia entregada en efectivo' : 'Transferencia recibida en efectivo') . " - venta {$venta->numero}",
        ]);
    }

    public function aprobar(int $ventaId): VentaResponseDTO
    {
        $venta = $this->transaction(function () use ($ventaId) {
            // Obtener con lock pesimista
            $venta = Venta::lockForUpdate()->findOrFail($ventaId);

            // Validar transición de estado
            if ($venta->estado !== 'Pendiente') {
                throw EstadoInvalidoException::transicionInvalida(
                    'Venta',
                    $ventaId,
                    $venta->estado,
                    'Aprobado'
                );
            }

            // Cambiar estado
            $venta->update(['estado_documento_id' => EstadoDocumento::where('nombre', 'Aprobado')->first()->id]);

            // Emitir evento
            event(new \App\Events\VentaAprobada($venta));

            return $venta;
        });

        $this->logSuccess('Venta aprobada', ['venta_id' => $ventaId]);

        return VentaResponseDTO::fromModel($venta);
    }

    /**
     * Rechazar una venta (cambiar a RECHAZADA)
     *
     * Implica revertir stock, contabilidad, etc
     *
     * @throws EstadoInvalidoException
     */
    public function rechazar(int $ventaId, string $motivo = ''): VentaResponseDTO
    {
        $venta = $this->transaction(function () use ($ventaId, $motivo) {
            $venta = Venta::lockForUpdate()->findOrFail($ventaId);

            // Si ya está en estado final, no se puede rechazar
            if (in_array($venta->estado, ['Facturado', 'Anulado', 'Cancelado'])) {
                throw EstadoInvalidoException::transicionInvalida(
                    'Venta',
                    $ventaId,
                    $venta->estado,
                    'Cancelado'
                );
            }

            // Revertir stock si ya se consumió
            if ($venta->estado === 'Aprobado') {
                // ✅ CORREGIDO (2026-04-05): Usar VentaDistribucionService para registrar totales correctos
                // StockService::devolverStock() solo registra por lote (incorrecto)
                // VentaDistribucionService::devolverStock() registra totales del producto (correcto)
                $this->ventaDistribucionService->devolverStock($venta->numero);
            }

            // Cambiar estado a Cancelado
            $estadoCancelado = EstadoDocumento::where('nombre', 'Cancelado')->first();
            $venta->update([
                'estado_documento_id' => $estadoCancelado->id,
                'observaciones'       => ($venta->observaciones ?? '') . "\nMotivo rechazo: {$motivo}",
            ]);

            // Emitir evento
            event(new \App\Events\VentaRechazada($venta, $motivo));

            return $venta;
        });

        $this->logSuccess('Venta rechazada', [
            'venta_id' => $ventaId,
            'motivo'   => $motivo,
        ]);

        return VentaResponseDTO::fromModel($venta);
    }

    /**
     * Obtener una venta por ID
     */
    public function obtener(int $ventaId): VentaResponseDTO
    {
        $venta = $this->read(fn() => Venta::with([
            'detalles.producto.prestables', // ✅ ACTUALIZADO: Incluir prestables relacionados para cargar en préstamos
            'cliente.localidad',             // ✅ ACTUALIZADO: Cargar localidad del cliente
            'cliente.direcciones',           // ✅ ACTUALIZADO: Cargar direcciones del cliente
            'cliente.user',                  // ✅ ACTUALIZADO: Cargar usuario asociado al cliente
            'cliente.categorias',            // ✅ ACTUALIZADO: Cargar categorías del cliente
            'usuario',
            'estadoDocumento',
            'moneda',
            'tipoPago',
            'proforma',
            'direccionCliente.localidad', // ✅ Cargar localidad para mapas
            'estadoLogistica',            // ✅ NUEVO: Estado logístico
            'confirmaciones',             // ✅ NUEVO: Cargar confirmación de entrega (entregas_venta_confirmaciones)
            'detallesPagoVenta.tipoPago', // ✅ NUEVO: Detalles de pagos con tipo de pago
        ])->findOrFail($ventaId));

        return VentaResponseDTO::fromModel($venta);
    }

    /**
     * Listar ventas con paginación
     *
     * @param int $perPage
     * @param array $filtros Puede incluir: estado, estado_documento_id, cliente_id, usuario_id, fecha_desde, fecha_hasta, numero, search, monto_min, monto_max, moneda_id
     */
    public function listar(int $perPage = 15, array $filtros = [], string $sortBy = 'id', string $sortOrder = 'desc', bool $conTotal = false): Paginator | LengthAwarePaginator
    {
        return $this->read(function () use ($perPage, $filtros, $sortBy, $sortOrder, $conTotal) {
            // ✅ ACTUALIZADO: Cargar todas las relaciones necesarias para el frontend
            // Incluye estadoLogistica para mostrar estado de entregas en tabla
            $construir = fn (array $filtros) => Venta::with([
                'cliente.localidad',          // ✅ ACTUALIZADO: Cargar localidad del cliente
                'cliente.direcciones',        // ✅ ACTUALIZADO: Cargar direcciones del cliente
                'cliente.user',               // ✅ ACTUALIZADO: Cargar usuario asociado al cliente
                'cliente.categorias',         // ✅ ACTUALIZADO: Cargar categorías del cliente
                'estadoDocumento',
                'usuario',
                'moneda',
                'direccionCliente.localidad', // ✅ Cargar localidad de la dirección para mapas
                'estadoLogistica',            // ✅ Estado logístico de la VENTA (via estado_logistico_id, NO de la entrega)
                'detalles.producto',          // ✅ RECOMENDADO: Para verificar peso_total_estimado si es necesario
                'proforma',                   // ✅ NUEVO: Cargar relación de proforma (si existe)
                'confirmaciones',             // ✅ NUEVO: Cargar confirmación de entrega (entregas_venta_confirmaciones)
                'preventista',                // ✅ NUEVO (2026-03-01): Cargar preventista responsable
                'entrega.chofer',             // ✅ NUEVO (2026-03-03): Cargar entrega asignada y su chofer
                'entrega.vehiculo',           // ✅ NUEVO (2026-03-03): Cargar vehículo de la entrega
            ])
                ->when($filtros['id'] ?? null, fn($q, $id) =>
                    $q->where('id', $id)
                )
                ->when($filtros['id_desde'] ?? null, fn($q, $idDesde) =>
                    $q->where('id', '>=', (int)$idDesde)
                )
                ->when($filtros['id_hasta'] ?? null, fn($q, $idHasta) =>
                    $q->where('id', '<=', (int)$idHasta)
                )
                ->when($filtros['estado'] ?? null, fn($q, $estado) =>
                    $q->where('estado', $estado)
                )
                ->when($filtros['estado_documento_id'] ?? null, fn($q, $estadoId) =>
                    $q->where('estado_documento_id', $estadoId)
                )
                ->when($filtros['cliente_id'] ?? null, fn($q, $clienteId) =>
                    // ✅ PRIORIDAD 1: Si es numérico, buscar por ID exacto
                    is_numeric($clienteId) && (int)$clienteId > 0
                        ? $q->where('cliente_id', (int)$clienteId)
                        // ✅ PRIORIDAD 2: Si no es numérico, buscar por campos textuales (case insensitive)
                        : $q->whereHas('cliente', fn($qCli) =>
                            $qCli->whereRaw('LOWER(codigo_cliente) like ?', ['%' . strtolower($clienteId) . '%'])
                                ->orWhereRaw('LOWER(nombre) like ?', ['%' . strtolower($clienteId) . '%'])
                                ->orWhereRaw('LOWER(nit) like ?', ['%' . strtolower($clienteId) . '%'])
                                ->orWhereRaw('LOWER(telefono) like ?', ['%' . strtolower($clienteId) . '%'])
                        )
                )
                ->when($filtros['busqueda_cliente'] ?? null, fn($q, $busqueda) =>
                    // ✅ PRIORIDAD 1: Si es numérico, buscar por ID exacto
                    is_numeric($busqueda) && (int)$busqueda > 0
                        ? $q->where('cliente_id', (int)$busqueda)
                        // ✅ PRIORIDAD 2: Si no es numérico, buscar por campos textuales (case insensitive)
                        : $q->whereHas('cliente', fn($qCli) =>
                            $qCli->whereRaw('LOWER(codigo_cliente) like ?', ['%' . strtolower($busqueda) . '%'])
                                ->orWhereRaw('LOWER(nombre) like ?', ['%' . strtolower($busqueda) . '%'])
                                ->orWhereRaw('LOWER(nit) like ?', ['%' . strtolower($busqueda) . '%'])
                                ->orWhereRaw('LOWER(telefono) like ?', ['%' . strtolower($busqueda) . '%'])
                        )
                )
                ->when($filtros['usuario_id'] ?? null, fn($q, $usuarioId) =>
                    $q->where('usuario_id', $usuarioId)
                )
                ->when($filtros['tipo_pago_id'] ?? null, fn($q, $tipoPagoId) =>
                    $q->where('tipo_pago_id', $tipoPagoId)  // ✅ NUEVO: Filtro por tipo de pago
                )
                ->when($filtros['preventista_id'] ?? null, fn($q, $preventistaId) =>
                    $q->where('preventista_id', $preventistaId)  // ✅ NUEVO (2026-03-01): Filtro por preventista
                )
                ->when($filtros['fecha_desde'] ?? null, fn($q, $fecha) =>
                    $q->where('created_at', '>=', $fecha . ' 00:00:00')
                )
                ->when($filtros['fecha_hasta'] ?? null, fn($q, $fecha) =>
                    $q->where('created_at', '<=', $fecha . ' 23:59:59')
                )
                ->when($filtros['numero'] ?? null, fn($q, $numero) =>
                    $q->where('numero', 'like', '%' . $numero . '%')
                )
                // Búsqueda unificada (Folio + Cliente):
                // - Solo dígitos → folio (id exacto)
                // - Texto → número de venta, o cliente por código, nombre, NIT o teléfono
                ->when(trim((string) ($filtros['buscar'] ?? '')) !== '', function ($q) use ($filtros) {
                    $texto = trim((string) $filtros['buscar']);

                    if (ctype_digit($texto)) {
                        return $q->where('id', (int) $texto);
                    }

                    $like = '%' . strtolower($texto) . '%';

                    return $q->where(function ($sub) use ($texto, $like) {
                        $sub->where('numero', 'like', '%' . $texto . '%')
                            ->orWhereHas('cliente', fn($qCli) =>
                                $qCli->whereRaw('LOWER(codigo_cliente) like ?', [$like])
                                    ->orWhereRaw('LOWER(nombre) like ?', [$like])
                                    ->orWhereRaw('LOWER(nit) like ?', [$like])
                                    ->orWhereRaw('LOWER(telefono) like ?', [$like])
                            );
                    });
                })
                ->when($filtros['search'] ?? null, fn($q, $search) =>
                    $q->where(function ($subQuery) use ($search) {
                        // Si el término es un número, buscar por ID exacto primero
                        if (is_numeric($search)) {
                            $subQuery->where('id', '=', (int)$search)
                                ->orWhere('numero', '=', $search); // Búsqueda exacta por número
                        } else {
                            // Para términos no numéricos, buscar al inicio del número (más exacto que parcial)
                            $subQuery->whereRaw('LOWER(numero) like ?', [strtolower($search) . '%'])
                                ->orWhereHas('cliente', fn($qCli) =>
                                    $qCli->whereRaw('LOWER(nombre) like ?', ['%' . strtolower($search) . '%'])
                                );
                        }
                    })
                )
                ->when($filtros['monto_min'] ?? null, fn($q, $monto) =>
                    $q->where('total', '>=', $monto)
                )
                ->when($filtros['monto_max'] ?? null, fn($q, $monto) =>
                    $q->where('total', '<=', $monto)
                )
                ->when($filtros['moneda_id'] ?? null, fn($q, $monedaId) =>
                    $q->where('moneda_id', $monedaId)
                )
                ->when($filtros['tipo_venta'] ?? null, fn($q, $tipoVenta) =>
                    $tipoVenta === 'delivery'
                        ? $q->where('requiere_envio', true)
                        : ($tipoVenta === 'presencial' ? $q->where('requiere_envio', false) : $q)
                )
            // ✅ NUEVO: Filtro de estado de pago (para Flutter app)
                ->when($filtros['estado_pago'] ?? null, fn($q, $estadoPago) =>
                    $q->where('estado_pago', $estadoPago)
                )
            // ✅ NUEVO: Filtro de estado logístico (para Flutter app)
            // Filtrar por código de estado_logistica a través de la relación
                ->when($filtros['estado_logistico'] ?? null, fn($q, $estadoLogistico) =>
                    $q->whereHas('estadoLogistica', fn($subQ) =>
                        $subQ->where('codigo', $estadoLogistico)
                    )
                );

            // Consulta con todos los filtros; el conteo por estado usa los mismos filtros salvo el de estado
            $query = $construir($filtros);

            $sinEstado = $filtros;
            unset($sinEstado["estado"], $sinEstado["estado_documento_id"]);
            $conteoPorEstado = $construir($sinEstado)->toBase()
                ->reorder()
                ->select("estado_documento_id", \DB::raw("COUNT(*) AS cantidad"))
                ->groupBy("estado_documento_id")
                ->pluck("cantidad", "estado_documento_id")
                ->all();

            // ✅ NUEVO: Aplicar ordenamiento dinámico con validación
            // Campos permitidos para ordenamiento: id, created_at, updated_at, fecha, numero, total, estado
            $camposPermitidos = ['id', 'created_at', 'updated_at', 'fecha', 'numero', 'total', 'estado'];
            $sortBy = in_array(strtolower($sortBy), $camposPermitidos) ? $sortBy : 'id';
            $sortOrder = strtoupper($sortOrder) === 'ASC' ? 'asc' : 'desc';

            // ✅ CORREGIDO (2026-08-21): Determinar si hay filtros activos
            // Esto evita el count() de todos los registros cuando no hay filtros
            $tieneFiltrosBusqueda = !empty(array_filter($filtros, fn($v) => $v !== null && $v !== ''));
            // $conTotal: la pantalla web necesita total y last_page para paginar (sin filtros, como al ver
            // "todas", simplePaginate no los trae y la tabla mostraba solo la 1ª página sin paginación)
            $paginationMethod = ($tieneFiltrosBusqueda || $conTotal) ? 'paginate' : 'simplePaginate';

            $resultado = $query
                ->orderBy($sortBy, $sortOrder)
                ->{$paginationMethod}($perPage);

            $resultado->conteoPorEstado = $conteoPorEstado; // para las pestañas de estado (el controlador lo envía)

            return $resultado;
        });
    }

    /**
     * Registrar pago en venta
     *
     * @throws EstadoInvalidoException
     */
    public function registrarPago(int $ventaId, float $monto): VentaResponseDTO
    {
        $venta = $this->transaction(function () use ($ventaId, $monto) {
            $venta = Venta::lockForUpdate()->findOrFail($ventaId);

            // Validar que esté en estado para pagar
            if (! in_array($venta->estado, ['ENTREGADA', 'PAGADA'])) {
                throw EstadoInvalidoException::transicionInvalida(
                    'Venta',
                    $ventaId,
                    $venta->estado,
                    'PAGADA'
                );
            }

            // Crear registro de pago
            \App\Models\Pago::create([
                'venta_id'   => $ventaId,
                'usuario_id' => Auth::id(),
                'monto'      => $monto,
                'fecha'      => now(),
            ]);

            // Calcular total pagado
            $totalPagado = $venta->pagos()->sum('monto') + $monto;

            // Si está completamente pagada, cambiar estado
            if ($totalPagado >= $venta->total) {
                $venta->update(['estado' => 'PAGADA']);
                event(new \App\Events\VentaPagada($venta, $monto));
            }

            return $venta;
        });

        $this->logSuccess('Pago registrado en venta', [
            'venta_id' => $ventaId,
            'monto'    => $monto,
        ]);

        return VentaResponseDTO::fromModel($venta);
    }
}
