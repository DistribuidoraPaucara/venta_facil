// Domain: Usuarios
import type { Id } from './shared';
import type { BaseEntity } from './generic';

export interface Permission extends BaseEntity {
    id: Id;
    name: string;
}

export interface Role extends BaseEntity {
    id: Id;
    name: string;
    permissions: Permission[];
}

export interface Usuario extends BaseEntity {
    id: Id;
    name: string;
    usernick: string;
    email: string;
    created_at: string;
    updated_at: string;
    roles: Role[];
    permissions: Permission[];
    activo?: boolean;
    can_access_web?: boolean;
    can_access_mobile?: boolean;
    /** Ruta relativa en el disco public (ej. usuarios/abc.png) */
    foto_perfil?: string | null;
}

// =============== PAGE PROPS ===============

export interface UsersIndexPageProps {
    users: {
        data: Usuario[];
        links: Array<{
            url: string | null;
            label: string;
            active: boolean;
        }>;
        // Paginador de Laravel: totales en la raíz (o en meta si pasa por un Resource)
        total?: number;
        from?: number;
        to?: number;
        meta?: {
            current_page: number;
            from: number;
            last_page: number;
            per_page: number;
            to: number;
            total: number;
        };
    };
    roles: Role[];
    filters: {
        search?: string;
        role?: string;
    };
    [key: string]: unknown;
}

export interface UsersShowPageProps {
    user: Usuario;
    [key: string]: unknown;
}
