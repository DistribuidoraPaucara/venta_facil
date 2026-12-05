<?php

namespace App\Exports\Concerns;

/**
 * Los datos de la exportación salen de una colección (o array).
 *
 * Mismo contrato que maatwebsite/excel v3, para que las clases de app/Exports
 * funcionen con App\Exports\Excel sin depender de esa librería.
 * Sin tipos de retorno a propósito: las implementaciones pueden declararlos o no.
 */
interface FromCollection
{
    public function collection();
}
