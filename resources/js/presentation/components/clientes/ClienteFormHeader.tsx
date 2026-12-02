import type { Cliente } from '@/domain/entities/clientes';
import { CreditCard, User } from 'lucide-react';

interface ClienteFormHeaderProps {
    cliente?: Cliente | null;
    isEditing: boolean;
}

/**
 * Resumen compacto del cliente que se está editando (Enterprise Minimal + Data-Dense).
 * Al crear no se muestra nada: el formulario genérico ya tiene su propio título.
 */
export default function ClienteFormHeader({ cliente, isEditing }: ClienteFormHeaderProps) {
    if (!isEditing || !cliente) return null;

    const localidad = typeof cliente.localidad === 'object' && cliente.localidad?.nombre ? cliente.localidad.nombre : null;
    const datos = [
        { label: 'Teléfono', value: cliente.telefono },
        { label: 'Localidad', value: localidad },
        { label: 'Registro', value: cliente.fecha_registro ? new Date(String(cliente.fecha_registro)).toLocaleDateString('es-ES') : null },
        { label: 'Razón social', value: cliente.razon_social },
    ].filter((d) => d.value);

    return (
        <div className="px-4 pt-4">
            <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3 shadow-xs sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/50">
                        {cliente.foto_perfil ? (
                            <img
                                src={`/storage/${cliente.foto_perfil}`}
                                alt={cliente.nombre}
                                className="h-full w-full object-cover"
                                onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                }}
                            />
                        ) : (
                            <User className="h-4 w-4 text-muted-foreground" />
                        )}
                    </div>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <h2 className="truncate text-sm font-semibold">{cliente.nombre}</h2>
                            {cliente.codigo_cliente && (
                                <span className="rounded border bg-muted/50 px-1 font-mono text-[11px] text-muted-foreground">{cliente.codigo_cliente}</span>
                            )}
                        </div>
                        {datos.length > 0 && (
                            <dl className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                                {datos.map((d) => (
                                    <div key={d.label} className="flex min-w-0 gap-1">
                                        <dt className="text-muted-foreground">{d.label}:</dt>
                                        <dd className="truncate font-medium">{d.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        )}
                    </div>
                </div>

                <div className="flex shrink-0 flex-wrap gap-1.5">
                    {cliente.activo ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-green-200 bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-700 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-green-600 dark:bg-green-400" />
                            Activo
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
                            Inactivo
                        </span>
                    )}
                    {cliente.puede_tener_credito && (
                        <span className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            <CreditCard className="h-3 w-3" />
                            Con crédito
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}
