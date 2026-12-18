/* eslint-disable @typescript-eslint/no-explicit-any -- datos de producto sin tipar compartidos con ProductosTable (se tipan en la fase 2) */
/**
 * Página: Nueva compra / Editar compra (/compras/create, /compras/{id}/edit)
 *
 * Registra lo que se compra a un proveedor. El stock entra al almacén cuando la compra queda APROBADA
 * (también se actualizan costos, precios de venta editados y la cuenta por pagar si es a crédito).
 * Borrador y Aprobado son editables; Facturado, Cancelado y Anulado solo permiten cambiar el estado.
 * Una compra nueva se guarda como borrador local (localStorage) mientras se arma; en el servidor solo se
 * guarda al pulsar Guardar (antes un autoguardado cada 30 s creaba compras duplicadas).
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import { useAuth } from '@/application/hooks/use-auth';
import type { Compra } from '@/domain/entities/compras';
import type { EstadoDocumento } from '@/domain/entities/estados-documento';
import type { Moneda } from '@/domain/entities/monedas';
import type { Producto } from '@/domain/entities/productos';
import type { Proveedor } from '@/domain/entities/proveedores';
import type { TipoPago } from '@/domain/entities/tipos-pago';
import { useProveedorSearch } from '@/infrastructure/hooks/use-api-search';
import { route } from '@/infrastructure/routing/routes';
import AppLayout from '@/layouts/app-layout';
import { cn, formatCurrencyMinimalDecimals } from '@/lib/utils';
import { BentoCard, Field } from '@/presentation/components/bento/bento-ui';
import { ESTADO_COMPRA_UI, EstadoCompraChip } from '@/presentation/components/compras/estado-compra';
import ProductosTable from '@/presentation/components/ProductosTable';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/presentation/components/ui/alert-dialog';
import { Button } from '@/presentation/components/ui/button';
import InputSearch from '@/presentation/components/ui/input-search';
import ModalCrearProveedor from '@/presentation/components/ui/modal-crear-proveedor';
import { enfocarCampo, Tecla, useAtajosDocumento } from '@/presentation/hooks/use-atajos-documento';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { AlertTriangle, Ban, CheckCircle2, Eraser, Loader2, Lock, PackageCheck, PackageOpen, Save, ShieldAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';

// ─── Tipos del formulario ────────────────────────────────────────────────────

interface DetalleForm {
    id?: number | string;
    producto_id: number | string;
    cantidad: number;
    precio_unitario: number;
    descuento: number;
    subtotal: number;
    lote: string;
    fecha_vencimiento: string;
    precio_costo?: number;
    unidad_medida_id?: number;
    unidad_medida_nombre?: string;
    unidad_venta_id?: number;
    es_fraccionado?: boolean;
    conversiones?: any[];
    // Precio de venta editado por tipo de precio (clave: tipo_precio_id): precio directo, o la ganancia en
    // % (precio = costo × (1 + %)) o en Bs (precio = costo + monto). Se guarda con la línea y el backend lo
    // aplica a precios_producto al APROBAR la compra, sobre el costo neto de la línea (nuevo costo)
    precios_nuevos?: Record<string, { precio_id: number | null; precio?: number; porcentaje?: number; monto?: number }>; // precio_id null = precio nuevo
    producto?: {
        id: number | string;
        nombre: string;
        codigo?: string;
        codigo_barras?: string;
        precio_compra?: number;
        precio_venta?: number;
        sku?: string;
        marca?: { id?: number; nombre?: string } | null;
        unidad?: { id?: number; codigo?: string; nombre?: string } | null;
    };
}

interface CompraFormData {
    numero?: string;
    fecha: string;
    numero_factura: string;
    subtotal: number;
    descuento: number;
    impuesto: number;
    total: number;
    observaciones: string;
    proveedor_id: number | string;
    usuario_id: number | string;
    estado_documento_id: number | string;
    moneda_id: number | string;
    tipo_pago_id: number | string;
    fecha_vencimiento_credito: string; // vencimiento de la cuenta por pagar (solo si el pago es a crédito)
    almacen_id: number | string;
    detalles: DetalleForm[];
}

interface Almacen {
    id: number;
    nombre: string;
    activo: boolean;
}

interface PageProps extends InertiaPageProps {
    compra?: Compra;
    proveedores: Proveedor[];
    monedas: Moneda[];
    estados: EstadoDocumento[];
    productos: Producto[];
    tipos_pago: TipoPago[];
    almacenes: Almacen[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const BORRADOR_KEY = 'compra-create-draft';

const inputDenso =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';
const inputMonto = cn(
    inputDenso,
    '[appearance:textfield] text-right font-mono tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
);

// Fechas ISO → yyyy-MM-dd para inputs type="date"
const normalizeDateForInput = (date: string | null | undefined): string => (date ? String(date).slice(0, 10) : '');

// Fecha de hoy en la zona horaria local (yyyy-MM-dd)
const hoyLocal = (): string => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// 14.1000 → "14.1"
const formatearNumero = (valor: number | string | null | undefined): string => {
    if (valor === null || valor === undefined) return '';
    const str = String(valor);
    return str.includes('.') ? str.replace(/\.?0+$/, '') : str;
};

// Precios de venta editados en la tabla → formato del backend (detalle_compras.precios_venta)
const preciosVentaParaEnviar = (detalle: DetalleForm) => {
    const editados = Object.entries(detalle.precios_nuevos || {});
    if (editados.length === 0) return null;
    return editados.map(([tipoPrecioId, { precio_id, precio, porcentaje, monto }]) => ({
        tipo_precio_id: Number(tipoPrecioId),
        precio_id,
        precio: precio ?? null,
        porcentaje: porcentaje ?? null,
        monto: monto ?? null,
    }));
};

// Formato del backend → estado de la tabla (al editar una compra guardada)
const preciosVentaDesdeBackend = (preciosVenta: any[] | null | undefined): DetalleForm['precios_nuevos'] => {
    if (!preciosVenta || preciosVenta.length === 0) return undefined;
    return Object.fromEntries(
        preciosVenta.map((p) => [
            String(p.tipo_precio_id),
            {
                precio_id: p.precio_id ? Number(p.precio_id) : null,
                ...(p.precio != null ? { precio: Number(p.precio) } : {}),
                ...(p.porcentaje != null ? { porcentaje: Number(p.porcentaje) } : {}),
                ...(p.monto != null ? { monto: Number(p.monto) } : {}),
            },
        ]),
    );
};

// Primer mensaje de cada campo con error, uno por línea
const mensajesDeError = (errores: Record<string, string | string[]> | undefined, porDefecto: string): string => {
    if (!errores) return porDefecto;
    const lista = Object.entries(errores)
        .filter(([campo]) => campo !== 'message')
        .map(([, m]) => (Array.isArray(m) ? m[0] : m))
        .filter(Boolean);
    return lista.length ? lista.join('\n') : porDefecto;
};

// Estado del documento: color solo para el estado, siempre con icono y texto
// Transiciones de estado permitidas desde el estado guardado (el backend también las valida).
// Una compra aprobada se anula desde su detalle (revierte stock y cuenta por pagar); facturada ya no se edita.
const TRANSICIONES: Record<string, string[]> = {
    BORRADOR: ['Borrador', 'Pendiente', 'Aprobado', 'Anulado'],
    PENDIENTE: ['Pendiente', 'Aprobado', 'Anulado'],
    APROBADO: ['Aprobado', 'Facturado'],
    FACTURADO: [],
    CANCELADO: [],
    ANULADO: [],
};

// ─── Página ──────────────────────────────────────────────────────────────────

export default function CompraForm() {
    const { props } = usePage<PageProps>();
    const { user, can } = useAuth();
    const proveedorSearch = useProveedorSearch();

    const isEditing = Boolean(props.compra);
    const estadoGuardado = props.compra?.estadoDocumento?.nombre ?? null;
    const estadoGuardadoUp = (estadoGuardado ?? '').toUpperCase();
    // Facturado, Cancelado y Anulado: los datos ya no se tocan (Facturado aún puede cambiar de estado)
    const soloLectura = ['FACTURADO', 'CANCELADO', 'ANULADO'].includes(estadoGuardadoUp);
    // Aprobada: el stock ya entró, así que productos, cantidades, lotes y almacén quedan fijos
    const stockIngresado = estadoGuardadoUp === 'APROBADO';
    const puedeGuardar = isEditing ? can('compras.update') : can('compras.create');
    const titulo = isEditing ? `Compra ${props.compra?.numero ?? ''}` : 'Nueva compra';

    const [data, setDataState] = useState<CompraFormData>(() => ({
        numero: props.compra?.numero || undefined,
        fecha: props.compra?.fecha ? normalizeDateForInput(props.compra.fecha) : hoyLocal(),
        numero_factura: props.compra?.numero_factura ?? '',
        subtotal: props.compra?.subtotal ?? 0,
        descuento: props.compra?.descuento ?? 0,
        impuesto: props.compra?.impuesto ?? 0,
        total: props.compra?.total ?? 0,
        observaciones: props.compra?.observaciones ?? '',
        proveedor_id: props.compra?.proveedor_id ?? '',
        usuario_id: props.compra?.usuario_id ?? user?.id ?? '',
        estado_documento_id:
            props.compra?.estado_documento_id ?? props.estados?.find((e) => e.nombre === 'Borrador')?.id ?? props.estados?.[0]?.id ?? '',
        moneda_id: props.compra?.moneda_id ?? 1,
        tipo_pago_id: props.compra?.tipo_pago_id ?? props.tipos_pago?.find((t) => t.codigo === 'EFECTIVO')?.id ?? props.tipos_pago?.[0]?.id ?? '',
        fecha_vencimiento_credito: normalizeDateForInput((props.compra as any)?.fecha_vencimiento_credito),
        almacen_id: props.compra?.almacen_id ?? props.almacenes?.[0]?.id ?? '',
        detalles:
            props.compra?.detalles?.map((d) => ({
                id: d.id,
                producto_id: d.producto?.id ?? '',
                cantidad: d.cantidad,
                precio_unitario: d.precio_unitario,
                descuento: Number(d.descuento) || 0,
                subtotal: d.subtotal,
                lote: d.lote ?? '',
                fecha_vencimiento: normalizeDateForInput(d.fecha_vencimiento),
                precio_costo: Number((d.producto as any)?.precio_costo) || 0,
                precios_nuevos: preciosVentaDesdeBackend((d as any).precios_venta),
                producto: d.producto
                    ? ({
                          id: d.producto.id,
                          nombre: d.producto.nombre,
                          codigo: d.producto.codigo ?? undefined,
                          codigo_barras: d.producto.codigo_barras ?? undefined,
                          precio_venta: d.producto.precio_venta,
                          precio_compra: d.producto.precio_compra,
                          sku: d.producto.sku ?? undefined,
                          marca: d.producto.marca,
                          unidad: d.producto.unidad,
                          stock_total: d.producto.stock_total ?? 0,
                          stock_disponible: d.producto.stock_disponible ?? 0,
                          precio_costo: Number((d.producto as any).precio_costo) || 0,
                          precios: (d.producto as any).precios || [],
                          proveedores_producto: (d.producto as any).proveedores_producto || [],
                      } as any)
                    : undefined,
            })) ?? [],
    }));
    const setData = <K extends keyof CompraFormData>(campo: K, valor: CompraFormData[K]) => setDataState((prev) => ({ ...prev, [campo]: valor }));

    const [errores, setErrores] = useState<Record<string, string>>({});
    const [enviando, setEnviando] = useState(false);
    const [confirmarEstado, setConfirmarEstado] = useState<'Aprobado' | 'Anulado' | null>(null);
    const [confirmarLimpiar, setConfirmarLimpiar] = useState(false);

    // Proveedor (InputSearch) y modal de crear proveedor
    const [proveedorValue, setProveedorValue] = useState<string | number | null>(data.proveedor_id || null);
    const [proveedorDisplay, setProveedorDisplay] = useState<string>(
        () => props.proveedores?.find((p) => p.id === Number(props.compra?.proveedor_id))?.nombre ?? '',
    );
    const [modalProveedor, setModalProveedor] = useState(false);
    const [proveedorQuery, setProveedorQuery] = useState('');

    // ─── Pago ────────────────────────────────────────────────────────────────
    const tipoPagoSel = props.tipos_pago?.find((t) => String(t.id) === String(data.tipo_pago_id)) as
        | (TipoPago & { es_credito?: boolean })
        | undefined;
    const esCredito = Boolean(tipoPagoSel?.es_credito);
    const tipoEfectivoId = props.tipos_pago?.find((t) => t.codigo === 'EFECTIVO')?.id;
    const tipoTransferenciaId = props.tipos_pago?.find((t) => t.codigo === 'TRANSFERENCIA/QR')?.id;
    const tipoMixtoId = props.tipos_pago?.find((t) => t.codigo === 'MIXTO')?.id;

    const montoPagadoOriginal = (codigo: string): number => {
        const pagos: { codigo: string | null; monto: number }[] = (props.compra as any)?.pagos_desglose ?? [];
        return Number(pagos.find((p) => p.codigo === codigo)?.monto) || 0;
    };
    const [montoEfectivo, setMontoEfectivo] = useState<number | ''>(() => montoPagadoOriginal('EFECTIVO') || '');
    const [montoTransferencia, setMontoTransferencia] = useState<number | ''>(() => montoPagadoOriginal('TRANSFERENCIA/QR') || '');

    const totalDesglose = (Number(montoEfectivo) || 0) + (Number(montoTransferencia) || 0);
    const totalCompra = Number(data.total) || 0;
    const desgloseCuadra = Math.abs(totalDesglose - totalCompra) <= 0.01;

    const pagosParaEnviar = (): { tipo_pago_id: number; monto: number }[] => {
        if (esCredito) return [];
        const lista: { tipo_pago_id: number; monto: number }[] = [];
        if ((Number(montoEfectivo) || 0) > 0 && tipoEfectivoId) lista.push({ tipo_pago_id: Number(tipoEfectivoId), monto: Number(montoEfectivo) });
        if ((Number(montoTransferencia) || 0) > 0 && tipoTransferenciaId)
            lista.push({ tipo_pago_id: Number(tipoTransferenciaId), monto: Number(montoTransferencia) });
        return lista;
    };

    // Tipo de pago según el desglose: solo efectivo, solo transferencia, o mixto si hay ambos
    useEffect(() => {
        const ef = Number(montoEfectivo) || 0;
        const tr = Number(montoTransferencia) || 0;
        if (ef + tr <= 0) return;
        const nuevo = ef > 0 && tr > 0 ? (tipoMixtoId ?? null) : ef > 0 ? (tipoEfectivoId ?? null) : (tipoTransferenciaId ?? null);
        if (nuevo && String(nuevo) !== String(data.tipo_pago_id)) setData('tipo_pago_id', nuevo);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [montoEfectivo, montoTransferencia]);

    const cambiarTipoPago = (valor: string) => {
        setData('tipo_pago_id', valor);
        const tipo = props.tipos_pago?.find((t) => String(t.id) === valor) as { es_credito?: boolean } | undefined;
        if (tipo?.es_credito) {
            // Crédito no usa desglose; se propone vencer a 7 días de la fecha de compra
            setMontoEfectivo('');
            setMontoTransferencia('');
            if (!data.fecha_vencimiento_credito && data.fecha) {
                const [a, m, d] = String(data.fecha).slice(0, 10).split('-').map(Number);
                const vence = new Date(a, m - 1, d + 7);
                setData(
                    'fecha_vencimiento_credito',
                    `${vence.getFullYear()}-${String(vence.getMonth() + 1).padStart(2, '0')}-${String(vence.getDate()).padStart(2, '0')}`,
                );
            }
        }
    };

    // ─── Totales ─────────────────────────────────────────────────────────────
    useEffect(() => {
        const subtotal = data.detalles.reduce(
            (acc, d) => acc + (Number(d.cantidad) || 0) * (Number(d.precio_unitario) || 0) - (Number(d.descuento) || 0),
            0,
        );
        const total = subtotal - (Number(data.descuento) || 0);
        setDataState((prev) => (prev.subtotal === subtotal && prev.total === total ? prev : { ...prev, subtotal, total }));
    }, [data.detalles, data.descuento]);

    const lineas = data.detalles.filter((d) => d.producto_id !== '');
    const unidades = lineas.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0);
    const moneda = props.monedas.find((m) => m.id === Number(data.moneda_id));
    const dinero = (v: number) => formatCurrencyMinimalDecimals(v, moneda?.simbolo);

    // ─── Estados permitidos ──────────────────────────────────────────────────
    const estadosPermitidos = useMemo(() => {
        const nombres = isEditing ? (TRANSICIONES[estadoGuardadoUp] ?? [estadoGuardado ?? '']) : ['Borrador', 'Aprobado'];
        return props.estados?.filter((e) => nombres.includes(e.nombre)) ?? [];
    }, [isEditing, estadoGuardado, estadoGuardadoUp, props.estados]);
    const estadoElegido = props.estados?.find((e) => String(e.id) === String(data.estado_documento_id))?.nombre ?? '';
    const cambiaEstado = !isEditing || String(props.compra?.estado_documento_id) !== String(data.estado_documento_id);
    const almacenSel = props.almacenes?.find((a) => String(a.id) === String(data.almacen_id));
    const puedeCambiarEstado = estadosPermitidos.length > 1;

    // ─── Borrador local y aviso al salir con cambios ─────────────────────────
    const huellaInicial = useRef<string | null>(null);
    // Solo lo que edita el usuario y con números normalizados: el backend manda importes como texto ("80.00") y al
    // montar se recalculan subtotal/total como número; con `data` entero eso contaba como cambio y avisaba al salir sin cambios.
    const huella = useMemo(() => {
        const { subtotal: _s, total: _t, detalles, ...cabecera } = data; // eslint-disable-line @typescript-eslint/no-unused-vars
        const n = (v: unknown) => Number(v) || 0;
        return JSON.stringify([
            Object.fromEntries(Object.entries(cabecera).map(([k, v]) => [k, v == null ? '' : String(v)])),
            detalles
                .filter((d) => d.producto_id !== '')
                .map((d) => [
                    d.id ?? null,
                    String(d.producto_id),
                    n(d.cantidad),
                    n(d.precio_unitario),
                    n(d.descuento),
                    d.lote ?? '',
                    d.fecha_vencimiento ?? '',
                    d.precios_nuevos ?? null,
                ]),
            n(montoEfectivo),
            n(montoTransferencia),
        ]);
    }, [data, montoEfectivo, montoTransferencia]);
    if (huellaInicial.current === null) huellaInicial.current = huella;
    const hayCambios = huella !== huellaInicial.current;

    useEffect(() => {
        if (isEditing) return;
        const t = setTimeout(() => {
            try {
                localStorage.setItem(BORRADOR_KEY, JSON.stringify({ data, proveedorValue, proveedorDisplay }));
            } catch {
                /* almacenamiento lleno o bloqueado: el borrador local es opcional */
            }
        }, 800);
        return () => clearTimeout(t);
    }, [data, proveedorValue, proveedorDisplay, isEditing]);

    useEffect(() => {
        if (isEditing) return;
        const guardado = localStorage.getItem(BORRADOR_KEY);
        if (!guardado) return;
        try {
            const parsed = JSON.parse(guardado);
            if (parsed?.data && Array.isArray(parsed.data.detalles) && (parsed.data.detalles.length > 0 || parsed.data.proveedor_id)) {
                setDataState((prev) => ({ ...prev, ...parsed.data }));
                if (parsed.proveedorValue != null) setProveedorValue(parsed.proveedorValue);
                if (parsed.proveedorDisplay) setProveedorDisplay(parsed.proveedorDisplay);
                toast.success('Se recuperó la compra que estabas armando', { id: 'borrador-compra' });
            }
        } catch {
            localStorage.removeItem(BORRADOR_KEY);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const alSalir = (e: BeforeUnloadEvent) => {
            if (enviando || !hayCambios || lineas.length === 0) return;
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', alSalir);
        return () => window.removeEventListener('beforeunload', alSalir);
    }, [enviando, hayCambios, lineas.length]);

    const limpiarBorrador = () => {
        localStorage.removeItem(BORRADOR_KEY);
        setData('detalles', []);
        setMontoEfectivo('');
        setMontoTransferencia('');
        setConfirmarLimpiar(false);
        toast.success('Borrador limpiado');
    };

    // ─── Detalles ────────────────────────────────────────────────────────────
    const updateDetalle = (idx: number, field: keyof DetalleForm, value: any) => {
        setDataState((prev) => {
            const nuevos = [...prev.detalles];
            const fila = { ...nuevos[idx], [field]: value };
            if (field === 'subtotal') {
                // Si se ingresa el subtotal, se despeja el precio unitario: (subtotal + descuento) / cantidad
                const subtotal = Number(value) || 0;
                const cantidad = Number(fila.cantidad) || 0;
                fila.subtotal = subtotal;
                fila.precio_unitario = cantidad > 0 ? (subtotal + (Number(fila.descuento) || 0)) / cantidad : 0;
            } else if (field === 'cantidad' || field === 'precio_unitario' || field === 'descuento') {
                fila.subtotal = (Number(fila.cantidad) || 0) * (Number(fila.precio_unitario) || 0) - (Number(fila.descuento) || 0);
            }
            nuevos[idx] = fila;
            return { ...prev, detalles: nuevos };
        });
    };

    const agregarProducto = (producto: any) => {
        const precioCompra = Number(producto.precio_compra) || 0;
        const precioCosto = Number(producto.precio_costo) || 0;
        const nuevo: DetalleForm = {
            producto_id: producto.id,
            cantidad: 1,
            precio_unitario: precioCompra,
            descuento: 0,
            subtotal: precioCompra,
            lote: '',
            fecha_vencimiento: '',
            precio_costo: precioCosto,
            unidad_medida_id: producto.unidad_medida_id,
            unidad_medida_nombre: producto.unidad_medida_nombre,
            es_fraccionado: producto.es_fraccionado || false,
            conversiones: producto.conversiones || [],
            unidad_venta_id: producto.unidad_medida_id, // en compras siempre la unidad base
            producto: {
                id: producto.id,
                nombre: producto.nombre,
                codigo: producto.codigo,
                codigo_barras: producto.codigo_barras,
                sku: producto.sku || undefined,
                codigosBarra: producto.codigosBarra || [],
                codigos_barras: producto.codigos_barras || [],
                precio_costo: precioCosto,
                es_fraccionado: producto.es_fraccionado || false,
                stock: producto.stock || 0,
                stock_disponible: producto.stock_disponible || 0,
                stock_disponible_calc: producto.stock_disponible_calc || 0,
                stock_total: producto.stock_total || 0,
                stock_total_calc: producto.stock_total_calc || 0,
                stock_reservado: producto.stock_reservado || 0,
                unidad_medida_id: producto.unidad_medida_id,
                unidad_medida_nombre: producto.unidad_medida_nombre,
                es_combo: producto.es_combo || false,
                capacidad: producto.capacidad || null,
                marca: producto.marca || null,
                categoria: producto.categoria || null,
                unidad: producto.unidad || null,
                precios: producto.precios || [],
                proveedores_producto: producto.proveedores_producto || [],
                tipo_precio_id_recomendado: producto.tipo_precio_id_recomendado || undefined,
                tipo_precio_nombre_recomendado: producto.tipo_precio_nombre_recomendado || undefined,
            } as any,
        };
        setDataState((prev) => ({ ...prev, detalles: [nuevo, ...prev.detalles] })); // el último agregado arriba
    };

    // ─── Guardar ─────────────────────────────────────────────────────────────
    const validar = (): boolean => {
        const e: Record<string, string> = {};
        if (!isEditing && !data.proveedor_id) e.proveedor_id = 'Elige el proveedor';
        if (!data.almacen_id) e.almacen_id = 'Elige el almacén';
        if (!data.fecha) e.fecha = 'Indica la fecha';
        setErrores(e);
        if (!puedeGuardar) {
            toast.error(`No tienes permiso para ${isEditing ? 'editar' : 'crear'} compras`);
            return false;
        }
        if (Object.keys(e).length) {
            toast.error(Object.values(e)[0]);
            return false;
        }
        if (lineas.length === 0) {
            toast.error('Agrega al menos un producto');
            return false;
        }
        if (!esCredito && totalDesglose > 0 && !desgloseCuadra) {
            toast.error(`El pago (${dinero(totalDesglose)}) no coincide con el total (${dinero(totalCompra)})`);
            return false;
        }
        return true;
    };

    const alGuardar = () => {
        if (!validar()) return;
        // Aprobar mueve stock y anular lo revierte: se confirma antes
        if (cambiaEstado && (estadoElegido === 'Aprobado' || estadoElegido === 'Anulado')) {
            setConfirmarEstado(estadoElegido);
            return;
        }
        enviar();
    };

    const enviar = () => {
        const detalles = lineas.map((d) => {
            const cantidad = parseInt(String(d.cantidad)); // el backend exige cantidades enteras en compras
            const precio = parseFloat(String(d.precio_unitario));
            const descuento = parseFloat(String(d.descuento || 0));
            return {
                ...(d.id ? { id: d.id } : {}),
                producto_id: parseInt(String(d.producto_id)),
                cantidad,
                precio_unitario: precio,
                descuento,
                subtotal: cantidad * precio - descuento,
                lote: d.lote || '',
                fecha_vencimiento: d.fecha_vencimiento || null,
                precios_venta: preciosVentaParaEnviar(d), // se aplican al aprobar la compra
            };
        });

        const payload = {
            numero: data.numero || undefined,
            fecha: data.fecha,
            numero_factura: data.numero_factura || '',
            subtotal: detalles.reduce((s, d) => s + d.subtotal, 0),
            descuento: parseFloat(String(data.descuento || 0)),
            impuesto: parseFloat(String(data.impuesto || 0)),
            total: parseFloat(String(data.total)),
            observaciones: data.observaciones || '',
            proveedor_id: data.proveedor_id ? parseInt(String(data.proveedor_id)) : null,
            usuario_id: parseInt(String(data.usuario_id)),
            estado_documento_id: parseInt(String(data.estado_documento_id)),
            moneda_id: parseInt(String(data.moneda_id)),
            tipo_pago_id: data.tipo_pago_id ? parseInt(String(data.tipo_pago_id)) : null,
            fecha_vencimiento_credito: esCredito ? data.fecha_vencimiento_credito || null : null,
            almacen_id: data.almacen_id ? parseInt(String(data.almacen_id)) : null,
            pagos: pagosParaEnviar(), // efectivo + transferencia/QR (el backend valida que sumen el total)
            detalles,
        };

        const opciones = {
            preserveScroll: true,
            onStart: () => setEnviando(true),
            onSuccess: (page: any) => {
                localStorage.removeItem(BORRADOR_KEY);
                huellaInicial.current = huella;
                const flash = page?.props?.flash as { success?: string; error?: string } | undefined;
                if (flash?.error) toast.error(flash.error);
                else toast.success(flash?.success ?? (isEditing ? 'Compra actualizada' : 'Compra registrada'));
            },
            onError: (errs: Record<string, string>) => {
                setErrores(errs);
                toast.error(mensajesDeError(errs, isEditing ? 'No se pudo actualizar la compra' : 'No se pudo registrar la compra'), {
                    duration: 6000,
                });
            },
            onFinish: () => {
                setEnviando(false);
                setConfirmarEstado(null);
            },
        };

        if (isEditing && props.compra) router.put(`/compras/${props.compra.id}`, payload as any, opciones);
        else router.post('/compras', payload as any, opciones);
    };

    // Texto del botón principal según lo que va a pasar
    const textoGuardar = !cambiaEstado
        ? 'Guardar cambios'
        : estadoElegido === 'Aprobado'
          ? 'Guardar y aprobar'
          : estadoElegido === 'Anulado'
            ? 'Anular compra'
            : estadoElegido === 'Borrador'
              ? 'Guardar borrador'
              : `Guardar como ${estadoElegido.toLowerCase()}`;
    const IconoGuardar = estadoElegido === 'Aprobado' && cambiaEstado ? PackageCheck : estadoElegido === 'Anulado' && cambiaEstado ? Ban : Save;

    // Teclado: F2 productos · F3 proveedor · F4 pago · F9 guardar
    // (el pago está en la barra de abajo y aparece al agregar productos; antes, F4 va al tipo de pago)
    useAtajosDocumento({
        terceroId: 'proveedor_search',
        cobroId: lineas.length === 0 ? 'tipo_pago_id' : esCredito ? 'fecha_vencimiento_credito' : 'monto_efectivo',
    });
    // Enter en los campos del pago avanza al siguiente y termina en el botón guardar
    const siguienteEnPago: Record<string, string> = {
        descuento_general: esCredito ? 'fecha_vencimiento_credito' : 'monto_efectivo',
        monto_efectivo: 'monto_transferencia',
    };

    const breadcrumbs = [
        { title: 'Compras', href: '/compras' },
        { title: isEditing ? (props.compra?.numero ?? 'Editar') : 'Nueva', href: '#' },
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={titulo} />

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    alGuardar();
                }}
                onKeyDown={(e) => {
                    // Enter en un input no envía el formulario (la tabla usa Enter para agregar productos)
                    const el = e.target as HTMLElement;
                    if (e.key !== 'Enter' || el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON' || el.tagName === 'A') return;
                    e.preventDefault();
                    if (siguienteEnPago[el.id]) enfocarCampo(siguienteEnPago[el.id]);
                    else if (el.id === 'monto_transferencia' || el.id === 'fecha_vencimiento_credito')
                        document.querySelector<HTMLButtonElement>('[data-atajo="guardar"]')?.focus();
                }}
                className="flex min-h-[calc(100svh-4rem)] flex-col gap-3 p-3 md:p-4"
            >
                {/* Al editar: estado actual y acceso a los lotes */}
                {isEditing && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <EstadoCompraChip nombre={estadoGuardado} />
                        <span className="min-w-0 flex-1">{ESTADO_COMPRA_UI[estadoGuardadoUp]?.ayuda ?? 'Edita los datos de la compra'}</span>
                        {estadoGuardadoUp === 'APROBADO' && (
                            <Button asChild variant="outline" size="sm" className="h-7 gap-1.5">
                                <Link href={route('compras.editar-lotes', props.compra?.id)}>
                                    <PackageOpen className="h-3.5 w-3.5" /> Asignar lotes
                                </Link>
                            </Button>
                        )}
                    </div>
                )}

                {!puedeGuardar && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        No tienes permiso para {isEditing ? 'editar' : 'crear'} compras. Puedes revisar la información, pero no guardar cambios.
                    </div>
                )}
                {soloLectura && (
                    <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                        Esta compra está {estadoGuardado?.toLowerCase()}: sus datos ya no se pueden modificar.
                    </div>
                )}
                {stockIngresado && (
                    <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                            El stock de esta compra ya entró al almacén: puedes editar los datos y el pago, pero no los productos ni las cantidades.
                            Para corregirlos,{' '}
                            <Link href={`/compras/${props.compra?.id}`} className="font-medium text-foreground underline underline-offset-2">
                                anula la compra desde su detalle
                            </Link>{' '}
                            y registra otra.
                        </span>
                    </div>
                )}

                <BentoCard accent="blue" bodyClassName="p-3">
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                        <Field
                            label="Proveedor"
                            htmlFor="proveedor_search"
                            required={!isEditing}
                            error={errores.proveedor_id}
                            className="md:col-span-2"
                        >
                            <InputSearch
                                id="proveedor_search"
                                value={proveedorValue}
                                displayValue={proveedorDisplay}
                                onSearch={proveedorSearch.search}
                                onChange={(value, option) => {
                                    setData('proveedor_id', value ?? '');
                                    setProveedorValue(value);
                                    setProveedorDisplay(option?.label ?? '');
                                }}
                                placeholder="Buscar proveedor por nombre o NIT…"
                                emptyText="No se encontraron proveedores"
                                disabled={soloLectura}
                                isSelected={!!proveedorValue}
                                showCreateButton
                                onCreateClick={(q) => {
                                    setProveedorQuery(q);
                                    setModalProveedor(true);
                                }}
                                createButtonText="Crear proveedor"
                                showCreateIconButton
                                createIconButtonTitle="Crear proveedor"
                                className="w-full"
                            />
                        </Field>
                        <Field label="Fecha" htmlFor="fecha" required error={errores.fecha}>
                            <input
                                id="fecha"
                                type="date"
                                max={hoyLocal()}
                                disabled={soloLectura}
                                value={data.fecha}
                                onChange={(e) => setData('fecha', e.target.value)}
                                className={inputDenso}
                            />
                        </Field>
                        <Field
                            label="Almacén"
                            htmlFor="almacen_id"
                            required
                            error={errores.almacen_id}
                            hint={almacenSel && !almacenSel.activo ? 'Almacén inactivo' : undefined}
                        >
                            <select
                                id="almacen_id"
                                disabled={soloLectura || stockIngresado}
                                value={data.almacen_id}
                                onChange={(e) => setData('almacen_id', e.target.value)}
                                className={inputDenso}
                            >
                                <option value="">Elegir almacén</option>
                                {props.almacenes?.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.nombre}
                                        {!a.activo ? ' (inactivo)' : ''}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Estado" htmlFor="estado_documento_id" required error={errores.estado_documento_id}>
                            <select
                                id="estado_documento_id"
                                disabled={!puedeCambiarEstado}
                                value={data.estado_documento_id}
                                onChange={(e) => setData('estado_documento_id', e.target.value)}
                                className={inputDenso}
                            >
                                {estadosPermitidos.map((e) => (
                                    <option key={e.id} value={e.id}>
                                        {e.nombre}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Nº de factura o recibo" htmlFor="numero_factura" error={errores.numero_factura}>
                            <input
                                id="numero_factura"
                                disabled={soloLectura}
                                value={data.numero_factura}
                                onChange={(e) => setData('numero_factura', e.target.value)}
                                placeholder="Del proveedor (opcional)"
                                className={inputDenso}
                            />
                        </Field>
                        <Field label="Tipo de pago" htmlFor="tipo_pago_id" error={errores.tipo_pago_id}>
                            <select
                                id="tipo_pago_id"
                                disabled={soloLectura}
                                value={data.tipo_pago_id}
                                onChange={(e) => cambiarTipoPago(e.target.value)}
                                className={inputDenso}
                            >
                                <option value="">Elegir tipo de pago</option>
                                {props.tipos_pago?.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.nombre}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Observaciones" htmlFor="observaciones" error={errores.observaciones}>
                            <input
                                id="observaciones"
                                maxLength={500}
                                disabled={soloLectura}
                                value={data.observaciones}
                                onChange={(e) => setData('observaciones', e.target.value)}
                                placeholder="Opcional"
                                className={inputDenso}
                            />
                        </Field>
                    </div>
                    {cambiaEstado && estadoElegido === 'Aprobado' && (
                        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <PackageCheck className="h-3.5 w-3.5" />
                            Al guardar, el stock entrará a {almacenSel?.nombre ?? 'el almacén elegido'} y se actualizarán los costos.
                        </p>
                    )}
                </BentoCard>

                <BentoCard accent="violet" bodyClassName="p-0">
                    <div className="p-2">
                        <ProductosTable
                            tipo="compra"
                            almacen_id={Number(data.almacen_id) || undefined}
                            proveedor_id={Number(data.proveedor_id) || null}
                            productos={props.productos.map((p) => ({
                                id: p.id,
                                nombre: p.nombre,
                                codigo: p.codigo ?? undefined,
                                codigo_barras: p.codigo_barras ?? undefined,
                                precio_venta: p.precio_venta as number | undefined,
                                precio_compra: p.precio_compra as number | undefined,
                            }))}
                            detalles={data.detalles}
                            readOnly={soloLectura || stockIngresado}
                            onAddProduct={agregarProducto}
                            onUpdateDetail={(index, field, value) => updateDetalle(index, field as keyof DetalleForm, value)}
                            onRemoveDetail={(index) => setDataState((prev) => ({ ...prev, detalles: prev.detalles.filter((_, i) => i !== index) }))}
                            onTotalsChange={() => {}}
                            errors={errores}
                            showLoteFields
                        />
                    </div>
                </BentoCard>

                {/* Barra de abajo (fija al hacer scroll): resumen, pago y guardar */}
                <div className="sticky bottom-3 z-30 mt-auto">
                    <div className="flex flex-wrap items-end gap-x-4 gap-y-2 rounded-lg border border-t-2 border-t-emerald-500 bg-card/95 px-3 py-2 shadow-lg backdrop-blur">
                        <div className="min-w-0 flex-1 basis-48 self-center text-xs">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                <span>
                                    <span className="font-mono font-semibold tabular-nums">{lineas.length}</span> producto(s)
                                </span>
                                <span>
                                    <span className="font-mono font-semibold tabular-nums">{unidades.toLocaleString('es-BO')}</span> unidades
                                </span>
                            </div>
                            <div className="mt-0.5 truncate text-muted-foreground">
                                {[proveedorDisplay || 'Sin proveedor', tipoPagoSel?.nombre ?? 'Sin tipo de pago', almacenSel?.nombre]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </div>
                            {/* Atajos de teclado */}
                            <div className="mt-1 hidden flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground lg:flex">
                                <span>
                                    <Tecla>F2</Tecla> Productos
                                </span>
                                <span>
                                    <Tecla>F3</Tecla> Proveedor
                                </span>
                                <span>
                                    <Tecla>F4</Tecla> Pago
                                </span>
                                <span>
                                    <Tecla>↑</Tecla> Última cantidad
                                </span>
                                <span>
                                    <Tecla>Ctrl+Supr</Tecla> Quitar línea
                                </span>
                            </div>
                        </div>

                        {/* Pago */}
                        {lineas.length > 0 && (
                            <div className="flex flex-wrap items-end gap-2">
                                <Field label="Descuento" htmlFor="descuento_general" error={errores.descuento} className="w-24">
                                    <input
                                        id="descuento_general"
                                        type="text"
                                        inputMode="decimal"
                                        disabled={soloLectura}
                                        value={data.descuento ? formatearNumero(data.descuento) : ''}
                                        placeholder="0.00"
                                        onChange={(e) => {
                                            const valor = e.target.value.replace(',', '.');
                                            if (valor === '' || /^\d*\.?\d*$/.test(valor))
                                                setData('descuento', valor === '' ? 0 : parseFloat(valor) || 0);
                                        }}
                                        className={inputMonto}
                                    />
                                </Field>
                                {esCredito ? (
                                    <Field
                                        label="Vence el"
                                        htmlFor="fecha_vencimiento_credito"
                                        error={errores.fecha_vencimiento_credito}
                                        className="w-36"
                                    >
                                        <input
                                            id="fecha_vencimiento_credito"
                                            title="Al aprobar se crea la cuenta por pagar. Vacío = 7 días después de la fecha."
                                            type="date"
                                            disabled={soloLectura}
                                            min={String(data.fecha).slice(0, 10)}
                                            value={data.fecha_vencimiento_credito}
                                            onChange={(e) => setData('fecha_vencimiento_credito', e.target.value)}
                                            className={inputDenso}
                                        />
                                    </Field>
                                ) : (
                                    <>
                                        <Field label="Efectivo" htmlFor="monto_efectivo" className="w-28">
                                            <input
                                                id="monto_efectivo"
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                disabled={soloLectura}
                                                value={montoEfectivo}
                                                onChange={(e) => setMontoEfectivo(e.target.value === '' ? '' : parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className={inputMonto}
                                            />
                                        </Field>
                                        <Field label="Transf. / QR" htmlFor="monto_transferencia" className="w-28">
                                            <input
                                                id="monto_transferencia"
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                disabled={soloLectura}
                                                value={montoTransferencia}
                                                onChange={(e) => setMontoTransferencia(e.target.value === '' ? '' : parseFloat(e.target.value) || 0)}
                                                placeholder="0.00"
                                                className={inputMonto}
                                            />
                                        </Field>
                                    </>
                                )}
                            </div>
                        )}

                        {/* Total y estado del pago */}
                        <div className="min-w-[8.5rem] text-right">
                            <div className="text-[11px] text-muted-foreground">
                                {Number(data.descuento) > 0 ? (
                                    <span title="Subtotal − descuento">
                                        {dinero(Number(data.subtotal) || 0)}{' '}
                                        <span className="text-red-600 dark:text-red-400">− {dinero(Number(data.descuento))}</span>
                                    </span>
                                ) : (
                                    'Total a pagar'
                                )}
                            </div>
                            <div className="font-mono text-xl leading-6 font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                                {dinero(totalCompra)}
                            </div>
                            {totalCompra < 0 ? (
                                <div className="flex items-center justify-end gap-1 text-xs text-red-600 dark:text-red-400">
                                    <AlertTriangle className="h-3 w-3" /> Descuento mayor que el subtotal
                                </div>
                            ) : (
                                !esCredito &&
                                totalDesglose > 0 &&
                                (desgloseCuadra ? (
                                    <div className="flex items-center justify-end gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                        <CheckCircle2 className="h-3 w-3" /> Pago completo
                                    </div>
                                ) : (
                                    <div
                                        className="flex items-center justify-end gap-1 text-xs font-semibold text-red-700 dark:text-red-400"
                                        title={`Pagado ${dinero(totalDesglose)} de ${dinero(totalCompra)}`}
                                    >
                                        <AlertTriangle className="h-3 w-3" /> {totalDesglose < totalCompra ? 'Falta' : 'Sobra'}{' '}
                                        {dinero(Math.abs(totalCompra - totalDesglose))}
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Acciones */}
                        <div className="flex items-center gap-2 self-center">
                            {!isEditing && lineas.length > 0 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    title="Limpiar la compra"
                                    aria-label="Limpiar la compra"
                                    onClick={() => setConfirmarLimpiar(true)}
                                >
                                    <Eraser className="h-3.5 w-3.5" />
                                </Button>
                            )}
                            <Button asChild variant="ghost" size="sm" className="h-8">
                                <Link href="/compras">Cancelar</Link>
                            </Button>
                            <Button
                                type="submit"
                                size="sm"
                                className={cn('h-8 gap-1.5', cambiaEstado && estadoElegido === 'Anulado' && 'bg-red-600 text-white hover:bg-red-700')}
                                disabled={enviando || !puedeGuardar || (soloLectura && !cambiaEstado)}
                                data-atajo="guardar"
                                title="Guardar (F9)"
                            >
                                {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <IconoGuardar className="h-3.5 w-3.5" />}
                                {textoGuardar}
                                <Tecla className="border-primary-foreground/30 bg-primary-foreground/15 text-primary-foreground">F9</Tecla>
                            </Button>
                        </div>
                    </div>
                </div>
            </form>

            {/* Confirmar aprobar / anular */}
            <AlertDialog open={confirmarEstado !== null} onOpenChange={(abierto) => !abierto && !enviando && setConfirmarEstado(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{confirmarEstado === 'Aprobado' ? 'Aprobar compra' : 'Anular compra'}</AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-2">
                                <span className="block text-foreground">
                                    {proveedorDisplay || 'Sin proveedor'} · {lineas.length} producto(s) · {dinero(totalCompra)}
                                </span>
                                {confirmarEstado === 'Aprobado' ? (
                                    <span className="block">
                                        Entrarán {unidades.toLocaleString('es-BO')} unidades a {almacenSel?.nombre ?? 'el almacén'}, se actualizarán
                                        los costos
                                        {esCredito ? ' y se creará la cuenta por pagar' : ''}. Después solo podrás anularla para revertirlo.
                                    </span>
                                ) : (
                                    <span className="block">
                                        {estadoGuardadoUp === 'APROBADO' || estadoGuardadoUp === 'FACTURADO'
                                            ? 'Se quitará del almacén el stock que entró con esta compra. Si ya se vendió, no se podrá anular. '
                                            : ''}
                                        No se puede deshacer.
                                    </span>
                                )}
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={enviando}>Volver</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault(); // se cierra al terminar el envío
                                enviar();
                            }}
                            disabled={enviando}
                            className={confirmarEstado === 'Anulado' ? 'bg-red-600 text-white hover:bg-red-700' : undefined}
                        >
                            {enviando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            {confirmarEstado === 'Aprobado' ? 'Aprobar' : 'Anular compra'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Confirmar limpiar borrador */}
            <AlertDialog open={confirmarLimpiar} onOpenChange={setConfirmarLimpiar}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Limpiar la compra</AlertDialogTitle>
                        <AlertDialogDescription>
                            Se quitarán los {lineas.length} producto(s) y el pago cargados. El proveedor y los datos generales se mantienen.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Volver</AlertDialogCancel>
                        <AlertDialogAction onClick={limpiarBorrador}>Limpiar</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <ModalCrearProveedor
                isOpen={modalProveedor}
                onClose={() => setModalProveedor(false)}
                onProveedorCreated={(proveedor: Proveedor) => {
                    setData('proveedor_id', proveedor.id);
                    setProveedorValue(proveedor.id);
                    setProveedorDisplay(proveedor.nombre);
                    setProveedorQuery('');
                    toast.success(`Proveedor ${proveedor.nombre} creado y elegido`);
                }}
                searchQuery={proveedorQuery}
            />
        </AppLayout>
    );
}
