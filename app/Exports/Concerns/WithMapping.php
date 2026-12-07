<?php

namespace App\Exports\Concerns;

/**
 * Convierte cada registro en una fila (array de valores) o en varias filas (array de arrays).
 *
 * Mismo contrato que maatwebsite/excel v3, para que las clases de app/Exports
 * funcionen con App\Exports\Excel sin depender de esa librería.
 * Sin tipos de retorno a propósito: las implementaciones pueden declararlos o no.
 */
interface WithMapping
{
    public function map($row);
}
