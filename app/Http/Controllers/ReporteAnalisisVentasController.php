<?php

namespace App\Http\Controllers;

use Carbon\Carbon;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Análisis de ventas: resumen por período, vendedores, categorías/marcas y formas de pago.
 *
 * Reglas:
 * - Solo ventas de la empresa del usuario.
 * - Ventas efectivas = APROBADO (3) y FACTURADO (4). Las ANULADAS (5) y CANCELADAS (6) se informan aparte.
 * - La fecha usada es la de registro (created_at), igual que el listado de ventas y los demás reportes.
 * - Montos de ventas = ventas.total. Categorías y marcas usan el subtotal de cada línea (detalle_ventas.subtotal).
 */
class ReporteAnalisisVentasController extends Controller
{
    private const EFECTIVAS = [3, 4];
    private const ANULADAS = [5, 6];

    public function index(Request $request): Response
    {
        $filtros = $this->validarFiltros($request);

        return Inertia::render('reportes/ventas/analisis', [
            'filtros' => $filtros,
            'datos' => $this->calcular($filtros),
            'usuarios' => DB::table('users')->where('empresa_id', $this->empresaId())->orderBy('name')->get(['id', 'name']),
            'tiposPago' => DB::table('tipos_pago')->where('activo', true)->orderBy('id')->get(['id', 'nombre']),
            'empresaNombre' => $this->empresaNombre(),
        ]);
    }

    /** PDF (A4 vertical) con los mismos filtros. */
    public function pdf(Request $request)
    {
        $filtros = $this->validarFiltros($request);
        $datos = $this->calcular($filtros);

        $html = view('pdf.reportes-ventas.analisis', [
            'filtros' => $filtros,
            'datos' => $datos,
            'filtrosTexto' => $this->describirFiltros($filtros),
            'empresaNombre' => $this->empresaNombre(),
            'usuario' => auth()->user()?->name,
            'generado' => now()->format('d/m/Y H:i'),
        ])->render();

        return \Barryvdh\DomPDF\Facade\Pdf::loadHTML($html)
            ->setPaper('A4', 'portrait')
            ->download('analisis_ventas_' . $filtros['fecha_desde'] . '_' . $filtros['fecha_hasta'] . '.pdf');
    }

    // ─────────────────────────────────────────────────────────────────────────────

    private function validarFiltros(Request $request): array
    {
        $v = $request->validate([
            'fecha_desde' => ['nullable', 'date'],
            'fecha_hasta' => ['nullable', 'date', 'after_or_equal:fecha_desde'],
            'agrupacion' => ['nullable', 'in:auto,dia,semana,mes'],
            'usuario_id' => ['nullable', 'integer'],
            'tipo_pago_id' => ['nullable', 'integer'],
        ]);

        $desde = isset($v['fecha_desde']) ? Carbon::parse($v['fecha_desde']) : now()->startOfMonth();
        $hasta = isset($v['fecha_hasta']) ? Carbon::parse($v['fecha_hasta']) : now();

        // Agrupación automática según el largo del período
        $agrupacion = $v['agrupacion'] ?? 'auto';
        $dias = $desde->diffInDays($hasta) + 1;
        $efectiva = $agrupacion !== 'auto' ? $agrupacion : ($dias <= 45 ? 'dia' : ($dias <= 180 ? 'semana' : 'mes'));

        // Solo usuarios de la empresa
        $usuarioId = isset($v['usuario_id']) && DB::table('users')->where('id', $v['usuario_id'])->where('empresa_id', $this->empresaId())->exists()
            ? (int) $v['usuario_id'] : null;

        return [
            'fecha_desde' => $desde->toDateString(),
            'fecha_hasta' => $hasta->toDateString(),
            'agrupacion' => $agrupacion,
            'agrupacion_efectiva' => $efectiva,
            'usuario_id' => $usuarioId,
            'tipo_pago_id' => isset($v['tipo_pago_id']) ? (int) $v['tipo_pago_id'] : null,
        ];
    }

    /** Consulta base de ventas del período y la empresa, con los filtros de usuario y pago. */
    private function ventas(array $f, string $desde, string $hasta)
    {
        return DB::table('ventas')
            ->where('ventas.empresa_id', $this->empresaId())
            ->whereBetween('ventas.created_at', [Carbon::parse($desde)->startOfDay(), Carbon::parse($hasta)->endOfDay()])
            ->when($f['usuario_id'], fn ($q, $id) => $q->where('ventas.usuario_id', $id))
            ->when($f['tipo_pago_id'], fn ($q, $id) => $q->where('ventas.tipo_pago_id', $id));
    }

    private function calcular(array $f): array
    {
        $desde = $f['fecha_desde'];
        $hasta = $f['fecha_hasta'];

        $kpis = $this->kpis($f, $desde, $hasta);

        // Período anterior de igual duración, inmediatamente antes
        $dias = Carbon::parse($desde)->diffInDays(Carbon::parse($hasta)) + 1;
        $antHasta = Carbon::parse($desde)->subDay();
        $antDesde = $antHasta->copy()->subDays($dias - 1);
        $anterior = $this->kpis($f, $antDesde->toDateString(), $antHasta->toDateString());

        $variacion = fn ($actual, $previo) => $previo > 0 ? round(($actual - $previo) / $previo * 100, 1) : null;

        return [
            'kpis' => $kpis,
            'anterior' => [
                'desde' => $antDesde->toDateString(),
                'hasta' => $antHasta->toDateString(),
                'total' => $anterior['total'],
                'ventas' => $anterior['ventas'],
                'ticket' => $anterior['ticket'],
                'var_total' => $variacion($kpis['total'], $anterior['total']),
                'var_ventas' => $variacion($kpis['ventas'], $anterior['ventas']),
                'var_ticket' => $variacion($kpis['ticket'], $anterior['ticket']),
            ],
            'serie' => $this->serie($f, $desde, $hasta),
            'vendedores' => $this->vendedores($f, $desde, $hasta, $kpis['total']),
            'categorias' => $this->porAtributo($f, $desde, $hasta, 'categorias', 'categoria_id', 'Sin categoría'),
            'marcas' => $this->porAtributo($f, $desde, $hasta, 'marcas', 'marca_id', 'Sin marca'),
            'pagos' => $this->pagos($f, $desde, $hasta, $kpis['total']),
        ];
    }

    private function kpis(array $f, string $desde, string $hasta): array
    {
        $ef = $this->ventas($f, $desde, $hasta)->whereIn('ventas.estado_documento_id', self::EFECTIVAS)
            ->selectRaw('count(*) as ventas, coalesce(sum(total),0) as total, coalesce(sum(descuento),0) as descuentos, count(distinct cliente_id) as clientes')
            ->first();
        $an = $this->ventas($f, $desde, $hasta)->whereIn('ventas.estado_documento_id', self::ANULADAS)
            ->selectRaw('count(*) as ventas, coalesce(sum(total),0) as total')->first();
        $unidades = $this->ventas($f, $desde, $hasta)->whereIn('ventas.estado_documento_id', self::EFECTIVAS)
            ->join('detalle_ventas', 'detalle_ventas.venta_id', '=', 'ventas.id')
            ->sum('detalle_ventas.cantidad');

        $ventas = (int) $ef->ventas;
        $total = (float) $ef->total;

        return [
            'ventas' => $ventas,
            'total' => round($total, 2),
            'ticket' => $ventas > 0 ? round($total / $ventas, 2) : 0,
            'unidades' => round((float) $unidades, 2),
            'clientes' => (int) $ef->clientes,
            'descuentos' => round((float) $ef->descuentos, 2),
            'anuladas' => (int) $an->ventas,
            'anuladas_monto' => round((float) $an->total, 2),
        ];
    }

    /** Ventas por día / semana / mes, rellenando los períodos sin ventas con 0. */
    private function serie(array $f, string $desde, string $hasta): array
    {
        $g = $f['agrupacion_efectiva'];
        $trunc = ['dia' => 'day', 'semana' => 'week', 'mes' => 'month'][$g];

        $filas = $this->ventas($f, $desde, $hasta)
            ->selectRaw("date_trunc('{$trunc}', ventas.created_at)::date as periodo")
            ->selectRaw('sum(case when estado_documento_id in (3,4) then 1 else 0 end) as ventas')
            ->selectRaw('coalesce(sum(case when estado_documento_id in (3,4) then total else 0 end),0) as total')
            ->selectRaw('sum(case when estado_documento_id in (5,6) then 1 else 0 end) as anuladas')
            ->groupBy('periodo')->get()->keyBy(fn ($r) => (string) $r->periodo);

        $inicio = Carbon::parse($desde);
        $inicio = match ($g) { 'semana' => $inicio->startOfWeek(), 'mes' => $inicio->startOfMonth(), default => $inicio };
        $paso = ['dia' => '1 day', 'semana' => '1 week', 'mes' => '1 month'][$g];

        $serie = [];
        $limite = Carbon::parse($desde);
        foreach (CarbonPeriod::create($inicio, $paso, Carbon::parse($hasta)) as $p) {
            $k = $p->toDateString();
            $r = $filas->get($k);
            // La primera semana/mes puede empezar antes del filtro: se etiqueta desde la fecha "Desde"
            $p = $p->lt($limite) ? $limite->copy() : $p;
            $ventas = (int) ($r->ventas ?? 0);
            $total = (float) ($r->total ?? 0);
            $serie[] = [
                'periodo' => $p->toDateString(),
                'etiqueta' => match ($g) {
                    'mes' => ucfirst($p->locale('es')->translatedFormat('M Y')),
                    'semana' => 'Sem ' . $p->format('d/m'),
                    default => $p->format('d/m'),
                },
                'ventas' => $ventas,
                'total' => round($total, 2),
                'ticket' => $ventas > 0 ? round($total / $ventas, 2) : 0,
                'anuladas' => (int) ($r->anuladas ?? 0),
            ];
        }

        return $serie;
    }

    private function vendedores(array $f, string $desde, string $hasta, float $totalGeneral): array
    {
        return $this->ventas($f, $desde, $hasta)
            ->leftJoin('users', 'users.id', '=', 'ventas.usuario_id')
            ->selectRaw("ventas.usuario_id as id, coalesce(users.name, 'Sin usuario') as nombre")
            ->selectRaw('sum(case when estado_documento_id in (3,4) then 1 else 0 end) as ventas')
            ->selectRaw('coalesce(sum(case when estado_documento_id in (3,4) then total else 0 end),0) as total')
            ->selectRaw('count(distinct case when estado_documento_id in (3,4) then cliente_id end) as clientes')
            ->selectRaw('sum(case when estado_documento_id in (5,6) then 1 else 0 end) as anuladas')
            ->selectRaw('coalesce(sum(case when estado_documento_id in (5,6) then total else 0 end),0) as anuladas_monto')
            ->groupBy('ventas.usuario_id', 'users.name')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'nombre' => $r->nombre,
                'ventas' => (int) $r->ventas,
                'total' => round((float) $r->total, 2),
                'ticket' => $r->ventas > 0 ? round($r->total / $r->ventas, 2) : 0,
                'clientes' => (int) $r->clientes,
                'anuladas' => (int) $r->anuladas,
                'anuladas_monto' => round((float) $r->anuladas_monto, 2),
                'participacion' => $totalGeneral > 0 ? round($r->total / $totalGeneral * 100, 1) : 0,
            ])->values()->all();
    }

    /** Ventas por categoría o marca, desde las líneas de venta (subtotal por línea). */
    private function porAtributo(array $f, string $desde, string $hasta, string $tabla, string $fk, string $sinNombre): array
    {
        $filas = $this->ventas($f, $desde, $hasta)
            ->whereIn('ventas.estado_documento_id', self::EFECTIVAS)
            ->join('detalle_ventas', 'detalle_ventas.venta_id', '=', 'ventas.id')
            ->join('productos', 'productos.id', '=', 'detalle_ventas.producto_id')
            ->leftJoin($tabla, "{$tabla}.id", '=', "productos.{$fk}")
            ->selectRaw("productos.{$fk} as id, coalesce({$tabla}.nombre, ?) as nombre", [$sinNombre])
            ->selectRaw('coalesce(sum(detalle_ventas.subtotal),0) as monto')
            ->selectRaw('coalesce(sum(detalle_ventas.cantidad),0) as unidades')
            ->selectRaw('count(distinct ventas.id) as ventas')
            ->selectRaw('count(distinct detalle_ventas.producto_id) as productos')
            ->groupBy("productos.{$fk}", "{$tabla}.nombre")
            ->orderByDesc('monto')
            ->get();

        $total = (float) $filas->sum('monto');

        return $filas->map(fn ($r) => [
            'id' => $r->id,
            'nombre' => $r->nombre,
            'monto' => round((float) $r->monto, 2),
            'unidades' => round((float) $r->unidades, 2),
            'ventas' => (int) $r->ventas,
            'productos' => (int) $r->productos,
            'participacion' => $total > 0 ? round($r->monto / $total * 100, 1) : 0,
        ])->values()->all();
    }

    private function pagos(array $f, string $desde, string $hasta, float $totalGeneral): array
    {
        return $this->ventas($f, $desde, $hasta)
            ->whereIn('ventas.estado_documento_id', self::EFECTIVAS)
            ->leftJoin('tipos_pago', 'tipos_pago.id', '=', 'ventas.tipo_pago_id')
            ->selectRaw("ventas.tipo_pago_id as id, coalesce(tipos_pago.nombre, 'Sin forma de pago') as nombre, coalesce(tipos_pago.es_credito, false) as es_credito")
            ->selectRaw('count(*) as ventas, coalesce(sum(total),0) as total')
            ->groupBy('ventas.tipo_pago_id', 'tipos_pago.nombre', 'tipos_pago.es_credito')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($r) => [
                'id' => $r->id,
                'nombre' => $r->nombre,
                'es_credito' => (bool) $r->es_credito,
                'ventas' => (int) $r->ventas,
                'total' => round((float) $r->total, 2),
                'ticket' => $r->ventas > 0 ? round($r->total / $r->ventas, 2) : 0,
                'participacion' => $totalGeneral > 0 ? round($r->total / $totalGeneral * 100, 1) : 0,
            ])->values()->all();
    }

    private function describirFiltros(array $f): array
    {
        $t = ['Período: ' . Carbon::parse($f['fecha_desde'])->format('d/m/Y') . ' – ' . Carbon::parse($f['fecha_hasta'])->format('d/m/Y')];
        $t[] = 'Agrupación: ' . ['dia' => 'por día', 'semana' => 'por semana', 'mes' => 'por mes'][$f['agrupacion_efectiva']];
        if ($f['usuario_id']) {
            $t[] = 'Vendedor: ' . (DB::table('users')->where('id', $f['usuario_id'])->value('name') ?? $f['usuario_id']);
        }
        if ($f['tipo_pago_id']) {
            $t[] = 'Pago: ' . (DB::table('tipos_pago')->where('id', $f['tipo_pago_id'])->value('nombre') ?? $f['tipo_pago_id']);
        }

        return $t;
    }

    private function empresaId(): ?int
    {
        return auth()->user()?->empresa_id;
    }

    private function empresaNombre(): ?string
    {
        $e = auth()->user()?->empresa;

        return $e?->nombre_comercial ?? $e?->razon_social;
    }
}
