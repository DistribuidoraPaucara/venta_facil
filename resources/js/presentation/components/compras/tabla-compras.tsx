/**
 * Tabla del listado de compras (va dentro de una BentoCard en pages/compras/index).
 * Estilo Enterprise Minimal + Bento + Data-Dense: encabezados neutros ordenables, filas compactas, estado con chip
 * (color + icono + texto) y el total en esmeralda como en el resto de compras.
 */
import { useAuth } from '@/application/hooks/use-auth';
import { ComprasService } from '@/infrastructure/services/compras.service';
import { cn } from '@/lib/utils';
import { Button } from '@/presentation/components/ui/button';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Link } from '@inertiajs/react';
import { AlertTriangle, Ban, ChevronDown, ChevronsUpDown, ChevronUp, Copy, Eye, Loader2, MoreHorizontal, PackageOpen, Pencil, Plus, Printer } from 'lucide-react';
import { duplicarCompra } from './duplicar-compra';
import { EstadoCompraChip } from './estado-compra';
import { useState, useRef, useEffect, useLayoutEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import AnularCompraModal from './AnularCompraModal';

// Importar tipos del domain
import type { Compra } from '@/domain/entities/compras';

// Instanciar el service
const comprasService = new ComprasService();

interface Props {
    compras?: Compra[];
    sortBy?: string;
    sortDir?: string;
    className?: string;
}

interface AccionesDropdownProps {
    compra: Compra;
    can: (permission: string) => boolean;
    onPrimir: () => void;
    onAnular: () => void;
    isAnulando: boolean;
}

const itemMenu = 'flex h-8 w-full items-center gap-2 rounded-sm px-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50';

/**
 * El menú se dibuja en un portal (document.body) con posición fija junto al botón: dentro de la tabla lo
 * recortaba el contenedor con overflow (se veía "detrás", sobre todo en las últimas filas). Si no entra
 * hacia abajo se abre hacia arriba.
 */
function AccionesCompraDropdown({ compra, can, onPrimir, onAnular, isAnulando }: AccionesDropdownProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [duplicando, setDuplicando] = useState(false);
    const botonRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

    // Posición fija: bajo el botón y alineado a su borde derecho; arriba si no hay lugar abajo
    useLayoutEffect(() => {
        if (!isOpen) {
            setPos(null);
            return;
        }
        const boton = botonRef.current?.getBoundingClientRect();
        const panel = panelRef.current;
        if (!boton || !panel) return;

        const alto = panel.offsetHeight;
        const ancho = panel.offsetWidth;
        const margen = 8;
        const cabeAbajo = boton.bottom + 4 + alto <= window.innerHeight - margen;
        setPos({
            top: cabeAbajo ? boton.bottom + 4 : Math.max(margen, boton.top - 4 - alto),
            left: Math.min(Math.max(margen, boton.right - ancho), window.innerWidth - ancho - margen),
        });
    }, [isOpen]);

    // Cerrar: clic afuera, Escape, scroll de la página o de la tabla, cambio de tamaño de la ventana
    useEffect(() => {
        if (!isOpen) return;
        const cerrar = () => setIsOpen(false);
        const alClicFuera = (event: MouseEvent) => {
            const objetivo = event.target as Node;
            if (!panelRef.current?.contains(objetivo) && !botonRef.current?.contains(objetivo)) cerrar();
        };
        const alTeclear = (event: KeyboardEvent) => event.key === 'Escape' && cerrar();

        document.addEventListener('mousedown', alClicFuera);
        document.addEventListener('keydown', alTeclear);
        window.addEventListener('scroll', cerrar, true);
        window.addEventListener('resize', cerrar);
        return () => {
            document.removeEventListener('mousedown', alClicFuera);
            document.removeEventListener('keydown', alTeclear);
            window.removeEventListener('scroll', cerrar, true);
            window.removeEventListener('resize', cerrar);
        };
    }, [isOpen]);

    return (
        <div className="relative inline-block text-left">
            <button
                ref={botonRef}
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
                    isOpen && 'bg-accent text-accent-foreground',
                )}
                title="Más acciones"
                aria-label={`Acciones de la compra #${compra.id}`}
                aria-haspopup="menu"
                aria-expanded={isOpen}
            >
                {duplicando ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
            </button>

            {isOpen &&
                createPortal(
                    <div
                        ref={panelRef}
                        role="menu"
                        // Se mide primero invisible (pos null) y luego se ubica: evita un parpadeo en la esquina
                        style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
                        className="fixed z-[100] w-52 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
                    >
                        {can('compras.show') && (
                            <Link href={`/compras/${compra.id}`} onClick={() => setIsOpen(false)} className={itemMenu}>
                                <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                                Ver detalle
                            </Link>
                        )}

                        {can('compras.show') && (
                            <button
                                type="button"
                                onClick={() => {
                                    onPrimir();
                                    setIsOpen(false);
                                }}
                                className={itemMenu}
                            >
                                <Printer className="h-3.5 w-3.5 text-muted-foreground" />
                                Imprimir / Exportar
                            </button>
                        )}

                        {can('compras.update') && (
                            <Link href={`/compras/${compra.id}/edit`} onClick={() => setIsOpen(false)} className={itemMenu}>
                                <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                                Editar
                            </Link>
                        )}

                        {/* Duplicar: crea una compra nueva en borrador con los mismos productos */}
                        {can('compras.store') && (
                            <button
                                type="button"
                                onClick={() => {
                                    setIsOpen(false);
                                    setDuplicando(true);
                                    duplicarCompra(compra.id, () => setDuplicando(false));
                                }}
                                disabled={duplicando}
                                title="Crear una compra nueva en borrador con los mismos productos, cantidades y precios"
                                className={itemMenu}
                            >
                                <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                                {duplicando ? 'Duplicando…' : 'Duplicar en borrador'}
                            </button>
                        )}

                        {/* Anular: solo aprobadas (revierte stock y cuenta por pagar) */}
                        {can('compras.update') && compra.estado_documento?.codigo === 'APROBADO' && (
                            <>
                                <div className="-mx-1 my-1 h-px bg-border" />
                                <button
                                    type="button"
                                    onClick={() => {
                                        onAnular();
                                        setIsOpen(false);
                                    }}
                                    disabled={isAnulando}
                                    className={cn(itemMenu, 'text-red-600 hover:bg-red-500/10 hover:text-red-600 dark:text-red-400 dark:hover:text-red-400')}
                                >
                                    <Ban className="h-3.5 w-3.5" />
                                    Anular
                                </button>
                            </>
                        )}
                    </div>,
                    document.body,
                )}
        </div>
    );
}

/** 'AAAA-MM-DD' en hora local (new Date() lo toma como UTC y en Bolivia mostraba el día anterior). */
const fechaLocal = (valor: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
    return m && valor.length <= 10 ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(valor);
};

const numero = (valor: number | string) => Number(valor).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const thBase = 'h-8 px-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap';
const td = 'px-3 py-1.5 align-top whitespace-nowrap';
const vacio = <span className="text-muted-foreground">—</span>;

export default function TablaCompras({ compras, sortBy = 'created_at', sortDir = 'desc', className = '' }: Props) {
    const { can } = useAuth();
    const [anularModal, setAnularModal] = useState<{ isOpen: boolean; compra?: Compra }>({ isOpen: false });
    const [isAnulando, setIsAnulando] = useState(false);
    const [outputModal, setOutputModal] = useState<{ isOpen: boolean; compra?: Compra }>({ isOpen: false });

    // Valor por defecto para evitar errores de undefined
    const comprasSeguras = compras || [];

    // El orden por defecto (fecha de registro) se muestra en la columna Fecha
    const esOrdenActivo = (field: string) => sortBy === field || (field === 'fecha' && sortBy === 'created_at');

    const handleSort = (field: string) => {
        const newSortDir = esOrdenActivo(field) && sortDir === 'desc' ? 'asc' : 'desc';

        const currentParams = new URLSearchParams(window.location.search);
        currentParams.set('sort_by', field);
        currentParams.set('sort_dir', newSortDir);

        comprasService.search(Object.fromEntries(currentParams.entries()));
    };

    const openAnularModal = (compra: Compra) => {
        setAnularModal({ isOpen: true, compra });
    };

    const closeAnularModal = () => {
        setAnularModal({ isOpen: false });
    };

    const handleAnularCompra = async (motivo?: string) => {
        if (!anularModal.compra) return;

        setIsAnulando(true);
        try {
            const response = await fetch(`/compras/${anularModal.compra.id}/anular`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '',
                },
                body: JSON.stringify({ motivo }),
            });

            const data = await response.json();

            if (!response.ok) {
                toast.error(data.message || 'Error al anular la compra');
                return;
            }

            toast.success('Compra anulada exitosamente');
            closeAnularModal();

            // Recargar la página
            setTimeout(() => window.location.reload(), 1000);
        } catch (error) {
            console.error('Error al anular compra:', error);
            toast.error('Error al anular la compra');
        } finally {
            setIsAnulando(false);
        }
    };

    // Columna ordenable: ↕ tenue; la activa, flecha según la dirección
    const SortableHeader = ({ field, align = 'left', className: extra, children }: { field: string; align?: 'left' | 'right' | 'center'; className?: string; children: ReactNode }) => {
        const activo = esOrdenActivo(field);
        const Icono = !activo ? ChevronsUpDown : sortDir === 'asc' ? ChevronUp : ChevronDown;
        return (
            <th
                className={cn(thBase, 'p-0', extra)}
                aria-sort={activo ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
            >
                <button
                    type="button"
                    onClick={() => handleSort(field)}
                    title="Clic para ordenar (otro clic invierte el orden)"
                    className={cn(
                        'flex h-8 w-full items-center gap-1 px-3 uppercase transition-colors hover:text-foreground',
                        align === 'right' && 'justify-end',
                        align === 'center' && 'justify-center',
                        activo && 'text-foreground',
                    )}
                >
                    {children}
                    <Icono className={cn('h-3 w-3', !activo && 'opacity-40')} />
                </button>
            </th>
        );
    };

    if (comprasSeguras.length === 0) {
        return (
            <div className={cn('px-6 py-12 text-center', className)}>
                <PackageOpen className="mx-auto h-7 w-7 text-muted-foreground" />
                <h3 className="mt-2 text-sm font-medium">Sin compras</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">No se encontraron compras con los filtros aplicados.</p>
                {can('compras.create') && (
                    <Button asChild size="sm" className="mt-4 h-8 gap-1.5">
                        <Link href="/compras/create">
                            <Plus className="h-3.5 w-3.5" /> Nueva compra
                        </Link>
                    </Button>
                )}
            </div>
        );
    }

    return (
        <div className={className}>
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="border-b">
                        <tr>
                            {/* Los campos deben coincidir con los sort_by que acepta CompraController::index */}
                            <SortableHeader field="id">Folio</SortableHeader>
                            <SortableHeader field="estado">Estado</SortableHeader>
                            <SortableHeader field="proveedor">Proveedor</SortableHeader>
                            <SortableHeader field="almacen">Almacén</SortableHeader>
                            <SortableHeader field="productos" align="right">Productos</SortableHeader>
                            <SortableHeader field="pago">Pago</SortableHeader>
                            <SortableHeader field="total" align="right" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                                Total
                            </SortableHeader>
                            <SortableHeader field="fecha">Fecha</SortableHeader>
                            <SortableHeader field="usuario">Creador</SortableHeader>
                            <th className={cn(thBase, 'w-10')}>
                                <span className="sr-only">Acciones</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {comprasSeguras.map((compra) => {
                            const simbolo = compra.moneda?.simbolo || '';
                            const sinPrecio = compra.detalles_sin_precio_count ?? 0;
                            return (
                                <tr key={compra.id} className="transition-colors hover:bg-muted/40">
                                    <td className={td}>
                                        <Link href={`/compras/${compra.id}`} className="font-mono text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">
                                            #{compra.id}
                                        </Link>
                                        <div className="font-mono text-[11px] text-muted-foreground">{compra.numero}</div>
                                        {compra.numero_factura && <div className="text-[11px] text-muted-foreground">Fact. {compra.numero_factura}</div>}
                                    </td>
                                    <td className={td}>
                                        <EstadoCompraChip codigo={compra.estado_documento?.codigo} nombre={compra.estado_documento?.nombre ?? 'Sin estado'} />
                                    </td>
                                    <td className={cn(td, 'max-w-56 truncate')}>
                                        {compra.proveedor?.nombre ? (
                                            <span className="font-medium" title={compra.proveedor.nombre}>
                                                {compra.proveedor.nombre}
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                                                <AlertTriangle className="h-3 w-3" /> Sin proveedor
                                            </span>
                                        )}
                                    </td>
                                    <td className={cn(td, 'text-muted-foreground')}>{compra.almacen?.nombre ?? vacio}</td>
                                    <td className={cn(td, 'text-right font-mono tabular-nums')}>
                                        {compra.detalles_count ?? 0}
                                        {/* Aviso en borradores: precios por completar antes de aprobar */}
                                        {sinPrecio > 0 && <div className="font-sans text-[11px] font-medium text-amber-700 dark:text-amber-400">{sinPrecio} sin precio</div>}
                                    </td>
                                    <td className={td}>
                                        {compra.tipo_pago?.nombre ? (
                                            <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px]">{compra.tipo_pago.nombre}</span>
                                        ) : (
                                            vacio
                                        )}
                                    </td>
                                    <td className={cn(td, 'bg-emerald-500/5 text-right font-mono tabular-nums')}>
                                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                            {simbolo} {numero(compra.total)}
                                        </div>
                                        {compra.descuento > 0 && (
                                            <div className="text-[11px] text-muted-foreground">
                                                desc. {simbolo} {numero(compra.descuento)}
                                            </div>
                                        )}
                                    </td>
                                    {/* Fecha de compra (la que usa el filtro desde/hasta) y, debajo, cuándo se registró */}
                                    <td className={td}>
                                        <div className="tabular-nums">
                                            {compra.fecha ? fechaLocal(compra.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                                        </div>
                                        {compra.created_at && (
                                            <div className="text-[11px] tabular-nums text-muted-foreground" title="Fecha de registro">
                                                reg. {new Date(compra.created_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                        )}
                                    </td>
                                    <td className={cn(td, 'text-xs text-muted-foreground')}>{compra.usuario?.name ?? '—'}</td>
                                    <td className="px-2 py-1 text-right align-top">
                                        <AccionesCompraDropdown
                                            compra={compra}
                                            can={can}
                                            onPrimir={() => setOutputModal({ isOpen: true, compra })}
                                            onAnular={() => openAnularModal(compra)}
                                            isAnulando={isAnulando}
                                        />
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Modal de anulación */}
            <AnularCompraModal
                isOpen={anularModal.isOpen}
                onClose={closeAnularModal}
                compraNumero={anularModal.compra?.numero || ''}
                onConfirm={handleAnularCompra}
                isLoading={isAnulando}
            />

            {/* Modal de exportación/impresión */}
            <OutputSelectionModal
                isOpen={outputModal.isOpen}
                onClose={() => setOutputModal({ isOpen: false })}
                documentoId={outputModal.compra?.id || ''}
                tipoDocumento="compra"
                documentoInfo={{
                    numero: outputModal.compra?.numero,
                    fecha: outputModal.compra?.fecha ? fechaLocal(outputModal.compra.fecha).toLocaleDateString('es-ES') : undefined,
                    monto: outputModal.compra?.total,
                }}
            />
        </div>
    );
}
