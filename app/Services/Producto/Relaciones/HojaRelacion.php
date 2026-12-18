<?php

namespace App\Services\Producto\Relaciones;

use App\Models\Empresa;
use App\Models\Producto;
use App\Models\TipoPrecio;
use App\Models\UnidadMedida;
use App\Services\Producto\Concerns\LeePlanilla;
use Illuminate\Support\Collection;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Fill;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

/**
 * Hoja de la planilla de productos con una relación del producto (precios, códigos, conversiones, combos).
 *
 * Reglas comunes:
 * - Cada fila se refiere a un producto por su SKU: uno que ya existe o uno que crea la hoja Productos.
 *   En modo "por nombre" (planilla sin ID ni SKU, para migrar a otra base) se refiere a él por su NOMBRE:
 *   las columnas SKU se reemplazan por el nombre del producto y las columnas informativas de nombre desaparecen.
 * - Si la hoja no está en el archivo, no se toca esa relación (las planillas viejas siguen sirviendo).
 * - Una fila que no se modificó respecto de la base no genera cambios.
 * - Lo que no aparece en la hoja no se borra (salvo Combos: ver PlanillaCombosService).
 */
abstract class HojaRelacion
{
    use LeePlanilla;

    public const MAX_FILAS = 20000;

    protected Empresa $empresa;

    /** Enlazar productos por nombre en lugar de SKU. */
    protected bool $porNombre = false;

    /** Nombre de la hoja en el libro. */
    abstract public function hoja(): string;

    /** Clave corta para la respuesta JSON (precios, codigos, ...). */
    abstract public function clave(): string;

    /** @return array<string, string> clave interna => encabezado (modo SKU) */
    abstract protected function columnasBase(): array;

    /**
     * Columnas que identifican un producto: clave de la columna SKU => [encabezado en modo por nombre,
     * clave de la columna informativa con el nombre (se quita en modo por nombre)].
     *
     * @return array<string, array{0: string, 1: string}>
     */
    abstract protected function columnasProducto(): array;

    /** @return array<string, string> clave interna => encabezado, según el modo */
    public function columnas(): array
    {
        if (! $this->porNombre) {
            return $this->columnasBase();
        }

        $columnas = $this->columnasBase();
        foreach ($this->columnasProducto() as $clave => [$titulo, $info]) {
            $columnas[$clave] = $titulo;
            unset($columnas[$info]);
        }

        return $columnas;
    }

    public function porNombre(bool $porNombre): static
    {
        $this->porNombre = $porNombre;

        return $this;
    }

    /** Columnas que deben estar en la hoja para poder leerla. */
    abstract protected function requeridas(): array;

    /** @param Collection<int, \App\Models\Producto> $productos productos que se exportan (id, sku, nombre) */
    abstract public function agregarHoja(Spreadsheet $libro, Collection $productos): void;

    /**
     * Valida las filas ya leídas. Devuelve filas a aplicar (cada una con 'fila' y 'accion': crear|actualizar|quitar)
     * y errores.
     *
     * @return array{0: array, 1: array}
     */
    abstract protected function validarFilas(array $datos, array $mapa, ContextoPlanilla $ctx): array;

    /**
     * Aplica las filas validadas. Se llama dentro de la transacción de la importación.
     *
     * @param  Collection  $productosPorSku  productos de la empresa por SKU, incluidos los creados en esta carga
     */
    abstract public function aplicar(array $filas, Collection $productosPorSku): void;

    /** Texto corto del cambio para la vista previa. */
    abstract public function detalle(array $fila): string;

    /** Filas para la vista previa (sin los datos internos). */
    public function muestra(array $filas): array
    {
        return array_map(fn ($f) => [
            'fila' => $f['fila'],
            'accion' => $f['accion'],
            'sku' => $this->porNombre ? null : $f['sku'],
            'producto' => $f['producto'],
            'detalle' => $this->detalle($f),
        ], $filas);
    }

    protected function cifra(?float $valor): string
    {
        return $valor === null ? '—' : rtrim(rtrim(number_format($valor, 4, '.', ''), '0'), '.');
    }

    public function paraEmpresa(Empresa $empresa): static
    {
        $this->empresa = $empresa;

        return $this;
    }

    /**
     * @return array{filas: array, errores: array, resumen: array}|null null si la hoja no está en el archivo
     */
    public function validar(Spreadsheet $libro, ContextoPlanilla $ctx): ?array
    {
        $hoja = $libro->getSheetByName($this->hoja());
        if (! $hoja) {
            return null;
        }

        [$encabezados, $datos] = $this->leerHoja($hoja);
        $mapa = $this->mapearEncabezados($encabezados, $this->columnas());

        if ($this->porNombre) {
            // El producto se toma de la columna de nombre: la del modo por nombre ("Producto") o la informativa
            // de una planilla descargada con SKU ("Producto (no se importa)"). Las columnas SKU se ignoran.
            $base = $this->columnasBase();
            foreach ($this->columnasProducto() as $clave => [$titulo, $info]) {
                unset($mapa[$clave], $mapa[$info]);
                foreach ($encabezados as $indice => $encabezado) {
                    if (in_array($this->normalizar((string) $encabezado), [$this->normalizar($titulo), $this->normalizar($base[$info] ?? '')], true)) {
                        $mapa[$clave] = $indice;
                        break;
                    }
                }
            }
        }

        $faltan = array_diff($this->requeridas(), array_keys($mapa));
        if ($faltan) {
            $nombres = implode('", "', array_map(fn ($c) => $this->columnas()[$c], $faltan));

            return $this->resultado([], [$this->error(1, null, "Faltan las columnas \"{$nombres}\". Usa la planilla descargada desde el sistema.")]);
        }

        // Quitar filas completamente vacías conservando el número de fila de Excel
        $filas = [];
        foreach ($datos as $i => $celdas) {
            $fila = $this->filaPorClaves($celdas, $mapa);
            if (collect($fila)->filter(fn ($v) => $this->texto($v) !== null)->isNotEmpty()) {
                $filas[$i + 2] = $fila;
            }
        }

        if (count($filas) > self::MAX_FILAS) {
            return $this->resultado([], [$this->error(0, null, 'La hoja tiene '.count($filas).' filas. El máximo es '.self::MAX_FILAS.'.')]);
        }

        [$validas, $errores] = $this->validarFilas($filas, $mapa, $ctx);

        return $this->resultado($validas, $errores);
    }

    // ─────────────────────────────── Helpers de validación ───────────────────────────────

    protected function error(int $fila, ?string $sku, string $mensaje, ?string $nombre = null): array
    {
        return [
            'hoja' => $this->hoja(),
            'fila' => $fila,
            'sku' => $this->porNombre ? null : $sku,
            'nombre' => $nombre,
            'mensaje' => $mensaje,
        ];
    }

    /** Clave con la que se busca el producto: SKU en mayúsculas, o nombre normalizado en modo por nombre. */
    protected function claveProducto(mixed $valor): ?string
    {
        $texto = $this->texto($valor);
        if ($texto === null) {
            return null;
        }

        return $this->porNombre ? $this->normalizarNombre($texto) : strtoupper($texto);
    }

    protected function claveDe(?Producto $producto): ?string
    {
        return $producto ? $this->claveProducto($this->porNombre ? $producto->nombre : $producto->sku) : null;
    }

    /** Cómo se muestra al usuario el producto de una clave (SKU, o su nombre en modo por nombre). */
    protected function etiquetaClave(ContextoPlanilla $ctx, ?string $clave): ?string
    {
        return $this->porNombre ? ($ctx->nombre($clave) ?? $clave) : $clave;
    }

    /** Valor que se escribe en la columna de producto al descargar. */
    protected function etiquetaDe(?Producto $producto): ?string
    {
        return $this->porNombre ? $producto?->nombre : $producto?->sku;
    }

    /**
     * Lee la celda que identifica al producto (SKU, o nombre en modo por nombre) y comprueba que exista
     * en la empresa o que lo cree la hoja Productos. Devuelve la clave del producto.
     */
    protected function sku(mixed $valor, ContextoPlanilla $ctx, array &$e, string $campo = 'SKU'): ?string
    {
        if ($this->porNombre) {
            // "SKU combo" → "Combo", "SKU producto destino" → "Producto destino", "SKU" → "Producto"
            $campo = ucfirst(trim(preg_replace('/^SKU ?/', '', $campo))) ?: 'Producto';
        }
        $clave = $this->claveProducto($valor);
        if ($clave === null) {
            $e[] = $this->porNombre ? "{$campo}: indica el nombre del producto." : "{$campo}: indica el SKU del producto.";

            return null;
        }

        if ($this->porNombre) {
            $texto = $this->texto($valor);
            if ($ctx->ambiguo($clave)) {
                $e[] = "{$campo}: hay varios productos llamados \"{$texto}\" en la empresa; no se puede saber a cuál se refiere.";
            } elseif (! $ctx->existeSku($clave)) {
                $e[] = "{$campo}: no existe el producto \"{$texto}\" en esta empresa (ni en la hoja Productos).";
            }
        } elseif (! $ctx->existeSku($clave)) {
            $e[] = "{$campo}: no existe un producto con SKU {$clave} en esta empresa (ni en la hoja Productos).";
        }

        return $clave;
    }

    protected function resultado(array $filas, array $errores): array
    {
        $acciones = collect($filas)->countBy('accion');

        return [
            'filas' => array_values($filas),
            'errores' => $errores,
            'resumen' => [
                'crear' => $acciones->get('crear', 0),
                'actualizar' => $acciones->get('actualizar', 0),
                'quitar' => $acciones->get('quitar', 0),
                'errores' => collect($errores)->pluck('fila')->unique()->count(),
            ],
        ];
    }

    protected function iguales(?float $a, ?float $b): bool
    {
        return round((float) $a, 6) === round((float) $b, 6);
    }

    // ─────────────────────────────── Helpers de catálogos (al aplicar) ───────────────────────────────

    /** Unidades propias o compartidas, recargadas (ya incluyen las creadas en esta carga). */
    protected function unidades(): Collection
    {
        return UnidadMedida::where(fn ($q) => $q->where('empresa_id', $this->empresa->id)->orWhereNull('empresa_id'))
            ->orderByRaw('empresa_id IS NULL')
            ->get();
    }

    protected function tiposPrecio(): Collection
    {
        return TipoPrecio::where(fn ($q) => $q->where('empresa_id', $this->empresa->id)->orWhereNull('empresa_id'))
            ->orderByRaw('empresa_id IS NULL')
            ->get();
    }

    protected function buscarEn(Collection $modelos, ?string $texto): mixed
    {
        if ($texto === null) {
            return null;
        }
        $buscado = $this->normalizar($texto);

        return $modelos->first(fn ($m) => $this->normalizar($m->codigo) === $buscado || $this->normalizar($m->nombre) === $buscado);
    }

    /**
     * Tipo de precio para aplicar una fila. En modo por nombre (migración a otra base) si no existe se crea
     * en la empresa, con el texto de la planilla como código y nombre.
     */
    protected function tipoPrecioParaAplicar(Collection $tipos, ?string $texto): ?TipoPrecio
    {
        if ($texto === null) {
            return null;
        }
        $tipo = $this->buscarEn($tipos, $texto);
        if ($tipo || ! $this->porNombre) {
            return $tipo;
        }

        $tipo = TipoPrecio::create([
            'codigo' => mb_strtoupper(mb_substr(trim($texto), 0, 20)),
            'nombre' => mb_substr(trim($texto), 0, 100),
            'es_ganancia' => true,
            'es_precio_base' => false,
            'activo' => true,
            'orden' => (int) $tipos->max('orden') + 1,
            'empresa_id' => $this->empresa->id,
        ]);
        $tipos->push($tipo);

        return $tipo;
    }

    /** ¿El tipo de precio indicado vale? En modo por nombre uno inexistente se creará (si el código cabe). */
    protected function validarTipoPrecio(string $texto, ContextoPlanilla $ctx, array &$e): bool
    {
        if ($ctx->tipoPrecioConocido($texto)) {
            return false;
        }
        if (! $this->porNombre) {
            $e[] = "El tipo de precio \"{$texto}\" no existe en esta empresa.";
        } elseif (mb_strlen(trim($texto)) > 20) {
            $e[] = "El tipo de precio \"{$texto}\" no existe y su código no puede tener más de 20 caracteres.";
        }

        return true; // es nuevo
    }

    // ─────────────────────────────── Helpers de descarga ───────────────────────────────

    /**
     * Escribe la hoja con encabezado coloreado. Las columnas que no existen en el modo actual se ignoran.
     *
     * @param  array  $filas  filas asociativas clave de columna => valor
     * @param  array  $columnasTexto  claves de columnas que se escriben siempre como texto (SKU, códigos)
     * @param  array  $columnasInfo  claves de columnas informativas (se pintan en gris y no se importan)
     * @param  array  $anchos  clave => ancho
     * @param  array  $formatos  clave => formato numérico (se aplica también a filas que se agreguen debajo)
     */
    protected function escribirHoja(
        Spreadsheet $libro,
        array $filas,
        array $columnasTexto,
        array $columnasInfo,
        array $anchos,
        string $color,
        array $formatos = [],
    ): Worksheet {
        $hoja = $libro->createSheet();
        $hoja->setTitle($this->hoja());

        $columnas = $this->columnas();
        $claves = array_keys($columnas);
        $hoja->fromArray(array_values($columnas), null, 'A1');
        $ultimaCol = Coordinate::stringFromColumnIndex(count($claves));
        $hoja->getStyle("A1:{$ultimaCol}1")->getFont()->setBold(true)->getColor()->setRGB('FFFFFF');
        $hoja->getStyle("A1:{$ultimaCol}1")->getFill()->setFillType(Fill::FILL_SOLID)->getStartColor()->setRGB($color);

        $letra = fn (string $clave) => Coordinate::stringFromColumnIndex(array_search($clave, $claves, true) + 1);
        $existe = fn (string $clave) => isset($columnas[$clave]);

        foreach (array_values($filas) as $i => $fila) {
            $r = $i + 2;
            $hoja->fromArray(array_map(fn ($c) => $fila[$c] ?? null, $claves), null, "A{$r}", true);
            foreach (array_filter($columnasTexto, $existe) as $clave) {
                $valor = $fila[$clave] ?? null;
                if ($valor !== null && $valor !== '') {
                    $hoja->setCellValueExplicit($letra($clave).$r, (string) $valor, DataType::TYPE_STRING);
                }
            }
        }

        $ultimaFila = max(2, count($filas) + 1);
        foreach (array_filter($columnasInfo, $existe) as $clave) {
            $hoja->getStyle($letra($clave).'2:'.$letra($clave).$ultimaFila)->getFont()->getColor()->setRGB('888888');
        }
        foreach (array_filter($formatos, $existe, ARRAY_FILTER_USE_KEY) as $clave => $formato) {
            $hoja->getStyle($letra($clave).'2:'.$letra($clave).($ultimaFila + 500))->getNumberFormat()->setFormatCode($formato);
        }
        foreach (array_filter($anchos, $existe, ARRAY_FILTER_USE_KEY) as $clave => $ancho) {
            $hoja->getColumnDimension($letra($clave))->setWidth($ancho);
        }
        $hoja->freezePane('A2');
        $hoja->setAutoFilter("A1:{$ultimaCol}{$ultimaFila}");

        return $hoja;
    }

    protected function siNo(?bool $valor): ?string
    {
        return $valor === null ? null : ($valor ? 'SI' : 'NO');
    }
}
