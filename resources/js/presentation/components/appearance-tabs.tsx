import { Appearance, useAppearance } from '@/presentation/hooks/use-appearance';
import { cn } from '@/lib/utils';
import { LucideIcon, Monitor, Moon, Sun } from 'lucide-react';
import { HTMLAttributes } from 'react';

interface AppearanceToggleTabProps extends HTMLAttributes<HTMLDivElement> {
    /** Solo iconos, tamaño reducido (para barras de navegación) */
    compact?: boolean;
}

export default function AppearanceToggleTab({ className = '', compact = false, ...props }: AppearanceToggleTabProps) {
    const { appearance, updateAppearance } = useAppearance();

    const tabs: { value: Appearance; icon: LucideIcon; label: string }[] = [
        { value: 'light', icon: Sun, label: 'Claro' },
        { value: 'dark', icon: Moon, label: 'Oscuro' },
        { value: 'system', icon: Monitor, label: 'Mismo del sistema' },
    ];

    return (
        <div
            role="radiogroup"
            aria-label="Apariencia"
            className={cn('inline-flex gap-1 rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800', compact && 'gap-0.5 p-0.5', className)}
            {...props}
        >
            {tabs.map(({ value, icon: Icon, label }) => (
                <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={appearance === value}
                    aria-label={label}
                    title={label}
                    onClick={() => updateAppearance(value)}
                    className={cn(
                        'flex items-center rounded-md transition-colors',
                        compact ? 'h-6 w-6 justify-center' : 'px-3.5 py-1.5',
                        appearance === value
                            ? 'bg-white shadow-xs dark:bg-neutral-700 dark:text-neutral-100'
                            : 'text-neutral-500 hover:bg-neutral-200/60 hover:text-black dark:text-neutral-400 dark:hover:bg-neutral-700/60',
                    )}
                >
                    <Icon className={cn('h-4 w-4', compact ? 'h-3.5 w-3.5' : '-ml-1')} />
                    {!compact && <span className="ml-1.5 text-sm">{label}</span>}
                </button>
            ))}
        </div>
    );
}
