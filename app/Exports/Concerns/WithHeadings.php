<?php

namespace App\Exports\Concerns;

/**
 * Fila(s) de encabezado. Puede devolver una fila (array de textos) o varias (array de arrays).
 *
 * Mismo contrato que maatwebsite/excel v3, para que las clases de app/Exports
 * funcionen con App\Exports\Excel sin depender de esa librería.
 * Sin tipos de retorno a propósito: las implementaciones pueden declararlos o no.
 */
interface WithHeadings
{
    public function headings();
}
