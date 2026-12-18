<?php

namespace App\Services;

use App\Models\Empresa;
use App\Models\PlantillaImpresion;
use Barryvdh\DomPDF\Facade\Pdf;
use Exception;

/**
 * Servicio Centralizado de Impresión
 *
 * Este servicio proporciona una interfaz unificada para generar
 * documentos PDF en diferentes formatos (A4, tickets térmicos, etc.)
 * para distintos tipos de documentos (ventas, proformas, envíos, reportes).
 *
 * Características:
 * - Multi-formato (A4, TICKET_80, TICKET_58, CUSTOM)
 * - Multi-documento (ventas, proformas, envíos, reportes)
 * - Multi-empresa (soporte para cambio de empresa)
 * - Plantillas dinámicas configurables
 *
 * Uso:
 * ```php
 * $impresionService = app(ImpresionService::class);
 * $pdf = $impresionService->imprimirVenta($venta, 'TICKET_80');
 * return $pdf->download('ticket.pdf');
 * ```
 */
class ImpresionService
{
    protected ?Empresa $empresa = null;

    /**
     * Configuración de fuentes disponibles para impresoras térmicas
     */
    protected const FUENTES_TERMICAS = [
        'consolas' => [
            'nombre' => 'Consolas (Recomendado)',
            'stack' => "'Consolas', 'Courier New', 'Courier', monospace",
            'descripcion' => 'Fuente monoespaciada clara, óptima para impresoras SAT',
        ],
        'courier' => [
            'nombre' => 'Courier New',
            'stack' => "'Courier New', 'Courier', monospace",
            'descripcion' => 'Fuente clásica monoespaciada',
        ],
        'monospace' => [
            'nombre' => 'Monospace Genérica',
            'stack' => "monospace",
            'descripcion' => 'Fuente monoespaciada del sistema',
        ],
        'ocr-a' => [
            'nombre' => 'OCR-A (ASCII Font A)',
            'stack' => "'OCR-A', 'Courier New', monospace",
            'descripcion' => 'Simula font A de impresoras térmicas',
        ],
        'roboto-mono' => [
            'nombre' => 'Roboto Mono',
            'stack' => "'Roboto Mono', 'Courier New', monospace",
            'descripcion' => 'Fuente moderna monoespaciada',
        ],
    ];

    public function __construct()
    {
        try {
            // ✅ NUEVO: Usar principalFresh() para obtener valor actual sin cache
            $this->empresa = Empresa::principalFresh();
        } catch (Exception $e) {
            // Si no existe la tabla o hay error, empresa será null
            \Log::warning('No se pudo cargar empresa principal para impresión', [
                'error' => $e->getMessage()
            ]);
            $this->empresa = null;
        }
    }

    /**
     * Generar PDF genérico para cualquier tipo de documento
     *
     * @param string $tipoDocumento 'venta'|'proforma'|'envio'|'reporte'|'compra'
     * @param mixed $documento Modelo (Venta, Proforma, Envio, Compra, etc.) o datos para reportes
     * @param string|null $formato 'A4'|'TICKET_80'|'TICKET_58'|null (usa default)
     * @param array $opciones Opciones adicionales para el template
     * @return \Barryvdh\DomPDF\PDF
     * @throws Exception
     */
    public function generarPDF(
        string $tipoDocumento,
        $documento,
        ?string $formato = null,
        array $opciones = []
    ) {
        \Log::info('📝 [ImpresionService::generarPDF] INICIANDO', [
            'tipoDocumento' => $tipoDocumento,
            'formato' => $formato,
            'tipo_documento_class' => is_object($documento) ? get_class($documento) : gettype($documento),
            'tiene_vista_farmacia' => isset($opciones['vista_farmacia']),
        ]);

        try {
            // ✅ NUEVO: Si se especifica una vista de farmacia, usarla directamente
            if (!empty($opciones['vista_farmacia'])) {
                \Log::info('📝 [ImpresionService::generarPDF] Usando vista de farmacia personalizada', [
                    'tipoDocumento' => $tipoDocumento,
                    'vista_farmacia' => $opciones['vista_farmacia'],
                ]);

                $empresa = $this->empresa ?? Empresa::principalFresh();
                $logoPrincipalBase64 = $this->logoToBase64($empresa->logo_principal);
                $logoFooterBase64 = $this->logoToBase64($empresa->logo_footer);

                $datosAdjuntos = is_array($documento) ? $documento : [];
                $nombreFuente = $opciones['fuente'] ?? 'consolas';
                $fuente = $this->obtenerFuente($nombreFuente);

                $datos = array_merge([
                    $tipoDocumento => $documento,
                    'documento' => $documento,
                    'empresa' => $empresa,
                    'fecha_impresion' => now(),
                    'usuario' => auth()->user() ?? 'Sistema',
                    'opciones' => $opciones,
                    'logo_principal_base64' => $logoPrincipalBase64,
                    'logo_footer_base64' => $logoFooterBase64,
                    'fuente_config' => $fuente,
                    'fuentes_disponibles' => $this->obtenerFuentesDisponibles(),
                ], $datosAdjuntos);

                $pdf = PDF::loadView($opciones['vista_farmacia'], $datos);
                $this->aplicarConfiguracionFormato($pdf, $formato ?? 'A4', $tipoDocumento);

                \Log::info('✅ [ImpresionService::generarPDF] PDF generado exitosamente (vista farmacia)', [
                    'tipoDocumento' => $tipoDocumento,
                    'formato' => $formato,
                ]);

                return $pdf;
            }

            // ✅ NUEVO (2026-06-02): Si hay tipoReporte especial, usar fallback directamente
            $tipoReporteEspecial = $opciones['tipoReporte'] ?? null;
            if ($tipoReporteEspecial) {
                \Log::info('📝 [ImpresionService::generarPDF] Tipo reporte especial detectado, usando fallback', [
                    'tipoDocumento' => $tipoDocumento,
                    'formato' => $formato,
                    'tipoReporte' => $tipoReporteEspecial,
                ]);

                $vistaFallback = $this->obtenerVistaFallback($tipoDocumento, $formato, $tipoReporteEspecial);

                if (!$vistaFallback) {
                    \Log::error('❌ [ImpresionService::generarPDF] No se encontró vista fallback para reporte especial', [
                        'tipoDocumento' => $tipoDocumento,
                        'formato' => $formato,
                        'tipoReporte' => $tipoReporteEspecial,
                    ]);
                    throw new Exception(
                        "No existe vista para '{$tipoDocumento}' " .
                        "con tipoReporte '{$tipoReporteEspecial}'"
                    );
                }

                \Log::info('✅ [ImpresionService::generarPDF] Vista fallback encontrada para reporte especial', [
                    'tipoDocumento' => $tipoDocumento,
                    'formato' => $formato,
                    'vista' => $vistaFallback,
                ]);

                // Usar vista fallback
                $empresa = $this->empresa ?? Empresa::principalFresh();
                $logoPrincipalBase64 = $this->logoToBase64($empresa->logo_principal);
                $logoFooterBase64 = $this->logoToBase64($empresa->logo_footer);
                $datosAdjuntos = is_array($documento) ? $documento : [];
                $nombreFuente = $opciones['fuente'] ?? 'consolas';
                $fuente = $this->obtenerFuente($nombreFuente);

                $datos = array_merge([
                    $tipoDocumento => $documento,
                    'documento' => $documento,
                    'empresa' => $empresa,
                    'fecha_impresion' => now(),
                    'usuario' => auth()->user() ?? 'Sistema',
                    'opciones' => $opciones,
                    'logo_principal_base64' => $logoPrincipalBase64,
                    'logo_footer_base64' => $logoFooterBase64,
                    'fuente_config' => $fuente,
                    'fuentes_disponibles' => $this->obtenerFuentesDisponibles(),
                ], $datosAdjuntos);

                $pdf = PDF::loadView($vistaFallback, $datos);

                \Log::info('📝 [ImpresionService::generarPDF] PDF cargado desde vista fallback (reporte especial)', [
                    'tipoDocumento' => $tipoDocumento,
                    'tipoReporte' => $tipoReporteEspecial,
                ]);

                $this->aplicarConfiguracionFormato($pdf, $formato ?? 'A4', $tipoDocumento);

                \Log::info('✅ [ImpresionService::generarPDF] PDF generado exitosamente (reporte especial)', [
                    'tipoDocumento' => $tipoDocumento,
                    'formato' => $formato,
                    'tipoReporte' => $tipoReporteEspecial,
                ]);

                return $pdf;
            }

            // Obtener plantilla adecuada
            \Log::info('📝 [ImpresionService::generarPDF] Buscando plantilla', [
                'tipoDocumento' => $tipoDocumento,
                'formato' => $formato,
            ]);

            $plantilla = PlantillaImpresion::obtenerDefault($tipoDocumento, $formato);

            // Si no existe plantilla, intentar usar vistas hardcodeadas por defecto
            if (!$plantilla) {
                \Log::info('⚠️ [ImpresionService::generarPDF] No hay plantilla, buscando vista fallback', [
                    'tipoDocumento' => $tipoDocumento,
                    'formato' => $formato,
                ]);

                $vistaFallback = $this->obtenerVistaFallback($tipoDocumento, $formato, null);

                if (!$vistaFallback) {
                    \Log::error('❌ [ImpresionService::generarPDF] No se encontró vista fallback', [
                        'tipoDocumento' => $tipoDocumento,
                        'formato' => $formato,
                    ]);
                    throw new Exception(
                        "No existe plantilla activa para '{$tipoDocumento}'" .
                        ($formato ? " con formato '{$formato}'" : '') .
                        " y no hay vista por defecto disponible"
                    );
                }

                \Log::info('✅ [ImpresionService::generarPDF] Vista fallback encontrada', [
                    'tipoDocumento' => $tipoDocumento,
                    'formato' => $formato,
                    'vista' => $vistaFallback,
                ]);

            // Usar vista fallback
            // ✅ NUEVO: Usar principalFresh() para obtener valor actual sin cache
            $empresa = $this->empresa ?? Empresa::principalFresh();

            // Convertir logos a base64 para embebimiento en PDF
            $logoPrincipalBase64 = $this->logoToBase64($empresa->logo_principal);
            $logoFooterBase64 = $this->logoToBase64($empresa->logo_footer);

            // Si el documento es un array, desglice sus datos
            $datosAdjuntos = is_array($documento) ? $documento : [];

            // Obtener fuente desde opciones o usar la por defecto
            $nombreFuente = $opciones['fuente'] ?? 'consolas';
            $fuente = $this->obtenerFuente($nombreFuente);

            $datos = array_merge([
                $tipoDocumento => $documento,
                'documento' => $documento,
                'empresa' => $empresa,
                'fecha_impresion' => now(),
                'usuario' => auth()->user() ?? 'Sistema',
                'opciones' => $opciones,
                'logo_principal_base64' => $logoPrincipalBase64,
                'logo_footer_base64' => $logoFooterBase64,
                'fuente_config' => $fuente,
                'fuentes_disponibles' => $this->obtenerFuentesDisponibles(),
            ], $datosAdjuntos);

            \Log::info('📝 [ImpresionService::generarPDF] Cargando vista fallback', [
                'vista' => $vistaFallback,
                'tipoDocumento' => $tipoDocumento,
                'documento_id' => is_object($documento) ? $documento->id ?? null : null,
                'tiene_venta' => is_object($documento) && isset($documento->venta) ? true : false,
                'venta_id' => is_object($documento) && isset($documento->venta) ? $documento->venta?->id : null,
                'documento_datos' => is_object($documento) ? [
                    'id' => $documento->id ?? null,
                    'cliente_id' => $documento->cliente_id ?? null,
                    'prestable_id' => $documento->prestable_id ?? null,
                    'venta_id' => $documento->venta_id ?? null,
                    'cantidad' => $documento->cantidad ?? null,
                    'monto_garantia' => $documento->monto_garantia ?? null,
                ] : null,
            ]);

            $pdf = PDF::loadView($vistaFallback, $datos);

            \Log::info('📝 [ImpresionService::generarPDF] PDF cargado desde vista fallback', [
                'tipoDocumento' => $tipoDocumento,
            ]);

            $this->aplicarConfiguracionFormato($pdf, $formato ?? 'A4', $tipoDocumento);

            \Log::info('✅ [ImpresionService::generarPDF] PDF generado exitosamente (fallback)', [
                'tipoDocumento' => $tipoDocumento,
                'formato' => $formato,
            ]);

            return $pdf;
        }

        // Preparar datos para la vista
        \Log::info('📝 [ImpresionService::generarPDF] Preparando datos para plantilla', [
            'tipoDocumento' => $tipoDocumento,
        ]);

        $datos = $this->prepararDatos($documento, $plantilla, $opciones);

        // Generar PDF usando la vista Blade especificada
        \Log::info('📝 [ImpresionService::generarPDF] Cargando vista de plantilla', [
            'vista' => $plantilla->vista_blade,
        ]);

        $pdf = PDF::loadView($plantilla->vista_blade, $datos);

        \Log::info('📝 [ImpresionService::generarPDF] PDF cargado desde plantilla', [
            'tipoDocumento' => $tipoDocumento,
        ]);

        // Aplicar configuración específica del formato
        $this->aplicarConfiguracionFormato($pdf, $plantilla->formato, $tipoDocumento);

        \Log::info('✅ [ImpresionService::generarPDF] PDF generado exitosamente (plantilla)', [
            'tipoDocumento' => $tipoDocumento,
            'formato' => $plantilla->formato,
        ]);

        return $pdf;
        } catch (\Exception $e) {
            \Log::error('❌ [ImpresionService::generarPDF] ERROR CRÍTICO', [
                'tipoDocumento' => $tipoDocumento,
                'formato' => $formato,
                'error' => $e->getMessage(),
                'archivo' => $e->getFile(),
                'línea' => $e->getLine(),
                'trace' => $e->getTraceAsString(),
            ]);
            throw $e;
        }
    }

    /**
     * Obtener vista fallback para un tipo de documento
     *
     * @param string $tipoDocumento
     * @param string|null $formato
     * @return string|null
     */
    private function obtenerVistaFallback(string $tipoDocumento, ?string $formato = null, ?string $tipoReporte = null): ?string
    {
        \Log::info('🔍 [ImpresionService::obtenerVistaFallback] Buscando vista fallback', [
            'tipoDocumento' => $tipoDocumento,
            'formato' => $formato,
            'tipoReporte' => $tipoReporte,
        ]);

        $formato = $formato ?? 'A4';

        // ✅ NUEVO (2026-06-02): Si es reporte de entrega, usar el template correspondiente
        if ($tipoReporte === 'entrega' && $tipoDocumento === 'venta') {
            \Log::info('🔍 [ImpresionService::obtenerVistaFallback] Modo reporte de entrega activado', [
                'tipoDocumento' => $tipoDocumento,
                'formato' => $formato,
            ]);
            return 'impresion.ventas.reporte-entrega-completa';
        }

        $fallbacks = [
            'venta' => [
                'A4' => 'impresion.ventas.hoja-completa',
                'TICKET_80' => 'impresion.ventas.ticket-80',
                // ✅ NUEVO: Vista específica para farmacias (usar imprimirVentaFarmacia() o pasar opciones['vista_farmacia'])
                'TICKET_80_FARMACIA' => 'impresion.ventas.ticket-80-farmacia',
                'TICKET_58' => 'impresion.ventas.ticket-58',
            ],
            'prestamos_vendidos' => [
                'A4' => 'prestamos.venta-pdf',
                'TICKET_80' => 'impresion.prestamos_vendidos.ticket-80',
            ],
            'compras_prestables' => [
                'A4' => 'compras.compra-pdf',
                'TICKET_80' => 'impresion.compras_prestables.ticket-80',
            ],
            'prestamo_cliente' => [
                'A4' => 'impresion.prestamos_clientes.a4-2-copias',
                'A4_COPIA' => 'impresion.prestamos_clientes.a4-2-copias',
                'TICKET_80' => 'impresion.prestamos_clientes.ticket-80',
            ],
            'prestamo_proveedor' => [
                'A4' => 'impresion.prestamos_proveedores.a4-2-copias',
                'A4_COPIA' => 'impresion.prestamos_proveedores.a4-2-copias',
                'TICKET_80' => 'impresion.prestamos_proveedores.ticket-80',
            ],
            'prestamo_evento' => [
                'A4' => 'impresion.prestamos_eventos.a4-2-copias',
                'A4_COPIA' => 'impresion.prestamos_eventos.a4-2-copias',
                'TICKET_80' => 'impresion.prestamos_eventos.ticket-80',
            ],
            'devolucion_evento' => [
                'A4' => 'impresion.prestamos_eventos.devolucion-a4',
                'TICKET_80' => 'impresion.prestamos_eventos.devolucion-ticket-80',
            ],
            'devolucion_cliente' => [
                'A4' => 'impresion.prestamos_clientes.devolucion-a4',
            ],
            'devoluciones_cliente_todas' => [
                'A4' => 'impresion.prestamos_clientes.devoluciones-todas-a4',
                'TICKET_80' => 'impresion.prestamos_clientes.devoluciones-todas-ticket-80',
            ],
            'compra' => [
                'A4' => 'impresion.compras.hoja-completa',
                'TICKET_80' => 'impresion.compras.ticket-80',
                'TICKET_58' => 'impresion.compras.ticket-58',
            ],
            'proforma' => [
                'A4' => 'impresion.proformas.hoja-completa',
                'TICKET_80' => 'impresion.proformas.ticket-80',
            ],
            'envio' => [
                'A4' => 'impresion.envios.hoja-completa',
            ],
            'cierre_caja' => [
                'A4' => 'impresion.cajas.cierre-caja-a4',
                'TICKET_80' => 'impresion.cajas.cierre-caja-ticket-80',
                'TICKET_58' => 'impresion.cajas.cierre-caja-ticket-58',
            ],
            'movimientos_caja' => [
                'A4' => 'impresion.cajas.movimientos-dia-a4',
                'TICKET_80' => 'impresion.cajas.movimientos-caja-ticket-80',
                'TICKET_58' => 'impresion.cajas.movimientos-caja-ticket-58',
            ],
            'cierre_diario_general' => [
                'A4' => 'impresion.cajas.cierre-diario-a4',
                'TICKET_80' => 'impresion.cajas.cierre-diario-ticket-80',
                'TICKET_58' => 'impresion.cajas.cierre-diario-ticket-58',
            ],
            'cierre_diario_filtrado' => [
                'A4' => 'impresion.cajas.cierre-diario-filtrado-a4',
                'TICKET_80' => 'impresion.cajas.cierre-diario-filtrado-ticket-80',
                'TICKET_58' => 'impresion.cajas.cierre-diario-filtrado-ticket-58',
            ],
            'movimiento_individual' => [
                'A4' => 'impresion.cajas.movimiento-individual-a4',
                'TICKET_80' => 'impresion.cajas.movimiento-individual-ticket-80',
                'TICKET_58' => 'impresion.cajas.movimiento-individual-ticket-58',
            ],
            'cuenta-por-cobrar' => [
                'A4' => 'impresion.cuentas_por_cobrar.hoja-completa',
                'TICKET_80' => 'impresion.cuentas_por_cobrar.ticket-80',
                'TICKET_58' => 'impresion.cuentas_por_cobrar.ticket-58',
            ],
            'cuenta-por-pagar' => [
                'A4' => 'impresion.cuentas_por_pagar.hoja-completa',
                'TICKET_80' => 'impresion.cuentas_por_pagar.ticket-80',
                'TICKET_58' => 'impresion.cuentas_por_pagar.ticket-58',
            ],
            'egreso' => [
                'A4' => 'impresion.egresos.hoja-completa',
                'TICKET_80' => 'impresion.egresos.ticket-80',
                'TICKET_58' => 'impresion.egresos.ticket-58',
            ],
            'ingreso' => [
                'A4' => 'impresion.ingresos.hoja-completa',
                'TICKET_80' => 'impresion.ingresos.ticket-80',
                'TICKET_58' => 'impresion.ingresos.ticket-58',
            ],
        ];

        $vistaEncontrada = $fallbacks[$tipoDocumento][$formato] ?? null;

        if ($vistaEncontrada) {
            \Log::info('✅ [ImpresionService::obtenerVistaFallback] Vista fallback encontrada', [
                'tipoDocumento' => $tipoDocumento,
                'formato' => $formato,
                'vista' => $vistaEncontrada,
            ]);
        } else {
            \Log::warning('⚠️ [ImpresionService::obtenerVistaFallback] No se encontró vista fallback', [
                'tipoDocumento' => $tipoDocumento,
                'formato' => $formato,
                'tipos_disponibles' => array_keys($fallbacks),
            ]);
        }

        return $vistaEncontrada;
    }

    /**
     * Preparar datos comunes para todas las vistas
     *
     * @param mixed $documento
     * @param PlantillaImpresion $plantilla
     * @param array $opciones
     * @return array
     */
    private function prepararDatos($documento, PlantillaImpresion $plantilla, array $opciones): array
    {
        // Asegurar que tenemos una empresa
        // ✅ NUEVO: Usar principalFresh() para obtener valor actual sin cache
        $empresa = $this->empresa ?? Empresa::principalFresh();

        if (!$empresa) {
            throw new Exception('No hay empresa configurada para generar documentos');
        }

        // Convertir logos a base64 para embebimiento en PDF
        $logoPrincipalBase64 = $this->logoToBase64($empresa->logo_principal);
        $logoFooterBase64 = $this->logoToBase64($empresa->logo_footer);

        $datos = [
            'documento' => $documento,
            'empresa' => $empresa,
            'plantilla' => $plantilla,
            'fecha_impresion' => now(),
            'usuario' => auth()->user()?->name ?? 'Sistema',
            'opciones' => $opciones,
            'logo_principal_base64' => $logoPrincipalBase64,
            'logo_footer_base64' => $logoFooterBase64,
        ];

        // ✅ NUEVO: Transformar datos específicos para Pago
        if ($documento instanceof \App\Models\Pago) {
            $datos = array_merge($datos, [
                'pago' => [
                    'monto' => $documento->monto,
                    'tipo_pago' => $documento->tipoPago?->nombre ?? 'Sin especificar',
                    'numero_recibo' => $documento->numero_recibo,
                    'numero_transferencia' => $documento->numero_transferencia,
                    'numero_cheque' => $documento->numero_cheque,
                    'observaciones' => $documento->observaciones,
                    'moneda' => [
                        'simbolo' => $documento->moneda?->simbolo ?? 'BOB',
                    ],
                ],
                'cliente' => $documento->cuentaPorCobrar?->cliente ? [
                    'nombre' => $documento->cuentaPorCobrar->cliente->nombre,
                    'nit' => $documento->cuentaPorCobrar->cliente->nit,
                    'codigo_cliente' => $documento->cuentaPorCobrar->cliente->codigo_cliente,
                ] : [],
                'cuenta' => $documento->cuentaPorCobrar ? [
                    'saldo_anterior' => $documento->cuentaPorCobrar->saldo_pendiente + $documento->monto,
                    'saldo_pendiente' => $documento->cuentaPorCobrar->saldo_pendiente,
                    'monto_original' => $documento->cuentaPorCobrar->monto_original,
                ] : null,
                'venta' => $documento->cuentaPorCobrar?->venta ? [
                    'numero' => $documento->cuentaPorCobrar->venta->numero,
                    'fecha' => $documento->cuentaPorCobrar->venta->created_at,
                ] : null,
                'usuario' => $documento->usuario,
            ]);
            // Agregar ID del pago a los datos generales
            $datos['pago']['id'] = $documento->id;
        }

        // ✅ NUEVO (2026-06-27): Transformar datos específicos para CuentaPorCobrar
        if ($documento instanceof \App\Models\CuentaPorCobrar) {
            $cliente = $documento->cliente ?: $documento->venta?->cliente;
            $datos = array_merge($datos, [
                'cuenta' => [
                    'id' => $documento->id,
                    'monto_original' => $documento->monto_original,
                    'saldo_anterior' => $documento->saldo_pendiente + 0, // Ya es el saldo pendiente
                    'saldo_pendiente' => $documento->saldo_pendiente,
                    'fecha_vencimiento' => $documento->fecha_vencimiento,
                    'estado' => $documento->estado,
                ],
                'cliente' => $cliente ? [
                    'nombre' => $cliente->nombre,
                    'nit' => $cliente->nit ?? '',
                    'codigo_cliente' => $cliente->codigo_cliente ?? '',
                ] : [],
                'venta' => $documento->venta ? [
                    'numero' => $documento->venta->numero,
                    'fecha' => $documento->venta->created_at,
                ] : null,
                'usuario' => $documento->usuario,
            ]);
        }

        return $datos;
    }

    /**
     * Aplicar configuración de tamaño de papel según el formato
     *
     * @param \Barryvdh\DomPDF\PDF $pdf
     * @param string $formato
     * @param string|null $tipoDocumento Tipo de documento para aplicar orientación específica
     * @return void
     */
    /**
     * Alto (en pt) que ocupa el documento ya cargado en $pdf, para una hoja de $ancho pt.
     * Renderiza una copia en una hoja muy alta y toma dónde termina el <body>.
     * Devuelve null si no se pudo medir (se mantiene el alto por defecto).
     */
    private function medirAltoContenido($pdf, float $ancho): ?float
    {
        try {
            $original = $pdf->getDomPDF();
            $html     = $original->getDom()->saveHTML();

            $medidor = new \Dompdf\Dompdf($original->getOptions());
            $medidor->setPaper([0, 0, $ancho, 20000]);
            $finCuerpo = 0.0;
            $medidor->setCallbacks([[
                'event' => 'end_frame',
                'f'     => function ($frame) use (&$finCuerpo) {
                    if (strtolower($frame->get_node()->nodeName) === 'body') {
                        $finCuerpo = max($finCuerpo, (float) $frame->get_position('y') + (float) $frame->get_margin_height());
                    }
                },
            ]]);
            $medidor->loadHtml($html);
            $medidor->render();

            // + margen inferior de @page y un respiro para el corte
            return $finCuerpo > 0 ? ceil($finCuerpo + 24) : null;
        } catch (\Throwable $e) {
            \Log::warning('No se pudo medir el alto del ticket', ['error' => $e->getMessage()]);

            return null;
        }
    }

    private function aplicarConfiguracionFormato($pdf, string $formato, ?string $tipoDocumento = null): void
    {
        $config = match($formato) {
            'A4' => [
                'paper' => 'A4',
                // Entregas, Préstamos a clientes, Préstamos a proveedores y Préstamos a eventos = landscape
                // Todo lo demás (pagos, compras, ventas, etc.) = portrait
                'orientation' => in_array($tipoDocumento, ['envio', 'prestamo_cliente', 'prestamo_proveedor', 'prestamo_evento'])
                    ? 'landscape'
                    : 'portrait',
                'margins' => null,
            ],
            'A4_COPIA' => [
                'paper' => 'A4',
                'orientation' => in_array($tipoDocumento, ['envio', 'prestamo_cliente', 'prestamo_proveedor', 'prestamo_evento'])
                    ? 'landscape'
                    : 'portrait',
                'margins' => null,
            ],
            'A4_PORTRAIT' => [
                'paper' => 'A4',
                'orientation' => 'portrait',
                'margins' => null,
            ],
            'TICKET_80' => [
                // ✅ UNIFICADO (2026-08-13): Usar configuración de EntregaPdfController que imprime mejor
                // 80mm = 227pt, altura 1000pt (más contenido que 841.89pt), márgenes 5mm
                'paper' => [0, 0, 227, 1000],
                'orientation' => 'portrait',
                'margins' => [
                    'top' => 5,
                    'bottom' => 5,
                    'left' => 5,
                    'right' => 5,
                ],
            ],
            'TICKET_58' => [
                // 58mm de ancho, altura automática
                'paper' => [0, 0, 164.41, 841.89],
                'orientation' => 'portrait',
                'margins' => null,
            ],
            'CUSTOM' => [
                // Tamaño personalizado desde configuración de empresa
                'paper' => $this->obtenerTamañoCustom(),
                'orientation' => 'portrait',
                'margins' => null,
            ],
            default => [
                'paper' => 'A4',
                'orientation' => 'portrait',
                'margins' => null,
            ]
        };

        // Tickets compactos en rollo: la hoja mide lo que mide el contenido,
        // en vez de 1000 pt fijos que la impresora térmica puede sacar en blanco
        if ($formato === 'TICKET_80' && in_array($tipoDocumento, ['venta', 'cierre_caja', 'proforma'], true)) {
            // Solo incrusta los caracteres usados de las fuentes: PDF mucho más liviano
            $pdf->setOption('enable_font_subsetting', true);
            $alto = $this->medirAltoContenido($pdf, (float) $config['paper'][2]);
            if ($alto !== null) {
                // La hoja nunca debe quedar más ancha que alta: si el ticket es corto (1-2 productos),
                // Chrome/visores PDF la toman como apaisada, la giran y la imprimen diminuta en un costado.
                $config['paper'][3] = max($alto, $config['paper'][2] + 40);
            }
        }

        $pdf->setPaper($config['paper'], $config['orientation']);

        // ✅ Aplicar márgenes si están configurados
        if (!empty($config['margins'])) {
            $pdf
                ->setOption('margin-top', $config['margins']['top'])
                ->setOption('margin-bottom', $config['margins']['bottom'])
                ->setOption('margin-left', $config['margins']['left'])
                ->setOption('margin-right', $config['margins']['right']);
        }
    }

    /**
     * Obtener tamaño de papel personalizado desde configuración
     *
     * @return array
     */
    private function obtenerTamañoCustom(): array
    {
        $empresa = $this->empresa ?? Empresa::principal();
        $anchoMm = $empresa?->configuracion_impresion['ancho_ticket_custom'] ?? 80;

        // Convertir mm a puntos (1mm = 2.83465 puntos)
        $anchoPuntos = $anchoMm * 2.83465;

        return [0, 0, $anchoPuntos, 841.89]; // Altura fija A4
    }

    /**
     * Imprimir Compra
     *
     * @param \App\Models\Compra $compra
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirCompra($compra, ?string $formato = 'A4', array $opciones = [])
    {
        // Cargar relaciones necesarias
        $compra->load([
            'proveedor',
            'detalles.producto',
            'usuario',
            'tipoPago',
            'detallesPago.tipoPago',
            'moneda',
            'estadoDocumento',
            'almacen',
        ]);

        return $this->generarPDF('compra', $compra, $formato, $opciones);
    }

    /**
     * Imprimir Venta/Factura
     *
     * @param \App\Models\Venta $venta
     * @param string|null $formato
     * @param string|null $tipoReporte 'entrega' | null (para usar template de reporte de entrega)
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirVenta($venta, ?string $formato = 'A4', ?string $tipoReporte = null, array $opciones = [])
    {
        // Cargar relaciones necesarias
        $venta->load([
            'cliente.localidad',  // ✅ NUEVO: Cargar localidad del cliente
            'detalles.producto.stock.almacen',
            'usuario',
            'preventista',        // ✅ NUEVO: Cargar preventista directamente (preventista_id)
            'tipoPago',
            'tipoDocumento',
            'moneda',
            'estadoDocumento',
            'movimientoCaja.caja',
            'proforma.usuarioCreador',
            'direccionCliente',   // ✅ NUEVO: Cargar dirección registrada en la venta
            'accessToken',
        ]);

        // ✅ NUEVO (2026-04-23): Cargar componentes de combos en los detalles
        // Para cada detalle, si el producto es un combo, cargar sus items
        foreach ($venta->detalles as $detalle) {
            if ($detalle->producto->es_combo) {
                $detalle->load('producto.comboItems.producto');
            }
        }

        // ✅ DEBUG: Log para verificar la carga de proforma y usuarioCreador
        \Log::info('🖨️ [ImpresionService::imprimirVenta] Relaciones cargadas', [
            'venta_id'           => $venta->id,
            'proforma_id'        => $venta->proforma_id,
            'preventista_id'     => $venta->preventista_id,
            'tiene_proforma'     => (bool) $venta->proforma,
            'usuario_creador'    => $venta->proforma?->usuarioCreador?->name ?? 'NO EXISTE',
            'preventista_name'   => $venta->preventista?->name ?? 'NO EXISTE',
            'tipoReporte'        => $tipoReporte,
            'observaciones'      => $venta->observaciones ?? 'VACÍO',
            'observaciones_logistica' => $venta->observaciones_logistica ?? 'VACÍO',
            'direccion_cliente'  => $venta->direccionCliente?->observaciones ?? 'SIN DIRECCIÓN',
        ]);

        // ✅ NUEVO (2026-06-02): Agregar tipoReporte a las opciones
        if ($tipoReporte === 'entrega') {
            $opciones['tipoReporte'] = 'entrega';
        }

        return $this->generarPDF('venta', $venta, $formato, $opciones);
    }

    /**
     * Imprimir Venta/Factura para Farmacias
     *
     * @param \App\Models\Venta $venta
     * @param string|null $formato
     * @param string|null $tipoReporte 'entrega' | null (para usar template de reporte de entrega)
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirVentaFarmacia($venta, ?string $formato = 'A4', ?string $tipoReporte = null, array $opciones = [])
    {
        // Cargar relaciones necesarias (igual que imprimirVenta)
        $venta->load([
            'cliente.localidad',
            'detalles.producto.stock.almacen',
            'usuario',
            'preventista',        // ✅ NUEVO: Cargar preventista directamente (preventista_id)
            'tipoPago',
            'tipoDocumento',
            'moneda',
            'estadoDocumento',
            'movimientoCaja.caja',
            'proforma.usuarioCreador',
            'direccionCliente',
            'accessToken',
        ]);

        // ✅ NUEVO (2026-04-23): Cargar componentes de combos en los detalles
        // Para cada detalle, si el producto es un combo, cargar sus items
        foreach ($venta->detalles as $detalle) {
            if ($detalle->producto->es_combo) {
                $detalle->load('producto.comboItems.producto');
            }
        }

        // ✅ NUEVO: Usar vista específica para farmacia si el formato es TICKET_80
        if ($formato === 'TICKET_80') {
            $opciones['vista_farmacia'] = 'impresion.ventas.ticket-80-farmacia';
        }

        // ✅ NUEVO (2026-06-02): Agregar tipoReporte a las opciones
        if ($tipoReporte === 'entrega') {
            $opciones['tipoReporte'] = 'entrega';
        }

        return $this->generarPDF('venta', $venta, $formato, $opciones);
    }

    /**
     * Imprimir Proforma/Cotización
     *
     * @param \App\Models\Proforma $proforma
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirProforma($proforma, ?string $formato = 'A4', array $opciones = [])
    {
        // Cargar relaciones necesarias
        $proforma->load([
            'cliente',
            'detalles.producto',
            'usuarioCreador',
            'usuarioAprobador',
            'preventista',
            'moneda',
            'estadoLogistica',
            'direccionSolicitada',
            'direccionConfirmada',
        ]);

        return $this->generarPDF('proforma', $proforma, $formato, $opciones);
    }

    /**
     * Imprimir Guía de Remisión/Envío
     *
     * @param \App\Models\Envio $envio
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirEnvio($envio, ?string $formato = 'A4', array $opciones = [])
    {
        // Cargar relaciones necesarias
        $envio->load([
            'venta.cliente',
            'venta.detalles.producto',
            'venta.usuario',
            'vehiculo',
            'chofer',
        ]);

        return $this->generarPDF('envio', $envio, $formato, $opciones);
    }

    /**
     * Imprimir Cuenta por Cobrar
     *
     * @param \App\Models\CuentaPorCobrar $cuentaPorCobrar
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirCuentaPorCobrar($cuentaPorCobrar, ?string $formato = 'A4', array $opciones = [])
    {
        \Log::info('📝 [ImpresionService::imprimirCuentaPorCobrar] INICIANDO', [
            'cuenta_id' => $cuentaPorCobrar->id,
            'formato' => $formato,
            'opciones' => $opciones,
        ]);

        try {
            // Cargar relaciones necesarias
            \Log::info('📝 [ImpresionService::imprimirCuentaPorCobrar] Cargando relaciones', [
                'cuenta_id' => $cuentaPorCobrar->id,
            ]);

            $cuentaPorCobrar->load([
                'cliente',
                'venta',
                'usuario',
                'pagos' => function ($query) {
                    $query->orderBy('created_at', 'desc')->limit(10);
                },
                'pagos.tipoPago',
            ]);

            \Log::info('✅ [ImpresionService::imprimirCuentaPorCobrar] Relaciones cargadas exitosamente', [
                'cuenta_id' => $cuentaPorCobrar->id,
                'tiene_cliente' => !!$cuentaPorCobrar->cliente,
                'tiene_venta' => !!$cuentaPorCobrar->venta,
                'tiene_usuario' => !!$cuentaPorCobrar->usuario,
                'cantidad_pagos' => $cuentaPorCobrar->pagos->count(),
            ]);

            return $this->generarPDF('cuenta-por-cobrar', $cuentaPorCobrar, $formato, $opciones);
        } catch (\Exception $e) {
            \Log::error('❌ [ImpresionService::imprimirCuentaPorCobrar] ERROR', [
                'cuenta_id' => $cuentaPorCobrar->id,
                'formato' => $formato,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            throw $e;
        }
    }

    /**
     * Imprimir Cuenta por Pagar
     *
     * @param \App\Models\CuentaPorPagar $cuentaPorPagar
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirCuentaPorPagar($cuentaPorPagar, ?string $formato = 'A4', array $opciones = [])
    {
        \Log::info('📝 [ImpresionService::imprimirCuentaPorPagar] INICIANDO', [
            'cuenta_id' => $cuentaPorPagar->id,
            'formato' => $formato,
            'opciones' => $opciones,
        ]);

        try {
            // Cargar relaciones necesarias
            \Log::info('📝 [ImpresionService::imprimirCuentaPorPagar] Cargando relaciones', [
                'cuenta_id' => $cuentaPorPagar->id,
            ]);

            $cuentaPorPagar->load([
                'compra.proveedor',
                'usuario',
            ]);

            \Log::info('✅ [ImpresionService::imprimirCuentaPorPagar] Relaciones cargadas exitosamente', [
                'cuenta_id' => $cuentaPorPagar->id,
                'tiene_compra' => !!$cuentaPorPagar->compra,
                'tiene_proveedor' => !!$cuentaPorPagar->compra?->proveedor,
                'tiene_usuario' => !!$cuentaPorPagar->usuario,
            ]);

            return $this->generarPDF('cuenta-por-pagar', $cuentaPorPagar, $formato, $opciones);
        } catch (\Exception $e) {
            \Log::error('❌ [ImpresionService::imprimirCuentaPorPagar] ERROR', [
                'cuenta_id' => $cuentaPorPagar->id,
                'formato' => $formato,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            throw $e;
        }
    }

    /**
     * Imprimir Egreso
     *
     * @param \App\Models\Egreso $egreso
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirEgreso($egreso, ?string $formato = 'A4', array $opciones = [])
    {
        \Log::info('📝 [ImpresionService::imprimirEgreso] INICIANDO', [
            'egreso_id' => $egreso->id,
            'formato' => $formato,
            'opciones' => $opciones,
        ]);

        try {
            // Cargar relaciones necesarias
            \Log::info('📝 [ImpresionService::imprimirEgreso] Cargando relaciones', [
                'egreso_id' => $egreso->id,
            ]);

            $egreso->load([
                'tipoOperacion',
                'usuario',
                'detalles.tipoOperacion',
                'detallesPago.tipoPago'
            ]);

            \Log::info('✅ [ImpresionService::imprimirEgreso] Relaciones cargadas exitosamente', [
                'egreso_id' => $egreso->id,
                'tiene_tipo_operacion' => !!$egreso->tipoOperacion,
                'tiene_usuario' => !!$egreso->usuario,
                'cantidad_detalles' => $egreso->detalles->count(),
            ]);

            return $this->generarPDF('egreso', $egreso, $formato, $opciones);
        } catch (\Exception $e) {
            \Log::error('❌ [ImpresionService::imprimirEgreso] ERROR', [
                'egreso_id' => $egreso->id,
                'formato' => $formato,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            throw $e;
        }
    }

    /**
     * Imprimir Ingreso
     *
     * @param \App\Models\Ingreso $ingreso
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirIngreso($ingreso, ?string $formato = 'A4', array $opciones = [])
    {
        try {
            $ingreso->load([
                'tipoOperacion',
                'usuario',
                'detalles.tipoOperacion',
            ]);

            return $this->generarPDF('ingreso', $ingreso, $formato, $opciones);
        } catch (\Exception $e) {
            \Log::error('[ImpresionService::imprimirIngreso] ERROR', [
                'ingreso_id' => $ingreso->id,
                'formato' => $formato,
                'error' => $e->getMessage(),
            ]);
            throw $e;
        }
    }

    /**
     * Imprimir Pago (Recibo de Pago)
     *
     * Imprime un comprobante de pago en formato TICKET_80 (por defecto) o A4
     *
     * @param \App\Models\Pago $pago
     * @param string|null $formato Formato de impresión (TICKET_80, A4, etc.) - default: TICKET_80
     * @param array $opciones Opciones adicionales
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirPago($pago, ?string $formato = 'TICKET_80', array $opciones = [])
    {
        \Log::info('📝 [ImpresionService::imprimirPago] INICIANDO', [
            'pago_id' => $pago->id,
            'formato' => $formato,
            'opciones' => $opciones,
        ]);

        try {
            // Cargar relaciones necesarias
            \Log::info('📝 [ImpresionService::imprimirPago] Cargando relaciones', [
                'pago_id' => $pago->id,
            ]);

            $pago->load([
                'usuario',
                'moneda',
                'tipoPago',
                'cuentaPorCobrar.cliente',
                'cuentaPorPagar.proveedor',
                'venta.cliente',
            ]);

            \Log::info('✅ [ImpresionService::imprimirPago] Relaciones cargadas exitosamente', [
                'pago_id' => $pago->id,
                'tiene_cuenta_por_cobrar' => !!$pago->cuentaPorCobrar,
                'tiene_cuenta_por_pagar' => !!$pago->cuentaPorPagar,
                'tiene_venta' => !!$pago->venta,
                'tiene_moneda' => !!$pago->moneda,
            ]);

            return $this->generarPDF('pago', $pago, $formato, $opciones);
        } catch (\Exception $e) {
            \Log::error('❌ [ImpresionService::imprimirPago] ERROR', [
                'pago_id' => $pago->id,
                'formato' => $formato,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            throw $e;
        }
    }

    /**
     * Imprimir Reporte
     *
     * @param string $tipoReporte Tipo específico de reporte (inventario, ventas, etc.)
     * @param mixed $datos Datos del reporte
     * @param string|null $formato
     * @param array $opciones
     * @return \Barryvdh\DomPDF\PDF
     */
    public function imprimirReporte(string $tipoReporte, $datos, ?string $formato = 'A4', array $opciones = [])
    {
        // Agregar tipo de reporte a las opciones
        $opciones['tipo_reporte'] = $tipoReporte;

        return $this->generarPDF('reporte', $datos, $formato, $opciones);
    }

    /**
     * Obtener lista de formatos disponibles para un tipo de documento
     *
     * @param string $tipoDocumento
     * @return \Illuminate\Support\Collection
     */
    public function obtenerFormatosDisponibles(string $tipoDocumento)
    {
        try {
            $plantillas = PlantillaImpresion::obtenerPorTipo($tipoDocumento);

            // Si no hay plantillas configuradas, retornar formatos por defecto
            if ($plantillas->isEmpty()) {
                // ✅ NUEVO (2026-06-02): Agregar formato REPORTE_ENTREGA solo para ventas
                $formatosDefecto = [
                    [
                        'formato' => 'A4',
                        'nombre' => 'Hoja Completa (A4)',
                        'descripcion' => 'Formato estándar A4',
                    ],
                    [
                        'formato' => 'TICKET_80',
                        'nombre' => 'Ticket 80mm',
                        'descripcion' => 'Impresora térmica 80mm',
                    ],
                    [
                        'formato' => 'TICKET_58',
                        'nombre' => 'Ticket 58mm',
                        'descripcion' => 'Impresora térmica 58mm',
                    ],
                ];

                // Agregar reporte de entrega solo para ventas
                if ($tipoDocumento === 'venta') {
                    $formatosDefecto[] = [
                        'formato' => 'REPORTE_ENTREGA',
                        'nombre' => 'Reporte de Entrega Completo',
                        'descripcion' => 'Reporte con confirmación de entrega e imágenes',
                    ];
                }

                return collect($formatosDefecto);
            }

            return $plantillas->map(fn($plantilla) => [
                'codigo' => $plantilla->codigo,
                'nombre' => $plantilla->nombre,
                'formato' => $plantilla->formato,
                'descripcion' => $plantilla->nombre,
                'es_default' => $plantilla->es_default,
            ]);
        } catch (Exception $e) {
            // En caso de error (tabla no existe, etc.), retornar formatos por defecto
            \Log::warning('Error al obtener formatos de impresión', [
                'tipo_documento' => $tipoDocumento,
                'error' => $e->getMessage(),
            ]);

            $formatosDefecto = [
                [
                    'formato' => 'A4',
                    'nombre' => 'Hoja Completa (A4)',
                    'descripcion' => 'Formato estándar A4',
                ],
                [
                    'formato' => 'TICKET_80',
                    'nombre' => 'Ticket 80mm',
                    'descripcion' => 'Impresora térmica 80mm',
                ],
            ];

            // ✅ NUEVO (2026-06-02): Agregar formato REPORTE_ENTREGA solo para ventas
            if ($tipoDocumento === 'venta') {
                $formatosDefecto[] = [
                    'formato' => 'REPORTE_ENTREGA',
                    'nombre' => 'Reporte de Entrega Completo',
                    'descripcion' => 'Reporte con confirmación de entrega e imágenes',
                ];
            }

            return collect($formatosDefecto);
        }
    }

    /**
     * Obtener todas las fuentes disponibles para impresoras térmicas
     *
     * @return array
     */
    public function obtenerFuentesDisponibles(): array
    {
        return self::FUENTES_TERMICAS;
    }

    /**
     * Obtener la fuente actual según configuración
     * Por defecto retorna 'consolas'
     *
     * @param string $fuente Nombre de la fuente (consolas, courier, ocr-a, roboto-mono, monospace)
     * @return array|null
     */
    public function obtenerFuente(string $fuente = 'consolas'): ?array
    {
        return self::FUENTES_TERMICAS[$fuente] ?? self::FUENTES_TERMICAS['consolas'];
    }

    /**
     * Cambiar empresa activa para impresión (útil para multi-tenant)
     *
     * @param Empresa $empresa
     * @return self
     */
    public function conEmpresa(Empresa $empresa): self
    {
        $this->empresa = $empresa;
        return $this;
    }

    /**
     * Convertir URL de logo a data URI base64
     *
     * @param string|null $logoUrl URL de la imagen (ej: /storage/logos/logo.png)
     * @return string|null Data URI para uso en HTML/CSS
     */
    /**
     * Copia del logo reducida a 400 px de lado mayor (PNG, con transparencia), guardada en caché.
     * En los documentos el logo mide a lo sumo ~120 pt, así que 400 px alcanzan incluso para A4 (~240 ppp);
     * un logo original de varios MB hacía que cada PDF tardara ~3 s y pesara más de 1 MB.
     * Si no se puede reducir (formato no soportado, sin GD), devuelve la ruta original.
     */
    private function logoReducido(string $ruta): string
    {
        $ladoMax = 400;

        try {
            $extension = strtolower(pathinfo($ruta, PATHINFO_EXTENSION));
            if (! in_array($extension, ['png', 'jpg', 'jpeg', 'gif', 'webp'], true) || ! function_exists('imagecreatefromstring')) {
                return $ruta;
            }

            [$ancho, $alto] = getimagesize($ruta) ?: [0, 0];
            if ($ancho <= $ladoMax && $alto <= $ladoMax) {
                return $ruta;
            }

            $dir = storage_path('app/cache/logos');
            $destino = $dir . '/' . hash('xxh128', $ruta . '|' . filemtime($ruta) . '|' . $ladoMax) . '.png';
            if (is_file($destino)) {
                return $destino;
            }

            $origen = imagecreatefromstring(file_get_contents($ruta));
            if (! $origen) {
                return $ruta;
            }

            $escala = $ladoMax / max($ancho, $alto);
            $nuevoAncho = max(1, (int) round($ancho * $escala));
            $nuevoAlto  = max(1, (int) round($alto * $escala));

            $reducida = imagecreatetruecolor($nuevoAncho, $nuevoAlto);
            imagealphablending($reducida, false);
            imagesavealpha($reducida, true);
            imagefill($reducida, 0, 0, imagecolorallocatealpha($reducida, 0, 0, 0, 127));
            imagecopyresampled($reducida, $origen, 0, 0, 0, 0, $nuevoAncho, $nuevoAlto, $ancho, $alto);

            if (! is_dir($dir)) {
                mkdir($dir, 0775, true);
            }
            imagepng($reducida, $destino, 9);
            imagedestroy($origen);
            imagedestroy($reducida);

            return $destino;
        } catch (\Throwable $e) {
            \Log::warning('No se pudo reducir el logo para impresión', ['ruta' => $ruta, 'error' => $e->getMessage()]);

            return $ruta;
        }
    }

    private function logoToBase64(?string $logoUrl): ?string
    {
        if (!$logoUrl) {
            return null;
        }

        try {
            // Si ya es un data URI, devolverlo tal cual
            if (str_starts_with($logoUrl, 'data:')) {
                return $logoUrl;
            }

            // Resolver la ruta absoluta
            $logoPath = public_path($logoUrl);

            if (!file_exists($logoPath)) {
                \Log::warning('Logo no encontrado: ' . $logoPath);
                return null;
            }

            $logoPath  = $this->logoReducido($logoPath);
            $imageData = file_get_contents($logoPath);
            $base64 = base64_encode($imageData);

            // Detectar el tipo MIME desde la extensión del archivo
            $extension = strtolower(pathinfo($logoPath, PATHINFO_EXTENSION));
            $mimeTypes = [
                'png' => 'image/png',
                'jpg' => 'image/jpeg',
                'jpeg' => 'image/jpeg',
                'gif' => 'image/gif',
                'webp' => 'image/webp',
                'svg' => 'image/svg+xml',
            ];
            $mimeType = $mimeTypes[$extension] ?? 'image/png';

            return "data:{$mimeType};base64,{$base64}";
        } catch (Exception $e) {
            \Log::warning('Error al convertir logo a base64', [
                'error' => $e->getMessage(),
                'logo_url' => $logoUrl
            ]);
            return null;
        }
    }
}
