<?php

namespace App\Http\Controllers;

use App\Services\DashboardService;
use App\Services\Stock\CalendarioVencimientosService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;

/**
 * Controlador de Dashboard para Admin
 * Muestra resumen completo del sistema
 */
class AdminController extends Controller
{
    public function __construct(
        private DashboardService $dashboardService
    ) {}

    public function dashboard(Request $request, CalendarioVencimientosService $calendarioService)
    {
        // Mismos datos que /dashboard (ver DashboardService::getDatosDashboard)
        $user = Auth::user();
        $periodo = $request->get('periodo', DashboardService::PERIODO_DEFECTO);

        return Inertia::render('admin/dashboard', [
            ...$this->dashboardService->getDatosDashboard($user, $periodo, $request->get('mes'), $calendarioService),
            'titulo' => 'Dashboard Administrativo',
            'descripcion' => 'Resumen completo del sistema',
            'auth' => [
                'user' => $user,
                'roles' => $user->roles->pluck('name')->toArray(),
            ],
        ]);
    }
}
