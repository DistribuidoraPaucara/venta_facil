import { AlertTriangle, Banknote, CheckCircle2, QrCode, Wallet, type LucideIcon } from 'lucide-react';
import { BentoCard, CountPill } from '@/presentation/components/bento/bento-ui';
import { cn } from '@/lib/utils';

export interface SaldoCaja {
    apertura_caja_id: number;
    efectivo: number;
    transferencia: number;
    total: number;
}

interface Props {
    saldo: SaldoCaja | null;
    /** Montos del documento que se está registrando */
    montoEfectivo: number;
    montoTransferencia: number;
    /** egreso resta del saldo, ingreso suma */
    tipo: 'egreso' | 'ingreso';
    className?: string;
}

export const bs = (n: number) => `Bs. ${n.toFixed(2)}`;

function MedioPago({ label, icon: Icon, actual, monto, signo, tipo }: { label: string; icon: LucideIcon; actual: number; monto: number; signo: 1 | -1; tipo: string }) {
    const despues = actual + signo * monto;
    const negativo = despues < -0.005;

    return (
        <div className={cn('rounded-md border px-3 py-2', negativo && 'border-red-300 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/30')}>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Icon className="h-3.5 w-3.5" />
                {label}
            </div>
            <dl className="grid gap-0.5 font-mono text-xs tabular-nums">
                <div className="flex justify-between">
                    <dt className="font-sans text-muted-foreground">Disponible</dt>
                    <dd>{bs(actual)}</dd>
                </div>
                <div className="flex justify-between">
                    <dt className="font-sans text-muted-foreground">Este {tipo}</dt>
                    <dd>
                        {signo < 0 ? '−' : '+'} {bs(monto)}
                    </dd>
                </div>
                <div className="mt-0.5 flex justify-between border-t pt-1 text-sm font-semibold">
                    <dt className="font-sans text-xs font-medium">Queda</dt>
                    <dd className={cn(negativo && 'text-red-600 dark:text-red-400')}>{bs(despues)}</dd>
                </div>
            </dl>
            {negativo && (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-red-700 dark:text-red-400">
                    <AlertTriangle className="h-3 w-3" />
                    Faltan {bs(-despues)}
                </p>
            )}
        </div>
    );
}

/** Tarjeta bento con el saldo de la caja abierta y cómo queda tras el egreso/ingreso en curso. */
export function SaldoCajaResumen({ saldo, montoEfectivo, montoTransferencia, tipo, className }: Props) {
    if (!saldo) {
        return (
            <BentoCard title="Caja" icon={Wallet} tone="danger" className={className}>
                <p className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    No tiene una caja abierta. Abra una caja para registrar {tipo === 'egreso' ? 'egresos' : 'ingresos'}.
                </p>
            </BentoCard>
        );
    }

    const signo = tipo === 'egreso' ? -1 : 1;
    const total = montoEfectivo + montoTransferencia;
    const excede = tipo === 'egreso' && egresoExcedeSaldo(saldo, montoEfectivo, montoTransferencia);

    return (
        <BentoCard
            title="Caja"
            description="Saldo de la caja abierta"
            icon={Wallet}
            aside={<CountPill>#{saldo.apertura_caja_id}</CountPill>}
            className={className}
            bodyClassName="grid gap-2 p-3"
        >
            <MedioPago label="Efectivo" icon={Banknote} actual={saldo.efectivo} monto={montoEfectivo} signo={signo} tipo={tipo} />
            <MedioPago label="Transferencia / QR" icon={QrCode} actual={saldo.transferencia} monto={montoTransferencia} signo={signo} tipo={tipo} />

            <div className="mt-1 flex items-end justify-between border-t pt-2">
                <span className="text-xs text-muted-foreground">Total del {tipo}</span>
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums">{bs(total)}</span>
            </div>

            {tipo === 'egreso' &&
                (excede ? (
                    <p className="flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5" /> Saldo insuficiente: ajuste los montos
                    </p>
                ) : (
                    total > 0 && (
                        <p className="flex items-center gap-1.5 text-xs font-medium text-green-700 dark:text-green-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Hay saldo suficiente
                        </p>
                    )
                ))}
        </BentoCard>
    );
}

/** true si el egreso dejaría algún medio de pago en negativo (o no hay caja abierta). */
export function egresoExcedeSaldo(saldo: SaldoCaja | null, montoEfectivo: number, montoTransferencia: number): boolean {
    if (!saldo) return true;
    return montoEfectivo - saldo.efectivo > 0.005 || montoTransferencia - saldo.transferencia > 0.005;
}
