import { useAuth } from '@/application/hooks/use-auth';
import AppLayout from '@/layouts/app-layout';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, router, usePage } from '@inertiajs/react';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';

// ✨ NUEVO: Formatear números mostrando decimales solo si es necesario
function formatearNumero(valor: number | undefined): string {
    if (valor === undefined || valor === null) return '0';
    const num = Number(valor);
    // Si es un número entero, mostrar sin decimales
    return Number.isInteger(num) ? num.toString() : num.toFixed(2);
}

type EstadoVencimiento = 'vencido' | 'critico' | 'urgente' | 'atencion' | 'vigente';

// Etiquetas oficiales de cada estado (mismo texto en filtro, tabla y tarjetas)
const ETIQUETAS_ESTADO: Record<EstadoVencimiento, string> = {
    vencido: 'Vencido',
    critico: 'Crítico (≤7 días)',
    urgente: 'Urgente (8-15 días)',
    atencion: 'Atención (16-30 días)',
    vigente: 'Vigente (+30 días)',
};

const ESTADOS_ORDEN: EstadoVencimiento[] = ['vencido', 'critico', 'urgente', 'atencion', 'vigente'];

interface ProductoVencimiento {
    id: number;
    producto: {
        id: number;
        nombre: string;
        sku: string;
        codigo_barra: string | null;
        categoria: {
            nombre: string;
        };
    };
    almacen: {
        id: number;
        nombre: string;
    };
    sector: {
        id: number;
        nombre: string;
    };
    lote: string | null;
    stock_actual: number;
    cantidad_disponible: number;
    cantidad_reservada: number;
    fecha_vencimiento: string;
    dias_para_vencer: number;
    estado_vencimiento: 'vencido' | 'critico' | 'urgente' | 'atencion' | 'vigente';
}

interface Almacen {
    id: number;
    nombre: string;
}

interface Sector {
    id: number;
    nombre: string;
}

// Paginador de Laravel (LengthAwarePaginator serializado)
interface Paginacion<T> {
    data: T[];
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number | null;
    to: number | null;
    prev_page_url: string | null;
    next_page_url: string | null;
}

interface Estadisticas {
    vencido: number;
    critico: number;
    urgente: number;
    atencion: number;
    vigente: number;
}

interface PageProps extends InertiaPageProps {
    productos: Paginacion<ProductoVencimiento>;
    estadisticas: Estadisticas;
    almacenes: Almacen[];
    sectores: Sector[];
    filters: {
        almacen_id: number | null;
        sector_id: number | null;
        estado: string;
        busqueda: string;
        solo_con_stock: boolean;
        per_page: number;
        orden: OrdenLista;
        direccion: 'asc' | 'desc';
    };
}

type OrdenLista = 'vencimiento' | 'producto' | 'almacen' | 'stock';

const breadcrumbs = [
    {
        title: 'Inventario',
        href: '/inventario',
    },
    {
        title: 'Control de Vencimientos',
        href: '/inventario/control-vencimientos',
    },
];

export default function ControlVencimientos() {
    const { props } = usePage<PageProps>();
    const { productos: paginacion, estadisticas, almacenes, sectores, filters } = props;
    const productos = Array.isArray(paginacion?.data) ? paginacion.data : [];
    const { can } = useAuth();

    const [busqueda, setBusqueda] = useState(filters.busqueda || '');
    const [almacenId, setAlmacenId] = useState<number | null>(filters.almacen_id || null);
    const [sectorId, setSectorId] = useState<number | null>(filters.sector_id || null);
    const [estado, setEstado] = useState(filters.estado || 'todos');
    const [soloConStock, setSoloConStock] = useState(filters.solo_con_stock ?? true);
    const [perPage, setPerPage] = useState<number>(filters.per_page || 25);
    const [orden, setOrden] = useState<OrdenLista>(filters.orden || 'vencimiento');
    const [direccion, setDireccion] = useState<'asc' | 'desc'>(filters.direccion || 'asc');
    const [cargando, setCargando] = useState(false);

    // Indicador mientras Inertia recarga la lista (filtros, orden, página)
    useEffect(() => {
        const quitarInicio = router.on('start', () => setCargando(true));
        const quitarFin = router.on('finish', () => setCargando(false));
        return () => {
            quitarInicio();
            quitarFin();
        };
    }, []);
    const [isModalOpen, setIsModalOpen] = useState(false);

    if (!can('inventario.proximos-vencer')) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Acceso Denegado" />
                <div className="py-12 text-center">
                    <h3 className="mt-2 text-[13px] font-medium text-slate-900 dark:text-slate-100">No tienes permisos para acceder a esta página</h3>
                </div>
            </AppLayout>
        );
    }

    const formatearFecha = (fecha: string) => {
        // 'YYYY-MM-DD' se interpreta como fecha local (no UTC), así no se corre de día
        const soloFecha = /^\d{4}-\d{2}-\d{2}/.exec(fecha);
        const date = soloFecha
            ? new Date(Number(soloFecha[0].slice(0, 4)), Number(soloFecha[0].slice(5, 7)) - 1, Number(soloFecha[0].slice(8, 10)))
            : new Date(fecha);
        return date.toLocaleDateString('es-ES', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
        });
    };

    const obtenerClasesEstado = (estadoVenc: string) => {
        switch (estadoVenc) {
            case 'vencido':
                // Sólido: vencido es más grave que crítico, que usa el tono suave
                return 'bg-red-600 text-white dark:bg-red-700 dark:text-white';
            case 'critico':
                return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
            case 'urgente':
                return 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200';
            case 'atencion':
                return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200';
            case 'vigente':
                return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
            default:
                return 'bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-200';
        }
    };

    // Una sola fuente de etiquetas: filtro, columna Estado y tarjetas usan los mismos textos
    const obtenerLabelEstado = (estadoVenc: string) => ETIQUETAS_ESTADO[estadoVenc as EstadoVencimiento] ?? 'Desconocido';

    const estadosDisponibles = [
        { value: 'todos', label: 'Todos' },
        ...ESTADOS_ORDEN.map((valor) => ({ value: valor, label: ETIQUETAS_ESTADO[valor] })),
    ];

    // Días para vencer: negativos se leen como "hace N días" (no como "-N d")
    const textoDias = (dias: number) => {
        const n = Math.round(dias);
        if (n < 0) return `hace ${Math.abs(n)} d`;
        if (n === 0) return 'hoy';
        return `${n} d`;
    };

    // Visita la lista con los filtros actuales; el estado se pasa explícito (las tarjetas lo usan sin esperar al setState)
    const visitarConEstado = (
        estadoAplicar: string,
        ordenAplicar: OrdenLista = orden,
        direccionAplicar: 'asc' | 'desc' = direccion,
        almacenAplicar: number | null = almacenId,
        sectorAplicar: number | null = sectorId,
    ) => {
        const params = new URLSearchParams();
        if (busqueda) params.append('busqueda', busqueda);
        if (almacenAplicar) params.append('almacen_id', almacenAplicar.toString());
        if (sectorAplicar) params.append('sector_id', sectorAplicar.toString());
        if (estadoAplicar) params.append('estado', estadoAplicar);
        if (soloConStock) params.append('solo_con_stock', 'true');
        params.append('per_page', String(perPage));
        params.append('orden', ordenAplicar);
        params.append('direccion', direccionAplicar);

        const url = `/inventario/control-vencimientos${params.toString() ? '?' + params.toString() : ''}`;
        router.get(
            url,
            {},
            {
                preserveState: true,
                replace: true,
            },
        );
    };

    const aplicarFiltros = () => visitarConEstado(estado);

    // Clic en una tarjeta: filtra por ese estado; si ya estaba activo, vuelve a "todos"
    const filtrarPorTarjeta = (valor: string) => {
        const nuevo = estado === valor ? 'todos' : valor;
        setEstado(nuevo);
        visitarConEstado(nuevo);
    };

    // Clic en un encabezado: ordena por esa columna; si ya era la activa, alterna asc/desc
    const ordenarPor = (columna: OrdenLista) => {
        const nuevaDireccion: 'asc' | 'desc' = orden === columna && direccion === 'asc' ? 'desc' : 'asc';
        setOrden(columna);
        setDireccion(nuevaDireccion);
        visitarConEstado(estado, columna, nuevaDireccion);
    };

    // Indicador de la columna activa (▲ asc / ▼ desc); el resto muestra ↕
    const indicadorOrden = (columna: OrdenLista) =>
        orden === columna ? (direccion === 'asc' ? ' ▲' : ' ▼') : ' ↕';

    // Enlace a merma o ajuste con el almacén y el producto ya preseleccionados.
    // El lote concreto lo elige la pantalla destino (no se preselecciona).
    const urlAccionLote = (lote: ProductoVencimiento, destino: 'merma' | 'ajuste') => {
        const codigo = lote.producto.codigo_barra || lote.producto.sku || '';
        const params = new URLSearchParams({ almacen_id: String(lote.almacen.id) });
        if (codigo) params.append('buscar', codigo);
        const ruta = destino === 'merma' ? '/inventario/mermas/registrar' : '/inventario/ajuste-tabla';
        return `${ruta}?${params.toString()}`;
    };

    // Cambiar de página o de tamaño conserva los filtros actuales (vienen en la URL de Laravel)
    const irAPagina = (url: string | null) => {
        if (!url) return;
        router.get(url, {}, { preserveState: true, preserveScroll: true, replace: true });
    };

    const cambiarPorPagina = (valor: number) => {
        setPerPage(valor);
        const params = new URLSearchParams(window.location.search);
        params.set('per_page', String(valor));
        params.delete('page');
        router.get(`/inventario/control-vencimientos?${params.toString()}`, {}, { preserveState: true, replace: true });
    };

    const limpiarFiltros = () => {
        setBusqueda('');
        setAlmacenId(null);
        setSectorId(null);
        setEstado('todos');
        router.get('/inventario/control-vencimientos');
    };

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Control de Vencimientos" />

            <div className="flex flex-col gap-3 p-3">
                {/* Header */}
                <div className="flex flex-col gap-2">
                    <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">Control de Vencimientos</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Vista completa de todos los lotes con fecha de vencimiento</p>
                </div>

                {/* Filtros */}
                <div className="space-y-3 rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="grid grid-cols-1 items-end gap-2 md:grid-cols-5">
                        {/* Búsqueda */}
                        <div>
                            <label htmlFor="filtro-busqueda" className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Buscar Producto</label>
                            <Input
                                id="filtro-busqueda"
                                type="text"
                                placeholder="Nombre, ID, SKU o código barra..." className="h-8 text-sm"
                                value={busqueda}
                                onChange={(e) => setBusqueda(e.target.value)}
                                onKeyPress={(e) => e.key === 'Enter' && aplicarFiltros()}
                            />
                        </div>

                        {/* Almacén */}
                        <div>
                            <label htmlFor="filtro-almacen" className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Almacén</label>
                            <select
                                id="filtro-almacen"
                                value={almacenId || ''}
                                onChange={(e) => {
                                    const nuevo = e.target.value ? Number(e.target.value) : null;
                                    setAlmacenId(nuevo);
                                    visitarConEstado(estado, orden, direccion, nuevo, sectorId);
                                }}
                                className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                                <option value="">Todos</option>
                                {almacenes.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.nombre}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Sector */}
                        <div>
                            <label htmlFor="filtro-sector" className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Sector</label>
                            <select
                                id="filtro-sector"
                                value={sectorId || ''}
                                onChange={(e) => {
                                    // Los selects aplican al instante (no esperan al botón Filtrar)
                                    const nuevo = e.target.value ? Number(e.target.value) : null;
                                    setSectorId(nuevo);
                                    visitarConEstado(estado, orden, direccion, almacenId, nuevo);
                                }}
                                className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                                <option value="">Todos</option>
                                {sectores.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        {s.nombre}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Estado */}
                        <div>
                            <label htmlFor="filtro-estado" className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Estado</label>
                            <select
                                id="filtro-estado"
                                value={estado}
                                onChange={(e) => {
                                    setEstado(e.target.value);
                                    visitarConEstado(e.target.value);
                                }}
                                className="h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                                {estadosDisponibles.map((s) => (
                                    <option key={s.value} value={s.value}>
                                        {s.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Solo con stock */}
                        <div>
                            <label className="flex flex-wrap cursor-pointer items-center gap-2">
                                <input
                                    type="checkbox"
                                    checked={soloConStock}
                                    onChange={(e) => setSoloConStock(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-2 focus:ring-blue-500 dark:border-slate-600"
                                />
                                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Solo con stock</span>
                            </label>
                        </div>
                    </div>
                    {/* Botones */}
                    <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" size="sm" onClick={aplicarFiltros} className="h-8 bg-blue-600 text-white hover:bg-blue-700">
                            Filtrar
                        </Button>
                        <Button type="button" size="sm" onClick={limpiarFiltros} variant="outline" className="h-8">
                            Limpiar
                        </Button>
                        <Button
                            type="button"
                            onClick={() => setIsModalOpen(true)}
                            size="sm" className="h-8 items-center gap-2 bg-green-600 text-white hover:bg-green-700"
                        >
                            <Printer className="h-4 w-4" />
                            Imprimir
                        </Button>
                    </div>
                </div>

                {/* Estadísticas */}
                {/* Cada tarjeta filtra por su estado (clic de nuevo para quitar el filtro) */}
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                    {[
                        { valor: 'vencido', titulo: 'Vencidos', cantidad: estadisticas.vencido, base: 'border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20', texto: 'text-red-600 dark:text-red-400', sub: 'text-red-700 dark:text-red-300', anillo: 'ring-red-500' },
                        { valor: 'critico', titulo: ETIQUETAS_ESTADO.critico, cantidad: estadisticas.critico, base: 'border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20', texto: 'text-red-600 dark:text-red-400', sub: 'text-red-700 dark:text-red-300', anillo: 'ring-red-500' },
                        { valor: 'urgente', titulo: ETIQUETAS_ESTADO.urgente, cantidad: estadisticas.urgente, base: 'border-orange-200 bg-orange-50 dark:border-orange-800 dark:bg-orange-900/20', texto: 'text-orange-600 dark:text-orange-400', sub: 'text-orange-700 dark:text-orange-300', anillo: 'ring-orange-500' },
                        { valor: 'atencion', titulo: ETIQUETAS_ESTADO.atencion, cantidad: estadisticas.atencion, base: 'border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-900/20', texto: 'text-yellow-600 dark:text-yellow-400', sub: 'text-yellow-700 dark:text-yellow-300', anillo: 'ring-yellow-500' },
                        { valor: 'vigente', titulo: ETIQUETAS_ESTADO.vigente, cantidad: estadisticas.vigente, base: 'border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-900/20', texto: 'text-green-600 dark:text-green-400', sub: 'text-green-700 dark:text-green-300', anillo: 'ring-green-500' },
                    ].map((t) => {
                        const activa = estado === t.valor;
                        return (
                            <button
                                key={t.valor}
                                type="button"
                                aria-pressed={activa}
                                onClick={() => filtrarPorTarjeta(t.valor)}
                                title={activa ? 'Quitar filtro' : `Ver solo ${t.titulo.toLowerCase()}`}
                                className={`cursor-pointer rounded-md border px-3 py-2 text-left transition hover:brightness-95 focus:outline-none focus-visible:ring-2 ${t.base} ${
                                    activa ? `ring-2 ${t.anillo}` : ''
                                }`}
                            >
                                <div className={`text-xl font-semibold tabular-nums ${t.texto}`}>{t.cantidad}</div>
                                <div className={`text-xs ${t.sub}`}>{t.titulo}{activa ? ' · filtrado' : ''}</div>
                            </button>
                        );
                    })}
                </div>

                {/* Tabla */}
                <div className={`overflow-hidden rounded-md border border-slate-200 bg-white transition-opacity dark:border-slate-800 dark:bg-slate-900 ${cargando ? 'opacity-60' : ''}`} aria-busy={cargando}>
                    {productos.length === 0 ? (
                        <div className="p-8 text-center">
                            <svg className="mx-auto mb-4 h-12 w-12 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                                />
                            </svg>
                            <h3 className="mb-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Sin resultados</h3>
                            <p className="text-slate-500 dark:text-slate-400">No hay lotes que coincidan con los filtros seleccionados.</p>
                        </div>
                    ) : (
                        <div className="flex flex-col">
                            <div className="overflow-x-auto">
                                <div className="h-2 bg-slate-200 dark:bg-slate-700"></div>
                            </div>
                            <div className="overflow-x-auto overflow-y-auto" style={{ maxHeight: '600px' }}>
                                <table className="w-full">
                                    <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
                                        <tr>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">ID</th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                <button type="button" onClick={() => ordenarPor('producto')} className="inline-flex items-center hover:text-slate-900 dark:hover:text-slate-100" title="Ordenar por producto">
                                                    Producto
                                                    <span className={orden === 'producto' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600'}>{indicadorOrden('producto')}</span>
                                                </button>
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                Código Barra
                                            </th>
                                            {/* <th className="px-2 py-2 text-left text-xs font-medium text-slate-500 dark:text-slate-300 uppercase tracking-wider">
                                            Categoría
                                        </th> */}
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                <button type="button" onClick={() => ordenarPor('almacen')} className="inline-flex items-center hover:text-slate-900 dark:hover:text-slate-100" title="Ordenar por almacén">
                                                    Almacén
                                                    <span className={orden === 'almacen' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600'}>{indicadorOrden('almacen')}</span>
                                                </button>
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                Sector
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                Lote
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                <button type="button" onClick={() => ordenarPor('stock')} className="inline-flex items-center hover:text-slate-900 dark:hover:text-slate-100" title="Ordenar por stock">
                                                    Stock
                                                    <span className={orden === 'stock' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600'}>{indicadorOrden('stock')}</span>
                                                </button>
                                            </th>
                                            {/* <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                Disponible
                                            </th> */}
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                <button type="button" onClick={() => ordenarPor('vencimiento')} className="inline-flex items-center hover:text-slate-900 dark:hover:text-slate-100" title="Ordenar por vencimiento">
                                                    Vencimiento
                                                    <span className={orden === 'vencimiento' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600'}>{indicadorOrden('vencimiento')}</span>
                                                </button>
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                <button type="button" onClick={() => ordenarPor('vencimiento')} className="inline-flex items-center hover:text-slate-900 dark:hover:text-slate-100" title="Ordenar por días para vencer (más urgentes primero)">
                                                    Días
                                                    <span className={orden === 'vencimiento' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600'}>{indicadorOrden('vencimiento')}</span>
                                                </button>
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                Estado
                                            </th>
                                            <th className="h-8 px-2 text-left text-[11px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                                                Acciones
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
                                        {productos.map((producto) => {
                                            // Solo vencido y crítico llevan fondo; urgente y atención llevan una franja
                                            // lateral de color; vigente no lleva marca (menos ruido visual).
                                            const getRowBgColor = () => {
                                                switch (producto.estado_vencimiento) {
                                                    case 'vencido':
                                                    case 'critico':
                                                        return 'bg-red-50/70 hover:bg-red-100/70 dark:bg-red-950/25 dark:hover:bg-red-950/40';
                                                    default:
                                                        return 'hover:bg-slate-50 dark:hover:bg-slate-800/60';
                                                }
                                            };
                                            const getFranjaColor = () => {
                                                switch (producto.estado_vencimiento) {
                                                    case 'vencido':
                                                        return 'border-l-red-600';
                                                    case 'critico':
                                                        return 'border-l-red-500';
                                                    case 'urgente':
                                                        return 'border-l-orange-400';
                                                    case 'atencion':
                                                        return 'border-l-yellow-400';
                                                    default:
                                                        return 'border-l-transparent';
                                                }
                                            };
                                            return (
                                                <tr key={producto.id} className={`transition-colors ${getRowBgColor()}`}>
                                                    <td className={`border-l-[3px] px-2 py-1.5 whitespace-nowrap text-[13px] ${getFranjaColor()}`}>
                                                        {producto.producto.id}
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100">
                                                            {producto.producto.nombre}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="font-mono text-xs text-slate-600 dark:text-slate-400">
                                                            {producto.producto.codigo_barra || producto.producto.sku || '—'}
                                                        </div>
                                                    </td>
                                                    {/* <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                <div className="text-sm text-slate-500 dark:text-slate-400">
                                                    {producto.producto.categoria.nombre}
                                                </div>
                                            </td> */}
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="text-xs text-slate-500 dark:text-slate-400">{producto.almacen.nombre}</div>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="text-xs text-slate-600 dark:text-slate-400">{producto.sector?.nombre || '—'}</div>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="font-mono text-xs text-slate-900 dark:text-slate-100">
                                                            {producto.lote || '—'}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="text-[13px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                                            {formatearNumero(producto.stock_actual)}
                                                        {producto.cantidad_reservada > 0 && (
                                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                disp. {formatearNumero(producto.cantidad_disponible)} · res. {formatearNumero(producto.cantidad_reservada)}
                                                            </div>
                                                        )}
                                                        </div>
                                                    </td>
                                                    {/* <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="text-sm text-slate-600 dark:text-slate-400">{formatearNumero(producto.cantidad_disponible)}</div>
                                                    </td> */}
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="text-[13px] text-slate-900 dark:text-slate-100">
                                                            {formatearFecha(producto.fecha_vencimiento)}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div
                                                            className={`text-[13px] font-medium tabular-nums ${
                                                                producto.dias_para_vencer <= 7
                                                                    ? 'text-red-600 dark:text-red-400'
                                                                    : producto.dias_para_vencer <= 15
                                                                      ? 'text-orange-600 dark:text-orange-400'
                                                                      : producto.dias_para_vencer <= 30
                                                                        ? 'text-yellow-600 dark:text-yellow-400'
                                                                        : 'text-green-600 dark:text-green-400'
                                                            }`}
                                                        >
                                                            {textoDias(producto.dias_para_vencer)}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <span
                                                            className={`inline-flex rounded px-1.5 py-px text-[11px] font-semibold ${obtenerClasesEstado(producto.estado_vencimiento)}`}
                                                        >
                                                            {obtenerLabelEstado(producto.estado_vencimiento)}
                                                        </span>
                                                    </td>
                                                    <td className="px-2 py-1.5 whitespace-nowrap text-[13px]">
                                                        <div className="flex gap-3">
                                                            {can('inventario.mermas.registrar') && (
                                                                <a
                                                                    href={urlAccionLote(producto, 'merma')}
                                                                    className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                                                    title="Registrar merma de este producto en el mismo almacén"
                                                                >
                                                                    Merma
                                                                </a>
                                                            )}
                                                            {can('inventario.ajuste.form') && (
                                                                <a
                                                                    href={urlAccionLote(producto, 'ajuste')}
                                                                    className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                                                                    title="Ajustar stock de este producto en el mismo almacén"
                                                                >
                                                                    Ajustar
                                                                </a>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            <div className="overflow-x-auto">
                                <div className="h-2 bg-slate-200 dark:bg-slate-700"></div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Info de resultados */}
                {paginacion?.total > 0 && (
                    <div className="flex flex-col items-center justify-between gap-2 text-xs text-slate-500 sm:flex-row dark:text-slate-400">
                        <div>
                            Mostrando <span className="font-medium">{paginacion.from}</span> a{' '}
                            <span className="font-medium">{paginacion.to}</span> de{' '}
                            <span className="font-medium">{paginacion.total}</span> lote{paginacion.total !== 1 ? 's' : ''}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <label htmlFor="por-pagina" className="text-xs">
                                Por página
                            </label>
                            <select
                                id="por-pagina"
                                value={perPage}
                                onChange={(e) => cambiarPorPagina(Number(e.target.value))}
                                className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                                <option value={25}>25</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>

                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => irAPagina(paginacion.prev_page_url)}
                                disabled={!paginacion.prev_page_url}
                            >
                                ← Anterior
                            </Button>
                            <span className="text-sm">
                                Página <span className="font-semibold">{paginacion.current_page}</span> de{' '}
                                <span className="font-semibold">{paginacion.last_page}</span>
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => irAPagina(paginacion.next_page_url)}
                                disabled={!paginacion.next_page_url}
                            >
                                Siguiente →
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* Modal de impresión */}
            <OutputSelectionModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} documentoId={0} tipoDocumento="control-vencimientos" />
        </AppLayout>
    );
}
