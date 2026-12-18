<?php

namespace App\Services\Producto\Relaciones;

use App\Models\Producto;
use App\Models\TipoPrecio;
use App\Models\UnidadMedida;
use Illuminate\Support\Collection;

/**
 * Lo que las hojas de relaciones (Precios, Códigos de barra, Conversiones, Combos) necesitan saber
 * del resto de la planilla al validar: qué productos existen, cuáles crea la hoja Productos en esta
 * misma carga y qué unidades / tipos de precio habrá disponibles después de aplicar los catálogos.
 *
 * Los productos se indexan por su "clave": el SKU en mayúsculas o, en modo por nombre, el nombre normalizado.
 */
class ContextoPlanilla
{
    /**
     * @param  Collection<string, Producto>  $existentes  Productos de la empresa indexados por SKU (mayúsculas)
     * @param  array<string, array>  $archivo  Filas válidas de la hoja Productos indexadas por SKU
     *                                         (solo las que tienen SKU): ['accion', 'nombre', 'activo']
     * @param  Collection<int, UnidadMedida>  $unidades  Unidades propias o compartidas
     * @param  array<string, true>  $unidadesFuturas  Unidades (nombre/código normalizado) que crea la carga
     * @param  Collection<int, TipoPrecio>  $tiposPrecio  Tipos de precio propios o compartidos
     * @param  array<int, string>  $tiposFuturos  Códigos de tipos de precio que crea la carga (COSTO/VENTA)
     * @param  array<string, true>  $ambiguos  Claves (nombres) que corresponden a más de un producto de la empresa
     */
    public function __construct(
        public readonly int $empresaId,
        public readonly Collection $existentes,
        public readonly array $archivo,
        public readonly Collection $unidades,
        public readonly array $unidadesFuturas,
        public readonly Collection $tiposPrecio,
        public readonly array $tiposFuturos,
        private readonly \Closure $normalizar,
        public readonly array $ambiguos = [],
    ) {}

    /** Hay varios productos con ese nombre: no se puede usar como referencia. */
    public function ambiguo(string $clave): bool
    {
        return isset($this->ambiguos[$clave]);
    }

    /** El producto (por su clave) existe en la empresa o lo crea la hoja Productos. */
    public function existeSku(string $sku): bool
    {
        return $this->existentes->has($sku) || isset($this->archivo[$sku]);
    }

    public function producto(string $sku): ?Producto
    {
        return $this->existentes->get($sku);
    }

    public function nombre(?string $sku): ?string
    {
        if ($sku === null) {
            return null;
        }

        return $this->archivo[$sku]['nombre'] ?? $this->existentes->get($sku)?->nombre;
    }

    /** Estado "activo" que tendrá el producto después de la carga. */
    public function activoFinal(string $sku): bool
    {
        $activo = $this->archivo[$sku]['activo'] ?? null;
        if ($activo !== null) {
            return (bool) $activo;
        }

        return (bool) ($this->existentes->get($sku)?->activo ?? true);
    }

    public function buscarUnidad(string $texto): ?UnidadMedida
    {
        $buscado = ($this->normalizar)($texto);

        return $this->unidades->first(fn ($u) => ($this->normalizar)($u->codigo) === $buscado
            || ($this->normalizar)($u->nombre) === $buscado);
    }

    /** La unidad existe o la crea esta misma carga (hoja Unidades o columna Unidad de Productos). */
    public function unidadConocida(string $texto): bool
    {
        return $this->buscarUnidad($texto) !== null || isset($this->unidadesFuturas[($this->normalizar)($texto)]);
    }

    public function buscarTipoPrecio(string $texto): ?TipoPrecio
    {
        $buscado = ($this->normalizar)($texto);

        return $this->tiposPrecio->first(fn ($t) => ($this->normalizar)($t->codigo) === $buscado
            || ($this->normalizar)($t->nombre) === $buscado);
    }

    public function tipoPrecioConocido(string $texto): bool
    {
        return $this->buscarTipoPrecio($texto) !== null
            || in_array(strtoupper(trim($texto)), $this->tiposFuturos, true);
    }
}
