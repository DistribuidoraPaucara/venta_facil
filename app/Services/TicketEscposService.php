<?php

namespace App\Services;

use App\Helpers\FormatHelper;
use App\Models\Empresa;
use App\Models\Venta;

/**
 * Ticket de venta de 80 mm en ESC/POS (los bytes que entiende la impresora térmica).
 *
 * No se conecta a ninguna impresora: devuelve los bytes y la app móvil los envía por la red de la tienda
 * (IP de la impresora, puerto 9100). Así funciona igual con el servidor local o en la nube.
 *
 * Mismo contenido que resources/views/impresion/ventas/ticket-80.blade.php: si cambia uno, revisar el otro.
 */
class TicketEscposService
{
    /** Columnas de la fuente normal (A) en 80 mm */
    private const ANCHO = 48;

    /** Columnas del detalle: producto, cantidad x precio, importe (suman ANCHO) */
    private const COL_PRODUCTO = 23;
    private const COL_CANTIDAD = 15;
    private const COL_IMPORTE  = 10;

    /** Tamaño máximo del logo, en puntos (el papel tiene 576 de ancho) */
    private const LOGO_ANCHO = 320;
    private const LOGO_ALTO  = 160;

    private string $salida = '';

    public function venta(Venta $v, ?string $impresoPor = null): string
    {
        $v->load([
            'cliente',
            'detalles.producto.comboItems.producto',
            'usuario',
            'preventista',
            'proforma.usuarioCreador',
            'tipoDocumento',
            'moneda',
            'estadoDocumento',
            'direccionCliente',
            'detallesPagoVenta.tipoPago',
        ]);

        $empresa = Empresa::principalFresh(); // la misma que usa el ticket de la web
        $simbolo = $v->moneda->simbolo ?? 'Bs';
        $anulada = in_array(strtoupper($v->estadoDocumento->codigo ?? ''), ['ANULADO', 'ANULADA'], true);

        $this->iniciar();

        // Empresa
        $this->centrar();
        $this->logo($empresa?->logo_footer);
        $this->grande(fn () => $this->parrafo($empresa?->nombre_comercial, intdiv(self::ANCHO, 2)));
        $this->parrafo(collect([
            $empresa?->nit ? "NIT {$empresa->nit}" : null,
            $empresa?->direccion,
            $empresa?->telefono ? "Tel. {$empresa->telefono}" : null,
        ])->filter()->implode(' · '));

        // Documento
        $this->separador();
        $this->negrita(fn () => $this->parrafo(mb_strtoupper($v->tipoDocumento->nombre ?? 'Nota de venta')));
        $this->parrafo('N° ' . str_pad($v->id, 6, '0', STR_PAD_LEFT) . ' · ' . $v->created_at->format('d/m/Y H:i'));
        if ($anulada) {
            $this->grande(fn () => $this->linea('*** ANULADA ***'));
        }
        $this->izquierda();
        if ($anulada && $v->observaciones) {
            $this->parrafo("Motivo: {$v->observaciones}");
        }
        $this->separador();

        // Cliente
        $cliente = mb_strtoupper($v->cliente?->razon_social ?: ($v->cliente?->nombre ?? 'Sin cliente'));
        $this->parrafo("Cliente: {$cliente}" . ($v->cliente?->nit ? " · NIT/CI {$v->cliente->nit}" : ''));
        $direccion = $v->direccionCliente?->direccion ?: $v->direccionCliente?->observaciones;
        if ($direccion) {
            $this->parrafo("Dir.: {$direccion}");
        }
        if ($v->usuario) {
            $preventista = $v->proforma?->usuarioCreador ?? $v->preventista;
            $this->parrafo("Vend.: {$v->usuario->name}"
                . ($preventista && $preventista->id !== $v->usuario->id ? " · Prev. {$preventista->name}" : ''));
        }
        $this->separador();

        // Detalle
        $this->negrita(fn () => $this->fila('Producto', 'Cant x P.U.', 'Importe'));
        foreach ($v->detalles as $d) {
            $nombre = ($d->producto?->nombre ?? 'Producto')
                . ((float) ($d->descuento ?? 0) > 0 ? ' (desc. ' . $this->monto($d->descuento) . ')' : '');
            $this->fila($nombre, $this->cantidad($d->cantidad) . 'x' . $this->monto($d->precio_unitario), $this->monto($d->subtotal));
            if ($d->producto?->es_combo && $d->producto->comboItems?->count()) {
                $this->parrafo('  > ' . $d->producto->comboItems
                    ->map(fn ($i) => $this->cantidad($d->cantidad * $i->cantidad) . ' ' . $i->producto?->nombre)
                    ->implode(' · '));
            }
        }
        $this->separador();

        // Totales y pago (mismas cuentas que la plantilla web)
        $descuento = (float) ($v->descuento ?? 0);
        $total     = (float) $v->total;
        $pagos     = $v->detallesPagoVenta ?? collect();
        $recibido  = max((float) ($v->monto_pagado ?? 0), (float) $pagos->sum(fn ($p) => $p->monto_original ?? $p->monto));
        $cambio    = $pagos->isNotEmpty() ? max(0, round($recibido - $total, 2)) : 0;
        $saldo     = max(0, round($total - (float) $pagos->sum('monto'), 2));

        if ($descuento > 0) {
            $this->extremos('Subtotal', $this->monto($total + $descuento));
            $this->extremos('Descuento', '-' . $this->monto($descuento));
        }
        $this->grande(fn () => $this->extremos('TOTAL', "{$simbolo} " . $this->monto($total), intdiv(self::ANCHO, 2)));
        foreach ($pagos as $p) {
            $this->extremos($p->tipoPago->nombre ?? 'Pago', $this->monto($p->monto));
        }
        if ($cambio > 0) {
            $this->extremos('Recibido', $this->monto($recibido));
            $this->negrita(fn () => $this->extremos('Cambio', $this->monto($cambio)));
        }
        if ($saldo > 0 && ! $anulada) {
            $this->negrita(fn () => $this->extremos('Saldo pendiente', $this->monto($saldo)));
        }

        $centavosTotales = (int) round($total * 100);
        $moneda          = ['Bs' => 'Bolivianos', '$' => 'Dólares', 'Rs' => 'Reales'][$simbolo] ?? 'Bolivianos';
        $this->parrafo('Son: ' . FormatHelper::numeroALetras(intdiv($centavosTotales, 100))
            . ' ' . str_pad($centavosTotales % 100, 2, '0', STR_PAD_LEFT) . "/100 {$moneda}");

        if (! $anulada && $v->observaciones) {
            $this->parrafo("Obs.: {$v->observaciones}");
        }

        // Pie
        $this->separador();
        $this->centrar();
        $this->negrita(fn () => $this->linea('¡Gracias por su compra!'));
        $this->parrafo($empresa?->configuracion_impresion['pie_ticket'] ?? null);
        $this->parrafo('Impreso ' . now()->format('d/m/Y H:i') . ($impresoPor ? " · {$impresoPor}" : ''));

        return $this->terminar();
    }

    // ───────────────────────── Comandos de la impresora ─────────────────────────

    private function iniciar(): void
    {
        // ESC @: reiniciar · FS .: salir del modo chino (si no, los acentos salen como caracteres chinos)
        // ESC t 2: tabla de caracteres CP850 (español)
        $this->salida = "\x1B@" . "\x1C." . "\x1Bt\x02";
    }

    private function terminar(): string
    {
        // GS V 65 n: avanza el papel hasta la cuchilla (más n puntos) y corta
        return $this->salida . "\x1DV\x41\x03";
    }

    private function centrar(): void
    {
        $this->salida .= "\x1Ba\x01";
    }

    private function izquierda(): void
    {
        $this->salida .= "\x1Ba\x00";
    }

    private function negrita(callable $contenido): void
    {
        $this->salida .= "\x1BE\x01";
        $contenido();
        $this->salida .= "\x1BE\x00";
    }

    /** Doble ancho y alto, en negrita: entran la mitad de columnas */
    private function grande(callable $contenido): void
    {
        $this->salida .= "\x1D!\x11";
        $this->negrita($contenido);
        $this->salida .= "\x1D!\x00";
    }

    // ───────────────────────── Texto ─────────────────────────

    private function linea(string $texto): void
    {
        $this->salida .= $this->codificar($texto) . "\n";
    }

    /** Texto repartido en varias líneas, sin partir palabras */
    private function parrafo(?string $texto, int $ancho = self::ANCHO): void
    {
        foreach ($this->partir((string) $texto, $ancho) as $linea) {
            $this->linea($linea);
        }
    }

    private function separador(): void
    {
        $this->linea(str_repeat('-', self::ANCHO));
    }

    /** Etiqueta a la izquierda y valor a la derecha, en la misma línea */
    private function extremos(string $etiqueta, string $valor, int $ancho = self::ANCHO): void
    {
        $etiqueta = mb_substr($etiqueta, 0, max(0, $ancho - mb_strlen($valor) - 1));
        $this->linea($this->rellenar($etiqueta, $ancho - mb_strlen($valor)) . $valor);
    }

    /** Línea del detalle: si el nombre es largo sigue debajo, en su propia columna */
    private function fila(string $producto, string $cantidad, string $importe): void
    {
        $nombre = $this->partir($producto, self::COL_PRODUCTO - 1) ?: [''];
        $cabe   = mb_strlen($cantidad) <= self::COL_CANTIDAD && mb_strlen($importe) < self::COL_IMPORTE;

        if (! $cabe) { // montos muy grandes: nombre arriba y cifras debajo, sin recortar nada
            $this->parrafo($producto);
            $this->extremos("  {$cantidad}", $importe);

            return;
        }

        foreach ($nombre as $i => $parte) {
            $this->linea($i > 0 ? $parte : $this->rellenar($parte, self::COL_PRODUCTO)
                . $this->rellenar($cantidad, self::COL_CANTIDAD, true)
                . $this->rellenar($importe, self::COL_IMPORTE, true));
        }
    }

    private function rellenar(string $texto, int $ancho, bool $aLaDerecha = false): string
    {
        $espacios = str_repeat(' ', max(0, $ancho - mb_strlen($texto)));

        return $aLaDerecha ? $espacios . $texto : $texto . $espacios;
    }

    /** @return string[] */
    private function partir(string $texto, int $ancho): array
    {
        $lineas = [];
        foreach (preg_split('/\R/u', $texto) as $renglon) {
            $actual = preg_match('/^ +/', $renglon, $sangria) ? rtrim($sangria[0], "\n") : '';
            $vacia  = true;
            foreach (preg_split('/\s+/u', trim($renglon), -1, PREG_SPLIT_NO_EMPTY) as $palabra) {
                if (! $vacia && mb_strlen($actual) + 1 + mb_strlen($palabra) > $ancho) {
                    $lineas[] = $actual;
                    $actual   = '';
                    $vacia    = true;
                }
                $actual .= ($vacia ? '' : ' ') . $palabra;
                $vacia   = false;
                while (mb_strlen($actual) > $ancho) { // palabra más larga que la columna
                    $lineas[] = mb_substr($actual, 0, $ancho);
                    $actual   = mb_substr($actual, $ancho);
                }
            }
            if (! $vacia && $actual !== '') {
                $lineas[] = $actual;
            }
        }

        return $lineas;
    }

    private function codificar(string $texto): string
    {
        // Caracteres que no existen en CP850
        $texto = strtr($texto, ['’' => "'", '‘' => "'", '“' => '"', '”' => '"', '–' => '-', '—' => '-', '−' => '-', '…' => '...', '•' => '·', '€' => 'EUR', "\t" => ' ']);
        // Los caracteres de control de un nombre u observación no deben llegar a la impresora como comandos
        $texto = preg_replace('/[\x00-\x1F\x7F]/u', '', $texto) ?? '';

        return mb_convert_encoding($texto, 'CP850', 'UTF-8');
    }

    private function monto($n): string
    {
        return number_format((float) $n, 2, ',', '.');
    }

    /** 10 → "10", 2.5 → "2,5" */
    private function cantidad($n): string
    {
        return rtrim(rtrim(number_format((float) $n, 3, ',', '.'), '0'), ',');
    }

    // ───────────────────────── Logo ─────────────────────────

    /** Logo de impresiones en blanco y negro (GS v 0). Si falta o no se puede leer, el ticket sale sin logo. */
    private function logo(?string $url): void
    {
        $ruta = $url ? public_path($url) : null;
        if (! $ruta || ! is_file($ruta)) {
            return;
        }
        $original = @imagecreatefromstring((string) file_get_contents($ruta));
        if (! $original) {
            return;
        }

        $escala = min(self::LOGO_ANCHO / imagesx($original), self::LOGO_ALTO / imagesy($original), 1);
        $ancho  = max(8, intdiv((int) round(imagesx($original) * $escala), 8) * 8); // múltiplo de 8: un bit por punto
        $alto   = max(1, (int) round(imagesy($original) * $escala));

        $imagen = imagecreatetruecolor($ancho, $alto);
        imagefill($imagen, 0, 0, imagecolorallocate($imagen, 255, 255, 255)); // lo transparente queda blanco
        imagecopyresampled($imagen, $original, 0, 0, 0, 0, $ancho, $alto, imagesx($original), imagesy($original));

        // Tramado Floyd-Steinberg: los colores y grises se ven como puntos en vez de perderse
        $gris = [];
        for ($y = 0; $y < $alto; $y++) {
            for ($x = 0; $x < $ancho; $x++) {
                $c            = imagecolorat($imagen, $x, $y);
                $gris[$y][$x] = 0.299 * (($c >> 16) & 255) + 0.587 * (($c >> 8) & 255) + 0.114 * ($c & 255);
            }
        }
        $datos = '';
        for ($y = 0; $y < $alto; $y++) {
            $byte = 0;
            for ($x = 0; $x < $ancho; $x++) {
                $negro = $gris[$y][$x] < 128;
                $error = $gris[$y][$x] - ($negro ? 0 : 255);
                foreach ([[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] as [$dx, $dy, $peso]) {
                    if (isset($gris[$y + $dy][$x + $dx])) {
                        $gris[$y + $dy][$x + $dx] += $error * $peso / 16;
                    }
                }
                $byte = ($byte << 1) | ($negro ? 1 : 0);
                if ($x % 8 === 7) {
                    $datos .= chr($byte);
                    $byte = 0;
                }
            }
        }

        $this->salida .= "\x1Dv0\x00" . pack('v', intdiv($ancho, 8)) . pack('v', $alto) . $datos . "\n";
    }
}
