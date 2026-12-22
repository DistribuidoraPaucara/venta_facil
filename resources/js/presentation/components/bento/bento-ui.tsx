/**
 * Primitivas de UI compartidas (Configuración, Roles, …).
 * Estilo: Enterprise Minimal + Bento + Data-Dense
 *  - Neutros (tokens shadcn: card / border / muted) ocupan ~90% de la UI; color solo para estado.
 *  - Tarjetas "bento" en grilla de 6 columnas con col-span por tarjeta.
 *  - Densidad: inputs h-8, labels xs, paddings compactos, datos en filas clave/valor.
 */
import { cn } from '@/lib/utils';
import InputError from '@/presentation/components/input-error';
import { Label } from '@/presentation/components/ui/label';
import { Transition } from '@headlessui/react';
import { Check, type LucideIcon } from 'lucide-react';
import { type HTMLAttributes, type ReactNode } from 'react';

/** Grilla bento: 1 col en móvil, 6 en escritorio. Las tarjetas definen su col-span. */
export function BentoGrid({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
    return <div className={cn('grid grid-cols-1 gap-3 md:grid-cols-6', className)} {...props} />;
}

interface BentoCardProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
    title?: ReactNode;
    description?: ReactNode;
    icon?: LucideIcon;
    /** Contenido alineado a la derecha del encabezado (badge, contador, acción) */
    aside?: ReactNode;
    /** Tono de la tarjeta. `danger` solo para acciones destructivas. */
    tone?: 'default' | 'danger';
    /** Color identificativo de la sección (borde superior + icono). Opcional: sin él la tarjeta es neutra. */
    accent?: StatAccent;
    bodyClassName?: string;
}

export function BentoCard({ title, description, icon: Icon, aside, tone = 'default', accent, className, bodyClassName, children, ...props }: BentoCardProps) {
    return (
        <section
            className={cn(
                'flex flex-col rounded-lg border bg-card text-card-foreground shadow-xs md:col-span-6',
                tone === 'danger' && 'border-red-200 dark:border-red-900/60',
                accent && cn('border-t-2', STAT_ACCENTS[accent].top),
                className,
            )}
            {...props}
        >
            {(title || aside) && (
                <header className="flex items-start justify-between gap-3 border-b px-4 py-2.5">
                    <div className="flex min-w-0 items-start gap-2.5">
                        {Icon && (
                            <span
                                className={cn(
                                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground',
                                    tone === 'danger' && 'border-red-200 bg-red-50 text-red-600 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400',
                                    accent && tone !== 'danger' && cn('border-transparent', STAT_ACCENTS[accent].chip),
                                )}
                            >
                                <Icon className="h-3.5 w-3.5" />
                            </span>
                        )}
                        <div className="min-w-0">
                            {title && <h3 className="text-sm font-semibold leading-6 tracking-tight">{title}</h3>}
                            {description && <p className="text-xs text-muted-foreground">{description}</p>}
                        </div>
                    </div>
                    {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
                </header>
            )}
            <div className={cn('flex-1 p-4', bodyClassName)}>{children}</div>
        </section>
    );
}

/** Campo de formulario compacto: label xs + control + error. */
export function Field({
    label,
    htmlFor,
    error,
    hint,
    required,
    className,
    children,
}: {
    label: string;
    htmlFor: string;
    error?: string;
    hint?: ReactNode;
    required?: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={cn('grid gap-1.5', className)}>
            <Label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">
                {label}
                {required && <span className="ml-0.5 text-red-600 dark:text-red-400">*</span>}
            </Label>
            {children}
            {hint && !error && <p className="text-[11px] text-muted-foreground">{hint}</p>}
            <InputError message={error} className="text-xs" />
        </div>
    );
}

/** Clase compartida para inputs densos. */
export const denseInput = 'h-8 text-sm';

/** Lista clave/valor densa (definition list) para datos de solo lectura. */
export function KeyValueList({ items, className }: { items: { label: string; value?: ReactNode; mono?: boolean }[]; className?: string }) {
    return (
        <dl className={cn('divide-y text-sm', className)}>
            {items
                .filter((i) => i.value !== undefined && i.value !== null && i.value !== '')
                .map((i) => (
                    <div key={i.label} className="flex items-center justify-between gap-4 py-1.5 first:pt-0 last:pb-0">
                        <dt className="text-xs text-muted-foreground">{i.label}</dt>
                        <dd className={cn('truncate text-right font-medium', i.mono && 'font-mono text-xs')}>{i.value}</dd>
                    </div>
                ))}
        </dl>
    );
}

/** Indicador numérico pequeño (para encabezados de tarjeta). */
export function CountPill({ children }: { children: ReactNode }) {
    return <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">{children}</span>;
}

/** Franja de métricas compactas dentro de una BentoCard (bodyClassName="p-0"): celdas separadas por divisores. */
export function KpiStrip({ className, children }: { className?: string; children: ReactNode }) {
    return <div className={cn('grid grid-cols-2 divide-x divide-y border-b sm:divide-y-0', className)}>{children}</div>;
}

/** Celda de KpiStrip: etiqueta + cifra mono. `tone` colorea icono y cifra (solo para estado). */
export function MiniKpi({
    icon: Icon,
    label,
    value,
    hint,
    tone,
    size = 'sm',
}: {
    icon: LucideIcon;
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    tone?: string;
    /** `md` = +2px en todos los textos (para tarjetas con lectura más cómoda). */
    size?: 'sm' | 'md';
}) {
    const md = size === 'md';
    return (
        <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
            <span className={cn('flex items-center gap-1 text-muted-foreground', md ? 'text-[13px]' : 'text-[11px]')}>
                <Icon className={cn(md ? 'h-3.5 w-3.5' : 'h-3 w-3', tone)} />
                {label}
            </span>
            <span className={cn('font-mono font-semibold tabular-nums leading-tight', md ? 'text-lg' : 'text-base', tone)}>{value}</span>
            {hint && <span className={cn('truncate font-mono tabular-nums text-muted-foreground', md ? 'text-xs' : 'text-[10px]')}>{hint}</span>}
        </div>
    );
}

/** Confirmación "guardado" con fade (verde = éxito, con icono para no depender solo del color). */
export function SavedIndicator({ show, label = 'Cambios guardados' }: { show: boolean; label?: string }) {
    return (
        <Transition show={show} enter="transition ease-in-out" enterFrom="opacity-0" leave="transition ease-in-out" leaveTo="opacity-0">
            <p className="flex items-center gap-1 text-xs font-medium text-green-700 dark:text-green-400">
                <Check className="h-3.5 w-3.5" />
                {label}
            </p>
        </Transition>
    );
}

/** Pie de acciones dentro de una tarjeta. */
export function CardActions({ saved, savedLabel, children }: { saved: boolean; savedLabel?: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-end gap-3 border-t pt-3">
            <SavedIndicator show={saved} label={savedLabel} />
            {children}
        </div>
    );
}

/** Barra de acciones de un formulario largo, fija abajo mientras se hace scroll. */
export function FormActions({ saved, savedLabel, children }: { saved: boolean; savedLabel?: string; children: ReactNode }) {
    return (
        <div className="sticky bottom-0 z-10 flex items-center justify-end gap-3 rounded-lg border bg-background/90 px-4 py-2.5 shadow-xs backdrop-blur md:col-span-6">
            <SavedIndicator show={saved} label={savedLabel} />
            {children}
        </div>
    );
}

/** Encabezado de página compacto: título + descripción a la izquierda, acciones a la derecha. */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b pb-4">
            <div className="min-w-0">
                <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
                {description && <p className="text-sm text-muted-foreground">{description}</p>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
    );
}

/**
 * Colores identificativos para métricas (siempre acompañados de etiqueta + icono, nunca solo color).
 * bar: barra lateral · chip: fondo del icono · text: cifra.
 */
export const STAT_ACCENTS = {
    emerald: { bar: 'before:bg-emerald-500', top: 'border-t-emerald-500', chip: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', text: 'text-emerald-700 dark:text-emerald-400' },
    cyan: { bar: 'before:bg-cyan-500', top: 'border-t-cyan-500', chip: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400', text: 'text-cyan-700 dark:text-cyan-400' },
    violet: { bar: 'before:bg-violet-500', top: 'border-t-violet-500', chip: 'bg-violet-500/10 text-violet-600 dark:text-violet-400', text: 'text-violet-700 dark:text-violet-400' },
    blue: { bar: 'before:bg-blue-500', top: 'border-t-blue-500', chip: 'bg-blue-500/10 text-blue-600 dark:text-blue-400', text: 'text-blue-700 dark:text-blue-400' },
    rose: { bar: 'before:bg-rose-500', top: 'border-t-rose-500', chip: 'bg-rose-500/10 text-rose-600 dark:text-rose-400', text: 'text-rose-700 dark:text-rose-400' },
    orange: { bar: 'before:bg-orange-500', top: 'border-t-orange-500', chip: 'bg-orange-500/10 text-orange-600 dark:text-orange-400', text: 'text-orange-700 dark:text-orange-400' },
    red: { bar: 'before:bg-red-500', top: 'border-t-red-500', chip: 'bg-red-500/10 text-red-600 dark:text-red-400', text: 'text-red-600 dark:text-red-400' },
} as const;
export type StatAccent = keyof typeof STAT_ACCENTS;

/** Métrica compacta para filas de KPIs dentro de un BentoGrid. `accent` le da un color identificativo. */
export function StatTile({
    label,
    value,
    hint,
    icon: Icon,
    className,
    accent,
}: {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    icon?: LucideIcon;
    className?: string;
    accent?: StatAccent;
}) {
    const a = accent ? STAT_ACCENTS[accent] : null;
    return (
        <div
            className={cn(
                'relative flex flex-col justify-between gap-1 overflow-hidden rounded-lg border bg-card px-4 py-3 shadow-xs md:col-span-2',
                a && ['before:absolute before:inset-y-0 before:left-0 before:w-1', a.bar],
                className,
            )}
        >
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className={cn(a && 'font-medium')}>{label}</span>
                {Icon &&
                    (a ? (
                        <span className={cn('flex h-6 w-6 items-center justify-center rounded-md', a.chip)}>
                            <Icon className="h-3.5 w-3.5" />
                        </span>
                    ) : (
                        <Icon className="h-3.5 w-3.5" />
                    ))}
            </div>
            <div className={cn('font-mono text-2xl font-semibold tracking-tight tabular-nums', a?.text)}>{value}</div>
            {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
        </div>
    );
}
