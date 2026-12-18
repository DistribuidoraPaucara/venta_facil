import { cn, formatCurrencyMinimalDecimals } from '@/lib/utils';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';

export interface DeudaInfo {
    cliente_nombre: string;
    limite_credito: number;
    cuentas_por_cobrar: number;
    proformas_pendientes: number;
    total_deuda: number;
    disponible_credito: number;
    puede_hacer_credito: boolean;
}

interface DeudaClientePanelProps {
    deuda: DeudaInfo | null;
    politicaPago?: string;
    loading?: boolean;
}

/**
 * Crédito del cliente en una sola franja: lo que debe, lo que tiene en proformas y lo que le queda disponible.
 * Si la proforma es a crédito, avisa si el cliente tiene o no crédito disponible.
 */
export default function DeudaClientePanel({ deuda, politicaPago = 'CONTRA_ENTREGA', loading = false }: DeudaClientePanelProps) {
    if (!deuda || loading) return null;

    const datos = [
        { etiqueta: 'Por cobrar', valor: deuda.cuentas_por_cobrar, ayuda: 'Cuentas activas, pendientes o con pago parcial' },
        { etiqueta: 'En proformas', valor: deuda.proformas_pendientes, ayuda: 'Proformas en aprobación' },
        { etiqueta: 'Deuda total', valor: deuda.total_deuda, ayuda: 'Por cobrar + en proformas' },
        { etiqueta: 'Límite', valor: deuda.limite_credito, ayuda: 'Límite de crédito del cliente' },
        {
            etiqueta: 'Crédito disponible',
            valor: deuda.disponible_credito,
            ayuda: 'Límite − deuda total',
            color: deuda.disponible_credito > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400',
        },
    ];

    return (
        <div className="rounded-md border bg-muted/30 text-xs">
            <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 py-1.5">
                {datos.map((d) => (
                    <div key={d.etiqueta} className="flex items-baseline gap-1.5" title={d.ayuda}>
                        <dt className="text-muted-foreground">{d.etiqueta}</dt>
                        <dd className={cn('font-mono font-semibold tabular-nums', d.color)}>{formatCurrencyMinimalDecimals(d.valor)}</dd>
                    </div>
                ))}
            </dl>
            {politicaPago === 'CREDITO' &&
                (deuda.puede_hacer_credito ? (
                    <p className="flex items-center gap-1.5 border-t px-3 py-1.5 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> Se registrará a crédito. El cliente tiene crédito disponible.
                    </p>
                ) : (
                    <p className="flex items-center gap-1.5 border-t border-red-500/30 bg-red-500/10 px-3 py-1.5 font-medium text-red-700 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> Límite de crédito excedido: la deuda es de{' '}
                        {formatCurrencyMinimalDecimals(deuda.total_deuda)} y el límite de {formatCurrencyMinimalDecimals(deuda.limite_credito)}.
                    </p>
                ))}
        </div>
    );
}
