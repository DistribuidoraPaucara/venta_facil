<?php

namespace App\Http\Controllers;

use App\Services\DashboardService;
use App\Services\Stock\CalendarioVencimientosService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;

class DashboardController extends Controller
{
    public function __construct(
        private DashboardService $dashboardService
    ) {}

    /**
     * Dashboard principal: mismo contenido que /admin/dashboard (solo cambian título y ruta).
     */
    public function index(Request $request, CalendarioVencimientosService $calendarioService)
    {
        // Mismos datos que /admin/dashboard (ver DashboardService::getDatosDashboard)
        $periodo = $request->get('periodo', DashboardService::PERIODO_DEFECTO);

        return Inertia::render('dashboard', [
            ...$this->dashboardService->getDatosDashboard(Auth::user(), $periodo, $request->get('mes'), $calendarioService),
            'titulo' => 'Dashboard',
            'descripcion' => 'Resumen general de tu empresa',
        ]);
    }

    /**
     * Obtener métricas del dashboard via API
     */
    public function metricas(Request $request)
    {
        $periodo = $request->get('periodo', 'mes_actual');

        return response()->json([
            'success' => true,
            'data' => $this->dashboardService->getMainMetrics($periodo),
        ]);
    }

    /**
     * Obtener datos para gráficos via API
     */
    public function graficos(Request $request)
    {
        $tipo = $request->get('tipo', 'ventas');
        $dias = $request->get('dias', 30);

        $data = match ($tipo) {
            'ventas' => $this->dashboardService->getGraficoVentas((string)$dias),
            default => []
        };

        return response()->json([
            'success' => true,
            'data' => $data,
        ]);
    }

    /**
     * Obtener productos más vendidos via API
     */
    public function productosMasVendidos(Request $request)
    {
        $limite = $request->get('limite', 10);
        $periodo = $request->get('periodo', 'mes_actual');

        return response()->json([
            'success' => true,
            'data' => $this->dashboardService->getProductosMasVendidos($limite, $periodo),
        ]);
    }

    /**
     * Obtener alertas de stock via API
     */
    public function alertasStock(Request $request)
    {
        $page = max(1, (int) $request->query('page', 1));

        return response()->json([
            'success' => true,
            'data' => $this->dashboardService->getAlertasStockPaginado($page),
        ]);
    }

    /**
     * Obtener ventas por canal via API
     */
    public function ventasPorCanal(Request $request)
    {
        $periodo = $request->get('periodo', 'mes_actual');

        return response()->json([
            'success' => true,
            'data' => $this->dashboardService->getVentasPorCanal($periodo),
        ]);
    }
}
