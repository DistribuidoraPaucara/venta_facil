/**
 * Component: MovimientosDelDiaTable
 *
 * Responsabilidades:
 * ✅ Renderizar tabla de movimientos de caja del día
 * ✅ Mostrar columnas: Hora, Tipo, Descripción, Documento, Monto
 * ✅ Indicadores visuales de ingresos/egresos
 * ✅ Agrupar movimientos por tipo
 * ✅ Resumen de totales por tipo
 */

import type { AperturaCaja, MovimientoCaja } from '@/domain/entities/cajas';
import { formatCurrency, formatDateTime, toNumber } from '@/lib/cajas.utils';
import { cn } from '@/lib/utils';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { useEffect, useState } from 'react';

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/presentation/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/presentation/components/ui/dropdown-menu';
import {
    AlertTriangle,
    ArrowDown,
    ArrowDownLeft,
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
    Clock,
    CreditCard,
    Download,
    Eye,
    Loader2,
    MoreVertical,
    Printer,
    QrCode,
    Search,
    SlidersHorizontal,
    Trash2,
    X,
} from 'lucide-react';

interface Props {
    cajaAbiertaHoy: AperturaCaja | null;
    movimientosHoy: MovimientoCaja[];
    ventasPorTipoPago?: Array<{ tipo: string; total: number; count: number }>; // ✅ Viene del backend
    ventasPorEstado?: Array<{ estado: string; total: number; count: number }>; // ✅ Viene del backend
    pagosPorTipoPago?: Array<{ tipo: string; total: number; count: number }>; // ✅ Viene del backend
    gastosPorTipoPago?: Array<{ tipo: string; total: number; count: number }>; // ✅ Viene del backend
    ventasTotales?: number; // ✅ NUEVO: Total de ventas de CierreCajaService
    ventasAnuladas?: number; // ✅ NUEVO: Ventas anuladas de CierreCajaService
    ventasCredito?: number; // ✅ NUEVO: Ventas a crédito de CierreCajaService
    sumatorialCompras?: number; // ✅ NUEVO: Sumatoria de compras de CierreCajaService
    sumatorialDevoluciones?: number; // ✅ NUEVO (2026-03-09): Sumatoria de devoluciones
    sumatorialServicio?: number; // ✅ NUEVO (2026-03-09): Sumatoria de servicios
    detallesPagoDesglosado?: Array<{ tipo_pago_id: number; tipo: string; total: number; cantidad: number }>; // ✅ NUEVO: Desglose de pagos desde detalles_pago_venta
    totalDetallesPago?: number; // ✅ NUEVO: Dinero real pagado por ventas (desde detalles_pago_venta)
    cargandoDatos?: boolean; // ✅ NUEVO: Indicador si se están cargando datos del servidor
}

type ColumnaOrden = 'id' | 'tipo' | 'estado' | 'pago' | 'monto' | 'fecha' | 'descripcion';

// ✅ NUEVO: Función para detectar discrepancias en ventas
const tieneDiscrepancia = (movimiento: MovimientoCaja): boolean => {
    if (!movimiento.venta) return false;

    const montoMovimiento = Number(movimiento.monto);
    const totalVenta = Number(movimiento.venta.total ?? 0);
    const montoPagado = Number(movimiento.venta.monto_pagado ?? 0);

    // Discrepancia 1: El monto del movimiento no coincide con el total de la venta
    if (Math.abs(montoMovimiento - totalVenta) > 0.01) {
        return true;
    }

    // Discrepancia 2: El monto del movimiento no coincide con el monto pagado
    if (Math.abs(montoMovimiento - montoPagado) > 0.01) {
        return true;
    }

    return false;
};

export function MovimientosDelDiaTable({
    cajaAbiertaHoy,
    movimientosHoy,
    ventasAnuladas = 0,
    detallesPagoDesglosado = [],
    totalDetallesPago = 0,
}: Props) {
    const [pagina, setPagina] = useState(1);
    const [exportando, setExportando] = useState(false); // Generando el Excel
    const [porPagina, setPorPagina] = useState<number>(() => {
        try {
            return Number(localStorage.getItem('cajas.movimientos.porPagina')) || 25;
        } catch {
            return 25;
        }
    });
    const cambiarPorPagina = (n: number) => {
        setPorPagina(n);
        setPagina(1);
        try {
            localStorage.setItem('cajas.movimientos.porPagina', String(n));
        } catch {
            // Sin almacenamiento: no se recuerda
        }
    };
    const [filtroTipo, setFiltroTipo] = useState<string | null>(null);
    // Hora (HH:MM) en lugar de fecha: la caja es de un día y sirve para revisar un cambio de turno
    const [horaDesde, setHoraDesde] = useState<string>('');
    const [horaHasta, setHoraHasta] = useState<string>('');
    const [filtroSigno, setFiltroSigno] = useState<'todos' | 'ingresos' | 'egresos'>('todos');
    const [filtroPago, setFiltroPago] = useState<string>(''); // Medio de pago (Efectivo, QR...): para cuadrar el efectivo
    const [busqueda, setBusqueda] = useState<string>(''); // Folio, descripción, cliente, monto o N° de venta
    const [montoMin, setMontoMin] = useState<string>('');
    const [montoMax, setMontoMax] = useState<string>('');
    const [filtroUsuario, setFiltroUsuario] = useState<string>('');
    const [filtroEstadoVenta, setFiltroEstadoVenta] = useState<'todos' | 'APROBADO' | 'ANULADO'>('todos'); // ✅ NUEVO: Filtro estado venta
    // Orden por columna (clic en el encabezado). Por defecto: más recientes primero
    const [orden, setOrden] = useState<{ col: ColumnaOrden; dir: 'asc' | 'desc' }>({ col: 'fecha', dir: 'desc' });
    const ordenarPorColumna = (col: ColumnaOrden) =>
        setOrden((o) => (o.col === col ? { col, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: col === 'fecha' || col === 'monto' || col === 'id' ? 'desc' : 'asc' }));
    const [filtrosVisibles, setFiltrosVisibles] = useState(false);
    const [mostrarModalMovimientoIndividual, setMostrarModalMovimientoIndividual] = useState(false);
    const [movimientoSeleccionado, setMovimientoSeleccionado] = useState<MovimientoCaja | null>(null);
    const [mostrarDialogoEliminacion, setMostrarDialogoEliminacion] = useState(false);
    const [movimientoAEliminar, setMovimientoAEliminar] = useState<MovimientoCaja | null>(null);
    const [eliminandoMovimiento, setEliminandoMovimiento] = useState(false);
    const [mostrarModalVenta, setMostrarModalVenta] = useState(false);
    const [movimientoVentaSeleccionado, setMovimientoVentaSeleccionado] = useState<MovimientoCaja | null>(null);
    // Al cambiar un filtro o el orden, volver a la primera página
    useEffect(() => {
        setPagina(1);
    }, [filtroTipo, horaDesde, horaHasta, filtroSigno, filtroPago, busqueda, montoMin, montoMax, filtroUsuario, filtroEstadoVenta, orden]);

    if (!cajaAbiertaHoy || movimientosHoy.length === 0) {
        return (
            <div className="rounded-lg border bg-card px-6 py-12 text-center text-card-foreground shadow-xs">
                <p className="text-sm font-medium">Aún no hay movimientos</p>
                <p className="mt-1 text-xs text-muted-foreground">
                    {!cajaAbiertaHoy ? 'Abra una caja para registrar movimientos' : 'Los movimientos aparecerán aquí cuando se registren'}
                </p>
            </div>
        );
    }

    // ✅ NUEVO: Determinar si la caja es de hoy o de otro día
    const fechaApertura = new Date(cajaAbiertaHoy.fecha);
    const hoy = new Date();
    const esHoy = fechaApertura.toDateString() === hoy.toDateString();
    const etiquetaPeriodo = esHoy ? 'del Día' : `desde ${fechaApertura.toLocaleDateString('es-BO', { month: 'short', day: 'numeric' })}`;

    // ✅ MEJORADO: Agrupar movimientos por tipo, EXCLUYENDO ventas anuladas del tipo VENTA y ANULADO-VENTA
    const movimientosAgrupados = movimientosHoy.reduce((acc: Record<string, MovimientoCaja[]>, mov) => {
        const tipo = mov.tipo_operacion.nombre;

        // ✅ NUEVO: Excluir el tipo ANULADO-VENTA completamente
        if (tipo === 'Venta Anulada' || tipo === 'ANULADO-VENTA') {
            return acc; // Saltar movimientos de tipo ANULADO-VENTA
        }

        // 🔴 IMPORTANTE: Si es VENTA, solo contar si está APROBADA (excluir ANULADAS)
        if (tipo === 'Venta' || tipo === 'VENTA') {
            if (mov.venta?.estado_documento?.codigo !== 'APROBADO') {
                return acc; // Saltar ventas no aprobadas
            }
        }

        if (!acc[tipo]) {
            acc[tipo] = [];
        }
        acc[tipo].push(mov);
        return acc;
    }, {});

    // ✅ NUEVO: Calcular totales por tipo de operación
    const totalesPorTipo = Object.entries(movimientosAgrupados)
        .filter(([tipo]) => tipo !== 'Venta Anulada' && tipo !== 'ANULADO-VENTA') // ✅ NUEVO: Excluir ANULADO-VENTA
        .map(([tipo, movs]) => {
            // ✅ ACTUALIZADO (2026-04-29): Para VENTA, usar totalDetallesPago (dinero real pagado desde detalles_pago_venta)
            // Para otros tipos, sumar los montos localmente PERO solo si están APROBADOS
            if (tipo === 'Venta' || tipo === 'VENTA') {
                return {
                    tipo,
                    total: totalDetallesPago || 0, // Usar dinero real pagado (desde detalles_pago_venta)
                    count: movs.length,
                };
            }

            // ✅ CORREGIDO (2026-04-30): Filtrar solo movimientos APROBADOS antes de sumar
            const movsAprobados = movs.filter((m) => {
                // Para movimientos con venta asociada, verificar que esté aprobada
                if (m.venta?.estado_documento) {
                    return m.venta.estado_documento.codigo === 'APROBADO';
                }
                // Para otros movimientos sin venta (gastos, etc.), incluirlos
                return true;
            });

            return {
                tipo,
                total: movsAprobados.reduce((sum, m) => sum + m.monto, 0),
                count: movsAprobados.length,
            };
        });

    // ✅ CORREGIDO (2026-04-30): Si hay totalDetallesPago pero NO hay movimiento VENTA en movimientosHoy,
    // agregar un card de VENTA manual (puede ocurrir si los movimientos aún no se crean en backend)
    const tieneVentaEnTotales = totalesPorTipo.some((t) => t.tipo === 'Venta' || t.tipo === 'VENTA');
    if (totalDetallesPago > 0 && !tieneVentaEnTotales) {
        totalesPorTipo.unshift({
            tipo: 'Venta',
            total: totalDetallesPago,
            count: detallesPagoDesglosado.length,
        });

    }

    // ✅ CORREGIDO (2026-04-30): Si hay ventasAnuladas pero el card de ANULACION tiene total=0,
    // reemplazarlo con el valor correcto desde props (ventasAnuladas viene del backend calculado correctamente)
    const anulacionIndex = totalesPorTipo.findIndex((t) => t.tipo === 'Anulación' || t.tipo === 'ANULACION');
    if (ventasAnuladas > 0) {
        if (anulacionIndex >= 0) {
            // Reemplazar si existe
            totalesPorTipo[anulacionIndex] = {
                tipo: 'Anulación',
                total: -ventasAnuladas, // Negativo porque es salida
                count: totalesPorTipo[anulacionIndex].count,
            };
        } else {
            // Agregar si no existe
            totalesPorTipo.push({
                tipo: 'Anulación',
                total: -ventasAnuladas, // Negativo porque es salida
                count: 0,
            });
        }

    }

    // ✅ MEJORADO: ventasPorTipoPago ahora viene del backend (MovimientoCajaService)
    // No calcular localmente, simplemente usar lo que viene en props

    // ✅ NUEVO: Calcular rango de IDs de venta (venta_id)
    const calcularRangoVentas = () => {
        if (movimientosHoy.length === 0) return null;

        // Extraer IDs de venta válidos
        const ventaIds = movimientosHoy.map((mov) => mov.venta_id).filter((id): id is number => id !== null && id !== undefined && id > 0);

        if (ventaIds.length === 0) return null;

        const minId = Math.min(...ventaIds);
        const maxId = Math.max(...ventaIds);
        // Ventas distintas: una venta puede tener hasta 3 movimientos (pago mixto efectivo + QR y/o vuelto),
        // así que contar movimientos daba de más (ej. 590 en lugar de 474)
        const totalVentas = new Set(ventaIds).size;

        return { minId, maxId, totalVentas };
    };

    const rangoVentas = calcularRangoVentas();

    // Opciones de los filtros, a partir de los movimientos del día
    const usuariosUnicos = Array.from(new Set(movimientosHoy.map((mov) => mov.usuario?.name).filter((u): u is string => !!u))).sort();
    const nombrePago = (mov: MovimientoCaja): string => mov.tipo_pago?.nombre || 'Sin medio de pago';
    const mediosPago = Array.from(new Set(movimientosHoy.map(nombrePago))).sort();
    // Hora local HH:MM del movimiento (para el filtro por turno)
    const horaDe = (mov: MovimientoCaja) => {
        const d = new Date(mov.fecha);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    // Filtrar movimientos por todos los criterios
    let movimientosAMostrar = movimientosHoy.filter((mov) => {
        if (filtroTipo && mov.tipo_operacion.nombre !== filtroTipo) return false;
        if (filtroPago && nombrePago(mov) !== filtroPago) return false;

        const monto = toNumber(mov.monto);
        if (filtroSigno === 'ingresos' && monto < 0) return false;
        if (filtroSigno === 'egresos' && monto > 0) return false;

        // Turno: horaHasta < horaDesde cruza la medianoche (ej. 22:00 a 02:00)
        if (horaDesde || horaHasta) {
            const hora = horaDe(mov);
            const desde = horaDesde || '00:00';
            const hasta = horaHasta || '23:59';
            const dentro = desde <= hasta ? hora >= desde && hora <= hasta : hora >= desde || hora <= hasta;
            if (!dentro) return false;
        }

        // Buscador único: folio, descripción, tipo, cliente, N° de venta o monto
        if (busqueda.trim()) {
            const texto = busqueda.trim().toLowerCase();
            const campos = [
                mov.numero_documento,
                mov.observaciones,
                mov.tipo_operacion.nombre,
                mov.venta?.cliente?.nombre,
                mov.venta?.numero_documento,
                mov.venta_id ? String(mov.venta_id) : '',
                Math.abs(monto).toFixed(2),
            ];
            if (!campos.some((c) => c && c.toLowerCase().includes(texto))) return false;
        }

        if (montoMin || montoMax) {
            const montoAbsoluto = Math.abs(monto);
            const min = montoMin ? parseFloat(montoMin) : 0;
            const max = montoMax ? parseFloat(montoMax) : Infinity;
            if (!(montoAbsoluto >= min && montoAbsoluto <= max)) return false;
        }

        if (filtroUsuario && (mov.usuario?.name || '') !== filtroUsuario) return false;

        // Estado de venta: solo aplica a movimientos de venta (los demás no se ocultan)
        if (filtroEstadoVenta !== 'todos' && mov.venta?.estado_documento && mov.venta.estado_documento.codigo !== filtroEstadoVenta) {
            return false;
        }

        return true;
    });

    // Ordenamiento por la columna elegida; a igualdad, el más reciente primero
    const estadoDe = (m: MovimientoCaja) => m.venta?.estado_documento?.nombre || m.pago?.estado || m.egreso?.estado_documento?.nombre || '';
    const valorOrden = (m: MovimientoCaja): number | string => {
        switch (orden.col) {
            case 'id':
                return m.id;
            case 'tipo':
                return m.tipo_operacion.nombre;
            case 'estado':
                return estadoDe(m);
            case 'pago':
                return m.tipo_pago?.nombre || '';
            case 'monto':
                return toNumber(m.monto);
            case 'descripcion':
                return m.observaciones || '';
            case 'fecha':
            default:
                return new Date(m.fecha).getTime();
        }
    };
    const factor = orden.dir === 'asc' ? 1 : -1;
    movimientosAMostrar = [...movimientosAMostrar].sort((a, b) => {
        const va = valorOrden(a);
        const vb = valorOrden(b);
        const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es', { sensitivity: 'base' });
        return cmp !== 0 ? cmp * factor : new Date(b.fecha).getTime() - new Date(a.fecha).getTime();
    });

    // Totales de lo filtrado (ej. "¿cuánto entró por QR?")
    const totalesFiltrados = movimientosAMostrar.reduce(
        (t, mov) => {
            const m = toNumber(mov.monto);
            return m >= 0 ? { ...t, entradas: t.entradas + m } : { ...t, salidas: t.salidas + Math.abs(m) };
        },
        { entradas: 0, salidas: 0 },
    );

    // Neto de todos los movimientos de la caja (tarjeta "Todos")
    const netoDia = movimientosHoy.reduce((suma, mov) => suma + toNumber(mov.monto), 0);

    // Filtros activos como chips (cada uno con su forma de quitarlo)
    const filtrosActivos: { etiqueta: string; quitar: () => void }[] = [
        ...(filtroTipo ? [{ etiqueta: `Tipo: ${filtroTipo}`, quitar: () => setFiltroTipo(null) }] : []),
        ...(filtroPago ? [{ etiqueta: `Pago: ${filtroPago}`, quitar: () => setFiltroPago('') }] : []),
        ...(filtroSigno !== 'todos' ? [{ etiqueta: filtroSigno === 'ingresos' ? 'Solo ingresos' : 'Solo egresos', quitar: () => setFiltroSigno('todos') }] : []),
        ...(busqueda.trim() ? [{ etiqueta: `Busca: "${busqueda.trim()}"`, quitar: () => setBusqueda('') }] : []),
        ...(horaDesde || horaHasta ? [{ etiqueta: `Hora: ${horaDesde || '00:00'} – ${horaHasta || '23:59'}`, quitar: () => { setHoraDesde(''); setHoraHasta(''); } }] : []),
        ...(montoMin || montoMax ? [{ etiqueta: `Monto: ${montoMin || '0'} – ${montoMax || '∞'}`, quitar: () => { setMontoMin(''); setMontoMax(''); } }] : []),
        ...(filtroUsuario ? [{ etiqueta: `Usuario: ${filtroUsuario}`, quitar: () => setFiltroUsuario('') }] : []),
        ...(filtroEstadoVenta !== 'todos' ? [{ etiqueta: filtroEstadoVenta === 'APROBADO' ? 'Ventas aprobadas' : 'Ventas anuladas', quitar: () => setFiltroEstadoVenta('todos') }] : []),
    ];
    const limpiarFiltros = () => filtrosActivos.forEach((f) => f.quitar());

    // Paginación en pantalla: filtros, totales, CSV e impresión siguen usando todos los movimientos filtrados
    const totalPaginas = Math.max(1, Math.ceil(movimientosAMostrar.length / porPagina));
    const paginaActual = Math.min(pagina, totalPaginas); // Si un filtro achica la lista, no quedar en una página vacía
    const movimientosPagina = movimientosAMostrar.slice((paginaActual - 1) * porPagina, paginaActual * porPagina);

    // ✅ Función para exportar movimientos a CSV
    // Excel (.xlsx) de los movimientos filtrados: con filtros aplicados, totales, autofiltro y montos como número.
    // ExcelJS se carga solo al exportar para no pesar en la pantalla de caja.
    const exportarExcel = async () => {
        if (exportando || movimientosAMostrar.length === 0) return;
        setExportando(true);
        try {
            const { default: ExcelJS } = await import('exceljs');
            const libro = new ExcelJS.Workbook();
            const hoja = libro.addWorksheet('Movimientos');

            hoja.addRow([`Movimientos de caja ${cajaAbiertaHoy?.caja?.nombre ?? ''} ${etiquetaPeriodo}`.trim()]).font = { bold: true, size: 13 };
            hoja.addRow([filtrosActivos.length ? `Filtros: ${filtrosActivos.map((f) => f.etiqueta).join(' · ')}` : 'Sin filtros']);
            hoja.addRow([]);

            const encabezados = hoja.addRow(['ID', 'Fecha', 'Hora', 'Tipo', 'Medio de pago', 'Documento', 'Cliente', 'Descripción', 'Usuario', 'Monto (Bs)']);
            encabezados.font = { bold: true };
            const filaEncabezados = encabezados.number;

            movimientosAMostrar.forEach((mov) => {
                const fecha = new Date(mov.fecha);
                hoja.addRow([
                    mov.id,
                    fecha.toLocaleDateString('es-BO'),
                    fecha.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }),
                    mov.tipo_operacion.nombre,
                    nombrePago(mov),
                    mov.numero_documento || '',
                    mov.venta?.cliente?.nombre || '',
                    mov.observaciones || '',
                    mov.usuario?.name || 'Sin usuario',
                    toNumber(mov.monto),
                ]);
            });
            const ultimaFila = hoja.rowCount;

            hoja.addRow([]);
            [
                ['Entradas', totalesFiltrados.entradas],
                ['Salidas', -totalesFiltrados.salidas],
                ['Neto', totalesFiltrados.entradas - totalesFiltrados.salidas],
            ].forEach(([etiqueta, monto]) => {
                const fila = hoja.addRow(['', '', '', '', '', '', '', '', etiqueta, monto]);
                fila.font = { bold: true };
            });

            hoja.getColumn(10).numFmt = '#,##0.00;[Red]-#,##0.00';
            [8, 12, 8, 22, 18, 22, 24, 40, 18, 14].forEach((ancho, i) => (hoja.getColumn(i + 1).width = ancho));
            hoja.views = [{ state: 'frozen', ySplit: filaEncabezados }];
            hoja.autoFilter = { from: { row: filaEncabezados, column: 1 }, to: { row: ultimaFila, column: 10 } };

            const buffer = await libro.xlsx.writeBuffer();
            const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = `movimientos-caja-${new Date().toLocaleDateString('en-CA')}.xlsx`;
            link.click();
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error('❌ Error al exportar a Excel:', error);
            alert('No se pudo generar el Excel');
        } finally {
            setExportando(false);
        }
    };

    // ✅ NUEVO: Función para eliminar movimiento
    const handleEliminarMovimiento = async () => {
        if (!movimientoAEliminar) return;

        setEliminandoMovimiento(true);
        try {
            const response = await fetch(`/cajas/movimiento/${movimientoAEliminar.id}/eliminar`, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement)?.content || '',
                },
            });

            if (!response.ok) {
                const data = await response.json();
                console.error('❌ Error al eliminar movimiento:', data);
                alert(`Error: ${data.message || 'No se pudo eliminar el movimiento'}`);
                return;
            }

            // Mostrar notificación de éxito
            alert('✅ Movimiento eliminado exitosamente');

            // Recargar la página
            window.location.reload();
        } catch (error) {
            console.error('❌ Error en solicitud de eliminación:', error);
            alert('Error al eliminar el movimiento');
        } finally {
            setEliminandoMovimiento(false);
            setMostrarDialogoEliminacion(false);
            setMovimientoAEliminar(null);
        }
    };

    const ESTADO_BADGE = 'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap';
    const estadoChip = (codigo: string | undefined, nombre: string, titulo?: string) => {
        const c = (codigo || '').toUpperCase();
        const anulado = c === 'ANULADO';
        const pendiente = c === 'PENDIENTE';
        const ok = c === 'APROBADO' || c === 'REGISTRADO';
        return (
            <span
                title={titulo}
                className={cn(
                    ESTADO_BADGE,
                    anulado && 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300',
                    pendiente && 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
                )}
            >
                {anulado ? <Ban className="h-3 w-3" /> : pendiente ? <Clock className="h-3 w-3" /> : ok ? <CheckCircle2 className="h-3 w-3 text-green-600 dark:text-green-400" /> : null}
                {nombre}
            </span>
        );
    };
    const iconoPago = (nombre?: string) => {
        const n = (nombre || '').toUpperCase();
        if (n === 'EFECTIVO') return <Banknote className="h-3.5 w-3.5 text-muted-foreground" />;
        if (n.includes('TRANSFERENCIA') || n.includes('QR')) return <QrCode className="h-3.5 w-3.5 text-muted-foreground" />;
        if (n === 'CREDITO' || n === 'CRÉDITO') return <CreditCard className="h-3.5 w-3.5 text-muted-foreground" />;
        return null;
    };
    const montoCls = (m: number) => (m < 0 ? 'text-red-600 dark:text-red-400' : m > 0 ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground');
    const fmtSigno = (m: number) => `${m < 0 ? '−' : m > 0 ? '+' : ''}${formatCurrency(Math.abs(m))}`;
    const avanzadosActivos = [horaDesde || horaHasta, montoMin || montoMax, filtroUsuario, filtroEstadoVenta !== 'todos'].filter(Boolean).length;
    const inputDenso = 'h-8 rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30';
    const th = 'h-8 px-3 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase';
    const thOrdenable = (col: ColumnaOrden, etiqueta: string, derecha = false) => {
        const activo = orden.col === col;
        const Icono = !activo ? ArrowUpDown : orden.dir === 'asc' ? ArrowUp : ArrowDown;
        return (
            <th className={cn(th, derecha && 'text-right')} aria-sort={activo ? (orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button
                    type="button"
                    onClick={() => ordenarPorColumna(col)}
                    className={cn('inline-flex items-center gap-1 uppercase transition-colors hover:text-foreground', activo && 'text-foreground', derecha && 'flex-row-reverse')}
                    title={`Ordenar por ${etiqueta.toLowerCase()}`}
                >
                    {etiqueta}
                    <Icono className={cn('h-3 w-3', !activo && 'opacity-40')} />
                </button>
            </th>
        );
    };

    return (
        <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
            <div>
                {/* Encabezado: título + rango de ventas */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                    <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold tracking-tight">Movimientos {etiquetaPeriodo.toLowerCase()}</h3>
                        <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">{movimientosHoy.length}</span>
                    </div>
                    <p className="text-xs text-muted-foreground" title="IDs de venta registrados en esta caja">
                        {rangoVentas ? (
                            <>
                                Ventas{' '}
                                <span className="font-mono text-foreground tabular-nums">
                                    #{rangoVentas.minId}–#{rangoVentas.maxId}
                                </span>{' '}
                                · {rangoVentas.totalVentas} venta{rangoVentas.totalVentas !== 1 ? 's' : ''}
                            </>
                        ) : (
                            'Sin ventas'
                        )}
                    </p>
                </div>

                {/* Barra de herramientas: buscador, signo, más filtros y Excel */}
                <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                    <div className="relative min-w-[220px] flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={busqueda}
                            onChange={(e) => setBusqueda(e.target.value)}
                            placeholder="Buscar folio, descripción, cliente, N° de venta o monto…"
                            aria-label="Buscar movimientos"
                            className={cn(inputDenso, 'w-full pl-8')}
                        />
                    </div>
                    <div className="flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5" role="group" aria-label="Filtrar por entradas o salidas">
                        {(['todos', 'ingresos', 'egresos'] as const).map((signo) => {
                            const activo = filtroSigno === signo;
                            const Icon = signo === 'ingresos' ? ArrowDownLeft : signo === 'egresos' ? ArrowUpRight : null;
                            return (
                                <button
                                    key={signo}
                                    type="button"
                                    onClick={() => setFiltroSigno(signo)}
                                    aria-pressed={activo}
                                    className={cn(
                                        'flex h-7 items-center gap-1 rounded px-2.5 text-xs font-medium transition-colors',
                                        activo ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {Icon && <Icon className={cn('h-3.5 w-3.5', signo === 'ingresos' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400')} />}
                                    {signo === 'todos' ? 'Todos' : signo === 'ingresos' ? 'Entradas' : 'Salidas'}
                                </button>
                            );
                        })}
                    </div>
                    <button
                        type="button"
                        onClick={() => setFiltrosVisibles(!filtrosVisibles)}
                        aria-expanded={filtrosVisibles}
                        className={cn(
                            'flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-muted',
                            filtrosVisibles && 'bg-muted',
                        )}
                    >
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Filtros
                        {avanzadosActivos > 0 && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{avanzadosActivos}</span>}
                    </button>
                    <button
                        type="button"
                        onClick={exportarExcel}
                        disabled={movimientosAMostrar.length === 0 || exportando}
                        className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
                        title="Descarga en Excel los movimientos que se ven (con los filtros aplicados)"
                    >
                        {exportando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        {exportando ? 'Generando…' : 'Excel'}
                    </button>
                </div>

                <div className="space-y-2 px-3 py-2">
                    {/* Resumen por tipo de operación: cada recuadro filtra al hacer clic */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                        <button
                            type="button"
                            onClick={() => setFiltroTipo(null)}
                            aria-pressed={!filtroTipo}
                            className={cn(
                                'rounded-md border px-2.5 py-1.5 text-left transition-colors hover:bg-muted/40',
                                !filtroTipo ? 'border-foreground ring-1 ring-foreground' : 'opacity-80 hover:opacity-100',
                            )}
                        >
                            <p className="flex items-center justify-between gap-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                <span>Todos · neto</span>
                                <span className="font-mono normal-case tabular-nums">{movimientosHoy.length}</span>
                            </p>
                            <p className={cn('font-mono text-base font-semibold tabular-nums', montoCls(netoDia))}>{fmtSigno(netoDia)}</p>
                        </button>
                        {totalesPorTipo.map(({ tipo, total }) => {
                            const seleccionado = filtroTipo === tipo;
                            const esVenta = tipo === 'Venta' || tipo === 'VENTA';
                            const desglose = esVenta
                                ? detallesPagoDesglosado.filter((d) => {
                                      const c = String((d as { codigo?: string }).codigo ?? d.tipo).toUpperCase();
                                      return c === 'EFECTIVO' || c === 'TRANSFERENCIA/QR';
                                  })
                                : [];
                            return (
                                <button
                                    type="button"
                                    key={tipo}
                                    onClick={() => setFiltroTipo(seleccionado ? null : tipo)}
                                    aria-pressed={seleccionado}
                                    title={seleccionado ? 'Quitar filtro' : `Ver solo: ${tipo}`}
                                    className={cn(
                                        'rounded-md border px-2.5 py-1.5 text-left transition-colors hover:bg-muted/40',
                                        seleccionado ? 'border-foreground ring-1 ring-foreground' : filtroTipo ? 'opacity-60 hover:opacity-100' : '',
                                    )}
                                >
                                    <p className="flex items-center justify-between gap-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                        <span className="truncate">{tipo}</span>
                                        <span className="shrink-0 font-mono normal-case tabular-nums">{movimientosAgrupados[tipo]?.length ?? 0}</span>
                                    </p>
                                    <p className={cn('font-mono text-base font-semibold tabular-nums', montoCls(total))}>{fmtSigno(total)}</p>
                                    {desglose.length > 0 && (
                                        <div className="mt-1 space-y-0.5 border-t pt-1">
                                            {desglose.map((d) => (
                                                <div key={d.tipo_pago_id} className="flex items-center justify-between text-[11px]">
                                                    <span className="text-muted-foreground">{d.tipo}</span>
                                                    <span className="font-mono tabular-nums">{formatCurrency(d.total)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Medio de pago: clave para cuadrar el efectivo al cerrar */}
                    {mediosPago.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1">
                            <span className="mr-1 text-[11px] text-muted-foreground">Medio de pago:</span>
                            {mediosPago.map((medio) => {
                                const activo = filtroPago === medio;
                                return (
                                    <button
                                        key={medio}
                                        type="button"
                                        onClick={() => setFiltroPago(activo ? '' : medio)}
                                        aria-pressed={activo}
                                        className={cn(
                                            'flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                                            activo ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                        )}
                                    >
                                        {!activo && iconoPago(medio)}
                                        {medio}
                                        <span className="font-mono text-[11px] tabular-nums opacity-70">{movimientosHoy.filter((m) => nombrePago(m) === medio).length}</span>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Filtros avanzados */}
                    {filtrosVisibles && (
                        <div className="grid grid-cols-1 gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-2 xl:grid-cols-4">
                            <div className="grid gap-1">
                                <span className="text-xs font-medium text-muted-foreground">Hora (turno)</span>
                                <div className="flex items-center gap-1">
                                    <input type="time" value={horaDesde} onChange={(e) => setHoraDesde(e.target.value)} className={cn(inputDenso, 'w-full')} aria-label="Desde la hora" />
                                    <span className="text-muted-foreground">–</span>
                                    <input type="time" value={horaHasta} onChange={(e) => setHoraHasta(e.target.value)} className={cn(inputDenso, 'w-full')} aria-label="Hasta la hora" />
                                </div>
                            </div>
                            <div className="grid gap-1">
                                <span className="text-xs font-medium text-muted-foreground">Monto (Bs.)</span>
                                <div className="flex items-center gap-1">
                                    <input type="number" min={0} placeholder="Mín." value={montoMin} onChange={(e) => setMontoMin(e.target.value)} className={cn(inputDenso, 'w-full font-mono')} aria-label="Monto mínimo" />
                                    <span className="text-muted-foreground">–</span>
                                    <input type="number" min={0} placeholder="Máx." value={montoMax} onChange={(e) => setMontoMax(e.target.value)} className={cn(inputDenso, 'w-full font-mono')} aria-label="Monto máximo" />
                                </div>
                            </div>
                            <label className="grid gap-1">
                                <span className="text-xs font-medium text-muted-foreground">Usuario</span>
                                <select value={filtroUsuario} onChange={(e) => setFiltroUsuario(e.target.value)} className={cn(inputDenso, 'w-full')}>
                                    <option value="">Todos</option>
                                    {usuariosUnicos.map((u) => (
                                        <option key={u} value={u}>{u}</option>
                                    ))}
                                </select>
                            </label>
                            <label className="grid gap-1">
                                <span className="text-xs font-medium text-muted-foreground">Estado de venta</span>
                                <select value={filtroEstadoVenta} onChange={(e) => setFiltroEstadoVenta(e.target.value as 'todos' | 'APROBADO' | 'ANULADO')} className={cn(inputDenso, 'w-full')}>
                                    <option value="todos">Todas</option>
                                    <option value="APROBADO">Aprobadas</option>
                                    <option value="ANULADO">Anuladas</option>
                                </select>
                            </label>
                        </div>
                    )}

                    {/* Filtros activos y totales de lo filtrado */}
                    {filtrosActivos.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs">
                            {filtrosActivos.map((f) => (
                                <span key={f.etiqueta} className="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 text-[11px] font-medium">
                                    {f.etiqueta}
                                    <button type="button" onClick={f.quitar} className="text-muted-foreground hover:text-foreground" aria-label={`Quitar filtro ${f.etiqueta}`}>
                                        <X className="h-3 w-3" />
                                    </button>
                                </span>
                            ))}
                            {filtrosActivos.length > 1 && (
                                <button type="button" onClick={limpiarFiltros} className="text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground">
                                    Limpiar todo
                                </button>
                            )}
                            <span className="ml-auto text-muted-foreground">
                                <span className="font-mono text-foreground tabular-nums">{movimientosAMostrar.length}</span> de{' '}
                                <span className="font-mono tabular-nums">{movimientosHoy.length}</span>
                                {movimientosAMostrar.length > 0 && (
                                    <>
                                        {' · '}Entradas <span className="font-mono text-green-700 tabular-nums dark:text-green-400">{formatCurrency(totalesFiltrados.entradas)}</span>
                                        {' · '}Salidas <span className="font-mono text-red-600 tabular-nums dark:text-red-400">{formatCurrency(totalesFiltrados.salidas)}</span>
                                        {' · '}Neto <span className="font-mono font-semibold text-foreground tabular-nums">{formatCurrency(totalesFiltrados.entradas - totalesFiltrados.salidas)}</span>
                                    </>
                                )}
                            </span>
                        </div>
                    )}
                </div>

                {movimientosAMostrar.length === 0 ? (
                    <p className="border-t px-3 py-10 text-center text-sm text-muted-foreground">Ningún movimiento coincide con los filtros.</p>
                ) : (
                    <div className="overflow-x-auto border-t">
                        <table className="w-full min-w-[900px] text-sm">
                            <thead className="sticky top-0 z-10 border-b bg-muted/40 backdrop-blur">
                                <tr>
                                    {thOrdenable('id', '#')}
                                    {thOrdenable('tipo', 'Tipo de operación')}
                                    {thOrdenable('estado', 'Estado')}
                                    {thOrdenable('pago', 'Pago')}
                                    {thOrdenable('monto', 'Monto', true)}
                                    {thOrdenable('fecha', 'Hora')}
                                    {thOrdenable('descripcion', 'Descripción')}
                                    <th className="w-16" />
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {movimientosPagina.map((movimiento) => {
                                    const monto = toNumber(movimiento.monto);
                                    const fecha = new Date(movimiento.fecha);
                                    const mismoDia = fecha.toDateString() === new Date().toDateString();
                                    const discrepancia = tieneDiscrepancia(movimiento);
                                    return (
                                        <tr key={movimiento.id} className="hover:bg-muted/30">
                                            <td className="px-3 py-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">#{movimiento.id}</td>
                                            <td className="px-3 py-1.5">
                                                <div className="text-xs font-medium">{movimiento.tipo_operacion.nombre}</div>
                                                {(movimiento.venta_id || movimiento.pago_id || movimiento.egreso_id) && (
                                                    <div className="flex flex-wrap gap-x-2 font-mono text-[11px] text-muted-foreground">
                                                        {movimiento.venta_id && (
                                                            <a
                                                                href={`/ventas/${movimiento.venta_id}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="hover:text-foreground hover:underline"
                                                                title="Ver la venta en otra pestaña"
                                                            >
                                                                Vta #{movimiento.venta_id} ↗
                                                            </a>
                                                        )}
                                                        {movimiento.pago_id && <span>Pgo #{movimiento.pago_id}</span>}
                                                        {movimiento.egreso_id && (
                                                            <a href={`/egresos/${movimiento.egreso_id}`} className="hover:text-foreground hover:underline" title="Ver el egreso">
                                                                Egr #{movimiento.egreso_id}
                                                            </a>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-1.5">
                                                <div className="flex flex-wrap gap-1">
                                                    {movimiento.venta?.estado_documento && estadoChip(movimiento.venta.estado_documento.codigo, movimiento.venta.estado_documento.nombre)}
                                                    {movimiento.pago?.estado && estadoChip(movimiento.pago.estado, movimiento.pago.estado, `Estado de pago: ${movimiento.pago.estado}`)}
                                                    {movimiento.egreso?.estado_documento &&
                                                        estadoChip(movimiento.egreso.estado_documento.codigo, movimiento.egreso.estado_documento.nombre, `Estado de egreso: ${movimiento.egreso.estado_documento.nombre}`)}
                                                    {discrepancia && (
                                                        <span className={cn(ESTADO_BADGE, 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300')} title="El monto del movimiento no coincide con la venta">
                                                            <AlertTriangle className="h-3 w-3" /> Revisar
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-3 py-1.5 text-xs">
                                                {movimiento.tipo_pago?.nombre ? (
                                                    <span className="inline-flex items-center gap-1.5">
                                                        {iconoPago(movimiento.tipo_pago.nombre)}
                                                        {movimiento.tipo_pago.nombre}
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-foreground">—</span>
                                                )}
                                            </td>
                                            <td className={cn('px-3 py-1.5 text-right font-mono text-sm font-semibold whitespace-nowrap tabular-nums', montoCls(monto))}>{fmtSigno(monto)}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap" title={formatDateTime(movimiento.fecha)}>
                                                <span className="font-mono text-xs tabular-nums">{horaDe(movimiento)}</span>
                                                {!mismoDia && (
                                                    <span className="ml-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                                                        {fecha.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit' })}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="max-w-[16rem] truncate px-3 py-1.5 text-xs text-muted-foreground" title={movimiento.observaciones ?? ''}>
                                                {movimiento.observaciones || '—'}
                                            </td>
                                            <td className="px-2 py-1.5">
                                                <div className="flex items-center justify-end gap-0.5">
                                                    {movimiento.venta_id === null && movimiento.pago_id === null && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setMovimientoSeleccionado(movimiento);
                                                                setMostrarModalMovimientoIndividual(true);
                                                            }}
                                                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                                            title="Imprimir este movimiento"
                                                            aria-label={`Imprimir movimiento #${movimiento.id}`}
                                                        >
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </button>
                                                    )}
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild>
                                                            <button
                                                                type="button"
                                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                title="Acciones"
                                                                aria-label={`Acciones del movimiento #${movimiento.id}`}
                                                            >
                                                                <MoreVertical className="h-3.5 w-3.5" />
                                                            </button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end" className="w-52">
                                                            {movimiento.venta && (
                                                                <DropdownMenuItem
                                                                    onClick={() => {
                                                                        setMovimientoVentaSeleccionado(movimiento);
                                                                        setMostrarModalVenta(true);
                                                                    }}
                                                                    className={discrepancia ? 'text-amber-700 dark:text-amber-400' : undefined}
                                                                >
                                                                    {discrepancia ? <AlertTriangle className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                                                    {discrepancia ? 'Ver detalles (discrepancia)' : 'Ver detalles de venta'}
                                                                </DropdownMenuItem>
                                                            )}
                                                            {movimiento.tipo_operacion.codigo !== 'VENTA' && movimiento.tipo_operacion.codigo !== 'PAGO' && (
                                                                <>
                                                                    {movimiento.venta && <DropdownMenuSeparator />}
                                                                    <DropdownMenuItem
                                                                        onClick={() => {
                                                                            setMovimientoAEliminar(movimiento);
                                                                            setMostrarDialogoEliminacion(true);
                                                                        }}
                                                                        variant="destructive"
                                                                    >
                                                                        <Trash2 className="h-4 w-4" />
                                                                        Eliminar
                                                                    </DropdownMenuItem>
                                                                </>
                                                            )}
                                                            {!movimiento.venta && (movimiento.tipo_operacion.codigo === 'VENTA' || movimiento.tipo_operacion.codigo === 'PAGO') && (
                                                                <DropdownMenuItem disabled>Sin acciones disponibles</DropdownMenuItem>
                                                            )}
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Paginación */}
                {movimientosAMostrar.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                        <div className="flex items-center gap-2">
                            <span>
                                <span className="font-mono tabular-nums">
                                    {(paginaActual - 1) * porPagina + 1}–{Math.min(paginaActual * porPagina, movimientosAMostrar.length)}
                                </span>{' '}
                                de <span className="font-mono text-foreground tabular-nums">{movimientosAMostrar.length}</span>
                            </span>
                            <select value={porPagina} onChange={(e) => cambiarPorPagina(Number(e.target.value))} className={cn(inputDenso, 'h-7 text-xs')} aria-label="Movimientos por página">
                                {[10, 25, 50, 100].map((n) => (
                                    <option key={n} value={n}>{n} por página</option>
                                ))}
                            </select>
                        </div>
                        {totalPaginas > 1 && (
                            <nav className="flex items-center gap-1" aria-label="Paginación">
                                {[
                                    { label: <ChevronsLeft className="h-3.5 w-3.5" />, ir: 1, off: paginaActual === 1, aria: 'Primera página' },
                                    { label: <ChevronLeft className="h-3.5 w-3.5" />, ir: paginaActual - 1, off: paginaActual === 1, aria: 'Página anterior' },
                                ].map((b) => (
                                    <button key={b.aria} type="button" onClick={() => setPagina(b.ir)} disabled={b.off} aria-label={b.aria} className="flex h-7 w-7 items-center justify-center rounded-md border hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40">
                                        {b.label}
                                    </button>
                                ))}
                                <span className="px-2">
                                    Página <span className="font-mono text-foreground tabular-nums">{paginaActual}</span> de <span className="font-mono tabular-nums">{totalPaginas}</span>
                                </span>
                                {[
                                    { label: <ChevronRight className="h-3.5 w-3.5" />, ir: paginaActual + 1, off: paginaActual === totalPaginas, aria: 'Página siguiente' },
                                    { label: <ChevronsRight className="h-3.5 w-3.5" />, ir: totalPaginas, off: paginaActual === totalPaginas, aria: 'Última página' },
                                ].map((b) => (
                                    <button key={b.aria} type="button" onClick={() => setPagina(b.ir)} disabled={b.off} aria-label={b.aria} className="flex h-7 w-7 items-center justify-center rounded-md border hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40">
                                        {b.label}
                                    </button>
                                ))}
                            </nav>
                        )}
                    </div>
                )}

                {/* La impresión de todos los movimientos está en el botón "📊 Movimientos" de la página */}

                {/* ✅ NUEVO: Modal de Impresión (Movimiento Individual) */}
                {movimientoSeleccionado && (
                    <OutputSelectionModal
                        isOpen={mostrarModalMovimientoIndividual}
                        onClose={() => {
                            setMostrarModalMovimientoIndividual(false);
                            setMovimientoSeleccionado(null);
                        }}
                        documentoId={movimientoSeleccionado.id}
                        tipoDocumento="movimiento"
                        documentoInfo={{
                            numero: `Movimiento #${movimientoSeleccionado.id}`,
                            fecha: new Date(movimientoSeleccionado.fecha).toLocaleDateString('es-ES'),
                            monto: movimientoSeleccionado.monto,
                        }}
                    />
                )}

                {/* ✅ NUEVO: Diálogo de Confirmación para Eliminar */}
                <AlertDialog open={mostrarDialogoEliminacion} onOpenChange={setMostrarDialogoEliminacion}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>¿Eliminar movimiento?</AlertDialogTitle>
                            <AlertDialogDescription>
                                Se eliminará el movimiento de <strong>{movimientoAEliminar?.tipo_operacion.nombre}</strong>
                            </AlertDialogDescription>
                        </AlertDialogHeader>

                        {/* ✅ Detalles del movimiento */}
                        <div className="space-y-3 border-y border-slate-200 py-4 dark:border-slate-700">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Monto:</span>
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {formatCurrency(Math.abs(toNumber(movimientoAEliminar?.monto || 0)))}
                                </span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Fecha:</span>
                                <span className="text-sm text-slate-900 dark:text-slate-100">
                                    {movimientoAEliminar && formatDateTime(movimientoAEliminar.fecha)}
                                </span>
                            </div>
                            <div className="flex items-start justify-between">
                                <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Observación:</span>
                                <span className="max-w-xs text-right text-sm text-slate-900 dark:text-slate-100">
                                    {movimientoAEliminar?.observaciones || 'Sin observaciones'}
                                </span>
                            </div>
                        </div>

                        {/* ✅ Advertencia */}
                        <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20">
                            <p className="text-sm text-red-800 dark:text-red-200">
                                <strong>⚠️ Advertencia:</strong> Esta acción no se puede deshacer.
                            </p>
                        </div>

                        {/* ✅ Botones */}
                        <div className="flex justify-end gap-3">
                            <AlertDialogCancel disabled={eliminandoMovimiento}>Cancelar</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={handleEliminarMovimiento}
                                disabled={eliminandoMovimiento}
                                className="bg-red-600 text-white hover:bg-red-700"
                            >
                                {eliminandoMovimiento ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Eliminando...
                                    </>
                                ) : (
                                    <>
                                        <Trash2 className="mr-2 h-4 w-4" />
                                        Eliminar
                                    </>
                                )}
                            </AlertDialogAction>
                        </div>
                    </AlertDialogContent>
                </AlertDialog>

                {/* ✅ NUEVO: Modal de Detalles de Venta */}
                <Dialog open={mostrarModalVenta} onOpenChange={setMostrarModalVenta}>
                    <DialogContent className="max-w-2xl dark:border-slate-700 dark:bg-slate-800">
                        <DialogHeader>
                            <DialogTitle className="dark:text-white">Detalles de Venta</DialogTitle>
                        </DialogHeader>

                        {movimientoVentaSeleccionado?.venta && (
                            <div className="space-y-6 py-4">
                                {/* IDs y Monto */}
                                <div className="grid grid-cols-3 gap-4 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-700 dark:bg-blue-900/20">
                                    <div>
                                        <p className="text-xs font-medium text-blue-600 uppercase dark:text-blue-400">ID Venta</p>
                                        <p className="mt-1 text-lg font-bold text-blue-900 dark:text-blue-100">
                                            #{movimientoVentaSeleccionado.venta.id}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs font-medium text-blue-600 uppercase dark:text-blue-400">ID Movimiento</p>
                                        <p className="mt-1 text-lg font-bold text-blue-900 dark:text-blue-100">#{movimientoVentaSeleccionado.id}</p>
                                    </div>
                                    <div>
                                        <p className="text-xs font-medium text-blue-600 uppercase dark:text-blue-400">Monto Movimiento</p>
                                        <p
                                            className={`mt-1 text-lg font-bold ${movimientoVentaSeleccionado.monto > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
                                        >
                                            {movimientoVentaSeleccionado.monto > 0 ? '+' : ''}Bs.{' '}
                                            {Number(movimientoVentaSeleccionado.monto).toFixed(2)}
                                        </p>
                                    </div>
                                </div>

                                {/* Información General */}
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Número de Venta</p>
                                        <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
                                            {movimientoVentaSeleccionado.venta.numero_documento || movimientoVentaSeleccionado.venta.numero}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Estado</p>
                                        <p className="mt-1">
                                            {movimientoVentaSeleccionado.venta.estado_documento ? (
                                                <span
                                                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                                        movimientoVentaSeleccionado.venta.estado_documento.codigo === 'APROBADO'
                                                            ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300'
                                                            : movimientoVentaSeleccionado.venta.estado_documento.codigo === 'ANULADO'
                                                              ? 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300'
                                                              : 'bg-slate-100 text-slate-800 dark:bg-slate-900 dark:text-slate-300'
                                                    }`}
                                                >
                                                    {movimientoVentaSeleccionado.venta.estado_documento.nombre}
                                                </span>
                                            ) : (
                                                '-'
                                            )}
                                        </p>
                                    </div>
                                </div>

                                {/* Montos */}
                                <div className="grid grid-cols-3 gap-4 rounded-lg bg-slate-50 p-4 dark:bg-slate-900/50">
                                    <div>
                                        <p className="text-xs font-medium text-slate-600 uppercase dark:text-slate-400">Total</p>
                                        <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">
                                            Bs. {Number(movimientoVentaSeleccionado.venta.total ?? 0).toFixed(2)}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs font-medium text-slate-600 uppercase dark:text-slate-400">Pagado</p>
                                        <p className="mt-2 text-xl font-bold text-green-600 dark:text-green-400">
                                            Bs. {Number(movimientoVentaSeleccionado.venta.monto_pagado ?? 0).toFixed(2)}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs font-medium text-slate-600 uppercase dark:text-slate-400">Pendiente</p>
                                        <p
                                            className={`mt-2 text-xl font-bold ${Number(movimientoVentaSeleccionado.venta.monto_pendiente ?? 0) > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-green-600 dark:text-green-400'}`}
                                        >
                                            Bs. {Number(movimientoVentaSeleccionado.venta.monto_pendiente ?? 0).toFixed(2)}
                                        </p>
                                    </div>
                                </div>

                                {/* Detalles de Pago */}
                                {movimientoVentaSeleccionado.venta.detallesPagoVenta &&
                                    movimientoVentaSeleccionado.venta.detallesPagoVenta.length > 0 && (
                                        <div>
                                            <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Desglose de Pagos</h3>
                                            <div className="space-y-2">
                                                {movimientoVentaSeleccionado.venta.detallesPagoVenta.map((detalle, idx) => (
                                                    <div
                                                        key={idx}
                                                        className="flex items-center justify-between rounded bg-slate-50 p-3 dark:bg-slate-900/50"
                                                    >
                                                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                                            {detalle.tipoPago?.nombre || 'Sin tipo'}
                                                        </span>
                                                        <span className="font-semibold text-slate-900 dark:text-white">
                                                            Bs. {Number(detalle.monto).toFixed(2)}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                {/* Cliente */}
                                {movimientoVentaSeleccionado.venta.cliente && (
                                    <div>
                                        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Cliente</p>
                                        <p className="mt-1 text-slate-900 dark:text-white">{movimientoVentaSeleccionado.venta.cliente.nombre}</p>
                                    </div>
                                )}

                                {/* Acciones */}
                                <div className="flex justify-end gap-2 border-t pt-4 dark:border-slate-700">
                                    <button
                                        onClick={() => setMostrarModalVenta(false)}
                                        className="rounded-lg border border-slate-300 px-4 py-2 text-slate-700 transition hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                                    >
                                        Cerrar
                                    </button>
                                </div>
                            </div>
                        )}
                    </DialogContent>
                </Dialog>
            </div>
        </div>
    );
}
