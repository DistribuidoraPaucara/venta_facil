import { cn } from '@/lib/utils';
import { BentoCard, Field } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { AlertTriangle, Check, Map, MapPin } from 'lucide-react';
import type { Direccion } from './DireccionesClienteSelector';
import type { Preventista } from './PreventistaSelector';

type PoliticaPago = 'CONTRA_ENTREGA' | 'ANTICIPADO_100' | 'CREDITO';
type Turno = 'manana' | 'tarde' | '';

interface DetallesEnvioPanelProps {
    /** Muestra pago, preventista y dirección (requiere logística de envíos y un cliente elegido) */
    conLogistica: boolean;

    politicaPago: PoliticaPago;
    onPoliticaPagoChange: (value: PoliticaPago) => void;
    /** Solo los clientes con crédito habilitado pueden elegir "Crédito" */
    puedeTenerCredito?: boolean;

    preventistas: Preventista[];
    preventistaId: number | null;
    onPreventistaChange: (id: number | null) => void;

    direcciones: Direccion[];
    direccionId: number | null;
    onDireccionChange: (id: number) => void;
    onVerMapa: () => void;

    /** Al editar no se exige: las proformas de la app pueden venir sin fecha */
    fechaRequerida: boolean;
    fecha: string;
    onFechaChange: (value: string) => void;
    turno: Turno;
    onTurnoChange: (value: Turno) => void;
    horaInicio: string;
    onHoraInicioChange: (value: string) => void;
    horaFin: string;
    onHoraFinChange: (value: string) => void;

    /** Clase de los campos, la misma que usa la pantalla */
    inputClassName: string;
}

/** Envío de una proforma: cuándo se entrega, cómo se paga, quién atiende y a qué dirección va. */
export default function DetallesEnvioPanel(props: DetallesEnvioPanelProps) {
    const { conLogistica, politicaPago, puedeTenerCredito = false, direcciones, direccionId, turno, inputClassName } = props;
    const horaMin = turno === 'manana' ? '08:00' : '14:00';
    const horaMax = turno === 'manana' ? '12:00' : '18:00';

    return (
        <BentoCard accent="orange" bodyClassName="p-3" aria-label="Envío">
            <div className={cn('grid gap-3', conLogistica && 'lg:grid-cols-2')}>
                <div className="grid content-start gap-3 sm:grid-cols-2">
                    <Field label="Fecha de entrega" htmlFor="fecha-entrega" required={props.fechaRequerida}>
                        <input
                            id="fecha-entrega"
                            type="date"
                            required={props.fechaRequerida}
                            value={props.fecha}
                            onChange={(e) => props.onFechaChange(e.target.value)}
                            className={inputClassName}
                        />
                    </Field>
                    <Field label="Turno" htmlFor="turno-entrega">
                        <select
                            id="turno-entrega"
                            value={turno}
                            onChange={(e) => props.onTurnoChange(e.target.value as Turno)}
                            className={inputClassName}
                        >
                            <option value="">Elegir turno</option>
                            <option value="manana">Mañana (08:00 - 12:00)</option>
                            <option value="tarde">Tarde (14:00 - 18:00)</option>
                        </select>
                    </Field>
                    {turno && (
                        <>
                            <Field label="Desde" htmlFor="hora-inicio">
                                <input
                                    id="hora-inicio"
                                    type="time"
                                    min={horaMin}
                                    max={horaMax}
                                    value={props.horaInicio}
                                    onChange={(e) => props.onHoraInicioChange(e.target.value)}
                                    className={inputClassName}
                                />
                            </Field>
                            <Field label="Hasta" htmlFor="hora-fin">
                                <input
                                    id="hora-fin"
                                    type="time"
                                    min={horaMin}
                                    max={horaMax}
                                    value={props.horaFin}
                                    onChange={(e) => props.onHoraFinChange(e.target.value)}
                                    className={inputClassName}
                                />
                            </Field>
                        </>
                    )}
                    {conLogistica && (
                        <>
                            <Field label="Cuándo paga" htmlFor="politica-pago">
                                <select
                                    id="politica-pago"
                                    value={politicaPago}
                                    onChange={(e) => props.onPoliticaPagoChange(e.target.value as PoliticaPago)}
                                    className={inputClassName}
                                >
                                    <option value="CONTRA_ENTREGA">Contra entrega</option>
                                    <option value="ANTICIPADO_100">Anticipado 100%</option>
                                    {/* Si la proforma ya era a crédito se muestra, aunque el cliente ya no lo tenga habilitado */}
                                    {(puedeTenerCredito || politicaPago === 'CREDITO') && (
                                        <option value="CREDITO" disabled={!puedeTenerCredito}>
                                            {puedeTenerCredito ? 'Crédito' : 'Crédito (no habilitado)'}
                                        </option>
                                    )}
                                </select>
                            </Field>
                            <Field label="Preventista" htmlFor="preventista_id">
                                <select
                                    id="preventista_id"
                                    value={props.preventistaId ?? ''}
                                    onChange={(e) => props.onPreventistaChange(e.target.value ? Number(e.target.value) : null)}
                                    className={inputClassName}
                                >
                                    <option value="">Sin preventista</option>
                                    {props.preventistas.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        </>
                    )}
                </div>

                {conLogistica && (
                    <div className="grid content-start gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-muted-foreground">Dirección de entrega</span>
                            {direccionId && (
                                <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-2 text-xs" onClick={props.onVerMapa}>
                                    <Map className="h-3 w-3" /> Ver en mapa
                                </Button>
                            )}
                        </div>
                        {direcciones.length > 0 ? (
                            <div className="grid max-h-36 gap-1.5 overflow-y-auto pr-0.5">
                                {direcciones.map((dir) => {
                                    const activa = direccionId === dir.id;
                                    const localidad = typeof dir.localidad === 'string' ? dir.localidad : dir.localidad?.nombre;
                                    const colorIcono = activa ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground';
                                    return (
                                        <button
                                            key={dir.id}
                                            type="button"
                                            onClick={() => props.onDireccionChange(dir.id)}
                                            aria-pressed={activa}
                                            className={cn(
                                                'flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left transition-colors',
                                                activa ? 'border-orange-500/50 bg-orange-500/10' : 'border-input hover:bg-accent',
                                            )}
                                        >
                                            <MapPin className={cn('h-3.5 w-3.5 shrink-0', colorIcono)} />
                                            <span className="min-w-0 flex-1 truncate text-sm">
                                                <span className="font-medium">{dir.observaciones || dir.direccion}</span>
                                                {localidad && <span className="text-xs text-muted-foreground"> · {localidad}</span>}
                                            </span>
                                            {dir.es_principal && (
                                                <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                                                    Principal
                                                </span>
                                            )}
                                            {activa && <Check className={cn('h-3.5 w-3.5 shrink-0', colorIcono)} />}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> El cliente no tiene direcciones registradas.
                            </p>
                        )}
                    </div>
                )}
            </div>
        </BentoCard>
    );
}
