/**
 * Nueva reposición: traslada mercadería del almacén principal (depósito) a la sala de ventas.
 * La lista de productos cerca del mínimo llega diferida (Inertia::defer) y se pre-selecciona con la
 * cantidad sugerida. Al guardar, el backend mueve el stock en el acto (queda RECIBIDA).
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { Deferred, Head, Link, useForm } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { route } from '@/infrastructure/routing/routes';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { Field, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/presentation/components/ui/tooltip';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  ListChecks,
  Loader2,
  Package,
  PackageX,
  Search,
  Truck,
  X,
  type LucideIcon,
} from 'lucide-react';

interface Almacen {
  id: number;
  nombre: string;
}

interface CodigoBarra {
  id: number;
  codigo: string;
  es_principal: boolean;
}

interface Sector {
  id: number;
  nombre: string;
}

interface Producto {
  id: number;
  nombre: string;
  sku: string;
  stock_actual?: number;
  stock_minimo_requerido?: number;
  stock_maximo_requerido?: number;
  umbral_advertencia?: number;
  stock_principal?: number;
  cantidad_sugerida?: number;
  sector?: Sector;
  codigos_barra?: CodigoBarra[];
  proveedores_producto?: Array<{ id: number; nombre: string }>; // todos sus proveedores, el principal primero
}

interface Props {
  almacenes: Almacen[];
  productosStockBajo?: Producto[];
}

interface Detalle {
  producto_id: number;
  cantidad_solicitada: number;
}

type EstadoFila = 'critico' | 'alerta' | 'ok';

// El color se usa solo para el estado, y siempre con icono + texto
const ESTADOS: Record<EstadoFila, { etiqueta: string; icono: LucideIcon; chip: string; texto: string }> = {
  critico: {
    etiqueta: 'Crítico',
    icono: PackageX,
    chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
    texto: 'text-red-600 dark:text-red-400',
  },
  alerta: {
    etiqueta: 'Alerta',
    icono: AlertTriangle,
    chip: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
    texto: 'text-amber-600 dark:text-amber-400',
  },
  ok: {
    etiqueta: 'OK',
    icono: CheckCircle2,
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
    texto: 'text-emerald-600 dark:text-emerald-400',
  },
};

const formatearNumero = (num: number | string | undefined): string => {
  if (num === undefined || num === null || num === '') return '0';
  const n = typeof num === 'string' ? parseFloat(num) : num;
  if (isNaN(n)) return '0';
  if (Number.isInteger(n)) return n.toString();
  return parseFloat(n.toFixed(2)).toString();
};

const formatearCantidad = (cantidad: number | string | undefined): number | string => {
  if (cantidad === undefined || cantidad === null || cantidad === '') return '';
  const n = typeof cantidad === 'string' ? parseFloat(cantidad) : cantidad;
  if (isNaN(n)) return '';
  if (Number.isInteger(n)) return n;
  return parseFloat(n.toFixed(2));
};

const normalizar = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const estadoDe = (p: Producto): EstadoFila => {
  const stock = Number(p.stock_actual ?? 0);
  if (stock < Number(p.stock_minimo_requerido ?? 0)) return 'critico';
  if (stock <= Number(p.umbral_advertencia ?? 0)) return 'alerta';
  return 'ok';
};

// Qué tan lejos está del mínimo (menor = más urgente)
const nivelStock = (p: Producto) => {
  const minimo = Number(p.stock_minimo_requerido ?? 0);
  return minimo > 0 ? Number(p.stock_actual ?? 0) / minimo : Infinity;
};

function ReposicionesCreate({ almacenes, productosStockBajo: productosStockBajoProp }: Props) {
  // Prop diferida (Inertia::defer): llega undefined mientras el backend calcula
  // el stock bajo de todos los productos en segundo plano.
  const cargandoProductos = productosStockBajoProp === undefined;
  const productosStockBajo = productosStockBajoProp ?? [];

  // Almacenes por defecto, por nombre (igual que el backend)
  const almacenPrincipal = almacenes.find((a) => a.nombre.toLowerCase().includes('principal'));
  const salaVentas = almacenes.find((a) => a.nombre.toLowerCase().includes('sala de ventas') || a.nombre.toLowerCase().includes('venta'));

  const { data, setData, post, errors, processing } = useForm({
    almacen_origen_id: almacenPrincipal?.id.toString() || '',
    almacen_destino_id: salaVentas?.id.toString() || '',
    observaciones: '',
    detalles: [] as Detalle[],
  });

  const [cantidadesPorProducto, setCantidadesPorProducto] = useState<Record<number, number>>({});
  const [productosSeleccionados, setProductosSeleccionados] = useState<Set<number>>(new Set());
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'todos' | 'criticos' | 'alerta' | 'seleccionados'>('todos');
  const [filtroSector, setFiltroSector] = useState('');
  const [filtroProveedor, setFiltroProveedor] = useState(''); // '' = todos, 'sin' = sin proveedor, o id

  // Al llegar los productos: cargar la cantidad sugerida de TODOS (así "Seleccionar todos"
  // muestra lo mismo que se envía) y auto-seleccionar los que tienen sugerencia > 0
  useEffect(() => {
    if (!productosStockBajoProp) return;

    const nuevasCantidades: Record<number, number> = {};
    const nuevosSeleccionados = new Set<number>();

    productosStockBajoProp.forEach((p) => {
      const sugerida = Math.floor(Number(p.cantidad_sugerida ?? 0));
      nuevasCantidades[p.id] = sugerida;
      if (sugerida > 0) nuevosSeleccionados.add(p.id);
    });

    setCantidadesPorProducto(nuevasCantidades);
    setProductosSeleccionados(nuevosSeleccionados);
  }, [productosStockBajoProp]);

  const obtenerCantidad = (producto: Producto) => cantidadesPorProducto[producto.id] ?? 0;

  const validarFila = (producto: Producto): string | null => {
    const cantidad = obtenerCantidad(producto);
    if (cantidad <= 0) return 'Debe ser mayor a 0';
    if (!Number.isInteger(cantidad)) return 'Debe ser un número entero';
    if (cantidad > Number(producto.stock_principal ?? 0)) return 'Supera el stock del depósito';
    return null;
  };

  // Sincronizar detalles con productos seleccionados
  useEffect(() => {
    setData(
      'detalles',
      productosStockBajo
        .filter((p) => productosSeleccionados.has(p.id))
        .map((p) => ({ producto_id: p.id, cantidad_solicitada: obtenerCantidad(p) })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productosSeleccionados, cantidadesPorProducto]);

  const toggleProductoSeleccionado = (productoId: number) => {
    const nuevos = new Set(productosSeleccionados);
    if (nuevos.has(productoId)) nuevos.delete(productoId);
    else nuevos.add(productoId);
    setProductosSeleccionados(nuevos);
  };

  const productosElegidos = productosStockBajo.filter((p) => productosSeleccionados.has(p.id));
  const erroresPorProducto: Record<number, string> = {};
  productosElegidos.forEach((p) => {
    const error = validarFila(p);
    if (error) erroresPorProducto[p.id] = error;
  });
  const cantidadErrores = Object.keys(erroresPorProducto).length;
  const mismoAlmacen = data.almacen_origen_id !== '' && data.almacen_origen_id === data.almacen_destino_id;
  const totalUnidades = productosElegidos.reduce((s, p) => s + obtenerCantidad(p), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mismoAlmacen) {
      toast.error('El almacén de origen y el de destino deben ser distintos');
      return;
    }
    if (data.detalles.length === 0) {
      toast.error('Selecciona al menos un producto');
      return;
    }
    if (cantidadErrores > 0) {
      toast.error(`Hay ${cantidadErrores} producto(s) con cantidades inválidas`);
      return;
    }

    // El backend redirige al listado al terminar
    post(route('reposiciones.store'), {
      onSuccess: () => toast.success('Reposición procesada: el stock ya pasó a destino'),
      onError: (errs) => toast.error(Object.values(errs).join(' ') || 'No se pudo procesar la reposición', { duration: 8000 }),
    });
  };

  // ===== Filtros de la tabla =====
  const sectores = Array.from(new Set(productosStockBajo.map((p) => p.sector?.nombre).filter((s): s is string => !!s))).sort((a, b) =>
    a.localeCompare(b),
  );

  // Proveedores de los productos de la lista, con cuántos productos tiene cada uno
  const opcionesProveedor = Array.from(
    productosStockBajo
      .flatMap((p) => p.proveedores_producto ?? [])
      .reduce((m, pr) => m.set(pr.id, { id: pr.id, nombre: pr.nombre, cantidad: (m.get(pr.id)?.cantidad ?? 0) + 1 }), new Map<number, { id: number; nombre: string; cantidad: number }>())
      .values(),
  ).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const sinProveedor = productosStockBajo.filter((p) => !p.proveedores_producto?.length).length;

  // Búsqueda, sector y proveedor se aplican primero, para que los contadores de las pestañas los reflejen
  const termino = normalizar(busqueda.trim());
  const productosBuscados = productosStockBajo.filter((p) => {
    if (filtroSector && p.sector?.nombre !== filtroSector) return false;
    // Proveedor: cualquiera de los suyos, no solo el principal
    if (filtroProveedor === 'sin' && p.proveedores_producto?.length) return false;
    if (filtroProveedor && filtroProveedor !== 'sin' && !p.proveedores_producto?.some((pr) => String(pr.id) === filtroProveedor)) return false;
    if (!termino) return true;
    const codigos = (p.codigos_barra ?? []).map((c) => c.codigo).join(' ');
    return normalizar(`${p.nombre} ${p.sku ?? ''} ${p.id} ${codigos}`).includes(termino);
  });

  const esCritico = (p: Producto) => estadoDe(p) === 'critico';
  const conteos = {
    todos: productosBuscados.length,
    criticos: productosBuscados.filter(esCritico).length,
    alerta: productosBuscados.filter((p) => !esCritico(p)).length,
    seleccionados: productosBuscados.filter((p) => productosSeleccionados.has(p.id)).length,
  };

  const productosFiltrados = productosBuscados
    .filter((p) => {
      if (filtroEstado === 'criticos') return esCritico(p);
      if (filtroEstado === 'alerta') return !esCritico(p);
      if (filtroEstado === 'seleccionados') return productosSeleccionados.has(p.id);
      return true;
    })
    .sort((a, b) => nivelStock(a) - nivelStock(b));

  const hayFiltros = termino !== '' || filtroSector !== '' || filtroProveedor !== '' || filtroEstado !== 'todos';
  const seleccionadosOcultos = productosElegidos.filter((p) => !productosFiltrados.some((f) => f.id === p.id)).length;
  const todosVisiblesSeleccionados = productosFiltrados.length > 0 && productosFiltrados.every((p) => productosSeleccionados.has(p.id));

  // Seleccionar/deseleccionar actúan solo sobre las filas visibles con los filtros actuales
  const alternarVisibles = (marcar: boolean) => {
    const nuevos = new Set(productosSeleccionados);
    productosFiltrados.forEach((p) => (marcar ? nuevos.add(p.id) : nuevos.delete(p.id)));
    setProductosSeleccionados(nuevos);
  };

  const limpiarFiltros = () => {
    setBusqueda('');
    setFiltroSector('');
    setFiltroProveedor('');
    setFiltroEstado('todos');
  };

  const pestanas: { valor: typeof filtroEstado; etiqueta: string; conteo: number; icono?: LucideIcon; tono?: string }[] = [
    { valor: 'todos', etiqueta: 'Todos', conteo: conteos.todos },
    { valor: 'criticos', etiqueta: 'Críticos', conteo: conteos.criticos, icono: ESTADOS.critico.icono, tono: ESTADOS.critico.texto },
    { valor: 'alerta', etiqueta: 'Alerta', conteo: conteos.alerta, icono: ESTADOS.alerta.icono, tono: ESTADOS.alerta.texto },
    { valor: 'seleccionados', etiqueta: 'Seleccionados', conteo: conteos.seleccionados, icono: ListChecks },
  ];

  const nombreAlmacen = (id: string) => almacenes.find((a) => String(a.id) === id)?.nombre;
  // La lista de sugeridos se calcula siempre para principal → sala (lo que el backend detecta por nombre)
  const rutaDistintaALaSugerida =
    !!almacenPrincipal && !!salaVentas && (data.almacen_origen_id !== String(almacenPrincipal.id) || data.almacen_destino_id !== String(salaVentas.id));

  const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
  const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
  const puedeGuardar = !processing && !cargandoProductos && data.detalles.length > 0 && cantidadErrores === 0 && !mismoAlmacen;

  return (
    <>
      <Head title="Nueva reposición" />

      <form id="form-reposicion" onSubmit={submit} className="space-y-3 p-3 pb-28 md:p-4 md:pb-28">
        <PageHeader
          title="Nueva reposición"
          description="Productos cerca del mínimo en sala, con stock disponible en depósito"
          actions={
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5" /> Ordenado por urgencia
            </span>
          }
        />

        {/* Ruta del traslado + KPIs */}
        <div className="grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <section className="rounded-lg border bg-card px-4 py-3 shadow-xs">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
              <Field label="Origen (sale de)" htmlFor="almacen_origen_id" required error={errors.almacen_origen_id}>
                <select
                  id="almacen_origen_id"
                  value={data.almacen_origen_id}
                  onChange={(e) => setData('almacen_origen_id', e.target.value)}
                  className={cn(inputDenso, 'w-full')}
                >
                  <option value="">Seleccionar…</option>
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </Field>
              <ArrowRight className="mb-2 h-4 w-4 text-muted-foreground" />
              <Field label="Destino (entra a)" htmlFor="almacen_destino_id" required error={errors.almacen_destino_id}>
                <select
                  id="almacen_destino_id"
                  value={data.almacen_destino_id}
                  onChange={(e) => setData('almacen_destino_id', e.target.value)}
                  className={cn(inputDenso, 'w-full', mismoAlmacen && 'border-red-500')}
                >
                  <option value="">Seleccionar…</option>
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {mismoAlmacen ? (
              <p className="mt-2 flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
                <AlertCircle className="h-3 w-3" /> El origen y el destino deben ser distintos.
              </p>
            ) : rutaDistintaALaSugerida ? (
              <p className="mt-2 flex items-start gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                Las sugerencias y el stock de depósito se calcularon para {almacenPrincipal?.nombre} → {salaVentas?.nombre}.
              </p>
            ) : (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Al guardar, el stock pasa de {nombreAlmacen(data.almacen_origen_id) ?? 'origen'} a {nombreAlmacen(data.almacen_destino_id) ?? 'destino'} en el acto.
              </p>
            )}
          </section>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile
              className="md:col-span-1"
              label="Por reponer"
              icon={Package}
              accent="violet"
              value={cargandoProductos ? '—' : productosStockBajo.length}
              hint="Cerca del mínimo"
            />
            <StatTile
              className="md:col-span-1"
              label="Críticos"
              icon={ESTADOS.critico.icono}
              accent="red"
              value={cargandoProductos ? '—' : productosStockBajo.filter(esCritico).length}
              hint="Debajo del mínimo"
            />
            <StatTile
              className="md:col-span-1"
              label="Seleccionados"
              icon={ListChecks}
              accent="blue"
              value={cargandoProductos ? '—' : productosElegidos.length}
              hint={seleccionadosOcultos > 0 ? `${seleccionadosOcultos} ocultos por filtros` : 'Se van a reponer'}
            />
            <StatTile
              className="md:col-span-1"
              label="Unidades"
              icon={Truck}
              accent="emerald"
              value={cargandoProductos ? '—' : formatearNumero(totalUnidades)}
              hint="A trasladar"
            />
          </div>
        </div>

        {/* Tabla de productos (carga diferida: se pide aparte, sin bloquear la apertura de la página) */}
        <Deferred
          data="productosStockBajo"
          fallback={
            <div className="flex items-center justify-center gap-2 rounded-lg border bg-card py-14 text-sm text-muted-foreground shadow-xs">
              <Loader2 className="h-4 w-4 animate-spin" /> Calculando productos con stock bajo…
            </div>
          }
        >
          <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
            {/* Filtros */}
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
              <div className="relative min-w-[14rem] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                  placeholder="Nombre, SKU, código de barra o ID"
                  className={cn(inputDenso, 'w-full pl-8')}
                  aria-label="Buscar productos"
                />
              </div>
              <select value={filtroSector} onChange={(e) => setFiltroSector(e.target.value)} className={cn(inputDenso, 'max-w-[12rem]')} aria-label="Sector">
                <option value="">Todos los sectores</option>
                {sectores.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={filtroProveedor}
                onChange={(e) => setFiltroProveedor(e.target.value)}
                className={cn(inputDenso, 'max-w-[14rem]')}
                aria-label="Proveedor"
                title="Productos que se le compran a ese proveedor (no solo los que lo tienen como principal)"
              >
                <option value="">Todos los proveedores</option>
                {opcionesProveedor.map((pr) => (
                  <option key={pr.id} value={String(pr.id)}>
                    {pr.nombre} ({pr.cantidad})
                  </option>
                ))}
                {sinProveedor > 0 && <option value="sin">Sin proveedor ({sinProveedor})</option>}
              </select>
              {hayFiltros && (
                <button
                  type="button"
                  onClick={limpiarFiltros}
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" /> Limpiar
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
              <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label="Filtrar por estado">
                {pestanas.map((p) => {
                  const activa = filtroEstado === p.valor;
                  const Icono = p.icono;
                  return (
                    <button
                      key={p.valor}
                      type="button"
                      role="tab"
                      aria-selected={activa}
                      onClick={() => setFiltroEstado(p.valor)}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                        activa ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {Icono && <Icono className={cn('h-3.5 w-3.5', p.tono)} />}
                      {p.etiqueta}
                      <span className="font-mono tabular-nums text-muted-foreground">{p.conteo}</span>
                    </button>
                  );
                })}
              </div>
              <div className="ml-auto flex items-center gap-1">
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => alternarVisibles(true)}>
                  Seleccionar visibles
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => alternarVisibles(false)}>
                  Quitar visibles
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-[13px]">
                <thead className="border-b bg-muted/40">
                  <tr>
                    <th className={cn(th, 'w-9 text-center')}>
                      <input
                        type="checkbox"
                        checked={todosVisiblesSeleccionados}
                        onChange={(e) => alternarVisibles(e.target.checked)}
                        aria-label="Seleccionar los productos visibles"
                        className="h-3.5 w-3.5 cursor-pointer align-middle"
                      />
                    </th>
                    <th className={th}>Producto</th>
                    <th className={th}>SKU / Código</th>
                    <th className={cn(th, 'text-right')} title="Stock en sala: actual → después de reponer">
                      Sala
                    </th>
                    <th className={cn(th, 'text-right')} title="Límites de la sala">
                      Mín / Máx
                    </th>
                    <th className={cn(th, 'text-right')} title="Stock en depósito: actual → después de reponer">
                      Depósito
                    </th>
                    <th className={cn(th, 'text-right')}>A reponer</th>
                    <th className={th}>Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {productosFiltrados.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-3 py-12 text-center">
                        {productosStockBajo.length === 0 ? (
                          <div className="flex flex-col items-center gap-2">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-5 w-5" />
                            </span>
                            <p className="text-sm font-medium">La sala tiene stock suficiente</p>
                            <p className="text-xs text-muted-foreground">No hay productos que requieran reposición.</p>
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">Ningún producto coincide con los filtros</span>
                        )}
                      </td>
                    </tr>
                  )}
                  {productosFiltrados.map((producto) => {
                    const estado = estadoDe(producto);
                    const est = ESTADOS[estado];
                    const IconoEstado = est.icono;
                    const elegido = productosSeleccionados.has(producto.id);
                    const cantidad = elegido ? obtenerCantidad(producto) : 0;
                    const mostrarFinal = cantidad > 0;
                    const stockActual = Number(producto.stock_actual ?? 0);
                    const stockFinalSala = stockActual + cantidad;
                    const stockDeposito = Number(producto.stock_principal ?? 0);
                    const stockFinalDeposito = Math.round((stockDeposito - cantidad) * 100) / 100;
                    const minimo = Number(producto.stock_minimo_requerido ?? 0);
                    const maximo = Number(producto.stock_maximo_requerido ?? 0);
                    const superaMaximo = mostrarFinal && maximo > 0 && stockFinalSala > maximo;
                    const porcentaje = (valor: number) => (maximo > 0 ? Math.min(100, Math.max(0, (valor / maximo) * 100)) : 0);
                    const error = elegido ? erroresPorProducto[producto.id] : undefined;
                    const [principal, ...otros] = producto.codigos_barra ?? [];

                    return (
                      <tr key={producto.id} className={cn('align-top transition-colors', elegido ? 'hover:bg-muted/40' : 'text-muted-foreground hover:bg-muted/30')}>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={elegido}
                            onChange={() => toggleProductoSeleccionado(producto.id)}
                            aria-label={`Seleccionar ${producto.nombre}`}
                            className="h-3.5 w-3.5 cursor-pointer align-middle"
                          />
                        </td>
                        <td className="min-w-[15rem] px-3 py-2">
                          <div className={cn('font-medium', elegido && 'text-foreground')}>{producto.nombre}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                            <a
                              href={`/productos/${producto.id}/edit`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Editar producto en otra pestaña"
                              className="inline-flex items-center gap-0.5 font-mono hover:text-foreground hover:underline"
                            >
                              #{producto.id} <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                            {producto.sector?.nombre && <span>· {producto.sector.nombre}</span>}
                            {!!producto.proveedores_producto?.length && (
                              <span className="inline-flex items-center gap-1" title="Proveedores del producto">
                                · <Truck className="h-3 w-3" /> {producto.proveedores_producto.map((pr) => pr.nombre).join(', ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                          <div className="text-xs">{producto.sku || '—'}</div>
                          {principal ? (
                            <div className="flex items-center gap-1 font-mono text-[11px]">
                              <span>{principal.codigo}</span>
                              {otros.length > 0 && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="cursor-help rounded bg-muted px-1 font-sans text-[10px] text-foreground">+{otros.length}</span>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <div className="font-mono text-xs">
                                      {otros.map((c) => (
                                        <div key={c.id}>{c.codigo}</div>
                                      ))}
                                    </div>
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-muted-foreground/70">Sin código</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="font-mono tabular-nums">
                            <span className={cn(estado === 'critico' && est.texto)}>{formatearNumero(stockActual)}</span>
                            {mostrarFinal && (
                              <>
                                <span className="mx-1 text-muted-foreground">→</span>
                                <span
                                  className={cn('font-semibold', superaMaximo ? 'text-amber-600 dark:text-amber-400' : 'text-foreground')}
                                  title={superaMaximo ? 'Supera el stock máximo de la sala' : undefined}
                                >
                                  {formatearNumero(stockFinalSala)}
                                </span>
                              </>
                            )}
                          </div>
                          {/* Barra: stock actual y lo que se repone, sobre la escala 0 → máximo; la línea marca el mínimo */}
                          {maximo > 0 && (
                            <div className="relative mt-1 ml-auto h-1 w-24 overflow-hidden rounded-full bg-muted" title={`Mínimo ${formatearNumero(minimo)} · Máximo ${formatearNumero(maximo)}`}>
                              <div className={cn('absolute inset-y-0 left-0', estado === 'critico' ? 'bg-red-500' : 'bg-amber-400')} style={{ width: `${porcentaje(stockActual)}%` }} />
                              {mostrarFinal && (
                                <div
                                  className="absolute inset-y-0 bg-foreground/60"
                                  style={{ left: `${porcentaje(stockActual)}%`, width: `${porcentaje(stockFinalSala) - porcentaje(stockActual)}%` }}
                                />
                              )}
                              <div className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${porcentaje(minimo)}%` }} />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                          <span className="text-foreground">{formatearNumero(minimo)}</span> / {formatearNumero(maximo)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span>{formatearNumero(stockDeposito)}</span>
                          {mostrarFinal && (
                            <>
                              <span className="mx-1 text-muted-foreground">→</span>
                              <span className={cn('font-semibold', stockFinalDeposito < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
                                {formatearNumero(stockFinalDeposito)}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            step="1"
                            min="0"
                            value={formatearCantidad(cantidadesPorProducto[producto.id] ?? 0)}
                            onChange={(e) => setCantidadesPorProducto({ ...cantidadesPorProducto, [producto.id]: Number(e.target.value) || 0 })}
                            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                            disabled={!elegido}
                            aria-label={`Cantidad a reponer de ${producto.nombre}`}
                            aria-invalid={!!error}
                            className={cn(
                              inputDenso,
                              'h-7 w-20 text-right font-mono font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-50',
                              error && 'border-red-500 focus-visible:ring-red-500/30',
                            )}
                          />
                          {error && (
                            <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-red-600 dark:text-red-400">
                              <AlertCircle className="h-3 w-3" /> {error}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', est.chip)}>
                            <IconoEstado className="h-3 w-3" /> {est.etiqueta}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Deferred>

        {/* Barra de acciones flotante: resumen + botones siempre a la vista mientras se cargan cantidades */}
        <div className="fixed inset-x-0 bottom-3 z-40 mx-auto flex w-[min(56rem,calc(100%-1.5rem))] flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/95 px-4 py-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/85">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Truck className="h-4 w-4" />
            </span>
            <div className="text-xs">
              <p className="text-sm font-medium">
                <span className="font-mono tabular-nums">{productosElegidos.length}</span> de <span className="font-mono tabular-nums">{productosStockBajo.length}</span> producto(s) ·{' '}
                <span className="font-mono tabular-nums">{formatearNumero(totalUnidades)}</span> unidades
              </p>
              {cantidadErrores > 0 ? (
                <p className="flex items-center gap-1 text-red-600 dark:text-red-400">
                  <AlertCircle className="h-3 w-3" /> {cantidadErrores} con cantidad inválida: revisa las marcadas en rojo
                </p>
              ) : (
                <p className="text-muted-foreground">
                  {seleccionadosOcultos > 0 ? `Incluye ${seleccionadosOcultos} oculto(s) por los filtros. ` : ''}El stock se mueve al guardar.
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild disabled={processing}>
              <Link href={route('reposiciones.index')}>Cancelar</Link>
            </Button>
            <Button type="submit" size="sm" form="form-reposicion" disabled={!puedeGuardar}>
              {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}
              {processing ? 'Procesando…' : 'Crear reposición'}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}

ReposicionesCreate.layout = (page: React.ReactNode) => <AppLayout>{page}</AppLayout>;

export default ReposicionesCreate;
