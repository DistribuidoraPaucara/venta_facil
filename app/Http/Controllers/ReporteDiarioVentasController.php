<?php

namespace App\Http\Controllers;

use App\Services\ReporteDiarioVentasService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Carbon\Carbon;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\IOFactory;

class ReporteDiarioVentasController extends Controller
{
    private ReporteDiarioVentasService $servicio;

    public function __construct(ReporteDiarioVentasService $servicio)
    {
        $this->servicio = $servicio;
    }

    /**
     * Mostrar reporte diario de ventas por cajas
     */
    public function index(Request $request)
    {
        $fecha = $request->query('fecha', now()->format('Y-m-d'));

        $reporte = $this->servicio->generarReporteDiario($fecha);

        return Inertia::render('reportes/ventas-diario-cajas', [
            'reporte' => $reporte,
            'fecha_actual' => $fecha,
            'fecha_hoy' => now()->format('Y-m-d'),
        ]);
    }

    /**
     * Descargar reporte en Excel
     */
    public function descargarExcel(Request $request)
    {
        $fecha = $request->query('fecha', now()->format('Y-m-d'));
        $reporte = $this->servicio->generarReporteDiario($fecha);

        // Generar Excel dinámicamente
        return $this->generarExcel($reporte, $fecha);
    }

    /**
     * Generar archivo Excel con los datos del reporte
     */
    private function generarExcel(array $reporte, string $fecha)
    {
        $spreadsheet = new Spreadsheet();
        $sheet = $spreadsheet->getActiveSheet();
        $sheet->setTitle('Reporte Diario');

        // Configurar ancho de columnas
        $sheet->getColumnDimension('A')->setWidth(35);
        $sheet->getColumnDimension('B')->setWidth(18);
        $sheet->getColumnDimension('C')->setWidth(18);
        $sheet->getColumnDimension('D')->setWidth(18);

        $fila = 1;

        // TÍTULO
        $sheet->setCellValue("A{$fila}", "REPORTE DIARIO DE VENTAS POR CAJAS");
        $sheet->mergeCells("A{$fila}:D{$fila}");
        $sheet->getRowDimension($fila)->setRowHeight(25);
        $titleStyle = $sheet->getStyle("A{$fila}");
        $titleStyle->getFont()->setBold(true)->setSize(14)->getColor()->setARGB('FFFFFFFF');
        $titleStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF1F4E78');
        $titleStyle->getAlignment()->setHorizontal('center')->setVertical('center');
        $fila++;

        $sheet->setCellValue("A{$fila}", "Fecha: {$reporte['fecha_formato']}");
        $sheet->getStyle("A{$fila}")->getFont()->setBold(true)->setSize(11)->getColor()->setARGB('FF1F4E78');
        $fila += 2;

        // RESUMEN GENERAL
        $sheet->setCellValue("A{$fila}", "RESUMEN GENERAL");
        $sheet->getRowDimension($fila)->setRowHeight(20);
        $sectionStyle = $sheet->getStyle("A{$fila}");
        $sectionStyle->getFont()->setBold(true)->setSize(12)->getColor()->setARGB('FFFFFFFF');
        $sectionStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF2E75B6');
        $sectionStyle->getAlignment()->setHorizontal('left');
        $fila++;

        $headers = ["Total Ventas", "Cantidad Ventas", "Venta Promedio", "Cajas Activas"];
        $cols = ['A', 'B', 'C', 'D'];
        foreach ($headers as $col => $header) {
            $sheet->setCellValue($cols[$col] . $fila, $header);
            $headerStyle = $sheet->getStyle($cols[$col] . $fila);
            $headerStyle->getFont()->setBold(true)->getColor()->setARGB('FFFFFFFF');
            $headerStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF4472C4');
            $headerStyle->getAlignment()->setHorizontal('center')->setVertical('center');
            $headerStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
        }
        $sheet->getRowDimension($fila)->setRowHeight(18);
        $fila++;

        $sheet->setCellValue("A{$fila}", "Bs. " . $reporte['resumen_general']['total_ventas']);
        $sheet->setCellValue("B{$fila}", $reporte['resumen_general']['cantidad_ventas']);
        $sheet->setCellValue("C{$fila}", "Bs. " . $reporte['resumen_general']['ticket_promedio']);
        $sheet->setCellValue("D{$fila}", $reporte['resumen_general']['cajas_activas']);
        $cols = ['A', 'B', 'C', 'D'];
        foreach ($cols as $col) {
            $cellStyle = $sheet->getStyle($col . $fila);
            $cellStyle->getAlignment()->setHorizontal('center')->setVertical('center');
            $cellStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
            $cellStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FFE7E6E6');
        }
        $sheet->getRowDimension($fila)->setRowHeight(18);
        $fila += 2;

        // PRODUCTOS MÁS VENDIDOS
        $sheet->setCellValue("A{$fila}", "PRODUCTOS MÁS VENDIDOS");
        $sheet->getRowDimension($fila)->setRowHeight(20);
        $sectionStyle = $sheet->getStyle("A{$fila}");
        $sectionStyle->getFont()->setBold(true)->setSize(12)->getColor()->setARGB('FFFFFFFF');
        $sectionStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF70AD47');
        $fila++;

        $headers = ["Producto", "Cantidad", "Monto"];
        $cols = ['A', 'B', 'C'];
        foreach ($headers as $col => $header) {
            $sheet->setCellValue($cols[$col] . $fila, $header);
            $headerStyle = $sheet->getStyle($cols[$col] . $fila);
            $headerStyle->getFont()->setBold(true)->getColor()->setARGB('FFFFFFFF');
            $headerStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF92D050');
            $headerStyle->getAlignment()->setHorizontal('center');
            $headerStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
        }
        $sheet->getRowDimension($fila)->setRowHeight(18);
        $fila++;

        foreach ($reporte['resumen_general']['productos_top'] as $producto) {
            $sheet->setCellValue("A{$fila}", $producto['nombre']);
            $sheet->setCellValue("B{$fila}", $producto['cantidad']);
            $sheet->setCellValue("C{$fila}", "Bs. " . $producto['monto']);
            foreach ($cols as $col) {
                $cellStyle = $sheet->getStyle($col . $fila);
                $cellStyle->getAlignment()->setHorizontal('center');
                $cellStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
            }
            $fila++;
        }
        $fila++;

        // TIPO DE PAGO
        $sheet->setCellValue("A{$fila}", "POR TIPO DE PAGO");
        $sheet->getRowDimension($fila)->setRowHeight(20);
        $sectionStyle = $sheet->getStyle("A{$fila}");
        $sectionStyle->getFont()->setBold(true)->setSize(12)->getColor()->setARGB('FFFFFFFF');
        $sectionStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FFF79646');
        $fila++;

        $headers = ["Tipo de Pago", "Total", "Cantidad", "Porcentaje"];
        $cols = ['A', 'B', 'C', 'D'];
        foreach ($headers as $col => $header) {
            $sheet->setCellValue($cols[$col] . $fila, $header);
            $headerStyle = $sheet->getStyle($cols[$col] . $fila);
            $headerStyle->getFont()->setBold(true)->getColor()->setARGB('FFFFFFFF');
            $headerStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FFFDB462');
            $headerStyle->getAlignment()->setHorizontal('center');
            $headerStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
        }
        $sheet->getRowDimension($fila)->setRowHeight(18);
        $fila++;

        foreach ($reporte['resumen_general']['por_tipo_pago'] as $pago) {
            $sheet->setCellValue("A{$fila}", $pago['tipo_pago']);
            $sheet->setCellValue("B{$fila}", "Bs. " . $pago['total']);
            $sheet->setCellValue("C{$fila}", $pago['cantidad']);
            $sheet->setCellValue("D{$fila}", $pago['porcentaje'] . "%");
            foreach ($cols as $col) {
                $cellStyle = $sheet->getStyle($col . $fila);
                $cellStyle->getAlignment()->setHorizontal('center');
                $cellStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
            }
            $fila++;
        }
        $fila++;

        // POR ESTADO
        $sheet->setCellValue("A{$fila}", "POR ESTADO");
        $sheet->getRowDimension($fila)->setRowHeight(20);
        $sectionStyle = $sheet->getStyle("A{$fila}");
        $sectionStyle->getFont()->setBold(true)->setSize(12)->getColor()->setARGB('FFFFFFFF');
        $sectionStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF4BACC6');
        $fila++;

        $headers = ["Estado", "Total", "Cantidad", "Porcentaje"];
        $cols = ['A', 'B', 'C', 'D'];
        foreach ($headers as $col => $header) {
            $sheet->setCellValue($cols[$col] . $fila, $header);
            $headerStyle = $sheet->getStyle($cols[$col] . $fila);
            $headerStyle->getFont()->setBold(true)->getColor()->setARGB('FFFFFFFF');
            $headerStyle->getFill()->setFillType('solid')->getStartColor()->setARGB('FF92D9DC');
            $headerStyle->getAlignment()->setHorizontal('center');
            $headerStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
        }
        $sheet->getRowDimension($fila)->setRowHeight(18);
        $fila++;

        foreach ($reporte['resumen_general']['por_estado'] as $estado) {
            $sheet->setCellValue("A{$fila}", $estado['estado']);
            $sheet->setCellValue("B{$fila}", "Bs. " . $estado['total']);
            $sheet->setCellValue("C{$fila}", $estado['cantidad']);
            $sheet->setCellValue("D{$fila}", $estado['porcentaje'] . "%");
            foreach ($cols as $col) {
                $cellStyle = $sheet->getStyle($col . $fila);
                $cellStyle->getAlignment()->setHorizontal('center');
                $cellStyle->getBorders()->getAllBorders()->setBorderStyle('thin');
            }
            $fila++;
        }

        $fila += 1;
        $this->escribirDesglosePorCaja($sheet, $reporte, $fila);
        $this->escribirHojaVentas($spreadsheet, $reporte);
        $spreadsheet->setActiveSheetIndex(0);

        // Descargar archivo
        $nombreArchivo = "reporte-ventas-{$fecha}.xlsx";
        $writer = IOFactory::createWriter($spreadsheet, 'Xlsx');

        return response()->stream(function () use ($writer) {
            $writer->save('php://output');
        }, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => "attachment; filename=\"{$nombreArchivo}\"",
            'Cache-Control' => 'no-cache, no-store, must-revalidate',
            'Pragma' => 'no-cache',
            'Expires' => '0',
        ]);
    }

    private const FORMATO_BS = '"Bs." #,##0.00';

    /** Título de sección (fila con fondo de color, ocupando $hastaCol) */
    private function tituloSeccion($sheet, int $fila, string $texto, string $color, string $hastaCol = 'D'): void
    {
        $sheet->setCellValue("A{$fila}", $texto);
        $sheet->mergeCells("A{$fila}:{$hastaCol}{$fila}");
        $sheet->getRowDimension($fila)->setRowHeight(20);
        $estilo = $sheet->getStyle("A{$fila}");
        $estilo->getFont()->setBold(true)->setSize(12)->getColor()->setARGB('FFFFFFFF');
        $estilo->getFill()->setFillType('solid')->getStartColor()->setARGB($color);
    }

    /** Fila de encabezados de tabla desde la columna A */
    private function encabezados($sheet, int $fila, array $titulos, string $color): void
    {
        foreach ($titulos as $i => $titulo) {
            $celda = chr(65 + $i) . $fila;
            $sheet->setCellValue($celda, $titulo);
            $estilo = $sheet->getStyle($celda);
            $estilo->getFont()->setBold(true)->getColor()->setARGB('FFFFFFFF');
            $estilo->getFill()->setFillType('solid')->getStartColor()->setARGB($color);
            $estilo->getAlignment()->setHorizontal('center')->setVertical('center')->setWrapText(true);
            $estilo->getBorders()->getAllBorders()->setBorderStyle('thin');
        }
        $sheet->getRowDimension($fila)->setRowHeight(18);
    }

    /** "07:36" si es del día del reporte; "14/12 07:36" si es de otro día */
    private function horaConDia(?string $hora, ?string $fecha, string $diaReporte): string
    {
        if (! $hora) {
            return 'Abierta';
        }

        return $fecha && $fecha !== $diaReporte
            ? Carbon::parse($fecha)->format('d/m') . ' ' . substr($hora, 0, 5)
            : substr($hora, 0, 5);
    }

    /**
     * Desglose por caja: un turno por fila, incluidos los abiertos días antes que vendieron este día.
     */
    private function escribirDesglosePorCaja($sheet, array $reporte, int &$fila): void
    {
        $dia = $reporte['fecha'];
        $totalDia = (float) $reporte['resumen_general']['total_ventas'];
        $cajas = $reporte['ventas_por_caja'];

        $this->tituloSeccion($sheet, $fila, 'DESGLOSE POR CAJA', 'FF1F4E78', 'I');
        $fila++;
        $this->encabezados($sheet, $fila, ['Caja', 'Usuario', 'Apertura', 'Cierre', 'Estado', 'Ventas', 'Total', '% del día', 'Observación'], 'FF2E75B6');
        $fila++;

        $inicio = $fila;
        foreach ($cajas as $c) {
            $h = $c['horario'];
            $vieneDeAntes = ! empty($h['apertura_fecha']) && $h['apertura_fecha'] < $dia;
            $total = (float) $c['resumen']['total_ventas'];

            $sheet->setCellValue("A{$fila}", $c['caja']['nombre']);
            $sheet->setCellValue("B{$fila}", $c['caja']['usuario']);
            $sheet->setCellValue("C{$fila}", $this->horaConDia($h['apertura'], $h['apertura_fecha'] ?? null, $dia));
            $sheet->setCellValue("D{$fila}", $this->horaConDia($h['cierre'], $h['cierre_fecha'] ?? null, $dia));
            $sheet->setCellValue("E{$fila}", $h['estado'] === 'CERRADA' ? 'Cerrada' : 'Abierta');
            $sheet->setCellValue("F{$fila}", (int) $c['resumen']['cantidad_ventas']);
            $sheet->setCellValue("G{$fila}", $total);
            $sheet->setCellValue("H{$fila}", $totalDia > 0 ? $total / $totalDia : 0);
            $sheet->setCellValue("I{$fila}", $vieneDeAntes
                ? 'Turno abierto el ' . Carbon::parse($h['apertura_fecha'])->format('d/m/Y') . ' (solo ventas de este día)'
                : ($c['es_maxima'] && count($cajas) > 1 ? 'Mayor venta' : ''));

            if ($vieneDeAntes) {
                $sheet->getStyle("A{$fila}:I{$fila}")->getFill()->setFillType('solid')->getStartColor()->setARGB('FFFFF2CC');
            }
            $fila++;
        }

        // Ventas fuera de caja (diferencia entre el total del día y lo que suman las cajas)
        $fuera = round($totalDia - array_sum(array_map(fn ($c) => (float) $c['resumen']['total_ventas'], $cajas)), 2);
        if ($fuera > 0) {
            $sheet->setCellValue("A{$fila}", 'Fuera de caja');
            $sheet->setCellValue("F{$fila}", count(array_filter($reporte['ventas_fuera_caja'] ?? [], fn ($v) => in_array(mb_strtolower($v['estado']), ['aprobado', 'facturado']))));
            $sheet->setCellValue("G{$fila}", $fuera);
            $sheet->setCellValue("H{$fila}", $totalDia > 0 ? $fuera / $totalDia : 0);
            $sheet->setCellValue("I{$fila}", 'Ventas fuera del horario de una caja abierta');
            $sheet->getStyle("A{$fila}:I{$fila}")->getFont()->setItalic(true);
            $fila++;
        }

        // Total
        $sheet->setCellValue("A{$fila}", 'TOTAL DEL DÍA');
        $sheet->setCellValue("F{$fila}", (int) $reporte['resumen_general']['cantidad_ventas']);
        $sheet->setCellValue("G{$fila}", $totalDia);
        $sheet->setCellValue("H{$fila}", $totalDia > 0 ? 1 : 0);
        $sheet->getStyle("A{$fila}:I{$fila}")->getFont()->setBold(true);
        $sheet->getStyle("A{$fila}:I{$fila}")->getFill()->setFillType('solid')->getStartColor()->setARGB('FFE7E6E6');

        $sheet->getStyle("A{$inicio}:I{$fila}")->getBorders()->getAllBorders()->setBorderStyle('thin');
        $sheet->getStyle("C{$inicio}:F{$fila}")->getAlignment()->setHorizontal('center');
        $sheet->getStyle("G{$inicio}:G{$fila}")->getNumberFormat()->setFormatCode(self::FORMATO_BS);
        $sheet->getStyle("H{$inicio}:H{$fila}")->getNumberFormat()->setFormatCode('0.0%');
        foreach (['E' => 11, 'F' => 9, 'G' => 15, 'H' => 10, 'I' => 48] as $col => $ancho) {
            $sheet->getColumnDimension($col)->setWidth($ancho);
        }
        $fila++;

        if (collect($cajas)->contains(fn ($c) => ! empty($c['horario']['apertura_fecha']) && $c['horario']['apertura_fecha'] < $dia)) {
            $fila++;
            $sheet->setCellValue("A{$fila}", 'Las filas resaltadas son turnos abiertos un día anterior que seguían abiertos este día; solo suman sus ventas de este día.');
            $sheet->mergeCells("A{$fila}:I{$fila}");
            $sheet->getStyle("A{$fila}")->getFont()->setItalic(true)->setSize(9)->getColor()->setARGB('FF595959');
        }
    }

    /**
     * Segunda hoja: todas las ventas del día (de cada turno y fuera de caja).
     */
    private function escribirHojaVentas(Spreadsheet $spreadsheet, array $reporte): void
    {
        $sheet = $spreadsheet->createSheet();
        $sheet->setTitle('Ventas del día');
        $dia = $reporte['fecha'];

        $this->tituloSeccion($sheet, 1, "VENTAS DEL DÍA · {$reporte['fecha_formato']}", 'FF1F4E78', 'I');
        $this->encabezados($sheet, 2, ['Hora', 'N.º venta', 'Cliente', 'Caja', 'Turno abierto', 'Registrado por', 'Forma de pago', 'Estado', 'Total'], 'FF2E75B6');

        $filas = [];
        foreach ($reporte['ventas_por_caja'] as $c) {
            $turno = $this->horaConDia($c['horario']['apertura'], $c['horario']['apertura_fecha'] ?? null, $dia);
            foreach ($c['detalles_ventas'] as $v) {
                $filas[] = [$v, $c['caja']['nombre'], $turno];
            }
        }
        foreach ($reporte['ventas_fuera_caja'] ?? [] as $v) {
            $filas[] = [$v, 'Fuera de caja', ''];
        }
        usort($filas, fn ($a, $b) => strcmp($a[0]['hora'], $b[0]['hora']));

        $fila = 3;
        foreach ($filas as [$v, $caja, $turno]) {
            $anulada = in_array(mb_strtolower($v['estado']), ['anulado', 'cancelado']);
            $sheet->setCellValue("A{$fila}", substr($v['hora'], 0, 5));
            $sheet->setCellValue("B{$fila}", $v['numero']);
            $sheet->setCellValue("C{$fila}", $v['cliente']);
            $sheet->setCellValue("D{$fila}", $caja);
            $sheet->setCellValue("E{$fila}", $turno);
            $sheet->setCellValue("F{$fila}", $v['registrado_por']);
            $sheet->setCellValue("G{$fila}", $v['tipo_pago']);
            $sheet->setCellValue("H{$fila}", $v['estado']);
            $sheet->setCellValue("I{$fila}", (float) $v['total']);
            if ($anulada) {
                $sheet->getStyle("A{$fila}:I{$fila}")->getFont()->setStrikethrough(true)->getColor()->setARGB('FF808080');
            } elseif ($caja === 'Fuera de caja') {
                $sheet->getStyle("A{$fila}:I{$fila}")->getFill()->setFillType('solid')->getStartColor()->setARGB('FFFCE4D6');
            }
            $fila++;
        }

        if ($filas) {
            $sheet->getStyle("A3:I" . ($fila - 1))->getBorders()->getAllBorders()->setBorderStyle('thin');
            $sheet->getStyle("I3:I{$fila}")->getNumberFormat()->setFormatCode(self::FORMATO_BS);
            $sheet->setCellValue("H{$fila}", 'Total (aprob./fact.)');
            $sheet->setCellValue("I{$fila}", (float) $reporte['resumen_general']['total_ventas']);
            $sheet->getStyle("H{$fila}:I{$fila}")->getFont()->setBold(true);
        } else {
            $sheet->setCellValue('A3', 'Sin ventas este día.');
        }

        $sheet->setAutoFilter('A2:I2');
        $sheet->freezePane('A3');
        foreach (['A' => 8, 'B' => 14, 'C' => 28, 'D' => 18, 'E' => 13, 'F' => 18, 'G' => 16, 'H' => 12, 'I' => 14] as $col => $ancho) {
            $sheet->getColumnDimension($col)->setWidth($ancho);
        }
    }
}
