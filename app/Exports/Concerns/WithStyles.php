<?php

namespace App\Exports\Concerns;

use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * Estilos por fila (1 => [...]), por columna ('A' => [...]) o por rango ('A1:C1' => [...]),
 * con el formato de PhpSpreadsheet Style::applyFromArray().
 *
 * Mismo contrato que maatwebsite/excel v3, para que las clases de app/Exports
 * funcionen con App\Exports\Excel sin depender de esa librería.
 * Sin tipos de retorno a propósito: las implementaciones pueden declararlos o no.
 */
interface WithStyles
{
    public function styles(Worksheet $sheet);
}
