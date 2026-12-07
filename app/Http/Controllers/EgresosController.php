<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ListadoDocumentoCaja;
use App\Models\Egreso;
use App\Models\Empresa;
use App\Models\TipoOperacionCaja;
use App\Models\TipoPago;
use App\Models\User;
use App\Services\ImpresionService;
use App\Services\SaldoCajaService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Support\Facades\Log;

class EgresosController extends Controller
{
    use ListadoDocumentoCaja;

    /**
     * Mostrar listado de egresos con filtros
     */
    public function index(Request $request)
    {
        $filtrada = $this->aplicarFiltrosListado(Egreso::query(), $request);

        $egresos = (clone $filtrada)
            ->with(['tipoOperacion', 'estadoDocumento', 'usuario'])
            ->orderBy('fecha', 'desc')
            ->orderBy('id', 'desc')
            ->paginate(15)
            ->withQueryString();

        return Inertia::render('Egresos/Index', [
            'egresos' => $egresos,
            'resumen' => $this->resumenListado($filtrada),
            'filtros' => $request->only($this->filtrosListado),
            'tipos_operacion' => TipoOperacionCaja::paraEgresos()->orderBy('nombre')->get(['id', 'nombre']),
            'usuarios' => User::where('activo', true)->orderBy('name')->get(['id', 'name']),
        ]);
    }

    /**
     * Mostrar formulario para crear egreso
     */
    public function create()
    {
        // Solo tipos de salida: un egreso no puede registrarse como VENTA, PAGO, etc.
        $tipos_operacion = TipoOperacionCaja::paraEgresos()->orderBy('nombre')->get();
        $tipos_pago = TipoPago::where('activo', true)->get();

        return Inertia::render('Egresos/Create', [
            'tipos_operacion' => $tipos_operacion,
            'tipos_pago' => $tipos_pago,
            'saldo_caja' => app(SaldoCajaService::class)->obtenerDeCajaAbierta(),
        ]);
    }

    /**
     * Mostrar detalle de un egreso
     */
    public function show(Egreso $egreso)
    {
        $egreso->load([
            'tipoOperacion',
            'estadoDocumento',
            'usuario',
            'detalles.tipoOperacion',
            'detallesPago.tipoPago'
        ]);

        return Inertia::render('Egresos/Show', [
            'egreso' => $egreso,
        ]);
    }

    /**
     * Imprimir egreso en PDF
     *
     * @param Egreso $egreso
     * @param Request $request
     * @return \Symfony\Component\HttpFoundation\Response
     */
    public function imprimir(Egreso $egreso, Request $request)
    {
        Log::info('🖨️ [EgresosController::imprimir] Método llamado', [
            'egreso_id' => $egreso->id,
            'user_id'   => auth()->id(),
            'formato'   => $request->input('formato'),
            'accion'    => $request->input('accion'),
        ]);

        $formato = $request->input('formato', 'A4');      // A4, TICKET_80, TICKET_58
        $accion  = $request->input('accion', 'download'); // download | stream

        try {
            // ✅ Usar ImpresionService para generar PDF
            $impresionService = app(ImpresionService::class);
            $pdf = $impresionService->imprimirEgreso($egreso, $formato);

            $nombreArchivo = "egreso_{$egreso->numero}_{$formato}.pdf";

            return $accion === 'stream'
                ? $pdf->stream($nombreArchivo)
                : $pdf->download($nombreArchivo);
        } catch (\Exception $e) {
            Log::error('❌ Error generando PDF de egreso', [
                'egreso_id' => $egreso->id,
                'error'     => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al generar PDF: ' . $e->getMessage(),
            ], 500);
        }
    }
}
