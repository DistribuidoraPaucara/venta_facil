import { useAuth } from '@/application/hooks/use-auth';
import { ComprasService } from '@/infrastructure/services/compras.service';
import { formatCurrency } from '@/lib/utils';
import { OutputSelectionModal } from '@/presentation/components/impresion/OutputSelectionModal';
import { Link } from '@inertiajs/react';
import { AlertCircle, ChevronDown, ChevronsUpDown, ChevronUp, Copy, Edit, Eye, MoreVertical, Printer, Trash2 } from 'lucide-react';
import { duplicarCompra } from './duplicar-compra';
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-toastify';
import AnularCompraModal from './AnularCompraModal';

// Importar tipos del domain
import type { Compra, EstadoDocumento } from '@/domain/entities/compras';

// Instanciar el service
const comprasService = new ComprasService();

interface Props {
    compras?: Compra[];
    sortBy?: string;
    sortDir?: string;
    className?: string;
}

// ✅ NUEVO (2026-09-09): Componente de dropdown de acciones
interface AccionesDropdownProps {
    compra: Compra;
    can: (permission: string) => boolean;
    onPrimir: () => void;
    onAnular: () => void;
    isAnulando: boolean;
}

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
                onClick={() => setIsOpen(!isOpen)}
                className={`inline-flex items-center rounded p-2 text-gray-600 transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 ${
                    isOpen ? 'bg-gray-100 dark:bg-gray-900' : ''
                }`}
                title="Más acciones"
                aria-haspopup="menu"
                aria-expanded={isOpen}
            >
                <MoreVertical className="h-5 w-5" />
            </button>

            {isOpen && createPortal(
                <div
                    ref={panelRef}
                    role="menu"
                    // Se mide primero invisible (pos null) y luego se ubica: evita un parpadeo en la esquina
                    style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
                    className="fixed z-[100] w-52 rounded-lg border border-gray-200 bg-white shadow-xl ring-1 ring-black/5 dark:border-gray-800 dark:bg-gray-900 dark:ring-white/10"
                >
                    <div className="py-1">
                        {/* Ver Detalle */}
                        {can('compras.show') && (
                            <Link
                                href={`/compras/${compra.id}`}
                                onClick={() => setIsOpen(false)}
                                className="flex items-center gap-3 px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800"
                            >
                                <Eye className="h-4 w-4" />
                                Ver detalle
                            </Link>
                        )}

                        {/* Imprimir */}
                        {can('compras.show') && (
                            <button
                                onClick={() => {
                                    onPrimir();
                                    setIsOpen(false);
                                }}
                                className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800"
                            >
                                <Printer className="h-4 w-4" />
                                Imprimir
                            </button>
                        )}

                        {/* Editar */}
                        {can('compras.update') && (
                            <Link
                                href={`/compras/${compra.id}/edit`}
                                onClick={() => setIsOpen(false)}
                                className="flex items-center gap-3 px-4 py-2 text-sm text-amber-600 transition-colors hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-900/20"
                            >
                                <Edit className="h-4 w-4" />
                                Editar
                            </Link>
                        )}

                        {/* Duplicar: crea una compra nueva en borrador con los mismos productos */}
                        {can('compras.store') && (
                            <button
                                onClick={() => {
                                    setIsOpen(false);
                                    setDuplicando(true);
                                    duplicarCompra(compra.id, () => setDuplicando(false));
                                }}
                                disabled={duplicando}
                                title="Crear una compra nueva en borrador con los mismos productos, cantidades y precios"
                                className="w-full flex items-center gap-3 px-4 py-2 text-sm text-blue-600 transition-colors hover:bg-blue-50 disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-900/20"
                            >
                                <Copy className="h-4 w-4" />
                                {duplicando ? 'Duplicando…' : 'Duplicar en borrador'}
                            </button>
                        )}

                        {/* Anular */}
                        {can('compras.update') && compra.estado_documento?.codigo === 'APROBADO' && (
                            <button
                                onClick={() => {
                                    onAnular();
                                    setIsOpen(false);
                                }}
                                disabled={isAnulando}
                                className="w-full flex items-center gap-3 px-4 py-2 text-sm text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-900/20"
                            >
                                <AlertCircle className="h-4 w-4" />
                                Anular
                            </button>
                        )}

                        {/* Eliminar */}
                        {can('compras.delete') && (
                            <button
                                className="w-full border-t border-gray-200 flex items-center gap-3 px-4 py-2 text-sm text-red-600 transition-colors hover:bg-red-50 dark:border-gray-800 dark:text-red-400 dark:hover:bg-red-900/20"
                            >
                                <Trash2 className="h-4 w-4" />
                                Eliminar
                            </button>
                        )}
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
}

const getEstadoColor = (estado?: EstadoDocumento) => {
    if (!estado) return 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-300';

    // Por código (con el nombre como respaldo): FACTURADO y CANCELADO no tenían color
    switch ((estado.codigo || estado.nombre).toUpperCase()) {
        case 'FACTURADO':
            return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300';
        case 'CANCELADO':
            return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300';
        case 'BORRADOR':
            return 'bg-gray-100 text-gray-700 dark:bg-gray-900 dark:text-gray-200';
        case 'PENDIENTE':
            return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300';
        case 'APROBADO':
        case 'APROBADA':
            return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300';
        case 'RECIBIDO':
        case 'RECIBIDA':
            return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-300';
        case 'PAGADO':
        case 'PAGADA':
        case 'COMPLETADA':
            return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300';
        case 'RECHAZADO':
        case 'RECHAZADA':
            return 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-300';
        case 'ANULADO':
        case 'ANULADA':
        case 'CANCELADA':
            return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300';
        default:
            return 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-300';
    }
};

export default function TablaCompras({ compras, sortBy = 'created_at', sortDir = 'desc', className = '' }: Props) {
    console.log('Renderizando TablaCompras con compras:', compras);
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
    const getSortIcon = (field: string) => {
        if (!esOrdenActivo(field)) return <ChevronsUpDown className="ml-1 h-3.5 w-3.5 opacity-40" />;
        return sortDir === 'asc' ? <ChevronUp className="ml-1 h-4 w-4 text-blue-600 dark:text-blue-400" /> : <ChevronDown className="ml-1 h-4 w-4 text-blue-600 dark:text-blue-400" />;
    };

    const SortableHeader = ({ field, children }: { field: string; children: React.ReactNode }) => (
        <th
            className="cursor-pointer px-2 py-3 text-center text-[11px] font-medium tracking-wider text-gray-500 uppercase transition-colors hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
            onClick={() => handleSort(field)}
            title="Clic para ordenar (otro clic invierte el orden)"
        >
            <div className="flex items-center justify-center gap-1 text-center">
                {children}
                {getSortIcon(field)}
            </div>
        </th>
    );

    if (comprasSeguras.length === 0) {
        return (
            <div className="overflow-hidden rounded-lg bg-white shadow-sm dark:bg-gray-900">
                <div className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
                    <div className="flex flex-col items-center">
                        <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                            />
                        </svg>
                        <h3 className="mt-2 text-sm font-medium text-gray-900 dark:text-gray-100">Sin compras</h3>
                        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">No se encontraron compras con los filtros aplicados.</p>
                        {can('compras.create') && (
                            <div className="mt-6">
                                <Link
                                    href="/compras/create"
                                    className="inline-flex items-center rounded-md border border-transparent bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:outline-none"
                                >
                                    <svg className="mr-2 -ml-1 h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                                    </svg>
                                    Nueva compra
                                </Link>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className={`overflow-hidden rounded-lg bg-white shadow-sm dark:bg-gray-900 ${className}`}>
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-900">
                        <tr>
                            {/* Los campos deben coincidir con los sort_by que acepta CompraController::index */}
                            <SortableHeader field="id">Folio</SortableHeader>
                            <SortableHeader field="estado">Estado</SortableHeader>
                            <SortableHeader field="proveedor">Proveedor</SortableHeader>
                            <SortableHeader field="almacen">Almacén</SortableHeader>
                            <SortableHeader field="productos">Productos</SortableHeader>
                            <SortableHeader field="pago">Pago</SortableHeader>
                            <SortableHeader field="total">Total</SortableHeader>
                            <SortableHeader field="fecha">Fecha</SortableHeader>
                            <SortableHeader field="usuario">Creador</SortableHeader>
                            <th className="px-6 py-3 text-center text-[11px] font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">-</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-900">
                        {comprasSeguras.map((compra) => (
                            <tr key={compra.id} className="transition-colors text-xs tabular-nums hover:bg-gray-50 dark:hover:bg-gray-800">
                                <td className="px-2 py-2 text-center text-sm font-medium whitespace-nowrap text-gray-900 dark:text-white">
                                    <Link href={`/compras/${compra.id}`} className="text-blue-600 hover:underline dark:text-blue-400">
                                        #{compra.id}
                                    </Link>
                                    <div className="font-mono text-[11px] font-normal text-gray-500 dark:text-gray-400">{compra.numero}</div>
                                    {compra.numero_factura && (
                                        <div className="text-[11px] font-normal text-gray-500 dark:text-gray-400">Fact. {compra.numero_factura}</div>
                                    )}
                                </td>
                                <td className="px-2 py-4 text-center text-xs whitespace-nowrap text-gray-900 dark:text-white">
                                    <span
                                        className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${getEstadoColor(compra.estado_documento)}`}
                                    >
                                        {compra.estado_documento?.nombre ?? 'Sin estado'}
                                    </span>
                                </td>

                                <td className="px-2 py-2 text-xs whitespace-nowrap text-gray-900 dark:text-white">
                                    {compra.proveedor?.nombre ? (
                                        <p className="text-xs font-medium">{compra.proveedor.nombre}</p>
                                    ) : (
                                        <p className="text-xs font-medium text-amber-600 dark:text-amber-400">Sin proveedor</p>
                                    )}
                                </td>
                                <td className="px-2 py-2 text-center text-xs whitespace-nowrap text-gray-700 dark:text-gray-300">
                                    {compra.almacen?.nombre ?? <span className="text-gray-400">-</span>}
                                </td>
                                <td className="px-2 py-2 text-center text-xs whitespace-nowrap text-gray-900 dark:text-white">
                                    <div className="font-medium">{compra.detalles_count ?? 0}</div>
                                    {/* Aviso en borradores: precios por completar antes de aprobar */}
                                    {(compra.detalles_sin_precio_count ?? 0) > 0 && (
                                        <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                            {compra.detalles_sin_precio_count} sin precio
                                        </div>
                                    )}
                                </td>
                                <td className="px-2 py-2 text-center text-xs whitespace-nowrap">
                                    {compra.tipo_pago?.nombre ? (
                                        <span className="inline-flex rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700 dark:bg-gray-900 dark:text-gray-200">
                                            {compra.tipo_pago.nombre}
                                        </span>
                                    ) : (
                                        <span className="text-xs text-gray-400">-</span>
                                    )}
                                </td>

                                <td className="px-2 py-2 text-center text-xs whitespace-nowrap text-gray-900 dark:text-white">
                                    <div className="font-mono text-xs">
                                        {/* ✅ NUEVO (2026-09-09): Mostrar solo decimales necesarios */}
                                        <div className="font-semibold">
                                            {(compra.moneda?.simbolo || '')} {Number(compra.total).toLocaleString('es-ES', {
                                                minimumFractionDigits: 0,
                                                maximumFractionDigits: 2,
                                            })}
                                        </div>
                                        {compra.descuento > 0 && (
                                            <div className="text-xs text-gray-500">
                                                Desc: {(compra.moneda?.simbolo || '')} {Number(compra.descuento).toLocaleString('es-ES', {
                                                    minimumFractionDigits: 0,
                                                    maximumFractionDigits: 2,
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </td>
                                {/* Fecha de compra (la que usa el filtro desde/hasta) y, debajo, cuándo se registró */}
                                <td className="px-2 py-2 text-center text-xs whitespace-nowrap text-gray-900 dark:text-white">
                                    <div className="font-medium">
                                        {compra.fecha ? new Date(compra.fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}
                                    </div>
                                    {compra.created_at && (
                                        <div className="text-[11px] text-gray-500 dark:text-gray-400" title="Fecha de registro">
                                            reg. {new Date(compra.created_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                        </div>
                                    )}
                                </td>
                                <td className="px-2 py-2 text-xs whitespace-nowrap text-gray-500 dark:text-gray-400">
                                    {compra.usuario?.name ?? '-'}
                                </td>

                                <td className="px-2 py-2 text-right text-sm font-medium whitespace-nowrap">
                                    {/* ✅ NUEVO (2026-09-09): Menú dropdown de acciones */}
                                    <AccionesCompraDropdown
                                        compra={compra}
                                        can={can}
                                        onPrimir={() => setOutputModal({ isOpen: true, compra })}
                                        onAnular={() => openAnularModal(compra)}
                                        isAnulando={isAnulando}
                                    />
                                </td>
                            </tr>
                        ))}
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
                    fecha: outputModal.compra?.fecha ? new Date(outputModal.compra.fecha).toLocaleDateString('es-ES') : undefined,
                    monto: outputModal.compra?.total,
                }}
            />
        </div>
    );
}
