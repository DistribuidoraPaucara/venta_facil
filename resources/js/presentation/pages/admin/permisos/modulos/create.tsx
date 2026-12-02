import { useForm, Head, router } from '@inertiajs/react'
import React from 'react'
import toast from 'react-hot-toast'
import { Info, Lightbulb } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import { BentoCard, KeyValueList, PageHeader } from '@/presentation/components/bento/bento-ui'
import { ModuloForm } from '@/presentation/pages/ModulosSidebar/ModuloForm'
import { type BreadcrumbItem } from '@/types'
import { type ModuloSidebar, type ModuloFormData } from '@/domain/entities/admin-permisos'
import { modulosService } from '@/infrastructure/services/modulos.service'

interface PageProps {
    modulosPadre: ModuloSidebar[]
    totalModulos?: number
    [key: string]: unknown
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Centro de Permisos', href: '/admin/permisos' },
    { title: 'Módulos del Sidebar', href: '/modulos-sidebar' },
    { title: 'Crear Módulo', href: '/modulos-sidebar/create' },
]

const tips = [
    'El orden define la posición en el menú (menor = más arriba).',
    'Un submódulo siempre necesita un módulo padre.',
    'Sin permisos, el módulo lo ve cualquier usuario.',
    'Marca «Visible en dashboard» solo en módulos clave.',
]

export default function Create({ modulosPadre, totalModulos = 0 }: PageProps) {
    const { data, setData, post, processing, errors } = useForm<ModuloFormData>({
        titulo: '',
        ruta: '',
        icono: 'Package',
        descripcion: '',
        orden: 1,
        activo: true,
        es_submenu: false,
        modulo_padre_id: '',
        categoria: '',
        visible_dashboard: false,
        permisos: [],
        color: '',
    })

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        post(modulosService.storeUrl(), {
            onSuccess: () => {
                toast.success('Módulo creado exitosamente.')
                router.visit(modulosService.indexUrl())
            },
            onError: () => toast.error('Error al crear el módulo.'),
        })
    }

    const handleChange = <K extends keyof ModuloFormData>(key: K, value: ModuloFormData[K]) => {
        // @ts-expect-error - Inertia's setData has strict typing that doesn't accept optional field types
        // but in practice we never pass undefined values
        setData(key, value)
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Crear Módulo" />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader title="Crear módulo" description="Nuevo ítem de la barra lateral: ruta, ubicación, apariencia y acceso" />

                <ModuloForm
                    data={data}
                    errors={errors}
                    processing={processing}
                    onSubmit={handleSubmit}
                    onChange={handleChange}
                    onCancel={() => router.visit(modulosService.indexUrl())}
                    submitLabel="Crear módulo"
                    modulosPadre={modulosPadre}
                    aside={
                        <>
                            <BentoCard title="Resumen" icon={Info}>
                                <KeyValueList
                                    items={[
                                        { label: 'Módulos existentes', value: totalModulos, mono: true },
                                        { label: 'Módulos principales', value: modulosPadre.length, mono: true },
                                    ]}
                                />
                            </BentoCard>
                            <BentoCard title="Consejos" icon={Lightbulb}>
                                <ul className="space-y-1.5 text-xs text-muted-foreground">
                                    {tips.map((t) => (
                                        <li key={t} className="flex gap-2">
                                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                                            {t}
                                        </li>
                                    ))}
                                </ul>
                            </BentoCard>
                        </>
                    }
                />
            </div>
        </AppLayout>
    )
}
