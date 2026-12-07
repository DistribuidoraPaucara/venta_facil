/**
 * Productos para comprar: productos del almacén principal por debajo del mínimo.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 * Desde aquí se eligen productos y cantidades y se crea una orden de compra en BORRADOR.
 */
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Package,
  PackageX,
  Search,
  ShoppingCart,
  Truck,
  X,
  type LucideIcon,
} from 'lucide-react';

interface Sector {
  id: number;
  nombre: string;
}

interface CodigoBarra {
  id: number;
  codigo: string;
  es_principal: boolean;
}

interface Producto {
  id: number;
  nombre: string;
  sku: string;
  unidad?: { nombre: string };
  marca?: { nombre: string };
  stock_actual?: number;
  stock_minimo_requerido?: number;
  stock_maximo_requerido?: number;
  cantidad_sugerida?: number;
  sector?: Sector;
  codigos_barra?: CodigoBarra[];
  proveedor_id?: number | null;
  // Todos sus proveedores (el principal primero) con el último precio que cobraron
  proveedores_producto?: Array<{ id: number; nombre: string; ultimo_precio: number | null; fecha_ultima_compra: string | null; es_principal: boolean }>;
}

interface Almacen {
  id: number;
  nombre: string;
}

interface Proveedor {
  id: number;
  nombre: string;
  razon_social?: string | null;
}

interface Props {
  productosParaComprar: Producto[];
  almacenPrincipal: Almacen | null;
  proveedores: Proveedor[];
  puedeCrearCompra: boolean;
}

// Un solo criterio de estado para la tabla, las pestañas y las tarjetas del resumen
type Estado = 'critico' | 'bajo' | 'alerta';

const estadoDe = (p: Producto): Estado => {
  const stock = Number(p.stock_actual ?? 0);
  const minimo = Number(p.stock_minimo_requerido ?? 0);
  if (stock <= 0) return 'critico';
  if (stock < minimo * 0.5) return 'bajo';
  return 'alerta';
};

// El color se usa solo para el estado, y siempre con icono + texto
const ESTADOS: Record<Estado, { etiqueta: string; icono: LucideIcon; chip: string; texto: string }> = {
  critico: {
    etiqueta: 'Crítico',
    icono: PackageX,
    chip: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
    texto: 'text-red-600 dark:text-red-400',
  },
  bajo: {
    etiqueta: 'Bajo',
    icono: AlertTriangle,
    chip: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300',
    texto: 'text-orange-600 dark:text-orange-400',
  },
  alerta: {
    etiqueta: 'En alerta',
    icono: AlertCircle,
    chip: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
    texto: 'text-amber-600 dark:text-amber-400',
  },
};

function ChipEstado({ estado }: { estado: Estado }) {
  const e = ESTADOS[estado];
  const Icono = e.icono;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', e.chip)}>
      <Icono className="h-3 w-3" /> {e.etiqueta}
    </span>
  );
}

// stock_maximo 999999 = "sin máximo" (así lo guardan los formularios)
const maximoDe = (p: Producto) => {
  const max = Number(p.stock_maximo_requerido ?? 0);
  return max >= 999999 ? null : max;
};

// Qué tan lejos está del mínimo (menor = más urgente)
const nivelStock = (p: Producto) => {
  const minimo = Number(p.stock_minimo_requerido ?? 0);
  return minimo > 0 ? Number(p.stock_actual ?? 0) / minimo : Infinity;
};

const normalizar = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const unicos = (valores: (string | undefined)[]) =>
  Array.from(new Set(valores.filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));

// Cantidad inicial a pedir: la sugerida (hasta el máximo); sin máximo definido, lo que falta para el mínimo
const cantidadInicial = (p: Producto) => {
  const sugerida = Math.ceil(Number(p.cantidad_sugerida ?? 0));
  if (maximoDe(p) !== null && sugerida > 0) return sugerida;
  return Math.max(1, Math.ceil(Number(p.stock_minimo_requerido ?? 0) - Number(p.stock_actual ?? 0)));
};

function ComprasIndex({ productosParaComprar, almacenPrincipal, proveedores = [], puedeCrearCompra = false }: Props) {
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'todos' | Estado>('todos');
  const [filtroSector, setFiltroSector] = useState('');
  const [filtroMarca, setFiltroMarca] = useState('');
  const [filtroProveedor, setFiltroProveedor] = useState(''); // '' = todos, 'sin' = sin proveedor, o id
  // Productos elegidos para la orden de compra: producto_id → cantidad a pedir
  const [seleccion, setSeleccion] = useState<Record<number, number>>({});
  // null = el usuario no eligió (se propone el proveedor común); '' = eligió "Sin proveedor"
  const [proveedorId, setProveedorId] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  // Paginación (en el navegador: la lista llega completa y se filtra aquí)
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(25);

  // Al cambiar filtros o el tamaño de página, volver a la primera página
  useEffect(() => {
    setPagina(1);
  }, [busqueda, filtroEstado, filtroSector, filtroMarca, filtroProveedor, porPagina]);

  const formatearNumero = (num: number | string | undefined): string => {
    if (num === undefined || num === null || num === '') return '0';
    const n = typeof num === 'string' ? parseFloat(num) : num;
    if (isNaN(n)) return '0';
    if (Number.isInteger(n)) return n.toString();
    return parseFloat(n.toFixed(2)).toString();
  };

  const conteo = productosParaComprar.reduce(
    (acc, p) => ({ ...acc, [estadoDe(p)]: acc[estadoDe(p)] + 1 }),
    { critico: 0, bajo: 0, alerta: 0 } as Record<Estado, number>
  );

  // ===== Filtros =====
  const sectores = unicos(productosParaComprar.map((p) => p.sector?.nombre));
  const marcas = unicos(productosParaComprar.map((p) => p.marca?.nombre));
  // Proveedores de los productos a comprar, con cuántos productos tiene cada uno
  const opcionesProveedor = Array.from(
    productosParaComprar
      .flatMap((p) => p.proveedores_producto ?? [])
      .reduce((m, pr) => m.set(pr.id, { id: pr.id, nombre: pr.nombre, cantidad: (m.get(pr.id)?.cantidad ?? 0) + 1 }), new Map<number, { id: number; nombre: string; cantidad: number }>())
      .values(),
  ).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const sinProveedor = productosParaComprar.filter((p) => !p.proveedores_producto?.length).length;

  // Búsqueda, sector y marca se aplican primero, para que los contadores de las pestañas los reflejen
  const termino = normalizar(busqueda.trim());
  const productosBuscados = productosParaComprar.filter((p) => {
    if (filtroSector && p.sector?.nombre !== filtroSector) return false;
    if (filtroMarca && p.marca?.nombre !== filtroMarca) return false;
    // Proveedor: cualquiera de los suyos, no solo el principal
    if (filtroProveedor === 'sin' && p.proveedores_producto?.length) return false;
    if (filtroProveedor && filtroProveedor !== 'sin' && !p.proveedores_producto?.some((pr) => String(pr.id) === filtroProveedor)) return false;
    if (!termino) return true;
    const codigos = (p.codigos_barra ?? []).map((c) => c.codigo).join(' ');
    return normalizar(`${p.nombre} ${p.sku ?? ''} ${p.id} ${codigos}`).includes(termino);
  });

  const conteoBuscados = productosBuscados.reduce(
    (acc, p) => ({ ...acc, [estadoDe(p)]: acc[estadoDe(p)] + 1 }),
    { critico: 0, bajo: 0, alerta: 0 } as Record<Estado, number>
  );

  // Orden por urgencia: más lejos del mínimo primero; a igual urgencia, el que más hay que comprar
  const productosFiltrados = productosBuscados
    .filter((p) => filtroEstado === 'todos' || estadoDe(p) === filtroEstado)
    .sort((a, b) => nivelStock(a) - nivelStock(b) || Number(b.cantidad_sugerida ?? 0) - Number(a.cantidad_sugerida ?? 0));

  const totalPaginas = Math.max(1, Math.ceil(productosFiltrados.length / porPagina));
  const paginaActual = Math.min(pagina, totalPaginas);
  const desde = (paginaActual - 1) * porPagina;
  const productosPagina = productosFiltrados.slice(desde, desde + porPagina);

  const hayFiltros = termino !== '' || filtroSector !== '' || filtroMarca !== '' || filtroProveedor !== '' || filtroEstado !== 'todos';
  const limpiarFiltros = () => {
    setBusqueda('');
    setFiltroSector('');
    setFiltroMarca('');
    setFiltroProveedor('');
    setFiltroEstado('todos');
  };

  const pestanas: { valor: 'todos' | Estado; etiqueta: string; conteo: number; icono?: LucideIcon }[] = [
    { valor: 'todos', etiqueta: 'Todos', conteo: productosBuscados.length },
    { valor: 'critico', etiqueta: 'Críticos', conteo: conteoBuscados.critico, icono: ESTADOS.critico.icono },
    { valor: 'bajo', etiqueta: 'Bajos', conteo: conteoBuscados.bajo, icono: ESTADOS.bajo.icono },
    { valor: 'alerta', etiqueta: 'En alerta', conteo: conteoBuscados.alerta, icono: ESTADOS.alerta.icono },
  ];

  const unidadesSugeridas = productosParaComprar
    .filter((p) => maximoDe(p) !== null)
    .reduce((sum, p) => sum + Number(p.cantidad_sugerida ?? 0), 0);
  const sinMaximo = productosParaComprar.filter((p) => maximoDe(p) === null).length;

  const inputDenso =
    'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
  const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';

  // ===== Selección para la orden de compra =====
  const idsSeleccionados = Object.keys(seleccion).map(Number);
  const seleccionados = productosParaComprar.filter((p) => p.id in seleccion);
  const ocultosSeleccionados = seleccionados.filter((p) => !productosFiltrados.some((f) => f.id === p.id)).length;
  const todosVisiblesSeleccionados = productosPagina.length > 0 && productosPagina.every((p) => p.id in seleccion);
  const todosFiltradosSeleccionados = productosFiltrados.length > 0 && productosFiltrados.every((p) => p.id in seleccion);

  // Proveedor que se propone para la orden: el filtrado si todos los elegidos se le compran; si no, el único
  // proveedor que comparten todos; si no, el principal común (como antes)
  const proveedorComun = (() => {
    if (seleccionados.length === 0) return '';
    const activo = (id: number | null | undefined) => id != null && proveedores.some((pr) => pr.id === id);
    const deCada = seleccionados.map((p) => new Set((p.proveedores_producto ?? []).map((pr) => pr.id)));
    const compartidos = [...deCada[0]].filter((id) => deCada.every((ids) => ids.has(id)) && activo(id));
    if (filtroProveedor && filtroProveedor !== 'sin' && compartidos.includes(Number(filtroProveedor))) return filtroProveedor;
    if (compartidos.length === 1) return String(compartidos[0]);
    const principales = Array.from(new Set(seleccionados.map((p) => p.proveedor_id ?? null)));
    return principales.length === 1 && activo(principales[0]) ? String(principales[0]) : '';
  })();
  const proveedorElegido = proveedorId ?? proveedorComun;

  const alternarProducto = (p: Producto) =>
    setSeleccion((s) => {
      const nueva = { ...s };
      if (p.id in nueva) delete nueva[p.id];
      else nueva[p.id] = cantidadInicial(p);
      return nueva;
    });

  // Marcar/desmarcar un grupo de filas: la página actual (checkbox del encabezado) o todos los filtrados
  const alternarVisibles = (marcar: boolean, filas: Producto[] = productosPagina) =>
    setSeleccion((s) => {
      const nueva = { ...s };
      filas.forEach((p) => {
        if (marcar) nueva[p.id] ??= cantidadInicial(p);
        else delete nueva[p.id];
      });
      return nueva;
    });

  const crearOrden = async () => {
    const invalidas = seleccionados.filter((p) => !(seleccion[p.id] >= 1));
    if (invalidas.length > 0) {
      toast.error(`Revisa la cantidad de ${invalidas.length} producto(s): debe ser 1 o más`);
      return;
    }

    setCreando(true);
    try {
      const { data } = await axios.post('/inventario/productos-compra/orden', {
        // Sin proveedor se permite: es un borrador, el proveedor se elige antes de aprobar
        proveedor_id: proveedorElegido ? Number(proveedorElegido) : null,
        items: idsSeleccionados.map((id) => ({ producto_id: id, cantidad: seleccion[id] })),
      });
      // Lo que falta completar en el borrador antes de aprobarlo
      const pendientes = [
        data.sin_proveedor ? 'elegir el proveedor' : null,
        data.sin_precio > 0 ? `completar ${data.sin_precio} precio(s)` : null,
      ].filter(Boolean);
      toast.success(
        pendientes.length > 0
          ? `Orden ${data.numero} creada en borrador. Antes de aprobar: ${pendientes.join(' y ')}.`
          : `Orden ${data.numero} creada en borrador`,
        { duration: 6000 }
      );
      router.visit(data.url);
    } catch (e) {
      const datos = axios.isAxiosError<{ errors?: Record<string, string[]>; message?: string }>(e) ? e.response?.data : undefined;
      const errores = datos?.errors;
      toast.error(errores ? Object.values(errores).flat().join(' ') : datos?.message ?? 'No se pudo crear la orden de compra');
      setCreando(false);
    }
  };

  const totalUnidadesSeleccion = seleccionados.reduce((sum, p) => sum + (seleccion[p.id] || 0), 0);
  const columnas = puedeCrearCompra ? 9 : 8;

  return (
    <>
      <Head title="Productos para comprar" />

      <div className={cn('space-y-3 p-3 md:p-4', puedeCrearCompra && seleccionados.length > 0 && 'pb-28')}>
        <PageHeader
          title="Productos para comprar"
          description={
            almacenPrincipal
              ? `Productos por debajo del stock mínimo en ${almacenPrincipal.nombre}`
              : 'Productos por debajo del stock mínimo'
          }
          actions={
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5" /> Ordenado por urgencia
            </span>
          }
        />

        {productosParaComprar.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border bg-card px-4 py-14 text-center shadow-xs">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium">Todos los productos tienen stock suficiente</p>
            <p className="text-xs text-muted-foreground">No hace falta comprar nada por ahora.</p>
          </div>
        ) : (
          <>
            {/* KPIs: cuántos productos hay en cada estado y cuánto se sugiere comprar */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile
                className="md:col-span-1"
                label="Críticos"
                icon={ESTADOS.critico.icono}
                accent="red"
                value={conteo.critico}
                hint="Sin stock"
              />
              <StatTile
                className="md:col-span-1"
                label="Bajos"
                icon={ESTADOS.bajo.icono}
                accent="orange"
                value={conteo.bajo}
                hint="Menos de la mitad del mínimo"
              />
              <StatTile
                className="md:col-span-1"
                label="En alerta"
                icon={ESTADOS.alerta.icono}
                value={<span className={ESTADOS.alerta.texto}>{conteo.alerta}</span>}
                hint="Debajo del mínimo"
              />
              <StatTile
                className="md:col-span-1"
                label="Unidades sugeridas"
                icon={Package}
                accent="blue"
                value={formatearNumero(unidadesSugeridas)}
                hint={
                  sinMaximo > 0 ? (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-3 w-3" /> {sinMaximo} sin máximo definido (no suman)
                    </span>
                  ) : (
                    `En ${productosParaComprar.length} productos`
                  )
                }
              />
            </div>

            <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
              {/* Filtros */}
              <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                <div className="relative min-w-[14rem] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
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
                <select value={filtroMarca} onChange={(e) => setFiltroMarca(e.target.value)} className={cn(inputDenso, 'max-w-[12rem]')} aria-label="Marca">
                  <option value="">Todas las marcas</option>
                  {marcas.map((m) => (
                    <option key={m} value={m}>
                      {m}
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

              {/* Estado: control segmentado con contadores */}
              <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label="Filtrar por estado">
                  {pestanas.map((pestana) => {
                    const activa = filtroEstado === pestana.valor;
                    const Icono = pestana.icono;
                    return (
                      <button
                        key={pestana.valor}
                        type="button"
                        role="tab"
                        aria-selected={activa}
                        onClick={() => setFiltroEstado(pestana.valor)}
                        className={cn(
                          'inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
                          activa ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {Icono && <Icono className={cn('h-3.5 w-3.5', pestana.valor !== 'todos' && ESTADOS[pestana.valor].texto)} />}
                        {pestana.etiqueta}
                        <span className="font-mono tabular-nums text-muted-foreground">{pestana.conteo}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="ml-auto text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">{productosFiltrados.length}</span> de{' '}
                  <span className="font-mono tabular-nums">{productosParaComprar.length}</span> productos
                </span>
              </div>

              {/* Tabla */}
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-[13px]">
                  <thead className="border-b bg-muted/40">
                    <tr>
                      {puedeCrearCompra && (
                        <th className={cn(th, 'w-9 text-center')}>
                          <input
                            type="checkbox"
                            title="Seleccionar los productos de esta página"
                            aria-label="Seleccionar los productos de esta página"
                            checked={todosVisiblesSeleccionados}
                            onChange={(e) => alternarVisibles(e.target.checked)}
                            className="h-3.5 w-3.5 cursor-pointer align-middle"
                          />
                        </th>
                      )}
                      <th className={th}>ID</th>
                      <th className={th}>Producto</th>
                      <th className={th}>SKU / Código</th>
                      <th className={th}>Marca · Sector</th>
                      <th className={cn(th, 'text-right')}>Stock</th>
                      <th className={cn(th, 'text-right')} title="Límites del almacén">
                        Mín / Máx
                      </th>
                      <th className={cn(th, 'text-right')} title="Lo que falta para llegar al máximo">
                        A comprar
                      </th>
                      <th className={th}>Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {productosFiltrados.length === 0 && (
                      <tr>
                        <td colSpan={columnas} className="px-3 py-10 text-center text-sm text-muted-foreground">
                          Ningún producto coincide con los filtros
                        </td>
                      </tr>
                    )}
                    {productosPagina.map((producto) => {
                      const estado = estadoDe(producto);
                      const maximo = maximoDe(producto);
                      const [principal, ...otros] = producto.codigos_barra ?? [];
                      const elegido = producto.id in seleccion;

                      return (
                        <tr
                          key={producto.id}
                          className={cn('align-top transition-colors', elegido ? 'bg-primary/5' : 'hover:bg-muted/40')}
                        >
                          {puedeCrearCompra && (
                            <td className="px-3 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={elegido}
                                onChange={() => alternarProducto(producto)}
                                aria-label={`Seleccionar ${producto.nombre}`}
                                className="h-3.5 w-3.5 cursor-pointer align-middle"
                              />
                            </td>
                          )}
                          <td className="px-3 py-2 whitespace-nowrap">
                            {/* Abre la edición del producto en otra pestaña */}
                            <a
                              href={`/productos/${producto.id}/edit`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Editar producto en otra pestaña"
                              className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground hover:underline"
                            >
                              #{producto.id}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </td>
                          <td className="min-w-[16rem] px-3 py-2">
                            <div className="font-medium">{producto.nombre}</div>
                            {/* Proveedores con el último precio que cobraron (el principal primero) */}
                            {producto.proveedores_producto?.length ? (
                              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                                {producto.proveedores_producto.map((pr) => (
                                  <span
                                    key={pr.id}
                                    className={cn('inline-flex items-center gap-1', String(pr.id) === filtroProveedor && 'font-semibold text-foreground')}
                                    title={
                                      pr.fecha_ultima_compra
                                        ? `Última compra: ${pr.fecha_ultima_compra.split('-').reverse().join('/')}`
                                        : 'Sin compras aprobadas'
                                    }
                                  >
                                    <Truck className="h-3 w-3" />
                                    {pr.nombre}
                                    {pr.ultimo_precio != null && <span className="font-mono tabular-nums">· Bs {formatearNumero(pr.ultimo_precio)}</span>}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <div className="mt-0.5 text-[11px] text-muted-foreground/70">Sin proveedor asignado</div>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                            <div className="text-xs">{producto.sku || '—'}</div>
                            {principal ? (
                              <div className="flex items-center gap-1 font-mono text-[11px]">
                                <span>{principal.codigo}</span>
                                {otros.length > 0 && (
                                  <span
                                    title={`Otros códigos de barra:\n${otros.map((c) => c.codigo).join('\n')}`}
                                    className="cursor-help rounded bg-muted px-1 font-sans text-[10px] text-foreground"
                                  >
                                    +{otros.length}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-muted-foreground/70">Sin código</div>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="text-xs">{producto.marca?.nombre || '—'}</div>
                            <div className="text-[11px] text-muted-foreground">{producto.sector?.nombre || 'Sin sector'}</div>
                          </td>
                          <td className={cn('px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap', estado !== 'alerta' && ESTADOS[estado].texto)}>
                            {formatearNumero(producto.stock_actual)}
                            {producto.unidad?.nombre && <span className="ml-1 font-sans text-[10px] font-normal text-muted-foreground">{producto.unidad.nombre}</span>}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                            <span className="text-foreground">{formatearNumero(producto.stock_minimo_requerido)}</span>
                            <span className="mx-1">/</span>
                            {maximo === null ? <span className="font-sans text-[11px]">sin máx</span> : formatearNumero(maximo)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {elegido ? (
                              // Cantidad a pedir en la orden de compra (empieza con la sugerida)
                              <input
                                type="number"
                                min={1}
                                step={1}
                                value={seleccion[producto.id] || ''}
                                onChange={(e) => setSeleccion((s) => ({ ...s, [producto.id]: Math.floor(Number(e.target.value)) || 0 }))}
                                aria-label={`Cantidad a pedir de ${producto.nombre}`}
                                aria-invalid={!(seleccion[producto.id] >= 1)}
                                className={cn(
                                  inputDenso,
                                  'h-7 w-20 text-right font-mono font-semibold tabular-nums',
                                  !(seleccion[producto.id] >= 1) && 'border-red-500 focus-visible:ring-red-500/30',
                                )}
                              />
                            ) : maximo === null ? (
                              <span className="text-[11px] text-muted-foreground" title="Define un stock máximo para calcular la sugerencia">
                                definir máx.
                              </span>
                            ) : (
                              <span className="font-mono font-semibold tabular-nums">{formatearNumero(producto.cantidad_sugerida)}</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <ChipEstado estado={estado} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Paginación */}
              {productosFiltrados.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      <span className="font-mono tabular-nums">
                        {desde + 1}–{Math.min(desde + porPagina, productosFiltrados.length)}
                      </span>{' '}
                      de <span className="font-mono tabular-nums">{productosFiltrados.length}</span>
                    </span>
                    <select value={porPagina} onChange={(e) => setPorPagina(Number(e.target.value))} className={cn(inputDenso, 'h-7 text-xs md:text-xs!')} aria-label="Filas por página">
                      {[25, 50, 100].map((n) => (
                        <option key={n} value={n}>
                          {n} por página
                        </option>
                      ))}
                    </select>
                    {puedeCrearCompra && totalPaginas > 1 && (
                      <button
                        type="button"
                        onClick={() => alternarVisibles(!todosFiltradosSeleccionados, productosFiltrados)}
                        className="font-medium text-foreground hover:underline"
                      >
                        {todosFiltradosSeleccionados ? `Quitar los ${productosFiltrados.length} filtrados` : `Seleccionar los ${productosFiltrados.length} filtrados`}
                      </button>
                    )}
                  </div>
                  {totalPaginas > 1 && (
                    <div className="flex items-center gap-1.5">
                      <Button type="button" variant="outline" size="icon" className="h-7 w-7" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)} aria-label="Página anterior">
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <span className="px-1">
                        Página <span className="font-mono tabular-nums">{paginaActual}</span> de <span className="font-mono tabular-nums">{totalPaginas}</span>
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        disabled={paginaActual >= totalPaginas}
                        onClick={() => setPagina(paginaActual + 1)}
                        aria-label="Página siguiente"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Barra fija para crear la orden de compra (compra en BORRADOR: no mueve stock hasta aprobarla) */}
        {puedeCrearCompra && seleccionados.length > 0 && (
          <div className="fixed inset-x-0 bottom-3 z-40 mx-auto flex w-[min(56rem,calc(100%-1.5rem))] flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/95 px-4 py-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/85">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <ShoppingCart className="h-4 w-4" />
              </span>
              <div className="text-xs">
                <p className="text-sm font-medium">
                  <span className="font-mono tabular-nums">{seleccionados.length}</span> producto(s) ·{' '}
                  <span className="font-mono tabular-nums">{formatearNumero(totalUnidadesSeleccion)}</span> unidades
                </p>
                <p className="text-muted-foreground">
                  Orden en <span className="font-medium text-foreground">borrador</span>: el stock entra al aprobarla.
                  {ocultosSeleccionados > 0 && ` Incluye ${ocultosSeleccionados} oculto(s) por los filtros.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={proveedorElegido}
                onChange={(e) => setProveedorId(e.target.value)}
                className={cn(inputDenso, 'max-w-[12rem]')}
                aria-label="Proveedor de la orden"
                title="Opcional en el borrador: es obligatorio recién para aprobar la compra"
              >
                <option value="">Sin proveedor aún</option>
                {proveedores.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.nombre}
                  </option>
                ))}
              </select>
              <Button type="button" variant="ghost" size="sm" disabled={creando} onClick={() => setSeleccion({})}>
                Quitar selección
              </Button>
              <Button type="button" size="sm" disabled={creando} onClick={crearOrden}>
                {creando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                Crear orden de compra
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

ComprasIndex.layout = (page: React.ReactNode) => <AppLayout>{page}</AppLayout>;

export default ComprasIndex;
