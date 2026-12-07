<?php
namespace App\Http\Controllers;

use App\Models\AperturaCaja;
use App\Models\AuditoriaCaja;
use App\Models\Caja;
use App\Models\CierreCaja;
use App\Models\CierreDiarioGeneral;
use App\Models\ComprobanteMovimiento;
use App\Models\EstadoCierre;
use App\Models\MovimientoCaja;
use App\Models\TipoPago;
use App\Models\TipoOperacionCaja;
use App\Models\User;
use App\Services\CierreCajaService;
use App\Services\DesgloseMovimientoCajaService;
use App\Services\ExcelExportService;
use App\Services\MovimientoCajaService;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

class CajaController extends Controller
{
    private ExcelExportService $excelExportService;
    private MovimientoCajaService $movimientoCajaService;
    private CierreCajaService $cierreCajaService;
    private DesgloseMovimientoCajaService $desgloseService;

    public function __construct(
        ExcelExportService $excelExportService,
        MovimientoCajaService $movimientoCajaService,
        CierreCajaService $cierreCajaService,
        DesgloseMovimientoCajaService $desgloseService
    )
    {
        $this->excelExportService    = $excelExportService;
        $this->movimientoCajaService = $movimientoCajaService;
        $this->cierreCajaService     = $cierreCajaService;
        $this->desgloseService       = $desgloseService;

        $this->middleware('permission:cajas.index')->only('index');
        $this->middleware('permission:cajas.show')->only('estadoCajas');
        $this->middleware('permission:cajas.abrir')->only('abrirCaja');
        $this->middleware('permission:cajas.cerrar')->only('cerrarCaja');
        $this->middleware('permission:cajas.transacciones')->only('movimientosDia', 'movimientosApertura');
        $this->middleware('permission:cajas.corregir')->only('corregirCierre');
    }

    /**
     * ¿Puede el usuario autenticado ver u operar la caja de $usuario?
     * Sí si es su propia caja, o si es admin de la MISMA empresa. El Super Admin (plataforma) puede ver cualquiera.
     * Las tablas de cajas no tienen empresa_id: la empresa se toma del usuario dueño de la caja.
     */
    private function puedeGestionarCajaDe(?\App\Models\User $usuario): bool
    {
        $actual = Auth::user();
        if (! $usuario || ! $actual) {
            return false;
        }
        if ((int) $usuario->id === (int) $actual->id || $actual->hasRole('Super Admin')) {
            return true;
        }

        return $actual->hasRole(['admin', 'Admin'])
            && $actual->empresa_id !== null
            && (int) $usuario->empresa_id === (int) $actual->empresa_id;
    }

    private function autorizarCajaDe(?\App\Models\User $usuario): void
    {
        abort_unless($this->puedeGestionarCajaDe($usuario), 403, 'No tienes permiso para ver las cajas de este usuario');
    }

    /**
     * Mostrar dashboard de cajas
     *
     * ✅ MODIFICADO: Soporta tres contextos:
     * 1. $aperturaCaja viene (vía route model binding): mostrar esa apertura específica (admin)
     * 2. $userId viene: mostrar caja actual del usuario (admin viendo cualquier usuario)
     * 3. Ni aperturaCaja ni userId: mostrar caja del usuario autenticado (personal)
     */
    public function index(AperturaCaja $aperturaCaja = null, $userId = null)
    {
        $usuarioAutenticado = Auth::user();

        // ✅ NUEVO: Determinar el contexto y usuario destino
        if ($aperturaCaja) {
            // Admin viendo caja de otro usuario vía apertura específica (de su empresa)
            $this->autorizarCajaDe($aperturaCaja->usuario);
            $usuarioDestino = $aperturaCaja->usuario;
            $cajaAbiertaHoy = $aperturaCaja;
        } elseif ($userId) {
            // Admin viendo caja de otro usuario vía user_id (de su empresa)
            $usuarioDestino = \App\Models\User::findOrFail($userId);
            $this->autorizarCajaDe($usuarioDestino);
            $cajaAbiertaHoy = AperturaCaja::where('user_id', $usuarioDestino->id)
                ->whereDoesntHave('cierre')
                ->with(['caja', 'cierre'])
                ->latest('fecha')
                ->first();
        } else {
            // Usuario viendo su propia caja
            $usuarioDestino = $usuarioAutenticado;
            $cajaAbiertaHoy = AperturaCaja::where('user_id', $usuarioDestino->id)
                ->whereDoesntHave('cierre')
                ->with(['caja', 'cierre'])
                ->latest('fecha')
                ->first();
        }

        // Obtener cajas disponibles del usuario destino
        $cajas = Caja::where('user_id', $usuarioDestino->id)
            ->activas()
            ->get();

        // Obtener movimientos de la apertura si hay caja abierta
        $movimientosHoy = [];
        if ($cajaAbiertaHoy) {
            $movimientosHoy = MovimientoCaja::where('caja_id', $cajaAbiertaHoy->caja_id)
                ->where('user_id', $usuarioDestino->id)
                ->where('fecha', '>=', $cajaAbiertaHoy->fecha)
                ->with(['tipoOperacion', 'tipoPago', 'comprobantes', 'usuario', 'venta' => function($q) {
                    $q->select('id', 'numero', 'estado_documento_id', 'tipo_entrega', 'total', 'monto_pagado', 'monto_pendiente', 'requiere_envio', 'cliente_id'); // ✅ Agregar requiere_envio
                }, 'venta.estadoDocumento', 'venta.cliente:id,nombre', 'pago:id,estado', 'egreso' => function($q) { // venta.cliente: buscador y Excel de movimientos
                    $q->select('id', 'numero', 'estado_documento_id'); // ✅ Cargar egreso con estado_documento_id
                }, 'egreso.estadoDocumento']) // ✅ Cargar estado_documento del egreso (2026-08-08)
                ->orderBy('id', 'desc')  // ✅ ACTUALIZADO: Ordenar por ID descendente
                ->get()
                // ✅ ACTUALIZADO (2026-03-09): Filtrar movimientos - Incluir VENTA APROBADA y ANULADA
                ->filter(function($mov) {
                    // Si es VENTA o CREDITO, incluir si están APROBADAS o ANULADAS
                    if (in_array($mov->tipoOperacion?->codigo, ['VENTA', 'CREDITO'])) {
                        return in_array($mov->venta?->estadoDocumento?->codigo, ['APROBADO', 'ANULADO']);
                    }
                    // Otros tipos (PAGO, GASTOS, etc.) se incluyen siempre
                    return true;
                })
                // Del cliente solo se usa el nombre: sin esto, los campos calculados de crédito de Cliente
                // ($appends) hacían ~4.000 consultas al serializar los movimientos del día
                ->each(fn ($mov) => $mov->venta?->cliente?->setAppends([]))
                ->values(); // ✅ Reindexar array después de filter
        }

        // Historial de aperturas del usuario destino: las últimas 50, o las de un rango de fechas
        // (historial_desde/hasta) para poder consultar meses anteriores.
        $historialDesde = request()->date('historial_desde');
        $historialHasta = request()->date('historial_hasta');

        // Ventas aprobadas/anuladas de cada apertura (en su caja, entre la apertura y el cierre o ahora)
        // como subconsultas: antes eran 2 consultas por fila. Se usa ventas.created_at porque ventas.fecha
        // es solo el día: contaba todas las ventas de ese día en la caja aunque fueran de otra apertura.
        $conteoVentas = fn (array $codigos) => DB::table('ventas')
            ->join('estados_documento', 'ventas.estado_documento_id', '=', 'estados_documento.id')
            ->whereColumn('ventas.caja_id', 'aperturas_caja.caja_id')
            ->whereColumn('ventas.created_at', '>=', 'aperturas_caja.fecha')
            ->whereRaw('ventas.created_at <= COALESCE((SELECT c.created_at FROM cierres_caja c WHERE c.apertura_caja_id = aperturas_caja.id ORDER BY c.id LIMIT 1), LOCALTIMESTAMP)')
            ->whereIn('estados_documento.codigo', $codigos)
            ->selectRaw('COUNT(*)');

        $historicoAperturas = AperturaCaja::where('user_id', $usuarioDestino->id)
            ->with(['caja', 'cierre'])
            ->select('aperturas_caja.*')
            ->selectSub($conteoVentas(['APROBADO', 'APROBADA']), 'ventas_aprobadas_count')
            ->selectSub($conteoVentas(['ANULADO']), 'ventas_anuladas_count')
            ->when($historialDesde, fn ($q) => $q->whereDate('fecha', '>=', $historialDesde))
            ->when($historialHasta, fn ($q) => $q->whereDate('fecha', '<=', $historialHasta))
            ->orderBy('id', 'desc')  // ✅ ACTUALIZADO: Ordenar por ID descendente
            ->limit($historialDesde || $historialHasta ? 500 : 50)
            ->get()
            ->map(function ($apertura) {
                $ventasAprobadas = (int) $apertura->ventas_aprobadas_count;
                $ventasAnuladas  = (int) $apertura->ventas_anuladas_count;

                return [
                    'id'                     => $apertura->id,
                    'caja_id'                => $apertura->caja_id,
                    'caja_nombre'            => $apertura->caja->nombre ?? 'Sin caja',
                    'fecha_apertura'         => $apertura->fecha,
                    'monto_apertura'         => $apertura->monto_apertura,
                    'observaciones_apertura' => $apertura->observaciones,
                    'fecha_cierre'           => $apertura->cierre?->created_at,
                    'monto_esperado'         => $apertura->cierre?->monto_esperado,
                    'monto_real'             => $apertura->cierre?->monto_real,
                    'diferencia'             => $apertura->cierre?->diferencia,
                    'observaciones_cierre'   => $apertura->cierre?->observaciones,
                    'estado'                 => $apertura->cierre ? 'Cerrada' : 'Abierta',
                    'estado_cierre'          => $apertura->cierre?->estado,
                    'vendidas_aprobadas'     => $ventasAprobadas,
                    'vendidas_anuladas'      => $ventasAnuladas,
                ];
            });

        // ✅ REFACTORIZADO: Simplificado - Solo enviar datos esenciales al frontend
        $datosResumen = null;

        // ✅ CORREGIDO (2026-02-11): Calcular SIEMPRE si hay caja (incluso sin movimientos)
        if ($cajaAbiertaHoy) {
            $datosCalculados = $this->cierreCajaService->calcularDatos($cajaAbiertaHoy);

            // Extraer sumatorias principales
            $montoApertura = (float) $cajaAbiertaHoy->monto_apertura;
            $totalVentas = (float) $datosCalculados['totalVentas'];  // Todas las ventas APROBADAS
            // ✅ CORREGIDO (2026-04-30): Usar sumatorialAnulaciones (que usa calcularVentasAnuladas)
            $ventasAnuladas = (float) ($datosCalculados['sumatorialAnulaciones'] ?? 0);
            $pagosCredito = (float) $datosCalculados['detalleEfectivo']['pagos_credito'];

            // ✅ NUEVO: Obtener TODAS las ventas a crédito DE ESTA CAJA (ya calculadas en datosCalculados)
            $ventasCreditoTotales = (float) ($datosCalculados['sumatorialVentasCredito'] ?? 0);

            // 🔍 DEBUG: Verificar qué se está devolviendo
            Log::info('🔍 [CajaController] DEBUG sumatorialVentasCredito:', [
                'sumatorialVentasCredito' => $ventasCreditoTotales,
                'datosCalculados_keys' => array_keys($datosCalculados),
                'datos_ref' => $datosCalculados['datosReferenciales'] ?? [],
            ]);

            // ✅ CORREGIDO (2026-02-11): Usar sumatorias individuales en lugar de salidas_reales
            // ✅ ACTUALIZADO (2026-02-20): Incluir COMPRA en totalEgresos
            $sumatorialGastos = (float) ($datosCalculados['sumatorialGastos'] ?? 0);
            $sumatorialPagosSueldo = (float) ($datosCalculados['sumatorialPagosSueldo'] ?? 0);
            $sumatorialAnticipos = (float) ($datosCalculados['sumatorialAnticipos'] ?? 0);
            $sumatorialCompras = (float) ($datosCalculados['sumatorialCompras'] ?? 0);

            // ✅ ACTUALIZADO (2026-04-30): Usar datos del servicio CON fallback para ventas antiguas
            // El servicio ya calcula esto con soporte para ventas sin detalles_pago_venta
            $detallesPagosVentaPorTipo = $datosCalculados['detallesPagosVentaPorTipo'] ?? [];

            // Transformar formato para compatibilidad con frontend
            $detallesPagoDesglosado = [];
            $totalDetallesPago = 0;  // ✅ SOLO EFECTIVO + TRANSFERENCIA

            foreach ($detallesPagosVentaPorTipo as $tipo => $datos) {
                $detallesPagoDesglosado[] = [
                    'tipo'     => $tipo,
                    'codigo'   => $datos['codigo'] ?? '',
                    'total'    => (float) ($datos['total'] ?? 0),
                    'cantidad' => (int) ($datos['cantidad'] ?? 0),
                ];

                // ✅ ACTUALIZADO (2026-05-03): totalDetallesPago SOLO suma EFECTIVO + TRANSFERENCIA
                // El crédito se suma aparte en $pagosCredito
                $codigo = $datos['codigo'] ?? '';
                if (in_array($codigo, ['EFECTIVO', 'TRANSFERENCIA/QR'])) {
                    $totalDetallesPago += (float) ($datos['total'] ?? 0);
                }
            }

            Log::info('💳 [CajaController@index] Detalles de pago (CON FALLBACK):', [
                'apertura_id' => $cajaAbiertaHoy->id,
                'detalles_count' => count($detallesPagoDesglosado),
                'total_pagos_efectivo_transferencia' => $totalDetallesPago,  // ✅ SOLO EFECTIVO + TRANSFERENCIA
                'detalles_completos' => $detallesPagosVentaPorTipo,
            ]);

            // ✅ CORREGIDO (2026-03-06): Usar SOLO ventas de efectivo, no totalVentas (que incluye crédito)
            $ventasEfectivo = (float) ($datosCalculados['sumatorialVentasEfectivo'] ?? 0);

            // ✅ NUEVO (2026-03-09): Obtener sumatoria de SERVICIO para incluir en totalIngresos
            $sumatorialServicio = (float) ($datosCalculados['sumatorialServicio'] ?? 0);

            // ✅ FÓRMULA CORRECTA (2026-05-04): Calcular ingresos REALES (dinero que entra en caja)
            // totalDetallesPago = SOLO EFECTIVO + TRANSFERENCIA (desde detalles_pago_venta)
            // pagosCredito = PAGOS DE CRÉDITO (dinero que entra al cobrar deudas) ✅ ES DINERO REAL
            // sumatorialServicio = Servicios
            //
            // ⚠️ NO incluir:
            // - Ventas con tipo_pago = CRÉDITO (son promesas, no dinero real)
            // - Vueltos (cambios) - NO afectan a los totales, son transparentes
            //
            // Total Ingresos = (EFECTIVO + TRANSFERENCIA) + Pagos CxC + Servicios
            $totalIngresos = $totalDetallesPago + $pagosCredito + $sumatorialServicio;
            // ✅ Usar totalEgresos calculado por CierreCajaService (incluye GASTOS + PAGO_SUELDO + ANTICIPO + COMPRA)
            $totalEgresos = (float) ($datosCalculados['totalEgresos'] ?? 0);
            $efectivoEsperado = $montoApertura + $totalIngresos - $totalEgresos;

            // Construir listado de ventas por tipo de pago (solo aprobadas)
            $ventasPorTipoPago = [];
            $movimientosPorTipo = $datosCalculados['movimientosPorTipoPago'] ?? [];
            foreach ($movimientosPorTipo as $tipo => $datos) {
                $ventasPorTipoPago[] = [
                    'tipo'  => $tipo,
                    'total' => (float) ($datos['total'] ?? 0),
                    'cantidad' => (int) ($datos['cantidad'] ?? 0),
                ];
            }

            // ✅ NUEVO: Construir listado de pagos a crédito por tipo de pago
            $pagosCreditoPorTipoPago = $datosCalculados['pagosCreditoPorTipoPago'] ?? [];

            // ✅ NUEVO: Calcular sumatoria de pagos a crédito por tipo de pago
            $sumatoriaPagosCreditoPorTipo = [];
            $totalPagosCreditoPorTipos = 0;
            foreach ($pagosCreditoPorTipoPago as $pago) {
                $sumatoriaPagosCreditoPorTipo[] = [
                    'tipo'  => $pago['tipo'] ?? 'Sin tipo',
                    'total' => (float) ($pago['total'] ?? 0),
                    'cantidad' => (int) ($pago['cantidad'] ?? 0),
                ];
                $totalPagosCreditoPorTipos += (float) ($pago['total'] ?? 0);
            }

            // ✅ Obtener anulaciones del servicio (referencial)
            $sumatorialAnulaciones = (float) ($datosCalculados['sumatorialAnulaciones'] ?? 0);

            // ✅ NUEVO (2026-02-20): Obtener sumatoria de compras del servicio
            $sumatorialCompras = (float) ($datosCalculados['sumatorialCompras'] ?? 0);

            // ✅ NUEVO (2026-03-09): Obtener sumatoria de DEVOLUCION
            $sumatorialDevoluciones = (float) ($datosCalculados['sumatorialDevoluciones'] ?? 0);

            // ✅ ACTUALIZADO (2026-05-04): Vueltos NO afectan los cálculos
            // Se obtienen del servicio pero no se restan ni se suman a nada
            $sumatorialVueltos = (float) ($datosCalculados['sumatorialVueltos'] ?? 0);

            // ✅ NUEVO (2026-06-20): Obtener desglose DINÁMICO de ingresos y egresos
            // Esto permite mostrar automáticamente nuevos tipos como DEVOLUCION-INGRESO sin cambiar código
            $cierreCajaService = app(CierreCajaService::class);
            $desgloseIngresos = $cierreCajaService->obtenerDesgloseIngresos($cajaAbiertaHoy);
            $desgloseEgresos = $cierreCajaService->obtenerDesgloseEgresos($cajaAbiertaHoy);

            // ✅ REFACTORIZADO (2026-06-20): Recalcular totalIngresos y totalEgresos sumando dinámicamente desde desgloses
            // Esto asegura que DEVOLUCION-INGRESO y otros tipos se incluyan automáticamente
            $totalIngresosCalculado = 0;
            foreach ($desgloseIngresos as $ingreso) {
                $totalIngresosCalculado += (float) ($ingreso['total'] ?? 0);
            }

            $totalEgresosCalculado = 0;
            foreach ($desgloseEgresos as $egreso) {
                $totalEgresosCalculado += (float) ($egreso['total'] ?? 0);
            }

            // ✅ Usar los totales recalculados dinámicamente
            $totalIngresosFinal = $totalIngresosCalculado;
            $totalEgresosFinal = $totalEgresosCalculado;

            // Recalcular efectivoEsperado usando los totales dinámicos
            $efectivoEsperadoFinal = $montoApertura + $totalIngresosFinal - $totalEgresosFinal;

            Log::info('💰 [CajaController] Totales recalculados dinámicamente', [
                'apertura_id'           => $cajaAbiertaHoy->id,
                'totalIngresos_anterior' => $totalIngresos,
                'totalIngresos_nuevo'   => $totalIngresosFinal,
                'totalEgresos_anterior' => $totalEgresos,
                'totalEgresos_nuevo'    => $totalEgresosFinal,
                'efectivoEsperado_anterior' => $efectivoEsperado,
                'efectivoEsperado_nuevo' => $efectivoEsperadoFinal,
                'desgloseIngresos_count' => count($desgloseIngresos),
                'desgloseEgresos_count' => count($desgloseEgresos),
            ]);

            $datosResumen = [
                'apertura'              => $montoApertura,
                'totalVentas'           => $totalVentas,           // Suma TODAS las ventas aprobadas
                'ventasAnuladas'        => $ventasAnuladas,        // Suma separada de anuladas (referencial)
                'pagosCredito'          => $pagosCredito,          // Suma de pagos de CxC
                'ventasCreditoTotales'  => $ventasCreditoTotales,  // ✅ NUEVO: TODAS las ventas a crédito (histórico)
                'totalSalidas'          => $totalEgresosFinal,     // ✅ REFACTORIZADO: Usa total dinámico
                'totalIngresos'         => $totalIngresosFinal,    // ✅ REFACTORIZADO: Usa total dinámico (incluye DEVOLUCION-INGRESO)
                'totalEgresos'          => $totalEgresosFinal,     // ✅ REFACTORIZADO: Usa total dinámico
                'efectivoEsperado'      => $efectivoEsperadoFinal, // ✅ REFACTORIZADO: Usa total dinámico
                'ventasPorTipoPago'     => $detallesPagoDesglosado, // ✅ ACTUALIZADO: Ahora usa detalles_pago_venta (datos REALES)
                'pagosCreditoPorTipoPago' => $sumatoriaPagosCreditoPorTipo,  // Desglose de pagos de crédito por tipo de pago
                'totalPagosCreditoPorTipos' => (float) $totalPagosCreditoPorTipos,  // ✅ NUEVO: Sumatoria total de pagos por tipos
                // ✅ NUEVO: Desglose de salidas
                'sumatorialGastos'      => $sumatorialGastos,
                'sumatorialPagosSueldo' => $sumatorialPagosSueldo,
                'sumatorialAnticipos'   => $sumatorialAnticipos,
                'sumatorialDevoluciones'=> $sumatorialDevoluciones, // ✅ NUEVO (2026-03-09): Devoluciones
                'sumatorialServicio'    => $sumatorialServicio,     // ✅ NUEVO (2026-03-09): Servicios
                'sumatorialCompras'     => $sumatorialCompras,      // ✅ NUEVO (2026-02-20): Compras a proveedores
                'sumatorialAnulaciones' => $sumatorialAnulaciones,
                'sumatorialVueltos'     => (float) ($datosCalculados['sumatorialVueltos'] ?? 0),  // ✅ NUEVO (2026-05-03): Vueltos/cambios
                // ✅ NUEVO: Desglose de pagos desglosados por tipo de pago
                'detallesPagoDesglosado' => $detallesPagoDesglosado,
                'totalDetallesPago'     => (float) $totalDetallesPago,
                // ✅ NUEVO (2026-06-20): Desglose DINÁMICO de ingresos y egresos por tipo
                'desgloseIngresos'      => $desgloseIngresos,      // Ingresos agrupados por tipo_operacion.codigo
                'desgloseEgresos'       => $desgloseEgresos,       // Egresos agrupados por tipo_operacion.codigo
            ];

            Log::info('💰 [CajaController] Resumen de caja calculado (con totales dinámicos)', [
                'apertura_id'               => $cajaAbiertaHoy->id,
                'totalVentas'               => $totalVentas,
                'ventasAnuladas'            => $ventasAnuladas,
                'pagosCredito'              => $pagosCredito,
                'totalEgresos'              => $totalEgresosFinal,
                'totalIngresos'             => $totalIngresosFinal,
                'efectivoEsperado'          => $efectivoEsperadoFinal,
                'desgloseIngresos_count'    => count($desgloseIngresos),
                'desgloseEgresos_count'     => count($desgloseEgresos),
            ]);
        }

        // ✅ NUEVO: Calcular desglose de movimientos por tipo de pago (Efectivo vs Transferencia)
        $desgloseMovimientos = $cajaAbiertaHoy
            ? $this->desgloseService->obtenerDesgloseMovimientos($cajaAbiertaHoy)
            : null;

        return Inertia::render('Cajas/Index', [
            'cajas'                     => $cajas,
            'cajaAbiertaHoy'            => $cajaAbiertaHoy,
            'movimientosHoy'            => $movimientosHoy,
            'historicoAperturas'        => $historicoAperturas,
            'historialFiltro'           => [
                'desde' => $historialDesde?->toDateString(),
                'hasta' => $historialHasta?->toDateString(),
            ],
            'usuarioDestino'            => $usuarioDestino,
            'datosResumen'              => $datosResumen,  // ✅ Datos simplificados de caja
            // ✅ NUEVO: Propiedades desanidadas de datosResumen para compatibilidad con frontend
            'ventasPorTipoPago'         => $datosResumen ? $datosResumen['ventasPorTipoPago'] ?? [] : [],
            'ventasTotales'             => $datosResumen ? $datosResumen['totalVentas'] ?? 0 : 0,
            'ventasAnuladas'            => $datosResumen ? $datosResumen['ventasAnuladas'] ?? 0 : 0,
            'ventasCredito'             => $datosResumen ? $datosResumen['datosReferenciales']['ventas_credito'] ?? 0 : 0,
            'ventasCreditoTotales'      => $datosResumen ? $datosResumen['ventasCreditoTotales'] ?? 0 : 0,  // ✅ NUEVO
            'sumatorialCompras'         => $datosResumen ? $datosResumen['sumatorialCompras'] ?? 0 : 0,  // ✅ NUEVO (2026-02-20)
            // ✅ ACTUALIZADO (2026-04-30): Agregar todos los egresos desglosados que faltaban
            'sumatorialGastos'          => $datosResumen ? $datosResumen['sumatorialGastos'] ?? 0 : 0,
            'sumatorialPagosSueldo'     => $datosResumen ? $datosResumen['sumatorialPagosSueldo'] ?? 0 : 0,
            'sumatorialAnticipos'       => $datosResumen ? $datosResumen['sumatorialAnticipos'] ?? 0 : 0,
            'sumatorialDevoluciones'    => $datosResumen ? $datosResumen['sumatorialDevoluciones'] ?? 0 : 0,
            'sumatorialServicio'        => $datosResumen ? $datosResumen['sumatorialServicio'] ?? 0 : 0,
            'sumatorialVueltos'         => $datosResumen ? $datosResumen['sumatorialVueltos'] ?? 0 : 0,  // ✅ NUEVO (2026-05-03)
            // ✅ NUEVO: Desglose de pagos por tipo de pago (detalles_pago_venta)
            'detallesPagoDesglosado'    => $datosResumen ? $datosResumen['detallesPagoDesglosado'] ?? [] : [],
            'totalDetallesPago'         => $datosResumen ? $datosResumen['totalDetallesPago'] ?? 0 : 0,
            // ✅ NUEVO (2026-06-20): Desglose dinámico de ingresos y egresos
            'desgloseIngresos'          => $datosResumen ? $datosResumen['desgloseIngresos'] ?? [] : [],
            'desgloseEgresos'           => $datosResumen ? $datosResumen['desgloseEgresos'] ?? [] : [],
            // ✅ NUEVO (2026-07-24): Desglose de movimientos por tipo de pago (Efectivo vs Transferencia)
            'desgloseMovimientos'       => $desgloseMovimientos,
        ]);
    }

    /**
     * Abrir caja para el día actual
     * ✅ MODIFICADO: Soporta abrir caja del usuario o de otro usuario (si es admin)
     */
    public function abrirCaja(Request $request, $userId = null)
    {
        $request->validate([
            'caja_id'                      => 'required|exists:cajas,id',
            'monto_apertura_efectivo'      => 'nullable|numeric|min:0',
            'monto_apertura_transferencia' => 'nullable|numeric|min:0',
            'observaciones'                => 'nullable|string|max:500',
        ]);

        $usuarioAutenticado = Auth::user();
        $usuarioDestino     = $userId ? \App\Models\User::findOrFail($userId) : $usuarioAutenticado;

        // ✅ VALIDACIÓN: Si es otro usuario, debe ser admin de su misma empresa
        $this->autorizarCajaDe($usuarioDestino);

        try {
            DB::beginTransaction();

            // ✅ MODIFICADO: Permitir múltiples aperturas/cierres por día
            // Solo valida que no haya una caja abierta SIN CERRAR (sin importar la fecha)
            $cajaAbiertaSinCerrar = AperturaCaja::where('user_id', $usuarioDestino->id)
                ->whereDoesntHave('cierre')
                ->first();

            if ($cajaAbiertaSinCerrar) {
                return back()->withErrors([
                    'caja' => 'El usuario ya tiene una caja abierta sin cerrar. Ciérrala primero.',
                ]);
            }

            // Verificar que la caja esté disponible
            $caja = Caja::findOrFail($request->caja_id);

            // La caja física debe ser de la misma empresa que el cajero (caja_id llega del formulario)
            if ((int) $caja->usuario?->empresa_id !== (int) $usuarioDestino->empresa_id) {
                return back()->withErrors([
                    'caja' => 'La caja seleccionada no pertenece a tu empresa.',
                ]);
            }

            if (! $caja->activa) {
                return back()->withErrors([
                    'caja' => 'La caja seleccionada no está activa.',
                ]);
            }

            // Calcular montos
            $montoEfectivo = (float) ($request->monto_apertura_efectivo ?? 0);
            $montoTransferencia = (float) ($request->monto_apertura_transferencia ?? 0);
            $montoTotal = $montoEfectivo + $montoTransferencia;

            // ✅ DEBUGGING: Log de montos recibidos
            Log::info('💰 [abrirCaja] Montos recibidos del frontend', [
                'monto_apertura_efectivo' => $request->monto_apertura_efectivo,
                'monto_apertura_transferencia' => $request->monto_apertura_transferencia,
                'monto_efectivo_calculado' => $montoEfectivo,
                'monto_transferencia_calculado' => $montoTransferencia,
                'monto_total' => $montoTotal,
            ]);

            // Crear apertura de caja
            $apertura = AperturaCaja::create([
                'caja_id'        => $request->caja_id,
                'user_id'        => $usuarioDestino->id,
                'fecha'          => now(),
                'monto_apertura' => $montoTotal,  // ✅ NUEVO: Total de ambos tipos de pago
                'observaciones'  => $request->observaciones,
            ]);

            // Obtener tipo de operación APERTURA
            $tipoOperacion = TipoOperacionCaja::where('codigo', 'APERTURA')->first();

            // ✅ NUEVO: Crear movimiento para EFECTIVO (si hay monto)
            if ($montoEfectivo > 0 && $tipoOperacion) {
                $tipoPagoEfectivo = \App\Models\TipoPago::where('codigo', 'EFECTIVO')->first();

                MovimientoCaja::create([
                    'caja_id'           => $request->caja_id,
                    'user_id'           => $usuarioDestino->id,
                    'apertura_caja_id'  => $apertura->id,
                    'tipo_operacion_id' => $tipoOperacion->id,
                    'tipo_pago_id'      => $tipoPagoEfectivo?->id,
                    'numero_documento'  => 'APERTURA-EFECT-' . date('Ymd') . '-' . $usuarioDestino->id,
                    'descripcion'       => 'Apertura de caja (Efectivo) - ' . $caja->nombre,
                    'monto'             => $montoEfectivo,
                    'fecha'             => now(),
                ]);
            }

            // ✅ NUEVO: Crear movimiento para TRANSFERENCIA/QR (si hay monto)
            if ($montoTransferencia > 0 && $tipoOperacion) {
                // ✅ CORREGIDO: Buscar por código exacto 'TRANSFERENCIA/QR'
                $tipoPagoTransferencia = \App\Models\TipoPago::where('codigo', 'TRANSFERENCIA/QR')->first();

                Log::info('🔍 [abrirCaja] Buscando tipo pago TRANSFERENCIA/QR', [
                    'tipo_pago_encontrado' => $tipoPagoTransferencia ? $tipoPagoTransferencia->toArray() : null,
                    'todos_tipos_pago' => \App\Models\TipoPago::all(['id', 'codigo', 'nombre'])->toArray(),
                ]);

                if ($tipoPagoTransferencia) {
                    $movimientoTransferencia = MovimientoCaja::create([
                        'caja_id'           => $request->caja_id,
                        'user_id'           => $usuarioDestino->id,
                        'apertura_caja_id'  => $apertura->id,
                        'tipo_operacion_id' => $tipoOperacion->id,
                        'tipo_pago_id'      => $tipoPagoTransferencia->id,
                        'numero_documento'  => 'APERTURA-TRANS-' . date('Ymd') . '-' . $usuarioDestino->id,
                        'descripcion'       => 'Apertura de caja (Transferencia/QR) - ' . $caja->nombre,
                        'monto'             => $montoTransferencia,
                        'fecha'             => now(),
                    ]);

                    Log::info('✅ [abrirCaja] Movimiento TRANSFERENCIA creado exitosamente', [
                        'movimiento_id' => $movimientoTransferencia->id,
                        'monto' => $montoTransferencia,
                        'tipo_pago_id' => $tipoPagoTransferencia->id,
                    ]);
                } else {
                    Log::warning('⚠️ [abrirCaja] No se encontró tipo de pago TRANSFERENCIA/QR', [
                        'montoTransferencia' => $montoTransferencia,
                    ]);
                }
            }

            DB::commit();

            Log::info('✅ Caja abierta exitosamente', [
                'user_id'        => $usuarioDestino->id,
                'caja_id'        => $request->caja_id,
                'monto_apertura' => $montoTotal,
                'monto_efectivo' => $montoEfectivo,
                'monto_transferencia' => $montoTransferencia,
                'abierta_por'    => $usuarioAutenticado->id,
            ]);

            return back()->with('success', 'Caja abierta exitosamente.');

        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error abriendo caja: ' . $e->getMessage());

            return back()->withErrors([
                'caja' => 'Error al abrir la caja. Intenta nuevamente.',
            ]);
        }
    }

    /**
     * Cerrar caja del día actual
     * ✅ MODIFICADO: Soporta cerrar caja del usuario o de otro usuario (si es admin)
     */
    public function cerrarCaja(Request $request, $userId = null)
    {
        $request->validate([
            'monto_real'    => 'required|numeric|min:0',
            'observaciones' => 'nullable|string|max:500',
            'fecha_cierre'  => 'nullable|date',
            // ✅ NUEVO (2026-10-29): Conteo por medio de pago (monto_real = suma de estos montos)
            'conteo'         => 'nullable|array',
            'conteo.*.tipo'  => 'required_with:conteo|string|max:50',
            'conteo.*.monto' => 'required_with:conteo|numeric|min:0',
        ]);

        $usuarioAutenticado = Auth::user();
        $usuarioDestino     = $userId ? \App\Models\User::findOrFail($userId) : $usuarioAutenticado;

        // ✅ VALIDACIÓN: Si es otro usuario, debe ser admin de su misma empresa
        $this->autorizarCajaDe($usuarioDestino);

        try {
            DB::beginTransaction();

            // ✅ MODIFICADO: Buscar caja abierta más reciente (sin importar la fecha)
            // No limitar a "hoy" para permitir cerrar cajas abiertas en días anteriores
            $apertura = AperturaCaja::where('user_id', $usuarioDestino->id)
                ->whereDoesntHave('cierre')
                ->latest('fecha')
                ->first();

            if (! $apertura) {
                return back()->withErrors([
                    'caja' => 'No hay una caja abierta para cerrar.',
                ]);
            }

            // ✅ NUEVO: Permitir cerrar en fecha pasada (para cajas abiertas en días anteriores)
            $fechaCierre = $request->fecha_cierre ?
            Carbon::createFromFormat('Y-m-d', $request->fecha_cierre)->endOfDay() :
            now();

            // ✅ MEJORADO: Usar CierreCajaService para calcular solo dinero REAL en caja
            // (no incluye ventas anuladas, créditos sin aplicar, etc.)
            $cierreCajaService = new CierreCajaService();
            $datosCalculados = $cierreCajaService->calcularDatos($apertura);
            $montoEsperado = $datosCalculados['efectivoEsperado']['total'] ?? 0;

            Log::info('💰 [cerrarCaja] Monto esperado calculado', [
                'apertura_id' => $apertura->id,
                'monto_esperado' => $montoEsperado,
                'detalle' => [
                    'apertura' => $datosCalculados['efectivoEsperado']['apertura'] ?? 0,
                    'ventas_efectivo' => $datosCalculados['efectivoEsperado']['ventas_efectivo'] ?? 0,
                    'pagos_credito' => $datosCalculados['efectivoEsperado']['pagos_credito'] ?? 0,
                    'gastos' => $datosCalculados['efectivoEsperado']['gastos'] ?? 0,
                ]
            ]);

            // Calcular diferencia
            $diferencia = $request->monto_real - $montoEsperado;

            // Una diferencia grande (más de Bs 50 o del 10% del esperado) suele ser un error al escribir
            // el monto: no se acepta sin una explicación en observaciones
            if (abs($diferencia) > max(50, abs($montoEsperado) * 0.1) && trim((string) $request->observaciones) === '') {
                DB::rollBack();

                return response()->json([
                    'success' => false,
                    'message' => 'La diferencia de Bs ' . number_format($diferencia, 2, ',', '.') . ' es muy grande. Revisa el monto contado o explica el motivo en Observaciones.',
                ], 422);
            }

            // ✅ NUEVO (2026-10-29): Dejar registrado el conteo por medio de pago junto a las observaciones
            $observaciones = $request->observaciones;
            if ($request->filled('conteo')) {
                $detalleConteo = collect($request->conteo)
                    ->map(fn($c) => $c['tipo'] . ': ' . number_format((float) $c['monto'], 2, '.', ''))
                    ->implode(' | ');
                $observaciones = trim(($observaciones ?? '') . "\n[Conteo] " . $detalleConteo);
            }

            // El cierre queda CONSOLIDADO directamente: no hay un segundo paso de verificación
            $estadoConsolidada = \App\Models\EstadoCierre::obtenerIdConsolidada();

            $cierre = CierreCaja::create([
                'caja_id'          => $apertura->caja_id,
                'user_id'          => $usuarioDestino->id,
                'apertura_caja_id' => $apertura->id,
                'fecha'            => $fechaCierre,
                'monto_esperado'   => $montoEsperado,
                'monto_real'       => $request->monto_real,
                'diferencia'       => $diferencia,
                'observaciones'    => $observaciones,
                'estado_cierre_id' => $estadoConsolidada,
            ]);

            // Si hay diferencia, crear movimiento de ajuste
            if (abs($diferencia) >= 0.01) {
                $tipoOperacion = TipoOperacionCaja::where('codigo', 'AJUSTE')->first();

                if ($tipoOperacion) {
                    MovimientoCaja::create([
                        'caja_id'           => $apertura->caja_id,
                        'apertura_caja_id'  => $apertura->id,  // ✅ Vincular el ajuste a su apertura
                        'tipo_operacion_id' => $tipoOperacion->id,
                        'numero_documento'  => 'AJUSTE-' . date('Ymd') . '-' . $usuarioDestino->id,
                        // ✅ CORREGIDO: 'descripcion' no existe en movimientos_caja, se usa 'observaciones'
                        'observaciones'     => "Ajuste por diferencia en cierre #{$cierre->id} - " . ($diferencia > 0 ? 'Sobrante' : 'Faltante'),
                        'monto'             => $diferencia,
                        'fecha'             => now(),
                        'user_id'           => $usuarioDestino->id,
                    ]);
                }
            }

            DB::commit();

            Log::info('Caja cerrada exitosamente', [
                'user_id'        => $usuarioDestino->id,
                'caja_id'        => $apertura->caja_id,
                'monto_esperado' => $montoEsperado,
                'monto_real'     => $request->monto_real,
                'diferencia'     => $diferencia,
                'cerrada_por'    => $usuarioAutenticado->id,
            ]);

            // ✅ COMENTADO (2026-04-30): No cerrar sesión después de cierre de caja
            // Auth::logout();

            // ✅ MEJORADO: Retornar JSON sin redirigir al login (mantener sesión abierta)
            return response()->json([
                'success' => true,
                'message' => 'Caja cerrada exitosamente.',
                'cierre_id' => $cierre->id,
                'apertura_id' => $apertura->id,
                'diferencia' => $diferencia,
                'logout' => false,  // ✅ Mantener sesión abierta para imprimir y continuar
                'redirect_url' => route('login'),
            ], 200);

        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error cerrando caja: ' . $e->getMessage());

            // ✅ MEJORADO: Retornar JSON en lugar de redireccionar
            return response()->json([
                'success' => false,
                'message' => 'Error al cerrar la caja. Intenta nuevamente.',
                'error' => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * ✅ NUEVO: Obtener datos calculados de cierre de caja para el modal
     *
     * GET /api/cajas/{id}/datos-cierre
     *
     * Retorna TODOS los datos necesarios para el CierreCajaModal.tsx
     * usando CierreCajaService para centralizar los cálculos
     *
     * @param AperturaCaja $aperturaCaja
     * @return \Illuminate\Http\JsonResponse
     */
    public function obtenerDatosCierre(AperturaCaja $aperturaCaja)
    {
        $this->autorizarCajaDe($aperturaCaja->usuario); // Solo su caja o, si es admin, cajas de su empresa
        try {
            Log::info('🟦 [obtenerDatosCierre] INICIO', ['apertura_id' => $aperturaCaja->id]);

            // ✅ Usar CierreCajaService para obtener TODOS los datos
            // Nota: Si no existe cierre aún (modal abierto sin cerrar), se calcula con la apertura actual
            $cierreCajaService = new CierreCajaService();
            $datos             = $cierreCajaService->calcularDatos($aperturaCaja);

            // ✅ NUEVO (2026-06-20): Obtener desgloses dinámicos para el modal
            // Esto permite mostrar automáticamente nuevos tipos como DEVOLUCION-INGRESO
            $desgloseIngresos = $cierreCajaService->obtenerDesgloseIngresos($aperturaCaja);
            $desgloseEgresos = $cierreCajaService->obtenerDesgloseEgresos($aperturaCaja);

            Log::info('🟦 [obtenerDatosCierre] Datos calculados correctamente');

            return response()->json([
                'success' => true,
                'data'    => [
                    // ✅ ESTRUCTURA ÚNICA PARA CierreCajaModal (snake_case)
                    // Información básica de la apertura
                    'apertura_id'               => $aperturaCaja->id,
                    'caja_nombre'               => $aperturaCaja->caja->nombre,
                    'fecha_apertura'            => $aperturaCaja->fecha,
                    'fecha_cierre'              => $aperturaCaja->cierre?->created_at,

                    // Sumatorias de ventas (estructura usada por CierreCajaModal)
                    'sumatoria_ventas_total'    => (float) ($datos['sumatorialVentas'] ?? 0),
                    'sumatoria_ventas_efectivo' => (float) ($datos['sumatorialVentasEfectivo'] ?? 0),
                    'sumatoria_ventas_credito'  => (float) ($datos['sumatorialVentasCredito'] ?? 0),
                    'sumatoria_ventas_anuladas' => (float) ($datos['sumatorialVentasAnuladas'] ?? 0),
                    'sumatoria_gastos'          => (float) ($datos['sumatorialGastos'] ?? 0),
                    'monto_pagos_creditos'      => (float) ($datos['montoPagosCreditos'] ?? 0),

                    // Totales consolidados
                    'total_ingresos'            => (float) ($datos['totalIngresos'] ?? 0),
                    'total_egresos'             => (float) ($datos['totalEgresos'] ?? 0),
                    'efectivo_esperado'         => $datos['efectivoEsperado'] ?? [],

                    // ✅ Desglose adicional de egresos (NUEVO 2026-03-09)
                    'sumatoria_pagos_sueldo'    => (float) ($datos['sumatorialPagosSueldo'] ?? 0),
                    'sumatoria_anticipos'       => (float) ($datos['sumatorialAnticipos'] ?? 0),
                    'sumatoria_compras'         => (float) ($datos['sumatorialCompras'] ?? 0),
                    'sumatoria_devoluciones'    => (float) ($datos['sumatorialDevoluciones'] ?? 0),
                    'sumatoria_servicio'        => (float) ($datos['sumatorialServicio'] ?? 0),
                    'sumatoria_anulaciones'     => (float) ($datos['sumatorialAnulaciones'] ?? 0),

                    // ✅ NUEVO (2026-06-20): Desgloses dinámicos de ingresos y egresos
                    // Permite al modal mostrar automáticamente nuevos tipos sin hardcoding
                    'desglose_ingresos'         => $desgloseIngresos,
                    'desglose_egresos'          => $desgloseEgresos,

                    // ✅ Datos adicionales para CierreCajaModal
                    'movimientos_agrupados'     => collect($datos['movimientosAgrupados'])
                        ->map(function ($items, $tipo) {
                            return [
                                'tipo'     => $tipo,
                                'total'    => (float) $items->sum('monto'),
                                'cantidad' => (int) $items->count(),
                            ];
                        })
                        ->values()
                        ->toArray(),
                    'movimientos_por_tipo_pago' => $datos['movimientosPorTipoPago'] ?? [],
                    'detalles_pagos_venta_por_tipo' => $datos['detallesPagosVentaPorTipo'] ?? [],  // ✅ NUEVO: Pagos desde detalles_pago_venta
                    'ventas_por_tipo_pago'      => $datos['ventasPorTipoPago'] ?? [],
                    'ventas_por_estado'         => $datos['ventasPorEstado'] ?? [],
                    'pagos_credito_por_tipo_pago' => $datos['pagosCreditoPorTipoPago'] ?? [],
                    'gastos_por_tipo_pago'      => $datos['gastosPorTipoPago'] ?? [],
                    'rango_ventas_ids'          => $datos['rangoVentasIds'] ?? [],
                    'rango_creditos'            => $datos['rangoCreditos'] ?? [],
                    'rango_pagos'               => $datos['rangoPagos'] ?? [],
                ],
            ]);
        } catch (\Exception $e) {
            Log::error('🔴 [obtenerDatosCierre] ERROR', [
                'apertura_id' => $aperturaCaja->id,
                'error'       => $e->getMessage(),
                'trace'       => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error obteniendo datos de cierre',
                'error'   => $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Obtener estado actual de cajas
     */
    public function estadoCajas()
    {
        $cajas = Caja::activas()
            ->with(['aperturas' => function ($query) {
                $query->whereDate('fecha', today())
                    ->with(['usuario', 'cierre']);
            }])
            ->get()
            ->map(function ($caja) {
                $aperturaHoy = $caja->aperturas->first();

                return [
                    'id'             => $caja->id,
                    'nombre'         => $caja->nombre,
                    'ubicacion'      => $caja->ubicacion,
                    'esta_abierta'   => $aperturaHoy && ! $aperturaHoy->cierre,
                    'usuario_actual' => $aperturaHoy?->usuario?->name,
                    'monto_apertura' => $aperturaHoy?->monto_apertura,
                    'hora_apertura'  => $aperturaHoy?->created_at?->format('H:i'),
                    'hora_cierre'    => $aperturaHoy?->cierre?->created_at?->format('H:i'),
                ];
            });

        return response()->json($cajas);
    }

    /**
     * Obtener movimientos de caja del día
     * ✅ MODIFICADO: Soporta obtener movimientos del usuario o de otro usuario (si es admin)
     */
    public function movimientosDia(Request $request, $userId = null)
    {
        $usuarioAutenticado = Auth::user();
        $usuarioDestino     = $userId ? \App\Models\User::findOrFail($userId) : $usuarioAutenticado;

        // ✅ VALIDACIÓN: Si es otro usuario, debe ser admin de su misma empresa
        $this->autorizarCajaDe($usuarioDestino);

        $fecha = $request->get('fecha', today());

        $apertura = AperturaCaja::where('user_id', $usuarioDestino->id)
            ->whereDate('fecha', $fecha)
            ->first();

        if (! $apertura) {
            return response()->json([
                'movimientos' => [],
                'total'       => 0,
                'apertura'    => null,
            ]);
        }

        $movimientos = MovimientoCaja::where('caja_id', $apertura->caja_id)
            ->where('user_id', $usuarioDestino->id)
            ->whereDate('fecha', $fecha)
            ->with('tipoOperacion')
            ->orderBy('fecha', 'desc')
            ->get();

        return response()->json([
            'movimientos' => $movimientos,
            'total'       => $movimientos->sum('monto'),
            'apertura'    => $apertura,
        ]);
    }

    /**
     * Obtener movimientos de una apertura histórica
     *
     * Parámetros:
     * - aperturaId: ID de la AperturaCaja
     */
    public function movimientosApertura($aperturaId)
    {
        $usuarioAutenticado = Auth::user();

        // Obtener la apertura
        $apertura = AperturaCaja::findOrFail($aperturaId);

        // ✅ VALIDACIÓN: El usuario debe ser el propietario o admin
        if (! $this->puedeGestionarCajaDe($apertura->usuario)) {
            return response()->json(['message' => 'No autorizado'], 403);
        }

        // ✅ ACTUALIZADO (2026-05-04): Usar apertura_caja_id directamente
        // Obtener movimientos de esta apertura específica
        $movimientos = MovimientoCaja::where('apertura_caja_id', $apertura->id)
            ->with([
                'tipoOperacion',
                'tipoPago',
                'venta',
                'venta.estadoDocumento',      // ✅ NUEVO: Para mostrar si es aprobada/anulada
                'venta.cliente',               // ✅ NUEVO: Para mostrar cliente
                'venta.detallesPagoVenta.tipoPago',  // ✅ NUEVO: Para mostrar desglose de pagos
            ])
            ->orderBy('id', 'asc')
            ->get();

        return response()->json([
            'movimientos' => $movimientos,
            'total'       => $movimientos->sum('monto'),
            'apertura'    => $apertura,
            'count'       => $movimientos->count(),
        ]);
    }

    /**
     * Calcular monto esperado en caja
     * ✅ MODIFICADO: Acepta fecha de cierre para permitir cerrar cajas de días anteriores
     */
    /**
     * ❌ DEPRECADO: Esta función fue reemplazada por CierreCajaService::calcularEfectivoEsperado()
     *
     * El cálculo anterior era INCORRECTO porque sumaba TODOS los movimientos sin considerar:
     * - Ventas anuladas (no debería contar)
     * - Ventas a crédito sin pago (no hay dinero físico)
     * - Otros movimientos no representativos
     *
     * La nueva función en CierreCajaService solo suma el dinero REAL que debería estar en caja:
     * apertura + ventas_aprobadas_efectivo + pagos_credito_efectivo - gastos
     *
     * @deprecated Use CierreCajaService::calcularEfectivoEsperado() instead
     */
    private function calcularMontoEsperado(AperturaCaja $apertura, $fechaCierre = null): float
    {
        // Si no se proporciona fecha de cierre, usar ahora
        if (! $fechaCierre) {
            $fechaCierre = now();
        }

        // Monto inicial
        $montoEsperado = $apertura->monto_apertura;

        // ✅ NUEVO: Sumar todos los movimientos desde la apertura hasta la fecha de cierre
        // No limitar a "hoy" para permitir cerrar cajas de días anteriores
        $totalMovimientos = MovimientoCaja::where('caja_id', $apertura->caja_id)
            ->where('user_id', $apertura->user_id)
            ->whereBetween('fecha', [$apertura->fecha, $fechaCierre])
            ->sum('monto');

        return $montoEsperado + $totalMovimientos;
    }

    /**
     * ADMIN: Dashboard de todas las cajas
     */
    public function dashboard(Request $request)
    {
        $empresaId = Auth::user()->empresa_id;

        // Todas las cajas de la empresa (también las que no tienen aperturas)
        $cajas = Caja::whereHas('usuario', function($query) use ($empresaId) {
            $query->where('empresa_id', $empresaId);
        })->with(['usuario'])
            ->get();

        // ✅ NUEVO (2026-08-07): Obtener aperturas para la tabla del Dashboard
        // ✅ MODIFICADO: Filtrar por empresa del usuario autenticado
        // Considerar:
        // 1. Cajas ABIERTAS hace días (sin cierre, cualquier fecha anterior)
        // 2. Cajas CERRADAS hoy (con cierre, fecha = hoy)
        $aperturasAbriertasAntiguos = AperturaCaja::with(['cierre.estadoCierre', 'caja.usuario'])
            ->whereDoesntHave('cierre')  // SIN cierre = abierta
            ->whereHas('caja.usuario', function($query) use ($empresaId) {
                $query->where('empresa_id', $empresaId);
            })
            ->orderBy('fecha', 'desc')
            ->get();

        $aperturasCerradasHoy = AperturaCaja::with(['cierre.estadoCierre', 'caja.usuario'])
            ->whereHas('cierre')  // CON cierre = cerrada
            ->whereHas('caja.usuario', function($query) use ($empresaId) {
                $query->where('empresa_id', $empresaId);
            })
            ->whereDate('fecha', today())  // Cerrada HOY
            // ✅ Las cajas CONSOLIDADAS no se listan: solo quedan visibles las abiertas
            ->when(\App\Models\EstadoCierre::obtenerIdConsolidada(), fn($q, $idConsolidada) => $q->whereHas(
                'cierre',
                fn($c) => $c->where('estado_cierre_id', '!=', $idConsolidada)
            ))
            ->orderBy('fecha', 'desc')
            ->get();

        // ✅ Fusionar ambas colecciones para la tabla
        $aperturasParaTabla = $aperturasAbriertasAntiguos->concat($aperturasCerradasHoy);

        // ✅ OPTIMIZACIÓN: calcular cada apertura una sola vez (antes se recalculaba en 3 bucles)
        $datosCache = [];
        $calcularDatosCache = function ($apertura) use (&$datosCache) {
            return $datosCache[$apertura->id] ??= $this->cierreCajaService->calcularDatos($apertura);
        };

        // ✅ NUEVO: Obtener información de cierres pendientes por usuario
        // ✅ MODIFICADO: Filtrar por empresa del usuario autenticado
        $usuariosEmpresa = User::where('empresa_id', $empresaId)->pluck('id')->toArray();
        $cierresPendientesPorUsuario = CierreCaja::where('estado_cierre_id', \App\Models\EstadoCierre::obtenerIdPendiente())
            ->whereIn('user_id', $usuariosEmpresa)
            ->groupBy('user_id')
            ->selectRaw('user_id, COUNT(*) as cantidad')
            ->get()
            ->keyBy('user_id');

        // ✅ NUEVO: Enriquecer cajas con información de cierres pendientes
        $cajasEnriquecidas = $cajas->map(function ($caja) use ($cierresPendientesPorUsuario) {
            $cierresPendientes = $cierresPendientesPorUsuario->get($caja->user_id);
            return [
                'id'                 => $caja->id,
                'user_id'            => $caja->user_id,
                'nombre'             => $caja->nombre,
                'ubicacion'          => $caja->ubicacion ?? '',
                'usuario'            => $caja->usuario,
                'cierres_pendientes' => $cierresPendientes ? $cierresPendientes->cantidad : 0,
            ];
        });

        // ✅ NUEVO (2026-08-07): Transformar aperturas para tabla (cajas abiertas antiguos + cerradas hoy)
        $aperturas_hoy = $aperturasParaTabla->map(function ($apertura) use ($calcularDatosCache) {
            // Usar el mismo servicio para calcular ingresos/egresos
            $datosCalculados = $calcularDatosCache($apertura);

            $ingresosApertura = (float) ($datosCalculados['totalIngresos'] ?? 0);
            $egresosApertura = (float) ($datosCalculados['totalEgresos'] ?? 0);
            $efectivoEsperadoApertura = $apertura->monto_apertura + $ingresosApertura - $egresosApertura;

            return [
                'id'                    => $apertura->id,
                'caja_id'               => $apertura->caja_id,
                'user_id'               => $apertura->user_id,
                'monto_apertura'        => $apertura->monto_apertura,
                'ingresos'              => $ingresosApertura,
                'egresos'               => $egresosApertura,
                'efectivo_esperado'     => $efectivoEsperadoApertura,
                'fecha'                 => $apertura->fecha,
                'created_at'            => $apertura->created_at,
                'cierre'                => $apertura->cierre ? [
                    'id'           => $apertura->cierre->id,
                    'monto_real'   => $apertura->cierre->monto_real,
                    'diferencia'   => $apertura->cierre->diferencia,
                    'fecha_cierre' => $apertura->cierre->fecha,
                    'estado'       => $apertura->cierre->estadoCierre?->nombre,
                    'estado_codigo' => $apertura->cierre->estadoCierre?->codigo,
                    'created_at'   => $apertura->cierre->created_at,
                ] : null,
            ];
        });

        // ✅ NUEVO (2026-08-07): Calcular RESUMEN DIARIO consolidado
        // ✅ CORREGIDO (2026-08-08): Evitar doble-conteo de trasferencias entre turnos
        // CONSIDERA:
        // - Cajas ABIERTAS (sin cierre) hace días + hoy
        // - Cajas CERRADAS hoy (con cierre, fecha = hoy)
        // IMPORTANTE: monto_apertura solo del primer turno de cada caja (ver abajo)
        $resumenDiarioTotal = [
            'total_montos_apertura' => (float) 0,
            'total_ingresos'        => (float) 0,
            'total_egresos'         => (float) 0,
            'efectivo_esperado'     => (float) 0,
            'turnos_count'          => 0,
            'turnos_abiertos'       => 0,
            'turnos_cerrados'       => 0,
        ];

        // Monto de apertura: el del PRIMER turno de cada caja (los turnos siguientes de esa misma caja
        // arrancan con el dinero del turno anterior, ya contado). Cajas distintas suman cada una su apertura.
        $primerTurnoPorCaja = $aperturasParaTabla
            ->sortBy('fecha')
            ->groupBy('caja_id')
            ->map(fn ($turnos) => $turnos->first()->id)
            ->flip();

        foreach ($aperturasParaTabla as $apertura) {
            $datosCalculados = $calcularDatosCache($apertura);
            $ingresosApertura = (float) ($datosCalculados['totalIngresos'] ?? 0);
            $egresosApertura = (float) ($datosCalculados['totalEgresos'] ?? 0);

            if ($primerTurnoPorCaja->has($apertura->id)) {
                $resumenDiarioTotal['total_montos_apertura'] += (float) $apertura->monto_apertura;
            }

            // Sumar ingresos y egresos de TODOS los turnos
            $resumenDiarioTotal['total_ingresos'] += $ingresosApertura;
            $resumenDiarioTotal['total_egresos'] += $egresosApertura;
            $resumenDiarioTotal['turnos_count']++;

            if ($apertura->cierre) {
                $resumenDiarioTotal['turnos_cerrados']++;
            } else {
                $resumenDiarioTotal['turnos_abiertos']++;
            }
        }

        $resumenDiarioTotal['efectivo_esperado'] =
            $resumenDiarioTotal['total_montos_apertura'] +
            $resumenDiarioTotal['total_ingresos'] -
            $resumenDiarioTotal['total_egresos'];

        return Inertia::render('Cajas/Dashboard', [
            'cajas'                 => $cajasEnriquecidas->values(),
            'aperturas_hoy'         => $aperturas_hoy->values(), // ✅ Convertir Collection a array
            'resumen_diario_total'  => $resumenDiarioTotal, // ✅ NUEVO (2026-08-07): Consolidado de todos los turnos
        ]);
    }

    /**
     * Detalle de caja de un usuario
     * ✅ MODIFICADO: Desde admin puede ver cajas de otros usuarios
     */
    public function detalle($userId)
    {
        $usuarioAutenticado = Auth::user();
        $usuarioDestino     = \App\Models\User::findOrFail($userId);

        // ✅ VALIDACIÓN: Si es otro usuario, debe ser admin de su misma empresa
        $this->autorizarCajaDe($usuarioDestino);

        // Obtener cajas del usuario
        $cajas = Caja::where('user_id', $usuarioDestino->id)
            ->activas()
            ->get();

        // Obtener aperturas del usuario
        $aperturas = AperturaCaja::where('user_id', $usuarioDestino->id)
            ->with(['caja', 'cierre'])
            ->orderBy('fecha', 'desc')
            ->limit(30)
            ->get();

        // Obtener movimientos hoy del usuario
        $movimientosHoy = MovimientoCaja::where('user_id', $usuarioDestino->id)
            ->whereDate('fecha', today())
            ->with(['tipoOperacion', 'tipoPago', 'caja', 'usuario', 'venta' => function($q) {
                $q->select('id', 'numero', 'estado_documento_id', 'tipo_entrega', 'total', 'monto_pagado', 'monto_pendiente', 'cliente_id'); // ✅ Agregar campos de monto
            }, 'venta.estadoDocumento', 'venta.cliente:id,nombre']) // ✅ Cargar estado_documento y cliente con venta
            ->orderBy('id', 'desc')  // ✅ ACTUALIZADO: Ordenar por ID descendente
            ->get()
            ->each(fn ($mov) => $mov->venta?->cliente?->setAppends([])) // Solo el nombre: sin los campos calculados de crédito
            // ✅ NUEVO: Filtrar movimientos - Excluir CREDITO si no están APROBADOS
            ->filter(function($mov) {
                // Si es VENTA o CREDITO, solo incluir si están APROBADAS
                if (in_array($mov->tipoOperacion?->codigo, ['VENTA', 'CREDITO'])) {
                    return $mov->venta?->estadoDocumento?->codigo === 'APROBADO';
                }
                // Otros tipos (PAGO, GASTOS, etc.) se incluyen siempre
                return true;
            })
            ->values(); // ✅ Reindexar array después de filter

        return Inertia::render('Cajas/Detalle', [
            'usuario'        => $usuarioDestino,
            'cajas'          => $cajas,
            'aperturas'      => $aperturas,
            'movimientosHoy' => $movimientosHoy,
        ]);
    }

    /**
     * ADMIN: Reportes de cajas
     */
    public function reportes(Request $request)
    {
        $fecha_inicio = $request->get('fecha_inicio', today()->subDays(30)->toDateString());
        $fecha_fin    = $request->get('fecha_fin', today()->toDateString());
        $empresaId    = Auth::user()->empresa_id;

        // Cierres del período de la empresa (fecha_fin incluye todo ese día)
        $cierresPeriodo = fn () => CierreCaja::whereBetween('fecha', [
                \Carbon\Carbon::parse($fecha_inicio)->startOfDay(),
                \Carbon\Carbon::parse($fecha_fin)->endOfDay(),
            ])
            ->whereHas('usuario', fn ($q) => $q->where('empresa_id', $empresaId));

        // Discrepancias en el período (montos como número: los decimal llegan como texto al frontend)
        $discrepancias = $cierresPeriodo()
            ->with(['apertura.usuario', 'apertura.caja'])
            ->whereRaw('ABS(diferencia) >= 0.005')
            ->orderBy('fecha', 'desc')
            ->get()
            ->map(function ($cierre) {
                return [
                    'id'             => $cierre->id,
                    'caja_id'        => $cierre->apertura->caja_id,
                    'usuario'        => $cierre->apertura->usuario->name,
                    'fecha'          => $cierre->fecha,
                    'monto_apertura' => (float) $cierre->apertura->monto_apertura,
                    'monto_cierre'   => (float) $cierre->monto_real,
                    'diferencia'     => (float) $cierre->diferencia,
                    'observaciones'  => $cierre->observaciones,
                ];
            });

        // Resumen diario por usuario
        $resumen_diario = $cierresPeriodo()
            ->with(['apertura.usuario'])
            ->orderBy('fecha', 'desc')
            ->get()
            ->groupBy(function ($item) {
                return $item->apertura->usuario->id . '-' . $item->fecha->format('Y-m-d');
            })
            ->map(function ($grupo) {
                $primer = $grupo->first();
                return [
                    'fecha'            => $primer->fecha->format('Y-m-d'),
                    'usuario'          => $primer->apertura->usuario->name,
                    'total_apertura'   => (float) $grupo->sum(fn ($c) => (float) $c->apertura->monto_apertura),
                    'total_ingresos'   => (float) $grupo->sum(fn ($c) => (float) $c->monto_real),
                    'total_egresos'    => 0.0,
                    'diferencia_total' => (float) $grupo->sum(fn ($c) => (float) $c->diferencia),
                ];
            });

        $porUsuario = $discrepancias->countBy('usuario')->sortDesc();

        $estadisticas = [
            'total_discrepancias'           => $discrepancias->count(),
            'discrepancias_positivas'       => $discrepancias->filter(fn($d) => $d['diferencia'] > 0)->count(),
            'discrepancias_negativas'       => $discrepancias->filter(fn($d) => $d['diferencia'] < 0)->count(),
            'diferencia_total'              => (float) $discrepancias->sum('diferencia'),
            'promedio_discrepancia'         => $discrepancias->count() > 0 ? (float) $discrepancias->avg('diferencia') : 0.0,
            'usuario_con_mas_discrepancias' => $porUsuario->keys()->first() ?? 'N/A',
        ];

        return Inertia::render('Cajas/Reportes', [
            'discrepancias'  => $discrepancias,
            'resumen_diario' => $resumen_diario->values(),
            'estadisticas'   => $estadisticas,
            'fecha_inicio'   => $fecha_inicio,
            'fecha_fin'      => $fecha_fin,
        ]);
    }

    /**
     * Corregir un cierre de caja rechazado
     */
    public function corregirCierre(Request $request, $id)
    {
        $request->validate([
            'monto_real'    => 'required|numeric|min:0',
            'observaciones' => 'nullable|string|max:500',
        ]);

        $user   = Auth::user();
        $cierre = CierreCaja::findOrFail($id);

        // Verificar que el usuario sea el dueño del cierre
        if ($cierre->user_id !== $user->id) {
            return back()->withErrors([
                'cierre' => 'No estás autorizado para corregir este cierre.',
            ]);
        }

        // Verificar que el cierre esté en estado RECHAZADA
        if ($cierre->estado !== CierreCaja::RECHAZADA) {
            return back()->withErrors([
                'cierre' => 'Solo puedes corregir cierres rechazados.',
            ]);
        }

        if ($cierre->corregir($user, $request->monto_real, $request->observaciones)) {
            return back()->with('success', 'Cierre corregido exitosamente. Pendiente de nueva verificación.');
        }

        return back()->withErrors([
            'cierre' => 'Error al corregir el cierre. Intenta nuevamente.',
        ]);
    }

    /**
     * ADMIN: Consolidar caja de un usuario
     * ✅ NUEVO: Cierra todos los cierres pendientes de un usuario y genera un resumen
     */
    public function consolidarCaja(Request $request, $userId)
    {
        $usuarioAutenticado = Auth::user();
        $usuarioDestino     = \App\Models\User::findOrFail($userId);

        // ✅ VALIDACIÓN: Solo admin/super-admin puede consolidar cajas
        abort_unless(
            $usuarioAutenticado->hasRole(['admin', 'Admin', 'Super Admin']),
            403,
            'No tienes permiso para consolidar cajas'
        );
        $this->autorizarCajaDe($usuarioDestino); // Solo cajas de usuarios de su empresa

        try {
            DB::beginTransaction();

            // Obtener todos los cierres pendientes del usuario con todas las relaciones
            $cierresPendientes = CierreCaja::where('user_id', $usuarioDestino->id)
                ->where('estado_cierre_id', \App\Models\EstadoCierre::obtenerIdPendiente())
                ->with(['apertura', 'caja', 'estadoCierre', 'verificador'])
                ->get();

            if ($cierresPendientes->isEmpty()) {
                return back()->withErrors([
                    'cierre' => 'No hay cierres pendientes para consolidar.',
                ]);
            }

            $totalMontoEsperado = 0;
            $totalMontoReal     = 0;
            $totalDiferencia    = 0;
            $estadoConsolidada  = \App\Models\EstadoCierre::obtenerIdConsolidada();

            // Procesar cada cierre pendiente
            foreach ($cierresPendientes as $cierre) {
                $totalMontoEsperado += $cierre->monto_esperado;
                $totalMontoReal     += $cierre->monto_real;
                $totalDiferencia    += $cierre->diferencia;

                // Cambiar estado a CONSOLIDADA
                $cierre->update([
                    'estado_cierre_id' => $estadoConsolidada,
                    'fecha_aprobacion' => now(),
                ]);

                Log::info('Cierre aprobado en consolidación', [
                    'cierre_id'    => $cierre->id,
                    'usuario_id'   => $usuarioDestino->id,
                    'aprobado_por' => $usuarioAutenticado->id,
                ]);
            }

            DB::commit();

            Log::info('Cajas consolidadas exitosamente', [
                'usuario_id'         => $usuarioDestino->id,
                'cierres_procesados' => $cierresPendientes->count(),
                'monto_total'        => $totalMontoReal,
                'diferencia_total'   => $totalDiferencia,
                'consolidado_por'    => $usuarioAutenticado->id,
            ]);

            $mensaje = "✅ Cajas consolidadas exitosamente\n{$cierresPendientes->count()} cierre(s) consolidado(s)\nDiferencia total: " . number_format($totalDiferencia, 2) . ' Bs.';

            return back()->with('success', $mensaje);

        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error consolidando cajas: ' . $e->getMessage(), [
                'exception' => $e,
                'user_id'   => $usuarioDestino->id,
            ]);

            return back()->withErrors([
                'cierre' => $e->getMessage() ?: 'Error al consolidar cajas. Intenta nuevamente.',
            ]);
        }
    }

    /**
     * ✅ NUEVO: Cierre Diario General Manual - Con Consolidación Automática (JSON)
     *
     * Versión que retorna JSON para uso con Inertia Router
     * Cierra TODAS las cajas activas que tengan aperturas sin cierre
     * (incluyendo las abiertas desde días anteriores)
     * Y las consolida automáticamente sin intervención manual
     *
     * Flujo:
     * 1. Obtiene todas las cajas con activa=true
     * 2. Para cada caja, busca aperturas sin cierre
     * 3. Crea CierreCaja en estado PENDIENTE
     * 4. Inmediatamente los consolida (→ CONSOLIDADA)
     * 5. Registra auditoría de toda la operación
     * 6. Retorna reporte en props de Inertia
     *
     * Solo admins pueden ejecutar
     * Endpoint: POST /cajas/admin/cierre-diario-json
     */
    public function cierreDiarioGeneralJson(Request $request)
    {
        $usuarioAutenticado = Auth::user();

        // ✅ VALIDACIÓN: Solo admin/super-admin puede hacer cierre general
        if (! $usuarioAutenticado->hasRole(['admin', 'Admin', 'Super Admin'])) {
            return back()->withErrors([
                'cierre' => 'No tienes permiso para realizar el cierre diario general',
            ]);
        }

        try {
            DB::beginTransaction();

            $reporte = [
                'fecha_ejecucion'              => now(),
                'ejecutado_por'                => $usuarioAutenticado->name,
                'cajas_procesadas'             => [],
                'cajas_sin_apertura_abierta'   => [],
                'total_cajas_cerradas'         => 0,
                'total_cajas_con_discrepancia' => 0,
                'total_diferencias'            => 0,
                'total_monto_esperado'         => 0,
                'total_monto_real'             => 0,
                'errores'                      => [],
            ];

            // Obtener todas las cajas activas
            $cajasActivas = Caja::where('activa', true)
                ->with(['usuario', 'aperturas'])
                ->get();

            // Procesar cada caja
            foreach ($cajasActivas as $caja) {
                try {
                    // Buscar aperturas sin cierre (incluyendo días anteriores)
                    $aperturasAbiertas = AperturaCaja::where('caja_id', $caja->id)
                        ->whereDoesntHave('cierre')
                        ->orderBy('fecha', 'asc')
                        ->get();

                    if ($aperturasAbiertas->isEmpty()) {
                        $reporte['cajas_sin_apertura_abierta'][] = [
                            'caja_id'     => $caja->id,
                            'caja_nombre' => $caja->nombre,
                            'usuario'     => $caja->usuario->name ?? 'Sin asignar',
                            'razon'       => 'No hay aperturas sin cierre',
                        ];
                        continue;
                    }

                    // Procesar cada apertura abierta
                    foreach ($aperturasAbiertas as $apertura) {
                        // ✅ Usar CierreCajaService para calcular monto esperado (dinero REAL en caja)
                        $cierreCajaService = new CierreCajaService();
                        $datosCalculados = $cierreCajaService->calcularDatos($apertura);
                        $montoEsperado = $datosCalculados['efectivoEsperado']['total'] ?? 0;

                        // El monto real será igual al esperado (sin diferencias)
                        $montoReal  = $montoEsperado;
                        $diferencia = 0;

                        // Obtener estado PENDIENTE
                        $estadoPendiente = EstadoCierre::obtenerIdPendiente();

                        // Crear cierre de caja
                        $cierre = CierreCaja::create([
                            'caja_id'          => $caja->id,
                            'user_id'          => $apertura->user_id,
                            'apertura_caja_id' => $apertura->id,
                            'fecha'            => now(),
                            'monto_esperado'   => $montoEsperado,
                            'monto_real'       => $montoReal,
                            'diferencia'       => $diferencia,
                            'observaciones'    => 'Cierre automático diario general',
                            'estado_cierre_id' => $estadoPendiente,
                        ]);

                        // ✅ INMEDIATAMENTE consolidar el cierre (Opción B)
                        $cierre->consolidar($usuarioAutenticado, 'Consolidado automáticamente en cierre diario general');

                        // Registrar auditoría
                        AuditoriaCaja::create([
                            'user_id'             => $usuarioAutenticado->id,
                            'caja_id'             => $caja->id,
                            'apertura_caja_id'    => $apertura->id,
                            'accion'              => 'CIERRE_DIARIO_GENERAL',
                            'operacion_intentada' => 'POST /cajas/admin/cierre-diario-json',
                            'exitosa'             => true,
                            'detalle_operacion'   => [
                                'monto_esperado' => (float) $montoEsperado,
                                'monto_real'     => (float) $montoReal,
                                'diferencia'     => (float) $diferencia,
                                'tipo_cierre'    => 'AUTOMÁTICO_CONSOLIDADO',
                            ],
                            'ip_address'          => $request->ip(),
                            'user_agent'          => $request->userAgent(),
                        ]);

                        // Agregar al reporte
                        $reporte['cajas_procesadas'][] = [
                            'caja_id'        => $caja->id,
                            'caja_nombre'    => $caja->nombre,
                            'usuario'        => $apertura->usuario->name ?? 'Sin asignar',
                            'apertura_fecha' => $apertura->fecha->format('Y-m-d H:i:s'),
                            'monto_esperado' => (float) $montoEsperado,
                            'monto_real'     => (float) $montoReal,
                            'diferencia'     => (float) $diferencia,
                            'estado'         => 'CONSOLIDADA',
                        ];

                        $reporte['total_cajas_cerradas']++;
                        $reporte['total_monto_esperado'] += $montoEsperado;
                        $reporte['total_monto_real']     += $montoReal;
                        $reporte['total_diferencias']    += $diferencia;

                        if ($diferencia != 0) {
                            $reporte['total_cajas_con_discrepancia']++;
                        }
                    }

                } catch (\Exception $e) {
                    $reporte['errores'][] = [
                        'caja_id'     => $caja->id,
                        'caja_nombre' => $caja->nombre,
                        'error'       => $e->getMessage(),
                    ];
                    Log::error('Error en cierre diario general para caja', [
                        'caja_id' => $caja->id,
                        'error'   => $e->getMessage(),
                    ]);
                }
            }

            DB::commit();

            // ✅ Guardar historial del cierre diario general
            CierreDiarioGeneral::crearDelReporte($usuarioAutenticado, $reporte, $request);

            // Log final
            Log::info('Cierre diario general ejecutado exitosamente', [
                'ejecutado_por'     => $usuarioAutenticado->id,
                'cajas_cerradas'    => $reporte['total_cajas_cerradas'],
                'total_diferencias' => $reporte['total_diferencias'],
            ]);

            // Retornar con Inertia (transmite el reporte en props)
            return back()->with('cierre_reporte', $reporte);

        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error en cierre diario general: ' . $e->getMessage(), [
                'exception'  => $e,
                'usuario_id' => $usuarioAutenticado->id,
            ]);

            return back()->withErrors([
                'cierre' => 'Error al ejecutar cierre diario general. ' . $e->getMessage(),
            ]);
        }
    }

    /**
     * ✅ NUEVO: Cierre Diario General Manual - Con Consolidación Automática
     *
     * Cierra TODAS las cajas activas que tengan aperturas sin cierre
     * (incluyendo las abiertas desde días anteriores)
     * Y las consolida automáticamente sin intervención manual
     *
     * Flujo:
     * 1. Obtiene todas las cajas con activa=true
     * 2. Para cada caja, busca aperturas sin cierre
     * 3. Crea CierreCaja en estado PENDIENTE
     * 4. Inmediatamente los consolida (→ CONSOLIDADA)
     * 5. Registra auditoría de toda la operación
     * 6. Retorna reporte detallado
     *
     * Solo admins pueden ejecutar
     * Endpoint: POST /cajas/admin/cierre-diario
     */
    public function cierreDiarioGeneral(Request $request)
    {
        $usuarioAutenticado = Auth::user();

        // ✅ VALIDACIÓN: Solo admin/super-admin puede hacer cierre general
        abort_unless(
            $usuarioAutenticado->hasRole(['admin', 'Admin', 'Super Admin']),
            403,
            'No tienes permiso para realizar el cierre diario general'
        );

        try {
            DB::beginTransaction();

            $reporte = [
                'fecha_ejecucion'              => now(),
                'ejecutado_por'                => $usuarioAutenticado->name,
                'cajas_procesadas'             => [],
                'cajas_sin_apertura_abierta'   => [],
                'total_cajas_cerradas'         => 0,
                'total_cajas_con_discrepancia' => 0,
                'total_diferencias'            => 0,
                'total_monto_esperado'         => 0,
                'total_monto_real'             => 0,
                'errores'                      => [],
            ];

            // Obtener todas las cajas activas
            $cajasActivas = Caja::where('activa', true)
                ->with(['usuario', 'aperturas'])
                ->get();

            // Procesar cada caja
            foreach ($cajasActivas as $caja) {
                try {
                    // Buscar aperturas sin cierre (incluyendo días anteriores)
                    $aperturasAbiertas = AperturaCaja::where('caja_id', $caja->id)
                        ->whereDoesntHave('cierre')
                        ->orderBy('fecha', 'asc')
                        ->get();

                    if ($aperturasAbiertas->isEmpty()) {
                        $reporte['cajas_sin_apertura_abierta'][] = [
                            'caja_id'     => $caja->id,
                            'caja_nombre' => $caja->nombre,
                            'usuario'     => $caja->usuario->name ?? 'Sin asignar',
                            'razon'       => 'No hay aperturas sin cierre',
                        ];
                        continue;
                    }

                    // Procesar cada apertura abierta
                    foreach ($aperturasAbiertas as $apertura) {
                        // ✅ Usar CierreCajaService para calcular monto esperado (dinero REAL en caja)
                        $cierreCajaService = new CierreCajaService();
                        $datosCalculados = $cierreCajaService->calcularDatos($apertura);
                        $montoEsperado = $datosCalculados['efectivoEsperado']['total'] ?? 0;

                        // El monto real será igual al esperado (sin diferencias)
                        $montoReal  = $montoEsperado;
                        $diferencia = 0;

                        // Obtener estado PENDIENTE
                        $estadoPendiente = EstadoCierre::obtenerIdPendiente();

                        // Crear cierre de caja
                        $cierre = CierreCaja::create([
                            'caja_id'          => $caja->id,
                            'user_id'          => $apertura->user_id,
                            'apertura_caja_id' => $apertura->id,
                            'fecha'            => now(),
                            'monto_esperado'   => $montoEsperado,
                            'monto_real'       => $montoReal,
                            'diferencia'       => $diferencia,
                            'observaciones'    => 'Cierre automático diario general',
                            'estado_cierre_id' => $estadoPendiente,
                        ]);

                        // ✅ INMEDIATAMENTE consolidar el cierre (Opción B)
                        $cierre->consolidar($usuarioAutenticado, 'Consolidado automáticamente en cierre diario general');

                        // Registrar auditoría
                        AuditoriaCaja::create([
                            'user_id'             => $usuarioAutenticado->id,
                            'caja_id'             => $caja->id,
                            'apertura_caja_id'    => $apertura->id,
                            'accion'              => 'CIERRE_DIARIO_GENERAL',
                            'operacion_intentada' => 'POST /cajas/admin/cierre-diario',
                            'exitosa'             => true,
                            'detalle_operacion'   => [
                                'monto_esperado' => (float) $montoEsperado,
                                'monto_real'     => (float) $montoReal,
                                'diferencia'     => (float) $diferencia,
                                'tipo_cierre'    => 'AUTOMÁTICO_CONSOLIDADO',
                            ],
                            'ip_address'          => $request->ip(),
                            'user_agent'          => $request->userAgent(),
                        ]);

                        // Agregar al reporte
                        $reporte['cajas_procesadas'][] = [
                            'caja_id'        => $caja->id,
                            'caja_nombre'    => $caja->nombre,
                            'usuario'        => $apertura->usuario->name ?? 'Sin asignar',
                            'apertura_fecha' => $apertura->fecha->format('Y-m-d H:i:s'),
                            'monto_esperado' => (float) $montoEsperado,
                            'monto_real'     => (float) $montoReal,
                            'diferencia'     => (float) $diferencia,
                            'estado'         => 'CONSOLIDADA',
                        ];

                        $reporte['total_cajas_cerradas']++;
                        $reporte['total_monto_esperado'] += $montoEsperado;
                        $reporte['total_monto_real']     += $montoReal;
                        $reporte['total_diferencias']    += $diferencia;

                        if ($diferencia != 0) {
                            $reporte['total_cajas_con_discrepancia']++;
                        }
                    }

                } catch (\Exception $e) {
                    $reporte['errores'][] = [
                        'caja_id'     => $caja->id,
                        'caja_nombre' => $caja->nombre,
                        'error'       => $e->getMessage(),
                    ];
                    Log::error('Error en cierre diario general para caja', [
                        'caja_id' => $caja->id,
                        'error'   => $e->getMessage(),
                    ]);
                }
            }

            DB::commit();

            // Log final
            Log::info('Cierre diario general ejecutado exitosamente', [
                'ejecutado_por'     => $usuarioAutenticado->id,
                'cajas_cerradas'    => $reporte['total_cajas_cerradas'],
                'total_diferencias' => $reporte['total_diferencias'],
            ]);

            $mensaje = "✅ Cierre diario general completado\n" .
            $reporte['total_cajas_cerradas'] . " caja(s) cerrada(s) y consolidada(s)\n" .
            "Diferencia total: " . number_format($reporte['total_diferencias'], 2) . " Bs.";

            return back()->with('success', $mensaje)
                ->with('reporte_cierre', $reporte);

        } catch (\Exception $e) {
            DB::rollBack();
            Log::error('Error en cierre diario general: ' . $e->getMessage(), [
                'exception'  => $e,
                'usuario_id' => $usuarioAutenticado->id,
            ]);

            return back()->withErrors([
                'cierre' => 'Error al ejecutar cierre diario general. ' . $e->getMessage(),
            ]);
        }
    }

    /**
     * Imprimir cierre de caja en diferentes formatos
     *
     * ✅ NUEVO: Genera impresión de cierre de caja
     * - Formatos: A4, TICKET_58, TICKET_80
     * - Acciones: download (PDF), stream (vista previa)
     */
    public function imprimirCierre(AperturaCaja $aperturaCaja, Request $request)
    {
        $this->autorizarCajaDe($aperturaCaja->usuario); // Solo su caja o, si es admin, cajas de su empresa
        $this->authorize('cajas.cerrar');

        $formato = $request->query('formato', 'TICKET_80');
        $accion  = $request->query('accion', 'stream');
        $fuente  = $request->query('fuente', 'consolas');

        // Validar que la caja tenga cierre
        if (! $aperturaCaja->cierre) {
            return back()->withErrors(['error' => 'Esta caja aún no ha sido cerrada']);
        }

        // ✅ Usar CierreCajaService para obtener TODOS los datos calculados
        $cierreCajaService = new CierreCajaService();
        $datos             = $cierreCajaService->calcularDatos($aperturaCaja);

        // Usar ImpresionService para generar el PDF
        $impresionService = app(\App\Services\ImpresionService::class);
        $pdf              = $impresionService->generarPDF('cierre_caja', $datos, $formato, ['fuente' => $fuente]);
        // Solo incrusta los caracteres usados de DejaVu: el ticket pasa de ~2,5 MB a unos KB
        $pdf->setOption('enable_font_subsetting', true);

        if ($accion === 'stream') {
            return $pdf->stream();
        }

        return $pdf->download('cierre-caja-' . $aperturaCaja->id . '.pdf');
    }

    /**
     * ✅ NUEVO: Exportar cierre de caja a Excel
     * - GET /cajas/{aperturaCaja}/cierre/exportar-excel
     */
    public function exportarExcelCierre(AperturaCaja $aperturaCaja)
    {
        $this->autorizarCajaDe($aperturaCaja->usuario); // Solo su caja o, si es admin, cajas de su empresa
        $this->authorize('cajas.cerrar');

        \Log::info('📊 [CajaController::exportarExcelCierre] Exportando cierre de caja a Excel', [
            'apertura_id' => $aperturaCaja->id,
            'caja_id'     => $aperturaCaja->caja_id,
            'user_id'     => auth()->id(),
        ]);

        try {
            // Validar que la caja tenga cierre
            if (!$aperturaCaja->cierre) {
                return back()->withErrors(['error' => 'Esta caja aún no ha sido cerrada']);
            }

            // Usar CierreCajaService para obtener todos los datos
            $cierreCajaService = new CierreCajaService();
            $datos = $cierreCajaService->calcularDatos($aperturaCaja);

            // Obtener usuario
            $usuario = $aperturaCaja->usuario ?? auth()->user();

            // Preparar datos para Excel
            $datosExcel = [
                'apertura' => $aperturaCaja,
                'cierre' => $aperturaCaja->cierre,
                'usuario' => $usuario,
                'caja' => $aperturaCaja->caja,
                'datos' => $datos,
            ];

            // Usar ExcelExportService para generar el archivo
            $excelFile = $this->excelExportService->exportarCierreCaja($datosExcel);

            return $excelFile ?? back()->with('error', 'Error al generar archivo Excel');
        } catch (\Exception $e) {
            \Log::error('❌ [CajaController::exportarExcelCierre] Error', [
                'error'        => $e->getMessage(),
                'apertura_id'  => $aperturaCaja->id,
                'trace'        => $e->getTraceAsString(),
            ]);
            return back()->with('error', 'Error al generar Excel: ' . $e->getMessage());
        }
    }

    /**
     * Imprimir movimientos del día en formato A4
     *
     * ✅ NUEVO: Genera reporte de movimientos del día
     * - Formato: A4
     * - Acciones: download (PDF), stream (vista previa)
     */
    public function imprimirMovimientos(AperturaCaja $aperturaCaja, Request $request)
    {
        $this->autorizarCajaDe($aperturaCaja->usuario); // Solo su caja o, si es admin, cajas de su empresa
        $this->authorize('cajas.transacciones');

        $formato = $request->query('formato', 'A4');
        $accion  = $request->query('accion', 'download');
        $fuente  = $request->query('fuente', 'consolas');

        // Obtener movimientos
        $movimientos = MovimientoCaja::where('caja_id', $aperturaCaja->caja_id)
            ->where('fecha', '>=', $aperturaCaja->fecha)
            ->when($aperturaCaja->cierre, function ($query) use ($aperturaCaja) {
                return $query->where('fecha', '<=', $aperturaCaja->cierre->created_at);
            })
            ->with(['tipoOperacion', 'comprobantes'])
            ->orderBy('fecha', 'asc')
            ->get();

        // Agrupar por tipo
        $movimientosAgrupados = $movimientos->groupBy(function ($mov) {
            return $mov->tipoOperacion->nombre;
        });

        // Calcular totales
        $totalDia      = $movimientos->sum('monto');
        $totalIngresos = $movimientos->where('monto', '>', 0)->sum('monto');
        $totalEgresos  = abs($movimientos->where('monto', '<', 0)->sum('monto'));

        // Preparar datos para el servicio
        $datos = [
            'apertura'             => $aperturaCaja,
            'movimientos'          => $movimientos,
            'movimientosAgrupados' => $movimientosAgrupados,
            'totalDia'             => $totalDia,
            'totalIngresos'        => $totalIngresos,
            'totalEgresos'         => $totalEgresos,
        ];

        // Usar ImpresionService para generar el PDF
        $impresionService = app(\App\Services\ImpresionService::class);
        $pdf              = $impresionService->generarPDF('movimientos_caja', $datos, $formato, ['fuente' => $fuente]);

        if ($accion === 'stream') {
            return $pdf->stream();
        }

        return $pdf->download('movimientos-caja-' . $aperturaCaja->id . '.pdf');
    }

    /**
     * Exportar caja a Excel con formato profesional
     * GET /cajas/{caja}/movimientos/exportar-excel
     */
    public function exportarExcel(Caja $caja)
    {
        $this->autorizarCajaDe($caja->usuario); // Solo su caja o, si es admin, cajas de su empresa
        Log::info('📊 [CajaController::exportarExcel] Exportando caja a Excel', [
            'caja_id' => $caja->id,
            'user_id' => auth()->id(),
        ]);

        try {
            return $this->excelExportService->exportarCaja($caja);
        } catch (\Exception $e) {
            Log::error('❌ [CajaController::exportarExcel] Error', [
                'error'   => $e->getMessage(),
                'caja_id' => $caja->id,
            ]);
            return back()->with('error', 'Error al generar Excel: ' . $e->getMessage());
        }
    }

    /**
     * Exportar caja a PDF
     * GET /cajas/{caja}/movimientos/exportar-pdf
     */
    public function exportarPdf(Caja $caja, Request $request)
    {
        $this->autorizarCajaDe($caja->usuario); // Solo su caja o, si es admin, cajas de su empresa
        Log::info('📄 [CajaController::exportarPdf] Exportando caja a PDF', [
            'caja_id' => $caja->id,
            'user_id' => auth()->id(),
        ]);

        $formato = $request->input('formato', 'A4');

        try {
            // Buscar la apertura de caja
            $aperturaCaja = AperturaCaja::where('caja_id', $caja->id)
                ->latest()
                ->first();

            if (! $aperturaCaja) {
                return back()->with('error', 'No se encontró la apertura de caja');
            }

            return $this->imprimirMovimientosCaja($aperturaCaja, new Request([
                'formato' => $formato,
                'accion'  => 'download',
            ]));
        } catch (\Exception $e) {
            Log::error('❌ [CajaController::exportarPdf] Error', [
                'error'   => $e->getMessage(),
                'caja_id' => $caja->id,
            ]);
            return back()->with('error', 'Error al generar PDF: ' . $e->getMessage());
        }
    }

    /**
     * Imprimir un movimiento individual en diferentes formatos
     *
     * ✅ NUEVO: Genera impresión de un movimiento específico
     * - Formatos: TICKET_58, TICKET_80, A4
     * - Acciones: download (PDF), stream (vista previa)
     */
    public function imprimirMovimiento(MovimientoCaja $movimiento, Request $request)
    {
        $this->autorizarCajaDe($movimiento->usuario); // Solo su caja o, si es admin, cajas de su empresa
        $this->authorize('cajas.transacciones');

        // Cargar relaciones necesarias para las plantillas
        $movimiento->load(['tipoOperacion', 'tipoPago', 'usuario']);

        $formato = $request->query('formato', 'A4');
        $accion  = $request->query('accion', 'download');

        // Obtener la apertura de caja del movimiento
        $apertura = AperturaCaja::where('caja_id', $movimiento->caja_id)
            ->where('fecha', '<=', $movimiento->fecha)
            ->orderBy('fecha', 'desc')
            ->first();

        if (!$apertura) {
            return back()->withErrors(['error' => 'No se encontró la apertura de caja para este movimiento']);
        }

        $usuario = $movimiento->usuario ?? Auth::user();

        // Preparar datos para la vista
        $datos = [
            'movimiento'      => $movimiento,
            'apertura'        => $apertura,
            'usuario'         => $usuario,
            'fecha_impresion' => now(),
        ];

        // Usar ImpresionService para generar el PDF
        $impresionService = app(\App\Services\ImpresionService::class);
        $pdf              = $impresionService->generarPDF('movimiento_individual', $datos, $formato);

        if ($accion === 'stream') {
            return $pdf->stream();
        }

        return $pdf->download('movimiento-caja-' . $movimiento->id . '.pdf');
    }

    /**
     * Eliminar un movimiento de caja
     * ✅ NUEVO: Solo permite eliminar GASTOS, PAGO_SUELDO, ANTICIPO
     */
    public function eliminarMovimiento(MovimientoCaja $movimiento)
    {
        $this->autorizarCajaDe($movimiento->usuario); // Solo su caja o, si es admin, cajas de su empresa
        $this->authorize('cajas.transacciones');

        try {
            // ✅ VALIDACIÓN: Solo permitir eliminar ciertos tipos
            $tiposEliminables = ['GASTOS', 'PAGO_SUELDO', 'ANTICIPO'];
            $tipoCodigo = $movimiento->tipoOperacion->codigo;

            if (!in_array($tipoCodigo, $tiposEliminables)) {
                return response()->json([
                    'success' => false,
                    'message' => "No se puede eliminar movimientos de tipo {$movimiento->tipoOperacion->nombre}. Solo se pueden eliminar GASTOS, PAGOS DE SUELDO o ANTICIPOS.",
                ], 403);
            }

            // ✅ Registrar información del movimiento antes de eliminar (para auditoría)
            $movimientoData = [
                'id' => $movimiento->id,
                'tipo' => $movimiento->tipoOperacion->nombre,
                'monto' => $movimiento->monto,
                'descripcion' => $movimiento->observaciones,
                'usuario_id' => $movimiento->user_id,
                'fecha' => $movimiento->fecha,
            ];

            Log::info('🗑️ [CajaController::eliminarMovimiento] Eliminando movimiento', $movimientoData);

            // ✅ Eliminar el movimiento
            $movimiento->delete();

            Log::info('✅ [CajaController::eliminarMovimiento] Movimiento eliminado exitosamente', $movimientoData);

            return response()->json([
                'success' => true,
                'message' => "Movimiento de {$movimiento->tipoOperacion->nombre} eliminado exitosamente.",
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [CajaController::eliminarMovimiento] Error al eliminar movimiento', [
                'movimiento_id' => $movimiento->id,
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al eliminar el movimiento: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * ✅ NUEVO (2026-03-09): Obtener resumen de movimientos agrupado por tipo de pago
     *
     * Devuelve cuánto dinero hay en cada forma de pago (efectivo, QR, transferencia, etc)
     * Útil para el cuadre de caja y saber dónde está cada peso
     *
     * @return \Illuminate\Http\JsonResponse
     */
    public function resumenPorTipoPago()
    {
        try {
            $cajaAbiertaService = new \App\Services\CajaAbiertaService();
            $resumen = $cajaAbiertaService->obtenerResumenMovimientosPorTipoPago();

            return response()->json([
                'success' => true,
                'data' => $resumen,
                'message' => 'Resumen de movimientos por tipo de pago'
            ]);
        } catch (\Exception $e) {
            Log::error('❌ [CajaController::resumenPorTipoPago] Error al obtener resumen', [
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al obtener resumen: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Convertir logo a base64 para embebimiento en PDF
     *
     * @param string|null $logoUrl URL del logo
     * @return string|null Data URI con imagen codificada en base64
     */

    /**
     * Exportar reporte de cajas en Excel
     *
     * GET /cajas/admin/reporte-excel?fecha=2026-08-12
     */
    public function reporteExcel(Request $request)
    {
        $fecha = $request->query('fecha', today()->toDateString());
        $fechaObj = Carbon::createFromFormat('Y-m-d', $fecha);

        try {
            // Obtener todas las aperturas del día
            $aperturas = AperturaCaja::with([
                'caja',
                'caja.usuario',
                'movimientoCaja.tipoOperacion',
                'movimientoCaja.usuario',
                'cierre'
            ])
                ->whereDate('fecha', $fechaObj)
                ->orderBy('caja_id')
                ->orderBy('fecha')
                ->get();

            // Crear Spreadsheet
            $spreadsheet = new Spreadsheet();

            // Hoja 1: Movimientos Detallados
            $hoja1 = $spreadsheet->getActiveSheet();
            $hoja1->setTitle('Movimientos');
            $this->crearHojaMovimientos($hoja1, $aperturas);

            // Hoja 2: Resumen
            $hoja2 = $spreadsheet->createSheet();
            $hoja2->setTitle('Resumen');
            $this->crearHojaResumen($hoja2, $aperturas, $fechaObj);

            // Generar archivo
            $writer = new Xlsx($spreadsheet);
            $fileName = 'reporte-cajas-' . $fecha . '.xlsx';

            // Enviar como descarga
            return response()->stream(
                function () use ($writer) {
                    $writer->save('php://output');
                },
                200,
                [
                    'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'Content-Disposition' => 'attachment; filename="' . $fileName . '"',
                    'Cache-Control' => 'max-age=0',
                    'Pragma' => 'public',
                ]
            );
        } catch (\Exception $e) {
            Log::error('❌ Error generando reporte Excel de cajas', [
                'error' => $e->getMessage(),
                'fecha' => $fecha,
            ]);
            return back()->withErrors(['error' => 'Error al generar reporte: ' . $e->getMessage()]);
        }
    }

    /**
     * Crear hoja de movimientos detallados
     */
    private function crearHojaMovimientos($sheet, $aperturas)
    {
        // Encabezados
        $headers = ['Caja', 'Usuario', 'Hora Apertura', 'Tipo Operación', 'Descripción', 'Monto', 'Usuario Op.', 'Hora'];
        $sheet->fromArray([$headers], null, 'A1');

        // Estilos para encabezados
        $headerStyle = [
            'font' => ['bold' => true, 'color' => ['rgb' => 'FFFFFF']],
            'fill' => ['fillType' => 'solid', 'startColor' => ['rgb' => '4472C4']],
            'alignment' => ['horizontal' => 'center', 'vertical' => 'center'],
        ];
        $sheet->getStyle('A1:H1')->applyFromArray($headerStyle);

        $row = 2;
        $totalGeneral = 0;

        foreach ($aperturas as $apertura) {
            $movimientos = $apertura->movimientoCaja ?? [];

            if ($movimientos->isEmpty()) {
                // Si no hay movimientos, mostrar fila vacía para la caja
                $sheet->setCellValue("A$row", $apertura->caja->nombre);
                $sheet->setCellValue("B$row", $apertura->caja->usuario->name ?? 'N/A');
                $sheet->setCellValue("C$row", $apertura->fecha->format('H:i'));
                $row++;
            } else {
                // Mostrar cada movimiento
                foreach ($movimientos as $movimiento) {
                    $sheet->setCellValue("A$row", $apertura->caja->nombre);
                    $sheet->setCellValue("B$row", $apertura->caja->usuario->name ?? 'N/A');
                    $sheet->setCellValue("C$row", $apertura->fecha->format('H:i'));
                    $sheet->setCellValue("D$row", $movimiento->tipoOperacion->nombre ?? 'N/A');
                    $sheet->setCellValue("E$row", $movimiento->observaciones ?? '');
                    $sheet->setCellValue("F$row", $movimiento->monto);
                    $sheet->setCellValue("G$row", $movimiento->usuario->name ?? 'N/A');
                    $sheet->setCellValue("H$row", $movimiento->fecha ? $movimiento->fecha->format('H:i:s') : 'N/A');

                    // Formato de moneda en columna F
                    $sheet->getStyle("F$row")->getNumberFormat()->setFormatCode('"BS" #,##0.00');

                    $totalGeneral += $movimiento->monto;
                    $row++;
                }
            }
        }

        // Ajustar ancho de columnas
        $sheet->getColumnDimension('A')->setWidth(15);
        $sheet->getColumnDimension('B')->setWidth(20);
        $sheet->getColumnDimension('C')->setWidth(15);
        $sheet->getColumnDimension('D')->setWidth(20);
        $sheet->getColumnDimension('E')->setWidth(30);
        $sheet->getColumnDimension('F')->setWidth(15);
        $sheet->getColumnDimension('G')->setWidth(20);
        $sheet->getColumnDimension('H')->setWidth(12);
    }

    /**
     * Crear hoja de resumen
     */
    private function crearHojaResumen($sheet, $aperturas, $fechaObj)
    {
        $row = 1;

        // Título
        $sheet->setCellValue("A$row", 'RESUMEN DE CAJAS');
        $sheet->getStyle("A$row")->getFont()->setBold(true)->setSize(14);
        $row += 2;

        // Encabezados de resumen
        $headers = ['Caja', 'Usuario', 'Total Movimientos', 'Cantidad Movimientos', 'Estado'];
        $sheet->fromArray([$headers], null, "A$row");

        $headerStyle = [
            'font' => ['bold' => true, 'color' => ['rgb' => 'FFFFFF']],
            'fill' => ['fillType' => 'solid', 'startColor' => ['rgb' => '70AD47']],
        ];
        $sheet->getStyle("A$row:E$row")->applyFromArray($headerStyle);
        $row++;

        $totalGeneral = 0;
        $cantidadMovimientos = 0;

        foreach ($aperturas as $apertura) {
            $monto = $apertura->movimientoCaja->sum('monto') ?? 0;
            $cantidad = $apertura->movimientoCaja->count();
            $estado = $apertura->cierre ? 'Cerrada' : 'Abierta';

            $sheet->setCellValue("A$row", $apertura->caja->nombre);
            $sheet->setCellValue("B$row", $apertura->caja->usuario->name ?? 'N/A');
            $sheet->setCellValue("C$row", $monto);
            $sheet->setCellValue("D$row", $cantidad);
            $sheet->setCellValue("E$row", $estado);

            // Formato de moneda
            $sheet->getStyle("C$row")->getNumberFormat()->setFormatCode('"BS" #,##0.00');

            // Color según estado
            $colorEstado = $estado === 'Cerrada' ? 'C6EFCE' : 'FFC7CE';
            $estadoStyle = [
                'fill' => ['fillType' => 'solid', 'startColor' => ['rgb' => $colorEstado]],
            ];
            $sheet->getStyle("E$row")->applyFromArray($estadoStyle);

            $totalGeneral += $monto;
            $cantidadMovimientos += $cantidad;
            $row++;
        }

        // Fila de total
        $row++;
        $sheet->setCellValue("A$row", 'TOTAL GENERAL');
        $sheet->getStyle("A$row")->getFont()->setBold(true)->setSize(12);
        $sheet->setCellValue("C$row", $totalGeneral);
        $sheet->setCellValue("D$row", $cantidadMovimientos);

        $totalStyle = [
            'font' => ['bold' => true, 'size' => 12],
            'fill' => ['fillType' => 'solid', 'startColor' => ['rgb' => 'FFF2CC']],
        ];
        $sheet->getStyle("A$row:E$row")->applyFromArray($totalStyle);
        $sheet->getStyle("C$row")->getNumberFormat()->setFormatCode('"BS" #,##0.00');

        // Ajustar ancho de columnas
        $sheet->getColumnDimension('A')->setWidth(15);
        $sheet->getColumnDimension('B')->setWidth(20);
        $sheet->getColumnDimension('C')->setWidth(20);
        $sheet->getColumnDimension('D')->setWidth(20);
        $sheet->getColumnDimension('E')->setWidth(15);
    }
}
