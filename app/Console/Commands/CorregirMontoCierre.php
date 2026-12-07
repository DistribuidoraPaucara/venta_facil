<?php

namespace App\Console\Commands;

use App\Models\AuditoriaCaja;
use App\Models\CierreCaja;
use App\Models\MovimientoCaja;
use App\Models\TipoOperacionCaja;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Corrige el monto contado (monto_real) de un cierre de caja mal digitado.
 *
 * Recalcula la diferencia, actualiza el movimiento AJUSTE de esa apertura, deja una nota
 * en las observaciones del cierre y lo registra en auditoria_cajas.
 * Por defecto NO escribe nada: solo muestra lo que haría.
 *
 * Ejemplos:
 *   php artisan cajas:corregir-cierre --sospechosos                           (lista posibles errores)
 *   php artisan cajas:corregir-cierre 37 --monto-real=10372.50                (simulación)
 *   php artisan cajas:corregir-cierre 37 --monto-real=10372.50 --motivo="Se escribió un millón de más" --ejecutar
 */
class CorregirMontoCierre extends Command
{
    protected $signature = 'cajas:corregir-cierre
        {cierre? : ID del cierre a corregir}
        {--monto-real= : Monto contado correcto (total: efectivo + otros medios)}
        {--motivo= : Por qué se corrige (queda en las observaciones del cierre)}
        {--sospechosos : Lista los cierres cuyo contado es 3 veces o más (o un tercio o menos) del esperado}
        {--ejecutar : Guarda la corrección (sin esta opción solo simula)}';

    protected $description = 'Corrige el monto contado de un cierre de caja mal digitado';

    public function handle(): int
    {
        if ($this->option('sospechosos')) {
            return $this->listarSospechosos();
        }

        $cierre = CierreCaja::with('usuario')->find($this->argument('cierre'));
        if (! $cierre) {
            $this->error('Indica un cierre válido. Usa --sospechosos para ver los posibles errores.');

            return self::FAILURE;
        }

        $montoReal = $this->option('monto-real');
        if ($montoReal === null || ! is_numeric($montoReal) || (float) $montoReal < 0) {
            $this->error('Indica el monto contado correcto con --monto-real=1234.50');

            return self::FAILURE;
        }

        $montoReal      = round((float) $montoReal, 2);
        $esperado       = (float) $cierre->monto_esperado;
        $montoAnterior  = (float) $cierre->monto_real;
        $difAnterior    = (float) $cierre->diferencia;
        $nuevaDif       = round($montoReal - $esperado, 2);
        $motivo         = trim((string) $this->option('motivo'));

        $tipoAjuste = TipoOperacionCaja::where('codigo', 'AJUSTE')->first();
        $ajustes    = $tipoAjuste
            ? MovimientoCaja::where('apertura_caja_id', $cierre->apertura_caja_id)->where('tipo_operacion_id', $tipoAjuste->id)->get()
            : collect();

        $this->info("Cierre #{$cierre->id} · {$cierre->usuario?->name} · " . $cierre->fecha?->format('d/m/Y H:i'));
        $this->table(['', 'Antes', 'Después'], [
            ['Esperado', $this->bs($esperado), $this->bs($esperado)],
            ['Contado', $this->bs($montoAnterior), $this->bs($montoReal)],
            ['Diferencia', $this->bs($difAnterior), $this->bs($nuevaDif)],
            ['Ajuste en caja', $ajustes->isEmpty() ? '—' : $this->bs((float) $ajustes->sum('monto')), abs($nuevaDif) >= 0.01 ? $this->bs($nuevaDif) : '— (se elimina)'],
        ]);

        if (abs($montoReal - $montoAnterior) < 0.005) {
            $this->warn('El monto es igual al actual: no hay nada que corregir.');

            return self::SUCCESS;
        }

        if (abs($nuevaDif) > max(50, abs($esperado) * 0.1)) {
            $this->warn('La nueva diferencia sigue siendo grande. Revisa el monto antes de ejecutar.');
        }

        if (! $this->option('ejecutar')) {
            $this->line('Simulación: no se guardó nada. Agrega --ejecutar para aplicar la corrección.');

            return self::SUCCESS;
        }

        if ($motivo === '') {
            $this->error('Para guardar indica el motivo con --motivo="..."');

            return self::FAILURE;
        }

        DB::transaction(function () use ($cierre, $montoReal, $montoAnterior, $difAnterior, $nuevaDif, $motivo, $tipoAjuste, $ajustes) {
            $nota = sprintf(
                '[Corrección %s] Contado %s → %s. Motivo: %s',
                now()->format('d/m/Y H:i'),
                number_format($montoAnterior, 2, '.', ''),
                number_format($montoReal, 2, '.', ''),
                $motivo
            );

            $cierre->update([
                'monto_real'    => $montoReal,
                'diferencia'    => $nuevaDif,
                'observaciones' => trim(($cierre->observaciones ?? '') . "\n" . $nota),
            ]);

            // Un solo movimiento AJUSTE por apertura, con la nueva diferencia (o ninguno si cuadra)
            $principal = $ajustes->first();
            $ajustes->slice(1)->each->delete();

            if (abs($nuevaDif) < 0.01) {
                $principal?->delete();
            } elseif ($principal) {
                $principal->update([
                    'monto'         => $nuevaDif,
                    'observaciones' => "Ajuste por diferencia en cierre #{$cierre->id} - " . ($nuevaDif > 0 ? 'Sobrante' : 'Faltante') . ' (corregido)',
                ]);
            } elseif ($tipoAjuste) {
                MovimientoCaja::create([
                    'caja_id'           => $cierre->caja_id,
                    'apertura_caja_id'  => $cierre->apertura_caja_id,
                    'tipo_operacion_id' => $tipoAjuste->id,
                    'numero_documento'  => 'AJUSTE-' . $cierre->fecha->format('Ymd') . '-' . $cierre->user_id,
                    'observaciones'     => "Ajuste por diferencia en cierre #{$cierre->id} - " . ($nuevaDif > 0 ? 'Sobrante' : 'Faltante') . ' (corregido)',
                    'monto'             => $nuevaDif,
                    'fecha'             => $cierre->fecha,
                    'user_id'           => $cierre->user_id,
                ]);
            }

            AuditoriaCaja::create([
                'user_id'             => $cierre->user_id,
                'caja_id'             => $cierre->caja_id,
                'apertura_caja_id'    => $cierre->apertura_caja_id,
                'accion'              => 'CIERRE_CORREGIDO',
                'operacion_intentada' => 'artisan cajas:corregir-cierre',
                'exitosa'             => true,
                'detalle_operacion'   => [
                    'cierre_id'           => $cierre->id,
                    'monto_real_anterior' => $montoAnterior,
                    'monto_real_nuevo'    => $montoReal,
                    'diferencia_anterior' => $difAnterior,
                    'diferencia_nueva'    => $nuevaDif,
                    'motivo'              => $motivo,
                    'origen'              => 'consola',
                ],
                'ip_address'          => '127.0.0.1',
                'user_agent'          => 'artisan',
            ]);
        });

        $this->info("✅ Cierre #{$cierre->id} corregido.");

        return self::SUCCESS;
    }

    private function listarSospechosos(): int
    {
        $filas = CierreCaja::with('usuario')
            ->whereRaw('ABS(diferencia) > GREATEST(50, ABS(monto_esperado) * 0.1)')
            ->orderBy('id')
            ->get()
            ->filter(function (CierreCaja $c) {
                $proporcion = (float) $c->monto_real / max(abs((float) $c->monto_esperado), 100);

                return $proporcion >= 3 || $proporcion <= 1 / 3;
            })
            ->map(function (CierreCaja $c) {
                $esperado  = (float) $c->monto_esperado;
                $contado   = (float) $c->monto_real;
                $sugerido  = collect([10, 100, 1000, 0.1, 0.01, 0.001])
                    ->map(fn ($f) => round($contado / $f, 2))
                    ->first(fn ($m) => abs($m - $esperado) <= max(50, abs($esperado) * 0.1));

                return [
                    $c->id,
                    $c->fecha?->format('d/m/Y'),
                    $c->usuario?->name,
                    $this->bs($esperado),
                    $this->bs($contado),
                    $this->bs((float) $c->diferencia),
                    $sugerido !== null ? $this->bs($sugerido) : '—',
                ];
            });

        if ($filas->isEmpty()) {
            $this->info('✅ No hay cierres con montos sospechosos.');

            return self::SUCCESS;
        }

        $this->table(['Cierre', 'Fecha', 'Usuario', 'Esperado', 'Contado', 'Diferencia', '¿Quiso decir?'], $filas->values()->all());
        $this->line('Corrige con: php artisan cajas:corregir-cierre {id} --monto-real=... --motivo="..." --ejecutar');

        return self::SUCCESS;
    }

    private function bs(float $monto): string
    {
        return 'Bs ' . number_format($monto, 2, ',', '.');
    }
}
