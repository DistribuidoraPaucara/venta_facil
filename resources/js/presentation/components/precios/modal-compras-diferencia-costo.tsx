/**
 * Componente: Modal para actualizar cascada de precios por diferencia de costo
 *
 * Responsabilidad:
 * - Cargar precios del producto desde el backend
 * - Mostrar precio actual vs nuevo precio de compra
 * - Calcular y mostrar cascada de precios propuestos
 * - Permitir ajuste manual de precios/márgenes
 * - Guardar cambios
 */

import { formatCurrency } from '@/lib/compras.utils';
import { cn } from '@/lib/utils';
import { Field } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, ExternalLink, Loader2, PackageOpen, Save, Tags } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useCascadaPreciosCompra } from '@/domain/hooks/useCascadaPreciosCompra';
import { preciosService } from '@/application/services/precios.service';
import type { PrecioProductoDTO } from '@/domain/entities/precios';

interface ModalComprasDiferenciaCostoProps {
    isOpen: boolean;
    onClose: () => void;
    producto: {
        id: number;
        nombre: string;
        sku?: string;
        precios?: PrecioProductoDTO[];
    } | null;
    precioActual: number | null;
    precioCostoNuevo: number | null;
    onActualizarPrecios?: (precios: Array<{
        precio_id: number;
        precio_nuevo: number;
        porcentaje_ganancia: number;
        motivo: string;
    }>) => Promise<void>;
    onSuccess?: () => void;
}

export const ModalComprasDiferenciaCostoComponent: React.FC<ModalComprasDiferenciaCostoProps> = ({
    isOpen,
    onClose,
    producto,
    precioActual,
    precioCostoNuevo,
    onActualizarPrecios,
    onSuccess,
}) => {
    const [guardando, setGuardando] = useState(false);
    const [cargandoPreciosApi, setCargandoPreciosApi] = useState(false);
    const [motivoActualizacion, setMotivoActualizacion] = useState('Cambio de costo en compra');
    const [inputsEditando, setInputsEditando] = useState<Record<number, { precio?: string; ganancia?: string }>>({});
    const [preciosCompletos, setPreciosCompletos] = useState<PrecioProductoDTO[] | null>(null);

    // ✅ CARGAR precios del backend cuando el modal se abre
    useEffect(() => {
        if (!isOpen || !producto?.id) {
            setPreciosCompletos(null);
            return;
        }

        const cargarPreciosDelProducto = async () => {
            setCargandoPreciosApi(true);
            try {
                // Obtener precios del producto desde el backend
                const precios = await preciosService.obtenerPreciosProducto(producto.id);
                setPreciosCompletos(precios || null);
            } catch (error) {
                // Producto nuevo sin precios aún (o error de carga): se muestra el aviso de "sin precios"
                void error;
                setPreciosCompletos(null);
            } finally {
                setCargandoPreciosApi(false);
            }
        };

        cargarPreciosDelProducto();
    }, [isOpen, producto?.id]);

    // ✅ USAR HOOK PERSONALIZADO para cascada de precios
    const {
        preciosPropuestos,
        error: errorCascada,
        calcularCascada,
        inicializarConPreciosActuales, // ✅ Nueva función para no auto-calcular
        actualizarPrecioPropuesto,
        actualizarGananciaPropuesta,
        validarCambios,
        limpiar: limpiarCascada,
    } = useCascadaPreciosCompra(
        preciosCompletos,
        precioActual,
        precioCostoNuevo
    );

    // Al abrir otro producto (o cerrar), descartar la propuesta y el error del anterior:
    // si no, un producto sin precios mostraría (y podría guardar) los precios del producto abierto antes
    useEffect(() => {
        limpiarCascada();
    }, [isOpen, producto?.id, limpiarCascada]);

    // Proponer precios a partir del precio unitario de la compra (nuevo costo).
    // Si no hay nuevo costo, mostrar los precios registrados sin cambios.
    useEffect(() => {
        if (isOpen && preciosCompletos && preciosCompletos.length > 0) {
            if (precioCostoNuevo && precioCostoNuevo > 0) {
                calcularCascada();
            } else {
                inicializarConPreciosActuales();
            }
        }
    }, [isOpen, preciosCompletos, precioCostoNuevo, calcularCascada, inicializarConPreciosActuales]);

    // Handler: Cambio de precio propuesto
    const handleCambioPrecioPropuesto = (index: number, nuevoValor: number) => {
        actualizarPrecioPropuesto(index, nuevoValor);
    };

    // Handler: Cambio de ganancia propuesta
    const handleCambioGananciaPropuesta = (index: number, nuevoValor: number) => {
        actualizarGananciaPropuesta(index, nuevoValor);
    };

    // Handler para navegar entre inputs con Enter
    const handleKeyDownPrecio = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            // Aplicar el cambio
            const valor = e.currentTarget.value ? Number(e.currentTarget.value) : 0;
            handleCambioPrecioPropuesto(index, valor);
            setInputsEditando(prev => ({
                ...prev,
                [index]: { ...prev[index], precio: undefined }
            }));

            // Enfocar el input de ganancia de la misma fila
            const fila = e.currentTarget.closest('tr[data-precio-card]');
            const gananciaInput = fila?.querySelector('input[data-ganancia-input]') as HTMLInputElement | null;
            if (gananciaInput) {
                setTimeout(() => gananciaInput.focus(), 0);
            }
        }
    };

    const handleKeyDownGanancia = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            // Aplicar el cambio
            const valor = e.currentTarget.value ? Number(e.currentTarget.value) : 0;
            handleCambioGananciaPropuesta(index, valor);
            setInputsEditando(prev => ({
                ...prev,
                [index]: { ...prev[index], ganancia: undefined }
            }));

            // Enfocar el siguiente input de precio (del siguiente tipo de precio)
            // Obtener todos los inputs de precio en orden
            const allPrecioInputs = document.querySelectorAll('input[data-precio-input]') as NodeListOf<HTMLInputElement>;

            // Encontrar cuál es el input de precio en la fila actual
            const cardActual = e.currentTarget.closest('tr[data-precio-card]');
            const precioInputActual = cardActual?.querySelector('input[data-precio-input]');

            // Encontrar el índice del input actual
            const currentIndex = Array.from(allPrecioInputs).indexOf(precioInputActual as HTMLInputElement);

            // Enfocar el siguiente input de precio
            if (currentIndex !== -1 && currentIndex < allPrecioInputs.length - 1) {
                setTimeout(() => allPrecioInputs[currentIndex + 1].focus(), 0);
            }
        }
    };

    // Handler: Guardar cambios de precios
    const handleGuardarPrecios = async () => {
        if (!onActualizarPrecios) {
            toast.error('No se pueden guardar precios desde aquí');
            return;
        }

        // Validar cambios
        const validacion = validarCambios();
        if (!validacion.esValido) {
            toast.error(validacion.mensaje);
            return;
        }

        // Validar motivo
        if (!motivoActualizacion.trim()) {
            toast.error('Escribe el motivo de la actualización');
            return;
        }

        // Preparar datos
        const preciosCambiados = validacion.preciosCambiados.map(p => ({
            precio_id: p.id,
            precio_nuevo: p.precio_propuesto,
            porcentaje_ganancia: p.porcentaje_ganancia_propuesto,
            motivo: motivoActualizacion.trim(),
        }));

        setGuardando(true);
        try {
            await onActualizarPrecios(preciosCambiados);
            toast.success(`${preciosCambiados.length} precio(s) actualizado(s)`);
            if (onSuccess) onSuccess();
            onClose();
        } catch (error) {
            const mensaje = error instanceof Error ? error.message : 'Error desconocido al guardar precios';
            toast.error(`No se pudieron guardar los precios: ${mensaje}`);
        } finally {
            setGuardando(false);
        }
    };

    const abierto = isOpen && !!producto;
    const hayNuevoCosto = !!precioCostoNuevo && Math.abs(precioCostoNuevo - (precioActual || 0)) > 0.0001;
    const cambiados = preciosPropuestos.filter((p) => Math.abs(p.precio_propuesto - p.precio_actual) > 0.01).length;

    return (
        <Dialog open={abierto} onOpenChange={(v) => !v && !guardando && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Tags className="h-4 w-4 text-muted-foreground" /> Actualizar precios de venta
                    </DialogTitle>
                    <DialogDescription asChild>
                        <div className="space-y-1">
                            <span className="block text-foreground">
                                {producto?.nombre}
                                {producto?.sku && <span className="ml-2 font-mono text-xs text-muted-foreground">{producto.sku}</span>}
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
                                Costo actual {formatCurrency(precioActual || 0)}
                                {hayNuevoCosto && (
                                    <>
                                        <ArrowRight className="h-3 w-3" />
                                        <span className="font-semibold text-foreground">nuevo {formatCurrency(precioCostoNuevo || 0)}</span>
                                    </>
                                )}
                            </span>
                        </div>
                    </DialogDescription>
                </DialogHeader>

                {errorCascada ? (
                    <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                            No se pudieron calcular los precios propuestos: {errorCascada.mensaje}
                        </span>
                    </div>
                ) : !cargandoPreciosApi && (!preciosCompletos || preciosCompletos.length === 0) ? (
                    <div className="flex flex-col items-center justify-center rounded-md border border-dashed py-8 text-center">
                        <PackageOpen className="h-8 w-8 text-muted-foreground/60" />
                        <p className="mt-1.5 text-sm font-medium">Este producto no tiene precios registrados</p>
                        <a
                            href={`/productos/${producto?.id}/edit`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                        >
                            Agregarlos en la edición del producto <ExternalLink className="h-3 w-3" />
                        </a>
                    </div>
                ) : cargandoPreciosApi || preciosPropuestos.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {cargandoPreciosApi ? 'Cargando precios del producto…' : 'Calculando precios propuestos…'}
                    </div>
                ) : (
                    <div className="space-y-3">
                        <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/40">
                                    <tr>
                                        <th className="h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap text-left">Tipo de precio</th>
                                        <th className="h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap text-right">Precio actual</th>
                                        <th className="h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap text-right">Ganancia actual</th>
                                        <th className="h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap text-right">Precio propuesto</th>
                                        <th className="h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap text-right">Ganancia %</th>
                                        <th className="h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap text-right">Diferencia</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {/* Se conserva el índice original del hook: ordenar no debe cambiar a qué precio se aplica cada edición */}
                                    {preciosPropuestos
                                        .map((precio, index) => ({ precio, index }))
                                        .sort((a, b) => a.precio.tipo_precio_id - b.precio.tipo_precio_id)
                                        .map(({ precio, index }) => {
                                            const diferencia = precio.precio_propuesto - precio.precio_actual;
                                            const cambio = Math.abs(diferencia) > 0.01;
                                            return (
                                                <tr key={precio.id} data-precio-card className={cn('hover:bg-muted/40', cambio && 'bg-muted/30')}>
                                                    <td className="px-3 py-1.5">
                                                        <div className="flex items-center gap-2">
                                                            <span
                                                                className="h-2 w-2 shrink-0 rounded-full"
                                                                style={{ backgroundColor: precio.tipo_color || 'var(--muted-foreground)' }}
                                                                aria-hidden
                                                            />
                                                            <span className="font-medium">{precio.tipo_nombre}</span>
                                                            <span className="font-mono text-[11px] text-muted-foreground">{precio.tipo_codigo}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatCurrency(precio.precio_actual)}</td>
                                                    <td className="px-3 py-1.5 text-right font-mono text-muted-foreground tabular-nums">
                                                        {precio.porcentaje_ganancia_actual.toFixed(1)}%
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right">
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            min="0"
                                                            data-precio-input
                                                            aria-label={`Precio propuesto ${precio.tipo_nombre}`}
                                                            value={inputsEditando[index]?.precio !== undefined ? inputsEditando[index].precio : precio.precio_propuesto.toFixed(2)}
                                                            onChange={(e) => setInputsEditando((prev) => ({ ...prev, [index]: { ...prev[index], precio: e.target.value } }))}
                                                            onKeyDown={(e) => handleKeyDownPrecio(e, index)}
                                                            onBlur={(e) => {
                                                                handleCambioPrecioPropuesto(index, e.target.value ? Number(e.target.value) : 0);
                                                                setInputsEditando((prev) => ({ ...prev, [index]: { ...prev[index], precio: undefined } }));
                                                            }}
                                                            className={cn('h-8 rounded-md border border-input bg-transparent px-2 text-right font-mono text-sm tabular-nums shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none w-28 font-semibold', cambio && 'border-foreground/40')}
                                                        />
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right">
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            data-ganancia-input
                                                            aria-label={`Ganancia ${precio.tipo_nombre}`}
                                                            value={inputsEditando[index]?.ganancia !== undefined ? inputsEditando[index].ganancia : precio.porcentaje_ganancia_propuesto.toFixed(2)}
                                                            onChange={(e) => setInputsEditando((prev) => ({ ...prev, [index]: { ...prev[index], ganancia: e.target.value } }))}
                                                            onKeyDown={(e) => handleKeyDownGanancia(e, index)}
                                                            onBlur={(e) => {
                                                                handleCambioGananciaPropuesta(index, e.target.value ? Number(e.target.value) : 0);
                                                                setInputsEditando((prev) => ({ ...prev, [index]: { ...prev[index], ganancia: undefined } }));
                                                            }}
                                                            className="h-8 rounded-md border border-input bg-transparent px-2 text-right font-mono text-sm tabular-nums shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none w-20"
                                                        />
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
                                                        {cambio ? (
                                                            <span
                                                                className={cn(
                                                                    'inline-flex items-center gap-0.5',
                                                                    diferencia > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
                                                                )}
                                                            >
                                                                {diferencia > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                                                                {formatCurrency(Math.abs(diferencia))}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground/60">—</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                </tbody>
                            </table>
                        </div>
                        <p className="text-xs text-muted-foreground">Enter pasa al siguiente campo. Se guardan solo los precios que cambian.</p>

                        <Field label="Motivo de la actualización" htmlFor="motivo_precios" required>
                            <input
                                id="motivo_precios"
                                value={motivoActualizacion}
                                onChange={(e) => setMotivoActualizacion(e.target.value)}
                                placeholder="Ej.: cambio de costo en compra"
                                className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                            />
                        </Field>
                    </div>
                )}

                <DialogFooter className="border-t pt-3">
                    <Button type="button" variant="ghost" size="sm" className="h-8" onClick={onClose} disabled={guardando}>
                        Cerrar
                    </Button>
                    {!errorCascada && preciosPropuestos.length > 0 && onActualizarPrecios && (
                        <Button type="button" size="sm" className="h-8 gap-1.5" onClick={handleGuardarPrecios} disabled={guardando || cambiados === 0}>
                            {guardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            {cambiados > 0 ? `Guardar ${cambiados} precio(s)` : 'Sin cambios'}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
