import React, { useState, useCallback } from 'react';
import AppLayout from '@/layouts/app-layout';
import { Head, usePage, router } from '@inertiajs/react';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { useAuth } from '@/application/hooks/use-auth';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table';
import type {
    TipoMerma
} from '@/domain/entities/mermas-inventario';
import type { Almacen } from '@/domain/entities/almacenes';

// ProductoInventario not needed - using Producto from productos.ts instead
import { useTipoMermas } from '@/stores/useTipoMermas';
import { TipoMermaCrudModal } from '@/presentation/components/Inventario/TipoMermaCrudModal';
import { EstadoMermaCrudModal } from '@/presentation/components/Inventario/EstadoMermaCrudModal';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import {
    Search,
    Package,
    Trash2,
    Save,
    X,
    AlertTriangle
} from 'lucide-react';
import { NotificationService } from '@/infrastructure/services/notification.service';
import { formatCurrencyMinimalDecimals } from '@/lib/utils';

interface PageProps extends InertiaPageProps {
    almacenes: Almacen[];
}

interface Lote {
    id: number;
    numero: string;
    fecha_vencimiento?: string;
    cantidad_disponible: number;
}

interface ProductoMermaForm {
    producto_id: number;
    nombre: string;
    codigo: string;
    stock_actual: number;
    cantidad: number | ''; // '' mientras el usuario borra para escribir otro valor
    costo_unitario?: number | '';
    observaciones?: string;
    stock_producto_id?: number;
    lote_numero?: string;
    lote_cantidad_disponible?: number;
    lotes?: Lote[];
    producto?: any; // Referenced in the component
}

// Muestra solo los decimales necesarios (10 → "10", 2.5 → "2,5"), hasta 6 para productos fraccionados
const formatCantidad = (valor: unknown) =>
    new Intl.NumberFormat('es-BO', { maximumFractionDigits: 6 }).format(Number(valor) || 0);

// Costo a 2 decimales (6.666667 → 6.67). Si es menor a 0.01 (productos fraccionados) se conservan hasta 6
const redondearCosto = (valor: unknown): number => {
    const numero = Number(valor) || 0;
    const centavos = Math.round(numero * 100) / 100;
    return centavos === 0 && numero > 0 ? Number(numero.toFixed(6)) : centavos;
};

const RegistrarMermaPage: React.FC = () => {
    const { tipos, fetchTipos } = useTipoMermas();
    React.useEffect(() => { fetchTipos(); }, [fetchTipos]);
    const [openTipoModal, setOpenTipoModal] = useState(false);
    const [openEstadoModal, setOpenEstadoModal] = useState(false);
    const { props } = usePage<PageProps>();
    const { almacenes } = props;
    const { can } = useAuth();

    const [formData, setFormData] = useState({
        almacen_id: '',
        tipo_merma: '' as TipoMerma | '',
        motivo: '',
        observaciones: ''
    });

    const [productos, setProductos] = useState<ProductoMermaForm[]>([]);
    const [busquedaProducto, setBusquedaProducto] = useState('');
    const [productosDisponibles, setProductosDisponibles] = useState<any[]>([]);
    const [cargandoProductos, setCargandoProductos] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [mostrarModalImpresion, setMostrarModalImpresion] = useState(false);
    const [mermaParaImprimir, setMermaParaImprimir] = useState<any | null>(null);

    const breadcrumbs = [
        {
            title: 'Inventario',
            href: '/inventario',
        },
        {
            title: 'Mermas',
            href: '/inventario/mermas',
        },
        {
            title: 'Registrar Merma',
            href: '/inventario/mermas/registrar',
        },
    ];

    const buscarProductos = useCallback(async (termino: string) => {
        if (!termino.trim() || !formData.almacen_id) {
            setProductosDisponibles([]);
            return;
        }

        setCargandoProductos(true);
        try {
            const params = new URLSearchParams();
            params.append('busqueda', termino);
            params.append('almacen_id', formData.almacen_id);
            params.append('rango_stock', 'todos');
            params.append('ordenamiento', 'producto');

            console.log('📤 [MERMAS] Enviando búsqueda:', {
                url: `/api/inventario/stock-filtrado?${params.toString()}`,
                parametros: {
                    busqueda: termino,
                    almacen_id: formData.almacen_id,
                    rango_stock: 'todos',
                    ordenamiento: 'producto'
                }
            });

            const response = await fetch(`/api/inventario/stock-filtrado?${params.toString()}`);
            const data = await response.json();

            console.log('📥 [MERMAS] Respuesta recibida:', data);

            if (data.success && Array.isArray(data.data)) {
                // ✅ Agregación automática de stocks sin considerar lotes
                const productosFormatados = data.data.map((stock: any) => ({
                    id: stock.producto_id,
                    nombre: stock.producto_nombre,
                    codigo: stock.producto_codigo_barra || stock.producto_sku || stock.producto_codigo,
                    stock_actual: stock.cantidad,
                    precio_venta: stock.precio_venta || 0,
                    es_fraccionado: stock.es_fraccionado || false,
                    unidad_medida_nombre: stock.unidad_medida_nombre || 'Unidades'
                }));

                console.log('✅ [MERMAS] Productos encontrados:', productosFormatados);

                // Si hay un solo resultado, agregarlo automáticamente
                if (productosFormatados.length === 1) {
                    const producto = productosFormatados[0];
                    console.log('🎯 [MERMAS] Un solo resultado encontrado, cargando lotes...');
                    obtenerYAgregarProducto(producto);
                } else {
                    setProductosDisponibles(productosFormatados);
                }
            } else {
                console.warn('⚠️ [MERMAS] No se encontraron resultados o error en respuesta:', data.message);
                setProductosDisponibles([]);
            }
        } catch (error) {
            console.error('❌ [MERMAS] Error al buscar productos:', error);
            setProductosDisponibles([]);
        } finally {
            setCargandoProductos(false);
        }
    }, [formData.almacen_id]);

    // Preselección desde la URL (p. ej. desde Control de Vencimientos): ?almacen_id=&buscar=
    // La búsqueda se lanza cuando el almacén ya está cargado; si hay un solo resultado se agrega sola.
    const busquedaDesdeUrlRef = React.useRef<string | null>(null);
    React.useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const almacenUrl = params.get('almacen_id');
        const buscarUrl = params.get('buscar');
        if (almacenUrl) setFormData(prev => ({ ...prev, almacen_id: almacenUrl }));
        if (buscarUrl) {
            busquedaDesdeUrlRef.current = buscarUrl;
            setBusquedaProducto(buscarUrl);
        }
    }, []);
    React.useEffect(() => {
        if (formData.almacen_id && busquedaDesdeUrlRef.current) {
            const termino = busquedaDesdeUrlRef.current;
            busquedaDesdeUrlRef.current = null;
            buscarProductos(termino);
        }
    }, [formData.almacen_id, buscarProductos]);

    const obtenerLotesProducto = async (productoId: number): Promise<Lote[]> => {
        try {
            const response = await fetch(`/api/inventario/lotes?producto_id=${productoId}&almacen_id=${formData.almacen_id}`);
            const data = await response.json();

            console.log('📥 [MERMAS] Lotes obtenidos:', data);

            if (data.success && Array.isArray(data.data)) {
                return data.data.map((lote: any) => ({
                    id: lote.id,
                    numero: lote.numero,
                    fecha_vencimiento: lote.fecha_vencimiento,
                    cantidad_disponible: lote.cantidad || 0
                }));
            }
            return [];
        } catch (error) {
            console.error('❌ [MERMAS] Error al obtener lotes:', error);
            return [];
        }
    };

    const obtenerYAgregarProducto = async (producto: any) => {
        const lotes = await obtenerLotesProducto(producto.id);
        agregarProducto(producto, lotes);
    };

    const agregarProducto = (producto: any, lotes: Lote[] = []) => {
        const productoExistente = productos.find(p => p.producto_id === producto.id);
        if (productoExistente) {
            NotificationService.error('Este producto ya está agregado');
            return;
        }

        console.log('✅ [MERMAS] Agregando producto:', {
            producto: producto.nombre,
            stock_actual: producto.stock_actual,
            lotes: lotes.length
        });

        const loteInicial = lotes.length > 0 ? lotes[0] : undefined;

        setProductos(prev => [...prev, {
            producto_id: producto.id,
            nombre: producto.nombre,
            codigo: producto.codigo,
            stock_actual: producto.stock_actual,
            cantidad: 1,
            costo_unitario: redondearCosto(producto.precio_venta),
            observaciones: '',
            stock_producto_id: loteInicial?.id,
            lote_numero: loteInicial?.numero,
            lote_cantidad_disponible: loteInicial?.cantidad_disponible,
            lotes: lotes
        }]);

        setBusquedaProducto('');
        setProductosDisponibles([]);
    };

    const eliminarProducto = (index: number) => {
        setProductos(prev => prev.filter((_, i) => i !== index));
    };

    const actualizarProducto = (index: number, campo: keyof ProductoMermaForm, valor: string | number) => {
        setProductos(prev => prev.map((producto, i) =>
            i === index ? { ...producto, [campo]: valor } : producto
        ));
    };

    const validarFormulario = (): boolean => {
        if (!formData.almacen_id) {
            NotificationService.error('Debe seleccionar un almacén');
            return false;
        }

        if (!formData.tipo_merma) {
            NotificationService.error('Debe seleccionar el tipo de merma');
            return false;
        }

        if (productos.length === 0) {
            NotificationService.error('Debe agregar al menos un producto');
            return false;
        }

        for (const producto of productos) {
            if (!(Number(producto.cantidad) > 0)) {
                NotificationService.error(`La cantidad del producto ${producto.nombre} debe ser mayor a 0`);
                return false;
            }

            if (producto.lotes && producto.lotes.length > 0 && !producto.stock_producto_id) {
                NotificationService.error(`Debe seleccionar un lote para el producto ${producto.nombre}`);
                return false;
            }
        }

        return true;
    };

    const registrarMerma = async () => {
        if (!validarFormulario()) return;

        setGuardando(true);
        try {
            const response = await fetch('/inventario/mermas/registrar', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({
                    ...formData,
                    productos: productos.map((item) => ({
                        producto_id: item.producto_id,
                        stock_producto_id: item.stock_producto_id,
                        cantidad: Number(item.cantidad),
                        costo_unitario: Number(item.costo_unitario) || 0,
                        observaciones: item.observaciones
                    }))
                }),
            });

            const result = await response.json();

            console.log('📤 [Registrar Merma] Respuesta recibida:', result);

            if (result.success && result.data) {
                NotificationService.success(result.message || 'Merma registrada exitosamente');
                // Capture merma data and open modal for printing
                // Backend returns: { merma_inventario_id, numero_merma, movimientos, costo_total, cantidad_productos }
                const mermaData = {
                    id: result.data.merma_inventario_id,
                    numero: result.data.numero_merma,
                    fecha: new Date().toISOString(),
                    ...result.data
                };

                console.log('✅ [Registrar Merma] Merma creada con ID:', mermaData.id, 'Número:', mermaData.numero);
                setMermaParaImprimir(mermaData);
                setMostrarModalImpresion(true);
            } else {
                NotificationService.error(result.message || 'Error al registrar merma');
            }
        } catch {
            NotificationService.error('Error al procesar la solicitud');
        } finally {
            setGuardando(false);
        }
    };

    const calcularTotalCosto = () => {
        return productos.reduce((total, producto) => {
            const costo = (Number(producto.costo_unitario) || 0) * (Number(producto.cantidad) || 0);
            return total + costo;
        }, 0);
    };

    if (!can('inventario.mermas.registrar')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso Denegado" />
                <div className="text-center py-6">
                    <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">
                        Acceso Denegado
                    </h3>
                    <p className="text-slate-500 dark:text-slate-400 mt-2">
                        No tienes permisos para registrar mermas.
                    </p>
                </div>
            </AppLayout>
        );
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Registrar Merma" />

            <TipoMermaCrudModal open={openTipoModal} onOpenChange={setOpenTipoModal} />
            <EstadoMermaCrudModal open={openEstadoModal} onOpenChange={setOpenEstadoModal} />

            <div className="flex flex-col gap-3 p-3">
                {/* Header */}
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                            Registrar Merma
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Registrar productos perdidos, dañados o vencidos
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8"
                            onClick={() => router.visit('/inventario/mermas')}
                        >
                            <X className="w-4 h-4" />
                            <span className="ml-2">Cancelar</span>
                        </Button>
                        <Button
                            onClick={registrarMerma}
                            size="sm"
                            className="h-8"
                            disabled={guardando}
                        >
                            <Save className="w-4 h-4" />
                            <span className="ml-2">
                                {guardando ? 'Registrando...' : 'Registrar Merma'}
                            </span>
                        </Button>
                    </div>
                </div>
                {/* <div className="flex gap-2 mb-2">
                    <Button type="button" variant="secondary" onClick={() => setOpenTipoModal(true)}>
                        Gestionar Tipos de Merma
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setOpenEstadoModal(true)}>
                        Gestionar Estados de Merma
                    </Button>
                </div> */}

                {/* Formulario Principal */}
                <div className="space-y-3">

                    {/* Información General */}
                    <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                            Información General
                        </h3>

                        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                            <div>
                                <Label htmlFor="almacen">Almacén *</Label>
                                <select
                                    id="almacen"
                                    value={formData.almacen_id}
                                    onChange={(e) => {
                                        setFormData(prev => ({
                                            ...prev,
                                            almacen_id: e.target.value
                                        }));
                                        // Limpiar productos cuando cambie el almacén
                                        setProductos([]);
                                        setBusquedaProducto('');
                                        setProductosDisponibles([]);
                                    }}
                                    className="flex h-8 w-full rounded-md border border-input bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2.5 py-1 text-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700"
                                >
                                    <option value="">Seleccionar almacén</option>
                                    {almacenes.map(almacen => (
                                        <option key={almacen.id} value={almacen.id}>
                                            {almacen.nombre}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <Label htmlFor="tipo_merma">Tipo de Merma *</Label>
                                <select
                                    id="tipo_merma"
                                    value={formData.tipo_merma}
                                    onChange={(e) => setFormData(prev => {
                                        // El motivo sigue al tipo mientras el usuario no lo haya escrito a mano
                                        const labelAnterior = tipos.find(t => t.clave === prev.tipo_merma)?.label ?? '';
                                        const labelNuevo = tipos.find(t => t.clave === e.target.value)?.label ?? '';
                                        const motivoAutomatico = !prev.motivo.trim() || prev.motivo === labelAnterior;
                                        return {
                                            ...prev,
                                            tipo_merma: e.target.value as TipoMerma,
                                            motivo: motivoAutomatico ? labelNuevo : prev.motivo,
                                        };
                                    })}
                                    className="flex h-8 w-full rounded-md border border-input bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2.5 py-1 text-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700"
                                >
                                    <option value="">Seleccionar tipo</option>
                                    {tipos.map(tipo => (
                                        <option key={tipo.clave} value={tipo.clave}>
                                            {tipo.label} - {tipo.descripcion}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <Label htmlFor="motivo">Motivo Específico</Label>
                                <Input
                                    id="motivo"
                                    type="text"
                                    value={formData.motivo}
                                    onChange={(e) => setFormData(prev => ({
                                        ...prev,
                                        motivo: e.target.value
                                    }))}
                                    placeholder="Opcional: si lo dejas vacío se usa el tipo de merma"
                                />
                            </div>

                        </div>
                        <div className="md:col-span-2">
                            <Label htmlFor="observaciones">Observaciones</Label>
                            <textarea
                                id="observaciones"
                                value={formData.observaciones}
                                onChange={(e) => setFormData(prev => ({
                                    ...prev,
                                    observaciones: e.target.value
                                }))}
                                className="flex w-full rounded-md border border-input bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 text-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700"
                                placeholder="Observaciones adicionales..."
                            />
                        </div>

                        {/* Quien puede aprobar (manager, MANAGER_TIENDA) registra la merma ya aprobada */}
                        {formData.tipo_merma && tipos.find(t => t.clave === formData.tipo_merma)?.requiere_aprobacion && !can('inventario.mermas.aprobar') && (
                            <div className="mt-3 p-2.5 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-md">
                                <div className="flex items-center">
                                    <AlertTriangle className="w-5 h-5 text-yellow-600 dark:text-yellow-400 mr-2" />
                                    <p className="text-sm text-yellow-800 dark:text-yellow-200">
                                        <strong>Nota:</strong> Este tipo de merma requiere aprobación del supervisor. El stock se descontará cuando sea aprobada.
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Productos */}
                    <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                            Productos con Merma
                        </h3>

                        {/* Búsqueda de productos */}
                        {formData.almacen_id && (
                            <div className="mb-6">
                                <Label htmlFor="busqueda-producto">Buscar producto para agregar</Label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
                                        <Input
                                            id="busqueda-producto"
                                            type="text"
                                            placeholder="Buscar por nombre, SKU o código..."
                                            value={busquedaProducto}
                                            onChange={(e) => setBusquedaProducto(e.target.value)}
                                            onKeyPress={(e) => {
                                                if (e.key === 'Enter') {
                                                    buscarProductos(busquedaProducto);
                                                }
                                            }}
                                            className="h-8 pl-9 text-sm dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700"
                                        />
                                    </div>
                                    <Button
                                        type="button"
                                        onClick={() => buscarProductos(busquedaProducto)}
                                        disabled={cargandoProductos || !busquedaProducto.trim()}
                                    >
                                        {cargandoProductos ? 'Buscando...' : 'Buscar'}
                                    </Button>
                                </div>

                                {/* Resultados de búsqueda */}
                                {productosDisponibles.length > 0 && (
                                    <div className="absolute z-10 w-full mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md shadow-lg max-h-60 overflow-y-auto">
                                        {productosDisponibles.map((producto) => (
                                            <button
                                                key={producto.id}
                                                onClick={() => obtenerYAgregarProducto(producto)}
                                                className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-700 border-b border-slate-100 dark:border-slate-700 last:border-b-0"
                                            >
                                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                                    {producto.nombre}
                                                </div>
                                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                                    ID: {producto.id} | Código: {producto.codigo} | Stock: {formatCantidad(producto.stock_actual)}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {cargandoProductos && (
                                    <div className="text-center py-2 text-sm text-slate-500 dark:text-slate-400">
                                        Buscando productos...
                                    </div>
                                )}
                            </div>
                        )}


                        {!formData.almacen_id && (
                            <div className="text-center py-6">
                                <Package className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                                <p className="text-slate-500 dark:text-slate-400">
                                    Selecciona un almacén para buscar productos
                                </p>
                            </div>
                        )}

                        {/* Lista de productos agregados */}
                        {/* Sin productos: sin almacén ya se muestra el aviso del buscador, no hace falta la tabla vacía */}
                        {productos.length === 0 ? (
                            formData.almacen_id ? (
                                <div className="text-center py-6">
                                    <Package className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                                    <p className="text-slate-500 dark:text-slate-400">
                                        No hay productos agregados
                                    </p>
                                    <p className="text-xs text-slate-400 dark:text-slate-500">
                                        Usa el buscador para agregar productos con merma
                                    </p>
                                </div>
                            ) : null
                        ) : (
                            <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
                                <Table className="[&_th]:h-8 [&_th]:px-2 [&_th]:text-[11px] [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-slate-500 [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-[13px]">
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-16">ID</TableHead>
                                            <TableHead>Producto</TableHead>
                                            <TableHead className="text-right">Stock</TableHead>
                                            <TableHead>Lote</TableHead>
                                            <TableHead className="w-28">Cantidad *</TableHead>
                                            <TableHead className="w-28">Costo Unit.</TableHead>
                                            <TableHead className="text-right">Subtotal</TableHead>
                                            <TableHead className="w-12" />
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {productos.map((producto, index) => (
                                            <TableRow key={index}>
                                                <TableCell className="font-mono text-slate-500 dark:text-slate-400">
                                                    {can('productos.manage') ? (
                                                        <a
                                                            href={`/productos/${producto.producto_id}/edit`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="text-blue-600 hover:underline dark:text-blue-400"
                                                            title="Abrir producto en otra pestaña"
                                                        >
                                                            {producto.producto_id}
                                                        </a>
                                                    ) : (
                                                        producto.producto_id
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="font-medium text-slate-900 dark:text-slate-100">{producto.nombre}</div>
                                                    <div className="text-xs text-slate-500 dark:text-slate-400">{producto.codigo}</div>
                                                </TableCell>
                                                <TableCell className="text-right whitespace-nowrap">
                                                    <div>{formatCantidad(producto.stock_actual)}</div>
                                                    {producto.stock_producto_id && producto.lote_cantidad_disponible !== undefined && (
                                                        <div className="text-xs text-blue-600 dark:text-blue-400">
                                                            Lote: {formatCantidad(producto.lote_cantidad_disponible)}
                                                        </div>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    {producto.lotes && producto.lotes.length > 0 ? (
                                                        <select
                                                            value={producto.stock_producto_id || ''}
                                                            onChange={(e) => {
                                                                const stockProductoId = parseInt(e.target.value);
                                                                // Dentro del callback TypeScript no conserva el estrechamiento de producto.lotes
                                                                const lote = (producto.lotes ?? []).find((l: Lote) => l.id === stockProductoId);
                                                                if (lote) {
                                                                    actualizarProducto(index, 'stock_producto_id', stockProductoId);
                                                                    actualizarProducto(index, 'lote_numero', lote.numero);
                                                                    actualizarProducto(index, 'lote_cantidad_disponible', lote.cantidad_disponible);
                                                                }
                                                            }}
                                                            className="flex h-8 w-full min-w-32 rounded-md border border-input bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2 py-1 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring dark:border-slate-700"
                                                        >
                                                            <option value="">Seleccionar lote</option>
                                                            {producto.lotes.map((lote: Lote) => (
                                                                <option key={lote.id} value={lote.id}>
                                                                    {lote.numero}
                                                                    {lote.fecha_vencimiento && ` (Vence: ${new Date(lote.fecha_vencimiento).toLocaleDateString('es-BO')})`}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    ) : (
                                                        <span className="text-slate-400">—</span>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <Input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={producto.cantidad}
                                                        onChange={(e) => actualizarProducto(index, 'cantidad', e.target.value === '' ? '' : Number(e.target.value))}
                                                        className="h-8 w-24 text-sm dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700"
                                                    />
                                                </TableCell>
                                                <TableCell>
                                                    <Input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={producto.costo_unitario ?? ''}
                                                        onChange={(e) => actualizarProducto(index, 'costo_unitario', e.target.value === '' ? '' : Number(e.target.value))}
                                                        className="h-8 w-24 text-sm dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700"
                                                        placeholder="0.00"
                                                    />
                                                </TableCell>
                                                <TableCell className="text-right font-semibold text-green-600 dark:text-green-400 whitespace-nowrap">
                                                    {formatCurrencyMinimalDecimals((Number(producto.cantidad) || 0) * (Number(producto.costo_unitario) || 0))}
                                                </TableCell>
                                                <TableCell>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => eliminarProducto(index)}
                                                        className="text-red-600 border-red-600 hover:bg-red-50 dark:text-red-400 dark:border-red-700 dark:hover:bg-red-900/20"
                                                        title="Quitar producto"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                    {productos.length > 0 && (
                                        <TableFooter>
                                            <TableRow>
                                                <TableCell colSpan={4} className="text-right font-medium">Total</TableCell>
                                                <TableCell className="font-medium">
                                                    {formatCantidad(productos.reduce((total, producto) => total + (Number(producto.cantidad) || 0), 0))}
                                                </TableCell>
                                                <TableCell />
                                                <TableCell className="text-right font-semibold whitespace-nowrap">
                                                    {formatCurrencyMinimalDecimals(calcularTotalCosto())}
                                                </TableCell>
                                                <TableCell />
                                            </TableRow>
                                        </TableFooter>
                                    )}
                                </Table>
                            </div>
                        )}
                    </div>

                    <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                            Resumen de Merma
                        </h3>

                        <div className="space-y-3">
                            <div className="flex justify-between">
                                <span className="text-xs text-slate-500 dark:text-slate-400">Almacén:</span>
                                <span className="font-medium">
                                    {formData.almacen_id
                                        ? almacenes.find(a => a.id.toString() === formData.almacen_id)?.nombre
                                        : 'No seleccionado'
                                    }
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-xs text-slate-500 dark:text-slate-400">Tipo:</span>
                                <span className="font-medium">
                                    {formData.tipo_merma
                                        ? tipos.find(t => t.clave === formData.tipo_merma)?.label ?? formData.tipo_merma
                                        : 'No seleccionado'
                                    }
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-xs text-slate-500 dark:text-slate-400">Total productos:</span>
                                <span className="font-medium">{productos.length}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-xs text-slate-500 dark:text-slate-400">Total unidades:</span>
                                <span className="font-semibold tabular-nums text-base">
                                    {formatCantidad(productos.reduce((total, producto) => total + (Number(producto.cantidad) || 0), 0))}
                                </span>
                            </div>
                            <div className="flex justify-between border-t pt-2">
                                <span className="text-xs text-slate-500 dark:text-slate-400">Costo estimado:</span>
                                <span className="font-semibold tabular-nums text-base">
                                    {formatCurrencyMinimalDecimals(calcularTotalCosto())}
                                </span>
                            </div>
                        </div>

                        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                * Los campos marcados son obligatorios
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {mostrarModalImpresion && mermaParaImprimir && (
                <OutputSelectionModal
                    isOpen={mostrarModalImpresion}
                    onClose={() => {
                        setMostrarModalImpresion(false);
                        // Redirect to mermas list after closing modal
                        router.visit('/inventario/mermas');
                    }}
                    documentoId={mermaParaImprimir.id}
                    tipoDocumento="merma"
                    documentoInfo={{
                        numero: mermaParaImprimir.numero,
                        fecha: new Date(mermaParaImprimir.fecha).toLocaleDateString('es-ES'),
                    }}
                />
            )}
        </AppLayout>
    );
};

export default RegistrarMermaPage;
