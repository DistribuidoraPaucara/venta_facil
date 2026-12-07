/**
 * Filtros del listado de compras: búsqueda rápida + filtros avanzados plegables + chips de filtros activos.
 * Estilo Enterprise Minimal + Bento + Data-Dense (inputs h-8, labels xs; ver components/bento/bento-ui).
 */
import { useState } from 'react';
import { Field } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import SearchSelect from '@/presentation/components/ui/search-select';
import { Filter, Loader2, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';

// Importar tipos del domain
import type {
    FiltrosCompras,
    DatosParaFiltrosCompras
} from '@/domain/entities/compras';

// Importar service
import comprasService from '@/infrastructure/services/compras.service';

interface Props {
    filtros?: FiltrosCompras;
    datosParaFiltros?: DatosParaFiltrosCompras;
    className?: string;
}

const inputDenso =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';

export default function FiltrosCompras({ filtros, datosParaFiltros, className }: Props) {
    // Valores por defecto para evitar errores de undefined
    const filtrosSeguras = filtros || {};
    const datosSeguras = datosParaFiltros || {
        proveedores: [],
        estados: [],
        monedas: [],
        tipos_pago: []
    };

    const [mostrarFiltrosAvanzados, setMostrarFiltrosAvanzados] = useState(
        Boolean(
            filtrosSeguras.proveedor_id ||
            filtrosSeguras.estado_documento_id ||
            filtrosSeguras.moneda_id ||
            filtrosSeguras.tipo_pago_id ||
            filtrosSeguras.fecha_desde ||
            filtrosSeguras.fecha_hasta ||
            filtrosSeguras.almacen_id ||
            filtrosSeguras.producto ||
            filtrosSeguras.sin_proveedor
        )
    );

    const [valoresLocales, setValoresLocales] = useState<FiltrosCompras>({
        q: filtrosSeguras.q || '',
        id: filtrosSeguras.id || '',
        proveedor_id: filtrosSeguras.proveedor_id || '',
        estado_documento_id: filtrosSeguras.estado_documento_id || '',
        moneda_id: filtrosSeguras.moneda_id || '',
        tipo_pago_id: filtrosSeguras.tipo_pago_id || '',
        fecha_desde: filtrosSeguras.fecha_desde || '',
        fecha_hasta: filtrosSeguras.fecha_hasta || '',
        almacen_id: filtrosSeguras.almacen_id || '',
        producto: filtrosSeguras.producto || '',
        sin_proveedor: filtrosSeguras.sin_proveedor ? '1' : '',
        per_page: filtrosSeguras.per_page || '', // se conserva al aplicar filtros (el selector está bajo la tabla)
        sort_by: filtrosSeguras.sort_by || 'created_at',
        sort_dir: filtrosSeguras.sort_dir || 'desc',
    });

    // Estado local para el input de búsqueda combinada
    const [busquedaCombinada, setBusquedaCombinada] = useState<string>(
        filtrosSeguras.q || filtrosSeguras.id || ''
    );

    const aplicarFiltros = () => {
        // El orden se elige en los encabezados de la tabla: se toma el actual de la URL (props), no la copia local
        const filtrosLimpios = Object.fromEntries(
            Object.entries({
                ...valoresLocales,
                sort_by: filtrosSeguras.sort_by || 'created_at',
                sort_dir: filtrosSeguras.sort_dir || 'desc',
            }).filter(([, value]) => value !== '' && value != null)
        );

        comprasService.search(filtrosLimpios as FiltrosCompras);
    };

    const limpiarFiltros = () => {
        setValoresLocales({
            q: '',
            id: '',
            proveedor_id: '',
            estado_documento_id: '',
            moneda_id: '',
            tipo_pago_id: '',
            fecha_desde: '',
            fecha_hasta: '',
            almacen_id: '',
            producto: '',
            sin_proveedor: '',
            sort_by: 'created_at',
            sort_dir: 'desc',
        });

        setBusquedaCombinada('');
        comprasService.clearFilters();
    };

    const busquedaRapida = (e: React.FormEvent) => {
        e.preventDefault();

        // Detectar si la búsqueda es por ID (solo números) o búsqueda general (texto)
        const filtrosParaBusqueda: FiltrosCompras = {
            ...Object.fromEntries(
                Object.entries(valoresLocales).filter(([key, value]) =>
                    key !== 'q' && key !== 'id' && value !== '' && value != null
                )
            ),
            // Orden actual de la tabla (encabezados), no la copia local
            sort_by: filtrosSeguras.sort_by || 'created_at',
            sort_dir: filtrosSeguras.sort_dir || 'desc',
        };

        if (busquedaCombinada) {
            if (/^\d+$/.test(busquedaCombinada)) {
                // Solo números: buscar por ID
                filtrosParaBusqueda.id = Number(busquedaCombinada);
            } else {
                // Contiene letras: búsqueda general
                filtrosParaBusqueda.q = busquedaCombinada;
            }
        }

        comprasService.search(filtrosParaBusqueda);
    };

    // per_page no es un filtro: no debe mostrar "Limpiar" por sí solo
    const hayFiltrosActivos = Object.entries(filtrosSeguras).some(([clave, value]) =>
        clave !== 'per_page' && value !== '' && value != null && value !== 'created_at' && value !== 'desc'
    );

    const opcionesProveedores = datosSeguras.proveedores.map(p => ({
        value: p.id,
        label: p.nombre
    }));

    const opcionesEstados = datosSeguras.estados.map(e => ({
        value: e.id,
        label: e.nombre
    }));

    const opcionesTiposPago = datosSeguras.tipos_pago.map(t => ({
        value: t.id,
        label: `${t.nombre} (${t.codigo})`
    }));

    const opcionesAlmacenes = (datosSeguras.almacenes ?? []).map(a => ({
        value: a.id,
        label: a.nombre
    }));

    // 'AAAA-MM-DD' en hora local (new Date() lo toma como UTC y mostraba el día anterior)
    const fechaCorta = (valor: string) => {
        const [anio, mes, dia] = valor.slice(0, 10).split('-').map(Number);
        return new Date(anio, mes - 1, dia).toLocaleDateString('es-ES');
    };

    // Filtros activos como chips neutros (etiqueta tenue + valor)
    const chips = [
        filtrosSeguras.id && { k: 'ID', v: String(filtrosSeguras.id) },
        filtrosSeguras.q && { k: 'Búsqueda', v: filtrosSeguras.q },
        filtrosSeguras.proveedor_id && {
            k: 'Proveedor',
            v: datosSeguras.proveedores.find(p => p.id === Number(filtrosSeguras.proveedor_id))?.nombre || 'Desconocido',
        },
        filtrosSeguras.estado_documento_id && {
            k: 'Estado',
            v: datosSeguras.estados.find(e => e.id === Number(filtrosSeguras.estado_documento_id))?.nombre || 'Desconocido',
        },
        filtrosSeguras.tipo_pago_id && {
            k: 'Pago',
            v: datosSeguras.tipos_pago.find(t => t.id === Number(filtrosSeguras.tipo_pago_id))?.nombre || 'Desconocido',
        },
        filtrosSeguras.almacen_id && {
            k: 'Almacén',
            v: datosSeguras.almacenes?.find(a => a.id === Number(filtrosSeguras.almacen_id))?.nombre || 'Desconocido',
        },
        filtrosSeguras.fecha_desde && { k: 'Desde', v: fechaCorta(filtrosSeguras.fecha_desde) },
        filtrosSeguras.fecha_hasta && { k: 'Hasta', v: fechaCorta(filtrosSeguras.fecha_hasta) },
        filtrosSeguras.producto && { k: 'Producto', v: filtrosSeguras.producto },
        filtrosSeguras.sin_proveedor && { k: 'Solo', v: 'sin proveedor' },
    ].filter(Boolean) as { k: string; v: string }[];

    // Validar que los filtros existan
    if (!filtros) {
        return (
            <div className="flex items-center justify-center gap-2 rounded-lg border bg-card p-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando filtros…
            </div>
        );
    }

    return (
        <div className={cn('space-y-2 rounded-lg border bg-card p-2.5 shadow-xs', className)}>
            {/* Búsqueda rápida */}
            <form onSubmit={busquedaRapida} className="flex flex-wrap gap-2">
                <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                        type="search"
                        placeholder="Buscar por ID, número, factura o proveedor · Enter busca"
                        title="Escribe un número para buscar por ID, o texto para búsqueda general"
                        aria-label="Buscar compras"
                        value={busquedaCombinada}
                        onChange={e => setBusquedaCombinada(e.target.value)}
                        className={cn(inputDenso, 'pl-8')}
                    />
                </div>
                <Button type="submit" variant="outline" size="sm" className="h-8 w-8 p-0" title="Buscar" aria-label="Buscar">
                    <Search className="h-3.5 w-3.5" />
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMostrarFiltrosAvanzados(!mostrarFiltrosAvanzados)}
                    aria-expanded={mostrarFiltrosAvanzados}
                    className={cn('h-8 gap-1.5', mostrarFiltrosAvanzados && 'border-blue-500/40 bg-blue-500/10 text-blue-700 hover:bg-blue-500/15 dark:text-blue-300')}
                >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filtros
                    {chips.length > 0 && (
                        <span className="rounded bg-blue-600 px-1 font-mono text-[10px] leading-4 text-white">{chips.length}</span>
                    )}
                </Button>
                {hayFiltrosActivos && (
                    <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5" onClick={limpiarFiltros}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Limpiar
                    </Button>
                )}
            </form>

            {/* Filtros avanzados */}
            {mostrarFiltrosAvanzados && (
                <div className="space-y-3 border-t pt-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <Field label="Proveedor" htmlFor="proveedor_id">
                            <SearchSelect
                                id="proveedor_id"
                                placeholder="Todos los proveedores"
                                value={valoresLocales.proveedor_id || ''}
                                options={opcionesProveedores}
                                onChange={value => setValoresLocales(prev => ({ ...prev, proveedor_id: String(value) }))}
                                allowClear
                                size="sm"
                                emptyText="No hay proveedores disponibles"
                            />
                        </Field>

                        <Field label="Estado" htmlFor="estado_documento_id">
                            <SearchSelect
                                id="estado_documento_id"
                                placeholder="Todos los estados"
                                value={valoresLocales.estado_documento_id || ''}
                                options={opcionesEstados}
                                onChange={value => setValoresLocales(prev => ({ ...prev, estado_documento_id: String(value) }))}
                                allowClear
                                size="sm"
                                emptyText="No hay estados disponibles"
                            />
                        </Field>

                        <Field label="Tipo de pago" htmlFor="tipo_pago_id">
                            <SearchSelect
                                id="tipo_pago_id"
                                placeholder="Todos los tipos"
                                value={valoresLocales.tipo_pago_id || ''}
                                options={opcionesTiposPago}
                                onChange={value => setValoresLocales(prev => ({ ...prev, tipo_pago_id: String(value) }))}
                                allowClear
                                size="sm"
                                emptyText="No hay tipos de pago disponibles"
                            />
                        </Field>

                        <Field label="Almacén" htmlFor="almacen_id">
                            <SearchSelect
                                id="almacen_id"
                                placeholder="Todos los almacenes"
                                value={valoresLocales.almacen_id || ''}
                                options={opcionesAlmacenes}
                                onChange={value => setValoresLocales(prev => ({ ...prev, almacen_id: String(value) }))}
                                allowClear
                                size="sm"
                                emptyText="No hay almacenes disponibles"
                            />
                        </Field>

                        {/* Compras que incluyen un producto */}
                        <Field label="Producto" htmlFor="producto" className="sm:col-span-2">
                            <input
                                id="producto"
                                type="text"
                                placeholder="Nombre, SKU, código de barras o ID"
                                value={valoresLocales.producto || ''}
                                onChange={e => setValoresLocales(prev => ({ ...prev, producto: e.target.value }))}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        aplicarFiltros();
                                    }
                                }}
                                className={inputDenso}
                            />
                        </Field>

                        {/* Rango de fechas de compra */}
                        <Field label="Fecha desde" htmlFor="fecha_desde">
                            <input
                                id="fecha_desde"
                                type="date"
                                value={valoresLocales.fecha_desde}
                                onChange={e => setValoresLocales(prev => ({ ...prev, fecha_desde: e.target.value }))}
                                className={inputDenso}
                            />
                        </Field>

                        <Field label="Fecha hasta" htmlFor="fecha_hasta">
                            <input
                                id="fecha_hasta"
                                type="date"
                                value={valoresLocales.fecha_hasta}
                                onChange={e => setValoresLocales(prev => ({ ...prev, fecha_hasta: e.target.value }))}
                                className={inputDenso}
                            />
                        </Field>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                        {/* Borradores todavía sin proveedor */}
                        <label htmlFor="sin_proveedor" className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                                id="sin_proveedor"
                                checked={Boolean(valoresLocales.sin_proveedor)}
                                onCheckedChange={v => setValoresLocales(prev => ({ ...prev, sin_proveedor: v === true ? '1' : '' }))}
                            />
                            Solo compras sin proveedor
                        </label>
                        <div className="flex gap-2">
                            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => setMostrarFiltrosAvanzados(false)}>
                                <X className="h-3.5 w-3.5" />
                                Cerrar
                            </Button>
                            <Button type="button" size="sm" className="h-8 gap-1.5" onClick={aplicarFiltros}>
                                <Filter className="h-3.5 w-3.5" />
                                Aplicar filtros
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Filtros activos */}
            {hayFiltrosActivos && chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t pt-2">
                    <span className="text-[11px] text-muted-foreground">Filtrando por</span>
                    {chips.map(c => (
                        <span key={c.k} className="inline-flex max-w-64 items-center gap-1 truncate rounded-md border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[11px]">
                            <span className="text-blue-700/80 dark:text-blue-300/80">{c.k}:</span>
                            <span className="truncate font-medium text-blue-800 dark:text-blue-200">{c.v}</span>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}
