<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ListadoDocumentoCaja;
use App\Models\Ingreso;
use App\Models\TipoOperacionCaja;
use App\Models\TipoPago;
use App\Models\User;
use App\Services\ImpresionService;
use App\Services\SaldoCajaService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Illuminate\Support\Facades\Log;

class IngresosController extends Controller
{
    use ListadoDocumentoCaja;

    /**
     * Listado de ingresos con filtros
     */
    public function index(Request $request)
    {
        $filtrada = $this->aplicarFiltrosListado(Ingreso::query(), $request);

        $ingresos = (clone $filtrada)
            ->with(['tipoOperacion', 'estadoDocumento', 'usuario'])
            ->orderBy('fecha', 'desc')
            ->orderBy('id', 'desc')
            ->paginate(15)
            ->withQueryString();

        return Inertia::render('Ingresos/Index', [
            'ingresos' => $ingresos,
            'resumen' => $this->resumenListado($filtrada),
            'filtros' => $request->only($this->filtrosListado),
            'tipos_operacion' => TipoOperacionCaja::where('activo', true)->where('direccion', 'ENTRADA')->orderBy('nombre')->get(['id', 'nombre']),
            'usuarios' => User::where('activo', true)->orderBy('name')->get(['id', 'name']),
        ]);
    }

    /**
     * Formulario para crear un ingreso
     */
    public function create()
    {
        return Inertia::render('Ingresos/Create', [
            'tipos_operacion' => TipoOperacionCaja::where('activo', true)->where('direccion', 'ENTRADA')->get(),
            'tipos_pago' => TipoPago::where('activo', true)->get(),
            'saldo_caja' => app(SaldoCajaService::class)->obtenerDeCajaAbierta(),
        ]);
    }

    /**
     * Detalle de un ingreso
     */
    public function show(Ingreso $ingreso)
    {
        $ingreso->load([
            'tipoOperacion',
            'estadoDocumento',
            'usuario',
            'detalles.tipoOperacion',
        ]);

        return Inertia::render('Ingresos/Show', [
            'ingreso' => $ingreso,
        ]);
    }

    /**
     * Imprimir ingreso en PDF
     */
    public function imprimir(Ingreso $ingreso, Request $request)
    {
        $formato = $request->input('formato', 'A4');      // A4, TICKET_80, TICKET_58
        $accion = $request->input('accion', 'download'); // download | stream

        try {
            $pdf = app(ImpresionService::class)->imprimirIngreso($ingreso, $formato);

            $nombreArchivo = "ingreso_{$ingreso->numero}_{$formato}.pdf";

            return $accion === 'stream'
                ? $pdf->stream($nombreArchivo)
                : $pdf->download($nombreArchivo);
        } catch (\Exception $e) {
            Log::error('Error generando PDF de ingreso', [
                'ingreso_id' => $ingreso->id,
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Error al generar PDF: ' . $e->getMessage(),
            ], 500);
        }
    }
}
