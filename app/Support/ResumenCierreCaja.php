<?php

namespace App\Support;

use App\Models\AperturaCaja;
use App\Models\CierreCaja;
use Illuminate\Support\Collection;

/**
 * Cifras de un cierre de caja ya listas para imprimir (ticket 80 mm y A4).
 * Parte de lo que entrega CierreCajaService::calcularDatos(), para que todos los formatos muestren lo mismo.
 */
class ResumenCierreCaja
{
    /**
     * @param  array  $datos  Resultado de CierreCajaService::calcularDatos()
     */
    public static function armar(array $datos): array
    {
        /** @var AperturaCaja $apertura */
        $apertura = $datos['apertura'];
        /** @var CierreCaja $cierre */
        $cierre = $datos['cierre'];
        $ee     = $datos['efectivoEsperado'] ?? [];

        // Ventas por medio de pago: solo medios con movimiento; el crédito va aparte
        $ventasMedios = collect($datos['ventasPorTipoPagoCompleto'] ?? [])
            ->reject(fn ($r, $tipo) => in_array(mb_strtolower($tipo), ['crédito', 'credito'], true))
            ->filter(fn ($r) => ($r['cantidad'] ?? 0) > 0 || ($r['total'] ?? 0) > 0);
        $ventasCreditoMonto = (float) ($datos['sumatorialVentasCredito'] ?? 0);
        $ventasCreditoCant  = (int) ($datos['cantidadVentasCredito'] ?? 0);

        // Flujo de caja
        $montoInicial = (float) ($ee['apertura'] ?? $apertura->monto_apertura);
        $ingresos     = (float) ($ee['total_ingresos'] ?? 0);
        $egresos      = (float) ($ee['total_egresos'] ?? 0);
        $vueltos      = (float) ($ee['vueltos'] ?? 0);
        $esperado     = (float) ($ee['total'] ?? $cierre->monto_esperado);

        // Lo contado por medio queda en observaciones como "[Conteo] Efectivo: 607.00 | QR: 906.00"
        $conteo = [];
        if (preg_match('/\[Conteo\]\s*(.+)/u', (string) $cierre->observaciones, $m)) {
            foreach (explode(' | ', $m[1]) as $par) {
                $pos = mb_strrpos($par, ':');
                if ($pos !== false) {
                    $conteo[mb_strtolower(trim(mb_substr($par, 0, $pos)))] = (float) trim(mb_substr($par, $pos + 1));
                }
            }
        }
        $arqueo = collect([['medio' => 'Efectivo', 'esperado' => $ee['efectivo'] ?? null]])
            ->concat(collect($ee['otros_medios'] ?? [])->map(fn ($o) => ['medio' => $o['tipo'], 'esperado' => $o['total']]))
            ->filter(fn ($f) => $f['esperado'] !== null)
            ->map(fn ($f) => $f + ['contado' => $conteo[mb_strtolower($f['medio'])] ?? null])
            ->values();

        $diferencia = round((float) $cierre->diferencia, 2);

        return [
            'cajero'             => $apertura->usuario?->name ?? '—',
            'fechaCierre'        => $cierre->created_at ?? $cierre->fecha,
            'ventasMedios'       => $ventasMedios,
            'ventasCreditoMonto' => $ventasCreditoMonto,
            'ventasCreditoCant'  => $ventasCreditoCant,
            'totalVentasCant'    => $ventasMedios->sum('cantidad') + ($ventasCreditoMonto > 0 ? $ventasCreditoCant : 0),
            'totalVentasMonto'   => $ventasMedios->sum('total') + $ventasCreditoMonto,
            'montoInicial'       => $montoInicial,
            'ingresos'           => $ingresos,
            'cobrosCreditos'     => (float) ($ee['pagos_credito'] ?? 0),
            'egresos'            => $egresos,
            'vueltos'            => $vueltos,
            // Los vueltos se muestran restando solo si el servicio los descontó del total
            'restaVueltos'       => $vueltos > 0 && abs(($montoInicial + $ingresos - $egresos - $vueltos) - $esperado) < 0.01,
            'detalleEgresos'     => self::detalleEgresos($ee),
            'esperado'           => $esperado,
            'arqueo'             => $arqueo,
            'contado'            => (float) $cierre->monto_real,
            'diferencia'         => $diferencia,
            'resultado'          => abs($diferencia) < 0.01 ? 'CUADRA' : ($diferencia > 0 ? 'SOBRANTE' : 'FALTANTE'),
            'ventasAnuladas'     => (float) ($datos['sumatorialVentasAnuladas'] ?? 0),
            // Observaciones sin la línea técnica del conteo
            'observaciones'      => trim(preg_replace('/\[Conteo\][^\n]*/u', '', (string) $cierre->observaciones)),
        ];
    }

    private static function detalleEgresos(array $ee): Collection
    {
        return collect([
            'Gastos'          => $ee['gastos'] ?? 0,
            'Pagos de sueldo' => $ee['pagos_sueldo'] ?? 0,
            'Anticipos'       => $ee['anticipos'] ?? 0,
            'Compras'         => $ee['compras'] ?? 0,
            'Devoluciones'    => $ee['devoluciones'] ?? 0,
        ])->filter(fn ($m) => (float) $m > 0);
    }

    public static function bs(float|int|string|null $monto): string
    {
        return number_format((float) $monto, 2, ',', '.');
    }
}
