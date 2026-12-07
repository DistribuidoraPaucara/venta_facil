/**
 * Página: Nuevo fraccionamiento (/inventario/fraccionamientos-masivos/crear)
 *
 * Se elige el almacén, se agregan productos padre (escáner/ID/SKU + Enter, o por nombre) y por cada producto
 * hijo se escribe cuánto del padre se fracciona. El padre se descuenta la SUMA de sus filas.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, CountPill, Field, PageHeader } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AlertTriangle, ArrowLeft, ArrowRight, ExternalLink, Loader2, PackageOpen, Scissors, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';

interface Almacen {
    id: number;
    nombre: string;
}

interface ProductoBuscado {
    id: number;
    nombre: string;
    sku?: string;
    unidad_nombre?: string;
    codigos?: Array<{ codigo: string }>;
    stocks?: Array<{ almacen_id: number; cantidad_disponible: number }>;
    fraccionable?: boolean;
}

interface Conversion {
    producto_hijo_id: number;
    producto_hijo?: { nombre?: string; unidad_nombre?: string };
    unidad_destino_nombre?: string;
    factor_conversion: number | string;
}

// Un par padre → hijo. Un padre con varios hijos tiene una fila por hijo, cada una con su propia cantidad de padre:
// el padre se descuenta la SUMA de sus filas
interface FilaHijo {
    key: string;
    producto_hijo_id: number;
    nombre: string;
    unidad: string;
    factor: number;
    cantidad_padre: number;
    cantidad_hijo: number;
}

interface LineaFraccionamiento {
    key: string;
    producto_padre_id: number;
    nombre: string;
    unidad: string;
    hijos: FilaHijo[];
}

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Fraccionamiento', href: '/inventario/fraccionamientos-masivos' },
    { title: 'Nuevo', href: '/inventario/fraccionamientos-masivos/crear' },
];

const RAZONES: Record<string, string> = {
    fraccionamiento_manual: 'Manual',
    fraccionamiento_compra: 'Por compra',
    reagrupamiento: 'Reagrupamiento',
    ajuste_inventario: 'Ajuste de inventario',
};

const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';
const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

const EPS = 0.000001;
const nuevaKey = () => Math.random().toString(36).slice(2);
const cant = (n: number) => (Number.isFinite(n) ? n.toLocaleString('es-BO', { maximumFractionDigits: 2 }) : '0');

// Disponible del producto en el almacén, a partir de los registros de stock que trae la búsqueda
const disponibleEn = (p: ProductoBuscado, almacenId: number | null) =>
    (p.stocks ?? []).filter((s) => Number(s.almacen_id) === Number(almacenId)).reduce((t, s) => t + Number(s.cantidad_disponible || 0), 0);

const mensajeError = (e: unknown, porDefecto: string) =>
    axios.isAxiosError(e) ? (e.response?.data?.message ?? porDefecto) : e instanceof Error ? e.message : porDefecto;

export default function CrearFraccionamientoMasivo() {
    const [almacenes, setAlmacenes] = useState<Almacen[]>([]);
    const [almacenId, setAlmacenId] = useState<number | null>(null);
    const [razon, setRazon] = useState('fraccionamiento_manual');
    const [notas, setNotas] = useState('');

    const [lineas, setLineas] = useState<LineaFraccionamiento[]>([]);
    const [busqueda, setBusqueda] = useState('');
    const [resultados, setResultados] = useState<ProductoBuscado[]>([]);
    const [buscando, setBuscando] = useState(false);
    const [mostrarSugerencias, setMostrarSugerencias] = useState(false);
    // Producto que coincide exacto con lo buscado pero no se puede fraccionar (sin productos hijo configurados)
    const [noFraccionable, setNoFraccionable] = useState<ProductoBuscado | null>(null);
    const [guardando, setGuardando] = useState(false);

    // Disponible de cada producto (padres e hijos) en el almacén elegido
    const [stockAlmacen, setStockAlmacen] = useState<Record<number, number>>({});

    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const ultimaBusquedaRef = useRef(''); // para descartar respuestas de una búsqueda anterior
    const buscadorRef = useRef<HTMLInputElement>(null);
    const cajaBusquedaRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        axios
            .get('/api/almacenes')
            .then(({ data }) => {
                const lista: Almacen[] = Array.isArray(data) ? data : (data.data ?? []);
                setAlmacenes(lista);
                // Por defecto el almacén principal (o el único)
                const principal = lista.find((a) => /principal/i.test(a.nombre)) ?? (lista.length === 1 ? lista[0] : null);
                if (principal) setAlmacenId(principal.id);
            })
            .catch(() => toast.error('No se pudieron cargar los almacenes'));
    }, []);

    // Cerrar las sugerencias al hacer clic fuera del buscador
    useEffect(() => {
        const cerrar = (e: MouseEvent) => {
            if (cajaBusquedaRef.current && !cajaBusquedaRef.current.contains(e.target as Node)) setMostrarSugerencias(false);
        };
        document.addEventListener('mousedown', cerrar);
        return () => document.removeEventListener('mousedown', cerrar);
    }, []);

    const cargarStocks = async (ids: number[], almacen = almacenId) => {
        if (!almacen || ids.length === 0) return;
        try {
            const { data } = await axios.get('/api/productos/stock-total', { params: { almacen_id: almacen, product_ids: ids.join(',') } });
            if (data.success && data.data) {
                setStockAlmacen((prev) => ({ ...prev, ...Object.fromEntries(Object.entries(data.data).map(([id, v]) => [id, Number(v)])) }));
            }
        } catch {
            // El servidor vuelve a validar el stock al registrar
        }
    };

    // Al cambiar de almacén, el disponible de lo ya agregado es otro
    useEffect(() => {
        if (!almacenId) return;
        setStockAlmacen({});
        setResultados([]);
        const ids = lineas.flatMap((l) => [l.producto_padre_id, ...l.hijos.map((h) => h.producto_hijo_id)]);
        cargarStocks(ids, almacenId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [almacenId]);

    // Mínimo 2 caracteres, salvo un ID (solo dígitos: el producto #7 se busca con "7")
    const terminoValido = (termino: string) => termino.trim().length >= 2 || /^\d+$/.test(termino.trim());

    const buscarProductos = async (termino: string, soloFraccionables: boolean): Promise<ProductoBuscado[]> => {
        const { data } = await axios.get('/api/inventario/fraccionamientos/productos/disponibles', {
            params: { search: termino.trim(), ...(soloFraccionables ? { solo_fraccionables: 1 } : {}) },
        });
        return Array.isArray(data.data) ? data.data : [];
    };

    // Devuelve los resultados (para Enter) además de mostrarlos; [] si quedó obsoleta o falló
    const buscar = async (termino: string): Promise<ProductoBuscado[]> => {
        ultimaBusquedaRef.current = termino;
        if (!terminoValido(termino)) {
            setResultados([]);
            setBuscando(false);
            return [];
        }
        setBuscando(true);
        try {
            const lista = await buscarProductos(termino, true);
            if (ultimaBusquedaRef.current !== termino) return []; // llegó tarde: ya se buscó otra cosa
            setResultados(lista);
            return lista;
        } catch {
            setResultados([]);
            return [];
        } finally {
            if (ultimaBusquedaRef.current === termino) setBuscando(false);
        }
    };

    // Producto cuyo ID, SKU o código de barras es exactamente lo escrito (sin distinguir mayúsculas).
    // Prioridad como en ventas/compras: primero el ID; si ningún producto tiene ese ID, el SKU; después el código de barras
    const coincidenciaExacta = (lista: ProductoBuscado[], termino: string) => {
        const t = termino.trim().toLowerCase();
        return (
            (/^\d+$/.test(t) ? lista.find((p) => String(p.id) === t) : undefined) ??
            lista.find((p) => (p.sku ?? '').toLowerCase() === t) ??
            lista.find((p) => (p.codigos ?? []).some((c) => String(c.codigo).toLowerCase() === t))
        );
    };

    // Enter (o el escáner): busca YA, sin esperar el debounce, y agrega el producto exacto; si no hay exacto pero
    // solo un resultado, ese; si hay varios, quedan en la lista para elegir
    const confirmarBusqueda = async () => {
        const termino = busqueda;
        if (!terminoValido(termino)) return;
        if (debounceRef.current) clearTimeout(debounceRef.current);

        const lista = await buscar(termino);
        if (ultimaBusquedaRef.current !== termino) return; // se siguió escribiendo

        const elegido = coincidenciaExacta(lista, termino) ?? (lista.length === 1 ? lista[0] : undefined);
        if (elegido) {
            agregarProductoPadre(elegido);
        } else if (lista.length === 0) {
            // ¿Existe pero no es fraccionable? Decir cuál y por qué, en vez de "no se encontró"
            const existente = await buscarProductos(termino, false)
                .then((l) => coincidenciaExacta(l, termino))
                .catch(() => undefined);
            if (ultimaBusquedaRef.current !== termino) return;
            setNoFraccionable(existente ?? null);
            setMostrarSugerencias(true);
            toast.error(
                existente
                    ? `#${existente.id} ${existente.nombre} no se puede fraccionar: no tiene productos hijo configurados`
                    : `No existe un producto con ID, SKU o código "${termino.trim()}"`,
            );
        } else {
            setMostrarSugerencias(true);
            toast(`${lista.length} productos coinciden con "${termino.trim()}": elige uno de la lista`);
        }
    };

    const onCambioBusqueda = (valor: string) => {
        setNoFraccionable(null);
        setBusqueda(valor);
        setMostrarSugerencias(true);
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => buscar(valor), 300);
    };

    const agregarProductoPadre = async (producto: ProductoBuscado) => {
        if (lineas.some((l) => l.producto_padre_id === producto.id)) {
            toast.error(`"${producto.nombre}" ya está en la lista: cambia su cantidad allí`);
            return;
        }

        try {
            const { data } = await axios.get(`/api/inventario/fraccionamientos/producto/${producto.id}/conversiones`);
            const conversiones: Conversion[] = Array.isArray(data) ? data : Array.isArray(data.data) ? data.data : [];

            if (conversiones.length === 0) {
                toast.error(`"${producto.nombre}" no tiene productos hijo configurados.`);
                return;
            }

            const linea: LineaFraccionamiento = {
                key: nuevaKey(),
                producto_padre_id: producto.id,
                nombre: producto.nombre,
                unidad: producto.unidad_nombre || '',
                hijos: conversiones.map((conv) => ({
                    key: nuevaKey(),
                    producto_hijo_id: conv.producto_hijo_id,
                    nombre: conv.producto_hijo?.nombre || `#${conv.producto_hijo_id}`,
                    unidad: conv.unidad_destino_nombre || conv.producto_hijo?.unidad_nombre || '',
                    factor: Number(conv.factor_conversion) || 0,
                    cantidad_padre: 0,
                    cantidad_hijo: 0,
                })),
            };

            setLineas((prev) => [...prev, linea]);
            setStockAlmacen((prev) => ({ ...prev, [producto.id]: disponibleEn(producto, almacenId) }));
            cargarStocks([producto.id, ...linea.hijos.map((h) => h.producto_hijo_id)]);

            setBusqueda('');
            setResultados([]);
            setMostrarSugerencias(false);
            setTimeout(() => buscadorRef.current?.focus(), 0); // listo para el siguiente
        } catch {
            toast.error('Error al cargar los productos hijo');
        }
    };

    const actualizarHijo = (lineaKey: string, hijoKey: string, campo: 'cantidad_padre' | 'cantidad_hijo', valor: string) => {
        const n = valor === '' ? 0 : Math.max(0, Number(valor) || 0);
        setLineas((prev) =>
            prev.map((l) =>
                l.key !== lineaKey
                    ? l
                    : {
                          ...l,
                          hijos: l.hijos.map((h) => {
                              if (h.key !== hijoKey) return h;
                              // La cantidad de padre recalcula la del hijo con el factor; la del hijo se puede ajustar a mano
                              return campo === 'cantidad_padre' ? { ...h, cantidad_padre: n, cantidad_hijo: n * h.factor } : { ...h, cantidad_hijo: n };
                          }),
                      },
            ),
        );
    };

    const eliminarLinea = (lineaKey: string) => setLineas((prev) => prev.filter((l) => l.key !== lineaKey));

    // Por padre: cuánto se usa (suma de sus filas) y cuánto queda en el almacén
    const usoPadre = (l: LineaFraccionamiento) => l.hijos.reduce((t, h) => t + h.cantidad_padre, 0);
    const lineasSinStock = lineas.filter((l) => usoPadre(l) > (stockAlmacen[l.producto_padre_id] ?? 0) + EPS);
    const filasConCantidad = lineas.reduce((t, l) => t + l.hijos.filter((h) => h.cantidad_padre > 0 && h.cantidad_hijo > 0).length, 0);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();

        if (!almacenId) {
            toast.error('Selecciona un almacén');
            return;
        }
        if (lineasSinStock.length > 0) {
            toast.error(`Stock insuficiente en el almacén: ${lineasSinStock.map((l) => l.nombre).join(', ')}`);
            return;
        }

        const detalles = lineas.flatMap((l) =>
            l.hijos
                .filter((h) => h.cantidad_padre > 0 && h.cantidad_hijo > 0)
                .map((h) => ({
                    producto_padre_id: l.producto_padre_id,
                    cantidad_padre: h.cantidad_padre,
                    producto_hijo_id: h.producto_hijo_id,
                    cantidad_hijo: h.cantidad_hijo,
                    factor_conversion: h.factor || undefined,
                })),
        );

        if (detalles.length === 0) {
            toast.error('Escribe la cantidad a fraccionar de al menos un producto');
            return;
        }

        setGuardando(true);
        try {
            const { data } = await axios.post('/api/inventario/fraccionamientos-masivos', {
                almacen_id: almacenId,
                sector_id: 0,
                razon,
                notas: notas.trim() || null,
                detalles,
            });
            toast.success(data?.data?.id ? `Fraccionamiento FM-${data.data.id} registrado` : 'Fraccionamiento registrado');
            router.visit('/inventario/fraccionamientos-masivos');
        } catch (error) {
            toast.error(mensajeError(error, 'Error al registrar'));
        } finally {
            setGuardando(false);
        }
    };

    const almacenNombre = almacenes.find((a) => a.id === almacenId)?.nombre;

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Nuevo fraccionamiento" />

            {/* El formulario envuelve la página; Enter en los inputs no lo envía (solo el botón) */}
            <form
                onSubmit={handleSubmit}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault();
                }}
                className={cn('space-y-3 p-3 md:p-4', lineas.length > 0 && 'pb-28')}
            >
                <PageHeader
                    title="Nuevo fraccionamiento"
                    description="Elige el almacén, agrega los productos padre y escribe cuánto fraccionar hacia cada producto hijo"
                    actions={
                        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                            <Link href="/inventario/fraccionamientos-masivos">
                                <ArrowLeft className="h-3.5 w-3.5" /> Historial
                            </Link>
                        </Button>
                    }
                />

                <BentoCard title="Datos de la operación" bodyClassName="grid gap-3 md:grid-cols-[minmax(0,14rem)_minmax(0,12rem)_1fr]">
                    <Field label="Almacén" htmlFor="almacen" required hint={lineas.length > 0 ? 'Al cambiarlo se recalcula el disponible' : undefined}>
                        <select id="almacen" value={almacenId ?? ''} onChange={(e) => setAlmacenId(Number(e.target.value) || null)} className={inputDenso}>
                            <option value="">Selecciona almacén</option>
                            {almacenes.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.nombre}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Razón" htmlFor="razon">
                        <select id="razon" value={razon} onChange={(e) => setRazon(e.target.value)} className={inputDenso}>
                            {Object.entries(RAZONES).map(([v, l]) => (
                                <option key={v} value={v}>
                                    {l}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Notas" htmlFor="notas">
                        <input
                            id="notas"
                            type="text"
                            value={notas}
                            onChange={(e) => setNotas(e.target.value)}
                            maxLength={1000}
                            placeholder="Observaciones (opcional)"
                            className={inputDenso}
                        />
                    </Field>
                </BentoCard>

                <BentoCard
                    title="Productos a fraccionar"
                    description="Solo aparecen los productos con productos hijo configurados"
                    icon={Scissors}
                    aside={lineas.length > 0 ? <CountPill>{lineas.length}</CountPill> : undefined}
                    bodyClassName="p-0"
                >
                    {/* Buscador de productos padre */}
                    <div ref={cajaBusquedaRef} className="relative z-20 border-b px-3 py-2.5">
                        <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                ref={buscadorRef}
                                type="search"
                                value={busqueda}
                                disabled={!almacenId}
                                onChange={(e) => onCambioBusqueda(e.target.value)}
                                onFocus={() => setMostrarSugerencias(true)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        confirmarBusqueda();
                                    } else if (e.key === 'Escape') {
                                        setMostrarSugerencias(false);
                                    }
                                }}
                                placeholder={almacenId ? 'ID, SKU o código + Enter para agregar directo · o escribe el nombre y elige' : 'Primero elige el almacén'}
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar producto padre"
                            />
                            {buscando && <Loader2 className="absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />}
                        </div>

                        {mostrarSugerencias && terminoValido(busqueda) && (
                            <div className="absolute inset-x-3 top-full mt-1 max-h-72 overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-lg">
                                {buscando && resultados.length === 0 ? (
                                    <div className="flex items-center justify-center gap-2 p-3 text-xs text-muted-foreground">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando…
                                    </div>
                                ) : resultados.length === 0 && noFraccionable ? (
                                    <div className="flex items-start gap-2 p-3 text-xs">
                                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                        <div>
                                            <span className="font-medium">
                                                #{noFraccionable.id} {noFraccionable.nombre}
                                            </span>{' '}
                                            no se puede fraccionar: no tiene productos hijo configurados.{' '}
                                            <a
                                                href={`/productos/${noFraccionable.id}/edit`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2 hover:text-foreground"
                                            >
                                                Configurarlo <ExternalLink className="h-3 w-3" />
                                            </a>
                                        </div>
                                    </div>
                                ) : resultados.length === 0 ? (
                                    <div className="p-3 text-center text-xs text-muted-foreground">No hay productos fraccionables que coincidan</div>
                                ) : (
                                    resultados.map((p, i) => {
                                        const disponible = disponibleEn(p, almacenId);
                                        const yaAgregado = lineas.some((l) => l.producto_padre_id === p.id);
                                        return (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => agregarProductoPadre(p)}
                                                className={cn('flex w-full items-center justify-between gap-3 border-b px-3 py-2 text-left last:border-b-0 hover:bg-muted', i === 0 && 'bg-muted/50')}
                                            >
                                                <div className="min-w-0">
                                                    <div className="truncate text-[13px] font-medium">
                                                        {p.nombre}
                                                        {yaAgregado && <span className="ml-2 text-[11px] font-normal text-muted-foreground">· ya agregado</span>}
                                                    </div>
                                                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                                                        #{p.id}
                                                        {p.sku && ` · ${p.sku}`}
                                                        {p.codigos && p.codigos.length > 0 && ` · ${p.codigos.map((c) => c.codigo).join(', ')}`}
                                                    </div>
                                                </div>
                                                <div className="shrink-0 text-right" title={`Disponible en ${almacenNombre ?? 'el almacén'}`}>
                                                    <div className={cn('font-mono text-[13px] font-semibold tabular-nums', disponible <= 0 && 'text-red-600 dark:text-red-400')}>
                                                        {cant(disponible)}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground">{disponible <= 0 ? 'sin stock' : p.unidad_nombre}</div>
                                                </div>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        )}
                    </div>

                    {lineas.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                            <PackageOpen className="h-8 w-8 text-muted-foreground/60" />
                            <p className="text-sm font-medium">Aún no agregaste productos</p>
                            <p className="max-w-md text-xs text-muted-foreground">
                                Escanea o escribe el código del producto padre (la caja, bolsa o paquete) y presiona Enter. Se agregan todos sus productos hijo
                                para que escribas cuánto fraccionar.
                            </p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        <th className={th}>Producto padre</th>
                                        <th className={cn(th, 'text-right')} title="Disponible en el almacén → lo que queda después de fraccionar">
                                            Padre en almacén
                                        </th>
                                        <th className={th}>Producto hijo</th>
                                        <th className={cn(th, 'text-right')}>Fraccionar</th>
                                        <th className={cn(th, 'text-right')}>Obtiene</th>
                                        <th className={cn(th, 'text-right')} title="Disponible en el almacén → lo que queda después de fraccionar">
                                            Hijo en almacén
                                        </th>
                                        <th className={cn(th, 'w-10')} />
                                    </tr>
                                </thead>
                                {lineas.map((linea) => {
                                    const disponiblePadre = stockAlmacen[linea.producto_padre_id] ?? 0;
                                    const usado = usoPadre(linea);
                                    const quedaPadre = disponiblePadre - usado;
                                    const sinStock = quedaPadre < -EPS;

                                    return (
                                        <tbody key={linea.key} className="divide-y border-b last:border-b-0">
                                            {linea.hijos.map((hijo, idx) => {
                                                const disponibleHijo = stockAlmacen[hijo.producto_hijo_id] ?? 0;
                                                const esperado = hijo.cantidad_padre * hijo.factor;
                                                const difiereDelFactor = hijo.cantidad_padre > 0 && hijo.factor > 0 && Math.abs(hijo.cantidad_hijo - esperado) > EPS;

                                                return (
                                                    <tr key={hijo.key} className="hover:bg-muted/30">
                                                        {idx === 0 && (
                                                            <>
                                                                <td className="px-3 py-1.5 align-top" rowSpan={linea.hijos.length}>
                                                                    <div className="font-medium">{linea.nombre}</div>
                                                                    <div className="font-mono text-[11px] text-muted-foreground">#{linea.producto_padre_id}</div>
                                                                </td>
                                                                <td className="px-3 py-1.5 text-right align-top whitespace-nowrap" rowSpan={linea.hijos.length}>
                                                                    <div className="font-mono tabular-nums">
                                                                        <span className={cn('font-semibold', disponiblePadre <= 0 && 'text-red-600 dark:text-red-400')}>{cant(disponiblePadre)}</span>
                                                                        {usado > 0 && (
                                                                            <span className={cn('ml-1', sinStock ? 'font-semibold text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
                                                                                → {cant(quedaPadre)}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="text-[11px] text-muted-foreground">{linea.unidad}</div>
                                                                    {sinStock && (
                                                                        <div className="mt-0.5 inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                                                                            <AlertTriangle className="h-3 w-3" /> No alcanza
                                                                        </div>
                                                                    )}
                                                                </td>
                                                            </>
                                                        )}
                                                        <td className="px-3 py-1.5">
                                                            <div className="flex items-center gap-1">
                                                                <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                                                                {hijo.nombre}
                                                            </div>
                                                            {hijo.factor > 0 && (
                                                                <div className="pl-4 text-[11px] text-muted-foreground">
                                                                    1 {linea.unidad} = {cant(hijo.factor)} {hijo.unidad}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-1.5 text-right">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                inputMode="decimal"
                                                                value={hijo.cantidad_padre || ''}
                                                                onChange={(e) => actualizarHijo(linea.key, hijo.key, 'cantidad_padre', e.target.value)}
                                                                onFocus={(e) => e.target.select()}
                                                                placeholder="0"
                                                                className={cn(inputDenso, 'w-24 text-right font-mono tabular-nums', sinStock && hijo.cantidad_padre > 0 && 'border-red-400')}
                                                                aria-label={`Cantidad de ${linea.nombre} a fraccionar en ${hijo.nombre}`}
                                                            />
                                                        </td>
                                                        <td className="px-3 py-1.5 text-right">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                inputMode="decimal"
                                                                value={hijo.cantidad_hijo || ''}
                                                                onChange={(e) => actualizarHijo(linea.key, hijo.key, 'cantidad_hijo', e.target.value)}
                                                                onFocus={(e) => e.target.select()}
                                                                placeholder="0"
                                                                className={cn(inputDenso, 'w-24 text-right font-mono tabular-nums', difiereDelFactor && 'border-amber-500')}
                                                                aria-label={`Cantidad de ${hijo.nombre} que se obtiene`}
                                                            />
                                                            {difiereDelFactor && (
                                                                <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400" title="No coincide con el factor de conversión">
                                                                    <AlertTriangle className="h-3 w-3" /> Según factor: {cant(esperado)}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                            <div className="font-mono tabular-nums">
                                                                <span className="text-muted-foreground">{cant(disponibleHijo)}</span>
                                                                {hijo.cantidad_hijo > 0 && (
                                                                    <span className="ml-1 font-semibold text-emerald-600 dark:text-emerald-400">→ {cant(disponibleHijo + hijo.cantidad_hijo)}</span>
                                                                )}
                                                            </div>
                                                            <div className="text-[11px] text-muted-foreground">{hijo.unidad}</div>
                                                        </td>
                                                        {idx === 0 && (
                                                            <td className="px-2 py-1.5 text-center align-top" rowSpan={linea.hijos.length}>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => eliminarLinea(linea.key)}
                                                                    title="Quitar de la lista"
                                                                    aria-label={`Quitar ${linea.nombre}`}
                                                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                                                >
                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                </button>
                                                            </td>
                                                        )}
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    );
                                })}
                            </table>
                        </div>
                    )}
                </BentoCard>

                {/* Barra de acciones fija (la ventana es la que hace scroll, no el main) */}
                {lineas.length > 0 && (
                    <div className="fixed inset-x-0 bottom-3 z-40 mx-auto flex w-[min(56rem,calc(100%-1.5rem))] flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/95 px-3 py-2 shadow-lg backdrop-blur">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span>
                                <span className="font-mono font-semibold text-foreground tabular-nums">{lineas.length}</span> producto{lineas.length !== 1 ? 's' : ''} padre
                            </span>
                            <span>
                                <span className="font-mono font-semibold text-foreground tabular-nums">{filasConCantidad}</span> línea{filasConCantidad !== 1 ? 's' : ''} con cantidad
                            </span>
                            {almacenNombre && <span>en {almacenNombre}</span>}
                            {lineasSinStock.length > 0 && (
                                <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                    {lineasSinStock.length} sin stock suficiente
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button asChild type="button" variant="ghost" size="sm" className="h-8">
                                <Link href="/inventario/fraccionamientos-masivos">Cancelar</Link>
                            </Button>
                            <Button type="submit" size="sm" className="h-8 gap-1.5" disabled={guardando || filasConCantidad === 0 || lineasSinStock.length > 0}>
                                {guardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
                                {guardando ? 'Registrando…' : 'Registrar fraccionamiento'}
                            </Button>
                        </div>
                    </div>
                )}
            </form>
        </AppLayout>
    );
}
