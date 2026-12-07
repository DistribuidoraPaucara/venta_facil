/**
 * Page: Cajas/ReportesDiariosDetalle
 *
 * Página de detalle completo de un cierre de caja
 * Muestra todos los movimientos entre apertura y cierre con filtros interactivos
 */

import AppLayout from '@/layouts/app-layout';
import { formatCurrency } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import EstadoCierreBadge from '@/presentation/components/cajas/EstadoCierreBadge';
import { OutputSelectionModal, type TipoDocumento } from '@/presentation/components/impresion/OutputSelectionModal';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import { type BreadcrumbItem } from '@/types';
import { Head, Link } from '@inertiajs/react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import {
    AlertTriangle,
    ArrowDown,
    ArrowDownLeft,
    ArrowLeft,
    ArrowUp,
    ArrowUpDown,
    ArrowUpRight,
    Ban,
    Banknote,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Download,
    ExternalLink,
    Eye,
    List,
    MessageSquare,
    Printer,
    Search,
    ShoppingCart,
    Sigma,
    Wallet,
    X,
} from 'lucide-react';
import { useMemo, useState } from 'react';

interface TipoOperacion {
    id: number;
    codigo: string;
    nombre: string;
    direccion?: 'ENTRADA' | 'SALIDA' | 'AJUSTE';
}

interface TipoPago {
    id: number;
    nombre: string;
}

interface Movimiento {
    id: number;
    fecha: string;
    usuario: {
        id: number;
        name: string;
    };
    tipo_operacion: {
        codigo: string;
        nombre: string;
    };
    numero_documento: string;
    monto: number;
    observaciones?: string;
    venta_id?: number;
    pago_id?: number;
    tipo_pago_id?: number;
    tipo_pago?: TipoPago;
    venta?: {
        id: number;
        numero_documento: string;
        total?: number;
        monto_pagado?: number;
        monto_pendiente?: number;
        tipo_pago_id?: number;
        estado_documento?: {
            id: number;
            codigo: string;
            nombre: string;
        };
        cliente?: {
            id: number;
            nombre: string;
        };
        detallesPagoVenta?: Array<{
            id: number;
            monto: number;
            tipo_pago_id: number;
            tipoPago?: TipoPago;
        }>;
    };
}

interface TotalPorTipo {
    codigo: string;
    nombre: string;
    cantidad: number;
    total: number;
}

// Campos de orden: vista Movimientos (id…monto) y vista Ventas (venta…estado)
type CampoOrden = 'id' | 'fecha' | 'usuario' | 'tipo' | 'documento' | 'tipo_pago' | 'monto' | 'venta' | 'total' | 'pagado' | 'cambio' | 'estado';

interface ResumenVenta {
    ventaId: number;
    numero: string;
    fecha: string;
    usuario: string;
    total: number;
    recibido: number; // Suma de movimientos VENTA vigentes (todos los medios de pago)
    cambio: number;
    pagos: Record<string, number>; // Recibido por medio de pago
    anulada: boolean;
}

interface Cierre {
    id: number;
    apertura_caja_id: number;
    usuario_id: number;
    usuario: {
        id: number;
        name: string;
    };
    caja: {
        id: number;
        nombre: string;
    };
    fecha_apertura: string;
    fecha_cierre: string;
    monto_apertura: number;
    monto_esperado: number;
    monto_real: number;
    diferencia: number;
    observaciones?: string | null;
    estado?: 'PENDIENTE' | 'CONSOLIDADA' | 'RECHAZADA' | 'CORREGIDA' | null;
}

interface DatosResumen {
    totalVentas: number;
    ventasAnuladas: number;
    pagosCredito: number;
    totalIngresos: number;
    totalEgresos: number;
    sumatorialGastos: number;
    sumatorialPagosSueldo: number;
    sumatorialAnticipos: number;
    sumatorialCompras: number;
    sumatorialServicio: number;
    sumatorialDevoluciones: number;
    detallesPagosVentaPorTipo: Array<{
        tipo: string;
        codigo: string;
        total: number;
        cantidad: number;
    }>;
    esperadoEfectivo?: number;
    esperadoOtrosMedios?: Array<{ tipo: string; total: number }>;
    vueltos?: number;
}

interface Props {
    cierre: Cierre;
    movimientos: Movimiento[];
    totales_por_tipo: TotalPorTipo[];
    tipos_operacion: TipoOperacion[];
    tipos_pago?: TipoPago[];
    datosResumen?: DatosResumen;
}

export default function ReportesDiariosDetalle({ cierre, movimientos, totales_por_tipo, tipos_operacion, tipos_pago = [], datosResumen }: Props) {
    const breadcrumbs: BreadcrumbItem[] = [
        { title: 'Cajas', href: '/cajas' },
        { title: 'Reportes diarios', href: '/cajas/admin/reportes-diarios' },
        { title: `Cierre #${cierre.id}`, href: '#' },
    ];

    // ===== HELPER: Obtener ID de tipo_pago 'CRÉDITO' =====
    const creditoTipoPagoId = tipos_pago.find((tp) => tp.nombre?.toUpperCase().includes('CRÉDIT'))?.id;

    // ===== FILTROS =====
    const [tipoSeleccionado, setTipoSeleccionado] = useState<string>(''); // ✅ ACTUALIZADO (2026-06-27): Select simple en lugar de array
    const [tipoPagoSeleccionado, setTipoPagoSeleccionado] = useState<number | ''>(''); // ✅ ACTUALIZADO (2026-06-27): Select simple en lugar de array
    const [busqueda, setBusqueda] = useState('');
    const [montoMin, setMontoMin] = useState<number | null>(null);
    const [montoMax, setMontoMax] = useState<number | null>(null);
    const [filtroEstadoVenta, setFiltroEstadoVenta] = useState<string>(''); // ✅ NUEVO: Filtro por estado de venta

    // ✅ NUEVO (2026-10-29): Paginación de la tabla de movimientos
    const [pagina, setPagina] = useState(1);
    const [porPagina, setPorPagina] = useState(25);

    // ✅ NUEVO (2026-10-29): Orden de la tabla de movimientos (clic en encabezados)
    const [orden, setOrden] = useState<{ campo: CampoOrden; direccion: 'asc' | 'desc' }>({ campo: 'id', direccion: 'asc' });

    // ✅ NUEVO (2026-10-29): Vista de la tabla: un movimiento por fila, o una venta por fila
    const [vista, setVista] = useState<'movimientos' | 'ventas'>('ventas');
    const cambiarVista = (nueva: 'movimientos' | 'ventas') => {
        setVista(nueva);
        setOrden(nueva === 'ventas' ? { campo: 'fecha', direccion: 'asc' } : { campo: 'id', direccion: 'asc' });
        setPagina(1);
    };

    // ===== MODAL DE SALIDA (Impresión/Descarga) =====
    const [isOutputModalOpen, setIsOutputModalOpen] = useState(false);
    const [movimientoSeleccionado, setMovimientoSeleccionado] = useState<Movimiento | null>(null);

    // ===== MODAL DE IMPRESIÓN DEL CIERRE =====
    const [isImpresionCierreAbierto, setIsImpresionCierreAbierto] = useState(false);

    // ===== MODAL DE DETALLES DE VENTA =====
    const [isVentaModalOpen, setIsVentaModalOpen] = useState(false);
    const [ventaSeleccionada, setVentaSeleccionada] = useState<Movimiento['venta'] | null>(null);

    const abrirModalImpresion = (movimiento: Movimiento) => {
        setMovimientoSeleccionado(movimiento);
        setIsOutputModalOpen(true);
    };

    const cerrarModalImpresion = () => {
        setIsOutputModalOpen(false);
        setMovimientoSeleccionado(null);
    };

    const abrirModalVenta = (venta: Movimiento['venta']) => {
        if (venta) {
            setVentaSeleccionada(venta);
            setIsVentaModalOpen(true);
        }
    };

    const cerrarModalVenta = () => {
        setIsVentaModalOpen(false);
        setVentaSeleccionada(null);
    };

    // Mapear tipo de operación a TipoDocumento
    const getTipoDocumento = (tipoOperacion: string): TipoDocumento => {
        const tipoMap: Record<string, TipoDocumento> = {
            VENTA: 'movimiento',
            PAGO: 'pago',
            GASTO: 'movimiento',
            AJUSTE: 'movimiento',
            COMPRA: 'compra',
            CREDITO: 'movimiento',
            INGRESO: 'movimiento',
            EGRESO: 'movimiento',
        };
        return tipoMap[tipoOperacion.toUpperCase()] || 'movimiento';
    };

    // ✅ NUEVO: Detectar discrepancias en movimientos de venta
    // ✅ NUEVO (2026-10-29): Resumen por venta = lo recibido (movimientos VENTA, uno por medio de pago)
    // y el cambio entregado (VUELTO). Se calcula sobre TODOS los movimientos para no depender de los filtros.
    // Los VUELTO antiguos no tienen venta_id: se vinculan por numero_documento (= número de la venta).
    const resumenPorVenta = useMemo(() => {
        const mapa = new Map<string, ResumenVenta>();

        for (const mov of movimientos) {
            if (!mov.venta || !['VENTA', 'ANULADO-VENTA'].includes(mov.tipo_operacion.codigo)) continue;
            const codigoEstado = mov.venta.estado_documento?.codigo?.toUpperCase() ?? '';
            const resumen = mapa.get(mov.venta.numero_documento) ?? {
                ventaId: mov.venta.id,
                numero: mov.venta.numero_documento,
                fecha: mov.fecha,
                usuario: mov.usuario.name,
                total: Number(mov.venta.total ?? 0),
                recibido: 0,
                cambio: 0,
                pagos: {},
                anulada: codigoEstado === 'ANULADO' || codigoEstado === 'ANULADA',
            };
            // Lo recibido por medio de pago (también en anuladas, para ver qué se cobró)
            const medio = mov.tipo_pago?.nombre ?? 'Sin tipo';
            resumen.pagos[medio] = (resumen.pagos[medio] ?? 0) + Number(mov.monto);
            if (mov.tipo_operacion.codigo === 'VENTA') resumen.recibido += Number(mov.monto);
            if (Date.parse(mov.fecha) < Date.parse(resumen.fecha)) resumen.fecha = mov.fecha;
            mapa.set(mov.venta.numero_documento, resumen);
        }

        for (const mov of movimientos) {
            if (mov.tipo_operacion.codigo !== 'VUELTO') continue;
            const clave = mov.venta?.numero_documento ?? mov.numero_documento.replace(/-VUELTO$/, '');
            const resumen = mapa.get(clave);
            if (resumen) resumen.cambio += Math.abs(Number(mov.monto));
        }

        return mapa;
    }, [movimientos]);

    const resumenDeVenta = (mov: Movimiento) => resumenPorVenta.get(mov.venta?.numero_documento ?? mov.numero_documento.replace(/-VUELTO$/, ''));

    // ID de la venta del movimiento (incluye VUELTO antiguos sin venta_id)
    const ventaIdDe = (mov: Movimiento) => mov.venta_id ?? (mov.tipo_operacion.codigo === 'VUELTO' ? resumenDeVenta(mov)?.ventaId : undefined);

    const tieneDiscrepancia = (mov: Movimiento): boolean => {
        // Solo revisar movimientos de tipo VENTA
        if (mov.tipo_operacion.codigo !== 'VENTA') return false;

        const resumen = resumenDeVenta(mov);
        if (!resumen) return false;

        // ✅ CORREGIDO (2026-10-29): Se compara la venta completa, no cada movimiento suelto.
        // Recibido (todos los medios de pago) - Cambio = Total de la venta
        return Math.abs(resumen.recibido - resumen.cambio - resumen.total) > 0.01;
    };

    // Estado de la venta: color solo para anulada, siempre con icono
    const estadoVentaChip = (venta: NonNullable<Movimiento['venta']>) => {
        const estado = venta.estado_documento;
        if (!estado) return null;
        const codigo = estado.codigo?.toUpperCase();
        if (codigo === 'ANULADO' || codigo === 'ANULADA') {
            return (
                <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-px text-[11px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                    <Ban className="h-3 w-3" /> {estado.nombre}
                </span>
            );
        }
        if (codigo === 'APROBADO' || codigo === 'APROBADA') {
            return (
                <span className="inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium text-muted-foreground">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> {estado.nombre}
                </span>
            );
        }
        return <span className="rounded border px-1.5 py-px text-[11px] text-muted-foreground">{estado.nombre}</span>;
    };

    // ===== LÓGICA DE FILTRADO =====
    const movimientosFiltrados = useMemo(() => {
        return movimientos.filter((mov) => {
            // ✅ ACTUALIZADO (2026-06-27): Filtro por tipo de operación (select simple)
            if (tipoSeleccionado) {
                if (mov.tipo_operacion.codigo !== tipoSeleccionado) {
                    return false;
                }
            }

            // ✅ ACTUALIZADO (2026-06-27): Filtro por tipo de pago (select simple)
            if (tipoPagoSeleccionado !== '') {
                // Verificar tipo_pago_id del movimiento
                const tipoPagoDelMovimiento = mov.tipo_pago_id === tipoPagoSeleccionado;

                // Verificar tipo_pago_id de la venta (para ventas a crédito sin detalles_pago_venta)
                const tipoPagoDelVenta = mov.venta?.tipo_pago_id === tipoPagoSeleccionado;

                // Verificar detalles de pago de la venta
                const tieneDetalleConTipoPago = mov.venta?.detallesPagoVenta?.some((detalle) => detalle.tipo_pago_id === tipoPagoSeleccionado);

                // Para CREDITO operations (tipo_operacion.codigo = 'CREDITO'), asumir tipo_pago = CREDITO por defecto
                const esCreditoImplicito = mov.tipo_operacion.codigo === 'CREDITO' && creditoTipoPagoId === tipoPagoSeleccionado;

                // Si no coincide en ningún lugar, excluir
                if (!tipoPagoDelMovimiento && !tipoPagoDelVenta && !tieneDetalleConTipoPago && !esCreditoImplicito) {
                    return false;
                }
            }

            // ✅ NUEVO: Filtro por estado de venta
            if (filtroEstadoVenta) {
                if (!mov.venta || !mov.venta.estado_documento) {
                    return false;
                }
                const codigo = mov.venta.estado_documento.codigo?.toUpperCase();
                if (filtroEstadoVenta === 'aprobadas' && codigo !== 'APROBADO' && codigo !== 'APROBADA') {
                    return false;
                }
                if (filtroEstadoVenta === 'anuladas' && codigo !== 'ANULADO' && codigo !== 'ANULADA') {
                    return false;
                }
            }

            // Filtro por búsqueda (documento)
            if (busqueda.trim()) {
                const searchLower = busqueda.toLowerCase();
                if (!mov.numero_documento.toLowerCase().includes(searchLower)) {
                    return false;
                }
            }

            // Filtro por rango de montos
            if (montoMin !== null && Math.abs(mov.monto) < montoMin) {
                return false;
            }
            if (montoMax !== null && Math.abs(mov.monto) > montoMax) {
                return false;
            }

            return true;
        });
    }, [movimientos, tipoSeleccionado, tipoPagoSeleccionado, busqueda, montoMin, montoMax, filtroEstadoVenta, creditoTipoPagoId]);

    // ===== ORDEN (sobre los movimientos filtrados, antes de paginar) =====
    const movimientosOrdenados = useMemo(() => {
        const valor = (mov: Movimiento): string | number => {
            switch (orden.campo) {
                case 'fecha':
                    return Date.parse(mov.fecha);
                case 'usuario':
                    return mov.usuario.name;
                case 'tipo':
                    return mov.tipo_operacion.nombre;
                case 'documento':
                    return mov.numero_documento;
                case 'tipo_pago':
                    return mov.tipo_pago?.nombre ?? '';
                case 'monto':
                    return mov.monto;
                default:
                    return mov.id;
            }
        };
        const signo = orden.direccion === 'asc' ? 1 : -1;

        return [...movimientosFiltrados].sort((a, b) => {
            const va = valor(a);
            const vb = valor(b);
            const comparacion =
                typeof va === 'number' && typeof vb === 'number'
                    ? va - vb
                    : String(va).localeCompare(String(vb), 'es', { numeric: true, sensitivity: 'base' });
            // Desempate por ID para un orden estable
            return (comparacion || a.id - b.id) * signo;
        });
    }, [movimientosFiltrados, orden]);

    const cambiarOrden = (campo: CampoOrden) => {
        setOrden((actual) =>
            actual.campo === campo
                ? { campo, direccion: actual.direccion === 'asc' ? 'desc' : 'asc' }
                : { campo, direccion: ['fecha', 'monto', 'total', 'pagado', 'cambio'].includes(campo) ? 'desc' : 'asc' },
        );
        setPagina(1);
    };

    // ===== VISTA POR VENTAS =====
    // Una venta aparece si al menos uno de sus movimientos (VENTA, VUELTO, anulación) pasa los filtros
    const ventasFiltradas = useMemo(() => {
        const claves = new Set(
            movimientosFiltrados
                .filter((m) => m.venta || m.tipo_operacion.codigo === 'VUELTO')
                .map((m) => m.venta?.numero_documento ?? m.numero_documento.replace(/-VUELTO$/, '')),
        );
        return [...resumenPorVenta.values()].filter((v) => claves.has(v.numero));
    }, [movimientosFiltrados, resumenPorVenta]);

    const ventaCuadra = (v: ResumenVenta) => v.anulada || Math.abs(v.recibido - v.cambio - v.total) <= 0.01;
    const pagadoDe = (v: ResumenVenta) => Object.values(v.pagos).reduce((s, n) => s + n, 0);

    // Medios de pago presentes (columnas dinámicas: Efectivo, Transferencia / QR, …)
    const mediosDePago = useMemo(
        () => [...new Set([...resumenPorVenta.values()].flatMap((v) => Object.keys(v.pagos)))].sort((a, b) => a.localeCompare(b, 'es')),
        [resumenPorVenta],
    );

    const ventasOrdenadas = useMemo(() => {
        const valor = (v: ResumenVenta): string | number => {
            switch (orden.campo) {
                case 'venta':
                    return v.numero;
                case 'usuario':
                    return v.usuario;
                case 'total':
                    return v.total;
                case 'pagado':
                    return pagadoDe(v);
                case 'cambio':
                    return v.cambio;
                case 'estado':
                    return v.anulada ? 2 : ventaCuadra(v) ? 0 : 1;
                default:
                    return Date.parse(v.fecha);
            }
        };
        const signo = orden.direccion === 'asc' ? 1 : -1;

        return [...ventasFiltradas].sort((a, b) => {
            const va = valor(a);
            const vb = valor(b);
            const comparacion =
                typeof va === 'number' && typeof vb === 'number'
                    ? va - vb
                    : String(va).localeCompare(String(vb), 'es', { numeric: true, sensitivity: 'base' });
            return (comparacion || a.ventaId - b.ventaId) * signo;
        });
    }, [ventasFiltradas, orden]);

    // Totales de ventas vigentes (las anuladas no suman)
    const totalesVentas = useMemo(() => {
        const vigentes = ventasFiltradas.filter((v) => !v.anulada);
        return {
            total: vigentes.reduce((s, v) => s + v.total, 0),
            pagado: vigentes.reduce((s, v) => s + pagadoDe(v), 0),
            cambio: vigentes.reduce((s, v) => s + v.cambio, 0),
            porMedio: Object.fromEntries(mediosDePago.map((m) => [m, vigentes.reduce((s, v) => s + (v.pagos[m] ?? 0), 0)])),
        };
    }, [ventasFiltradas, mediosDePago]);

    const encabezadoOrdenable = (campo: CampoOrden, etiqueta: string, className = '') => {
        const activo = orden.campo === campo;
        const Icono = !activo ? ArrowUpDown : orden.direccion === 'asc' ? ArrowUp : ArrowDown;
        return (
            <th
                className={cn('h-8 px-3 text-left text-[11px] font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase', className)}
                aria-sort={activo ? (orden.direccion === 'asc' ? 'ascending' : 'descending') : 'none'}
            >
                <button
                    type="button"
                    onClick={() => cambiarOrden(campo)}
                    className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', activo && 'text-foreground')}
                >
                    {etiqueta}
                    <Icono className={cn('h-3 w-3', !activo && 'opacity-40')} />
                </button>
            </th>
        );
    };

    // ===== PAGINACIÓN (en cliente, sobre las filas filtradas y ordenadas de la vista actual) =====
    const totalFilas = vista === 'ventas' ? ventasOrdenadas.length : movimientosOrdenados.length;
    const totalPaginas = Math.max(1, Math.ceil(totalFilas / porPagina));
    // Si cambian los filtros y la página actual ya no existe, ir a la última disponible
    const paginaActual = Math.min(pagina, totalPaginas);
    const inicioPagina = (paginaActual - 1) * porPagina;
    const movimientosPagina = movimientosOrdenados.slice(inicioPagina, inicioPagina + porPagina);
    const ventasPagina = ventasOrdenadas.slice(inicioPagina, inicioPagina + porPagina);

    // ===== TOTALES FILTRADOS =====
    const totalIngresos = movimientosFiltrados.filter((m) => m.monto > 0).reduce((sum, m) => sum + m.monto, 0);

    const totalEgresos = movimientosFiltrados.filter((m) => m.monto < 0).reduce((sum, m) => sum + m.monto, 0);

    const totalNeto = totalIngresos + totalEgresos;

    const limpiarFiltros = () => {
        setTipoSeleccionado('');
        setTipoPagoSeleccionado('');
        setBusqueda('');
        setMontoMin(null);
        setMontoMax(null);
        setFiltroEstadoVenta('');
    };

    const descargarFiltrado = () => {
        // Construir los parámetros de query
        const params = new URLSearchParams();

        if (tipoSeleccionado) {
            params.append('tipos', tipoSeleccionado);
        }
        if (tipoPagoSeleccionado !== '') {
            params.append('tipos_pago', tipoPagoSeleccionado.toString());
        }
        if (busqueda.trim()) {
            params.append('busqueda', busqueda.trim());
        }
        if (montoMin !== null) {
            params.append('monto_min', montoMin.toString());
        }
        if (montoMax !== null) {
            params.append('monto_max', montoMax.toString());
        }

        params.append('formato', 'A4');

        // Redirigir a la descarga
        window.location.href = `/cajas/admin/reportes-diarios/${cierre.id}/descargar-filtrado?${params.toString()}`;
    };

    const tieneFiltrantes =
        tipoSeleccionado || tipoPagoSeleccionado !== '' || busqueda.trim() || montoMin !== null || montoMax !== null || filtroEstadoVenta;

    const dif = Number(cierre.diferencia);
    const cuadraCierre = Math.abs(dif) < 0.005;
    const fechaLarga = (iso: string) => format(parseISO(iso), "dd/MM/yyyy HH:mm", { locale: es });
    const th = 'h-8 px-3 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
    const inputDenso =
        'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
    const segmento = (activo: boolean) =>
        cn(
            'flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors',
            activo ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
        );
    const linkVenta = 'font-mono text-xs underline-offset-2 hover:underline';
    const cantidadVentas = resumenPorVenta.size;

    // Datos secundarios del cierre (solo los que tienen valor)
    const referencias = datosResumen
        ? [
              { label: 'Ventas', valor: datosResumen.totalVentas, cls: 'text-blue-700 dark:text-blue-400' },
              { label: 'Total ingresos', valor: datosResumen.totalIngresos, cls: 'text-blue-700 dark:text-blue-400' },
              { label: 'Total egresos', valor: datosResumen.totalEgresos, cls: 'text-rose-700 dark:text-rose-400' },
              { label: 'Vueltos', valor: datosResumen.vueltos ?? 0, cls: 'text-orange-700 dark:text-orange-400' },
              { label: 'Cobros de créditos', valor: datosResumen.pagosCredito, cls: '' },
              { label: 'Ventas anuladas', valor: datosResumen.ventasAnuladas, cls: 'text-muted-foreground' },
          ].filter((r) => Math.abs(Number(r.valor)) > 0.005)
        : [];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Cierre de Caja #${cierre.id}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="flex items-center gap-2">
                            Cierre #{cierre.id}
                            {cierre.estado && <EstadoCierreBadge estado={cierre.estado} size="sm" />}
                        </span>
                    }
                    description={
                        <span>
                            {cierre.caja.nombre} · {cierre.usuario.name} ·{' '}
                            <span className="font-mono">Apertura #{cierre.apertura_caja_id}</span>
                        </span>
                    }
                    actions={
                        <>
                            <Button variant="outline" size="sm" asChild>
                                <Link href="/cajas/admin/reportes-diarios">
                                    <ArrowLeft className="h-4 w-4" /> Historial
                                </Link>
                            </Button>
                            <Button variant="outline" size="sm" asChild>
                                <a href={`/cajas/admin/reportes-diarios/${cierre.id}/descargar?formato=A4`}>
                                    <Download className="h-4 w-4" /> PDF
                                </a>
                            </Button>
                            <Button size="sm" onClick={() => setIsImpresionCierreAbierto(true)}>
                                <Printer className="h-4 w-4" /> Imprimir cierre
                            </Button>
                        </>
                    }
                />

                {/* Resultado del cierre */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile
                        className="md:col-span-1"
                        label="Apertura"
                        icon={Wallet}
                        value={formatCurrency(Number(cierre.monto_apertura))}
                        hint={<span className="font-mono">{fechaLarga(cierre.fecha_apertura)}</span>}
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Esperado"
                        icon={Sigma}
                        accent="violet"
                        value={formatCurrency(Number(cierre.monto_esperado))}
                        hint={
                            datosResumen?.esperadoEfectivo !== undefined ? (
                                <span className="font-mono tabular-nums">
                                    Ef. <span className="text-emerald-700 dark:text-emerald-400">{formatCurrency(Number(datosResumen.esperadoEfectivo))}</span>
                                    {(datosResumen.esperadoOtrosMedios ?? []).map((m) => (
                                        <span key={m.tipo}>
                                            {' · '}
                                            {m.tipo} <span className="text-cyan-700 dark:text-cyan-400">{formatCurrency(Number(m.total))}</span>
                                        </span>
                                    ))}
                                </span>
                            ) : undefined
                        }
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Contado"
                        icon={Banknote}
                        accent="emerald"
                        value={formatCurrency(Number(cierre.monto_real))}
                        hint={<span className="font-mono">{fechaLarga(cierre.fecha_cierre)}</span>}
                    />
                    <StatTile
                        className="md:col-span-1"
                        label="Diferencia"
                        icon={cuadraCierre ? CheckCircle2 : AlertTriangle}
                        accent={cuadraCierre ? 'emerald' : dif > 0 ? 'orange' : 'red'}
                        value={cuadraCierre ? 'Cuadra' : `${dif > 0 ? '+' : '−'}${formatCurrency(Math.abs(dif))}`}
                        hint={cuadraCierre ? 'Contado = esperado' : dif > 0 ? 'Sobrante' : 'Faltante'}
                    />
                </div>

                {/* Referencias + observaciones */}
                {(referencias.length > 0 || cierre.observaciones) && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border bg-muted/30 px-4 py-2 text-xs">
                        {referencias.map((r) => (
                            <span key={r.label} className="text-muted-foreground">
                                {r.label} <span className={cn('font-mono font-medium tabular-nums', r.cls || 'text-foreground')}>{formatCurrency(Number(r.valor))}</span>
                            </span>
                        ))}
                        {cierre.observaciones && (
                            <span className="flex items-start gap-1.5 text-muted-foreground">
                                <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span className="whitespace-pre-line text-foreground">{cierre.observaciones}</span>
                            </span>
                        )}
                    </div>
                )}

                {/* Movimientos / ventas */}
                <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
                    {/* Barra de herramientas */}
                    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                        <div className="flex items-center gap-1 rounded-md bg-muted/50 p-0.5" role="group" aria-label="Vista de la tabla">
                            <button type="button" className={segmento(vista === 'ventas')} onClick={() => cambiarVista('ventas')} aria-pressed={vista === 'ventas'}>
                                <ShoppingCart className="h-3.5 w-3.5" /> Ventas
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{cantidadVentas}</span>
                            </button>
                            <button
                                type="button"
                                className={segmento(vista === 'movimientos')}
                                onClick={() => cambiarVista('movimientos')}
                                aria-pressed={vista === 'movimientos'}
                            >
                                <List className="h-3.5 w-3.5" /> Movimientos
                                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{movimientos.length}</span>
                            </button>
                        </div>

                        <div className="relative min-w-[12rem] flex-1">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={busqueda}
                                onChange={(e) => {
                                    setBusqueda(e.target.value);
                                    setPagina(1);
                                }}
                                placeholder="N° de documento (VEN…, EGRE…)"
                                className={cn(inputDenso, 'w-full pl-8')}
                                aria-label="Buscar por documento"
                            />
                        </div>

                        <select
                            value={tipoSeleccionado}
                            onChange={(e) => {
                                setTipoSeleccionado(e.target.value);
                                setPagina(1);
                            }}
                            className={inputDenso}
                            aria-label="Tipo de operación"
                        >
                            <option value="">Todas las operaciones</option>
                            {tipos_operacion.map((tipo) => (
                                <option key={tipo.codigo} value={tipo.codigo}>
                                    {tipo.nombre}
                                </option>
                            ))}
                        </select>

                        {tipos_pago.length > 0 && (
                            <select
                                value={tipoPagoSeleccionado}
                                onChange={(e) => {
                                    setTipoPagoSeleccionado(e.target.value === '' ? '' : Number(e.target.value));
                                    setPagina(1);
                                }}
                                className={inputDenso}
                                aria-label="Medio de pago"
                            >
                                <option value="">Todos los medios</option>
                                {tipos_pago.map((tipo) => (
                                    <option key={tipo.id} value={tipo.id}>
                                        {tipo.nombre}
                                    </option>
                                ))}
                            </select>
                        )}

                        <div className="flex items-center gap-1 rounded-md bg-muted/50 p-0.5" role="group" aria-label="Estado de venta">
                            {(
                                [
                                    ['', 'Todas'],
                                    ['aprobadas', 'Aprobadas'],
                                    ['anuladas', 'Anuladas'],
                                ] as const
                            ).map(([valor, label]) => (
                                <button
                                    key={valor || 'todas'}
                                    type="button"
                                    className={segmento(filtroEstadoVenta === valor)}
                                    onClick={() => {
                                        setFiltroEstadoVenta(valor);
                                        setPagina(1);
                                    }}
                                    aria-pressed={filtroEstadoVenta === valor}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        {tieneFiltrantes && (
                            <>
                                <button
                                    type="button"
                                    onClick={limpiarFiltros}
                                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                    <X className="h-3.5 w-3.5" /> Limpiar
                                </button>
                                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={descargarFiltrado} title="Descargar en PDF solo lo filtrado">
                                    <Download className="h-3.5 w-3.5" /> PDF filtrado
                                </Button>
                            </>
                        )}
                    </div>

                    {/* Totales por tipo de operación (clic = filtrar) */}
                    {totales_por_tipo.length > 0 && (
                        <div className="flex gap-2 overflow-x-auto border-b px-3 py-2">
                            {totales_por_tipo.map((t) => {
                                const activo = tipoSeleccionado === t.codigo;
                                const total = Number(t.total);
                                return (
                                    <button
                                        key={t.codigo}
                                        type="button"
                                        onClick={() => {
                                            setTipoSeleccionado(activo ? '' : t.codigo);
                                            setPagina(1);
                                        }}
                                        aria-pressed={activo}
                                        className={cn(
                                            'min-w-[8.5rem] shrink-0 rounded-md border px-2.5 py-1.5 text-left transition-colors hover:bg-muted/50',
                                            activo && 'border-foreground/40 bg-muted/60 ring-1 ring-foreground/20',
                                        )}
                                    >
                                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                            <span className="truncate font-medium uppercase tracking-wide">{t.nombre}</span>
                                            <span className="font-mono tabular-nums">{t.cantidad}</span>
                                        </div>
                                        <div
                                            className={cn(
                                                'font-mono text-sm font-semibold tabular-nums',
                                                total > 0 ? 'text-emerald-700 dark:text-emerald-400' : total < 0 ? 'text-rose-700 dark:text-rose-400' : '',
                                            )}
                                        >
                                            {total > 0 ? '+' : total < 0 ? '−' : ''}
                                            {formatCurrency(Math.abs(total))}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Totales de lo filtrado */}
                    {tieneFiltrantes && (
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b bg-muted/30 px-3 py-1.5 text-xs">
                            <span className="text-muted-foreground">
                                <span className="font-mono font-medium text-foreground tabular-nums">{movimientosFiltrados.length}</span> de {movimientos.length}{' '}
                                movimientos
                            </span>
                            <span className="text-muted-foreground">
                                Entradas <span className="font-mono font-medium text-emerald-700 tabular-nums dark:text-emerald-400">+{formatCurrency(totalIngresos)}</span>
                            </span>
                            <span className="text-muted-foreground">
                                Salidas <span className="font-mono font-medium text-rose-700 tabular-nums dark:text-rose-400">−{formatCurrency(Math.abs(totalEgresos))}</span>
                            </span>
                            <span className="text-muted-foreground">
                                Neto{' '}
                                <span className={cn('font-mono font-semibold tabular-nums', totalNeto < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
                                    {totalNeto < 0 ? '−' : ''}
                                    {formatCurrency(Math.abs(totalNeto))}
                                </span>
                            </span>
                        </div>
                    )}

                    <div className="overflow-x-auto">
                        {vista === 'ventas' ? (
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        {encabezadoOrdenable('venta', 'Venta')}
                                        {encabezadoOrdenable('fecha', 'Fecha/Hora')}
                                        {encabezadoOrdenable('usuario', 'Usuario')}
                                        {encabezadoOrdenable('total', 'Total venta', 'text-right')}
                                        {mediosDePago.map((medio) => (
                                            <th key={medio} className={cn(th, 'text-right')}>
                                                {medio}
                                            </th>
                                        ))}
                                        {encabezadoOrdenable('pagado', 'Pagado', 'text-right')}
                                        {encabezadoOrdenable('cambio', 'Cambio', 'text-right')}
                                        {encabezadoOrdenable('estado', 'Estado')}
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {ventasPagina.length > 0 ? (
                                        ventasPagina.map((v) => {
                                            const cuadra = ventaCuadra(v);
                                            return (
                                                <tr
                                                    key={v.numero}
                                                    title={!cuadra ? 'Lo recibido menos el cambio no coincide con el total de la venta' : undefined}
                                                    className={cn('transition-colors hover:bg-muted/40', v.anulada && 'text-muted-foreground', !cuadra && 'bg-red-500/5')}
                                                >
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <a
                                                            href={`/ventas/${v.ventaId}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className={cn(linkVenta, v.anulada && 'line-through')}
                                                            title="Abrir venta en otra pestaña"
                                                        >
                                                            {v.numero}
                                                        </a>
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap tabular-nums">{fechaLarga(v.fecha)}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">{v.usuario}</td>
                                                    <td className="px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums">{formatCurrency(v.total)}</td>
                                                    {mediosDePago.map((medio) => (
                                                        <td key={medio} className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                                                            {v.pagos[medio] ? formatCurrency(v.pagos[medio]) : <span className="text-muted-foreground">—</span>}
                                                        </td>
                                                    ))}
                                                    <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap tabular-nums">{formatCurrency(pagadoDe(v))}</td>
                                                    <td className="px-3 py-1.5 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                                                        {v.cambio > 0 ? (
                                                            <span className="text-orange-700 dark:text-orange-400">{formatCurrency(v.cambio)}</span>
                                                        ) : (
                                                            <span className="text-muted-foreground">—</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        {v.anulada ? (
                                                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                                                                <Ban className="h-3 w-3" /> Anulada
                                                            </span>
                                                        ) : cuadra ? (
                                                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                                                                <CheckCircle2 className="h-3 w-3" /> Cuadra
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-px text-[11px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                                                                <AlertTriangle className="h-3 w-3" /> No cuadra
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td colSpan={7 + mediosDePago.length} className="px-4 py-10 text-center text-sm text-muted-foreground">
                                                No hay ventas con estos filtros
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                                {/* Totales de ventas vigentes (todas las páginas, sin anuladas) */}
                                {ventasFiltradas.length > 0 && (
                                    <tfoot className="border-t bg-muted/40 text-xs font-semibold">
                                        <tr>
                                            <td colSpan={3} className="px-3 py-2">
                                                Totales · <span className="font-mono tabular-nums">{ventasFiltradas.filter((v) => !v.anulada).length}</span> ventas vigentes
                                                {totalesVentas.porMedio['Efectivo'] !== undefined && totalesVentas.cambio > 0 && (
                                                    <div className="font-normal text-muted-foreground">
                                                        Efectivo neto (efectivo − cambio){' '}
                                                        <span className="font-mono text-emerald-700 tabular-nums dark:text-emerald-400">
                                                            {formatCurrency(totalesVentas.porMedio['Efectivo'] - totalesVentas.cambio)}
                                                        </span>
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCurrency(totalesVentas.total)}</td>
                                            {mediosDePago.map((medio) => (
                                                <td key={medio} className="px-3 py-2 text-right font-mono tabular-nums">
                                                    {formatCurrency(totalesVentas.porMedio[medio] ?? 0)}
                                                </td>
                                            ))}
                                            <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCurrency(totalesVentas.pagado)}</td>
                                            <td className="px-3 py-2 text-right font-mono text-orange-700 tabular-nums dark:text-orange-400">
                                                {formatCurrency(totalesVentas.cambio)}
                                            </td>
                                            <td />
                                        </tr>
                                    </tfoot>
                                )}
                            </table>
                        ) : (
                            <table className="min-w-full border-collapse text-[13px]">
                                <thead className="border-b bg-muted/40">
                                    <tr>
                                        {encabezadoOrdenable('id', '#')}
                                        {encabezadoOrdenable('fecha', 'Fecha/Hora')}
                                        {encabezadoOrdenable('usuario', 'Usuario')}
                                        {encabezadoOrdenable('tipo', 'Operación')}
                                        {encabezadoOrdenable('documento', 'Documento')}
                                        {encabezadoOrdenable('tipo_pago', 'Pago')}
                                        {encabezadoOrdenable('monto', 'Monto', 'text-right')}
                                        <th className="w-24" />
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {movimientosPagina.length > 0 ? (
                                        movimientosPagina.map((mov) => {
                                            const discrepancia = tieneDiscrepancia(mov);
                                            const monto = Number(mov.monto);
                                            const resumen = ['VENTA', 'VUELTO'].includes(mov.tipo_operacion.codigo) ? resumenDeVenta(mov) : undefined;
                                            const ventaId = ventaIdDe(mov);
                                            return (
                                                <tr
                                                    key={mov.id}
                                                    title={discrepancia ? 'Lo recibido menos el cambio no coincide con el total de la venta' : undefined}
                                                    className={cn('transition-colors hover:bg-muted/40', discrepancia && 'bg-red-500/5')}
                                                >
                                                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground">#{mov.id}</td>
                                                    <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap tabular-nums">{fechaLarga(mov.fecha)}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">{mov.usuario.name}</td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        <span className="inline-flex items-center gap-1.5 font-medium">
                                                            {monto > 0 ? (
                                                                <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                                            ) : monto < 0 ? (
                                                                <ArrowUpRight className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                                                            ) : null}
                                                            {mov.tipo_operacion.nombre}
                                                        </span>
                                                        {discrepancia && (
                                                            <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                                                                <AlertTriangle className="h-3 w-3" /> Revisar
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 whitespace-nowrap">
                                                        {ventaId ? (
                                                            <a href={`/ventas/${ventaId}`} target="_blank" rel="noopener noreferrer" className={linkVenta} title="Abrir venta en otra pestaña">
                                                                {mov.numero_documento}
                                                            </a>
                                                        ) : (
                                                            <span className="font-mono text-xs">{mov.numero_documento}</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-1.5 text-xs whitespace-nowrap">
                                                        {mov.tipo_pago ? mov.tipo_pago.nombre : <span className="text-muted-foreground">—</span>}
                                                    </td>
                                                    <td
                                                        className={cn(
                                                            'px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums',
                                                            monto > 0 ? 'text-emerald-700 dark:text-emerald-400' : monto < 0 ? 'text-rose-700 dark:text-rose-400' : '',
                                                        )}
                                                    >
                                                        {monto > 0 ? '+' : monto < 0 ? '−' : ''}
                                                        {formatCurrency(Math.abs(monto))}
                                                        {resumen && (
                                                            <div className="text-[11px] font-normal text-muted-foreground">
                                                                Venta {formatCurrency(resumen.total)}
                                                                {resumen.cambio > 0 && <> · cambio {formatCurrency(resumen.cambio)}</>}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-2 py-1 text-right whitespace-nowrap">
                                                        {mov.venta && (
                                                            <button
                                                                type="button"
                                                                onClick={() => abrirModalVenta(mov.venta)}
                                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                title="Ver detalles de la venta"
                                                                aria-label="Ver detalles de la venta"
                                                            >
                                                                <Eye className="h-4 w-4" />
                                                            </button>
                                                        )}
                                                        {ventaId && (
                                                            <a
                                                                href={`/ventas/${ventaId}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                title="Abrir venta en otra pestaña"
                                                                aria-label="Abrir venta en otra pestaña"
                                                            >
                                                                <ExternalLink className="h-4 w-4" />
                                                            </a>
                                                        )}
                                                        {mov.tipo_operacion.codigo !== 'VENTA' && mov.tipo_operacion.codigo !== 'CREDITO' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => abrirModalImpresion(mov)}
                                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                title="Imprimir o descargar el movimiento"
                                                                aria-label="Imprimir movimiento"
                                                            >
                                                                <Printer className="h-4 w-4" />
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    ) : (
                                        <tr>
                                            <td colSpan={8} className="px-4 py-10 text-center text-sm text-muted-foreground">
                                                No hay movimientos con estos filtros
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {/* Paginación */}
                    {totalFilas > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                            <div className="flex items-center gap-2">
                                <span>
                                    <span className="font-mono tabular-nums">
                                        {inicioPagina + 1}–{Math.min(inicioPagina + porPagina, totalFilas)}
                                    </span>{' '}
                                    de <span className="font-mono font-medium text-foreground tabular-nums">{totalFilas}</span>{' '}
                                    {vista === 'ventas' ? 'ventas' : 'movimientos'}
                                </span>
                                <select
                                    value={porPagina}
                                    onChange={(e) => {
                                        setPorPagina(Number(e.target.value));
                                        setPagina(1);
                                    }}
                                    aria-label="Filas por página"
                                    className={cn(inputDenso, 'h-7 text-xs md:text-xs!')}
                                >
                                    {[10, 25, 50, 100].map((n) => (
                                        <option key={n} value={n}>
                                            {n} por página
                                        </option>
                                    ))}
                                </select>
                            </div>
                            {totalPaginas > 1 && (
                                <div className="flex items-center gap-1">
                                    <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => setPagina(1)} disabled={paginaActual === 1} aria-label="Primera página">
                                        <ChevronsLeft className="h-4 w-4" />
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7"
                                        onClick={() => setPagina(paginaActual - 1)}
                                        disabled={paginaActual === 1}
                                        aria-label="Página anterior"
                                    >
                                        <ChevronLeft className="h-4 w-4" />
                                    </Button>
                                    <span className="px-2 font-mono tabular-nums">
                                        {paginaActual} / {totalPaginas}
                                    </span>
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7"
                                        onClick={() => setPagina(paginaActual + 1)}
                                        disabled={paginaActual === totalPaginas}
                                        aria-label="Página siguiente"
                                    >
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="icon"
                                        className="h-7 w-7"
                                        onClick={() => setPagina(totalPaginas)}
                                        disabled={paginaActual === totalPaginas}
                                        aria-label="Última página"
                                    >
                                        <ChevronsRight className="h-4 w-4" />
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Modal de Impresión del Cierre */}
            <OutputSelectionModal
                isOpen={isImpresionCierreAbierto}
                onClose={() => setIsImpresionCierreAbierto(false)}
                documentoId={cierre.apertura_caja_id}
                tipoDocumento="caja"
                printType="cierre"
                documentoInfo={{
                    numero: `Cierre #${cierre.id}`,
                    fecha: format(parseISO(cierre.fecha_cierre), 'dd/MM/yyyy HH:mm', { locale: es }),
                }}
            />

            {/* Modal de Salida/Impresión para cada movimiento */}
            {movimientoSeleccionado && (
                <OutputSelectionModal
                    isOpen={isOutputModalOpen}
                    onClose={cerrarModalImpresion}
                    documentoId={movimientoSeleccionado.id}
                    tipoDocumento={getTipoDocumento(movimientoSeleccionado.tipo_operacion.codigo)}
                    documentoInfo={{
                        numero: movimientoSeleccionado.numero_documento,
                        fecha: format(parseISO(movimientoSeleccionado.fecha), 'dd/MM/yyyy HH:mm'),
                        monto: movimientoSeleccionado.monto,
                    }}
                />
            )}

            {/* Modal de Detalles de Venta */}
            <Dialog open={isVentaModalOpen} onOpenChange={cerrarModalVenta}>
                <DialogContent className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-base">
                            Venta <span className="font-mono">{ventaSeleccionada?.numero_documento}</span>
                            {ventaSeleccionada && estadoVentaChip(ventaSeleccionada)}
                        </DialogTitle>
                    </DialogHeader>

                    {ventaSeleccionada && (
                        <div className="space-y-3">
                            <div className="grid grid-cols-3 divide-x rounded-md border">
                                {[
                                    { label: 'Total', valor: Number(ventaSeleccionada.total ?? 0), cls: '' },
                                    { label: 'Pagado', valor: Number(ventaSeleccionada.monto_pagado ?? 0), cls: 'text-emerald-700 dark:text-emerald-400' },
                                    {
                                        label: 'Pendiente',
                                        valor: Number(ventaSeleccionada.monto_pendiente ?? 0),
                                        cls: Number(ventaSeleccionada.monto_pendiente ?? 0) > 0 ? 'text-orange-700 dark:text-orange-400' : 'text-muted-foreground',
                                    },
                                ].map((c) => (
                                    <div key={c.label} className="px-3 py-2">
                                        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{c.label}</p>
                                        <p className={cn('font-mono text-base font-semibold tabular-nums', c.cls)}>{formatCurrency(c.valor)}</p>
                                    </div>
                                ))}
                            </div>

                            {ventaSeleccionada.detallesPagoVenta && ventaSeleccionada.detallesPagoVenta.length > 0 && (
                                <div>
                                    <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Pagos</p>
                                    <div className="divide-y rounded-md border text-sm">
                                        {ventaSeleccionada.detallesPagoVenta.map((detalle) => (
                                            <div key={detalle.id} className="flex items-center justify-between px-3 py-1.5">
                                                <span>{detalle.tipoPago?.nombre || 'Sin tipo'}</span>
                                                <span className="font-mono font-medium tabular-nums">{formatCurrency(Number(detalle.monto))}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {ventaSeleccionada.cliente && (
                                <p className="text-sm">
                                    <span className="text-muted-foreground">Cliente:</span> {ventaSeleccionada.cliente.nombre}
                                </p>
                            )}

                            <div className="flex justify-end gap-2 border-t pt-3">
                                <Button variant="outline" size="sm" asChild>
                                    <a href={`/ventas/${ventaSeleccionada.id}`} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink className="h-4 w-4" /> Abrir venta
                                    </a>
                                </Button>
                                <Button size="sm" onClick={cerrarModalVenta}>
                                    Cerrar
                                </Button>
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
