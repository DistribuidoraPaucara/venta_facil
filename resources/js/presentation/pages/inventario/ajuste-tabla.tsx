import { useAuth } from '@/application/hooks/use-auth';
import { Almacen } from '@/domain/entities/almacenes';
import { Producto, StockProducto } from '@/domain/entities/movimientos-inventario';
import AppLayout from '@/layouts/app-layout';
import { Breadcrumbs } from '@/presentation/components/breadcrumbs';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/presentation/components/ui/select';
import { Textarea } from '@/presentation/components/ui/textarea';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, router, usePage } from '@inertiajs/react';
import { FileText, Loader, Plus, Save, Search, Trash2, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-hot-toast';

interface TipoAjusteInventario {
    id: number;
    clave: string;
    label: string;
    tipo_operacion: 'entrada' | 'salida' | 'ambos';
    descripcion?: string;
    color?: string;
    bg_color?: string;
    text_color?: string;
    activo: boolean;
}

interface AjusteItem {
    id: string; // ID temporal para la fila
    stock_producto_id: number | null;
    producto?: StockProducto & { producto: Producto };
    cantidad_actual: number;
    cantidad_ajuste: number;
    cantidad_nueva: number;
    tipo_ajuste: 'entrada' | 'salida';
    tipo_ajuste_inventario_id?: number;
    tipoAjusteInventario?: TipoAjusteInventario;
    // ✅ Removida: observacion por línea (ahora es general del documento)
}

interface PageProps extends InertiaPageProps {
    almacenes: Almacen[];
    stock_productos: StockProducto[];
    almacen_seleccionado?: number;
    tipos_ajuste_inventario?: TipoAjusteInventario[];
}

// Muestra solo los decimales necesarios (10 → "10", 2.5 → "2,5"), hasta 6 para productos fraccionados
const formatCantidad = (valor: unknown) =>
    new Intl.NumberFormat('es-BO', { maximumFractionDigits: 6 }).format(Number(valor) || 0);

const formatVencimiento = (fecha?: string | null) =>
    fecha ? new Date(`${fecha}T00:00:00`).toLocaleDateString('es-BO') : null;

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Ajuste por Tabla', href: '/inventario/ajuste-tabla' },
];

// Componente para renderizar el dropdown como Portal
interface DropdownPortalProps {
    ajusteId: string;
    inputRef: React.RefObject<HTMLInputElement>;
    searchResults: any[];
    loadingSearch: boolean;
    onSelectProduct: (producto: any) => void;
    visible: boolean;
}

function DropdownPortal({ ajusteId, inputRef, searchResults, onSelectProduct, visible }: DropdownPortalProps) {
    const [position, setPosition] = useState<{
        top: number;
        left: number;
        width: number;
    }>({ top: 0, left: 0, width: 0 });

    useEffect(() => {
        if (!inputRef.current || !visible) return;

        const rect = inputRef.current.getBoundingClientRect();
        // ✅ getBoundingClientRect() ya da posición relativa al viewport
        // para fixed positioning, NO necesitamos sumar scrollY/scrollX
        setPosition({
            top: rect.bottom + 4, // Posición exacta debajo del input
            left: rect.left, // Posición exacta a la izquierda del input
            width: rect.width,
        });
    }, [visible, inputRef, searchResults]);

    if (!visible || searchResults.length === 0) return null;

    // Agrupar resultados por producto_id para mostrar lotes
    const agrupadosPorProducto = searchResults.reduce(
        (acc, item) => {
            const productoId = item.producto_id || item.id;
            if (!acc[productoId]) {
                acc[productoId] = {
                    nombre: item.nombre,
                    sku: item.sku,
                    producto_id: productoId,
                    existe_en_almacen: item.existe_en_almacen ?? true, // ✅ Rastrear si es producto nuevo
                    stock_total_producto: item.stock_total_producto ?? 0,
                    disponible_total_producto: item.disponible_total_producto ?? 0,
                    lotes: [],
                };
            }
            acc[productoId].lotes.push(item);
            return acc;
        },
        {} as Record<string | number, any>,
    );

    return createPortal(
        <div
            className="absolute z-[9999] overflow-y-auto rounded-md border border-slate-200 bg-white shadow-2xl dark:border-slate-600 dark:bg-slate-700"
            style={{
                position: 'fixed',
                top: `${position.top}px`,
                left: `${position.left}px`,
                width: `${position.width}px`,
                maxHeight: 'calc(100vh - ' + position.top + 'px - 20px)', // Dinámico: hasta 20px del final
                minHeight: '150px',
            }}
        >
            {Object.values(agrupadosPorProducto).map((grupo) => (
                <div key={grupo.producto_id} className="border-b last:border-b-0 dark:border-slate-600">
                    {/* Encabezado del Producto */}
                    <div
                        className={`sticky top-0 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide ${grupo.existe_en_almacen ? 'bg-slate-50 dark:bg-slate-600' : 'border-l-4 border-amber-500 bg-amber-50 dark:bg-amber-900/30'
                            }`}
                    >
                        <div className="flex items-center justify-between">
                            <div className="text-sm font-semibold dark:text-slate-100">{grupo.nombre}</div>
                            {!grupo.existe_en_almacen && (
                                <span className="rounded bg-amber-100 px-2 py-1 text-xs font-bold text-amber-600 dark:bg-amber-900 dark:text-amber-400">
                                    🆕 NUEVO
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <span>ID: {grupo.producto_id} · SKU: {grupo.sku}</span>
                            {grupo.existe_en_almacen && (
                                <span>
                                    Stock total: <strong className="text-blue-700 dark:text-blue-300">{formatCantidad(grupo.stock_total_producto)}</strong>
                                    {' · '}Disp: <strong className="text-green-700 dark:text-green-300">{formatCantidad(grupo.disponible_total_producto)}</strong>
                                    {grupo.lotes.length > 1 && ` (${grupo.lotes.length} lotes)`}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Lotes del Producto */}
                    <div className="divide-y dark:divide-slate-600">
                        {grupo.lotes.map((lote: any) => (
                            <div
                                key={`${lote.id}-${lote.lote || 'sin-lote'}`}
                                onClick={() => {
                                    onSelectProduct(lote);
                                }}
                                className="cursor-pointer px-2.5 py-1.5 text-[13px] transition hover:bg-blue-50 dark:hover:bg-slate-700"
                            >
                                <div className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        {lote.lote ? (
                                            <span className="font-medium text-blue-600 dark:text-blue-400">📋 Lote: {lote.lote}</span>
                                        ) : (
                                            <span className="font-medium text-orange-600 dark:text-orange-400">
                                                ⚠️ Sin lote{grupo.lotes.length > 1 && lote.id ? ` (registro #${lote.id})` : ''}
                                            </span>
                                        )}
                                        {formatVencimiento(lote.fecha_vencimiento) && (
                                            <span className="text-slate-500 dark:text-slate-400">Vence: {formatVencimiento(lote.fecha_vencimiento)}</span>
                                        )}
                                    </div>
                                    {grupo.existe_en_almacen ? (
                                        <div className="grid grid-cols-2 gap-2">
                                            <span className="block">
                                                📦 Stock lote:{' '}
                                                <span className="font-semibold text-blue-600 dark:text-blue-400">{formatCantidad(lote.cantidad_actual)}</span>
                                            </span>
                                            <span className="block">
                                                ✓ Disp. lote:{' '}
                                                <span className="font-semibold text-green-600 dark:text-green-400">{formatCantidad(lote.cantidad_disponible)}</span>
                                            </span>
                                        </div>
                                    ) : (
                                        <div className="text-amber-700 dark:text-amber-400">Sin stock en este almacén: se creará al agregarlo</div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>,
        document.body,
    );
}

export default function AjusteTabla() {
    const { props } = usePage<PageProps>();
    const { can } = useAuth();
    const { almacenes, stock_productos: initialStockProductos, tipos_ajuste_inventario = [] } = props;

    const [almacenSeleccionado, setAlmacenSeleccionado] = useState<string>('');
    const [ajustes, setAjustes] = useState<AjusteItem[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [observacionGeneral, setObservacionGeneral] = useState<string>(''); // ✅ NUEVA: Observación general del documento
    const [tipoAjusteSeleccionado, setTipoAjusteSeleccionado] = useState<number | null>(null); // ✅ NUEVO: Tipo de ajuste global

    // Cargar tipos de ajuste si no vienen del backend
    const [tiposAjuste, setTiposAjuste] = useState<TipoAjusteInventario[]>(tipos_ajuste_inventario);

    // ✅ Cargar tipos de ajuste desde el API si no vienen en props
    useEffect(() => {
        if (tiposAjuste.length === 0) {
            fetch('/api/tipos-ajuste-inventario', {
                headers: { Accept: 'application/json' },
            })
                .then((res) => res.json())
                .then((data) => {
                    if (data.success && data.data) {
                        setTiposAjuste(data.data);
                    }
                })
                .catch((err) => console.error('Error cargando tipos de ajuste:', err));
        }
    }, []);

    // ✅ Seleccionar "Almacen Principal" por defecto al montar
    useEffect(() => {
        const almacenPrincipal = almacenes.find((a) => a.nombre && a.nombre.toLowerCase().includes('principal'));

        if (almacenPrincipal) {
            setAlmacenSeleccionado(String(almacenPrincipal.id));
            console.log('📦 Almacén Principal seleccionado:', almacenPrincipal.nombre);
        }
    }, [almacenes]);

    // ✅ NUEVO: Cerrar sugerencias al presionar Escape o hacer click afuera
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setMainSearchResults([]);
                setMainSearchTerm('');
            }
        };

        const handleClickOutside = (e: MouseEvent) => {
            if (mainSearchContainerRef.current && !mainSearchContainerRef.current.contains(e.target as Node)) {
                setMainSearchResults([]);
            }
        };

        document.addEventListener('keydown', handleEscape);
        document.addEventListener('mousedown', handleClickOutside);

        return () => {
            document.removeEventListener('keydown', handleEscape);
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    // ✅ NUEVO: Cuando cambia el tipo de ajuste en la cabecera, actualizar TODOS los ajustes
    useEffect(() => {
        if (tipoAjusteSeleccionado && ajustes.length > 0) {
            const tipoSeleccionado = tiposAjuste.find((t) => t.id === tipoAjusteSeleccionado);
            if (tipoSeleccionado) {
                setAjustes((prevAjustes) =>
                    prevAjustes.map((ajuste) => ({
                        ...ajuste,
                        tipo_ajuste: tipoSeleccionado.tipo_operacion,
                        tipo_ajuste_inventario_id: tipoAjusteSeleccionado,
                        tipoAjusteInventario: tipoSeleccionado,
                    })),
                );
            }
        }
    }, [tipoAjusteSeleccionado]);

    // Estados para búsqueda de productos
    const [searchTerms, setSearchTerms] = useState<{ [key: string]: string }>({});
    const [searchResults, setSearchResults] = useState<{ [key: string]: any[] }>({});
    const [loadingSearch, setLoadingSearch] = useState<{ [key: string]: boolean }>({});
    const [showDropdown, setShowDropdown] = useState<{ [key: string]: boolean }>({});
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [ajusteInventarioId, setAjusteInventarioId] = useState<number | null>(null);
    const ajustesGuardadosRef = useRef<AjusteItem[]>([]);
    const searchTimeoutRef = useRef<{ [key: string]: NodeJS.Timeout }>({});
    const dropdownRefsRef = useRef<{ [key: string]: HTMLDivElement | null }>({});
    const inputRefsRef = useRef<{ [key: string]: HTMLInputElement | null }>({});

    // ✅ NUEVOS: Estados para buscador principal (estilo ventas)
    const [mainSearchTerm, setMainSearchTerm] = useState('');

    // Preselección desde la URL (p. ej. desde Control de Vencimientos): ?almacen_id=&buscar=
    // El efecto de búsqueda exacta de abajo agrega el producto si coincide con un solo lote.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const almacenUrl = params.get('almacen_id');
        const buscarUrl = params.get('buscar');
        if (almacenUrl) setAlmacenSeleccionado(almacenUrl);
        if (buscarUrl) setMainSearchTerm(buscarUrl);
    }, []);
    const [mainSearchResults, setMainSearchResults] = useState<any[]>([]);
    const [isSearchingMain, setIsSearchingMain] = useState(false);
    const mainInputRef = useRef<HTMLInputElement>(null);
    const mainSearchContainerRef = useRef<HTMLDivElement>(null);

    // Filtrar stock_productos según almacén seleccionado
    const stockProductosFiltrados = useMemo(() => {
        if (!almacenSeleccionado) return [];
        return initialStockProductos.filter((sp) => String(sp.almacen_id) === almacenSeleccionado);
    }, [almacenSeleccionado, initialStockProductos]);

    // Generar ID temporal único
    const generarIdTemporal = (): string => {
        return `temp_${Date.now()}_${Math.random()}`;
    };

    // Seleccionar producto de la búsqueda
    const seleccionarProducto = useCallback(
        async (ajusteId: string, producto: any) => {
            try {
                // ✅ Si es null, solo limpiar el producto (cambiar producto)
                if (producto === null) {
                    setAjustes((prevAjustes) =>
                        prevAjustes.map((ajuste) => {
                            if (ajuste.id !== ajusteId) return ajuste;
                            return {
                                ...ajuste,
                                stock_producto_id: null,
                                producto: undefined,
                                cantidad_actual: 0,
                                cantidad_nueva: 0,
                            };
                        }),
                    );
                    return;
                }

                // ✅ Si el producto NO existe en este almacén, crear automáticamente stock_producto
                if (!producto.existe_en_almacen && producto.producto_id && almacenSeleccionado) {
                    console.log('📦 Creando stock_producto para producto nuevo:', {
                        producto_id: producto.producto_id,
                        almacen_id: almacenSeleccionado,
                        nombre: producto.nombre,
                        sku: producto.sku,
                    });

                    const createResponse = await fetch('/api/inventario/crear-stock-producto', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Accept: 'application/json',
                        },
                        body: JSON.stringify({
                            producto_id: producto.producto_id,
                            almacen_id: almacenSeleccionado,
                        }),
                    });

                    const createData = await createResponse.json();

                    if (!createData.success) {
                        toast.error('Error al crear stock: ' + createData.message);
                        return;
                    }

                    // ✅ Actualizar el producto con el nuevo stock_producto_id
                    producto.stock_producto_id = createData.data.stock_producto_id;
                    producto.id = createData.data.stock_producto_id;
                    console.log('✅ Stock creado:', createData.data);
                }

                // Cerrar dropdown
                setShowDropdown((prev) => ({
                    ...prev,
                    [ajusteId]: false,
                }));

                // Actualizar el término de búsqueda con el nombre del producto
                setSearchTerms((prev) => ({
                    ...prev,
                    [ajusteId]: `${producto.sku ? `${producto.sku} - ` : ''}${producto.nombre}`,
                }));

                // Actualizar la fila con el stock_producto_id
                // Actualizar ajustes directamente aquí para evitar stale closure
                setAjustes((prevAjustes) =>
                    prevAjustes.map((ajuste) => {
                        if (ajuste.id !== ajusteId) return ajuste;

                        const actualizado = { ...ajuste, stock_producto_id: producto.id || producto.stock_producto_id };

                        // Buscar el producto en los stock filtrados
                        const stockProducto = stockProductosFiltrados.find((sp) => sp.id === (producto.id || producto.stock_producto_id));

                        if (stockProducto) {
                            actualizado.producto = stockProducto;
                            actualizado.cantidad_actual = parseFloat(stockProducto.cantidad) || 0; // ✅ Usar cantidad (stock total), no cantidad_disponible
                            actualizado.cantidad_nueva = actualizado.cantidad_actual;
                        } else {
                            // ✅ Si es producto nuevo, inicializar con cantidad 0
                            actualizado.producto = {
                                id: producto.stock_producto_id,
                                producto_id: producto.producto_id, // para la columna ID y el enlace al producto
                                nombre: producto.nombre,
                                sku: producto.sku,
                                codigo_barras: producto.codigo_barras,
                                cantidad: 0,
                                cantidad_disponible: 0,
                            };
                            actualizado.cantidad_actual = 0;
                            actualizado.cantidad_nueva = 0;
                        }

                        return actualizado;
                    }),
                );
            } catch (error) {
                console.error('Error al seleccionar producto:', error);
                toast.error('Error al seleccionar producto');
            }
        },
        [stockProductosFiltrados, almacenSeleccionado],
    );

    // Buscar productos por término de búsqueda (Enter o botón)
    const buscarProductos = useCallback(
        async (ajusteId: string, term: string) => {
            if (!almacenSeleccionado) {
                toast.error('Selecciona un almacén primero');
                return;
            }

            if (term.trim() === '') {
                toast.error('Ingresa un término de búsqueda');
                return;
            }

            try {
                setLoadingSearch((prev) => ({ ...prev, [ajusteId]: true }));

                const response = await fetch(`/api/inventario/productos-almacen/${almacenSeleccionado}?q=${encodeURIComponent(term)}&limit=10`, {
                    headers: {
                        Accept: 'application/json',
                    },
                });

                const data = await response.json();

                // ✅ DEBUG: Mostrar qué llega del backend
                console.log('🔍 Búsqueda de productos:', {
                    busqueda: term,
                    almacen: almacenSeleccionado,
                    resultados: data.data,
                    totalResultados: data.data?.length || 0,
                    respuestaCompleta: data,
                });

                if (data.success) {
                    if (data.data.length === 0) {
                        toast.error('No se encontraron productos');
                    } else {
                        // ✅ SIEMPRE mostrar dropdown (incluso si hay 1 resultado)
                        // Esto permite que el usuario vea todos los lotes disponibles
                        setSearchResults((prev) => ({
                            ...prev,
                            [ajusteId]: data.data || [],
                        }));
                        setShowDropdown((prev) => ({
                            ...prev,
                            [ajusteId]: true,
                        }));
                    }
                } else {
                    toast.error(data.message || 'Error en la búsqueda');
                }
            } catch (error) {
                console.error('Error buscando productos:', error);
                toast.error('Error al buscar productos');
            } finally {
                setLoadingSearch((prev) => ({ ...prev, [ajusteId]: false }));
            }
        },
        [almacenSeleccionado, seleccionarProducto],
    );

    // ✅ NUEVO: Búsqueda global desde el buscador principal (estilo ventas)
    // Cada búsqueda nueva invalida las anteriores (una respuesta lenta no pisa a una más reciente)
    const busquedaMainIdRef = useRef(0);

    // Devuelve los resultados mostrados y si el término coincidió exacto (ID, código de barras o SKU),
    // o null si la búsqueda quedó obsoleta o falló
    const buscarProductosGlobal = useCallback(
        async (term: string): Promise<{ resultados: any[]; exacta: boolean } | null> => {
            if (!almacenSeleccionado) {
                toast.error('Selecciona un almacén primero');
                return null;
            }

            const id = ++busquedaMainIdRef.current;

            if (term.trim() === '') {
                setMainSearchResults([]);
                return null;
            }

            try {
                setIsSearchingMain(true);

                const response = await fetch(`/api/inventario/productos-almacen/${almacenSeleccionado}?q=${encodeURIComponent(term.trim())}&limit=15`, {
                    headers: { Accept: 'application/json' },
                });

                const data = await response.json();
                if (id !== busquedaMainIdRef.current) return null; // se siguió escribiendo

                if (data.success) {
                    // Mostrar resultados directamente (incluye todos los lotes)
                    setMainSearchResults(data.data || []);
                    return { resultados: data.data || [], exacta: !!data.exacta };
                }

                toast.error(data.message || 'Error en la búsqueda');
                setMainSearchResults([]);
                return null;
            } catch (error) {
                if (id !== busquedaMainIdRef.current) return null;
                console.error('Error buscando productos:', error);
                toast.error('Error en la búsqueda');
                setMainSearchResults([]);
                return null;
            } finally {
                if (id === busquedaMainIdRef.current) setIsSearchingMain(false);
            }
        },
        [almacenSeleccionado],
    );

    // Mientras se escribe se muestran sugerencias a los 300 ms. La carga directa a la tabla
    // (coincidencia exacta, ver más abajo) espera a que se deje de escribir 600 ms.
    useEffect(() => {
        const term = mainSearchTerm.trim();
        if (term.length < 2 || !almacenSeleccionado) return;

        const timeout = setTimeout(() => buscarProductosGlobal(term), 300);
        return () => clearTimeout(timeout);
    }, [mainSearchTerm, almacenSeleccionado, buscarProductosGlobal]);

    // ✅ NUEVO: Agregar producto desde el listado de sugerencias
    const agregarDesdeListado = useCallback(
        async (producto: any) => {
            console.log('🔥 agregarDesdeListado LLAMADA con:', producto);

            try {
                // Si no existe en almacén, crear stock_producto
                if (!producto.existe_en_almacen && producto.producto_id && almacenSeleccionado) {
                    console.log('📦 Creando stock_producto para producto nuevo:', {
                        producto_id: producto.producto_id,
                        almacen_id: almacenSeleccionado,
                        nombre: producto.nombre,
                        sku: producto.sku,
                    });

                    const createResponse = await fetch('/api/inventario/crear-stock-producto', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Accept: 'application/json',
                        },
                        body: JSON.stringify({
                            producto_id: producto.producto_id,
                            almacen_id: almacenSeleccionado,
                        }),
                    });

                    const createData = await createResponse.json();

                    if (!createData.success) {
                        toast.error('Error al crear stock: ' + createData.message);
                        return;
                    }

                    producto.id = createData.data.stock_producto_id;
                    producto.stock_producto_id = createData.data.stock_producto_id;
                    console.log('✅ Stock creado:', createData.data);
                }

                // Crear nueva fila en la tabla
                const idTemporal = `temp_${Date.now()}_${Math.random()}`;
                const tipoSeleccionado = tiposAjuste.find((t) => t.id === tipoAjusteSeleccionado);
                const nuevoAjuste: AjusteItem = {
                    id: idTemporal,
                    stock_producto_id: producto.id || producto.stock_producto_id,
                    cantidad_actual: parseFloat(producto.cantidad_actual) || 0,
                    cantidad_ajuste: 0,
                    cantidad_nueva: parseFloat(producto.cantidad_actual) || 0,
                    tipo_ajuste: tipoSeleccionado?.tipo_operacion || 'entrada',
                    tipo_ajuste_inventario_id: tipoAjusteSeleccionado || undefined,
                    tipoAjusteInventario: tipoSeleccionado,
                    producto: producto,
                };

                console.log('📝 Nuevo ajuste a agregar:', nuevoAjuste);

                setAjustes((prev) => {
                    console.log('📊 Ajustes antes:', prev);
                    const actualizado = [...prev, nuevoAjuste];
                    console.log('📊 Ajustes después:', actualizado);
                    return actualizado;
                });

                // Limpiar búsqueda
                setMainSearchTerm('');
                setMainSearchResults([]);

                toast.success(`${producto.nombre} agregado a la tabla`);
            } catch (error) {
                console.error('Error:', error);
                toast.error('Error al agregar producto');
            }
        },
        [almacenSeleccionado, tipoAjusteSeleccionado, tiposAjuste],
    );

    // Enter / escáner / botón buscar: si hay un único resultado se agrega directo a la tabla (como en ventas).
    // Un código exacto (ID, código de barras o SKU) devuelve solo ese producto, así que el escáner lo agrega al instante.
    // Si el producto tiene varios lotes en el almacén se deja la lista para elegir el lote.
    // Evita agregar dos veces el mismo resultado (Enter y la carga automática pueden coincidir)
    const agregandoMainRef = useRef(false);
    const agregarResultadoUnico = useCallback(
        async (resultado: any) => {
            if (agregandoMainRef.current) return;
            agregandoMainRef.current = true;
            try {
                busquedaMainIdRef.current++; // descartar búsquedas pendientes del tipeo
                await agregarDesdeListado(resultado);
                mainInputRef.current?.focus(); // listo para escanear el siguiente
            } finally {
                agregandoMainRef.current = false;
            }
        },
        [agregarDesdeListado],
    );

    const confirmarBusquedaMain = useCallback(async () => {
        const busqueda = await buscarProductosGlobal(mainSearchTerm);
        if (busqueda && busqueda.resultados.length === 1) {
            await agregarResultadoUnico(busqueda.resultados[0]);
        }
    }, [buscarProductosGlobal, agregarResultadoUnico, mainSearchTerm]);

    // Sin Enter: si al dejar de escribir el texto coincide EXACTO con el ID, un código de barras o el SKU
    // de un producto con un solo lote en el almacén, se carga directo a la tabla (como el escáner en ventas).
    // Una coincidencia parcial solo muestra sugerencias.
    useEffect(() => {
        const term = mainSearchTerm.trim();
        if (term.length < 2 || !almacenSeleccionado) return;

        const timeout = setTimeout(async () => {
            if (agregandoMainRef.current) return;
            const busqueda = await buscarProductosGlobal(term);
            if (busqueda?.exacta && busqueda.resultados.length === 1) {
                await agregarResultadoUnico(busqueda.resultados[0]);
            }
        }, 600);
        return () => clearTimeout(timeout);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mainSearchTerm, almacenSeleccionado]);

    // Agregar nueva fila de ajuste
    const agregarFila = useCallback(() => {
        const tipoSeleccionado = tiposAjuste.find((t) => t.id === tipoAjusteSeleccionado);
        const nuevaFila: AjusteItem = {
            id: generarIdTemporal(),
            stock_producto_id: null,
            cantidad_actual: 0,
            cantidad_ajuste: 0,
            cantidad_nueva: 0,
            tipo_ajuste: tipoSeleccionado?.tipo_operacion || 'entrada',
            tipo_ajuste_inventario_id: tipoAjusteSeleccionado || undefined,
            tipoAjusteInventario: tipoSeleccionado,
        };
        setAjustes([...ajustes, nuevaFila]);
    }, [ajustes, tipoAjusteSeleccionado, tiposAjuste]);

    // Eliminar fila de ajuste
    const eliminarFila = useCallback(
        (id: string) => {
            setAjustes(ajustes.filter((a) => a.id !== id));
        },
        [ajustes],
    );

    // Actualizar fila de ajuste
    const actualizarFila = useCallback(
        (id: string, campo: string, valor: any) => {
            setAjustes(
                ajustes.map((ajuste) => {
                    if (ajuste.id !== id) return ajuste;

                    const actualizado = { ...ajuste, [campo]: valor };

                    // Si cambió el stock_producto_id
                    if (campo === 'stock_producto_id') {
                        const stockProducto = stockProductosFiltrados.find((sp) => sp.id === valor);
                        if (stockProducto) {
                            actualizado.producto = stockProducto;
                            actualizado.cantidad_actual = parseFloat(stockProducto.cantidad) || 0; // ✅ Usar cantidad (stock total), no cantidad_disponible
                            actualizado.cantidad_nueva = actualizado.cantidad_actual;
                            // Actualizar término de búsqueda con el nombre del producto
                            setSearchTerms((prev) => ({
                                ...prev,
                                [id]: stockProducto.producto?.nombre || '',
                            }));
                        }
                    }

                    // Recalcular cantidad_nueva
                    if (campo === 'cantidad_ajuste' || campo === 'tipo_ajuste') {
                        const ajusteNum = campo === 'cantidad_ajuste' ? parseInt(valor) || 0 : actualizado.cantidad_ajuste;
                        const tipoAjuste = campo === 'tipo_ajuste' ? valor : actualizado.tipo_ajuste;

                        if (tipoAjuste === 'entrada') {
                            actualizado.cantidad_nueva = actualizado.cantidad_actual + ajusteNum;
                        } else {
                            actualizado.cantidad_nueva = Math.max(0, actualizado.cantidad_actual - ajusteNum);
                        }
                    }

                    return actualizado;
                }),
            );
        },
        [ajustes, stockProductosFiltrados],
    );

    // Validar ajustes
    const validarAjustes = (): boolean => {
        if (ajustes.length === 0) {
            toast.error('Debes agregar al menos un ajuste');
            return false;
        }

        for (const ajuste of ajustes) {
            if (!ajuste.stock_producto_id) {
                toast.error('Selecciona un producto en todas las filas');
                return false;
            }
            if (ajuste.cantidad_ajuste <= 0) {
                toast.error('La cantidad de ajuste debe ser mayor a 0');
                return false;
            }
        }

        return true;
    };

    // Preparar datos para enviar
    const prepararDatos = () => {
        return ajustes.map((ajuste) => ({
            stock_producto_id: ajuste.stock_producto_id,
            nueva_cantidad: ajuste.cantidad_nueva,
            observacion: observacionGeneral || 'Ajuste de inventario', // ✅ Usa observación general
            tipo_ajuste: ajuste.tipo_ajuste,
            tipo_ajuste_inventario_id: ajuste.tipo_ajuste_inventario_id,
        }));
    };

    // Procesar ajustes
    const procesarAjustes = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!validarAjustes()) return;

        setIsSubmitting(true);
        try {
            const response = await fetch('/api/inventario/ajuste', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    almacen_id: almacenSeleccionado,
                    ajustes: prepararDatos(),
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                toast.error(data.message || 'Error al procesar ajustes');
                return;
            }

            toast.success(`Se procesaron ${ajustes.length} ajustes exitosamente`);

            // Guardar ajustes temporalmente para impresión
            ajustesGuardadosRef.current = ajustes;

            // Guardar el ajuste_inventario_id para impresión histórica
            if (data.data?.ajuste_inventario_id) {
                setAjusteInventarioId(data.data.ajuste_inventario_id);
            }

            // Preparar para impresión
            abrirOpcionesImpresionDespuesDeGuardar();
        } catch (error) {
            console.error('Error:', error);
            toast.error('Error al procesar ajustes');
        } finally {
            setIsSubmitting(false);
        }
    };

    // Cerrar modal de impresión y limpiar datos
    const cerrarModalImpresion = () => {
        setIsModalOpen(false);
        // Limpiar datos después de cerrar el modal
        setTimeout(() => {
            setAjustes([]);
            setAlmacenSeleccionado('');
            ajustesGuardadosRef.current = [];
            setAjusteInventarioId(null);
            // Redireccionar a /inventario/ajuste después de cerrar el modal
            router.visit('/inventario/ajuste');
        }, 300); // Esperar a que se cierre la animación del modal
    };

    // Preparar ajustes para impresión y abrir modal de opciones
    const abrirOpcionesImpresion = async () => {
        if (ajustes.length === 0) {
            toast.error('No hay ajustes para imprimir');
            return;
        }

        try {
            // Preparar datos con información formateada para impresión
            const datosImpresion = ajustes.map((ajuste) => ({
                fecha: new Date().toISOString().split('T')[0],
                producto_nombre: ajuste.producto?.producto?.nombre || 'N/A',
                producto_sku: ajuste.producto?.producto?.sku || '-',
                almacen_nombre: ajuste.producto?.almacen?.nombre || 'N/A',
                cantidad: ajuste.cantidad_ajuste,
                cantidad_anterior: ajuste.cantidad_actual,
                cantidad_posterior: ajuste.cantidad_nueva,
                tipo_operacion: ajuste.tipo_ajuste,
                tipo_ajuste_label: ajuste.tipoAjusteInventario?.label || '',
                observacion: ajuste.observacion,
            }));

            // Enviar a backend para preparar la impresión (guardar en sesión)
            const response = await fetch('/api/inventario/ajuste/preparar-impresion', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    ajustes: datosImpresion,
                    almacen_filtro: ajustes[0]?.producto?.almacen?.nombre || 'Todos',
                    tipo_ajuste_filtro: null,
                }),
            });

            if (!response.ok) {
                const data = await response.json();
                toast.error(data.message || 'Error al preparar impresión');
                return;
            }

            // Abrir modal de opciones de salida
            setIsModalOpen(true);
        } catch (error) {
            console.error('Error:', error);
            toast.error('Error al preparar ajustes para impresión');
        }
    };

    // Preparar ajustes guardados para impresión y abrir modal (se ejecuta después de guardar)
    const abrirOpcionesImpresionDespuesDeGuardar = async () => {
        const ajustesGuardados = ajustesGuardadosRef.current;

        if (ajustesGuardados.length === 0) {
            toast.error('No hay ajustes para imprimir');
            setAjustes([]);
            setAlmacenSeleccionado('');
            return;
        }

        try {
            // Preparar datos con información formateada para impresión
            const datosImpresion = ajustesGuardados.map((ajuste) => ({
                fecha: new Date().toISOString().split('T')[0],
                producto_nombre: ajuste.producto?.producto?.nombre || 'N/A',
                producto_sku: ajuste.producto?.producto?.sku || '-',
                almacen_nombre: ajuste.producto?.almacen?.nombre || 'N/A',
                cantidad: ajuste.cantidad_ajuste,
                cantidad_anterior: ajuste.cantidad_actual,
                cantidad_posterior: ajuste.cantidad_nueva,
                tipo_operacion: ajuste.tipo_ajuste,
                tipo_ajuste_label: ajuste.tipoAjusteInventario?.label || '',
                observacion: ajuste.observacion,
            }));

            // Enviar a backend para preparar la impresión (guardar en sesión)
            const response = await fetch('/api/inventario/ajuste/preparar-impresion', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    ajustes: datosImpresion,
                    almacen_filtro: ajustesGuardados[0]?.producto?.almacen?.nombre || 'Todos',
                    tipo_ajuste_filtro: null,
                }),
            });

            if (!response.ok) {
                const data = await response.json();
                toast.error(data.message || 'Error al preparar impresión');
                setAjustes([]);
                setAlmacenSeleccionado('');
                return;
            }

            // Abrir modal de opciones de salida
            setIsModalOpen(true);
        } catch (error) {
            console.error('Error:', error);
            toast.error('Error al preparar ajustes para impresión');
            setAjustes([]);
            setAlmacenSeleccionado('');
        }
    };

    // Calcular resumen
    const resumen = useMemo(() => {
        const totalProductos = ajustes.filter((a) => a.stock_producto_id !== null).length;
        const entradas = ajustes.reduce((sum, a) => (a.tipo_ajuste === 'entrada' ? sum + a.cantidad_ajuste : sum), 0);
        const salidas = ajustes.reduce((sum, a) => (a.tipo_ajuste === 'salida' ? sum + a.cantidad_ajuste : sum), 0);

        return { totalProductos, entradas, salidas };
    }, [ajustes]);

    return (
        <AppLayout>
            <Head title="Ajuste de Inventario por Tabla" />

            <div className="space-y-3 p-3">
                <Breadcrumbs breadcrumbs={breadcrumbs} />

                {/* <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-3xl font-bold dark:text-white">Ajuste de Inventario</h1>
                        <p className="mt-1 text-slate-500 dark:text-slate-400">Realiza ajustes de stock por tabla editable</p>
                    </div>
                </div> */}

                {/* ✅ NUEVO: Buscador Principal - Estilo Ventas */}
                <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                            {/* Almacén */}
                            <div>
                                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Almacén</label>
                                <Select value={almacenSeleccionado} onValueChange={setAlmacenSeleccionado}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Selecciona un almacén" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {almacenes.map((almacen) => (
                                            <SelectItem key={almacen.id} value={String(almacen.id)}>
                                                {almacen.nombre}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            {/* Observación General */}
                            <div>
                                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Observación General (Opcional)</label>
                                <Textarea
                                    value={observacionGeneral}
                                    onChange={(e) => setObservacionGeneral(e.target.value)}
                                    placeholder="Ej: Ajuste por faltantes encontrados en recuento físico..."
                                    className="w-full text-sm"$1
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Tipo de Ajuste</label>
                                <Select
                                    value={String(tipoAjusteSeleccionado || '')}
                                    onValueChange={(val) => {
                                        const tipo = tiposAjuste.find((t) => String(t.id) === val);
                                        if (tipo) {
                                            setTipoAjusteSeleccionado(Number(val));
                                        }
                                    }}
                                >
                                    <SelectTrigger>
                                        <SelectValue placeholder="Selecciona el tipo de ajuste..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {tiposAjuste.map((tipo) => (
                                            <SelectItem key={tipo.id} value={String(tipo.id)}>
                                                {tipo.tipo_operacion === 'entrada' ? '📥' : '📤'} {tipo.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Buscador Principal */}
                <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Buscar Producto</label>
                    <div className="relative" ref={mainSearchContainerRef}>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <Search className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" size={18} />
                                <Input
                                    ref={mainInputRef}
                                    type="text"
                                    placeholder="ID, código de barras, SKU o nombre (Enter agrega si hay uno solo)"
                                    value={mainSearchTerm}
                                    onChange={(e) => {
                                        setMainSearchTerm(e.target.value);
                                        // Limpiar resultados si el input queda vacío
                                        if (e.target.value.trim() === '') {
                                            setMainSearchResults([]);
                                        }
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            confirmarBusquedaMain();
                                        }
                                    }}
                                    className="h-9 w-full pl-9 text-sm"
                                    disabled={!almacenSeleccionado}
                                />
                                {isSearchingMain && (
                                    <Loader
                                        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 animate-spin text-blue-500"
                                        size={18}
                                    />
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => confirmarBusquedaMain()}
                                disabled={!mainSearchTerm.trim() || !almacenSeleccionado || isSearchingMain}
                                className="flex h-9 items-center justify-center rounded-md bg-blue-600 px-3 text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-600"
                                title="Buscar"
                            >
                                <Search size={18} />
                            </button>
                        </div>

                        {/* Listado de Sugerencias - Compacto */}
                        {mainSearchTerm && mainSearchResults.length > 0 && (
                            <div className="absolute top-full right-0 left-0 z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
                                {mainSearchResults.map((resultado, idx) => (
                                    // Clic (o Enter/Espacio con el teclado) en la sugerencia la agrega a la tabla.
                                    // agregarResultadoUnico evita duplicados por doble clic y devuelve el foco al buscador.
                                    <div
                                        key={idx}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => agregarResultadoUnico(resultado)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                agregarResultadoUnico(resultado);
                                            }
                                        }}
                                        title="Clic para agregar a la tabla"
                                        className="group flex cursor-pointer items-center justify-between border-b border-slate-100 px-2.5 py-1.5 hover:bg-blue-50 focus:bg-blue-50 focus:outline-none dark:border-slate-800 dark:hover:bg-slate-800 dark:focus:bg-slate-800"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-[13px] font-medium text-slate-900 dark:text-slate-100">
                                                <span className="font-mono text-slate-500 dark:text-slate-400">#{resultado.producto_id} </span>
                                                {resultado.sku && `[${resultado.sku}] `}
                                                {resultado.nombre}
                                            </p>
                                            {resultado.existe_en_almacen ? (
                                                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                                                    {resultado.lote ? (
                                                        <span className="font-medium text-blue-600 dark:text-blue-400">📋 Lote: {resultado.lote}</span>
                                                    ) : (
                                                        <span className="font-medium text-orange-600 dark:text-orange-400">
                                                            ⚠️ Sin lote{resultado.cantidad_lotes > 1 && resultado.id ? ` (registro #${resultado.id})` : ''}
                                                        </span>
                                                    )}
                                                    {formatVencimiento(resultado.fecha_vencimiento) && (
                                                        <span>Vence: {formatVencimiento(resultado.fecha_vencimiento)}</span>
                                                    )}
                                                    <span>
                                                        Stock lote: <strong className="text-blue-600 dark:text-blue-400">{formatCantidad(resultado.cantidad_actual)}</strong>
                                                        {' '}(disp. <strong className="text-green-600 dark:text-green-400">{formatCantidad(resultado.cantidad_disponible)}</strong>)
                                                    </span>
                                                    <span>
                                                        Stock total: <strong className="text-slate-900 dark:text-white">{formatCantidad(resultado.stock_total_producto)}</strong>
                                                        {resultado.cantidad_lotes > 1 && ` en ${resultado.cantidad_lotes} lotes`}
                                                    </span>
                                                </div>
                                            ) : (
                                                <div className="mt-1 text-xs text-orange-600 dark:text-orange-400">
                                                    + Nuevo: sin stock en este almacén
                                                </div>
                                            )}
                                        </div>
                                        <Plus
                                            className="ml-2 h-5 w-5 flex-shrink-0 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400"
                                            aria-hidden="true"
                                        />
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Tabla de Ajustes */}
                {almacenSeleccionado && (
                    <div className="overflow-hidden rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                        <form onSubmit={procesarAjustes}>
                            {/* Cabecera de Control - Tipo de Ajuste Global */}
                            {/* <div className="border-b bg-slate-50 px-6 py-4 dark:border-slate-600 dark:bg-slate-700">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {/* <div className="flex items-end gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={agregarFila}
                                            className="w-full"
                                        >
                                            <Plus size={16} /> Agregar Fila
                                        </Button>
                                    </div>
                                </div>
                            </div> */}

                            {/* Tabla */}
                            <div className="overflow-x-auto overflow-y-visible">
                                <table className="relative w-full">
                                    <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
                                        <tr>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">ID</th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Producto</th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 text-center">Movimiento</th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Stock Actual</th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Cantidad</th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Stock Nuevo</th>
                                            {/* ✅ REMOVIDA: Columna de Observación - ahora es general */}
                                            <th className="h-8 px-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 text-center">Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {ajustes.map((ajuste, idx) => (
                                            <tr key={ajuste.id} className="border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                                                {/* ID DE PRODUCTO (ajuste.producto.id es el stock_producto_id, no el del producto) */}
                                                <td className="px-2 py-1.5 font-mono text-[13px] font-medium dark:text-slate-200">
                                                    {(() => {
                                                        const productoId = ajuste.producto?.producto_id ?? ajuste.producto?.producto?.id;
                                                        if (!productoId) return <span className="text-slate-400">—</span>;
                                                        return can('productos.manage') ? (
                                                            <a
                                                                href={`/productos/${productoId}/edit`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="text-blue-600 hover:underline dark:text-blue-400"
                                                                title="Abrir producto en otra pestaña"
                                                            >
                                                                #{productoId}
                                                            </a>
                                                        ) : (
                                                            <span className="text-slate-400">#{productoId}</span>
                                                        );
                                                    })()}
                                                </td>
                                                {/* Producto - Mostrar seleccionado o Input de búsqueda */}
                                                <td className="relative px-2 py-1.5">
                                                    {ajuste.producto ? (
                                                        // ✅ Si hay producto seleccionado, mostrar con opción de cambiar
                                                        <div className="flex flex-col gap-2">
                                                            <div className="flex items-center justify-between rounded-md bg-blue-50 px-2 py-1 dark:bg-blue-900/20">
                                                                <div className="min-w-0 flex-1">
                                                                    <p className="truncate text-[13px] font-semibold dark:text-blue-300">
                                                                        {ajuste.producto.sku && `[${ajuste.producto.sku}] `}
                                                                        {ajuste.producto.nombre}
                                                                    </p>
                                                                    {ajuste.producto.lote && (
                                                                        <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                                                                            📦 Lote: {ajuste.producto.lote}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSearchTerms((prev) => ({
                                                                            ...prev,
                                                                            [ajuste.id]: '',
                                                                        }));
                                                                        seleccionarProducto(ajuste.id, null as any);
                                                                    }}
                                                                    className="ml-2 flex-shrink-0 text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                                                                    title="Cambiar producto"
                                                                >
                                                                    ✕
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        // ✅ Si no hay producto, mostrar input de búsqueda
                                                        <div className="relative">
                                                            <div className="relative flex items-center gap-1">
                                                                <div className="relative flex-1">
                                                                    <Search
                                                                        size={16}
                                                                        className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 transform text-slate-400 dark:text-slate-500"
                                                                    />
                                                                    <Input
                                                                        ref={(el) => {
                                                                            if (el) inputRefsRef.current[ajuste.id] = el;
                                                                        }}
                                                                        type="text"
                                                                        placeholder="SKU o nombre..."
                                                                        value={searchTerms[ajuste.id] || ''}
                                                                        onChange={(e) => {
                                                                            setSearchTerms((prev) => ({
                                                                                ...prev,
                                                                                [ajuste.id]: e.target.value,
                                                                            }));
                                                                        }}
                                                                        onKeyPress={(e) => {
                                                                            if (e.key === 'Enter') {
                                                                                e.preventDefault();
                                                                                buscarProductos(ajuste.id, searchTerms[ajuste.id] || '');
                                                                            }
                                                                        }}
                                                                        onFocus={() =>
                                                                            searchResults[ajuste.id]?.length > 0 &&
                                                                            setShowDropdown((prev) => ({
                                                                                ...prev,
                                                                                [ajuste.id]: true,
                                                                            }))
                                                                        }
                                                                        className="h-8 w-full pr-8 pl-7 text-sm"
                                                                    />
                                                                    {loadingSearch[ajuste.id] && (
                                                                        <Loader
                                                                            size={16}
                                                                            className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 transform animate-spin text-blue-500"
                                                                        />
                                                                    )}
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => buscarProductos(ajuste.id, searchTerms[ajuste.id] || '')}
                                                                    disabled={loadingSearch[ajuste.id] || !almacenSeleccionado}
                                                                    className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-600"
                                                                    title="Buscar (Enter)"
                                                                >
                                                                    <Search size={16} />
                                                                </button>
                                                            </div>

                                                            {/* Dropdown Portal - Renderizado fuera de la tabla */}
                                                            <DropdownPortal
                                                                ajusteId={ajuste.id}
                                                                inputRef={
                                                                    {
                                                                        current: inputRefsRef.current[ajuste.id] || null,
                                                                    } as React.RefObject<HTMLInputElement>
                                                                }
                                                                searchResults={searchResults[ajuste.id] || []}
                                                                loadingSearch={loadingSearch[ajuste.id] || false}
                                                                onSelectProduct={(producto) => {
                                                                    seleccionarProducto(ajuste.id, producto);
                                                                }}
                                                                visible={showDropdown[ajuste.id] || false}
                                                            />
                                                        </div>
                                                    )}
                                                </td>
                                                {/* 📥/📤 MOVIMIENTO - ENTRADA O SALIDA - INTERACTIVO */}
                                                <td className="px-2 py-1.5 text-center">
                                                    <div className="mb-2 flex justify-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                // Usar actualizarFila para ejecutar el recálculo automático
                                                                actualizarFila(ajuste.id, 'tipo_ajuste', 'entrada');
                                                            }}
                                                            className={`rounded px-2 py-0.5 text-[11px] font-semibold transition ${ajuste.tipo_ajuste === 'entrada'
                                                                    ? 'bg-green-500 text-white'
                                                                    : 'bg-slate-200 text-slate-700 hover:bg-green-100 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-green-900/30'
                                                                }`}
                                                            title="Selecciona ENTRADA"
                                                        >
                                                            📥 ENTRADA
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                // Usar actualizarFila para ejecutar el recálculo automático
                                                                actualizarFila(ajuste.id, 'tipo_ajuste', 'salida');
                                                            }}
                                                            className={`rounded px-2 py-0.5 text-[11px] font-semibold transition ${ajuste.tipo_ajuste === 'salida'
                                                                    ? 'bg-red-500 text-white'
                                                                    : 'bg-slate-200 text-slate-700 hover:bg-red-100 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-red-900/30'
                                                                }`}
                                                            title="Selecciona SALIDA"
                                                        >
                                                            📤 SALIDA
                                                        </button>
                                                    </div>
                                                </td>

                                                {/* Stock Actual */}
                                                <td className="px-2 py-1.5">
                                                    <div className="text-[13px] font-medium dark:text-slate-200">
                                                        <div className="font-semibold text-blue-600 dark:text-blue-400">
                                                            {ajuste.cantidad_actual.toFixed(2)}
                                                        </div>
                                                        {ajuste.producto && (
                                                            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                                                📦 Disp: {parseFloat(ajuste.producto.cantidad_disponible || 0).toFixed(2)}
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Cantidad Ajuste */}
                                                <td className="px-2 py-1.5">
                                                    <Input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={ajuste.cantidad_ajuste || ''}
                                                        onChange={(e) => {
                                                            const valor = e.target.value.trim();
                                                            // Convertir a número, permitiendo decimales
                                                            const numero = valor === '' ? 0 : parseFloat(valor) || 0;
                                                            actualizarFila(ajuste.id, 'cantidad_ajuste', numero);
                                                        }}
                                                        onFocus={(e) => {
                                                            // ✅ Seleccionar todo el texto al hacer foco
                                                            e.target.select();
                                                        }}
                                                        className="h-8 w-full text-sm text-right tabular-nums"$1
                                                    />
                                                </td>

                                                {/* Stock Nuevo */}
                                                <td className="bg-blue-50/70 px-2 py-1.5 text-[13px] font-semibold tabular-nums dark:bg-blue-950/40 dark:text-blue-100">
                                                    {ajuste.cantidad_nueva.toFixed(2)}
                                                </td>

                                                {/* ✅ REMOVIDA: Columna de Observación - ahora es general */}

                                                {/* Acción */}
                                                <td className="px-2 py-1.5 text-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => eliminarFila(ajuste.id)}
                                                        className="text-red-600 hover:text-red-900"
                                                    >
                                                        <Trash2 size={18} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Resumen */}
                            {ajustes.length > 0 && (
                                <div className="grid grid-cols-3 gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                                    <div>
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Productos</p>
                                        <p className="text-lg font-semibold tabular-nums dark:text-slate-100">{resumen.totalProductos}</p>
                                    </div>
                                    <div>
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Entradas</p>
                                        <p className="text-lg font-semibold tabular-nums text-green-600 dark:text-green-400">+{resumen.entradas}</p>
                                    </div>
                                    <div>
                                        <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Salidas</p>
                                        <p className="text-lg font-semibold tabular-nums text-red-600 dark:text-red-400">-{resumen.salidas}</p>
                                    </div>
                                </div>
                            )}

                            {/* Botones */}
                            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                                {/* <Button type="button" onClick={agregarFila} variant="outline" disabled={!almacenSeleccionado}>
                                    <Plus size={18} className="mr-2" />
                                    Agregar Fila
                                </Button> */}

                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        setAjustes([]);
                                        setAlmacenSeleccionado('');
                                    }}
                                >
                                    <XCircle size={18} className="mr-2" />
                                    Cancelar
                                </Button>
                                {/* <Button type="button" variant="outline" onClick={abrirOpcionesImpresion} disabled={ajustes.length === 0}>
                                        <FileText size={18} className="mr-2" />
                                        Opciones de Salida
                                    </Button> */}
                                <Button type="submit" size="sm" className="h-8" disabled={isSubmitting || ajustes.length === 0}>
                                    <Save size={18} className="mr-2" />
                                    {isSubmitting ? 'Procesando...' : 'Guardar Ajustes'}
                                </Button>
                                <div className="flex gap-3">
                                </div>
                            </div>
                        </form>
                    </div>
                )}

                {/* Mensaje cuando no hay almacén seleccionado */}
                {!almacenSeleccionado && (
                    <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
                        <p>Selecciona un almacén para comenzar a realizar ajustes</p>
                    </div>
                )}

                {/* Modal de opciones de salida/impresión */}
                <OutputSelectionModal
                    isOpen={isModalOpen}
                    onClose={cerrarModalImpresion}
                    documentoId={ajusteInventarioId || 0}
                    tipoDocumento="ajuste"
                    documentoInfo={{
                        numero: `${ajustesGuardadosRef.current.length} ajuste(s)`,
                        fecha: new Date().toLocaleDateString('es-ES'),
                    }}
                />
            </div>
        </AppLayout>
    );
}
