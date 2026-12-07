<?php

namespace App\Exceptions\Caja;

use RuntimeException;

/**
 * El movimiento dejaría la caja en negativo.
 */
class SaldoInsuficienteException extends RuntimeException
{
    public function __construct(string $message, public readonly array $saldo = [])
    {
        parent::__construct($message);
    }
}
