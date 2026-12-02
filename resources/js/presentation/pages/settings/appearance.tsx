import { Head } from '@inertiajs/react';
import { Check, Monitor, Moon, Palette, Sun, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid } from '@/presentation/components/bento/bento-ui';
import { type Appearance as AppearanceValue, useAppearance } from '@/presentation/hooks/use-appearance';
import { type BreadcrumbItem } from '@/types';

import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';
import { appearance } from '@/routes/index';

const breadcrumbs: BreadcrumbItem[] = [
    {
        title: 'Configuración de apariencia',
        href: appearance().url,
    },
];

const opciones: { value: AppearanceValue; label: string; description: string; icon: LucideIcon }[] = [
    { value: 'light', label: 'Claro', description: 'Fondo blanco, ideal con buena luz', icon: Sun },
    { value: 'dark', label: 'Oscuro', description: 'Reduce el brillo en ambientes oscuros', icon: Moon },
    { value: 'system', label: 'Sistema', description: 'Sigue la configuración del dispositivo', icon: Monitor },
];

/** Miniatura de la interfaz en el tema dado (colores fijos: debe verse igual sin importar el tema activo). */
function Preview({ theme }: { theme: 'light' | 'dark' }) {
    const d = theme === 'dark';
    return (
        <div className={cn('flex h-full w-full gap-1.5 p-2', d ? 'bg-slate-950' : 'bg-white')}>
            <div className={cn('w-1/4 space-y-1 rounded-sm p-1', d ? 'bg-slate-900' : 'bg-slate-100')}>
                <div className={cn('h-1.5 w-3/4 rounded-full', d ? 'bg-slate-600' : 'bg-slate-300')} />
                <div className={cn('h-1.5 w-1/2 rounded-full', d ? 'bg-slate-700' : 'bg-slate-200')} />
                <div className={cn('h-1.5 w-2/3 rounded-full', d ? 'bg-slate-700' : 'bg-slate-200')} />
            </div>
            <div className="grid flex-1 grid-cols-3 grid-rows-2 gap-1">
                <div className={cn('col-span-2 rounded-sm border', d ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')} />
                <div className={cn('rounded-sm border', d ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')} />
                <div className={cn('rounded-sm border', d ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')} />
                <div className={cn('col-span-2 rounded-sm border', d ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50')} />
            </div>
        </div>
    );
}

export default function Appearance() {
    const { appearance: actual, updateAppearance } = useAppearance();

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Configuración de apariencia" />

            <SettingsLayout>
                <BentoGrid>
                    <BentoCard title="Tema" description="Se guarda en este navegador y se aplica al instante" icon={Palette}>
                        <div role="radiogroup" aria-label="Tema de la interfaz" className="grid gap-3 sm:grid-cols-3">
                            {opciones.map(({ value, label, description, icon: Icon }) => {
                                const activo = actual === value;
                                return (
                                    <button
                                        key={value}
                                        type="button"
                                        role="radio"
                                        aria-checked={activo}
                                        onClick={() => updateAppearance(value)}
                                        className={cn(
                                            'group overflow-hidden rounded-lg border text-left transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                            activo ? 'border-foreground ring-1 ring-foreground' : 'hover:border-foreground/40',
                                        )}
                                    >
                                        <div className="aspect-[16/9] border-b">
                                            {value === 'system' ? (
                                                <div className="flex h-full">
                                                    <div className="w-1/2 overflow-hidden">
                                                        <Preview theme="light" />
                                                    </div>
                                                    <div className="w-1/2 overflow-hidden">
                                                        <Preview theme="dark" />
                                                    </div>
                                                </div>
                                            ) : (
                                                <Preview theme={value} />
                                            )}
                                        </div>
                                        <div className="flex items-start justify-between gap-2 px-3 py-2">
                                            <div className="min-w-0">
                                                <p className="flex items-center gap-1.5 text-sm font-medium">
                                                    <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                                                    {label}
                                                </p>
                                                <p className="text-xs text-muted-foreground">{description}</p>
                                            </div>
                                            <span
                                                className={cn(
                                                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                                    activo ? 'border-foreground bg-foreground text-background' : 'border-muted-foreground/40',
                                                )}
                                            >
                                                {activo && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </BentoCard>
                </BentoGrid>
            </SettingsLayout>
        </AppLayout>
    );
}
