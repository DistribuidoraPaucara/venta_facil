import { useForm, Head } from '@inertiajs/react'
import React, { useMemo } from 'react'
import toast from 'react-hot-toast'

import AppLayout from '@/layouts/app-layout'
import { PageHeader } from '@/presentation/components/bento/bento-ui'
import { type BreadcrumbItem } from '@/types'
import { UsuarioForm, type UsuarioFormData } from './components/usuario-form'

interface User {
    id: number
    name: string
    usernick: string
    email: string
    roles: Array<{
        id: number
        name: string
        permissions?: Array<{ id: number; name: string }>
    }>
}

interface PageProps {
    user: User
    roles: { id: number; name: string }[]
    userRoles: number[]
    permissions: Record<string, { id: number; name: string; description?: string }[]>
    userPermissions: number[]
    [key: string]: unknown
}

export default function Edit({ user, roles, userRoles, permissions, userPermissions }: PageProps) {
    const breadcrumbs: BreadcrumbItem[] = [
        { title: 'Gestión de Usuarios', href: '/usuarios' },
        { title: user.name, href: `/usuarios/${user.id}` },
        { title: 'Editar', href: `/usuarios/${user.id}/edit` },
    ]

    const { data, setData, put, processing, errors, isDirty, recentlySuccessful } = useForm<UsuarioFormData>({
        name: user.name || '',
        usernick: user.usernick || '',
        email: user.email || '',
        password: '',
        password_confirmation: '',
        roles: userRoles || [],
        permissions: userPermissions || [],
    })

    // Permisos heredados por los roles actuales (cargados desde el controller)
    const heredados = useMemo(() => (user.roles || []).flatMap((r) => (r.permissions || []).map((p) => Number(p.id))), [user.roles])

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        put(`/usuarios/${user.id}`, {
            preserveScroll: true,
            onSuccess: () => toast.success('Usuario actualizado exitosamente.'),
            onError: () => toast.error('Ocurrió un error al actualizar el usuario.'),
        })
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Editar Usuario: ${user.name}`} />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={
                        <>
                            Editar usuario · <span className="font-mono">@{user.usernick}</span>
                        </>
                    }
                    description={user.name}
                />
                <UsuarioForm
                    modo="editar"
                    data={data}
                    setData={setData}
                    errors={errors}
                    processing={processing}
                    isDirty={isDirty}
                    saved={recentlySuccessful}
                    roles={roles}
                    permissions={permissions}
                    inheritedPermissions={heredados}
                />
            </form>
        </AppLayout>
    )
}
