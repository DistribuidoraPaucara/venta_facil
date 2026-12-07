/**
 * Filtros del listado de ventas: búsqueda unificada, rango Hoy/Todas, filtros avanzados plegables y chips de filtros activos.
 * Los cambios se aplican con "Buscar" (o Enter); Hoy/Todas y quitar un chip se aplican al instante.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import type { DatosParaFiltrosVentas, FiltrosVentas } from '@/domain/entities/ventas';
import { cn } from '@/lib/utils';
import { Field } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Calendar, CalendarDays, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState } from 'react';

const inputDenso =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';

interface FiltrosVentasProps {
    filtros: FiltrosVentas;
    datosParaFiltros?: DatosParaFiltrosVentas;
    onFiltrosChange?: (filtros: FiltrosVentas) => void;
}

export default function FiltrosVentasComponent({ filtros: filtrosIniciales, datosParaFiltros, onFiltrosChange }: FiltrosVentasProps) {
    const [filtros, setFiltros] = useState<FiltrosVentas>(filtrosIniciales);
    const [mostrarFiltrosAvanzados, setMostrarFiltrosAvanzados] = useState(false);

    // Valores por defecto para datosParaFiltros
    const datosSeguros = {
        clientes: datosParaFiltros?.clientes || [],
        estados_documento: datosParaFiltros?.estados_documento || [],
        monedas: datosParaFiltros?.monedas || [],
        usuarios: datosParaFiltros?.usuarios || [],
        tipos_pago: datosParaFiltros?.tipos_pago || [], // ✅ NUEVO: Tipos de pago
        preventistas: datosParaFiltros?.preventistas || [], // ✅ NUEVO (2026-03-01): Preventistas
    };

    // Detectar si hay filtros activos
    const hayFiltrosActivos = Object.values(filtros).some((value) => value !== undefined && value !== null && value !== '');

    // Sincronizar con los filtros aplicados (p. ej. al ordenar desde la tabla, el orden cambia por URL)
    useEffect(() => {
        setFiltros(filtrosIniciales);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [JSON.stringify(filtrosIniciales)]);

    // Cambios pendientes: el estado local difiere de lo aplicado en la última búsqueda
    const normalizarFiltros = (f: FiltrosVentas) =>
        JSON.stringify(
            Object.entries(f)
                .filter(([, v]) => v !== undefined && v !== null && v !== '')
                .map(([k, v]) => [k, String(v)])
                .sort(([a], [b]) => a.localeCompare(b)),
        );
    const hayCambiosPendientes = normalizarFiltros(filtros) !== normalizarFiltros(filtrosIniciales);

    // Detectar si hay filtros avanzados activos
    // ⚠️ fecha_desde/fecha_hasta quedan fuera: el backend las precarga con "hoy" por defecto
    // y eso no debe forzar la apertura del panel de filtros avanzados al entrar a la pantalla.
    const hayFiltrosAvanzadosActivos = Boolean(
        filtros.monto_min ||
            filtros.monto_max ||
            filtros.usuario_id ||
            filtros.tipo_pago_id || // ✅ NUEVO: Incluir tipo_pago_id
            filtros.preventista_id, // ✅ NUEVO (2026-03-01): Incluir preventista_id
    );

    useEffect(() => {
        if (hayFiltrosAvanzadosActivos) {
            setMostrarFiltrosAvanzados(true);
        }
    }, [hayFiltrosAvanzadosActivos]);

    const handleFiltroChange = (campo: keyof FiltrosVentas, valor: string | number | null | undefined) => {
        const nuevosFiltros = { ...filtros, [campo]: valor };
        setFiltros(nuevosFiltros);
        // ⚠️ NO llamamos a onFiltrosChange aquí - esperar a que el usuario presione "Buscar"
    };

    // ✅ Handler para el botón Buscar - aplica los filtros
    const handleBuscar = () => {
        if (onFiltrosChange) {
            onFiltrosChange(filtros);
        }
    };

    // ✅ Handler para el botón Limpiar - limpia todos los filtros
    const handleLimpiarFiltros = () => {
        const filtrosLimpios = {
            cliente_id: undefined,
            estado_documento_id: undefined,
            usuario_id: undefined,
            fecha_desde: undefined,
            fecha_hasta: undefined,
            monto_min: undefined,
            monto_max: undefined,
            moneda_id: undefined,
            numero: null,
            id: null,
            tipo_pago_id: undefined,
            preventista_id: undefined,
        };
        setFiltros(filtrosLimpios);
        if (onFiltrosChange) {
            onFiltrosChange(filtrosLimpios);
        }
    };

    // Limpiar = ver TODAS las ventas (el padre agrega todas=1 al no haber fechas). Antes además llamaba a
    // ventasService.clearFilters(): eran dos navegaciones a /ventas, que el backend muestra como "solo hoy"
    const limpiarFiltros = () => {
        setMostrarFiltrosAvanzados(false);
        handleLimpiarFiltros();
    };

    // Fecha de hoy en hora LOCAL (toISOString() es UTC: en Bolivia, después de las 20:00 daba mañana)
    const hoyLocal = () => {
        const d = new Date();
        const dos = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
    };

    // 'AAAA-MM-DD' → fecha local legible (new Date('AAAA-MM-DD') es UTC y en Bolivia daba el día anterior)
    const fechaCorta = (valor: string) => {
        const [a, m, d] = valor.slice(0, 10).split('-').map(Number);
        return new Date(a, m - 1, d).toLocaleDateString('es-BO');
    };

    // Etiquetas de los filtros activos (chips)
    const obtenerFiltrosActivos = () => {
        const filtrosActivos: Array<{ etiqueta: string; campo: keyof FiltrosVentas }> = [];

        if (filtros.buscar) {
            filtrosActivos.push({ etiqueta: `Buscar: ${filtros.buscar}`, campo: 'buscar' });
        }
        if (filtros.id) {
            filtrosActivos.push({ etiqueta: `ID #${filtros.id}`, campo: 'id' });
        }
        if (filtros.numero) {
            filtrosActivos.push({ etiqueta: `Número: ${filtros.numero}`, campo: 'numero' });
        }
        if (filtros.cliente_id) {
            filtrosActivos.push({ etiqueta: `Cliente: ${filtros.cliente_id}`, campo: 'cliente_id' });
        }
        if (filtros.estado_documento_id) {
            const estado = datosSeguros.estados_documento.find((e) => e.id === filtros.estado_documento_id);
            if (estado) {
                filtrosActivos.push({ etiqueta: `Estado: ${estado.nombre}`, campo: 'estado_documento_id' });
            }
        }
        if (filtros.tipo_venta) {
            const tipoVentaLabel = filtros.tipo_venta === 'presencial' ? 'Presencial' : 'Delivery';
            filtrosActivos.push({ etiqueta: `Tipo: ${tipoVentaLabel}`, campo: 'tipo_venta' });
        }
        if (filtros.fecha_desde) {
            filtrosActivos.push({ etiqueta: `Desde: ${fechaCorta(filtros.fecha_desde)}`, campo: 'fecha_desde' });
        }
        if (filtros.fecha_hasta) {
            filtrosActivos.push({ etiqueta: `Hasta: ${fechaCorta(filtros.fecha_hasta)}`, campo: 'fecha_hasta' });
        }
        if (filtros.usuario_id) {
            const usuario = datosSeguros.usuarios.find((u) => u.id === filtros.usuario_id);
            if (usuario) {
                filtrosActivos.push({ etiqueta: `Usuario: ${usuario.name}`, campo: 'usuario_id' });
            }
        }
        if (filtros.preventista_id) {
            const preventista = datosSeguros.preventistas.find((p) => p.id === filtros.preventista_id);
            if (preventista) {
                filtrosActivos.push({ etiqueta: `Preventista: ${preventista.name}`, campo: 'preventista_id' });
            }
        }
        if (filtros.tipo_pago_id) {
            const tipoPago = datosSeguros.tipos_pago.find((tp) => tp.id === filtros.tipo_pago_id);
            if (tipoPago) {
                filtrosActivos.push({ etiqueta: `Pago: ${tipoPago.nombre}`, campo: 'tipo_pago_id' });
            }
        }
        if (filtros.monto_min) {
            filtrosActivos.push({ etiqueta: `Monto mín: ${filtros.monto_min}`, campo: 'monto_min' });
        }
        if (filtros.monto_max) {
            filtrosActivos.push({ etiqueta: `Monto máx: ${filtros.monto_max}`, campo: 'monto_max' });
        }
        if (filtros.moneda_id) {
            const moneda = datosSeguros.monedas.find((m) => m.id === filtros.moneda_id);
            if (moneda) {
                filtrosActivos.push({ etiqueta: `Moneda: ${moneda.codigo}`, campo: 'moneda_id' });
            }
        }

        return filtrosActivos;
    };

    const esHoy = filtros.fecha_desde === hoyLocal() && filtros.fecha_hasta === hoyLocal();
    const esTodas = !filtros.fecha_desde && !filtros.fecha_hasta;
    const chips = obtenerFiltrosActivos();
    const cantidadAvanzados = [filtros.fecha_desde && !esHoy, filtros.tipo_pago_id, filtros.monto_min, filtros.monto_max].filter(Boolean).length;

    return (
        <div className="space-y-2.5 rounded-lg border bg-card p-2.5 shadow-xs">
            {/* Fila principal: búsqueda, rango de fechas y acciones */}
            <div className="flex flex-wrap items-center gap-2">
                {/* Búsqueda unificada: folio (solo números) o número / cliente (texto) */}
                <div className="relative min-w-[220px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                        id="buscar"
                        type="search"
                        aria-label="Buscar por folio, número o cliente"
                        value={filtros.buscar || ''}
                        onChange={(e) => handleFiltroChange('buscar', e.target.value || null)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                handleBuscar();
                            }
                        }}
                        placeholder="Folio (58) · Número (VEN2026…) · Cliente (nombre, código, NIT, teléfono) · Enter busca"
                        title="Un número busca por folio. Texto busca por número de venta o por cliente (nombre, código, NIT o teléfono)"
                        className={cn(inputDenso, 'pl-8')}
                    />
                </div>

                {/* Rango de fechas: control segmentado (se aplica al instante) */}
                <div role="group" aria-label="Rango de fechas" className="inline-flex h-8 overflow-hidden rounded-md border border-input">
                    {[
                        {
                            id: 'hoy',
                            etiqueta: 'Hoy',
                            icono: CalendarDays,
                            activo: esHoy,
                            accion: () => {
                                const hoy = hoyLocal();
                                const nuevos = { ...filtros, fecha_desde: hoy, fecha_hasta: hoy };
                                setFiltros(nuevos);
                                onFiltrosChange?.(nuevos);
                            },
                        },
                        {
                            id: 'todas',
                            etiqueta: 'Todas',
                            icono: Calendar,
                            activo: esTodas,
                            accion: () => {
                                const nuevos = { ...filtros, fecha_desde: undefined, fecha_hasta: undefined };
                                setFiltros(nuevos);
                                onFiltrosChange?.(nuevos);
                            },
                        },
                    ].map(({ id, etiqueta, icono: Icono, activo, accion }, i) => (
                        <button
                            key={id}
                            type="button"
                            aria-pressed={activo}
                            onClick={accion}
                            title={id === 'todas' ? 'Ventas de todas las fechas (mantiene los demás filtros)' : 'Solo las ventas de hoy'}
                            className={cn(
                                'inline-flex items-center gap-1 px-2.5 text-xs font-medium transition-colors',
                                i > 0 && 'border-l border-input',
                                activo ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                            )}
                        >
                            <Icono className="h-3.5 w-3.5" />
                            {etiqueta}
                        </button>
                    ))}
                </div>

                <div className="ml-auto flex items-center gap-2">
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
                        {cantidadAvanzados > 0 && <span className="rounded bg-blue-600 px-1 font-mono text-[10px] leading-4 text-white">{cantidadAvanzados}</span>}
                    </Button>
                    {hayFiltrosActivos && (
                        <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5" onClick={limpiarFiltros} title="Quitar todos los filtros (muestra todas las ventas)">
                            <RotateCcw className="h-3.5 w-3.5" />
                            Limpiar
                        </Button>
                    )}
                    {/* Acción principal; el punto ámbar avisa que hay cambios sin aplicar */}
                    <Button type="button" size="sm" className="relative h-8 gap-1.5" onClick={handleBuscar} title={hayCambiosPendientes ? 'Hay cambios sin aplicar' : 'Buscar'}>
                        <Search className="h-3.5 w-3.5" />
                        Buscar
                        {hayCambiosPendientes && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-card" aria-label="Cambios sin aplicar" />}
                    </Button>
                </div>
            </div>

            {/* Filtros avanzados */}
            {mostrarFiltrosAvanzados && (
                <div className="grid grid-cols-1 gap-2.5 border-t pt-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <Field label="Fecha desde" htmlFor="fecha_desde">
                        <input
                            id="fecha_desde"
                            type="date"
                            value={filtros.fecha_desde || ''}
                            onChange={(e) => handleFiltroChange('fecha_desde', e.target.value || undefined)}
                            className={inputDenso}
                        />
                    </Field>
                    <Field label="Fecha hasta" htmlFor="fecha_hasta">
                        <input
                            id="fecha_hasta"
                            type="date"
                            value={filtros.fecha_hasta || ''}
                            onChange={(e) => handleFiltroChange('fecha_hasta', e.target.value || undefined)}
                            className={inputDenso}
                        />
                    </Field>
                    <Field label="Tipo de pago" htmlFor="tipo_pago_id">
                        <select
                            id="tipo_pago_id"
                            value={filtros.tipo_pago_id || ''}
                            onChange={(e) => handleFiltroChange('tipo_pago_id', e.target.value ? Number(e.target.value) : null)}
                            className={inputDenso}
                        >
                            <option value="">Todos los tipos</option>
                            {datosSeguros.tipos_pago.map((tipo) => (
                                <option key={tipo.id} value={tipo.id}>
                                    {tipo.nombre}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Monto mínimo" htmlFor="monto_min">
                        <input
                            id="monto_min"
                            type="number"
                            inputMode="decimal"
                            value={filtros.monto_min || ''}
                            onChange={(e) => handleFiltroChange('monto_min', e.target.value ? Number(e.target.value) : undefined)}
                            placeholder="0.00"
                            step="0.01"
                            min="0"
                            className={cn(inputDenso, 'text-right font-mono')}
                        />
                    </Field>
                    <Field label="Monto máximo" htmlFor="monto_max">
                        <input
                            id="monto_max"
                            type="number"
                            inputMode="decimal"
                            value={filtros.monto_max || ''}
                            onChange={(e) => handleFiltroChange('monto_max', e.target.value ? Number(e.target.value) : undefined)}
                            placeholder="0.00"
                            step="0.01"
                            min="0"
                            className={cn(inputDenso, 'text-right font-mono')}
                        />
                    </Field>
                </div>
            )}

            {/* Filtros activos: quitar un chip aplica el cambio al instante */}
            {chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t pt-2">
                    <span className="text-[11px] text-muted-foreground">Filtrando por</span>
                    {chips.map((filtroActivo) => (
                        <span
                            key={filtroActivo.campo}
                            className="inline-flex max-w-72 items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 py-0.5 pr-0.5 pl-1.5 text-[11px] font-medium text-blue-800 dark:text-blue-200"
                        >
                            <span className="truncate">{filtroActivo.etiqueta}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    const nuevos = { ...filtros, [filtroActivo.campo]: null } as FiltrosVentas;
                                    setFiltros(nuevos);
                                    onFiltrosChange?.(nuevos);
                                }}
                                className="inline-flex h-4 w-4 items-center justify-center rounded hover:bg-blue-500/20"
                                title="Quitar este filtro"
                                aria-label={`Quitar filtro ${filtroActivo.etiqueta}`}
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}
