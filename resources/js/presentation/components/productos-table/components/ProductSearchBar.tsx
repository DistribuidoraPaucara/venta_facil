import type { Producto } from '@/domain/entities/ventas';
import { cn, formatCurrencyWith2Decimals } from '@/lib/utils';
import { AlertTriangle, ExternalLink, Pill, ScanLine, Search, SearchX, Tag, X } from 'lucide-react';
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useProductSearch } from '../hooks/useProductSearch';
import { codigosDeProveedores } from '../types';
import BarcodeScannerModal from './BarcodeScannerModal';

interface ProductSearchBarProps {
    tipo: 'compra' | 'venta';
    almacen_id?: number;
    proveedor_id?: number | null; // Compras: para mostrar el código del producto en el catálogo de ese proveedor
    cliente_id?: number | null;
    isClienteGeneral?: boolean;
    readOnly?: boolean;
    es_farmacia?: boolean;
    permitirProductosSinStock?: boolean; // ✅ NUEVO (2026-05-26): Permitir productos sin stock
    vende_sin_stock?: boolean; // Empresa con "Vender sin stock": se listan productos sin stock y sin precio
    almacenesVenta?: Array<{ id: number; nombre: string }>; // Ventas: almacenes elegibles por línea (ej. SALA y FRIO)
    onProductSelected: (producto: Producto) => void;
    onMedicamentoInfo: (producto: Producto) => void;
    /** Cantidad de cada producto ya agregada al documento (producto_id → cantidad), para marcarlo en los resultados */
    cantidadesEnDocumento?: Record<number, number>;
}

/** Texto sin tildes ni mayúsculas (igual que la búsqueda del backend) */
const normalizarTexto = (texto: string) =>
    texto
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

/** Resalta en el texto las palabras buscadas (sin distinguir tildes ni mayúsculas) */
function Resaltado({ texto, termino }: { texto: string; termino: string }) {
    const palabras = normalizarTexto(termino)
        .split(/\s+/)
        .filter((p) => p.length > 0);
    if (palabras.length === 0 || !texto) return <>{texto}</>;
    // La normalización NFD + quitar diacríticos conserva la longitud de cada carácter base, así que las
    // posiciones encontradas en el texto normalizado sirven en el original
    const base = normalizarTexto(texto);
    if (base.length !== texto.length) return <>{texto}</>;
    const marcado = new Array<boolean>(texto.length).fill(false);
    for (const palabra of palabras) {
        let desde = 0;
        let i: number;
        while ((i = base.indexOf(palabra, desde)) !== -1) {
            marcado.fill(true, i, i + palabra.length);
            desde = i + palabra.length;
        }
    }
    const partes: React.ReactNode[] = [];
    let inicio = 0;
    for (let i = 1; i <= texto.length; i++) {
        if (i === texto.length || marcado[i] !== marcado[inicio]) {
            const trozo = texto.slice(inicio, i);
            partes.push(
                marcado[inicio] ? (
                    <mark key={inicio} className="rounded-sm bg-amber-200/70 px-px text-inherit dark:bg-amber-500/30">
                        {trozo}
                    </mark>
                ) : (
                    trozo
                ),
            );
            inicio = i;
        }
    }
    return <>{partes}</>;
}

export interface ProductSearchBarHandle {
    focus: () => void;
}

const ProductSearchBar = forwardRef<ProductSearchBarHandle, ProductSearchBarProps>(
    (
        {
            tipo,
            almacen_id,
            proveedor_id,
            cliente_id,
            isClienteGeneral = false,
            readOnly = false,
            es_farmacia = false,
            permitirProductosSinStock = false,
            vende_sin_stock = false,
            almacenesVenta = [],
            onProductSelected,
            onMedicamentoInfo,
            cantidadesEnDocumento = {},
        }: ProductSearchBarProps,
        ref,
    ) => {
        const [showScannerModal, setShowScannerModal] = useState(false);
        const [scannerError, setScannerError] = useState<string | null>(null);
        const [showSuggestions, setShowSuggestions] = useState(true);
        const [loadingInyectables, setLoadingInyectables] = useState(false); // ✅ NUEVO (2026-05-08)
        const inputSearchRef = useRef<HTMLInputElement>(null); // ✅ NUEVO: Ref para el input de búsqueda
        // Fila resaltada con las flechas ↑/↓ de la lista de sugerencias (-1 = ninguna)
        const [indiceActivo, setIndiceActivo] = useState(-1);

        const {
            productSearch,
            setProductSearch,
            productosDisponibles,
            isLoading,
            terminoBuscado,
            searchError,
            setIsFocused,
            buscarProductos,
            confirmarBusqueda,
            handleScannerResult,
            handleAgregarProductoYLimpiar,
        } = useProductSearch({
            tipo,
            almacen_id,
            cliente_id,
            isClienteGeneral,
            readOnly,
            es_farmacia, // ✅ NUEVO (2026-05-08): Pasar es_farmacia para permitir productos sin stock
            permitirProductosSinStock, // ✅ NUEVO (2026-05-26): Pasar permitirProductosSinStock
            vendeSinStock: vende_sin_stock,
            almacenesVentaIds: almacenesVenta.map((a) => Number(a.id)),
            onAddProduct: onProductSelected,
        });

        // Sugerencias en ventas por almacén: suma de los almacenes de venta (el detalle, en el tooltip)
        const venderPorAlmacen = tipo === 'venta' && almacenesVenta.length > 1;
        const stockEnAlmacen = (producto: Producto, almacenId: number) => Number((producto as any).stock_por_almacen?.[almacenId] ?? 0);
        const stockSugerencia = (producto: Producto): number =>
            venderPorAlmacen && !(producto as any).es_combo
                ? almacenesVenta.reduce((total, a) => total + stockEnAlmacen(producto, Number(a.id)), 0)
                : ((producto as any).stock ?? (producto as any).stock_disponible ?? 0);

        // Color de la tabla de sugerencias según el documento: compras = violeta (costos), ventas = esmeralda (precios)
        const tono =
            tipo === 'compra'
                ? {
                      cabecera: 'bg-violet-500/10',
                      texto: 'text-violet-700 dark:text-violet-300',
                      activa: 'bg-violet-500/15 hover:bg-violet-500/15 shadow-[inset_3px_0_0_var(--color-violet-500)]',
                      hover: 'hover:bg-violet-500/5',
                      pill: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
                  }
                : {
                      cabecera: 'bg-emerald-500/10',
                      texto: 'text-emerald-700 dark:text-emerald-300',
                      activa: 'bg-emerald-500/15 hover:bg-emerald-500/15 shadow-[inset_3px_0_0_var(--color-emerald-500)]',
                      hover: 'hover:bg-emerald-500/5',
                      pill: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                  };

        // ✅ NUEVO (2026-09-10): Exponer método focus via forwardRef
        useImperativeHandle(
            ref,
            () => ({
                focus: () => {
                    inputSearchRef.current?.focus();
                },
            }),
            [],
        );

        // ✅ Reaabrir sugerencias cuando hay nuevos resultados
        useEffect(() => {
            if (productosDisponibles.length > 0 && !showSuggestions) {
                setShowSuggestions(true);
            }
        }, [productosDisponibles.length]);

        // Al volver a escribir, reabrir el panel (si se cerró con ✕) para ver el indicador y los resultados
        useEffect(() => {
            if (productSearch.trim().length >= 2) setShowSuggestions(true);
        }, [productSearch]);

        // Nueva búsqueda o nuevos resultados: ninguna fila resaltada
        useEffect(() => {
            setIndiceActivo(-1);
        }, [productSearch, productosDisponibles.length]);

        // Mantener visible la fila resaltada al navegar con las flechas
        useEffect(() => {
            if (indiceActivo >= 0) {
                document.getElementById(`sugerencia-${indiceActivo}`)?.scrollIntoView({ block: 'nearest' });
            }
        }, [indiceActivo]);

        // ✅ Logging cuando los productos disponibles cambian
        useEffect(() => {
            if (productosDisponibles.length > 0) {
                const modoDescripcion = tipo === 'compra' ? 'COMPRA (Precio Costo)' : 'VENTA (Precio Venta)';
                console.log(`📍 [ProductSearchBar] Modo ${modoDescripcion} - Mostrando ${productosDisponibles.length} productos en tabla`);
                console.log(`🔍 [ProductSearchBar] VERIFICACIÓN tipo='${tipo}' (tipo === 'compra' ? ${tipo === 'compra'} : false)`);
                console.table(
                    productosDisponibles.slice(0, 3).map((p) => ({
                        nombre: p.nombre,
                        código: p.codigo,
                        precio: p.precio_venta,
                        tipoPrecio: tipo === 'compra' ? 'Costo' : p.tipo_precio_nombre_recomendado || 'Base',
                        tipo_precio_nombre_recomendado: p.tipo_precio_nombre_recomendado,
                        stock: (p as any).stock,
                        preciosDisponibles: p.precios?.length || 0,
                    })),
                );
            }
        }, [productosDisponibles, tipo]);

        // "Sin resultados" solo cuando terminó de buscar exactamente lo que está escrito
        // (antes aparecía durante la espera del debounce, antes de haber buscado)
        const sinResultados =
            !isLoading && !searchError && productosDisponibles.length === 0 && terminoBuscado !== '' && terminoBuscado === productSearch.trim();

        // ✅ Manejadores del modal escáner
        const openScannerModal = () => {
            setScannerError(null);
            setShowScannerModal(true);
        };

        const closeScannerModal = () => {
            setShowScannerModal(false);
            setScannerError(null);
        };

        const handleScannerError = (error: string) => {
            setScannerError(error);
            console.warn('Error del escáner:', error);
        };

        const handleScan = (result: string) => {
            handleScannerResult(result);
            closeScannerModal();
        };

        /**
         * Producto elegido escribiendo: el cursor pasa a la cantidad de su línea (con el valor seleccionado, así se
         * escribe encima) y Enter vuelve al buscador. La línea aparece después de que el padre actualiza la lista,
         * así que se espera hasta 1 s; si no tiene cantidad editable (ej. servicio), el cursor queda en el buscador.
         */
        const enfocarCantidadDe = (productoId: number) => {
            let intentos = 0;
            const intentar = () => {
                const campos = document.querySelectorAll<HTMLInputElement>(
                    `[data-detalles-tabla] tr[data-producto-id="${productoId}"] input[data-campo="cantidad"]:not([disabled])`,
                );
                const campo = campos[campos.length - 1];
                if (campo) {
                    campo.scrollIntoView({ block: 'nearest' });
                    campo.focus();
                    campo.select();
                } else if (++intentos < 20) {
                    setTimeout(intentar, 50);
                }
            };
            setTimeout(intentar, 0);
        };

        // Producto elegido de la lista (clic o ↑↓ + Enter)
        const handleSelectProducto = (producto: Producto) => {
            handleAgregarProductoYLimpiar(producto);
            setShowSuggestions(false);
            inputSearchRef.current?.focus();
            if (!readOnly) enfocarCantidadDe(Number(producto.id));
        };

        // ✅ NUEVO (2026-05-08): Cargar productos inyectables directamente
        const handleCargarInyectables = async () => {
            setLoadingInyectables(true);
            try {
                const params = new URLSearchParams({
                    q: 'INYECTABLE',
                    tipo: tipo,
                    limite: '50',
                });

                if (almacen_id) params.append('almacen_id', almacen_id.toString());

                const response = await fetch(`/api/app/productos/buscar?${params.toString()}`);
                if (!response.ok) throw new Error('Error al cargar inyectables');

                const data = await response.json();
                const productos = data.data || [];

                if (productos.length === 0) {
                    alert('No se encontraron productos con SKU INYECTABLE');
                    return;
                }

                // console.log(`💊 [ProductSearchBar] Cargando ${productos.length} productos inyectables`);
                productos.forEach((producto: Producto) => {
                    handleAgregarProductoYLimpiar(producto);
                });
            } catch (error) {
                console.error('Error cargando inyectables:', error);
                alert('Error al cargar los productos inyectables');
            } finally {
                setLoadingInyectables(false);
            }
        };

        return (
            <>
                {/* Buscador de productos */}
                <div className="sticky top-0 z-20 mb-2 bg-card pb-1">
                    <div className="flex gap-1.5">
                        <div className="relative flex-1">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                id="product-search-input"
                                ref={inputSearchRef}
                                type="text"
                                value={productSearch}
                                onChange={(e) => setProductSearch(e.target.value)}
                                onKeyDown={(e) => {
                                    // Tab (sin Shift) salta directo al primer campo de la tabla de detalles, sin pasar por el botón de búsqueda
                                    if (e.key === 'Tab' && !e.shiftKey) {
                                        const primerCampo = document.querySelector<HTMLElement>(
                                            '[data-detalles-tabla] input:not([disabled]), [data-detalles-tabla] select:not([disabled]), [data-detalles-tabla] button:not([disabled]):not([tabindex="-1"])',
                                        );
                                        if (primerCampo) {
                                            e.preventDefault();
                                            primerCampo.focus();
                                            return;
                                        }
                                    }
                                    // Esc: cierra los resultados; con el panel cerrado, borra lo escrito
                                    if (e.key === 'Escape') {
                                        e.preventDefault();
                                        if (showSuggestions && productSearch.trim()) setShowSuggestions(false);
                                        else setProductSearch('');
                                        return;
                                    }
                                    const hayLista = showSuggestions && productosDisponibles.length > 0;
                                    // ↑ sin resultados abiertos: a la cantidad de la última línea (corregir lo recién agregado)
                                    if (!hayLista && e.key === 'ArrowUp') {
                                        const cantidades = document.querySelectorAll<HTMLInputElement>(
                                            '[data-detalles-tabla] input[data-campo="cantidad"]:not([disabled])',
                                        );
                                        const ultima = cantidades[cantidades.length - 1];
                                        if (ultima) {
                                            e.preventDefault();
                                            ultima.focus();
                                            ultima.select();
                                            return;
                                        }
                                    }
                                    if (hayLista && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                                        e.preventDefault();
                                        const total = productosDisponibles.length;
                                        setIndiceActivo((prev) => (e.key === 'ArrowDown' ? (prev + 1) % total : prev <= 0 ? total - 1 : prev - 1));
                                        return;
                                    }
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        // Fila elegida con las flechas → se agrega esa; si no, código exacto (o ID) o lista de resultados
                                        if (hayLista && indiceActivo >= 0 && indiceActivo < productosDisponibles.length) {
                                            handleSelectProducto(productosDisponibles[indiceActivo]);
                                            return;
                                        }
                                        // Escáner (código exacto): el cursor sigue en el buscador para el siguiente escaneo.
                                        // Escrito a mano (un solo resultado): el cursor va a la cantidad
                                        confirmarBusqueda().then((agregado) => {
                                            if (agregado && !agregado.porCodigo) enfocarCantidadDe(Number(agregado.producto.id));
                                        });
                                    }
                                }}
                                onFocus={() => setIsFocused(true)}
                                onBlur={() => setIsFocused(false)}
                                autoComplete="off"
                                disabled={readOnly}
                                aria-label="Buscar productos"
                                className="h-9 w-full rounded-md border border-input bg-transparent pr-8 pl-8 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm! dark:bg-input/30"
                                placeholder={
                                    readOnly ? 'No se pueden agregar productos' : 'Buscar por nombre, código de barras, SKU o ID · Enter agrega · F2'
                                }
                            />
                            {/* Indicador de búsqueda dentro del campo (se ve aunque el panel de sugerencias esté cerrado) */}
                            {isLoading && (
                                <span
                                    className="absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
                                    role="status"
                                    aria-label="Buscando productos"
                                    title="Buscando productos…"
                                />
                            )}
                        </div>
                        <button
                            type="button"
                            disabled={readOnly || isLoading}
                            onClick={() => buscarProductos()}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-transparent text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                            title="Buscar producto"
                            aria-label="Buscar producto"
                        >
                            <Search className={cn('h-4 w-4', isLoading && 'animate-pulse')} />
                        </button>
                        <button
                            type="button"
                            disabled={readOnly}
                            onClick={openScannerModal}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-transparent text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 sm:hidden dark:bg-input/30"
                            title="Escanear código de barras"
                            aria-label="Escanear código de barras"
                        >
                            <ScanLine className="h-4 w-4" />
                        </button>

                        {/* ✅ NUEVO (2026-05-08): Botón para cargar inyectables (solo en farmacias) */}
                        {es_farmacia && (
                            <button
                                type="button"
                                disabled={readOnly || loadingInyectables}
                                onClick={handleCargarInyectables}
                                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-transparent text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                                title="Cargar todos los productos inyectables"
                                aria-label="Cargar todos los productos inyectables"
                            >
                                <Pill className="h-4 w-4" />
                            </button>
                        )}
                    </div>

                    {/* ✅ Mostrar resultados solo si hay búsqueda realizada */}
                    {showSuggestions && (isLoading || productosDisponibles.length > 0 || searchError || sinResultados) && (
                        // Flota sobre la tabla (no la empuja hacia abajo)
                        <div className="absolute inset-x-0 top-full z-40 max-h-[60vh] overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-lg">
                            {/* ✅ ESTADO: Cargando (arriba; si había resultados quedan visibles, atenuados) */}
                            {isLoading && (
                                <div className="flex items-center justify-center gap-2 border-b px-2.5 py-2 text-xs text-muted-foreground">
                                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
                                    {productSearch.trim() ? `Buscando “${productSearch.trim()}”…` : 'Buscando…'}
                                </div>
                            )}

                            {/* ✅ ESTADO: Error */}
                            {searchError && !isLoading && (
                                <div className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs text-red-600 dark:text-red-400">
                                    <AlertTriangle className="h-3.5 w-3.5" /> {searchError}
                                </div>
                            )}

                            {/* ✅ ESTADO: Resultados encontrados - TABLA MODERNA */}
                            {productosDisponibles.length > 0 && (
                                <>
                                    <table className={`w-full border-collapse transition-opacity ${isLoading ? 'opacity-50' : ''}`}>
                                        {/* ✅ ENCABEZADO: Tabla (fijo al hacer scroll) */}
                                        <thead className="sticky top-0 z-10 bg-popover">
                                            <tr className={cn('border-b', tono.cabecera)}>
                                                <th colSpan={8} className="px-3 py-1.5 text-left">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs">
                                                            <span className={cn('font-mono font-semibold tabular-nums', tono.texto)}>
                                                                {productosDisponibles.length}
                                                            </span>{' '}
                                                            {productosDisponibles.length === 1 ? 'resultado' : 'resultados'}
                                                            <span className="ml-2 font-normal text-muted-foreground">
                                                                Clic o ↑↓ + Enter para agregar · Esc cierra
                                                            </span>
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowSuggestions(false)}
                                                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                                                            title="Cerrar resultados"
                                                            aria-label="Cerrar resultados"
                                                        >
                                                            <X className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                </th>
                                            </tr>
                                            <tr className="border-b">
                                                <th className="h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    ID
                                                </th>
                                                <th className="h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    Producto
                                                </th>
                                                <th className="h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    SKU / Código
                                                </th>
                                                <th className="h-8 px-3 text-left text-right text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    {tipo === 'compra' ? 'Costo' : 'Precio'}
                                                </th>
                                                <th className="h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    {tipo === 'compra' ? 'Tipo' : 'Tipo precio'}
                                                </th>
                                                <th className="h-8 px-3 text-left text-right text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    Stock
                                                </th>
                                                <th className="h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    Unidad
                                                </th>
                                                <th className="h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase">
                                                    Marca
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {productosDisponibles.map((producto, index) => (
                                                <tr
                                                    key={producto.id}
                                                    id={`sugerencia-${index}`}
                                                    aria-selected={index === indiceActivo}
                                                    onClick={() => handleSelectProducto(producto)}
                                                    className={cn(
                                                        'cursor-pointer border-b text-xs transition-colors last:border-b-0',
                                                        tono.hover,
                                                        index === indiceActivo && tono.activa,
                                                    )}
                                                >
                                                    <td className="px-3 py-1.5 align-top whitespace-nowrap">
                                                        {/* Abre la edición en otra pestaña (no se pierde la venta) y no agrega el producto */}
                                                        <a
                                                            href={`/productos/${producto.id}/edit`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title="Editar producto en otra pestaña"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                                                        >
                                                            #{producto.id}
                                                            <ExternalLink className="h-3 w-3" />
                                                        </a>
                                                    </td>
                                                    <td className="px-3 py-1.5 align-top text-sm font-medium">
                                                        <Resaltado texto={producto.nombre} termino={productSearch} />
                                                        {(cantidadesEnDocumento[producto.id] ?? 0) > 0 && (
                                                            <span
                                                                className="ml-2 inline-flex items-center rounded border border-blue-500/30 bg-blue-500/10 px-1.5 text-[10px] font-semibold text-blue-700 uppercase dark:text-blue-300"
                                                                title="Este producto ya está en la lista"
                                                            >
                                                                Ya agregado · {cantidadesEnDocumento[producto.id]}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 align-top text-muted-foreground">
                                                        <div className="font-mono text-[11px]">
                                                            <Resaltado texto={String(producto.codigo ?? '')} termino={productSearch} />
                                                        </div>
                                                        {(() => {
                                                            // Códigos de barra activos (codigos_barra), el principal primero. Si lo buscado
                                                            // coincide con otro código, se muestra ese, para ver por qué apareció el producto.
                                                            const codigos: string[] = producto.codigos_barras ?? [];
                                                            if (codigos.length === 0) {
                                                                return (
                                                                    <div className="text-[11px] text-muted-foreground/70">Sin código de barras</div>
                                                                );
                                                            }
                                                            const termino = productSearch.trim().toLowerCase();
                                                            const mostrado =
                                                                (termino && codigos.find((c) => c.toLowerCase().includes(termino))) || codigos[0];
                                                            const otros = codigos.filter((c) => c !== mostrado);
                                                            return (
                                                                <div className="flex items-center gap-1 font-mono text-[11px]">
                                                                    <span title="Código de barras" className="inline-flex items-center gap-1">
                                                                        <ScanLine className="h-3 w-3" /> {mostrado}
                                                                    </span>
                                                                    {otros.length > 0 && (
                                                                        <span
                                                                            title={`Otros códigos de barras:\n${otros.join('\n')}`}
                                                                            className="cursor-help rounded border bg-muted/50 px-1 font-sans text-muted-foreground"
                                                                        >
                                                                            +{otros.length}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            );
                                                        })()}
                                                        {tipo === 'compra' &&
                                                            codigosDeProveedores(producto, proveedor_id).map((cod) => (
                                                                <div
                                                                    key={`${cod.proveedor}-${cod.codigo}`}
                                                                    className={cn(
                                                                        'flex items-center gap-1 text-[11px]',
                                                                        cod.esDelProveedor ? cn('font-medium', tono.texto) : 'text-muted-foreground',
                                                                    )}
                                                                    title={
                                                                        cod.esDelProveedor
                                                                            ? 'Código en el catálogo del proveedor de la compra'
                                                                            : 'Código en el catálogo de otro proveedor'
                                                                    }
                                                                >
                                                                    <Tag className="h-3 w-3" />{' '}
                                                                    <span className="font-mono font-semibold">{cod.codigo}</span>
                                                                    <span className="opacity-80">· {cod.proveedor}</span>
                                                                </div>
                                                            ))}
                                                    </td>
                                                    <td
                                                        className={cn(
                                                            'px-3 py-1.5 text-right align-top font-mono text-sm font-semibold tabular-nums',
                                                            Number(producto.precio_venta) > 0 ? tono.texto : 'font-normal text-muted-foreground/70',
                                                        )}
                                                        title={
                                                            Number(producto.precio_venta) > 0
                                                                ? undefined
                                                                : tipo === 'compra'
                                                                  ? 'Sin costo registrado'
                                                                  : 'Sin precio registrado'
                                                        }
                                                    >
                                                        {formatCurrencyWith2Decimals(producto.precio_venta || 0)}
                                                    </td>
                                                    <td className="px-3 py-1.5 align-top">
                                                        {(() => {
                                                            const esCompra = tipo === 'compra';
                                                            const tieneRecomendado = !!producto.tipo_precio_nombre_recomendado;

                                                            // console.log(`🏷️ [ProductSearchBar-Badge] ${producto.nombre} | tipo='${tipo}' esCompra=${esCompra} tieneRecomendado=${tieneRecomendado} valor='${producto.tipo_precio_nombre_recomendado}'`);

                                                            if (esCompra) {
                                                                return (
                                                                    <span
                                                                        className={cn(
                                                                            'inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium',
                                                                            tono.pill,
                                                                        )}
                                                                    >
                                                                        Costo
                                                                    </span>
                                                                );
                                                            } else if (tieneRecomendado) {
                                                                return (
                                                                    <span
                                                                        className={cn(
                                                                            'inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium',
                                                                            tono.pill,
                                                                        )}
                                                                    >
                                                                        {producto.tipo_precio_nombre_recomendado}
                                                                    </span>
                                                                );
                                                            } else {
                                                                return <span className="text-[11px] text-muted-foreground">Base</span>;
                                                            }
                                                        })()}
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right align-top">
                                                        <span
                                                            className={cn(
                                                                'inline-flex min-w-8 justify-center rounded px-1.5 py-0.5 font-mono font-semibold tabular-nums',
                                                                stockSugerencia(producto) <= 0
                                                                    ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                                                                    : stockSugerencia(producto) <= 5
                                                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                                                                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
                                                            )}
                                                            title={
                                                                venderPorAlmacen && !(producto as any).es_combo
                                                                    ? almacenesVenta
                                                                          .map((a) => `${a.nombre}: ${stockEnAlmacen(producto, Number(a.id))}`)
                                                                          .join(' · ')
                                                                    : undefined
                                                            }
                                                        >
                                                            {stockSugerencia(producto)}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-1.5 align-top text-muted-foreground">
                                                        {producto.unidad ? (
                                                            <span className="inline-block rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                                                                {producto.unidad.nombre}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground/60">—</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 align-top text-muted-foreground">
                                                        {producto.marca ? (
                                                            <span>{producto.marca.nombre}</span>
                                                        ) : (
                                                            <span className="text-muted-foreground/60">—</span>
                                                        )}
                                                    </td>
                                                    {/* <td className="px-3 py-3 text-xs">
                                                    {producto.categoria ? (
                                                        <span className="inline-block bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-2.5 py-1 rounded-full font-medium">
                                                            {producto.categoria.nombre}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground/60">—</span>
                                                    )}
                                                </td> */}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>

                                    {/* ✅ Botón para mostrar info de medicamentos (solo para farmacias) */}
                                    {es_farmacia && productosDisponibles.some((p) => p.principio_activo || p.uso_de_medicacion) && (
                                        <div className="flex flex-wrap gap-1.5 border-t bg-muted/30 px-3 py-2">
                                            {productosDisponibles
                                                .filter((p) => p.principio_activo || p.uso_de_medicacion)
                                                .map((producto) => (
                                                    <button
                                                        key={`med-${producto.id}`}
                                                        type="button"
                                                        onClick={() => onMedicamentoInfo(producto)}
                                                        className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs font-medium hover:bg-accent"
                                                    >
                                                        <Pill className="h-3 w-3" /> {producto.nombre}
                                                    </button>
                                                ))}
                                        </div>
                                    )}
                                </>
                            )}

                            {/* ✅ ESTADO: Sin resultados */}
                            {sinResultados && (
                                <div className="flex items-center justify-center gap-2 px-4 py-4 text-sm text-muted-foreground">
                                    <SearchX className="h-4 w-4" /> No se encontraron productos para “{terminoBuscado}”
                                    {tipo === 'venta' && !permitirProductosSinStock && (
                                        <span className="text-xs">· solo aparecen los que tienen stock y precio de venta</span>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Modal del escáner */}
                <BarcodeScannerModal
                    isOpen={showScannerModal}
                    onClose={closeScannerModal}
                    onScan={handleScan}
                    onError={handleScannerError}
                    error={scannerError}
                />
            </>
        );
    },
);

ProductSearchBar.displayName = 'ProductSearchBar';

export default ProductSearchBar;
