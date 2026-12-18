<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Lista ventas con pago mixto (varios medios de pago) y vuelto, cuyos detalles de pago se escalaron
 * proporcionalmente y quedaron con centavos "raros" (ej. efectivo 88,97 + QR 32,03).
 * Solo lectura: no modifica nada.
 */
class BuscarVentasPagoEscalado extends Command
{
    protected $signature = 'cajas:buscar-pagos-escalados
        {--apertura=* : IDs de aperturas específicas}
        {--abiertas : Solo cajas abiertas}
        {--desde= : Ventas desde esta fecha (YYYY-MM-DD)}
        {--hasta= : Ventas hasta esta fecha (YYYY-MM-DD)}';

    protected $description = 'Busca ventas con pago mixto y vuelto cuyos detalles de pago quedaron con decimales por el escalado proporcional (solo lectura).';

    public function handle(): int
    {
        // Ventas con 2+ detalles de pago donde algún monto registrado difiere de lo entregado (hubo escalado)
        $ventaIds = DB::table('detalles_pago_venta')
            ->select('venta_id')
            ->groupBy('venta_id')
            ->havingRaw('COUNT(*) > 1')
            ->havingRaw('SUM(ABS(COALESCE(monto_original, monto) - monto)) > 0.001')
            ->pluck('venta_id');

        if ($ventaIds->isEmpty()) {
            $this->info('✅ No hay ventas con pago mixto escalado.');
            return self::SUCCESS;
        }

        // Apertura de caja de cada venta (desde sus movimientos)
        $aperturas = DB::table('movimientos_caja as m')
            ->leftJoin('cierres_caja as c', 'c.apertura_caja_id', '=', 'm.apertura_caja_id')
            ->whereIn('m.venta_id', $ventaIds)
            ->whereNotNull('m.apertura_caja_id')
            ->groupBy('m.venta_id')
            ->select('m.venta_id', DB::raw('MIN(m.apertura_caja_id) as apertura_id'), DB::raw('MAX(CASE WHEN c.id IS NULL THEN 0 ELSE 1 END) as cerrada'))
            ->get()
            ->keyBy('venta_id');

        $ventas = DB::table('ventas')
            ->whereIn('id', $ventaIds)
            ->when($this->option('desde'), fn ($q, $d) => $q->whereDate('fecha', '>=', $d))
            ->when($this->option('hasta'), fn ($q, $h) => $q->whereDate('fecha', '<=', $h))
            ->orderBy('id')
            ->get(['id', 'numero', 'fecha', 'total', 'monto_pagado'])
            ->filter(function ($v) use ($aperturas) {
                $ap = $aperturas->get($v->id);
                if ($ids = $this->option('apertura')) {
                    if (! $ap || ! in_array((string) $ap->apertura_id, $ids, true)) {
                        return false;
                    }
                }
                if ($this->option('abiertas') && (! $ap || $ap->cerrada)) {
                    return false;
                }
                return true;
            });

        if ($ventas->isEmpty()) {
            $this->info('✅ No hay ventas con pago mixto escalado para esos filtros.');
            return self::SUCCESS;
        }

        $tiposPago = DB::table('tipos_pago')->pluck('nombre', 'id');
        $detalles  = DB::table('detalles_pago_venta')->whereIn('venta_id', $ventas->pluck('id'))->orderBy('id')->get()->groupBy('venta_id');

        $filas = [];
        $diferenciaPorTipo = [];

        foreach ($ventas as $v) {
            $ap = $aperturas->get($v->id);
            $primera = true;
            foreach ($detalles->get($v->id, collect()) as $d) {
                $entrego   = (float) ($d->monto_original ?? $d->monto);
                $registro  = (float) $d->monto;
                $tipo      = $tiposPago[$d->tipo_pago_id] ?? "Tipo {$d->tipo_pago_id}";
                $diferenciaPorTipo[$tipo] = ($diferenciaPorTipo[$tipo] ?? 0) + ($registro - $entrego);

                $filas[] = [
                    $primera ? $v->numero : '',
                    $primera ? ($ap ? $ap->apertura_id . ($ap->cerrada ? '' : ' (abierta)') : '—') : '',
                    $primera ? number_format($v->total, 2) : '',
                    $primera ? number_format((float) $v->monto_pagado - (float) $v->total, 2) : '',
                    $tipo,
                    number_format($entrego, 2),
                    number_format($registro, 2),
                ];
                $primera = false;
            }
        }

        $this->table(['Venta', 'Apertura', 'Total', 'Vuelto', 'Medio', 'Entregó', 'Registrado'], $filas);

        $this->newLine();
        $this->info("{$ventas->count()} venta(s) con pago mixto escalado.");
        $this->line('Diferencia acumulada (registrado − entregado) por medio de pago:');
        foreach ($diferenciaPorTipo as $tipo => $dif) {
            $this->line(sprintf('  %-22s %12s', $tipo, number_format($dif, 2)));
        }
        $this->line('Nota: el vuelto sale del efectivo, así que lo correcto sería QR = entregado y efectivo = total − QR.');

        return self::SUCCESS;
    }
}
