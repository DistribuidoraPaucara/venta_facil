<?php

namespace App\Services;

use App\Models\AperturaCaja;
use App\Models\MovimientoCaja;
use App\Models\TipoPago;

/**
 * Saldo disponible en la caja abierta, separado por medio de pago.
 *
 * Es el mismo número que la pantalla de Caja muestra como "💵 Efectivo a contar en caja"
 * (DesgloseMovimientoCajaService → totales): la suma de todos los movimientos de la apertura
 * por medio de pago (apertura + cobros − egresos − vueltos). Se calcula con un SUM para que
 * sea liviano, porque también se muestra en el navbar de todas las páginas.
 */
class SaldoCajaService
{
    /**
     * @return array{apertura_caja_id:int, efectivo:float, transferencia:float, total:float}
     */
    public function obtener(AperturaCaja $apertura): array
    {
        $idsTipoPago = TipoPago::whereIn('codigo', ['EFECTIVO', 'TRANSFERENCIA/QR'])->pluck('id', 'codigo');

        $sumas = MovimientoCaja::where('apertura_caja_id', $apertura->id)
            ->whereIn('tipo_pago_id', $idsTipoPago->values())
            ->groupBy('tipo_pago_id')
            ->selectRaw('tipo_pago_id, SUM(monto) as total')
            ->pluck('total', 'tipo_pago_id');

        $efectivo = round((float) ($sumas[$idsTipoPago['EFECTIVO'] ?? 0] ?? 0), 2);
        $transferencia = round((float) ($sumas[$idsTipoPago['TRANSFERENCIA/QR'] ?? 0] ?? 0), 2);

        return [
            'apertura_caja_id' => $apertura->id,
            'efectivo' => $efectivo,
            'transferencia' => $transferencia,
            'total' => round($efectivo + $transferencia, 2),
        ];
    }

    /**
     * Saldo de la caja abierta del usuario actual, o null si no tiene caja abierta.
     */
    public function obtenerDeCajaAbierta(): ?array
    {
        $apertura = app(CajaAbiertaService::class)->obtenerAperturaAbierta();

        return $apertura ? $this->obtener($apertura) : null;
    }
}
