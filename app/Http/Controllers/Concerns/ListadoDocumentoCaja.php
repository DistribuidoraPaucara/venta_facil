<?php

namespace App\Http\Controllers\Concerns;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

/**
 * Filtros y resumen compartidos por los listados de Egresos e Ingresos.
 */
trait ListadoDocumentoCaja
{
    /** Filtros que acepta el listado (se devuelven a la vista para mantenerlos tras buscar) */
    protected array $filtrosListado = ['numero', 'tipo_operacion_id', 'usuario_id', 'fecha_desde', 'fecha_hasta'];

    protected function aplicarFiltrosListado(Builder $query, Request $request): Builder
    {
        if ($request->filled('numero')) {
            $numero = trim((string) $request->input('numero'));
            // Agrupado: si no, el OR anulaba el resto de filtros
            $query->where(function ($q) use ($numero) {
                $q->where('numero', 'ilike', "%{$numero}%");
                if (ctype_digit($numero)) {
                    $q->orWhere('id', (int) $numero);
                }
            });
        }
        if ($request->filled('tipo_operacion_id')) {
            $query->where('tipo_operacion_caja_id', $request->input('tipo_operacion_id'));
        }
        if ($request->filled('usuario_id')) {
            $query->where('usuario_id', $request->input('usuario_id'));
        }
        if ($request->filled('fecha_desde')) {
            $query->whereDate('fecha', '>=', $request->input('fecha_desde'));
        }
        if ($request->filled('fecha_hasta')) {
            $query->whereDate('fecha', '<=', $request->input('fecha_hasta'));
        }

        return $query;
    }

    /**
     * KPIs sobre el conjunto filtrado. Los anulados se cuentan aparte y no suman al monto.
     *
     * @return array{total: array{monto: float, cantidad: int}, hoy: array{monto: float, cantidad: int}, mes: array{monto: float, cantidad: int}, anulados: int}
     */
    protected function resumenListado(Builder $filtrada): array
    {
        $vigentes = fn () => (clone $filtrada)->whereDoesntHave('estadoDocumento', fn ($q) => $q->where('codigo', 'ANULADO'));
        $agregado = fn (Builder $q) => [
            'monto' => round((float) (clone $q)->sum('total'), 2),
            'cantidad' => (clone $q)->count(),
        ];

        return [
            'total' => $agregado($vigentes()),
            'hoy' => $agregado($vigentes()->whereDate('fecha', today())),
            'mes' => $agregado($vigentes()->whereDate('fecha', '>=', now()->startOfMonth())->whereDate('fecha', '<=', now()->endOfMonth())),
            'anulados' => (clone $filtrada)->whereHas('estadoDocumento', fn ($q) => $q->where('codigo', 'ANULADO'))->count(),
        ];
    }
}
