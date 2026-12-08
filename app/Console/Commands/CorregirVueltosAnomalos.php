<?php

namespace App\Console\Commands;

use App\Services\PagoVentaService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Corrige ventas cuyo "monto recibido" se tipeó por error (código de barras, referencia del QR...)
 * y generaron un vuelto absurdo que descuadra la caja.
 *
 * Por cada venta afectada:
 * - ventas.monto_pagado = total
 * - detalles_pago_venta.monto_original = monto (el monto ya escalado al total)
 * - movimientos VENTA = monto del detalle de su mismo tipo de pago (o el total si no hay detalle)
 * - se elimina el movimiento VUELTO
 *
 * Las ventas anuladas se omiten: su vuelto ya fue revertido por la anulación y la caja neta cuadra.
 */
class CorregirVueltosAnomalos extends Command
{
    protected $signature = 'cajas:corregir-vueltos
        {--apertura=* : IDs de aperturas específicas}
        {--max= : Vuelto máximo considerado normal (por defecto PagoVentaService::MAX_VUELTO)}
        {--incluir-cerradas : Incluir cajas ya cerradas (por defecto solo cajas abiertas)}
        {--aplicar : Guardar los cambios (sin esta opción solo muestra lo que cambiaría)}';

    protected $description = 'Detecta y corrige ventas con vuelto anómalo (monto recibido tipeado por error) que descuadran la caja.';

    public function handle(): int
    {
        $aplicar = (bool) $this->option('aplicar');
        $max = (float) ($this->option('max') ?: PagoVentaService::MAX_VUELTO);

        $vueltoOpId = DB::table('tipo_operacion_caja')->where('codigo', 'VUELTO')->value('id');
        $ventaOpId  = DB::table('tipo_operacion_caja')->where('codigo', 'VENTA')->value('id');
        $anulOpIds  = DB::table('tipo_operacion_caja')->whereIn('codigo', ['ANULACION', 'ANULADO-VENTA'])->pluck('id');

        if (! $vueltoOpId || ! $ventaOpId) {
            $this->error('No existen los tipos de operación VUELTO / VENTA.');
            return self::FAILURE;
        }

        $query = DB::table('movimientos_caja as m')
            ->join('ventas as v', 'v.id', '=', 'm.venta_id')
            ->leftJoin('cierres_caja as c', 'c.apertura_caja_id', '=', 'm.apertura_caja_id')
            ->where('m.tipo_operacion_id', $vueltoOpId)
            ->where('m.monto', '<', -$max)
            ->whereNotExists(fn ($q) => $q->from('movimientos_caja as a')
                ->whereColumn('a.venta_id', 'v.id')
                ->whereIn('a.tipo_operacion_id', $anulOpIds))
            ->select('m.id as mov_id', 'm.apertura_caja_id', 'm.monto as vuelto', 'v.id as venta_id',
                'v.numero', 'v.total', 'v.monto_pagado', DB::raw('c.id IS NOT NULL as cerrada'))
            ->orderBy('m.apertura_caja_id');

        if ($ids = $this->option('apertura')) {
            $query->whereIn('m.apertura_caja_id', $ids);
        }
        if (! $this->option('incluir-cerradas')) {
            $query->whereNull('c.id');
        }

        $filas = $query->get();

        if ($filas->isEmpty()) {
            $this->info("✅ No hay ventas con vuelto mayor a Bs {$max}" . ($this->option('incluir-cerradas') ? '.' : ' en cajas abiertas.'));
            return self::SUCCESS;
        }

        $this->table(
            ['Apertura', 'Cerrada', 'Venta', 'Total', 'Recibido', 'Vuelto'],
            $filas->map(fn ($f) => [
                $f->apertura_caja_id, $f->cerrada ? 'sí' : 'no', $f->numero,
                number_format($f->total, 2), number_format($f->monto_pagado, 2), number_format($f->vuelto, 2),
            ])
        );

        if ($filas->contains(fn ($f) => $f->cerrada)) {
            $this->warn('⚠️  Hay cajas cerradas: si el vuelto salía de efectivo y la venta era QR, su cierre cambia. Corre luego `cajas:recalcular-esperado`.');
        }

        if (! $aplicar) {
            $this->line('Modo simulación: no se guardó nada. Agrega --aplicar para corregir.');
            return self::SUCCESS;
        }

        DB::transaction(function () use ($filas, $ventaOpId) {
            foreach ($filas as $f) {
                $detalles = DB::table('detalles_pago_venta')->where('venta_id', $f->venta_id)->get(['id', 'tipo_pago_id', 'monto']);

                Log::warning('🛠️ [cajas:corregir-vueltos] Corrigiendo venta', [
                    'venta_id' => $f->venta_id,
                    'numero' => $f->numero,
                    'total' => $f->total,
                    'monto_pagado_anterior' => $f->monto_pagado,
                    'vuelto_eliminado' => $f->vuelto,
                    'movimientos_antes' => DB::table('movimientos_caja')->where('venta_id', $f->venta_id)->get(),
                    'detalles_antes' => DB::table('detalles_pago_venta')->where('venta_id', $f->venta_id)->get(),
                ]);

                DB::table('ventas')->where('id', $f->venta_id)->update(['monto_pagado' => $f->total]);

                foreach ($detalles as $d) {
                    DB::table('detalles_pago_venta')->where('id', $d->id)->update(['monto_original' => $d->monto]);
                }

                $movsVenta = DB::table('movimientos_caja')
                    ->where('venta_id', $f->venta_id)
                    ->where('tipo_operacion_id', $ventaOpId)
                    ->get(['id', 'tipo_pago_id']);

                foreach ($movsVenta as $mv) {
                    $detalle = $detalles->firstWhere('tipo_pago_id', $mv->tipo_pago_id);
                    $monto = $detalle ? $detalle->monto : ($movsVenta->count() === 1 ? $f->total : null);
                    if ($monto !== null) {
                        DB::table('movimientos_caja')->where('id', $mv->id)->update(['monto' => $monto]);
                    }
                }

                DB::table('movimientos_caja')->where('id', $f->mov_id)->delete();
            }
        });

        $this->info("✅ Corregidas {$filas->count()} venta(s). El detalle anterior quedó en el log.");

        return self::SUCCESS;
    }
}
