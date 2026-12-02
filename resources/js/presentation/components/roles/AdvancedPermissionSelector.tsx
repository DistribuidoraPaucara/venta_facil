import React, { useState, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronRight, KeyRound, Search, X } from 'lucide-react';
import axios from 'axios';

import { cn } from '@/lib/utils';
import { BentoCard } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import { Input } from '@/presentation/components/ui/input';

interface Permission {
    id: number | string;
    name: string;
    description?: string | null;
}

interface PermissionGroup {
    [module: string]: Permission[];
}

interface AdvancedPermissionSelectorProps {
    selectedPermissions: number[];
    onChange: (permissions: number[]) => void;
    disabled?: boolean;
    showStats?: boolean;
    permissionsData?: PermissionGroup; // Props para pasar permisos del servidor
    /** Título de la tarjeta (por defecto "Permisos") */
    title?: string;
    /** Permisos que ya vienen por otra vía (ej. roles del usuario): se muestran marcados y bloqueados */
    inheritedPermissions?: number[];
}

/** Parte de la acción del permiso ("ventas.create" → "create"). */
const accion = (name: string) => {
    const i = name.indexOf('.');
    return i > 0 ? name.slice(i + 1) : name;
};

export default function AdvancedPermissionSelector({
    selectedPermissions,
    onChange,
    disabled = false,
    showStats = true,
    permissionsData,
    title = 'Permisos',
    inheritedPermissions,
}: AdvancedPermissionSelectorProps) {
    const heredados = useMemo(() => new Set(inheritedPermissions ?? []), [inheritedPermissions]);
    const [permissions, setPermissions] = useState<PermissionGroup>(permissionsData || {});
    const [searchTerm, setSearchTerm] = useState('');
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
    const [soloSeleccionados, setSoloSeleccionados] = useState(false);
    const [loading, setLoading] = useState(!permissionsData);

    // Cargar permisos agrupados (si no viene como props)
    useEffect(() => {
        if (permissionsData) {
            setPermissions(permissionsData);
            setLoading(false);
            return;
        }

        const cargarPermisos = async () => {
            try {
                const response = await axios.get('/roles-data/permissions-grouped');
                setPermissions(response.data);
            } catch (error) {
                console.error('Error cargando permisos:', error);
            } finally {
                setLoading(false);
            }
        };

        cargarPermisos();
    }, [permissionsData]);

    const seleccionados = useMemo(() => new Set(selectedPermissions), [selectedPermissions]);

    // Filtrar por búsqueda y/o "solo seleccionados"
    const filteredPermissions = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q && !soloSeleccionados) return permissions;

        const filtered: PermissionGroup = {};
        Object.entries(permissions).forEach(([module, perms]) => {
            const moduloCoincide = q && module.toLowerCase().includes(q);
            const filteredPerms = perms.filter((p) => {
                if (soloSeleccionados && !seleccionados.has(Number(p.id))) return false;
                if (!q || moduloCoincide) return true;
                return p.name.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q);
            });
            if (filteredPerms.length > 0) filtered[module] = filteredPerms;
        });
        return filtered;
    }, [permissions, searchTerm, soloSeleccionados, seleccionados]);

    const stats = useMemo(() => {
        const total = Object.values(permissions).reduce((sum, perms) => sum + perms.length, 0);
        const selected = selectedPermissions.length;
        const percentage = total > 0 ? Math.round((selected / total) * 100) : 0;
        const modulos = Object.keys(permissions).length;
        const modulosConAcceso = Object.values(permissions).filter((perms) => perms.some((p) => seleccionados.has(Number(p.id)))).length;
        return { total, selected, percentage, modulos, modulosConAcceso };
    }, [permissions, selectedPermissions, seleccionados]);

    const handlePermissionChange = (permissionId: number, checked: boolean) => {
        if (checked) onChange([...selectedPermissions, permissionId]);
        else onChange(selectedPermissions.filter((id) => id !== permissionId));
    };

    /** Marca/desmarca todos los permisos visibles del módulo. */
    const handleSelectAll = (module: string) => {
        const ids = (filteredPermissions[module] ?? []).map((p) => Number(p.id)).filter((id) => !heredados.has(id));
        const allSelected = ids.every((id) => seleccionados.has(id));
        if (allSelected) {
            onChange(selectedPermissions.filter((id) => !ids.includes(id)));
        } else {
            onChange([...new Set([...selectedPermissions, ...ids])]);
        }
    };

    const toggleModule = (module: string) => {
        setCollapsed((prev) => {
            const next = new Set(prev);
            if (next.has(module)) next.delete(module);
            else next.add(module);
            return next;
        });
    };

    const modulosVisibles = Object.keys(filteredPermissions);
    const todoColapsado = modulosVisibles.length > 0 && modulosVisibles.every((m) => collapsed.has(m));

    if (loading) {
        return (
            <BentoCard title={title} icon={KeyRound}>
                <div className="space-y-2">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />
                    ))}
                </div>
            </BentoCard>
        );
    }

    return (
        <BentoCard
            title={title}
            description={`${stats.modulos} módulos · ${stats.total} permisos${heredados.size ? ` · ${heredados.size} heredados de roles` : ''}`}
            icon={KeyRound}
            bodyClassName="p-0"
            aside={
                showStats && (
                    <div className="flex items-center gap-2" title={`${stats.percentage}% del total`}>
                        <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-muted sm:block" aria-hidden>
                            <div className="h-full rounded-full bg-foreground/70 transition-all" style={{ width: `${stats.percentage}%` }} />
                        </div>
                        <span className="font-mono text-xs tabular-nums">
                            <span className="font-semibold">{stats.selected}</span>
                            <span className="text-muted-foreground">/{stats.total}</span>
                        </span>
                    </div>
                )
            }
        >
            {/* Barra de herramientas */}
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2">
                <div className="relative min-w-48 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        placeholder="Buscar módulo, permiso o descripción…"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="h-7 bg-background pl-7 text-xs"
                        disabled={disabled}
                        aria-label="Buscar permisos"
                    />
                    {searchTerm && (
                        <button type="button" onClick={() => setSearchTerm('')} className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Limpiar búsqueda">
                            <X className="size-3.5 [&_svg]:size-3" />
                        </button>
                    )}
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
                    <Checkbox checked={soloSeleccionados} onCheckedChange={(c) => setSoloSeleccionados(c === true)} className="size-3.5 [&_svg]:size-3" />
                    Solo seleccionados
                </label>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setCollapsed(todoColapsado ? new Set() : new Set(modulosVisibles))}
                >
                    {todoColapsado ? 'Expandir todo' : 'Contraer todo'}
                </Button>
                {showStats && (
                    <span className="text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">{stats.modulosConAcceso}</span> módulos con acceso
                    </span>
                )}
            </div>

            {modulosVisibles.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {searchTerm ? `Ningún permiso coincide con "${searchTerm}".` : 'No hay permisos seleccionados.'}
                </p>
            ) : (
                <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
                    {Object.entries(filteredPermissions).map(([module, modulePerms]) => {
                        const ids = modulePerms.map((p) => Number(p.id));
                        const selected = ids.filter((id) => seleccionados.has(id) || heredados.has(id)).length;
                        const total = ids.length;
                        const estado: boolean | 'indeterminate' = selected === 0 ? false : selected === total ? true : 'indeterminate';
                        const abierto = !collapsed.has(module);

                        return (
                            <div key={module} className={cn('self-start rounded-md border bg-card', selected > 0 && 'border-foreground/25')}>
                                <div className="flex items-center gap-2 px-2.5 py-1.5">
                                    <Checkbox
                                        checked={estado}
                                        onCheckedChange={() => handleSelectAll(module)}
                                        disabled={disabled}
                                        aria-label={`Seleccionar todos los permisos de ${module}`}
                                        className="size-3.5 [&_svg]:size-3"
                                    />
                                    <button type="button" onClick={() => toggleModule(module)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" aria-expanded={abierto}>
                                        {abierto ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                                        <span className="truncate font-mono text-xs font-medium">{module}</span>
                                    </button>
                                    <span className={cn('font-mono text-[11px] tabular-nums', selected ? 'text-foreground' : 'text-muted-foreground')}>
                                        {selected}/{total}
                                    </span>
                                </div>

                                {abierto && (
                                    <ul className="max-h-64 overflow-y-auto border-t py-1">
                                        {modulePerms.map((permission) => {
                                            const permId = Number(permission.id);
                                            const heredado = heredados.has(permId);
                                            const marcado = heredado || seleccionados.has(permId);
                                            return (
                                                <li key={permission.id}>
                                                    <label
                                                        htmlFor={`permission-${permission.id}`}
                                                        className={cn(
                                                            'flex cursor-pointer items-start gap-2 px-2.5 py-1 hover:bg-muted/50',
                                                            (disabled || heredado) && 'cursor-not-allowed',
                                                            disabled && 'opacity-60',
                                                        )}
                                                        title={heredado ? `${permission.name} · heredado de un rol` : permission.name}
                                                    >
                                                        <Checkbox
                                                            id={`permission-${permission.id}`}
                                                            checked={marcado}
                                                            onCheckedChange={(checked) => handlePermissionChange(permId, checked === true)}
                                                            disabled={disabled || heredado}
                                                            className="mt-0.5 size-3.5 [&_svg]:size-3"
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className={cn('block truncate font-mono text-xs', marcado ? 'text-foreground' : 'text-muted-foreground')}>
                                                                {accion(permission.name)}
                                                                {heredado && <span className="ml-1.5 rounded border px-1 font-sans text-[10px] text-muted-foreground">rol</span>}
                                                            </span>
                                                            {permission.description && <span className="block truncate text-[11px] text-muted-foreground">{permission.description}</span>}
                                                        </span>
                                                    </label>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </BentoCard>
    );
}
