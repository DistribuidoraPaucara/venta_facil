<?php

namespace App\Exports;

use App\Exports\Concerns\FromCollection;
use App\Exports\Concerns\FromQuery;
use App\Exports\Concerns\WithColumnWidths;
use App\Exports\Concerns\WithHeadings;
use App\Exports\Concerns\WithMapping;
use App\Exports\Concerns\WithStyles;
use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Http\Response;
use InvalidArgumentException;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Symfony\Component\HttpFoundation\HeaderUtils;

/**
 * Genera archivos .xlsx a partir de las clases de app/Exports, usando PhpSpreadsheet.
 *
 * Reemplaza a maatwebsite/excel (la v1 instalada no tenía las clases que usa el código
 * y la v3 exige PhpSpreadsheet 1.x, incompatible con la 5.x del proyecto).
 *
 * Uso: return Excel::download(new VisitasExport($filtros), 'visitas.xlsx');
 */
class Excel
{
    /** Registros por lote al recorrer una consulta (FromQuery). */
    private const LOTE = 1000;

    public static function download(object $export, string $filename): Response
    {
        $spreadsheet = self::build($export);

        ob_start();
        (new Xlsx($spreadsheet))->save('php://output');
        $contenido = (string) ob_get_clean();

        $spreadsheet->disconnectWorksheets();

        return new Response($contenido, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $filename,
                self::nombreAscii($filename),
            ),
            'Cache-Control' => 'max-age=0, no-cache, no-store, must-revalidate',
        ]);
    }

    /** Arma la hoja completa; público para poder probar una exportación sin HTTP. */
    public static function build(object $export): Spreadsheet
    {
        $spreadsheet = new Spreadsheet;
        $sheet = $spreadsheet->getActiveSheet();
        $fila = 1;

        if ($export instanceof WithHeadings) {
            foreach (self::comoFilas($export->headings()) as $encabezado) {
                self::escribirFila($sheet, $fila++, $encabezado);
            }
        }

        foreach (self::registros($export) as $registro) {
            $valores = $export instanceof WithMapping ? $export->map($registro) : self::aArray($registro);

            foreach (self::comoFilas($valores) as $valoresFila) {
                self::escribirFila($sheet, $fila++, $valoresFila);
            }
        }

        if ($export instanceof WithColumnWidths) {
            foreach ((array) $export->columnWidths() as $columna => $ancho) {
                $sheet->getColumnDimension($columna)->setWidth($ancho);
            }
        }

        if ($export instanceof WithStyles) {
            $estilos = $export->styles($sheet);

            foreach (is_array($estilos) ? $estilos : [] as $rango => $estilo) {
                // 1 => fila 1 completa; 'A' => columna A; 'A1:C1' => rango
                $coordenada = is_int($rango) ? "{$rango}:{$rango}" : (string) $rango;
                $sheet->getStyle($coordenada)->applyFromArray($estilo);
            }
        }

        return $spreadsheet;
    }

    /** @return iterable<mixed> */
    private static function registros(object $export): iterable
    {
        if ($export instanceof FromCollection) {
            return $export->collection();
        }

        if ($export instanceof FromQuery) {
            $query = $export->query();

            // lazy(): lotes con eager loading (with()) y sin cargar todo en memoria
            return method_exists($query, 'lazy') ? $query->lazy(self::LOTE) : $query->get();
        }

        throw new InvalidArgumentException(
            get_class($export) . ' debe implementar FromCollection o FromQuery.'
        );
    }

    /** Una fila (array de valores) o varias (array de arrays) → siempre lista de filas. */
    private static function comoFilas(mixed $valores): array
    {
        $valores = self::aArray($valores);

        if ($valores === []) {
            return [];
        }

        $primero = reset($valores);

        return is_array($primero) ? array_map(self::aArray(...), $valores) : [$valores];
    }

    private static function aArray(mixed $valor): array
    {
        return match (true) {
            is_array($valor) => $valor,
            $valor instanceof Arrayable => $valor->toArray(),
            default => (array) $valor,
        };
    }

    private static function escribirFila(Worksheet $sheet, int $fila, array $valores): void
    {
        // strictNullComparison = true: escribe los 0 en lugar de dejar la celda vacía
        $sheet->fromArray([array_values($valores)], null, "A{$fila}", true);
    }

    /** Respaldo ASCII del nombre para navegadores viejos (tildes y ñ → sin acento). */
    private static function nombreAscii(string $filename): string
    {
        $ascii = preg_replace('/[^\x20-\x7E]/', '_', \Illuminate\Support\Str::ascii($filename));

        return str_replace(['/', '\\', '%'], '_', $ascii);
    }
}
