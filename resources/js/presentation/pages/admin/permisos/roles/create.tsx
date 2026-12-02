import { Link, useForm, Head } from '@inertiajs/react'
import React from 'react'
import toast from 'react-hot-toast'
import { Info, Save, Shield } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import { BentoCard, BentoGrid, Field, FormActions, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui'
import AdvancedPermissionSelector from '@/presentation/components/roles/AdvancedPermissionSelector'
import { Button } from '@/presentation/components/ui/button'
import { Input } from '@/presentation/components/ui/input'
import { type BreadcrumbItem } from '@/types'
import type { Permission } from '@/domain/entities/admin-permisos'
import { rolesService } from '@/infrastructure/services/roles.service'

interface PermissionGroup {
    [key: string]: Permission[]
}

interface PageProps {
    permissions: PermissionGroup
    [key: string]: unknown
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Roles', href: '/roles' },
    { title: 'Crear Rol', href: '/roles/create' },
]

export default function Create({ permissions }: PageProps) {
    const { data, setData, post, processing, errors, reset } = useForm({
        name: '',
        guard_name: 'web',
        permissions: [] as number[],
    })

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        post(rolesService.storeUrl(), {
            onSuccess: () => {
                reset()
                toast.success('Rol creado exitosamente.')
            },
            onError: () => toast.error('Error al crear el rol.'),
        })
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Crear Rol" />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader title="Crear rol" description="Define el nombre del rol y marca los permisos que tendrá" />

                <BentoGrid>
                    <BentoCard title="Información del rol" icon={Shield} className="md:col-span-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Nombre del rol" htmlFor="name" error={errors.name} required>
                                <Input
                                    id="name"
                                    className={denseInput}
                                    value={data.name}
                                    onChange={(e) => setData('name', e.target.value)}
                                    placeholder="Ej: Vendedor, Supervisor…"
                                    required
                                    autoFocus
                                />
                            </Field>
                            <Field label="Guard" htmlFor="guard_name" error={errors.guard_name} hint="Normalmente “web”" required>
                                <Input
                                    id="guard_name"
                                    className={`${denseInput} font-mono`}
                                    value={data.guard_name}
                                    onChange={(e) => setData('guard_name', e.target.value)}
                                    placeholder="web"
                                    required
                                />
                            </Field>
                        </div>
                    </BentoCard>

                    <BentoCard title="Consejo" icon={Info} className="md:col-span-2">
                        <p className="text-xs text-muted-foreground">
                            Asigna solo los permisos necesarios. Para partir de un rol existente, créalo vacío y luego usa <span className="font-medium text-foreground">Copiar desde</span> o{' '}
                            <span className="font-medium text-foreground">Aplicar plantilla</span> al editarlo.
                        </p>
                        {errors.permissions && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{errors.permissions}</p>}
                    </BentoCard>

                    <AdvancedPermissionSelector
                        selectedPermissions={data.permissions}
                        onChange={(ids) => setData('permissions', ids)}
                        permissionsData={permissions}
                    />

                    <FormActions saved={false}>
                        <span className="mr-auto text-xs text-muted-foreground">
                            <span className="font-mono tabular-nums">{data.permissions.length}</span> permisos seleccionados
                        </span>
                        <Button type="button" variant="outline" size="sm" asChild>
                            <Link href={rolesService.indexUrl()}>Cancelar</Link>
                        </Button>
                        <Button type="submit" size="sm" disabled={processing}>
                            <Save className="h-4 w-4" />
                            {processing ? 'Creando…' : 'Crear rol'}
                        </Button>
                    </FormActions>
                </BentoGrid>
            </form>
        </AppLayout>
    )
}
