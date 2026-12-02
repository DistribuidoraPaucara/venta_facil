import { useForm, Head, Link, router } from '@inertiajs/react'
import React from 'react'
import toast from 'react-hot-toast'
import { CornerDownRight, Info, ListTree, Shield, Users } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import { BentoCard, CountPill, KeyValueList, PageHeader } from '@/presentation/components/bento/bento-ui'
import { ModuloIcon } from '@/presentation/components/modulo-icon'
import { ModuloForm } from '@/presentation/pages/ModulosSidebar/ModuloForm'
import { type BreadcrumbItem } from '@/types'
import { type ModuloSidebar, type ModuloFormData } from '@/domain/entities/admin-permisos'
import { modulosService } from '@/infrastructure/services/modulos.service'

interface UsuarioAcceso {
    id: number
    name: string
    email: string
    directo: boolean
    roles: string[]
    tipoAcceso: string
}

interface PageProps {
    modulo: ModuloSidebar
    modulosPadre: ModuloSidebar[]
    submodulos?: ModuloSidebar[]
    usuariosConAcceso?: UsuarioAcceso[]
    totalUsuariosAcceso?: number
    permisoRequerido?: string
    [key: string]: unknown
}

const fecha = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('es-BO') : undefined)

export default function Edit({ modulo, modulosPadre, submodulos = [], usuariosConAcceso = [], totalUsuariosAcceso = 0, permisoRequerido = 'admin.config' }: PageProps) {
    const breadcrumbs: BreadcrumbItem[] = [
        { title: 'Centro de Permisos', href: '/admin/permisos' },
        { title: 'Módulos del Sidebar', href: '/modulos-sidebar' },
        { title: modulo.titulo, href: modulosService.editUrl(modulo.id) },
    ]

    const { data, setData, put, processing, errors, isDirty } = useForm<ModuloFormData>({
        titulo: modulo.titulo,
        ruta: modulo.ruta,
        icono: modulo.icono || 'Package',
        descripcion: modulo.descripcion || '',
        orden: modulo.orden,
        activo: modulo.activo,
        es_submenu: modulo.es_submenu,
        modulo_padre_id: modulo.modulo_padre_id?.toString() || '',
        categoria: modulo.categoria || '',
        visible_dashboard: modulo.visible_dashboard || false,
        permisos: modulo.permisos || [],
        color: modulo.color || '',
    })

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        put(modulosService.updateUrl(modulo.id), {
            onSuccess: () => {
                toast.success('Módulo actualizado exitosamente.')
                router.visit(modulosService.indexUrl())
            },
            onError: () => toast.error('Error al actualizar el módulo.'),
        })
    }

    const handleChange = <K extends keyof ModuloFormData>(key: K, value: ModuloFormData[K]) => {
        // @ts-expect-error - Inertia's setData has strict typing that doesn't accept optional field types
        // but in practice we never pass undefined values
        setData(key, value)
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Editar Módulo: ${modulo.titulo}`} />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={
                        <span className="flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-md border bg-muted/50" style={modulo.color ? { color: modulo.color } : undefined}>
                                <ModuloIcon nombre={modulo.icono} className="h-4 w-4" />
                            </span>
                            Editar módulo · {modulo.titulo}
                        </span>
                    }
                    description={<span className="font-mono">{modulo.ruta}</span>}
                />

                <ModuloForm
                    data={data}
                    errors={errors}
                    processing={processing}
                    onSubmit={handleSubmit}
                    onChange={handleChange}
                    onCancel={() => router.visit(modulosService.indexUrl())}
                    submitLabel="Guardar cambios"
                    modulosPadre={modulosPadre.filter((m) => m.id !== modulo.id)}
                    isDirty={isDirty}
                    aside={
                        <>
                            <BentoCard title="Información" icon={Info}>
                                <KeyValueList
                                    items={[
                                        { label: 'ID', value: modulo.id, mono: true },
                                        { label: 'Tipo', value: modulo.es_submenu ? 'Submódulo' : 'Principal' },
                                        { label: 'Padre', value: modulo.padre?.titulo },
                                        { label: 'Creado', value: fecha(modulo.created_at), mono: true },
                                        { label: 'Actualizado', value: fecha(modulo.updated_at), mono: true },
                                    ]}
                                />
                            </BentoCard>

                            <BentoCard
                                title="Usuarios con acceso"
                                icon={Users}
                                aside={<CountPill>{totalUsuariosAcceso}</CountPill>}
                                description={
                                    <>
                                        Permiso: <code className="rounded bg-muted px-1 font-mono">{permisoRequerido}</code>
                                    </>
                                }
                                bodyClassName="p-0"
                            >
                                {usuariosConAcceso.length > 0 ? (
                                    <ul className="max-h-80 divide-y overflow-y-auto">
                                        {usuariosConAcceso.map((u) => (
                                            <li key={u.id} className="px-4 py-1.5">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="truncate text-xs font-medium">{u.name}</span>
                                                    {u.directo && <span className="rounded border border-foreground/30 px-1 text-[10px] font-medium">Directo</span>}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                                                    <span className="truncate">{u.email}</span>
                                                    {u.roles.map((r) => (
                                                        <span key={r} className="inline-flex items-center gap-0.5 rounded border px-1">
                                                            <Shield className="h-2.5 w-2.5" />
                                                            {r}
                                                        </span>
                                                    ))}
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="px-4 py-3 text-xs text-amber-800 dark:text-amber-300">Ningún usuario tiene acceso a esta ruta.</p>
                                )}
                            </BentoCard>

                            {!modulo.es_submenu && (
                                <BentoCard title="Submódulos" icon={ListTree} aside={<CountPill>{submodulos.length}</CountPill>} bodyClassName="p-0">
                                    {submodulos.length > 0 ? (
                                        <ul className="divide-y">
                                            {submodulos.map((sub) => (
                                                <li key={sub.id}>
                                                    <Link href={modulosService.editUrl(sub.id)} className="flex items-center gap-2 px-4 py-1.5 text-xs hover:bg-muted/40">
                                                        <CornerDownRight className="h-3 w-3 text-muted-foreground" />
                                                        <ModuloIcon nombre={sub.icono} className="h-3.5 w-3.5 text-muted-foreground" />
                                                        <span className="flex-1 truncate font-medium">{sub.titulo}</span>
                                                        {!sub.activo && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">Inactivo</span>}
                                                    </Link>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="px-4 py-3 text-xs text-muted-foreground">Este módulo aún no tiene submódulos.</p>
                                    )}
                                </BentoCard>
                            )}
                        </>
                    }
                />
            </div>
        </AppLayout>
    )
}
