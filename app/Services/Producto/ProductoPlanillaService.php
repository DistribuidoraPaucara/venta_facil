<?php

namespace App\Services\Producto;

use App\Models\Categoria;
use App\Models\ConfiguracionGanancia;
use App\Models\ConfiguracionGlobal;
use App\Models\Empresa;
use App\Models\Marca;
use App\Models\PrecioProducto;
use App\Models\Producto;
use App\Models\Proveedor;
use App\Models\StockProducto;
use App\Models\TipoPrecio;
use App\Models\UnidadMedida;
use App\Services\Producto\Concerns\LeePlanilla;
use App\Services\Producto\Relaciones\ContextoPlanilla;
use App\Services\Producto\Relaciones\HojaRelacion;
use App\Services\Producto\Relaciones\PlanillaCodigosBarraService;
use App\Services\Producto\Relaciones\PlanillaCombosService;
use App\Services\Producto\Relaciones\PlanillaConversionesService;
use App\Services\Producto\Relaciones\PlanillaPreciosService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Carga y descarga masiva de productos de UNA empresa mediante una planilla Excel.
 * Pensado también para migrar una empresa nueva: se elige la empresa destino con paraEmpresa().
 *
 * Flujo: descargar planilla → editar en Excel → validar → importar.
 * - La fila se identifica por SKU: si existe en la empresa se actualiza; si no existe (o está vacío) se crea.
 * - Celda vacía en un producto existente = no se modifica ese campo.
 * - La importación es todo o nada: si alguna fila tiene errores no se guarda nada.
 * - Categorías, marcas, unidades y tipos de precio (COSTO/VENTA) se buscan primero en la empresa y luego entre
 *   los compartidos (empresa_id NULL); solo si no existen en ninguno se crean en la empresa destino.
 * - Precios: tabla precios_producto (relación Producto::precios), tipo COSTO (es_precio_base) y VENTA,
 *   en la unidad base del producto (unidad_medida_id NULL).
 * - La columna "Stock actual" de la hoja Productos es solo informativa. El stock se carga (opcionalmente)
 *   desde la hoja "Stock" del mismo archivo: ver PlanillaStockService.
 * - Relaciones (hojas "Precios", "Códigos de barra", "Conversiones", "Combos"): ver Relaciones\*.
 *   Cada una se aplica solo si su hoja está en el archivo, después de crear/actualizar los productos.
 * - Modo "por nombre" (porNombre(true), o automático si la hoja Productos no tiene columna SKU): pensado para
 *   migrar a otra base. Se descarga sin columnas ID ni SKU y al cargar se ignoran: cada producto se identifica
 *   por su nombre (si existe se actualiza, si no se crea con SKU autogenerado), las demás hojas se enlazan
 *   por nombre de producto y los catálogos se emparejan por nombre. Los nombres deben ser únicos.
 */
class ProductoPlanillaService
{
    use LeePlanilla;

    public const MAX_FILAS = 5000;
    public const HOJA = 'Productos';

    /** clave interna => encabezado en la planilla */
    public const COLUMNAS = [
        'sku'          => 'SKU',
        'nombre'       => 'Nombre',
        'descripcion'  => 'Descripción',
        'categoria'    => 'Categoría',
        'marca'        => 'Marca',
        'proveedor'    => 'Proveedor',
        'unidad'       => 'Unidad',
        'precio_costo' => 'Precio costo',
        'precio_venta' => 'Precio venta',
        'stock_minimo' => 'Stock mínimo',
        'stock_maximo' => 'Stock máximo',
        'activo'       => 'Activo (SI/NO)',
        'stock_actual' => 'Stock actual (no se importa)',
    ];

    private ?Empresa $empresa = null;

    /** Identificar productos por nombre e ignorar ID / SKU. */
    private bool $porNombre = false;
    private ?TipoPrecio $tipoCosto = null;
    private ?TipoPrecio $tipoVenta = null;

    /** @var HojaRelacion[] en el orden en que se aplican */
    private array $relaciones;

    public function __construct(
        private PlanillaStockService $stock,
        private PlanillaCatalogosService $catalogos,
        PlanillaPreciosService $precios,
        PlanillaCodigosBarraService $codigos,
        PlanillaConversionesService $conversiones,
        PlanillaCombosService $combos,
    ) {
        $this->relaciones = [$precios, $codigos, $conversiones, $combos];
    }

    /**
     * Fija la empresa sobre la que se descarga / carga.
     * También fija el tenant de la petición para que el scope global de Producto apunte a esa empresa.
     */
    public function paraEmpresa(Empresa $empresa): static
    {
        $this->empresa   = $empresa;
        $this->tipoCosto = null;
        $this->tipoVenta = null;
        $this->stock->paraEmpresa($empresa);
        $this->catalogos->paraEmpresa($empresa);
        foreach ($this->relaciones as $relacion) {
            $relacion->paraEmpresa($empresa);
        }
        app()->instance('tenant_id', $empresa->id);

        return $this;
    }

    /**
     * Sin ID ni SKU: descarga sin esas columnas y, al cargar, identifica los productos por nombre
     * y deja que el SKU se genere solo.
     */
    public function porNombre(bool $porNombre = true): static
    {
        $this->porNombre = $porNombre;
        $this->stock->porNombre($porNombre);
        $this->catalogos->porNombre($porNombre);
        foreach ($this->relaciones as $relacion) {
            $relacion->porNombre($porNombre);
        }

        return $this;
    }

    public function esPorNombre(): bool
    {
        return $this->porNombre;
    }

    /** Columnas de la hoja Productos según el modo. */
    public function columnas(): array
    {
        $columnas = self::COLUMNAS;
        if ($this->porNombre) {
            unset($columnas['sku']);
        }

        return $columnas;
    }

    private function empresaId(): int
    {
        if (! $this->empresa) {
            $empresa = Empresa::find(auth()->user()?->empresa_id);
            if (! $empresa) {
                throw new \RuntimeException('No se pudo determinar la empresa.');
            }
            $this->paraEmpresa($empresa);
        }

        return $this->empresa->id;
    }

    /** Productos de la empresa destino (sin depender del usuario autenticado). */
    private function productos()
    {
        return Producto::withoutGlobalScope('empresa')->where('empresa_id', $this->empresaId());
    }

    // ─────────────────────────────── Descarga ───────────────────────────────

    /**
     * Genera el .xlsx con los productos de la empresa.
     */
    public function descargar(bool $incluirInactivos = false): StreamedResponse
    {
        $filas = $this->filasExportacion($incluirInactivos);

        $columnas = $this->columnas();
        $claves   = array_keys($columnas);
        $letra    = fn(string $clave) => \PhpOffice\PhpSpreadsheet\Cell\Coordinate::stringFromColumnIndex(array_search($clave, $claves, true) + 1);

        $libro = new Spreadsheet();
        $hoja  = $libro->getActiveSheet();
        $hoja->setTitle(self::HOJA);

        $hoja->fromArray(array_values($columnas), null, 'A1');
        $ultimaCol = $hoja->getHighestColumn();
        $hoja->getStyle("A1:{$ultimaCol}1")->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
        $hoja->getStyle("A1:{$ultimaCol}1")->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB('4F46E5');

        foreach ($filas as $i => $fila) {
            $r = $i + 2;
            if ($this->porNombre) {
                array_shift($fila); // sin SKU
            }
            $hoja->fromArray($fila, null, "A{$r}", true);
            if (! $this->porNombre) {
                // SKU siempre como texto para no perder ceros a la izquierda
                $hoja->setCellValueExplicit("A{$r}", (string) ($fila[0] ?? ''), DataType::TYPE_STRING);
            }
        }

        $ultimaFila = max(2, $filas->count() + 1);
        // Columna de stock: solo informativa, se ignora al importar
        $hoja->getStyle($letra('stock_actual') . "2:" . $letra('stock_actual') . $ultimaFila)->getFont()->getColor()->setRGB('888888');
        $hoja->getStyle($letra('precio_costo') . "2:" . $letra('precio_venta') . $ultimaFila)->getNumberFormat()->setFormatCode('#,##0.00');

        $anchos = ['sku' => 16, 'nombre' => 40, 'descripcion' => 40, 'categoria' => 20, 'marca' => 20, 'proveedor' => 24,
                   'unidad' => 12, 'precio_costo' => 14, 'precio_venta' => 14, 'stock_minimo' => 13, 'stock_maximo' => 13,
                   'activo' => 14, 'stock_actual' => 26];
        foreach (array_intersect_key($anchos, $columnas) as $clave => $ancho) {
            $hoja->getColumnDimension($letra($clave))->setWidth($ancho);
        }
        $hoja->freezePane('A2');
        $hoja->setAutoFilter("A1:{$ultimaCol}{$ultimaFila}");

        // Hojas "Stock" (un renglón por lote) y "Almacenes"
        $this->stock->agregarHojas($libro, $incluirInactivos);
        // Hojas de relaciones: Precios, Códigos de barra, Conversiones, Combos (mismos productos que la hoja Productos)
        $exportados = $this->productos()
            ->when(! $incluirInactivos, fn($q) => $q->where('activo', true))
            ->get(['id', 'sku', 'nombre']);
        foreach ($this->relaciones as $relacion) {
            $relacion->agregarHoja($libro, $exportados);
        }
        // Hojas de catálogos: Categorías, Marcas, Unidades, Proveedores
        $this->catalogos->agregarHojas($libro);
        $libro->setActiveSheetIndex(0);

        $slug  = \Illuminate\Support\Str::slug($this->empresa->nombre_comercial ?? ('empresa-' . $this->empresaId()));
        $nombre = "productos_{$slug}" . ($this->porNombre ? '_sin-ids' : '') . '_' . now()->format('Y-m-d_His') . '.xlsx';
        $writer = new Xlsx($libro);

        return response()->stream(function () use ($writer) {
            $writer->save('php://output');
        }, 200, [
            'Content-Type'        => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="' . $nombre . '"',
            'Cache-Control'       => 'no-cache, no-store, must-revalidate',
        ]);
    }

    /**
     * Filas de la planilla con los productos de la empresa.
     */
    public function filasExportacion(bool $incluirInactivos = false): Collection
    {
        $this->cargarTiposPrecio();

        $productos = $this->productos()
            ->with(['categoria:id,nombre', 'marca:id,nombre', 'proveedor:id,nombre', 'unidad:id,codigo,nombre'])
            ->when(! $incluirInactivos, fn($q) => $q->where('activo', true))
            ->orderBy('nombre')
            ->get();

        $ids = $productos->pluck('id');

        $stock = StockProducto::whereIn('producto_id', $ids)
            ->groupBy('producto_id')
            ->selectRaw('producto_id, SUM(cantidad_disponible) as total')
            ->pluck('total', 'producto_id');

        $precios = PrecioProducto::whereIn('producto_id', $ids)
            ->whereNull('unidad_medida_id')
            ->where('activo', true)
            ->whereIn('tipo_precio_id', array_filter([$this->tipoCosto?->id, $this->tipoVenta?->id]))
            ->get(['producto_id', 'tipo_precio_id', 'precio'])
            ->groupBy('producto_id');

        return $productos->values()->map(function (Producto $p) use ($stock, $precios) {
            $preciosProd = $precios->get($p->id, collect());
            $costo = $preciosProd->firstWhere('tipo_precio_id', $this->tipoCosto?->id)?->precio ?? $p->precio_compra;
            $venta = $preciosProd->firstWhere('tipo_precio_id', $this->tipoVenta?->id)?->precio ?? $p->precio_venta;

            return [
                $p->sku,
                $p->nombre,
                $p->descripcion,
                $p->categoria?->nombre,
                $p->marca?->nombre,
                $p->proveedor?->nombre,
                $p->unidad?->codigo ?? $p->unidad?->nombre,
                $costo !== null ? (float) $costo : null,
                $venta !== null ? (float) $venta : null,
                $p->stock_minimo,
                $p->stock_maximo,
                $p->activo ? 'SI' : 'NO',
                (float) ($stock[$p->id] ?? 0),
            ];
        });
    }

    // ─────────────────────────────── Carga ───────────────────────────────

    /**
     * Lee y valida la planilla sin guardar nada.
     *
     * @param bool $incluirStock Validar también la hoja "Stock"
     * @return array{filas: array, errores: array, resumen: array, nuevos: array, stock: ?array}
     */
    public function validar(UploadedFile $archivo, bool $incluirStock = false): array
    {
        $empresaId = $this->empresaId();
        $this->cargarTiposPrecio();

        $errores = [];
        $filas   = [];

        $libro     = IOFactory::load($archivo->getRealPath());
        $hojaProds = $libro->getSheetByName(self::HOJA) ?? $libro->getSheet(0);
        $hojaStock = $libro->getSheetByName(PlanillaStockService::HOJA);

        [$encabezados, $datos] = $this->leerHoja($hojaProds);

        $mapa = $this->mapearEncabezados($encabezados, self::COLUMNAS, ['activo' => 'activo']);

        // Sin columna SKU (planilla descargada "sin ID ni SKU"): se identifica por nombre automáticamente
        if (! $this->porNombre && ! isset($mapa['sku']) && isset($mapa['nombre'])) {
            $this->porNombre(true);
        }
        if ($this->porNombre) {
            unset($mapa['sku']);
        }
        if (! isset($mapa['nombre']) && ! isset($mapa['sku'])) {
            return $this->resultado([], [[
                'hoja'    => self::HOJA,
                'fila'    => 1,
                'sku'     => null,
                'nombre'  => null,
                'mensaje' => 'No se encontraron las columnas "SKU" y "Nombre". Usa la planilla descargada desde el sistema.',
            ]]);
        }

        if (count($datos) > self::MAX_FILAS) {
            return $this->resultado([], [[
                'hoja'    => self::HOJA,
                'fila'    => 0,
                'sku'     => null,
                'nombre'  => null,
                'mensaje' => 'La planilla tiene ' . count($datos) . ' filas. El máximo es ' . self::MAX_FILAS . '.',
            ]]);
        }

        // Productos de la empresa destino indexados por SKU (o por nombre en modo por nombre)
        $ambiguos = [];
        if ($this->porNombre) {
            $todos = $this->productos()
                ->with('unidad:id,codigo,nombre')
                ->get(['id', 'sku', 'nombre', 'unidad_medida_id', 'activo', 'es_combo']);
            $ambiguos = $todos->countBy(fn($p) => $this->normalizarNombre($p->nombre))
                ->filter(fn($n) => $n > 1)->map(fn() => true)->all();
            $existentes = $todos->keyBy(fn($p) => $this->normalizarNombre($p->nombre));
        } else {
            $existentes = $this->productos()->whereNotNull('sku')
                ->with('unidad:id,codigo,nombre')
                ->get(['id', 'sku', 'nombre', 'unidad_medida_id', 'activo', 'es_combo'])
                ->keyBy(fn($p) => strtoupper($p->sku));
        }
        $nombresVistos = [];

        // SKUs usados por OTRAS empresas (la columna sku es única en todo el sistema)
        $skusArchivo = collect($datos)
            ->map(fn($f) => $this->texto($f[$mapa['sku'] ?? -1] ?? null))
            ->filter()
            ->map(fn($s) => strtoupper($s))
            ->unique()
            ->values();
        $skusAjenos = $skusArchivo->isEmpty() ? collect() : Producto::withoutGlobalScope('empresa')
            ->whereIn(DB::raw('UPPER(sku)'), $skusArchivo->all())
            ->where(fn($q) => $q->where('empresa_id', '!=', $empresaId)->orWhereNull('empresa_id'))
            ->pluck('sku')
            ->map(fn($s) => strtoupper($s))
            ->flip();

        // Hojas de catálogos (se aplican ANTES que los productos al importar)
        $catalogos = $this->catalogos->validar($libro);
        $errores   = array_merge($errores, $catalogos['errores']);

        // Nombres/códigos que existirán tras aplicar los catálogos (nuevos o renombrados):
        // así la vista previa no los reporta como "se crearán" desde la hoja Productos.
        $porCatalogo = ['categorias' => [], 'marcas' => [], 'unidades' => [], 'proveedores' => []];
        foreach ($catalogos['cambios'] as $c) {
            foreach (['nombre', 'codigo'] as $campo) {
                if (isset($c['datos'][$campo])) {
                    $porCatalogo[$c['tipo']][$this->normalizar($c['datos'][$campo])] = true;
                }
            }
        }

        $unidades    = $this->propiosOCompartidos(UnidadMedida::class)->get();
        $categorias  = $this->catalogo(Categoria::class)->keys()->flip()->union($porCatalogo['categorias']);
        $marcas      = $this->catalogo(Marca::class)->keys()->flip()->union($porCatalogo['marcas']);
        $proveedores = $this->catalogo(Proveedor::class)->keys()->flip()->union($porCatalogo['proveedores']);

        $nuevos     = ['categorias' => [], 'marcas' => [], 'unidades' => [], 'proveedores' => []];
        $skusVistos = [];

        foreach ($datos as $i => $celdas) {
            $numFila = $i + 2; // +1 encabezado, +1 base 1
            $fila    = [];
            foreach ($mapa as $clave => $col) {
                $fila[$clave] = $celdas[$col] ?? null;
            }

            // Ignorar filas completamente vacías
            if (collect($fila)->except('stock_actual')->filter(fn($v) => $this->texto($v) !== null)->isEmpty()) {
                continue;
            }

            $erroresFila = [];

            $sku    = $this->texto($fila['sku'] ?? null);
            $sku    = $sku !== null ? strtoupper($sku) : null;
            $nombre = $this->texto($fila['nombre'] ?? null);

            $clave    = $sku;
            $producto = $sku !== null ? $existentes->get($sku) : null;

            if ($this->porNombre) {
                // El nombre identifica al producto; el SKU de los nuevos se genera solo
                $clave    = $nombre !== null ? $this->normalizarNombre($nombre) : null;
                $producto = null;
                if ($clave === null) {
                    // "El nombre es obligatorio" ya lo reporta la validación de productos nuevos
                } elseif (isset($ambiguos[$clave])) {
                    $erroresFila[] = "Hay varios productos llamados \"{$nombre}\" en la empresa: no se puede saber cuál actualizar.";
                } else {
                    if (isset($nombresVistos[$clave])) {
                        $erroresFila[] = "Nombre repetido (ya aparece en la fila {$nombresVistos[$clave]}). En la carga sin SKU los nombres deben ser únicos.";
                    }
                    $nombresVistos[$clave] = $numFila;
                    $producto = $existentes->get($clave);
                }
            }
            $accion = $producto ? 'actualizar' : 'crear';

            if ($sku !== null) {
                if (mb_strlen($sku) > 20) {
                    $erroresFila[] = 'El SKU no puede tener más de 20 caracteres.';
                }
                if (isset($skusVistos[$sku])) {
                    $erroresFila[] = "SKU {$sku} repetido (ya aparece en la fila {$skusVistos[$sku]}).";
                }
                if (! $producto && isset($skusAjenos[$sku])) {
                    $erroresFila[] = "El SKU {$sku} ya lo usa otra empresa. Déjalo vacío para que se genere uno nuevo.";
                }
                $skusVistos[$sku] = $numFila;
            }

            if ($accion === 'crear' && $nombre === null) {
                $erroresFila[] = 'El nombre es obligatorio para productos nuevos.';
            }
            if ($nombre !== null && mb_strlen($nombre) > 255) {
                $erroresFila[] = 'El nombre no puede tener más de 255 caracteres.';
            }

            $precioCosto = $this->numero($fila['precio_costo'] ?? null, 'Precio costo', $erroresFila);
            $precioVenta = $this->numero($fila['precio_venta'] ?? null, 'Precio venta', $erroresFila);
            $stockMin    = $this->numero($fila['stock_minimo'] ?? null, 'Stock mínimo', $erroresFila, true);
            $stockMax    = $this->numero($fila['stock_maximo'] ?? null, 'Stock máximo', $erroresFila, true);

            if ($stockMin !== null && $stockMax !== null && $stockMax > 0 && $stockMin > $stockMax) {
                $erroresFila[] = 'El stock mínimo no puede ser mayor que el máximo.';
            }

            $activo = $this->booleano($fila['activo'] ?? null, $erroresFila);

            // Unidad: si no existe en la empresa se creará al importar
            $unidadTexto = $this->texto($fila['unidad'] ?? null);
            if ($unidadTexto !== null) {
                $unidadActual = $producto?->unidad;
                $esLaMisma    = $unidadActual && in_array($this->normalizar($unidadTexto), [
                    $this->normalizar($unidadActual->codigo),
                    $this->normalizar($unidadActual->nombre),
                ], true);

                if ($esLaMisma) {
                    // Unidad actual del producto (aunque esté inactiva): no se modifica
                    $unidadTexto = null;
                } elseif (! $this->buscarUnidad($unidades, $unidadTexto) && ! isset($porCatalogo['unidades'][$this->normalizar($unidadTexto)])) {
                    if (mb_strlen($unidadTexto) > 50) {
                        $erroresFila[] = 'La unidad no puede tener más de 50 caracteres.';
                    } else {
                        $nuevos['unidades'][$this->normalizar($unidadTexto)] = $unidadTexto;
                    }
                }
            }

            $categoria = $this->texto($fila['categoria'] ?? null);
            if ($categoria !== null && ! isset($categorias[$this->normalizar($categoria)])) {
                $nuevos['categorias'][$this->normalizar($categoria)] = $categoria;
            }
            $marca = $this->texto($fila['marca'] ?? null);
            if ($marca !== null && ! isset($marcas[$this->normalizar($marca)])) {
                $nuevos['marcas'][$this->normalizar($marca)] = $marca;
            }
            $proveedor = $this->texto($fila['proveedor'] ?? null);
            if ($proveedor !== null && mb_strlen($proveedor) > 255) {
                $erroresFila[] = 'El proveedor no puede tener más de 255 caracteres.';
            } elseif ($proveedor !== null && ! isset($proveedores[$this->normalizar($proveedor)])) {
                $nuevos['proveedores'][$this->normalizar($proveedor)] = $proveedor;
            }

            if ($erroresFila) {
                foreach ($erroresFila as $msg) {
                    $errores[] = ['hoja' => self::HOJA, 'fila' => $numFila, 'sku' => $sku, 'nombre' => $nombre, 'mensaje' => $msg];
                }
                continue;
            }

            $filas[] = [
                'fila'         => $numFila,
                'accion'       => $accion,
                'producto_id'  => $producto?->id,
                'clave'        => $clave,
                'sku'          => $sku,
                'nombre'       => $nombre ?? $producto?->nombre,
                'descripcion'  => $this->texto($fila['descripcion'] ?? null),
                'categoria'    => $categoria,
                'marca'        => $marca,
                'proveedor'    => $proveedor,
                'unidad'       => $unidadTexto,
                'precio_costo' => $precioCosto,
                'precio_venta' => $precioVenta,
                'stock_minimo' => $stockMin,
                'stock_maximo' => $stockMax,
                'activo'       => $activo,
            ];
        }

        // Tipos de precio que faltan en la empresa (se crean al importar si hay precios)
        $nuevos['tipos_precio'] = [];
        if (! $this->tipoCosto && collect($filas)->whereNotNull('precio_costo')->isNotEmpty()) {
            $nuevos['tipos_precio'][] = 'COSTO';
        }
        if (! $this->tipoVenta && collect($filas)->whereNotNull('precio_venta')->isNotEmpty()) {
            $nuevos['tipos_precio'][] = 'VENTA';
        }

        $nuevos['categorias'] = array_values($nuevos['categorias']);
        $nuevos['marcas']     = array_values($nuevos['marcas']);
        $nuevos['unidades']   = array_values($nuevos['unidades']);
        $nuevos['proveedores'] = array_values($nuevos['proveedores']);

        // Hoja Stock: puede referirse a productos existentes o a los que esta misma carga crea (por SKU)
        $stock = null;
        if ($incluirStock) {
            $skusACrear = collect($filas)->where('accion', 'crear')->pluck('clave')->filter()->values()->all();
            $stock      = $this->stock->validar($hojaStock, $existentes, $skusACrear, $ambiguos);
            $errores    = array_merge($errores, $stock['errores']);
        }

        // Hojas de relaciones (solo las que están en el archivo)
        $ctx = new ContextoPlanilla(
            empresaId: $empresaId,
            existentes: $existentes,
            archivo: collect($filas)->filter(fn($f) => $f['clave'] !== null)->mapWithKeys(fn($f) => [$f['clave'] => [
                'accion' => $f['accion'],
                'nombre' => $f['nombre'],
                'activo' => $f['activo'],
                'unidad' => $f['unidad'],
            ]])->all(),
            unidades: $unidades,
            unidadesFuturas: $porCatalogo['unidades'] + array_fill_keys(array_map(fn($u) => $this->normalizar($u), $nuevos['unidades']), true),
            tiposPrecio: $this->propiosOCompartidos(TipoPrecio::class)->get(),
            tiposFuturos: $nuevos['tipos_precio'],
            normalizar: fn(?string $t) => $this->normalizar($t),
            ambiguos: $ambiguos,
        );

        $relaciones = [];
        foreach ($this->relaciones as $relacion) {
            $r = $relacion->validar($libro, $ctx);
            if ($r !== null) {
                $relaciones[$relacion->clave()] = $r + ['hoja' => $relacion->hoja()];
                $errores = array_merge($errores, $r['errores']);
            }
        }

        return $this->resultado($filas, $errores, $nuevos, $stock) + [
            'por_nombre' => $this->porNombre,
            'relaciones' => $relaciones,
            'catalogos' => [
                'cambios' => $catalogos['cambios'],
                'resumen' => $catalogos['resumen'],
                'nuevos'  => $catalogos['nuevos'],
            ],
        ];
    }

    /**
     * Valida y, si no hay errores, guarda productos (y stock si se pide) en una sola transacción.
     */
    public function importar(UploadedFile $archivo, bool $incluirStock = false): array
    {
        $validacion = $this->validar($archivo, $incluirStock);
        if ($validacion['errores']) {
            return $validacion + ['importado' => false];
        }

        $empresaId = $this->empresaId();
        $documento = 'PLANILLA-' . now()->format('YmdHis');

        DB::transaction(function () use ($validacion, $empresaId, $incluirStock, $documento, $archivo) {
            // 1) Catálogos primero, para que los productos encuentren lo creado / renombrado
            $this->catalogos->aplicar($validacion['catalogos']['cambios']);

            $this->asegurarTiposPrecio($validacion['nuevos']['tipos_precio']);

            $categorias  = $this->catalogo(Categoria::class);
            $marcas      = $this->catalogo(Marca::class);
            $proveedores = $this->catalogo(Proveedor::class);
            $unidades    = $this->propiosOCompartidos(UnidadMedida::class)->get();

            // Lo que el evento "created" de Producto hace por cada producto (SKU + configuración de
            // ganancia por tipo de precio) se calcula una sola vez y se inserta en bloque al final:
            // con miles de productos, hacerlo fila a fila superaba el tiempo máximo de la petición.
            $gananciaAuto  = ConfiguracionGlobal::aplicarInteresAutomatico();
            $tiposGanancia = $gananciaAuto ? TipoPrecio::activos()->ganancias()->pluck('id') : collect();
            $configBase    = [
                'margen_minimo'                => ConfiguracionGlobal::margenMinimoGlobal(),
                'porcentaje_ganancia_esperado' => ConfiguracionGlobal::porcentajeInteresGeneral(),
                'calcular_automatico'          => $gananciaAuto,
                'activo'                       => true,
            ];
            $creados = [];

            foreach ($validacion['filas'] as $f) {
                $datos = array_filter([
                    'nombre'       => $f['nombre'],
                    'descripcion'  => $f['descripcion'],
                    'stock_minimo' => $f['stock_minimo'],
                    'stock_maximo' => $f['stock_maximo'],
                    'activo'       => $f['activo'],
                ], fn($v) => $v !== null);

                if ($f['categoria'] !== null) {
                    $datos['categoria_id'] = $this->buscarOCrear($categorias, Categoria::class, $f['categoria']);
                }
                if ($f['marca'] !== null) {
                    $datos['marca_id'] = $this->buscarOCrear($marcas, Marca::class, $f['marca']);
                }
                if ($f['proveedor'] !== null) {
                    $datos['proveedor_id'] = $this->buscarOCrear($proveedores, Proveedor::class, $f['proveedor']);
                }
                if ($f['unidad'] !== null) {
                    $unidad = $this->buscarUnidad($unidades, $f['unidad']) ?? $this->crearUnidad($unidades, $f['unidad']);
                    $datos['unidad_medida_id'] = $unidad->id;
                }

                $nuevo = $f['accion'] !== 'actualizar';
                if (! $nuevo) {
                    $producto = $this->productos()->findOrFail($f['producto_id']);
                    $producto->update($datos);
                } else {
                    $producto = Producto::withoutEvents(fn() => Producto::create($datos + [
                        'sku'        => $f['sku'],
                        'empresa_id' => $empresaId,
                        'activo'     => $f['activo'] ?? true,
                    ]));
                    if (! $producto->sku) {
                        $producto->sku = $producto->generateSku();
                        $producto->saveQuietly();
                    }
                    $creados[] = $producto->id;
                }

                if ($f['precio_costo'] !== null) {
                    $this->guardarPrecio($producto, $this->tipoCosto, $f['precio_costo'], $nuevo);
                }
                if ($f['precio_venta'] !== null) {
                    $this->guardarPrecio($producto, $this->tipoVenta, $f['precio_venta'], $nuevo);
                }
            }

            if ($creados && $tiposGanancia->isNotEmpty()) {
                $ahora = now();
                $filasConfig = [];
                foreach ($creados as $productoId) {
                    foreach ($tiposGanancia as $tipoId) {
                        $filasConfig[] = $configBase + [
                            'producto_id'    => $productoId,
                            'tipo_precio_id' => $tipoId,
                            'created_at'     => $ahora,
                            'updated_at'     => $ahora,
                        ];
                    }
                }
                foreach (array_chunk($filasConfig, 1000) as $lote) {
                    ConfiguracionGanancia::insert($lote);
                }
            }

            // Recargar por SKU (o nombre) para incluir los productos recién creados
            $productosPorSku = $this->porNombre
                ? $this->productos()->get(['id', 'sku', 'nombre'])->keyBy(fn($p) => $this->normalizarNombre($p->nombre))
                : $this->productos()->whereNotNull('sku')->get(['id', 'sku'])->keyBy(fn($p) => strtoupper($p->sku));

            foreach ($this->relaciones as $relacion) {
                $filasRelacion = $validacion['relaciones'][$relacion->clave()]['filas'] ?? [];
                if ($filasRelacion) {
                    $relacion->aplicar($filasRelacion, $productosPorSku);
                }
            }

            if ($incluirStock && $validacion['stock']['filas']) {
                $this->stock->aplicar($validacion['stock']['filas'], $productosPorSku, $documento, $archivo->getClientOriginalName());
            }
        });

        return $validacion + ['importado' => true, 'documento' => $documento];
    }

    /**
     * Resumen y vista previa de las hojas de relaciones para la respuesta JSON.
     *
     * @return array<string, array{hoja: string, resumen: array, muestra: array}>
     */
    public function relacionesParaRespuesta(array $relaciones): array
    {
        $salida = [];
        foreach ($this->relaciones as $relacion) {
            $r = $relaciones[$relacion->clave()] ?? null;
            if ($r) {
                $salida[$relacion->clave()] = [
                    'hoja'    => $r['hoja'],
                    'resumen' => $r['resumen'],
                    'muestra' => $relacion->muestra($r['filas']),
                ];
            }
        }

        return $salida;
    }

    // ─────────────────────────────── Catálogos ───────────────────────────────

    /**
     * Registros de la empresa o compartidos (empresa_id NULL), con los propios primero.
     * Hay bases donde tipos de precio y unidades son globales y otras donde son por empresa.
     */
    private function propiosOCompartidos(string $modelo)
    {
        return $modelo::where(fn($q) => $q->where('empresa_id', $this->empresaId())->orWhereNull('empresa_id'))
            ->orderByRaw('empresa_id IS NULL'); // false (propios) antes que true (compartidos)
    }

    private function cargarTiposPrecio(): void
    {
        $this->tipoCosto ??= $this->propiosOCompartidos(TipoPrecio::class)->precioBase()->first();
        $this->tipoVenta ??= $this->propiosOCompartidos(TipoPrecio::class)->where('codigo', 'VENTA')->first();
    }

    /**
     * Crea en la empresa destino los tipos de precio que falten, copiando la configuración
     * del mismo tipo de otra empresa cuando existe.
     */
    private function asegurarTiposPrecio(array $codigos): void
    {
        foreach ($codigos as $codigo) {
            $modelo = TipoPrecio::where('codigo', $codigo)->where('empresa_id', '!=', $this->empresaId())->first();

            if ($modelo) {
                $tipo = $modelo->replicate();
                $tipo->empresa_id = $this->empresaId();
                $tipo->save();
            } else {
                $tipo = TipoPrecio::create([
                    'codigo'         => $codigo,
                    'nombre'         => $codigo === 'COSTO' ? 'Precio de Costo' : 'Precio Venta',
                    'es_precio_base' => $codigo === 'COSTO',
                    'es_ganancia'    => $codigo !== 'COSTO',
                    'activo'         => true,
                    'orden'          => $codigo === 'COSTO' ? 1 : 2,
                    'empresa_id'     => $this->empresaId(),
                ]);
            }

            if ($codigo === 'COSTO') {
                $this->tipoCosto = $tipo;
            } else {
                $this->tipoVenta = $tipo;
            }
        }
    }

    /**
     * Categorías / marcas visibles para la empresa, indexadas por nombre normalizado.
     * Incluye las compartidas (empresa_id NULL); si hay dos con el mismo nombre gana la de la empresa.
     */
    private function catalogo(string $modelo): Collection
    {
        return $modelo::where(fn($q) => $q->where('empresa_id', $this->empresaId())->orWhereNull('empresa_id'))
            ->orderByRaw('empresa_id IS NULL DESC') // primero las compartidas, luego las propias las sobrescriben
            ->get()
            ->keyBy(fn($m) => $this->normalizar($m->nombre));
    }

    /**
     * @param Collection $cache Colección indexada por nombre normalizado (se actualiza al crear)
     */
    private function buscarOCrear(Collection $cache, string $modelo, string $nombre): int
    {
        $clave = $this->normalizar($nombre);
        if (! $cache->has($clave)) {
            $datos = [
                'nombre'     => $nombre,
                'activo'     => true,
                'empresa_id' => $this->empresaId(),
            ];
            if ($modelo === Proveedor::class) {
                $datos['fecha_registro'] = now();
            }
            $cache->put($clave, $modelo::create($datos));
        }

        return $cache->get($clave)->id;
    }

    private function buscarUnidad(Collection $unidades, string $texto): ?UnidadMedida
    {
        $buscado = $this->normalizar($texto);

        return $unidades->first(fn($u) => $this->normalizar($u->codigo) === $buscado
            || $this->normalizar($u->nombre) === $buscado);
    }

    /**
     * Crea la unidad en la empresa destino; si otra empresa ya tiene una con ese código copia su nombre.
     */
    private function crearUnidad(Collection $unidades, string $texto): UnidadMedida
    {
        $modelo = UnidadMedida::where('empresa_id', '!=', $this->empresaId())
            ->get()
            ->first(fn($u) => $this->normalizar($u->codigo) === $this->normalizar($texto)
                || $this->normalizar($u->nombre) === $this->normalizar($texto));

        $codigo = $modelo?->codigo ?? strtoupper(mb_substr(preg_replace('/\s+/', '', $texto), 0, 10));

        // El código es único por empresa: si ya existe (p. ej. por truncado) se reutiliza
        $existente = $unidades->first(fn($u) => strtoupper($u->codigo) === strtoupper($codigo));
        if ($existente) {
            return $existente;
        }

        $unidad = UnidadMedida::create([
            'codigo'     => $codigo,
            'nombre'     => $modelo?->nombre ?? $texto,
            'activo'     => true,
            'empresa_id' => $this->empresaId(),
        ]);
        $unidades->push($unidad);

        return $unidad;
    }

    private function guardarPrecio(Producto $producto, TipoPrecio $tipo, float $precio, bool $nuevo = false): void
    {
        // Un producto recién creado no tiene precios: no hace falta buscarlos
        $existente = $nuevo ? null : PrecioProducto::where('producto_id', $producto->id)
            ->where('tipo_precio_id', $tipo->id)
            ->whereNull('unidad_medida_id')
            ->first();

        if ($existente) {
            if ((float) $existente->precio !== $precio) {
                $existente->update(['precio' => $precio, 'activo' => true]);
            }
            return;
        }

        PrecioProducto::create([
            'producto_id'    => $producto->id,
            'tipo_precio_id' => $tipo->id,
            'nombre'         => $tipo->nombre,
            'precio'         => $precio,
            'es_precio_base' => (bool) $tipo->es_precio_base,
            'activo'         => true,
            'fecha_inicio'   => now()->toDateString(),
        ]);
    }

    // ─────────────────────────────── Resultado ───────────────────────────────

    private function resultado(array $filas, array $errores, array $nuevos = [], ?array $stock = null): array
    {
        $acciones      = collect($filas)->countBy('accion');
        $erroresProds  = collect($errores)->where('hoja', self::HOJA)->pluck('fila')->unique()->count();

        return [
            'filas'   => $filas,
            'errores' => $errores,
            'nuevos'  => $nuevos + ['categorias' => [], 'marcas' => [], 'unidades' => [], 'proveedores' => [], 'tipos_precio' => []],
            'resumen' => [
                'total'      => count($filas) + $erroresProds,
                'crear'      => $acciones->get('crear', 0),
                'actualizar' => $acciones->get('actualizar', 0),
                'errores'    => $erroresProds,
            ],
            'stock'   => $stock,
        ];
    }
}
