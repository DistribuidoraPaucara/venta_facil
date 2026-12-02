import * as LucideIcons from 'lucide-react';
import type { LucideIcon, LucideProps } from 'lucide-react';

// Mismo mecanismo que app-sidebar.tsx: el nombre guardado en BD (ej. "Package") es el export de lucide-react.
const iconMap = LucideIcons as unknown as Record<string, LucideIcon>;

export function resolverIcono(nombre?: string | null): LucideIcon | null {
    if (!nombre) return null;
    const Icon = iconMap[nombre];
    return typeof Icon === 'object' || typeof Icon === 'function' ? Icon : null;
}

/** Dibuja el ícono Lucide por nombre; si no existe, muestra un cuadrado punteado. */
export function ModuloIcon({ nombre, ...props }: { nombre?: string | null } & LucideProps) {
    const Icon = resolverIcono(nombre) ?? LucideIcons.SquareDashed;
    return <Icon {...props} />;
}
