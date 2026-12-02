import { Link } from '@inertiajs/react'
import { KeyRound, Save, Shield, UserRound } from 'lucide-react'

import { cn } from '@/lib/utils'
import { BentoCard, BentoGrid, CountPill, Field, FormActions, denseInput } from '@/presentation/components/bento/bento-ui'
import AdvancedPermissionSelector from '@/presentation/components/roles/AdvancedPermissionSelector'
import { Button } from '@/presentation/components/ui/button'
import { Checkbox } from '@/presentation/components/ui/checkbox'
import { Input } from '@/presentation/components/ui/input'

export interface UsuarioFormData {
    name: string
    usernick: string
    email: string
    password: string
    password_confirmation: string
    roles: number[]
    permissions: number[]
}

interface UsuarioFormProps {
    modo: 'crear' | 'editar'
    data: UsuarioFormData
    setData: <K extends keyof UsuarioFormData>(key: K, value: UsuarioFormData[K]) => void
    errors: Partial<Record<keyof UsuarioFormData | string, string>>
    processing: boolean
    isDirty?: boolean
    saved?: boolean
    roles: { id: number; name: string }[]
    permissions: Record<string, { id: number; name: string; description?: string | null }[]>
    /** Permisos que el usuario ya recibe por sus roles (solo informativo) */
    inheritedPermissions?: number[]
}

/** Campos + roles + permisos directos, compartido por Crear y Editar usuario. */
export function UsuarioForm({ modo, data, setData, errors, processing, isDirty, saved = false, roles, permissions, inheritedPermissions }: UsuarioFormProps) {
    const crear = modo === 'crear'

    const toggleRol = (id: number) => setData('roles', data.roles.includes(id) ? data.roles.filter((r) => r !== id) : [...data.roles, id])

    return (
        <BentoGrid>
            {/* Datos de la cuenta */}
            <BentoCard title="Datos de la cuenta" icon={UserRound} className="md:col-span-4" bodyClassName="grid gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Nombre completo" htmlFor="name" error={errors.name} required>
                        <Input id="name" className={denseInput} value={data.name} onChange={(e) => setData('name', e.target.value)} required autoFocus={crear} />
                    </Field>
                    <Field label="Usuario" htmlFor="usernick" error={errors.usernick} hint="Para iniciar sesión" required>
                        <div className="relative">
                            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-sm text-muted-foreground">@</span>
                            <Input
                                id="usernick"
                                className={`${denseInput} pl-6 font-mono`}
                                value={data.usernick}
                                onChange={(e) => setData('usernick', e.target.value)}
                                autoComplete="off"
                                required
                            />
                        </div>
                    </Field>
                </div>
                <Field label="Correo electrónico" htmlFor="email" error={errors.email} required={crear}>
                    <Input id="email" type="email" className={denseInput} value={data.email} onChange={(e) => setData('email', e.target.value)} required={crear} autoComplete="off" />
                </Field>
                <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                    <Field
                        label={crear ? 'Contraseña' : 'Nueva contraseña'}
                        htmlFor="password"
                        error={errors.password}
                        hint={crear ? 'Mínimo 8 caracteres' : 'Dejar vacío para mantener la actual'}
                        required={crear}
                    >
                        <Input id="password" type="password" className={denseInput} value={data.password} onChange={(e) => setData('password', e.target.value)} required={crear} autoComplete="new-password" />
                    </Field>
                    <Field label="Confirmar contraseña" htmlFor="password_confirmation" error={errors.password_confirmation} required={crear}>
                        <Input
                            id="password_confirmation"
                            type="password"
                            className={denseInput}
                            value={data.password_confirmation}
                            onChange={(e) => setData('password_confirmation', e.target.value)}
                            required={crear || data.password !== ''}
                            autoComplete="new-password"
                        />
                    </Field>
                </div>
            </BentoCard>

            {/* Roles */}
            <BentoCard
                title="Roles"
                icon={Shield}
                aside={<CountPill>{data.roles.length}/{roles.length}</CountPill>}
                className="md:col-span-2"
                bodyClassName="flex flex-col gap-2 p-2"
            >
                <div className="max-h-72 space-y-px overflow-y-auto">
                    {roles.map((role) => {
                        const marcado = data.roles.includes(role.id)
                        return (
                            <label
                                key={role.id}
                                htmlFor={`role-${role.id}`}
                                className={cn('flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-muted/60', marcado && 'bg-muted font-medium')}
                            >
                                <Checkbox id={`role-${role.id}`} checked={marcado} onCheckedChange={() => toggleRol(role.id)} className="size-3.5 [&_svg]:size-3" />
                                <span className="truncate">{role.name}</span>
                            </label>
                        )
                    })}
                </div>
                {errors.roles && <p className="px-2 text-xs text-red-600 dark:text-red-400">{errors.roles}</p>}
                {!crear && (
                    <p className="border-t px-2 pt-2 text-[11px] text-muted-foreground">Los permisos marcados como «rol» se actualizan al guardar los cambios de roles.</p>
                )}
            </BentoCard>

            {/* Permisos directos */}
            <AdvancedPermissionSelector
                title="Permisos directos (opcional)"
                selectedPermissions={data.permissions}
                onChange={(ids) => setData('permissions', ids)}
                permissionsData={permissions}
                inheritedPermissions={inheritedPermissions}
            />
            {errors.permissions && <p className="text-xs text-red-600 md:col-span-6 dark:text-red-400">{errors.permissions}</p>}

            <FormActions saved={saved}>
                <span className="mr-auto flex items-center gap-2 text-xs text-muted-foreground">
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>
                        <span className="font-mono tabular-nums">{data.roles.length}</span> roles · <span className="font-mono tabular-nums">{data.permissions.length}</span> permisos directos
                    </span>
                    {isDirty && !crear && (
                        <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Sin guardar</span>
                    )}
                </span>
                <Button type="button" variant="outline" size="sm" asChild>
                    <Link href="/usuarios">Cancelar</Link>
                </Button>
                <Button type="submit" size="sm" disabled={processing}>
                    <Save className="h-4 w-4" />
                    {processing ? 'Guardando…' : crear ? 'Crear usuario' : 'Guardar cambios'}
                </Button>
            </FormActions>
        </BentoGrid>
    )
}
