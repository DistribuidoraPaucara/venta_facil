import { Link, useForm, Head, router } from '@inertiajs/react'
import React, { useState } from 'react'
import toast from 'react-hot-toast'
import axios from 'axios'
import { Copy, Database, History, Save, Shield, Wrench } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import { BentoCard, BentoGrid, Field, FormActions, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui'
import AdvancedPermissionSelector from '@/presentation/components/roles/AdvancedPermissionSelector'
import { Button } from '@/presentation/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog'
import { Input } from '@/presentation/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/presentation/components/ui/select'
import { type BreadcrumbItem } from '@/types'
import type { Role, Permission, PermisoAudit } from '@/domain/entities/admin-permisos'
import { rolesService } from '@/infrastructure/services/roles.service'

interface PermissionGroup {
    [key: string]: Permission[]
}

interface RoleTemplate {
    id: number
    nombre: string
    descripcion?: string
}

interface RoleListItem {
    id: number
    name: string
    permissions_count: number
}

interface PageProps {
    role: Role
    permissions: PermissionGroup
    rolePermissions?: Array<{ id: number }>
    [key: string]: unknown
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Roles', href: '/roles' },
    { title: 'Editar Rol', href: '/roles/edit' },
]

const fechaHora = (iso: string) =>
    new Date(iso).toLocaleString('es-BO', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function Edit({ role, permissions }: PageProps) {
    const { data, setData, put, processing, errors, isDirty, recentlySuccessful } = useForm({
        name: role.name,
        guard_name: role.guard_name,
        permissions: role.permissions?.map((p) => Number(p.id)) || [],
    })

    const [showCopyDialog, setShowCopyDialog] = useState(false)
    const [showTemplateDialog, setShowTemplateDialog] = useState(false)
    const [showAuditDialog, setShowAuditDialog] = useState(false)
    const [sourceRoleId, setSourceRoleId] = useState<string>('')
    const [templateId, setTemplateId] = useState<string>('')
    const [roles, setRoles] = useState<RoleListItem[]>([])
    const [templates, setTemplates] = useState<RoleTemplate[]>([])
    const [audits, setAudits] = useState<PermisoAudit[]>([])
    const [loading, setLoading] = useState(false)

    // Cargar roles para copiar
    const handleOpenCopyDialog = async () => {
        if (roles.length === 0) {
            try {
                const response = await axios.get(rolesService.indexUrl())
                setRoles(response.data.props.roles.data.filter((r: RoleListItem) => r.id !== role.id))
            } catch (error) {
                console.log(error)
                toast.error('Error cargando roles')
            }
        }
        setShowCopyDialog(true)
    }

    // Cargar plantillas
    const handleOpenTemplateDialog = async () => {
        if (templates.length === 0) {
            try {
                const response = await axios.get(rolesService.templatesUrl())
                setTemplates(response.data)
            } catch (error) {
                console.log(error)
                toast.error('Error cargando plantillas')
            }
        }
        setShowTemplateDialog(true)
    }

    // Cargar auditoría
    const handleOpenAuditDialog = async () => {
        try {
            setLoading(true)
            const response = await axios.get(rolesService.auditUrl(role.id))
            setAudits(response.data.data)
            setShowAuditDialog(true)
        } catch (error) {
            console.log(error)
            toast.error('Error cargando auditoría')
        } finally {
            setLoading(false)
        }
    }

    // Copiar desde rol
    const handleCopyRole = async () => {
        if (!sourceRoleId) {
            toast.error('Selecciona un rol para copiar')
            return
        }
        try {
            setLoading(true)
            await axios.post(rolesService.copyFromUrl(role.id), { source_role_id: parseInt(sourceRoleId) })
            toast.success('Permisos copiados exitosamente')
            setShowCopyDialog(false)
            router.reload()
        } catch (error) {
            console.log(error)
            toast.error('Error al copiar permisos')
        } finally {
            setLoading(false)
        }
    }

    // Aplicar plantilla
    const handleApplyTemplate = async () => {
        if (!templateId) {
            toast.error('Selecciona una plantilla')
            return
        }
        try {
            setLoading(true)
            await axios.post(rolesService.applyTemplateUrl(role.id), { template_id: parseInt(templateId) })
            toast.success('Plantilla aplicada exitosamente')
            setShowTemplateDialog(false)
            router.reload()
        } catch (error) {
            console.log(error)
            toast.error('Error al aplicar plantilla')
        } finally {
            setLoading(false)
        }
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        put(rolesService.updateUrl(role.id), {
            preserveScroll: true,
            onSuccess: () => toast.success('Rol actualizado exitosamente.'),
            onError: () => toast.error('Error al actualizar el rol.'),
        })
    }

    const avisoReemplazo = isDirty ? 'Tienes cambios sin guardar: se perderán, porque esta acción recarga la página.' : null

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Editar Rol: ${role.name}`} />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader title={<>Editar rol · <span className="font-mono">{role.name}</span></>} description="Información básica y permisos del rol" />

                <BentoGrid>
                    <BentoCard title="Información del rol" icon={Shield} className="md:col-span-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Nombre del rol" htmlFor="name" error={errors.name} required>
                                <Input id="name" className={denseInput} value={data.name} onChange={(e) => setData('name', e.target.value)} required />
                            </Field>
                            <Field label="Guard" htmlFor="guard_name" error={errors.guard_name} required>
                                <Input id="guard_name" className={`${denseInput} font-mono`} value={data.guard_name} onChange={(e) => setData('guard_name', e.target.value)} required />
                            </Field>
                        </div>
                    </BentoCard>

                    <BentoCard title="Herramientas" icon={Wrench} className="md:col-span-2" bodyClassName="grid gap-1.5">
                        <Button type="button" variant="outline" size="sm" className="h-8 justify-start text-xs" onClick={handleOpenCopyDialog}>
                            <Copy className="h-3.5 w-3.5" />
                            Copiar permisos desde otro rol
                        </Button>
                        <Button type="button" variant="outline" size="sm" className="h-8 justify-start text-xs" onClick={handleOpenTemplateDialog}>
                            <Database className="h-3.5 w-3.5" />
                            Aplicar plantilla
                        </Button>
                        <Button type="button" variant="outline" size="sm" className="h-8 justify-start text-xs" onClick={handleOpenAuditDialog} disabled={loading}>
                            <History className="h-3.5 w-3.5" />
                            Historial de cambios
                        </Button>
                    </BentoCard>

                    <AdvancedPermissionSelector
                        selectedPermissions={data.permissions}
                        onChange={(ids) => setData('permissions', ids)}
                        permissionsData={permissions}
                    />

                    <FormActions saved={recentlySuccessful}>
                        <span className="mr-auto text-xs text-muted-foreground">
                            <span className="font-mono tabular-nums">{data.permissions.length}</span> permisos seleccionados
                            {isDirty && <span className="ml-2 rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Sin guardar</span>}
                        </span>
                        <Button type="button" variant="outline" size="sm" asChild>
                            <Link href={rolesService.indexUrl()}>Cancelar</Link>
                        </Button>
                        <Button type="submit" size="sm" disabled={processing}>
                            <Save className="h-4 w-4" />
                            {processing ? 'Guardando…' : 'Guardar cambios'}
                        </Button>
                    </FormActions>
                </BentoGrid>
            </form>

            {/* Dialog: Copiar desde rol */}
            <Dialog open={showCopyDialog} onOpenChange={setShowCopyDialog}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-base">Copiar permisos desde otro rol</DialogTitle>
                        <DialogDescription>Los permisos actuales de «{role.name}» se <strong>reemplazarán</strong> por los del rol elegido.</DialogDescription>
                    </DialogHeader>
                    <Select value={sourceRoleId} onValueChange={setSourceRoleId}>
                        <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Selecciona un rol…" />
                        </SelectTrigger>
                        <SelectContent>
                            {roles.map((r) => (
                                <SelectItem key={r.id} value={r.id.toString()}>
                                    {r.name} <span className="font-mono text-xs text-muted-foreground">({r.permissions_count})</span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {avisoReemplazo && <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{avisoReemplazo}</p>}
                    <DialogFooter>
                        <Button variant="outline" size="sm" onClick={() => setShowCopyDialog(false)}>
                            Cancelar
                        </Button>
                        <Button size="sm" onClick={handleCopyRole} disabled={loading || !sourceRoleId}>
                            {loading ? 'Copiando…' : 'Copiar'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Dialog: Aplicar plantilla */}
            <Dialog open={showTemplateDialog} onOpenChange={setShowTemplateDialog}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-base">Aplicar plantilla</DialogTitle>
                        <DialogDescription>Los permisos actuales de «{role.name}» se <strong>reemplazarán</strong> por los de la plantilla.</DialogDescription>
                    </DialogHeader>
                    <Select value={templateId} onValueChange={setTemplateId}>
                        <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="Selecciona una plantilla…" />
                        </SelectTrigger>
                        <SelectContent>
                            {templates.map((t) => (
                                <SelectItem key={t.id} value={t.id.toString()}>
                                    {t.nombre}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {avisoReemplazo && <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{avisoReemplazo}</p>}
                    <DialogFooter>
                        <Button variant="outline" size="sm" onClick={() => setShowTemplateDialog(false)}>
                            Cancelar
                        </Button>
                        <Button size="sm" onClick={handleApplyTemplate} disabled={loading || !templateId}>
                            {loading ? 'Aplicando…' : 'Aplicar'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Dialog: Auditoría */}
            <Dialog open={showAuditDialog} onOpenChange={setShowAuditDialog}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-base">Historial de cambios</DialogTitle>
                        <DialogDescription>Cambios realizados en el rol «{role.name}».</DialogDescription>
                    </DialogHeader>
                    {audits.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">No hay cambios registrados.</p>
                    ) : (
                        <div className="max-h-96 overflow-y-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="sticky top-0 bg-muted/80 text-left text-[11px] tracking-wide text-muted-foreground uppercase backdrop-blur">
                                    <tr>
                                        <th className="px-3 py-1.5 font-medium">Fecha</th>
                                        <th className="px-3 py-1.5 font-medium">Cambio</th>
                                        <th className="px-3 py-1.5 font-medium">Por</th>
                                        <th className="px-3 py-1.5 text-right font-medium">#</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {audits.map((audit) => (
                                        <tr key={audit.id} className="align-top">
                                            <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">{fechaHora(audit.created_at)}</td>
                                            <td className="px-3 py-1.5 text-xs">{audit.descripcion}</td>
                                            <td className="px-3 py-1.5 text-xs" title={audit.admin?.email}>
                                                {audit.admin?.name ?? '—'}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono text-xs tabular-nums">{audit.permisos_changed}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </AppLayout>
    )
}
