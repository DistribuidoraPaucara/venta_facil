import React, { useState, type ReactNode } from 'react';
import { Eye, KeyRound, Palette, Save, SlidersHorizontal, Type } from 'lucide-react';

import { cn } from '@/lib/utils';
import { type ModuloSidebar, type ModuloFormData } from '@/domain/entities/admin-permisos';
import { BentoCard, BentoGrid, Field, FormActions, denseInput } from '@/presentation/components/bento/bento-ui';
import { PermisosMultiSelect } from '@/presentation/components/forms/permisos-multi-select';
import { ModuloIcon, resolverIcono } from '@/presentation/components/modulo-icon';
import { Button } from '@/presentation/components/ui/button';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';

const iconosDisponibles = [
    'Package', 'Boxes', 'Users', 'Truck', 'Wallet', 'CreditCard',
    'ShoppingCart', 'TrendingUp', 'BarChart3', 'Settings',
    'FolderTree', 'Tags', 'Ruler', 'DollarSign', 'Building2',
    'ClipboardList', 'Home', 'FileText', 'Calculator', 'Archive',
    'Activity', 'AlertCircle', 'Bell', 'Calendar', 'Camera',
    'Check', 'Clock', 'Cloud', 'Database', 'Download'
];

interface ModuloFormProps {
    data: ModuloFormData;
    errors: Record<string, string>;
    processing: boolean;
    onSubmit: (e: React.FormEvent) => void;
    onChange: <K extends keyof ModuloFormData>(key: K, value: ModuloFormData[K]) => void;
    onCancel?: () => void;
    submitLabel: string;
    modulosPadre: ModuloSidebar[];
    /** Tarjetas extra para la columna derecha (información, usuarios con acceso…) */
    aside?: ReactNode;
    isDirty?: boolean;
    saved?: boolean;
}

const selectCls = 'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none';

export function ModuloForm({ data, errors, processing, onSubmit, onChange, onCancel, submitLabel, modulosPadre, aside, isDirty, saved = false }: ModuloFormProps) {
    const [iconoLibre, setIconoLibre] = useState(!iconosDisponibles.includes(data.icono));
    const iconoValido = resolverIcono(data.icono) !== null;

    return (
        <form onSubmit={onSubmit}>
            <BentoGrid>
                {/* Columna principal */}
                <div className="flex flex-col gap-3 md:col-span-4">
                    <BentoCard title="General" icon={Type} bodyClassName="grid gap-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Título" htmlFor="titulo" error={errors.titulo} required>
                                <Input id="titulo" className={denseInput} value={data.titulo} onChange={(e) => onChange('titulo', e.target.value)} required autoFocus={!data.titulo} />
                            </Field>
                            <Field label="Ruta" htmlFor="ruta" error={errors.ruta} hint="Ej: /inventario o /inventario/productos" required>
                                <Input id="ruta" className={`${denseInput} font-mono`} value={data.ruta} onChange={(e) => onChange('ruta', e.target.value)} placeholder="/ejemplo" required />
                            </Field>
                        </div>
                        <Field label="Descripción" htmlFor="descripcion" error={errors.descripcion}>
                            <Textarea
                                id="descripcion"
                                className="min-h-14 text-sm"
                                value={data.descripcion}
                                onChange={(e) => onChange('descripcion', e.target.value)}
                                placeholder="Opcional"
                                rows={2}
                            />
                        </Field>
                    </BentoCard>

                    <BentoCard title="Ubicación en el menú" icon={SlidersHorizontal} bodyClassName="grid gap-3">
                        <div className="grid gap-3 sm:grid-cols-3">
                            <Field label="Tipo" htmlFor="tipo">
                                <div id="tipo" role="radiogroup" className="inline-flex h-8 items-center rounded-md border p-0.5">
                                    {[
                                        { v: false, l: 'Principal' },
                                        { v: true, l: 'Submódulo' },
                                    ].map((o) => (
                                        <button
                                            key={o.l}
                                            type="button"
                                            role="radio"
                                            aria-checked={data.es_submenu === o.v}
                                            onClick={() => onChange('es_submenu', o.v)}
                                            className={cn(
                                                'h-full flex-1 rounded px-2.5 text-xs transition-colors',
                                                data.es_submenu === o.v ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
                                            )}
                                        >
                                            {o.l}
                                        </button>
                                    ))}
                                </div>
                            </Field>
                            <Field label="Módulo padre" htmlFor="modulo_padre_id" error={errors.modulo_padre_id} required={data.es_submenu}>
                                <select
                                    id="modulo_padre_id"
                                    value={data.modulo_padre_id}
                                    onChange={(e) => onChange('modulo_padre_id', e.target.value)}
                                    disabled={!data.es_submenu}
                                    required={data.es_submenu}
                                    className={cn(selectCls, !data.es_submenu && 'opacity-50')}
                                >
                                    <option value="">{data.es_submenu ? 'Seleccionar…' : 'No aplica'}</option>
                                    {modulosPadre.map((m) => (
                                        <option key={m.id} value={m.id.toString()}>
                                            {m.titulo}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Orden" htmlFor="orden" error={errors.orden} hint="Menor = más arriba" required>
                                <Input
                                    id="orden"
                                    type="number"
                                    min="1"
                                    className={`${denseInput} font-mono tabular-nums`}
                                    value={data.orden}
                                    onChange={(e) => onChange('orden', parseInt(e.target.value) || 1)}
                                    required
                                />
                            </Field>
                        </div>
                    </BentoCard>

                    <BentoCard title="Apariencia" icon={Palette} bodyClassName="grid gap-3">
                        <div>
                            <div className="mb-1.5 flex items-center justify-between">
                                <span className="text-xs font-medium text-muted-foreground">Ícono</span>
                                <button type="button" onClick={() => setIconoLibre((v) => !v)} className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                                    {iconoLibre ? 'Elegir de la lista' : 'Escribir otro nombre de Lucide'}
                                </button>
                            </div>
                            {iconoLibre ? (
                                <div className="flex items-center gap-2">
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border">
                                        <ModuloIcon nombre={data.icono} className="h-4 w-4" />
                                    </span>
                                    <Input className={`${denseInput} font-mono`} value={data.icono} onChange={(e) => onChange('icono', e.target.value)} placeholder="Ej: Warehouse" aria-label="Nombre del ícono" />
                                    {!iconoValido && data.icono && <span className="shrink-0 text-[11px] text-amber-700 dark:text-amber-400">No existe en Lucide</span>}
                                </div>
                            ) : (
                                <div role="radiogroup" aria-label="Ícono" className="grid grid-cols-8 gap-1 sm:grid-cols-10">
                                    {iconosDisponibles.map((nombre) => (
                                        <button
                                            key={nombre}
                                            type="button"
                                            role="radio"
                                            aria-checked={data.icono === nombre}
                                            aria-label={nombre}
                                            title={nombre}
                                            onClick={() => onChange('icono', nombre)}
                                            className={cn(
                                                'flex aspect-square items-center justify-center rounded-md border transition-colors',
                                                data.icono === nombre ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:border-foreground/40 hover:text-foreground',
                                            )}
                                        >
                                            <ModuloIcon nombre={nombre} className="h-4 w-4" />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Categoría" htmlFor="categoria" error={errors.categoria}>
                                <Input id="categoria" className={denseInput} value={data.categoria} onChange={(e) => onChange('categoria', e.target.value)} placeholder="Inventario, Comercial…" />
                            </Field>
                            <Field label="Color (opcional)" htmlFor="color" error={errors.color}>
                                <div className="flex items-center gap-2">
                                    <input
                                        id="color"
                                        type="color"
                                        value={data.color || '#64748b'}
                                        onChange={(e) => onChange('color', e.target.value)}
                                        className="h-8 w-10 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
                                    />
                                    <span className="font-mono text-xs text-muted-foreground">{data.color || 'sin color'}</span>
                                    {data.color && (
                                        <button type="button" onClick={() => onChange('color', '')} className="ml-auto text-[11px] text-muted-foreground hover:text-foreground">
                                            Quitar
                                        </button>
                                    )}
                                </div>
                            </Field>
                        </div>
                    </BentoCard>

                    <BentoCard title="Acceso" icon={KeyRound} bodyClassName="grid gap-3">
                        <Field
                            label="Permisos requeridos"
                            htmlFor="permisos"
                            error={errors.permisos}
                            hint={data.permisos.length === 0 ? 'Sin permisos: el módulo es visible para todos los usuarios.' : 'Lo ven los usuarios con alguno de estos permisos.'}
                        >
                            <PermisosMultiSelect value={data.permisos} onChange={(permisos) => onChange('permisos', permisos)} placeholder="Selecciona permisos…" />
                        </Field>
                        <div className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-3">
                            <label htmlFor="activo" className="flex cursor-pointer items-center gap-2 text-sm">
                                <Checkbox id="activo" checked={data.activo} onCheckedChange={(c) => onChange('activo', c === true)} />
                                Módulo activo
                            </label>
                            <label htmlFor="visible_dashboard" className="flex cursor-pointer items-center gap-2 text-sm">
                                <Checkbox id="visible_dashboard" checked={data.visible_dashboard} onCheckedChange={(c) => onChange('visible_dashboard', c === true)} />
                                Visible en dashboard
                            </label>
                        </div>
                    </BentoCard>
                </div>

                {/* Columna lateral */}
                <div className="flex flex-col gap-3 md:col-span-2">
                    <BentoCard title="Vista previa" icon={Eye} description="Así aparecerá en la barra lateral">
                        <div className="rounded-md border bg-sidebar p-1.5">
                            <div className={cn('flex h-8 items-center gap-2 rounded-md px-2 text-sm', data.activo ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'opacity-50')}>
                                <span style={data.color ? { color: data.color } : undefined}>
                                    <ModuloIcon nombre={data.icono} className="h-4 w-4" />
                                </span>
                                <span className="truncate">{data.titulo || 'Título del módulo'}</span>
                            </div>
                            {data.es_submenu && (
                                <p className="mt-1 px-2 text-[11px] text-muted-foreground">
                                    dentro de «{modulosPadre.find((m) => m.id.toString() === data.modulo_padre_id)?.titulo ?? '…'}»
                                </p>
                            )}
                        </div>
                        {!data.activo && <p className="mt-2 text-[11px] text-muted-foreground">Inactivo: no se mostrará en el menú.</p>}
                    </BentoCard>
                    {aside}
                </div>

                <FormActions saved={saved}>
                    {isDirty && (
                        <span className="mr-auto rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Sin guardar</span>
                    )}
                    {onCancel && (
                        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
                            Cancelar
                        </Button>
                    )}
                    <Button type="submit" size="sm" disabled={processing}>
                        <Save className="h-4 w-4" />
                        {processing ? 'Guardando…' : submitLabel}
                    </Button>
                </FormActions>
            </BentoGrid>
        </form>
    );
}
