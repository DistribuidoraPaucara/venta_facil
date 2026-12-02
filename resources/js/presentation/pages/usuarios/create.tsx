import { useForm, Head } from '@inertiajs/react'
import React from 'react'
import toast from 'react-hot-toast'

import AppLayout from '@/layouts/app-layout'
import { PageHeader } from '@/presentation/components/bento/bento-ui'
import { type BreadcrumbItem } from '@/types'
import { UsuarioForm, type UsuarioFormData } from './components/usuario-form'

interface PageProps {
    roles: { id: number; name: string }[]
    permissions: Record<string, { id: number; name: string; description?: string }[]>
    [key: string]: unknown
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Gestión de Usuarios', href: '/usuarios' },
    { title: 'Crear Usuario', href: '/usuarios/create' },
]

export default function Create({ roles, permissions }: PageProps) {
    const { data, setData, post, processing, errors, reset } = useForm<UsuarioFormData>({
        name: '',
        usernick: '',
        email: '',
        password: '',
        password_confirmation: '',
        roles: [],
        permissions: [],
    })

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        post('/usuarios', {
            onSuccess: () => {
                reset()
                toast.success('Usuario creado exitosamente.')
            },
            onError: () => toast.error('Ocurrió un error al crear el usuario.'),
        })
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Crear Usuario" />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader title="Crear usuario" description="Datos de acceso, roles y permisos adicionales" />
                <UsuarioForm modo="crear" data={data} setData={setData} errors={errors} processing={processing} roles={roles} permissions={permissions} />
            </form>
        </AppLayout>
    )
}
