<?php

namespace App\Exports\Concerns;

/**
 * Ancho de columnas: ['A' => 20, 'B' => 35, ...].
 *
 * Mismo contrato que maatwebsite/excel v3, para que las clases de app/Exports
 * funcionen con App\Exports\Excel sin depender de esa librería.
 * Sin tipos de retorno a propósito: las implementaciones pueden declararlos o no.
 */
interface WithColumnWidths
{
    public function columnWidths();
}
