import type { CodigoBarra, Imagen, Precio, ProductoFormData, ProductoFormPageProps } from '@/domain/entities/productos';
import type { Id } from '@/domain/entities/shared';
import NotificationService from '@/infrastructure/services/notification.service';
import productosService from '@/infrastructure/services/productos.service';
import { edit as editarProducto } from '@/routes/productos';
import AppLayout from '@/layouts/app-layout';
import { Button } from '@/presentation/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/presentation/components/ui/tabs';
import { useEntitySelect } from '@/presentation/hooks/use-search-select';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import Step1DatosProducto from './steps/Step1DatosProducto';
import Step2PreciosCodigos from './steps/Step2PreciosCodigos';
import Step3Almacenes, { validarYAjustarAlmacenes } from './steps/Step3Almacenes'; // ✨ NUEVO: Almacenes y sectores
import Step3Conversiones from './steps/Step3Conversiones'; // ✨ NUEVO
import Step4Imagenes from './steps/Step4Imagenes';
import Step5PrecioRango from './steps/Step5PrecioRango'; // ✨ NUEVO
import FraccionarProductoModal from '../inventario/components/fraccionar-producto-modal'; // Fraccionar desde el formulario (solo al editar)
import TransferirProductoModal from '../inventario/components/transferir-producto-modal'; // Transferir entre almacenes desde el formulario (solo al editar)
import StepRecetaIngredientes from './steps/StepRecetaIngredientes'; // 🏭 NUEVO: Ingredientes de receta
import StepCombo from './steps/StepCombo'; // Componentes del combo y grupo opcional

// Estado del formulario tipado para evitar 'any' implícitos
// Usamos el tipo original de ProductoFormData

// Precios por defecto mejorados con tipos usando IDs
// Porcentaje de interés global recibido por props (opcional) se mostrará en la UI y puede ayudar a calcular precios
const initialProductoData: ProductoFormData = {
    nombre: '',
    sku: '',
    descripcion: '',
    peso: null,
    unidad_medida_id: '',
    numero: '',
    fecha_vencimiento: null,
    categoria_id: '',
    marca_id: '',
    proveedor_id: '',
    proveedor: null, // ✅ NUEVO: Campo para almacenar el objeto del proveedor
    proveedores: [],
    activo: true,
    es_fraccionado: false, // ✨ NUEVO
    es_producto_comida: false, // 🍦 NUEVO - Producto de comida/helado sin stock
    permite_venta_sin_stock: false, // ✅ NUEVO (2026-05-08) - Para servicios/inyectables en farmacias
    es_servicio: false, // Servicio sin stock (ej. comisión de transferencias)
    permite_cantidad_decimal: false,
    es_producto_adicional: false, // ✨ NUEVO - Indica si es un adicional
    puede_tener_producto_adicional: false, // ✨ NUEVO - Indica si puede tener adicionales
    stock_minimo: 3, // ✨ Valor por defecto: 3
    stock_maximo: 50,
    limite_venta: null, // ✨ NUEVO
    principio_activo: null, // ✨ NUEVO
    uso_de_medicacion: null, // ✨ NUEVO
    visible_app: true, // ✨ NUEVO - Visible en app por defecto
    es_de_produccion: false, // 🏭 NUEVO - Es producto de producción
    es_combo: false,
    combo_items: [],
    combo_grupo: { cantidad_a_llevar: 1, precio_grupo: 0 },
    precios: [{ monto: 0, tipo_precio_id: 1 }],
    codigos: [{ codigo: '' }],
    almacenes: [], // ✨ NUEVO: Stock por almacén y sector
    globalSectorId: undefined, // ✨ NUEVO: Sector global para aplicar a todos los lotes
    conversiones: [], // ✨ NUEVO
};

interface ProductoFormPagePropsExtended extends ProductoFormPageProps {
    almacenes?: Array<{ id: number; nombre: string }>;
    sectores?: Record<number | string, Array<{ value: number; label: string }>>; // ✨ NUEVO: Sectores pre-cargados
}

interface ProductoFormContenidoProps extends ProductoFormPagePropsExtended {
    onStockModificado?: () => void; // Tras fraccionar o transferir: recarga el producto
}

function ProductoFormContenido({
    producto,
    categorias,
    marcas,
    unidades,
    tipos_precio,
    configuraciones_ganancias,
    historial_precios,
    permite_productos_fraccionados, // ✨ NUEVO
    es_farmacia, // ✨ NUEVO - Indica si la empresa es farmacia
    almacenes = [], // ✨ NUEVO - Almacenes disponibles
    sectores = {}, // ✨ NUEVO - Sectores pre-cargados por almacén
    productos = [], // 🏭 NUEVO - Productos disponibles como ingredientes
    permite_vender_sin_stock = false,
    permite_productos_alquilables = false,
    permite_productos_comida = false,
    permite_productos_combo = false,
    permite_productos_adicionales = false,
    permite_productos_produccion = false,
    onStockModificado = () => {},
}: ProductoFormContenidoProps) {
    // 🔐 Obtener permisos del usuario desde Inertia
    const { auth } = usePage().props as any;
    const userPermissions = auth?.user?.permissions || [];
    // ✅ MODIFICADO: Permitir siempre editar cantidades de almacenes (sin restricción de permisos)
    const canEditStockQuantities = true;

    // 🔍 LOGS PARA DEBUG - Información completa del backend
    // console.log('='.repeat(60));
    // console.log('🎯 PRODUCTO FORM - DATOS DEL BACKEND');
    // console.log('='.repeat(60));
    // console.log('📦 Almacenes recibidos:', almacenes);
    // console.log('🏢 Sectores por almacén recibidos:', sectores);
    // console.log('💰 Tipos de precio:', tipos_precio);
    // console.log('🏭 Producto (si es edición):', producto);
    // console.log('📍 Almacenes/Sectores asignados al producto (stock_almacenes):', producto?.stock_almacenes);
    // console.log('👤 Proveedor en producto:', producto?.proveedor);
    // console.log('🆔 proveedor_id en producto:', producto?.proveedor_id);
    // console.log('✅ Permite productos fraccionados:', permite_productos_fraccionados);
    // console.log('⚕️ Es farmacia:', es_farmacia);
    // console.log('🔐 Permisos de stock:', userPermissions.filter((p: any) => p.name.includes('stock')));
    // console.log('✏️ Puede editar cantidades de stock:', canEditStockQuantities);
    // console.log('='.repeat(60));

    // Normalizadores para compatibilidad: el backend puede enviar {id,nombre,...} o {value,label,...}
    const isEditing = !!producto?.id;
    const porcentajeInteres = Number(configuraciones_ganancias?.porcentaje_interes_general ?? 0);
    // Estado para controlar el tab activo (siempre inicia en "datos")
    const [activeTab, setActiveTab] = useState<string>('datos');
    // Resumen de stock: por defecto solo el total; disponible y reservado a pedido (se recuerda)
    const [verDetalleStock, setVerDetalleStock] = useState<boolean>(() => {
        try {
            return localStorage.getItem('productos.form.verDetalleStock') === '1';
        } catch {
            return false;
        }
    });
    const cambiarVerDetalleStock = (valor: boolean) => {
        setVerDetalleStock(valor);
        try {
            localStorage.setItem('productos.form.verDetalleStock', valor ? '1' : '0');
        } catch {
            /* sin almacenamiento: solo en esta sesión */
        }
    };

    // 🎨 Estado para mostrar/ocultar panel de imágenes
    const [showImages, setShowImages] = useState<boolean>(false);

    // ✅ Estado separado para imágenes (no van en useForm por ser objetos complejos)
    const [perfilState, setPerfilState] = useState<Imagen | undefined>(producto?.perfil ?? undefined);
    const [galeriaState, setGaleriaState] = useState<Imagen[]>(producto?.galeria ?? []);
    const [imagenesToDelete, setImagenesToDelete] = useState<number[]>([]); // ✨ NUEVO: Rastrear IDs de imágenes a eliminar

    // ✨ NUEVO: Estado para stock de productos hijos
    const [stockProductosHijos, setStockProductosHijos] = useState<Record<number, number>>({});

    // 🏭 Estado separado para ingredientes de receta
    interface Ingrediente {
        producto_id: number | string;
        producto_nombre?: string;
        cantidad_requerida: number;
        unidad_medida_id?: number | string;
        unidad_nombre?: string;
    }

    // 🏭 NUEVO: Cargar ingredientes desde la receta del producto editado
    const getInitialIngredientes = (): Ingrediente[] => {
        if (!producto || !producto.receta) return [];
        return (producto.receta.ingredientes || []).map((ing: any) => ({
            producto_id: ing.producto_id,
            producto_nombre: ing.producto_nombre,
            cantidad_requerida: ing.cantidad_requerida,
            unidad_medida_id: ing.unidad_medida_id,
        }));
    };

    const [ingredientesState, setIngredientesState] = useState<Ingrediente[]>(getInitialIngredientes());

    // ✨ NUEVO: Búsqueda dinámica de categorías via API
    const buscarCategorias = useCallback(async (query: string) => {
        if (!query || query.length < 2) {
            return [];
        }

        try {
            const response = await axios.get('/api/app/categorias-crud', {
                params: {
                    q: query,
                    per_page: 20,
                },
            });

            const resultados = (response.data.data?.data || []).map((c: any) => ({
                value: c.id,
                label: c.nombre,
            }));

            console.log('✅ Categorías encontradas:', resultados);
            return resultados;
        } catch (error) {
            console.error('❌ Error buscando categorías:', error);
            return [];
        }
    }, []);

    // ✨ NUEVO: Búsqueda dinámica de marcas via API
    const buscarMarcas = useCallback(async (query: string) => {
        if (!query || query.length < 2) {
            return [];
        }

        try {
            const response = await axios.get('/api/app/marcas', {
                params: {
                    q: query,
                    per_page: 20,
                },
            });

            const resultados = (response.data.data?.data || []).map((m: any) => ({
                value: m.id,
                label: m.nombre,
            }));

            console.log('✅ Marcas encontradas:', resultados);
            return resultados;
        } catch (error) {
            console.error('❌ Error buscando marcas:', error);
            return [];
        }
    }, []);

    // 🏭 NUEVO: Convertir productos de props al formato esperado
    const productosDisponibles = Array.isArray(productos) ? (productos as any[]).map((p: any) => ({ id: p.id, nombre: p.nombre })) : [];

    // 🔍 DEBUG
    useEffect(() => {
        console.log('📦 Productos recibidos en form.tsx:', productos);
        console.log('📦 Productos disponibles convertidos:', productosDisponibles);
    }, [productos]);

    const DRAFT_KEY = 'producto_form_draft_v1';

    // 🏭 NUEVO: Obtener unidad de medida "UN" por defecto
    const unidadUNId = (unidades as any[])?.find((u: any) => u.codigo === 'UN')?.id || '';

    // Configurar hooks de búsqueda para cada entidad
    // ✨ categoriasSelect y marcasSelect ya no se usan - búsqueda dinámica via buscarCategorias y buscarMarcas

    const unidadesSelect = useEntitySelect(unidades, {
        searchFields: ['nombre', 'codigo'],
        descriptionField: 'codigo',
    });

    // 🏭 NUEVO: Datos iniciales con unidad "UN" por defecto
    const getInitialData = (): ProductoFormData => ({
        ...initialProductoData,
        unidad_medida_id: unidadUNId, // Usar "UN" por defecto
    });

    const { data, setData, processing, errors, recentlySuccessful, clearErrors, reset } = useForm<ProductoFormData>(
        producto
            ? {
                  nombre: producto.nombre,
                  sku: producto.sku ?? '',
                  descripcion: producto.descripcion ?? '',
                  peso: producto.peso ?? null,
                  unidad_medida_id: producto.unidad_medida_id ? Number(producto.unidad_medida_id) : '',
                  numero: '',
                  fecha_vencimiento: null,
                  categoria_id: producto.categoria_id ? Number(producto.categoria_id) : '',
                  marca_id: producto.marca_id ? Number(producto.marca_id) : '',
                  proveedor_id: producto.proveedor_id ? Number(producto.proveedor_id) : '',
                  proveedor: producto.proveedor || null, // ✅ NUEVO: Incluir objeto del proveedor para el displayValue
                  proveedores: (producto as { proveedores?: ProductoFormData['proveedores'] }).proveedores ?? [],
                  activo: producto.activo ?? true,
                  es_fraccionado: producto.es_fraccionado ?? false, // ✨ NUEVO
                  es_producto_comida: producto.es_producto_comida ?? false, // 🍦 NUEVO - Producto de comida/helado
                  permite_venta_sin_stock: producto.permite_venta_sin_stock ?? false, // ✅ NUEVO (2026-05-08) - Para servicios/inyectables en farmacias
                  es_servicio: (producto as { es_servicio?: boolean }).es_servicio ?? false,
                  permite_cantidad_decimal: producto.permite_cantidad_decimal ?? false,
                  es_producto_adicional: producto.es_producto_adicional ?? false, // ✨ NUEVO - Indica si es un adicional
                  puede_tener_producto_adicional: producto.puede_tener_producto_adicional ?? false, // ✨ NUEVO - Indica si puede tener adicionales
                  stock_minimo: producto.stock_minimo ?? 0,
                  stock_maximo: producto.stock_maximo ?? 50,
                  limite_venta: producto.limite_venta ?? null, // ✨ NUEVO
                  principio_activo: producto.principio_activo ?? null, // ✨ NUEVO
                  uso_de_medicacion: producto.uso_de_medicacion ?? null, // ✨ NUEVO
                  visible_app: producto.visible_app ?? true, // ✨ NUEVO - Visible en app
                  es_de_produccion: producto.es_de_produccion ?? false, // 🏭 NUEVO - Es producto de producción
                  es_combo: Boolean((producto as any).es_combo),
                  combo_items: (producto as any).combo_items ?? [],
                  combo_grupo: (producto as any).combo_grupo ?? initialProductoData.combo_grupo,
                  precios: Array.isArray(producto.precios) && producto.precios.length > 0 ? producto.precios : initialProductoData.precios,
                  codigos: producto.codigos?.length ? producto.codigos : [{ codigo: '' }],
                  almacenes: producto.stock_almacenes?.length ? producto.stock_almacenes.map((a: any) => ({
                      ...a,
                      stock: a.cantidad, // ✨ MAPEAR: Cantidad → Stock (para compatibilidad con Step3Almacenes)
                  })) : [], // ✨ NUEVO
                  // ✨ CORREGIDO (2026-09-08): Inicializar globalSectorId desde el primer almacén con sector
                  globalSectorId: producto.stock_almacenes?.find((a: any) => a.sector_id)?.sector_id,
                  conversiones: producto.conversiones?.length ? producto.conversiones : [], // ✨ NUEVO
                  stock_limites: producto.stock_limites || {}, // ✨ NUEVO: Incluir límites de stock desde el backend
              }
            : getInitialData(),
    );

    console.log('💾 useForm data inicializada:', data);
    // console.log('🆔 proveedor_id en data del useForm:', data.proveedor_id);

    // Autosave: restaurar borrador en carga inicial (solo creación)
    // Nota: Siempre abre en el tab "datos", solo restaura los datos del formulario
    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }
        if (isEditing) {
            return;
        }
        try {
            const raw = localStorage.getItem(DRAFT_KEY);
            if (!raw) {
                return;
            }
            const draftUnknown = JSON.parse(raw) as unknown;
            if (!draftUnknown || typeof draftUnknown !== 'object') {
                return;
            }
            const draft = draftUnknown as Record<string, unknown>;
            // NO restauramos el tab, siempre iniciamos en "datos"
            const restoredData = draft.data as Record<string, unknown> | undefined;
            if (restoredData && typeof restoredData === 'object') {
                try {
                    const set = setData as unknown as (key: string, value: unknown) => void;
                    Object.entries(restoredData).forEach(([k, v]) => {
                        set(k, v);
                    });
                } catch (err) {
                    console.warn('No se pudo restaurar completamente el borrador', err);
                }
                // Borrador restaurado silenciosamente
            }
        } catch (e) {
            console.warn('Borrador inválido, se ignora.', e);
        }
    }, [isEditing, setData]);

    // Autosave: guardar borrador al cambiar datos o tab (solo creación)
    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }
        if (isEditing) {
            return;
        }
        try {
            const payload = { activeTab, data, ts: Date.now() };
            const replacer = (key: string, value: unknown) => (key === 'file' ? undefined : value);
            // Omitimos cualquier propiedad llamada "file" (File/Blob) para evitar errores de serialización
            localStorage.setItem(DRAFT_KEY, JSON.stringify(payload, replacer as unknown as (this: unknown, key: string, value: unknown) => unknown));
        } catch (err) {
            console.warn('No se pudo guardar el borrador', err);
        }
    }, [data, activeTab, isEditing, setData]);

    // Mostrar notificaciones de éxito
    useEffect(() => {
        if (recentlySuccessful) {
            NotificationService.success(isEditing ? 'Producto actualizado correctamente' : 'Producto creado correctamente');
        }
    }, [recentlySuccessful, isEditing]);

    // ✅ Mostrar errores de validación como toast
    useEffect(() => {
        if (errors.precios) {
            NotificationService.error(`❌ Error en Precios:\n${errors.precios}`);
            setActiveTab('precios');
        } else if (Object.keys(errors).length > 0) {
            const firstError = Object.values(errors)[0] as string;
            NotificationService.error(`❌ ${firstError}`);
        }
    }, [errors]);

    // 🏢 NUEVO: Auto-agregar primer almacén al crear producto nuevo
    useEffect(() => {
        if (!isEditing && (!data.almacenes || data.almacenes.length === 0) && almacenes.length > 0) {
            // Usar setTimeout para asegurar que la función addAlmacen esté lista
            setTimeout(() => addAlmacen(), 0);
        }
    }, [isEditing]);

    // ✨ NUEVO: Cargar stock de productos hijos cuando cambien las conversiones
    useEffect(() => {
        const cargarStockProductosHijos = async () => {
            if (!data.conversiones || data.conversiones.length === 0) {
                setStockProductosHijos({});
                return;
            }

            // Obtener IDs de productos destino
            const productIds = (data.conversiones as any[])
                .filter((conv) => conv.producto_destino_id)
                .map((conv) => conv.producto_destino_id as number);

            if (productIds.length === 0) {
                setStockProductosHijos({});
                return;
            }

            try {
                const response = await axios.get('/api/productos/stock-total', {
                    params: {
                        product_ids: productIds.join(','),
                    },
                });

                if (response.data.success && response.data.data) {
                    setStockProductosHijos(response.data.data);
                }
            } catch (error) {
                console.error('❌ Error cargando stock de productos hijos:', error);
            }
        };

        cargarStockProductosHijos();
    }, [data.conversiones]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();

        // Limpiar errores previos
        (clearErrors as unknown as () => void)();

        // ✅ VALIDACIÓN CRÍTICA: El nombre es obligatorio
        // console.log('📝 Nombre en data:', data.nombre, 'Tipo:', typeof data.nombre);

        const nombreTrimmed = data.nombre ? String(data.nombre).trim() : '';
        if (!nombreTrimmed) {
            NotificationService.error('❌ El nombre del producto es obligatorio');
            setActiveTab('datos');
            return; // ✅ IMPORTANTE: Detener aquí, no continuar
        }

        // 🏭 NUEVO: Validación de precios y ingredientes según si es producto de producción
        const preciosValidos = (data.precios || []).filter((p: Precio) => Number(p.monto) > 0);
        const esDeProduccion = data.es_de_produccion;

        // Validar ingredientes si es producto de producción
        if (esDeProduccion && ingredientesState.length === 0) {
            NotificationService.error('❌ Los productos de producción deben tener al menos un ingrediente');
            setActiveTab('ingredientes');
            return;
        }

        if (preciosValidos.length === 0) {
            // Si es de producción, los precios son opcionales (se usarán solo para cálculos internos)
            if (esDeProduccion) {
                // No mostrar advertencia, continuar directamente
            } else {
                // Para productos normales, advertir pero permitir continuar
                const confirmed = await NotificationService.confirm(
                    '⚠️ El producto no tiene ningún precio definido. No podrá venderse hasta que definas al menos un precio. ¿Deseas continuar?',
                    {
                        confirmText: 'Guardar sin precio',
                        cancelText: 'Cancelar',
                    },
                );

                if (!confirmed) {
                    setActiveTab('precios');
                    return;
                }
            }
        }

        // Combos: al menos un componente, cantidades > 0 y un obligatorio
        const comboItems = data.combo_items ?? [];
        if (data.es_combo) {
            const mensaje =
                comboItems.length === 0
                    ? 'Un combo debe tener al menos un producto'
                    : comboItems.some((i) => !(Number(i.cantidad) > 0))
                      ? 'Todos los productos del combo deben tener cantidad mayor a 0'
                      : !comboItems.some((i) => i.es_obligatorio)
                        ? 'El combo debe tener al menos un producto obligatorio'
                        : null;
            if (mensaje) {
                NotificationService.error(`❌ ${mensaje}`);
                setActiveTab('combo');
                return;
            }
        }

        // ✨ NUEVA VALIDACIÓN: Productos fraccionados deben tener conversiones
        if (data.es_fraccionado) {
            const conversiones = (data.conversiones || []) as any[];

            if (conversiones.length === 0) {
                NotificationService.error('❌ Los productos fraccionados deben tener al menos una conversión de unidades configurada');
                setActiveTab('conversiones');
                return;
            }

            // ✨ Validar que haya exactamente una conversión principal
            const conversionesPrincipales = conversiones.filter((c) => c.es_conversion_principal);
            if (conversionesPrincipales.length === 0) {
                NotificationService.error('❌ Debe marcar una conversión como principal (predeterminada)');
                setActiveTab('conversiones');
                return;
            }

            if (conversionesPrincipales.length > 1) {
                NotificationService.error('❌ Solo puede haber una conversión principal. Actualmente hay ' + conversionesPrincipales.length);
                setActiveTab('conversiones');
                return;
            }

            // ✨ Validar que todas las conversiones tengan la misma unidad_base_id y que sea igual a data.unidad_medida_id
            const unidadesBase = new Set(conversiones.map((c) => c.unidad_base_id));
            if (unidadesBase.size > 1) {
                NotificationService.error('❌ Todas las conversiones deben usar la misma unidad base');
                setActiveTab('conversiones');
                return;
            }

            const unidadBaseConversion = Array.from(unidadesBase)[0];
            if (unidadBaseConversion !== Number(data.unidad_medida_id)) {
                NotificationService.error(
                    '❌ La unidad base de las conversiones no coincide con la unidad de medida del producto. Ambas deben ser la misma.',
                );
                setActiveTab('conversiones');
                return;
            }
        }

        const formData = new FormData();

        // Campos básicos
        Object.entries({
            nombre: nombreTrimmed, // ✅ Usar el nombre ya validado y trimmed
            sku: data.sku?.trim() ?? '',
            descripcion: data.descripcion?.trim() ?? '',
            peso: data.peso ?? '',
            unidad_medida_id: data.unidad_medida_id || '',
            fecha_vencimiento: data.fecha_vencimiento ?? '',
            categoria_id: data.categoria_id || '',
            marca_id: data.marca_id || '',
            proveedor_id: data.proveedor_id || '',
            activo: data.activo ? 1 : 0,
            es_producto_comida: data.es_producto_comida ? 1 : 0, // 🍦 NUEVO - Producto de comida/helado sin stock
            permite_venta_sin_stock: data.permite_venta_sin_stock ? 1 : 0, // ✅ NUEVO (2026-05-08) - Para servicios/inyectables en farmacias
            es_servicio: (data as { es_servicio?: boolean }).es_servicio ? 1 : 0, // Servicio sin stock (comisión de transferencias)
            permite_cantidad_decimal: data.permite_cantidad_decimal ? 1 : 0,
            es_producto_adicional: data.es_producto_adicional ? 1 : 0, // ✨ NUEVO - Indica si es un adicional
            puede_tener_producto_adicional: data.puede_tener_producto_adicional ? 1 : 0, // ✨ NUEVO - Indica si puede tener adicionales
            stock_minimo: data.stock_minimo ?? '',
            stock_maximo: data.stock_maximo ?? '',
            limite_venta: data.limite_venta ? String(data.limite_venta) : '', // ✨ NUEVO - Enviar solo si tiene valor
            principio_activo: data.principio_activo ?? '', // ✨ NUEVO - Campos de medicamento para farmacias
            uso_de_medicacion: data.uso_de_medicacion ?? '', // ✨ NUEVO - Campos de medicamento para farmacias
            visible_app: data.visible_app ? 1 : 0, // ✨ NUEVO - Visible en app
            es_de_produccion: data.es_de_produccion ? 1 : 0, // 🏭 NUEVO - Es producto de producción
            es_combo: data.es_combo ? 1 : 0,
        }).forEach(([k, v]) => formData.append(k, String(v ?? '')));

        // Composición del combo: la lista completa manda (si deja de ser combo, el backend la borra)
        formData.append('combo_enviado', '1');
        if (data.es_combo) {
            comboItems.forEach((item, i) => {
                formData.append(`combo_items[${i}][producto_id]`, String(item.producto_id));
                formData.append(`combo_items[${i}][cantidad]`, String(Number(item.cantidad) || 0));
                formData.append(`combo_items[${i}][precio_unitario]`, String(Number(item.precio_unitario) || 0));
                formData.append(`combo_items[${i}][tipo_precio_id]`, item.tipo_precio_id ? String(item.tipo_precio_id) : '');
                formData.append(`combo_items[${i}][es_obligatorio]`, item.es_obligatorio ? '1' : '0');
            });
            if (comboItems.some((i) => !i.es_obligatorio)) {
                formData.append('combo_grupo[cantidad_a_llevar]', String(Math.max(1, Math.trunc(Number(data.combo_grupo?.cantidad_a_llevar) || 1))));
                formData.append('combo_grupo[precio_grupo]', String(Number(data.combo_grupo?.precio_grupo) || 0));
            }
        }

        // Proveedores del producto: la lista completa manda (los que no vienen se quitan)
        formData.append('proveedores_enviados', '1');
        (data.proveedores ?? []).forEach((p, i) => {
            formData.append(`proveedores[${i}][proveedor_id]`, String(p.proveedor_id));
            formData.append(`proveedores[${i}][codigo_proveedor]`, p.codigo_proveedor?.trim() ?? '');
            formData.append(`proveedores[${i}][es_principal]`, p.es_principal ? '1' : '0');
            formData.append(`proveedores[${i}][activo]`, p.activo ? '1' : '0');
        });

        // Imágenes (desde estado separado)
        if (perfilState && perfilState.file) {
            formData.append('perfil', perfilState.file);
        }
        if (galeriaState && galeriaState.length > 0) {
            galeriaState.forEach((img: Imagen, i: number) => {
                if (img.file) {
                    formData.append(`galeria[${i}]`, img.file);
                }
            });
        }

        // ✨ NUEVO: Enviar IDs de imágenes a eliminar
        if (imagenesToDelete.length > 0) {
            console.log('🗑️ Enviando imágenes a eliminar:', imagenesToDelete);
            imagenesToDelete.forEach((id: number, i: number) => {
                formData.append(`galeria_eliminar[${i}]`, String(id));
            });
        } else {
            console.log('📷 No hay imágenes para eliminar');
        }

        // Precios (solo los válidos)
        preciosValidos.forEach((p: Precio, i: number) => {
            // ✨ IMPORTANTE: Incluir ID si existe (para identificar si es crear o actualizar)
            if (p.id) {
                formData.append(`precios[${i}][id]`, String(p.id));
            }
            formData.append(`precios[${i}][monto]`, String(p.monto));
            if (p.tipo_precio_id != null) {
                formData.append(`precios[${i}][tipo_precio_id]`, String(p.tipo_precio_id));
            }
            if (p.unidad_medida_id != null) {
                formData.append(`precios[${i}][unidad_medida_id]`, String(p.unidad_medida_id));
            }
            if (p.moneda) {
                formData.append(`precios[${i}][moneda]`, p.moneda);
            }
        });

        // Códigos de barra (solo los que tienen contenido)
        const codigos = (data.codigos as CodigoBarra[]) || [];
        const codigosValidos = codigos.filter((c) => c.codigo && c.codigo.trim());
        codigosValidos.forEach((c: { codigo: string }, i: number) => {
            formData.append(`codigos[${i}]`, c.codigo.trim());
        });

        // 🔥 IMPORTANTE: SIEMPRE enviar el campo codigos (aunque esté vacío)
        // para que el backend sepa si el usuario quiere eliminarlos
        // Si está vacío, el backend eliminará todos los códigos existentes
        if (codigosValidos.length === 0) {
            formData.append('codigos_vacío_intencional', '1'); // Marcador para el backend
        }

        // 🏭 NUEVO: Ingredientes de receta
        if (data.es_de_produccion && ingredientesState.length > 0) {
            ingredientesState.forEach((ing, i: number) => {
                formData.append(`ingredientes[${i}][producto_id]`, String(ing.producto_id));
                formData.append(`ingredientes[${i}][cantidad_requerida]`, String(ing.cantidad_requerida));
                // 🏭 NUEVO: Siempre enviar unidad_medida_id, incluso si está vacío o es null
                formData.append(`ingredientes[${i}][unidad_medida_id]`, ing.unidad_medida_id ? String(ing.unidad_medida_id) : '');
            });
            console.log('🏭 Ingredientes enviados:', ingredientesState);
        }

        // ✨ NUEVO: Almacenes y sectores - CON VALIDACIÓN Y AJUSTE
        if (data.almacenes && data.almacenes.length > 0) {
            // El sector se elige por almacén en el paso 3: un sector pertenece a un solo almacén,
            // así que no se copia uno "global" a todas las filas (ponía el sector de la SALA en el FRIO).
            const almacenesConSector = data.almacenes as any[];

            // 🔄 Validar y ajustar almacenes antes de enviar
            console.log('📋 STOCK_LIMITES ANTES DE VALIDAR:', (data as any).stock_limites);
            console.log('📋 ALMACENES ANTES DE VALIDAR:', almacenesConSector);
            const { validos, ajustes } = validarYAjustarAlmacenes(almacenesConSector, (data as any).stock_limites);
            console.log('✅ ALMACENES DESPUÉS DE VALIDAR:', validos);

            // 📢 Si hay ajustes, notificar al usuario
            if (ajustes.size > 0) {
                const mensajes = Array.from(ajustes.values()).map((a) => a.mensaje);
                console.warn('⚠️ AJUSTES REALIZADOS EN ALMACENES:', mensajes);
                NotificationService.info(
                    `✅ Se ajustaron ${ajustes.size} almacén(es) para mantener la consistencia de datos:\n${mensajes.join('\n')}`,
                );
            }

            // Construir formData con almacenes validados
            validos.forEach((almacen, i) => {
                console.log(`🔍 ALMACÉN ${i} - ANTES DE AGREGAR AL FORMDATA:`, {
                    id: almacen.id,
                    almacen_id: almacen.almacen_id,
                    sector_id: almacen.sector_id,
                    stock: almacen.stock,
                    cantidad_disponible: almacen.cantidad_disponible,
                    cantidad_reservada: almacen.cantidad_reservada,
                });

                // ✨ NUEVO: Incluir ID si existe (para identificar si es actualizar)
                if (almacen.id) {
                    console.log(`✅ Agregando id: ${almacen.id} a almacenes[${i}][id]`);
                    formData.append(`almacenes[${i}][id]`, String(almacen.id));
                } else {
                    console.log(`⚠️ SIN ID en almacén ${i}`);
                }

                formData.append(`almacenes[${i}][almacen_id]`, String(almacen.almacen_id));
                if (almacen.sector_id) {
                    formData.append(`almacenes[${i}][sector_id]`, String(almacen.sector_id));
                }
                formData.append(`almacenes[${i}][stock]`, String(almacen.stock ?? almacen.cantidad ?? 0));
                // ✨ NUEVO: Incluir cantidad_disponible y cantidad_reservada
                if (almacen.cantidad_disponible !== undefined) {
                    formData.append(`almacenes[${i}][cantidad_disponible]`, String(almacen.cantidad_disponible ?? 0));
                }
                if (almacen.cantidad_reservada !== undefined) {
                    formData.append(`almacenes[${i}][cantidad_reservada]`, String(almacen.cantidad_reservada ?? 0));
                }
                if (almacen.lote) {
                    formData.append(`almacenes[${i}][lote]`, almacen.lote);
                }
                if (almacen.fecha_vencimiento) {
                    formData.append(`almacenes[${i}][fecha_vencimiento]`, almacen.fecha_vencimiento);
                }
                // ✨ NUEVO: Incluir stock_minimo, stock_maximo y sector_id (agregados por validarYAjustarAlmacenes)
                console.log(`📦 Almacén ${i} - Valores de límites:`, {
                    sector_id: almacen.sector_id,
                    stock_minimo: almacen.stock_minimo,
                    stock_maximo: almacen.stock_maximo,
                });
                // Agregar sector_id si cambió desde la tabla de límites
                if (almacen.sector_id !== undefined && almacen.sector_id !== null) {
                    formData.append(`almacenes[${i}][sector_id]`, String(almacen.sector_id));
                }
                if (almacen.stock_minimo !== undefined && almacen.stock_minimo !== null) {
                    formData.append(`almacenes[${i}][stock_minimo]`, String(almacen.stock_minimo));
                }
                if (almacen.stock_maximo !== undefined && almacen.stock_maximo !== null) {
                    formData.append(`almacenes[${i}][stock_maximo]`, String(almacen.stock_maximo));
                }
            });

            console.log('✅ Almacenes validados y ajustados - FormData construido:', validos);
        }

        // Conversiones de unidad (si es fraccionado)
        formData.append('es_fraccionado', data.es_fraccionado ? '1' : '0');

        if (data.es_fraccionado && data.conversiones && data.conversiones.length > 0) {
            (data.conversiones as any[]).forEach((conv, i) => {
                formData.append(`conversiones[${i}][unidad_base_id]`, String(conv.unidad_base_id));
                formData.append(`conversiones[${i}][unidad_destino_id]`, String(conv.unidad_destino_id));
                // ✨ CRÍTICO: Asegurar que producto_destino_id se envía SIEMPRE, incluso si viene en objeto producto_destino
                const productDestinyId = conv.producto_destino_id || conv.producto_destino?.id;
                formData.append(`conversiones[${i}][producto_destino_id]`, productDestinyId ? String(productDestinyId) : '');
                formData.append(`conversiones[${i}][factor_conversion]`, String(conv.factor_conversion));
                // ✨ NUEVO (2026-09-06): Incluir nombre personalizado (SIEMPRE, aunque esté vacío)
                formData.append(`conversiones[${i}][nombre_cuando_se_vende_como]`, conv.nombre_cuando_se_vende_como || '');
                formData.append(`conversiones[${i}][activo]`, conv.activo ? '1' : '0');
                formData.append(`conversiones[${i}][es_conversion_principal]`, conv.es_conversion_principal ? '1' : '0');

                console.log(`📦 Conversión [${i}] siendo enviada:`, {
                    producto_destino_id: productDestinyId,
                    producto_destino: conv.producto_destino,
                    conv_data: conv,
                });
            });

            console.log('✅ Conversiones enviadas:', data.conversiones);
        }

        let savingToast: Id | undefined;
        const options = {
            forceFormData: true,
            onStart: () => {
                savingToast = NotificationService.loading('Guardando producto...');
            },
            onSuccess: () => {
                // ✨ Mostrar toast de éxito INMEDIATAMENTE (antes de la redirección)
                NotificationService.success(isEditing ? 'Producto actualizado correctamente' : 'Producto creado correctamente');

                // limpiar draft en localStorage
                try {
                    localStorage.removeItem(DRAFT_KEY);
                } catch (err) {
                    // prevenir fallo si el storage no está disponible (por ejemplo en SSR)
                    console.warn('No se pudo eliminar draft:', err);
                }

                // ✅ Recargar la página DESPUÉS de actualizar para obtener datos frescos de la BD
                // Esto evita que Inertia use datos cacheados en memoria
                if (isEditing) {
                    // Esperar un pequeño delay para que el toast se vea antes de recargar
                    setTimeout(() => {
                        router.reload();
                    }, 500);
                }
            },
            onError: (errors: Record<string, string | string[]>) => {
                console.error('Error al guardar producto:', errors);
                Object.entries(errors).forEach(([field, message]) => {
                    if (typeof message === 'string') {
                        // ✅ Manejo especial para error de códigos duplicados
                        if (field === 'codigos') {
                            NotificationService.error(message); // Ya tiene el emoji y mensaje
                            setActiveTab('precios'); // Cambiar a tab de precios/códigos
                        } else {
                            NotificationService.error(`${field}: ${message}`);
                        }
                    }
                });
            },
            onFinish: () => {
                if (savingToast) {
                    NotificationService.dismiss(savingToast);
                }
            },
        };

        if (isEditing && producto?.id) {
            formData.append('_method', 'PUT');
            router.post(productosService.updateUrl(producto.id), formData, options);
        } else {
            router.post(productosService.storeUrl(), formData, options);
        }
    };

    // Precios y códigos: funciones reales usadas por Step2
    const setPrecios = (precios: Precio[]) => {
        setData('precios', precios);
    };

    const setPrecio = (i: number, key: string, value: string | number) => {
        const next = [...data.precios];
        // Mantener el valor tal cual (string o number) para no romper el input controlado
        next[i] = { ...next[i], [key]: value } as Precio;

        // 💰 NUEVO: Si cambia el monto de un precio base, calcular automáticamente los precios por unidad destino
        if (key === 'monto' && data.es_fraccionado && data.conversiones && data.conversiones.length > 0) {
            const precioActualizado = next[i];
            const tipoId = Number(precioActualizado.tipo_precio_id);
            const montoBase = Number(value);

            // Solo calcular si es un número válido > 0
            if (!isNaN(montoBase) && montoBase > 0) {
                // Para cada conversión, buscar o crear el precio en la unidad destino
                data.conversiones.forEach((conv: any) => {
                    const montoDestino = montoBase / conv.factor_conversion;

                    // Buscar si ya existe un precio para este tipo_precio_id y unidad_destino_id
                    const indexDestino = next.findIndex(
                        (p: Precio) => Number(p.tipo_precio_id) === tipoId && Number(p.unidad_medida_id) === Number(conv.unidad_destino_id),
                    );

                    if (indexDestino >= 0) {
                        // Si existe, actualizar el monto
                        next[indexDestino] = {
                            ...next[indexDestino],
                            monto: parseFloat(montoDestino.toFixed(6)), // Evitar errores de decimales
                        };
                    } else {
                        // Si no existe, crear uno nuevo
                        next.push({
                            tipo_precio_id: tipoId,
                            monto: parseFloat(montoDestino.toFixed(6)),
                            unidad_medida_id: conv.unidad_destino_id,
                            moneda: precioActualizado.moneda || 'BOB',
                        } as Precio);
                    }
                });

                console.log('💰 Precios por unidad calculados automáticamente:', {
                    tipoId,
                    montoBase,
                    conversiones: data.conversiones.length,
                });
            }
        }

        setData('precios', next);
    };

    // Agregar/Quitar un tipo de precio por checkbox
    const toggleTipoPrecio = (tipoId: number, checked: boolean) => {
        const preciosArray = Array.isArray(data.precios) ? data.precios : [];
        const exists = preciosArray.some((p: Precio) => Number(p.tipo_precio_id) === Number(tipoId));
        if (checked && !exists) {
            const nuevosPrecios = [];

            // ✅ IMPORTANTE: Para productos fraccionados, crear precios para CADA unidad
            if (data.es_fraccionado && data.conversiones && data.conversiones.length > 0) {
                // Crear precio para la unidad base
                nuevosPrecios.push({
                    monto: 0,
                    tipo_precio_id: tipoId,
                    unidad_medida_id: data.unidad_medida_id,
                });

                // Crear precios para cada conversión
                data.conversiones.forEach((conv: any) => {
                    nuevosPrecios.push({
                        monto: 0,
                        tipo_precio_id: tipoId,
                        unidad_medida_id: conv.unidad_destino_id,
                    } as Precio);
                });
            } else {
                // Para productos simples, crear un solo precio
                nuevosPrecios.push({
                    monto: 0,
                    tipo_precio_id: tipoId,
                    unidad_medida_id: data.unidad_medida_id,
                } as Precio);
            }

            setData('precios', [...(Array.isArray(data.precios) ? data.precios : []), ...nuevosPrecios]);
        } else if (!checked && exists) {
            // ✅ IMPORTANTE: Eliminar TODOS los precios de este tipo (todas las unidades)
            const preciosFiltrados = preciosArray.filter((p: Precio) => Number(p.tipo_precio_id) !== Number(tipoId));
            setData('precios', preciosFiltrados);
        }
    };

    const setCodigo = (i: number, value: string) => {
        const next = [...(data.codigos || [])];
        next[i] = { ...(next[i] || {}), codigo: value };
        setData('codigos', next);
    };

    const addCodigo = () => {
        const nuevosCodigos = [...(data.codigos || []), { codigo: '' }];
        setData('codigos', nuevosCodigos);
    };

    const removeCodigo = async (i: number) => {
        const confirmed = await NotificationService.confirm('¿Estás seguro de que deseas eliminar este código de barra completamente?', {
            confirmText: 'Sí, eliminar',
            cancelText: 'Cancelar',
        });

        if (confirmed) {
            const codigosFiltrados = (data.codigos || []).filter((_: unknown, idx: number) => idx !== i);
            setData('codigos', codigosFiltrados);
        }
    };

    const limpiarCodigo = (i: number) => {
        const next = [...(data.codigos || [])];
        next[i] = { ...(next[i] || {}), codigo: '' };
        setData('codigos', next);
    };

    // ✨ NUEVO: Funciones para manejar almacenes y sectores
    const addAlmacen = (prefill?: any) => {
        const nuevosAlmacenes = [...(data.almacenes || [])];

        // 🏢 NUEVO: Si no hay prefill y es creación (no edición), seleccionar automáticamente el primer almacén y sector
        let almacenDefault = prefill;
        if (!prefill && !isEditing && almacenes.length > 0) {
            const primerAlmacen = almacenes[0];
            const primerSector = sectores?.[primerAlmacen.id]?.[0];
            almacenDefault = {
                almacen_id: primerAlmacen.id,
                almacen_nombre: primerAlmacen.nombre,
                sector_id: primerSector?.value,
                sector_nombre: primerSector?.label,
                cantidad: 0,
                cantidad_disponible: 0,
                cantidad_reservada: 0,
                lote: '',
                fecha_vencimiento: '',
            };
        }

        nuevosAlmacenes.push(
            almacenDefault || {
                almacen_id: undefined,
                almacen_nombre: '',
                sector_id: undefined,
                sector_nombre: undefined,
                cantidad: 0,
                cantidad_disponible: 0,
                cantidad_reservada: 0,
                lote: '',
                fecha_vencimiento: '',
            },
        );
        setData('almacenes', nuevosAlmacenes);
    };

    const setAlmacen = (i: number, key: string, value: any) => {
        const nuevosAlmacenes = [...(data.almacenes || [])];
        const finalValue = key === 'almacen_id' && value !== undefined ? Number(value) : value;
        nuevosAlmacenes[i] = { ...nuevosAlmacenes[i], [key]: finalValue };
        setData('almacenes', nuevosAlmacenes);
    };

    // ✨ NUEVO: Actualizar cantidad total y auto-llenar disponible manteniendo reservada
    const handleCantidadTotalChange = (i: number, newValue: number | undefined) => {
        const nuevosAlmacenes = [...(data.almacenes || [])];
        const almacenActual = nuevosAlmacenes[i];
        const reservadaActual = Number(almacenActual?.cantidad_reservada ?? 0);

        nuevosAlmacenes[i] = {
            ...almacenActual,
            stock: newValue ?? 0,
            cantidad: newValue ?? 0, // Mantener sincronizado con stock (se usa como respaldo al enviar)
            cantidad_disponible: newValue !== undefined ? Math.max(0, newValue - reservadaActual) : 0,
            cantidad_reservada: reservadaActual,
        };
        setData('almacenes', nuevosAlmacenes);
    };

    // ✨ NUEVO: Sincronizar sector en todos los cards del mismo almacén
    const setSectorConSincronizacion = (i: number, sectorId: number | undefined) => {
        const nuevosAlmacenes = [...(data.almacenes || [])];
        const almacenIdActual = nuevosAlmacenes[i]?.almacen_id;

        console.log(`🔄 Sincronizando sector ${sectorId} en almacén ${almacenIdActual}, índice ${i}`);

        // ✨ Sincronizar a TODOS los cards con el mismo almacen_id
        nuevosAlmacenes.forEach((almacen, index) => {
            if (almacen.almacen_id === almacenIdActual) {
                nuevosAlmacenes[index] = { ...almacen, sector_id: sectorId };
                console.log(`✅ Sector actualizado en índice ${index}`);
            }
        });

        setData('almacenes', nuevosAlmacenes);
    };

    const removeAlmacen = async (i: number) => {
        const confirmed = await NotificationService.confirm('¿Estás seguro de eliminar este almacén?', {
            confirmText: 'Eliminar',
            cancelText: 'Cancelar',
        });

        if (confirmed) {
            const almacenesFiltrados = (data.almacenes || []).filter((_: unknown, idx: number) => idx !== i);
            setData('almacenes', almacenesFiltrados);
        }
    };

    // 🏢 NUEVO: Calcular totales de almacenes para mostrar siempre
    const calcularTotalesAlmacenes = () => {
        const totales = {
            cantidad: 0,
            disponible: 0,
            reservada: 0,
        };
        (data.almacenes || []).forEach((a) => {
            totales.cantidad += Number(a.stock ?? 0);
            totales.disponible += Number(a.cantidad_disponible ?? 0);
            totales.reservada += Number(a.cantidad_reservada ?? 0);
        });
        return totales;
    };

    // ✨ NUEVO: Función para mostrar solo decimales necesarios
    const formatearNumero = (num: number | string, maxDecimals: number = 2): string => {
        const numVal = typeof num === 'string' ? parseFloat(num) : num;
        if (isNaN(numVal)) return String(num);
        if (Number.isInteger(numVal)) return String(Math.floor(numVal));
        const formatted = numVal.toFixed(maxDecimals);
        return parseFloat(formatted).toString();
    };

    // ✨ NUEVO: Calcular equivalentes totales en diferentes unidades de conversión
    const calcularEquivalentesTotales = () => {
        const totales = calcularTotalesAlmacenes();
        const cantidadTotal = totales.cantidad;

        if (!data.conversiones || data.conversiones.length === 0 || cantidadTotal === 0) {
            return [];
        }

        return (data.conversiones || [])
            .filter((conv: any) => conv.activo)
            .map((conv: any) => ({
                unidad: conv.unidad_destino?.nombre || conv.nombre_cuando_se_vende_como || 'Unidad',
                codigo: conv.unidad_destino?.codigo || '',
                cantidad: cantidadTotal * conv.factor_conversion,
                nombre_venta: conv.nombre_cuando_se_vende_como,
            }));
    };

    const setPerfil = (file: File | undefined) => {
        setPerfilState(file ? { file } : undefined);
    };

    const addGaleria = (files: FileList | null) => {
        if (!files || files.length === 0) return;

        const imgs = Array.from(files).map((f) => ({ file: f }) as Imagen);
        const nuevaGaleria = [...galeriaState, ...imgs];
        setGaleriaState(nuevaGaleria);
    };

    const removeGaleria = async (i: number) => {
        const confirmed = await NotificationService.confirm('¿Estás seguro de eliminar esta imagen de la galería?', {
            confirmText: 'Eliminar',
            cancelText: 'Cancelar',
        });

        if (confirmed) {
            const imagenAEliminar = galeriaState[i];
            console.log('🗑️ Imagen a eliminar:', imagenAEliminar);

            // Si la imagen tiene un ID (viene de la BD), registrar su ID para eliminación
            if (imagenAEliminar.id) {
                console.log('✅ Registrando imagen para eliminación - ID:', imagenAEliminar.id);
                setImagenesToDelete([...imagenesToDelete, imagenAEliminar.id]);
            } else {
                console.log('⚠️ Imagen NO tiene ID (probablemente es nueva)');
            }

            const galeriaFiltrada = galeriaState.filter((_: unknown, idx: number) => idx !== i);
            setGaleriaState(galeriaFiltrada);
        }
    };

    // Función para obtener el color del borde según si hay error
    const getInputClassName = (fieldName: keyof typeof errors) => {
        return errors[fieldName] ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-input focus:border-ring focus:ring-ring';
    };

    // Función para limpiar el borrador guardado
    const clearDraft = async () => {
        if (typeof window === 'undefined') {
            return;
        }
        try {
            const confirmed = await NotificationService.confirm('¿Estás seguro de que quieres limpiar el borrador guardado?', {
                confirmText: 'Limpiar',
                cancelText: 'Cancelar',
            });

            if (confirmed) {
                localStorage.removeItem(DRAFT_KEY);
                // Reset de todos los campos del formulario
                reset();
                // Reset de imágenes
                setPerfilState(undefined);
                setGaleriaState([]);
                // Reset del tab activo
                setActiveTab('datos');
                // Mostrar notificación de éxito
                NotificationService.success('Borrador limpiado correctamente');
            }
        } catch (err) {
            console.warn('Error al limpiar el borrador', err);
            // Error silencioso, no mostrar notificación
        }
    };

    // ── Fraccionar y transferir desde el formulario (solo al editar: operan sobre el producto guardado) ──
    const [fraccionarAbierto, setFraccionarAbierto] = useState(false);
    const [transferirDesde, setTransferirDesde] = useState<number | null>(null);

    const stockGuardado: any[] = isEditing ? ((producto as any).stock_almacenes ?? []) : [];
    const stocksDeAlmacen = (almacenId: number) =>
        stockGuardado
            .filter((s) => Number(s.almacen_id) === almacenId)
            .map((s) => ({
                id: Number(s.id),
                sector: s.sector_nombre ?? null,
                lote: s.lote ?? null,
                fecha_vencimiento: s.fecha_vencimiento ?? null,
                cantidad: Number(s.cantidad) || 0,
                cantidad_disponible: Number(s.cantidad_disponible) || 0,
            }));
    const conversionesHijo = isEditing
        ? ((producto as any).conversiones ?? [])
              .filter((c: any) => c.producto_destino_id && c.activo !== false)
              .map((c: any) => ({
                  id: c.id,
                  producto_hijo_id: Number(c.producto_destino_id),
                  producto_hijo_nombre: c.producto_destino?.nombre ?? null,
                  unidad_destino_nombre: c.unidad_destino?.nombre ?? '',
                  factor_conversion: c.factor_conversion,
              }))
        : [];
    const unidadNombre: string = (producto as any)?.unidad_medida_nombre ?? (producto as any)?.unidad?.nombre ?? '';
    const esFraccionable = isEditing && Boolean((producto as any).es_fraccionado) && conversionesHijo.length > 0;
    const almacenesConStock = isEditing && almacenes.length > 1
        ? almacenes.filter((a) => stocksDeAlmacen(a.id).some((s) => s.cantidad > 0))
        : [];

    // Datos del producto en un almacén de origen (fila que espera el modal de transferencia)
    const productoTransferible = (almacenId: number) => ({
        id: Number(producto?.id),
        nombre: producto?.nombre ?? '',
        almacen_id: almacenId,
        almacen: almacenes.find((a) => a.id === almacenId)?.nombre ?? '',
        unidad_nombre: unidadNombre,
        es_fraccionado: Boolean((producto as any).es_fraccionado),
        stocks: stocksDeAlmacen(almacenId),
        conversiones: conversionesHijo,
    });

    // El modal pide la fila del producto hijo para contar sus unidades sueltas; este formulario solo tiene el producto
    // editado, así que para los hijos no hay fila (el backend igual calcula las sueltas al transferir)
    const filaDe = (productoId: number, almacenId: number) => {
        if (!isEditing || Number(productoId) !== Number(producto.id)) return undefined;
        const stocks = stocksDeAlmacen(almacenId);
        return {
            cantidad_total: stocks.reduce((total, s) => total + s.cantidad, 0),
            es_fraccionado: Boolean((producto as any).es_fraccionado),
            stocks,
        };
    };

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Dashboard', href: productosService.indexUrl() },
                { title: 'Productos', href: productosService.indexUrl() },
                { title: isEditing ? `${producto.nombre} - (${producto.sku})` : 'Nuevo', href: '#' },
            ]}
        >
            <Head title={isEditing ? `${producto.nombre}` : 'Nuevo producto'} />

            <div className="px-2 py-1">
                <div className="flex flex-wrap items-center justify-between p-2">
                    <div>
                        <div className="text-bold text-xl">{isEditing ? `${producto.nombre}` : 'Nuevo'}</div>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isEditing ? `Modifica los datos del producto #${producto.id} - ${producto.sku}` : 'Agrega un nuevo producto al inventario'}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {!isEditing && (
                            <Button type="button" variant="destructive" size="sm" onClick={clearDraft}>
                                Limpiar borrador
                            </Button>
                        )}
                        {esFraccionable && (
                            <Button type="button" variant="outline" size="sm" onClick={() => setFraccionarAbierto(true)}>
                                ✂️ Fraccionar
                            </Button>
                        )}
                        {almacenesConStock.map((a) => (
                            <Button key={a.id} type="button" variant="outline" size="sm" onClick={() => setTransferirDesde(a.id)}>
                                ⇄ Transferir desde {a.nombre}
                            </Button>
                        ))}
                    </div>
                </div>

                {/* 🏢 NUEVO: Resumen de stock por almacén - SIEMPRE VISIBLE */}
                {(data.almacenes || []).length > 0 &&
                    (() => {
                        // ✨ NUEVO: Agrupar y sumar stocks por almacén
                        const stocksPorAlmacen = (data.almacenes || []).reduce((acc: any, almacen: any) => {
                            const almacenId = Number(almacen.almacen_id);
                            if (!acc[almacenId]) {
                                acc[almacenId] = {
                                    almacen_id: almacenId,
                                    cantidad: 0,
                                    cantidad_disponible: 0,
                                    cantidad_reservada: 0,
                                };
                            }
                            acc[almacenId].cantidad += Number(almacen.cantidad ?? almacen.stock ?? 0);
                            acc[almacenId].cantidad_disponible += Number(almacen.cantidad_disponible ?? 0);
                            acc[almacenId].cantidad_reservada += Number(almacen.cantidad_reservada ?? 0);
                            return acc;
                        }, {});

                        const hijos = data.es_fraccionado ? ((data.conversiones as any[]) || []).filter((c) => c.producto_destino_id) : [];

                        return (
                            <div className="mb-2 flex flex-wrap items-center gap-2">
                                {/* Stock por almacén: total siempre; disponible y reservado con el switch */}
                                {Object.values(stocksPorAlmacen).map((almacen: any, idx: number) => {
                                    const almacenNombre = almacenes.find((a) => a.id === almacen.almacen_id)?.nombre || 'Sin almacén';
                                    return (
                                        <div
                                            key={idx}
                                            className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs dark:border-gray-700 dark:bg-gray-900"
                                            title={`Disponible: ${formatearNumero(almacen.cantidad_disponible)} · Reservado: ${formatearNumero(almacen.cantidad_reservada)}`}
                                        >
                                            <span className="font-semibold text-gray-700 dark:text-gray-300">{almacenNombre}</span>
                                            <span className="font-bold text-blue-600 dark:text-blue-400">📦 {formatearNumero(almacen.cantidad)}</span>
                                            {verDetalleStock && (
                                                <>
                                                    <span className="text-emerald-600 dark:text-emerald-400">✅ {formatearNumero(almacen.cantidad_disponible)}</span>
                                                    <span className="text-amber-600 dark:text-amber-400">🔒 {formatearNumero(almacen.cantidad_reservada)}</span>
                                                </>
                                            )}
                                        </div>
                                    );
                                })}

                                {/* Stock de los productos fraccionados (hijos): abre su edición en otra pestaña */}
                                {hijos.map((conv, idx) => {
                                    const nombreHijo = conv.producto_destino?.nombre || `ID: ${conv.producto_destino_id}`;
                                    const stockHijo = stockProductosHijos[conv.producto_destino_id] || 0;
                                    return (
                                        <a
                                            key={conv.id ?? idx}
                                            href={editarProducto.url(conv.producto_destino_id)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={`Producto fraccionado: editar ${nombreHijo} en otra pestaña`}
                                            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition hover:ring-2 hover:ring-cyan-400/50 ${
                                                stockHijo > 0
                                                    ? 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-700 dark:bg-cyan-950/30 dark:text-cyan-300'
                                                    : 'border-red-200 bg-red-50 text-red-700 dark:border-red-700 dark:bg-red-950/30 dark:text-red-300'
                                            }`}
                                        >
                                            ✨ {nombreHijo} <span className="font-bold">📦 {formatearNumero(stockHijo)}</span>
                                            <span className="opacity-60">↗</span>
                                        </a>
                                    );
                                })}

                                <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={verDetalleStock}
                                        onClick={() => cambiarVerDetalleStock(!verDetalleStock)}
                                        className={`relative inline-flex h-4 w-8 shrink-0 items-center rounded-full transition-colors ${
                                            verDetalleStock ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'
                                        }`}
                                    >
                                        <span
                                            className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                                                verDetalleStock ? 'translate-x-4' : 'translate-x-0.5'
                                            }`}
                                        />
                                    </button>
                                    Disponible y reservado
                                </label>
                            </div>
                        );
                    })()}

                <div className={`grid grid-cols-1 gap-6 ${showImages ? 'lg:grid-cols-3' : 'lg:grid-cols-1'}`}>
                    {/* Izquierda: Tabs de edición */}
                    <div className={showImages ? 'lg:col-span-2' : 'w-full'}>
                        <Tabs defaultValue="datos" className="w-full">
                            <TabsList className={`flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800 p-1 rounded-2xl border-0`}>
                                <div className="flex flex-wrap items-center gap-3">
                                    {/* 🔵 Datos del producto */}
                                    <TabsTrigger value="datos" className="px-4 py-2 rounded-full font-semibold transition-all duration-300 data-[state=inactive]:bg-white dark:data-[state=inactive]:bg-gray-800 data-[state=inactive]:text-gray-600 dark:data-[state=inactive]:text-gray-400 hover:shadow-md data-[state=active]:bg-gradient-to-r data-[state=active]:from-blue-500 data-[state=active]:to-blue-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:scale-105">
                                        📋 Datos
                                    </TabsTrigger>

                                    {/* ✨ Fraccionamiento */}
                                    {permite_productos_fraccionados && data.es_fraccionado && (
                                        <TabsTrigger value="conversiones" className="px-4 py-2 rounded-full font-semibold transition-all duration-300 data-[state=inactive]:bg-white dark:data-[state=inactive]:bg-gray-800 data-[state=inactive]:text-gray-600 dark:data-[state=inactive]:text-gray-400 hover:shadow-md data-[state=active]:bg-gradient-to-r data-[state=active]:from-purple-500 data-[state=active]:to-purple-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:scale-105">
                                            ✨ Fraccionamiento
                                        </TabsTrigger>
                                    )}

                                    {/* 💰 Precios y códigos */}
                                    <TabsTrigger value="precios" className="px-4 py-2 rounded-full font-semibold transition-all duration-300 data-[state=inactive]:bg-white dark:data-[state=inactive]:bg-gray-800 data-[state=inactive]:text-gray-600 dark:data-[state=inactive]:text-gray-400 hover:shadow-md data-[state=active]:bg-gradient-to-r data-[state=active]:from-green-500 data-[state=active]:to-green-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:scale-105">
                                        💰 Precios y Codigos Barra
                                    </TabsTrigger>

                                    {/* 🏭 Ingredientes */}
                                    {data.es_de_produccion && (
                                        <TabsTrigger value="ingredientes" className="px-4 py-2 rounded-full font-semibold transition-all duration-300 data-[state=inactive]:bg-white dark:data-[state=inactive]:bg-gray-800 data-[state=inactive]:text-gray-600 dark:data-[state=inactive]:text-gray-400 hover:shadow-md data-[state=active]:bg-gradient-to-r data-[state=active]:from-orange-500 data-[state=active]:to-orange-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:scale-105">
                                            🏭 Ingredientes
                                        </TabsTrigger>
                                    )}

                                    {/* 📦 Almacenes */}
                                    <TabsTrigger value="almacenes" className="px-4 py-2 rounded-full font-semibold transition-all duration-300 data-[state=inactive]:bg-white dark:data-[state=inactive]:bg-gray-800 data-[state=inactive]:text-gray-600 dark:data-[state=inactive]:text-gray-400 hover:shadow-md data-[state=active]:bg-gradient-to-r data-[state=active]:from-amber-500 data-[state=active]:to-amber-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:scale-105">
                                        📦 Almacenes
                                    </TabsTrigger>

                                    {/* 📦 Combo: componentes y grupo opcional */}
                                    {data.es_combo && (
                                        <TabsTrigger value="combo" className="px-4 py-2 rounded-full font-semibold transition-all duration-300 data-[state=inactive]:bg-white dark:data-[state=inactive]:bg-gray-800 data-[state=inactive]:text-gray-600 dark:data-[state=inactive]:text-gray-400 hover:shadow-md data-[state=active]:bg-gradient-to-r data-[state=active]:from-pink-500 data-[state=active]:to-pink-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:scale-105">
                                            📦 Combo{(data.combo_items?.length ?? 0) > 0 ? ` (${data.combo_items?.length})` : ''}
                                        </TabsTrigger>
                                    )}
                                </div>

                                {/* 🎨 Botón para toggliar panel de imágenes */}
                                <Button
                                    type="button"
                                    variant={showImages ? 'default' : 'outline'}
                                    size="sm"
                                    onClick={() => setShowImages(!showImages)}
                                    className="ml-auto"
                                    title={showImages ? 'Ocultar imágenes' : 'Mostrar imágenes'}
                                >
                                    {showImages ? '📸 Ocultar Imagen' : '📸 Mostrar Imagen'}
                                </Button>
                            </TabsList>

                            <form onSubmit={submit} className="space-y-2">
                                <TabsContent value="datos" className="mt-4 space-y-4">
                                    <Step1DatosProducto
                                        data={data}
                                        errors={errors}
                                        categoriasOptions={[]}
                                        onCategoriasSearch={buscarCategorias}
                                        marcasOptions={[]}
                                        onMarcasSearch={buscarMarcas}
                                        unidadesOptions={unidadesSelect.filteredOptions}
                                        setData={setData}
                                        getInputClassName={getInputClassName}
                                        permite_productos_fraccionados={permite_productos_fraccionados} // ✨ NUEVO
                                        es_farmacia={es_farmacia} // ✨ NUEVO
                                        visible_app={data.visible_app} // ✨ NUEVO
                                        permite_vender_sin_stock={permite_vender_sin_stock}
                                        permite_productos_alquilables={permite_productos_alquilables}
                                        permite_productos_comida={permite_productos_comida}
                                        permite_productos_combo={permite_productos_combo}
                                        permite_productos_adicionales={permite_productos_adicionales}
                                        permite_productos_produccion={permite_productos_produccion}
                                        marcaActual={(producto as any)?.marca} // ✨ NUEVO: Pasar marca actual
                                        categoriaActual={(producto as any)?.categoria} // ✨ NUEVO: Pasar categoría actual
                                    />
                                </TabsContent>

                                <TabsContent value="precios" className="space-y-2">
                                    <Step2PreciosCodigos
                                        data={{
                                            precios: Array.isArray(data.precios) ? data.precios : [],
                                            codigos: data.codigos,
                                            es_fraccionado: data.es_fraccionado,
                                            unidad_medida_id: data.unidad_medida_id,
                                            conversiones: data.conversiones,
                                        }}
                                        errors={errors}
                                        tipos_precio={tipos_precio}
                                        almacenesProducto={(data.almacenes || []).map((a: any) => Number(a.almacen_id)).filter((id: number) => id > 0)}
                                        porcentajeInteres={porcentajeInteres}
                                        precioCosto={
                                            Array.isArray(data.precios)
                                                ? (data.precios.find((p: Precio) => Number(p.tipo_precio_id) === 1)?.monto ?? 0)
                                                : 0
                                        }
                                        isEditing={isEditing}
                                        addPrecio={() => {}}
                                        removePrecio={() => {}}
                                        setPrecio={setPrecio}
                                        setPrecios={setPrecios}
                                        toggleTipoPrecio={toggleTipoPrecio}
                                        getTipoPrecioInfo={() => undefined}
                                        calcularGanancia={() => ({ ganancia: 0, porcentaje: 0 })}
                                        addCodigo={addCodigo}
                                        removeCodigo={removeCodigo}
                                        limpiarCodigo={limpiarCodigo}
                                        setCodigo={setCodigo}
                                        historial_precios={historial_precios}
                                        unidades={unidades}
                                    />
                                </TabsContent>

                                {/* ✨ NUEVA PESTAÑA: Conversiones de Unidades */}
                                {permite_productos_fraccionados && (
                                    <TabsContent value="conversiones" className="mt-6 space-y-6">
                                        {data.es_fraccionado && (
                                            <Step3Conversiones
                                                data={data}
                                                unidadesOptions={unidadesSelect.filteredOptions}
                                                unidadBase={unidades.find((u) => u.id === Number(data.unidad_medida_id))}
                                                setData={setData}
                                                errors={errors}
                                            />
                                        )}
                                    </TabsContent>
                                )}

                                {/* 🏭 NUEVA PESTAÑA: Ingredientes de Receta */}
                                {data.es_de_produccion && (
                                    <TabsContent value="ingredientes" className="space-y-6">
                                        <StepRecetaIngredientes
                                            ingredientes={ingredientesState}
                                            setIngredientes={setIngredientesState}
                                            productosDisponibles={productosDisponibles}
                                            unidadesDisponibles={unidades}
                                            errors={errors}
                                        />
                                    </TabsContent>
                                )}

                                {data.es_combo && (
                                    <TabsContent value="combo" className="mt-4 space-y-4">
                                        <StepCombo
                                            items={data.combo_items ?? []}
                                            setItems={(items) => setData('combo_items', items)}
                                            grupo={data.combo_grupo ?? { cantidad_a_llevar: 1, precio_grupo: 0 }}
                                            setGrupo={(grupo) => setData('combo_grupo', grupo)}
                                            tiposPrecio={(tipos_precio as any[]).map((t) => ({ id: Number(t.value ?? t.id), nombre: String(t.label ?? t.nombre) }))}
                                            productoId={producto?.id ? Number(producto.id) : undefined}
                                            comboGuardado={Boolean((producto as any)?.es_combo) && ((producto as any)?.combo_items?.length ?? 0) > 0}
                                            error={(errors as Record<string, string>).combo_items}
                                        />
                                    </TabsContent>
                                )}

                                <TabsContent value="almacenes" className="space-y-6">
                                    <Step3Almacenes
                                        data={{
                                            almacenes: data.almacenes || [],
                                            conversiones: data.conversiones || [], // ✨ NUEVO: Pasar conversiones
                                            es_fraccionado: data.es_fraccionado || false, // ✨ NUEVO: Pasar estado de fraccionamiento
                                            stock_limites: data.stock_limites || {}, // ✨ NUEVO: Pasar límites de stock desde el backend
                                        }}
                                        setData={setData}
                                        almacenesOptions={almacenes.map((a) => ({
                                            value: String(a.id),
                                            label: a.nombre,
                                        }))}
                                        sectores={sectores} // ✨ NUEVO: Pasar sectores pre-cargados
                                        lotesEliminados={(producto as any)?.stock_eliminados ?? []}
                                        canalesPrecio={(tipos_precio as any[])
                                            .filter((t) => t.almacen_id)
                                            .map((t) => ({
                                                id: Number(t.value),
                                                nombre: String(t.label),
                                                almacen_id: Number(t.almacen_id),
                                                tieneprecio: (data.precios || []).some((p: any) => Number(p.tipo_precio_id) === Number(t.value)),
                                            }))}
                                        addAlmacen={addAlmacen}
                                        setAlmacen={setAlmacen}
                                        removeAlmacen={removeAlmacen}
                                        setSectorConSincronizacion={setSectorConSincronizacion}
                                        canEditStockQuantities={canEditStockQuantities} // ✨ NUEVO: Pasar permiso para editar cantidades
                                        handleCantidadTotalChange={handleCantidadTotalChange}
                                        productoId={producto?.id}
                                        stockLimitesRepetidos={(producto as any)?.stock_limites_repetidos ?? []}
                                    />
                                </TabsContent>
                            </form>

                            {/* ✨ NUEVA PESTAÑA: Rango de Precios - FUERA DEL FORMULARIO PRINCIPAL */}
                            <TabsContent value="precio-rango" className="mt-2 space-y-2">
                                {producto?.id && (
                                    <Step5PrecioRango
                                        productoId={producto.id}
                                        tiposPrecio={
                                            tipos_precio?.map((t: any) => ({
                                                id: t.value ?? t.id,
                                                nombre: t.label ?? t.nombre,
                                                codigo: t.code ?? t.codigo,
                                            })) || []
                                        }
                                        isEditing={isEditing}
                                    />
                                )}
                            </TabsContent>

                        </Tabs>
                    </div>

                    {/* Derecha: Panel de imágenes (oculto por defecto) */}
                    {showImages && (
                        <div className="lg:col-span-1">
                            <div className="sticky top-6 rounded-lg border border-border bg-card p-2">
                                <h3 className="mb-4 text-lg font-semibold">📸 Imágenes del Producto</h3>
                                <Step4Imagenes
                                    data={{ perfil: perfilState ?? undefined, galeria: galeriaState ?? [] }}
                                    setPerfil={setPerfil}
                                    addGaleria={addGaleria}
                                    removeGaleria={removeGaleria}
                                />
                            </div>
                        </div>
                    )}
                </div>

                <div className="mt-2 flex w-full items-end justify-end gap-2 border-t border-t-border p-2">
                    <Button asChild variant="outline" disabled={processing}>
                        <Link href={productosService.indexUrl()}>{processing ? 'Procesando...' : 'Cancelar'}</Link>
                    </Button>
                    <Button type="submit" disabled={processing} onClick={submit}>
                        {processing ? <span className="flex items-center gap-2">Procesando...</span> : 'Guardar producto'}
                    </Button>
                </div>
            </div>

            {isEditing && (
                <>
                    <FraccionarProductoModal
                        producto={
                            fraccionarAbierto
                                ? { id: Number(producto.id), nombre: producto.nombre, unidad_nombre: unidadNombre, conversiones: conversionesHijo }
                                : null
                        }
                        onClose={() => setFraccionarAbierto(false)}
                        onFraccionado={onStockModificado}
                    />
                    <TransferirProductoModal
                        producto={transferirDesde !== null ? productoTransferible(transferirDesde) : null}
                        almacenes={almacenes}
                        filaDe={filaDe}
                        onClose={() => setTransferirDesde(null)}
                        onTransferido={onStockModificado}
                    />
                </>
            )}
        </AppLayout>
    );
}

/**
 * Tras fraccionar o transferir el servidor cambia el stock: se recarga el producto y el formulario se remonta
 * con esos datos (si no, al guardar enviaría las cantidades viejas). Los cambios sin guardar del formulario se pierden.
 */
export default function ProductoForm(props: ProductoFormPagePropsExtended) {
    const [version, setVersion] = useState(0);

    return (
        <ProductoFormContenido
            key={version}
            {...props}
            onStockModificado={() => router.reload({ only: ['producto'], onSuccess: () => setVersion((v) => v + 1) })}
        />
    );
}
