<?php

namespace App\Exports\Concerns;

/**
 * Los datos salen de una consulta Eloquent/Query Builder; se recorre por lotes para no cargar todo en memoria.
 *
 * Mismo contrato que maatwebsite/excel v3, para que las clases de app/Exports
 * funcionen con App\Exports\Excel sin depender de esa librería.
 * Sin tipos de retorno a propósito: las implementaciones pueden declararlos o no.
 */
interface FromQuery
{
    public function query();
}
