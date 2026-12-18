<?php

namespace App\Services\Producto;

use App\Models\Almacen;
use App\Models\Empresa;
use App\Models\MovimientoInventario;
use App\Models\Producto;
use App\Models\StockProducto;
use App\Services\Producto\Concerns\LeePlanilla;
use App\Services\Stock\MovimientoStockService;
use Illuminate\Support\Collection;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Cell\DataValidation;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * Hoja "Stock" de la planilla de productos: un renglón por lote (stock_productos).
 *
 * - Fila con ID  → lote existente. Si "Stock nuevo" difiere del actual se registra un ajuste
 *                  (entrada o salida) por la diferencia con MovimientoStockService (queda en el kardex).
 * - Fila sin ID  → lote nuevo: se crea en 0 y se registra una entrada por la cantidad indicada.
 * - "Stock nuevo" vacío = no se toca ese lote. Nunca se eliminan lotes desde la planilla.
 * - No se permite bajar el stock de un lote con reservas (el ajuste de salida consumiría reservas).
 * - Modo "por nombre" (planilla sin ID ni SKU, para migrar a otra base): no hay columnas ID ni SKU, el producto
 *   se indica por su nombre y TODAS las filas son lotes nuevos. Al descargar, "Stock nuevo" viene con la
 *   cantidad actual para que la carga recree el stock.
 */
class PlanillaStockService
{
    use LeePlanilla;

    public const HOJA = 'Stock';
    public const HOJA_ALMACENES = 'Almacenes';

    /** clave interna => encabezado */
    public const COLUMNAS = [
        'id'                => 'ID (no modificar)',
        'sku'               => 'SKU',
        'producto'          => 'Producto (no se importa)',
        'almacen'           => 'Almacén',
        'lote'              => 'Lote',
        'fecha_vencimiento' => 'Vencimiento',
        'stock_actual'      => 'Stock actual (no se importa)',
        'reservado'         => 'Reservado (no se importa)',
        'stock_nuevo'       => 'Stock nuevo',
    ];

    public const REFERENCIA_TIPO = 'planilla_productos';

    private Empresa $empresa;

    private bool $porNombre = false;

    public function __construct(private MovimientoStockService $movimientos)
    {
    }

    public function paraEmpresa(Empresa $empresa): static
    {
        $this->empresa = $empresa;

        return $this;
    }

    public function porNombre(bool $porNombre): static
    {
        $this->porNombre = $porNombre;

        return $this;
    }

    /** Columnas de la hoja según el modo. */
    public function columnas(): array
    {
        if (! $this->porNombre) {
            return self::COLUMNAS;
        }

        $columnas = self::COLUMNAS;
        unset($columnas['id'], $columnas['sku']);
        $columnas['producto'] = 'Producto';

        return $columnas;
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    /**
     * Agrega las hojas "Stock" y "Almacenes" al libro.
     */
    public function agregarHojas(Spreadsheet $libro, bool $incluirInactivos): void
    {
        $almacenes = $this->almacenes();

        // Hoja de almacenes válidos (sirve de lista desplegable)
        $hojaAlm = $libro->createSheet();
        $hojaAlm->setTitle(self::HOJA_ALMACENES);
        $hojaAlm->fromArray([['Almacenes de ' . $this->nombreEmpresa()]], null, 'A1');
        $hojaAlm->getStyle('A1')->getFont()->setBold(true);
        foreach ($almacenes->values() as $i => $a) {
            $hojaAlm->setCellValue('A' . ($i + 2), $a->nombre);
        }
        $hojaAlm->getColumnDimension('A')->setWidth(40);

        // Hoja de stock
        $columnas = $this->columnas();
        $claves   = array_keys($columnas);
        $letra    = fn(string $clave) => Coordinate::stringFromColumnIndex(array_search($clave, $claves, true) + 1);
        $ultimaCol = $letra('stock_nuevo');

        $hoja = $libro->createSheet(1);
        $hoja->setTitle(self::HOJA);
        $hoja->fromArray(array_values($columnas), null, 'A1');
        $this->estiloEncabezado($hoja, $ultimaCol);
        // Encabezado de "Stock nuevo" en verde: es la única columna que se edita normalmente
        $hoja->getStyle("{$ultimaCol}1")->getFill()->getStartColor()->setRGB('059669');

        $lotes = $this->lotesExportacion($incluirInactivos);
        foreach ($lotes as $i => $l) {
            $r = $i + 2;
            if (! $this->porNombre) {
                $hoja->setCellValue($letra('id') . $r, $l->id);
                $hoja->setCellValueExplicit($letra('sku') . $r, (string) $l->producto?->sku, DataType::TYPE_STRING);
            }
            $hoja->setCellValue($letra('producto') . $r, $l->producto?->nombre);
            $hoja->setCellValue($letra('almacen') . $r, $l->almacen?->nombre);
            if ($l->lote !== null) {
                $hoja->setCellValueExplicit($letra('lote') . $r, (string) $l->lote, DataType::TYPE_STRING);
            }
            if ($l->fecha_vencimiento) {
                $hoja->setCellValue($letra('fecha_vencimiento') . $r, ExcelDate::PHPToExcel($l->fecha_vencimiento));
            }
            $hoja->setCellValue($letra('stock_actual') . $r, (float) $l->cantidad);
            $hoja->setCellValue($letra('reservado') . $r, (float) $l->cantidad_reservada);
            if ($this->porNombre) {
                // Para migrar: la carga crea cada lote con esta cantidad
                $hoja->setCellValue($letra('stock_nuevo') . $r, (float) $l->cantidad);
            }
        }

        $ultimaFila = max(2, $lotes->count() + 1);
        $venc       = $letra('fecha_vencimiento');
        $hoja->getStyle("{$venc}2:{$venc}" . ($ultimaFila + 500))->getNumberFormat()->setFormatCode('yyyy-mm-dd');
        foreach (array_intersect(['id', 'producto', 'stock_actual', 'reservado'], $claves) as $clave) {
            if ($clave === 'producto' && $this->porNombre) {
                continue; // en modo por nombre el producto sí se importa
            }
            $col = $letra($clave);
            $hoja->getStyle("{$col}2:{$col}{$ultimaFila}")->getFont()->getColor()->setRGB('888888');
        }

        // Lista desplegable de almacenes (también para filas nuevas que se agreguen abajo)
        if ($almacenes->isNotEmpty()) {
            $alm        = $letra('almacen');
            $validacion = $hoja->getCell("{$alm}2")->getDataValidation();
            $validacion->setType(DataValidation::TYPE_LIST)
                ->setAllowBlank(true)
                ->setShowDropDown(true)
                ->setShowErrorMessage(true)
                ->setErrorTitle('Almacén no válido')
                ->setError('Elige un almacén de la lista (hoja "Almacenes").')
                ->setFormula1("'" . self::HOJA_ALMACENES . "'!\$A\$2:\$A\$" . ($almacenes->count() + 1));
            $validacion->setSqref("{$alm}2:{$alm}" . ($ultimaFila + 500));
        }

        $anchos = ['id' => 12, 'sku' => 16, 'producto' => 40, 'almacen' => 24, 'lote' => 16, 'fecha_vencimiento' => 14,
                   'stock_actual' => 16, 'reservado' => 16, 'stock_nuevo' => 14];
        foreach (array_intersect_key($anchos, $columnas) as $clave => $ancho) {
            $hoja->getColumnDimension($letra($clave))->setWidth($ancho);
        }
        $hoja->freezePane('A2');
    }

    private function lotesExportacion(bool $incluirInactivos): Collection
    {
        return StockProducto::query()
            ->with(['producto' => fn($q) => $q->withoutGlobalScope('empresa')->select('id', 'sku', 'nombre', 'activo'), 'almacen:id,nombre'])
            ->whereHas('producto', fn($q) => $q->withoutGlobalScope('empresa')
                ->where('empresa_id', $this->empresa->id)
                ->when(! $incluirInactivos, fn($q) => $q->where('activo', true)))
            ->get()
            ->sortBy(fn($l) => [$l->producto?->nombre, $l->almacen?->nombre, $l->fecha_vencimiento?->timestamp ?? PHP_INT_MAX, $l->id])
            ->values();
    }

    // ─────────────────────────────── Validación ───────────────────────────────

    /**
     * @param Worksheet|null $hoja      Hoja "Stock" del archivo subido
     * @param Collection     $productos Productos de la empresa indexados por SKU (mayúsculas)
     * @param array          $skusACrear SKUs que la hoja Productos va a crear en esta misma carga
     *                                    (en modo por nombre: claves de producto = nombre normalizado)
     * @param array          $ambiguos   En modo por nombre: nombres que corresponden a varios productos
     *
     * @return array{filas: array, errores: array, resumen: array}
     */
    public function validar(?Worksheet $hoja, Collection $productos, array $skusACrear, array $ambiguos = []): array
    {
        if (! $hoja) {
            return $this->resultado([], [[
                'hoja'    => self::HOJA,
                'fila'    => 0,
                'sku'     => null,
                'nombre'  => null,
                'mensaje' => 'El archivo no tiene la hoja "Stock". Descarga la planilla de nuevo o desmarca "Importar también el stock".',
            ]]);
        }

        [$encabezados, $datos] = $this->leerHoja($hoja);
        $mapa = $this->mapearEncabezados($encabezados, self::COLUMNAS, ['id' => 'id', 'almacen' => 'almacen', 'producto' => 'producto']);
        if ($this->porNombre) {
            unset($mapa['id'], $mapa['sku']); // se ignoran: todas las filas son lotes nuevos
        }

        if (! isset($mapa['stock_nuevo'])) {
            return $this->resultado([], [[
                'hoja'    => self::HOJA,
                'fila'    => 1,
                'sku'     => null,
                'nombre'  => null,
                'mensaje' => 'No se encontró la columna "Stock nuevo" en la hoja Stock.',
            ]]);
        }

        $almacenes         = $this->almacenes();
        $almacenPorDefecto = $this->almacenPorDefecto($almacenes);

        // Lotes existentes de la empresa (incluye eliminados para detectar choques con el índice único)
        $idsEnArchivo = collect($datos)->map(fn($f) => $f[$mapa['id'] ?? -1] ?? null)->filter(fn($v) => is_numeric($v))->map(fn($v) => (int) $v);
        $lotesPorId   = StockProducto::whereIn('id', $idsEnArchivo->all())
            ->whereHas('producto', fn($q) => $q->withoutGlobalScope('empresa')->where('empresa_id', $this->empresa->id))
            ->get()
            ->keyBy('id');

        $errores = [];
        $filas   = [];
        $vistos  = [];
        $almacenesNuevos = [];
        $indicePorClave  = [];

        foreach ($datos as $i => $celdas) {
            $numFila = $i + 2;
            $fila    = $this->filaPorClaves($celdas, $mapa);

            $stockNuevoTexto = $this->texto($fila['stock_nuevo'] ?? null);
            if ($stockNuevoTexto === null) {
                continue; // "Stock nuevo" vacío: la fila no se toca
            }

            $e          = [];
            $id         = $this->texto($fila['id'] ?? null);
            $sku        = $this->texto($fila[$this->porNombre ? 'producto' : 'sku'] ?? null);
            $sku        = $sku !== null ? ($this->porNombre ? $this->normalizarNombre($sku) : strtoupper($sku)) : null;
            $stockNuevo = $this->numero($fila['stock_nuevo'], 'Stock nuevo', $e);
            $venc       = $this->fecha($fila['fecha_vencimiento'] ?? null, 'Vencimiento', $e);
            $loteTexto  = $this->texto($fila['lote'] ?? null);
            $almTexto   = $this->texto($fila['almacen'] ?? null);

            $nombreProd = $sku !== null ? ($productos->get($sku)?->nombre ?? $this->texto($fila['producto'] ?? null)) : $this->texto($fila['producto'] ?? null);

            if ($id !== null) {
                // ── Lote existente ──
                $lote = is_numeric($id) ? $lotesPorId->get((int) $id) : null;
                if (! $lote) {
                    $e[] = "No existe un lote con ID {$id} en esta empresa. Para un lote nuevo deja el ID vacío.";
                } else {
                    if (isset($vistos["id:{$lote->id}"])) {
                        $e[] = "El lote ID {$lote->id} está repetido (fila {$vistos["id:{$lote->id}"]}).";
                    }
                    $vistos["id:{$lote->id}"] = $numFila;

                    if ($loteTexto !== null && $this->normalizar($loteTexto) !== $this->normalizar((string) $lote->lote)) {
                        $e[] = 'No se puede cambiar el código de lote de un lote existente. Agrega una fila nueva sin ID.';
                    }
                    if ($almTexto !== null) {
                        $alm = $this->buscarAlmacen($almacenes, $almTexto);
                        if (! $alm || $alm->id !== $lote->almacen_id) {
                            $e[] = 'No se puede cambiar el almacén de un lote existente. Agrega una fila nueva sin ID.';
                        }
                    }

                    if (! $e && $stockNuevo !== null) {
                        $actual = (float) $lote->cantidad;
                        $delta  = round($stockNuevo - $actual, 4);

                        if ($delta < 0 && (float) $lote->cantidad_reservada > 0) {
                            $e[] = "El lote tiene {$lote->cantidad_reservada} unidades reservadas: no se puede bajar su stock desde la planilla.";
                        }

                        $cambiaVenc = $venc && ! $venc->isSameDay($lote->fecha_vencimiento);

                        if (! $e && ($delta != 0 || $cambiaVenc)) {
                            $filas[] = [
                                'fila'              => $numFila,
                                'accion'            => $delta > 0 ? 'entrada' : ($delta < 0 ? 'salida' : 'fecha'),
                                'stock_producto_id' => $lote->id,
                                'sku'               => $sku,
                                'producto'          => $nombreProd,
                                'lote'              => $lote->lote,
                                'stock_actual'      => $actual,
                                'stock_nuevo'       => $stockNuevo,
                                'delta'             => $delta,
                                'fecha_vencimiento' => $cambiaVenc ? $venc->toDateString() : null,
                            ];
                        }
                    }
                }
            } else {
                // ── Lote nuevo ──
                $producto = null;
                if ($sku === null) {
                    $e[] = $this->porNombre ? 'Indica el producto.' : 'Para un lote nuevo indica el SKU del producto.';
                } elseif ($this->porNombre && isset($ambiguos[$sku])) {
                    $e[] = "Hay varios productos llamados \"{$nombreProd}\" en la empresa; no se puede saber a cuál se refiere.";
                } elseif (! $productos->has($sku) && ! in_array($sku, $skusACrear, true)) {
                    $e[] = $this->porNombre
                        ? "No existe el producto \"{$nombreProd}\" en esta empresa (ni en la hoja Productos)."
                        : "No existe un producto con SKU {$sku} en esta empresa (ni en la hoja Productos).";
                } else {
                    $producto = $productos->get($sku);
                }

                $almacen = $almTexto !== null ? $this->buscarAlmacen($almacenes, $almTexto) : $almacenPorDefecto;
                $almacenNuevo = null;
                if (! $almacen && $this->porNombre && $almTexto !== null) {
                    // Migración a otra base: el almacén se crea al importar
                    if (mb_strlen($almTexto) > 255) {
                        $e[] = 'El nombre del almacén no puede tener más de 255 caracteres.';
                    } else {
                        $almacenNuevo = $almTexto;
                        $almacenesNuevos[$this->normalizar($almTexto)] = $almTexto;
                    }
                } elseif (! $almacen) {
                    $e[] = $almTexto !== null
                        ? "El almacén \"{$almTexto}\" no existe en esta empresa (revisa la hoja Almacenes)."
                        : 'Indica el almacén (la empresa tiene varios).';
                }

                if ($loteTexto !== null && mb_strlen($loteTexto) > 50) {
                    $e[] = 'El lote no puede tener más de 50 caracteres.';
                }

                if (! $e) {
                    $almClave = $almacen ? $almacen->id : 'nuevo:' . $this->normalizar($almacenNuevo);
                    $clave    = "nuevo:{$sku}|{$almClave}|" . $this->normalizar($loteTexto);
                    // Migración: filas repetidas del mismo producto/almacén/lote (en el origen estaban en sectores
                    // distintos, que la planilla no lleva) se suman en un solo lote
                    if (isset($vistos[$clave]) && $this->porNombre) {
                        if (isset($indicePorClave[$clave]) && $stockNuevo !== null) {
                            $previa = &$filas[$indicePorClave[$clave]];
                            $previa['stock_nuevo'] += $stockNuevo;
                            $previa['delta'] += $stockNuevo;
                            unset($previa);
                            continue;
                        }
                    } elseif (isset($vistos[$clave])) {
                        $e[] = "Ese producto/almacén/lote ya aparece en la fila {$vistos[$clave]}.";
                    }
                    $vistos[$clave] = $numFila;

                    // ¿Ya existe ese lote (activo o eliminado)? Evita duplicar y chocar con el índice único
                    if ($producto && $almacen) {
                        $existente = StockProducto::withTrashed()
                            ->where('producto_id', $producto->id)
                            ->where('almacen_id', $almacen->id)
                            ->when($loteTexto === null, fn($q) => $q->whereNull('lote'), fn($q) => $q->where('lote', $loteTexto))
                            ->orderByRaw('deleted_at IS NOT NULL')
                            ->first();
                        if ($existente && ! $existente->trashed()) {
                            $e[] = "Ese lote ya existe (ID {$existente->id}). Edita su fila en lugar de agregar una nueva.";
                        } elseif ($existente && $loteTexto !== null) {
                            $e[] = "El lote \"{$loteTexto}\" fue eliminado antes para este producto y almacén. Usa otro código de lote.";
                        }
                    }
                }

                if (! $e && $stockNuevo > 0) {
                    if (isset($clave)) {
                        $indicePorClave[$clave] = count($filas);
                    }
                    $filas[] = [
                        'fila'              => $numFila,
                        'accion'            => 'nuevo',
                        'stock_producto_id' => null,
                        'clave'             => $sku,
                        'sku'               => $this->porNombre ? null : $sku,
                        'producto'          => $nombreProd,
                        'almacen_id'        => $almacen?->id,
                        'almacen_nuevo'     => $almacenNuevo,
                        'lote'              => $loteTexto,
                        'stock_actual'      => 0,
                        'stock_nuevo'       => $stockNuevo,
                        'delta'             => $stockNuevo,
                        'fecha_vencimiento' => $venc?->toDateString(),
                    ];
                }
            }

            foreach ($e as $msg) {
                $errores[] = ['hoja' => self::HOJA, 'fila' => $numFila, 'sku' => $this->porNombre ? null : $sku, 'nombre' => $nombreProd, 'mensaje' => $msg];
            }
        }

        return $this->resultado($filas, $errores) + ['almacenes_nuevos' => array_values($almacenesNuevos)];
    }

    // ─────────────────────────────── Importación ───────────────────────────────

    /**
     * Aplica los cambios validados. Debe llamarse dentro de la transacción de la importación.
     *
     * @param Collection $productosPorSku Productos de la empresa (ya con los creados en esta carga)
     */
    public function aplicar(array $filas, Collection $productosPorSku, string $numeroDocumento, string $archivo): void
    {
        // Almacenes que no existían (solo en modo por nombre)
        $creados = [];
        foreach ($filas as $f) {
            $nombre = $f['almacen_nuevo'] ?? null;
            if ($nombre !== null && ! isset($creados[$this->normalizar($nombre)])) {
                $creados[$this->normalizar($nombre)] = Almacen::create([
                    'nombre'     => $nombre,
                    'activo'     => true,
                    'empresa_id' => $this->empresa->id,
                ])->id;
            }
        }

        foreach ($filas as $f) {
            if (($f['almacen_nuevo'] ?? null) !== null) {
                $f['almacen_id'] = $creados[$this->normalizar($f['almacen_nuevo'])];
            }
            if ($f['accion'] === 'nuevo') {
                $producto = $productosPorSku->get($f['clave'] ?? $f['sku']);
                if (! $producto) {
                    throw new \RuntimeException("Fila {$f['fila']} (Stock): no se encontró el producto {$f['producto']}.");
                }

                $lote = StockProducto::create([
                    'producto_id'         => $producto->id,
                    'almacen_id'          => $f['almacen_id'],
                    'lote'                => $f['lote'],
                    'fecha_vencimiento'   => $f['fecha_vencimiento'],
                    'cantidad'            => 0,
                    'cantidad_disponible' => 0,
                    'cantidad_reservada'  => 0,
                    'fecha_actualizacion' => now(),
                ]);
                $stockId = $lote->id;
            } else {
                $stockId = $f['stock_producto_id'];
                if ($f['fecha_vencimiento']) {
                    StockProducto::whereKey($stockId)->update(['fecha_vencimiento' => $f['fecha_vencimiento']]);
                }
            }

            if ($f['delta'] == 0) {
                continue;
            }

            $this->movimientos->registrarMovimientoYActualizar(
                stockProductoId: $stockId,
                cantidad: $f['delta'] > 0 ? abs($f['delta']) : -abs($f['delta']),
                tipo: $f['delta'] > 0 ? MovimientoInventario::TIPO_ENTRADA_AJUSTE : MovimientoInventario::TIPO_SALIDA_AJUSTE,
                referencia_tipo: self::REFERENCIA_TIPO,
                referencia_id: 0,
                metadataAdicional: [
                    'motivo'       => $f['accion'] === 'nuevo' ? 'Stock inicial desde planilla de productos' : 'Ajuste desde planilla de productos',
                    'archivo'      => $archivo,
                    'fila'         => $f['fila'],
                    'stock_antes'  => $f['stock_actual'],
                    'stock_nuevo'  => $f['stock_nuevo'],
                    'lote'         => $f['lote'],
                ],
                numeroDocumento: $numeroDocumento,
            );
        }
    }

    // ─────────────────────────────── Helpers ───────────────────────────────

    /**
     * Almacenes activos de la empresa o compartidos (empresa_id NULL; hay bases donde son globales).
     */
    private function almacenes(): Collection
    {
        return Almacen::where(fn($q) => $q->where('empresa_id', $this->empresa->id)->orWhereNull('empresa_id'))
            ->where('activo', true)
            ->orderByRaw('empresa_id IS NULL')
            ->orderBy('nombre')
            ->get(['id', 'nombre']);
    }

    /** Almacén que se usa si la fila no lo indica: el de la empresa o el único que tenga. */
    private function almacenPorDefecto(Collection $almacenes): ?Almacen
    {
        if ($this->empresa->almacen_id && ($a = $almacenes->firstWhere('id', $this->empresa->almacen_id))) {
            return $a;
        }

        return $almacenes->count() === 1 ? $almacenes->first() : null;
    }

    private function buscarAlmacen(Collection $almacenes, string $texto): ?Almacen
    {
        if (is_numeric($texto) && ($a = $almacenes->firstWhere('id', (int) $texto))) {
            return $a;
        }

        return $almacenes->first(fn($a) => $this->normalizar($a->nombre) === $this->normalizar($texto));
    }

    private function nombreEmpresa(): string
    {
        return $this->empresa->nombre_comercial ?: ($this->empresa->razon_social ?: "empresa #{$this->empresa->id}");
    }

    private function estiloEncabezado(Worksheet $hoja, string $ultimaCol): void
    {
        $hoja->getStyle("A1:{$ultimaCol}1")->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
        $hoja->getStyle("A1:{$ultimaCol}1")->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('4F46E5');
    }

    private function resultado(array $filas, array $errores): array
    {
        $col      = collect($filas);
        $conError = collect($errores)->pluck('fila')->unique()->count();

        return [
            'filas'   => $filas,
            'errores' => $errores,
            'resumen' => [
                'lotes_nuevos'      => $col->where('accion', 'nuevo')->count(),
                'entradas'          => $col->where('accion', 'entrada')->count(),
                'salidas'           => $col->where('accion', 'salida')->count(),
                'solo_fecha'        => $col->where('accion', 'fecha')->count(),
                'unidades_entrada'  => round($col->where('delta', '>', 0)->sum('delta'), 4),
                'unidades_salida'   => round(abs($col->where('delta', '<', 0)->sum('delta')), 4),
                'errores'           => $conError,
            ],
        ];
    }
}
