import { Link, router, usePage, Head } from '@inertiajs/react'
import React, { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ChevronDown, ChevronRight, Eye, KeyRound, Pencil, Plus, Search, Shield, Trash2, UserMinus, Users, UserX, X } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import Can from '@/presentation/components/auth/Can'
import { BentoCard, BentoGrid, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui'
import { ConfirmDialog } from '@/presentation/components/bento/confirm-dialog'
import { Button } from '@/presentation/components/ui/button'
import { Input } from '@/presentation/components/ui/input'
import { cn } from '@/lib/utils'
import { type BreadcrumbItem } from '@/types'
import type { Role, RoleUser } from '@/domain/entities/admin-permisos'
import { rolesService } from '@/infrastructure/services/roles.service'

interface PaginationLink {
    url: string | null
    label: string
    active: boolean
}

interface PageProps {
    roles: {
        data: Role[]
        links: PaginationLink[]
        // Paginador de Laravel: los totales vienen en la raíz (o en meta si pasa por un Resource)
        total?: number
        from?: number
        to?: number
        meta?: { total: number; from: number; to: number }
    }
    filters: {
        search?: string
    }
    auth?: {
        user?: { id: RoleUser['id'] } | null
    }
    [key: string]: unknown
}

type Pendiente =
    | { tipo: 'eliminar-rol'; role: Role }
    | { tipo: 'quitar-usuario'; role: Role; user: RoleUser }
    | null

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Centro de Permisos', href: '/admin/permisos' },
    { title: 'Gestión de Roles', href: '/roles' },
]

const inicial = (nombre: string) => nombre.trim().charAt(0).toUpperCase()

export default function Index() {
    const { roles, filters, auth } = usePage<PageProps>().props
    const [searchTerm, setSearchTerm] = useState(filters.search || '')
    const [expandedRoles, setExpandedRoles] = useState<Set<Role['id']>>(new Set())
    const [removingKey, setRemovingKey] = useState<string | null>(null)
    const [pendiente, setPendiente] = useState<Pendiente>(null)

    const total = roles.total ?? roles.meta?.total ?? roles.data.length
    const desde = roles.from ?? roles.meta?.from
    const hasta = roles.to ?? roles.meta?.to
    const paginado = total > roles.data.length

    // KPIs (calculados sobre los roles visibles; se indica si hay más páginas)
    const kpis = useMemo(() => {
        const asignaciones = roles.data.reduce((s, r) => s + (r.users_count ?? 0), 0)
        const usuariosUnicos = new Set(roles.data.flatMap((r) => (r.users ?? []).map((u) => u.id))).size
        const sinUsuarios = roles.data.filter((r) => !r.users_count).length
        const maxPermisos = Math.max(1, ...roles.data.map((r) => r.permissions_count ?? 0))
        const promedioPermisos = roles.data.length
            ? Math.round(roles.data.reduce((s, r) => s + (r.permissions_count ?? 0), 0) / roles.data.length)
            : 0
        return { asignaciones, usuariosUnicos, sinUsuarios, maxPermisos, promedioPermisos }
    }, [roles.data])

    const toggleUsuarios = (roleId: Role['id']) => {
        setExpandedRoles((prev) => {
            const next = new Set(prev)
            if (next.has(roleId)) next.delete(roleId)
            else next.add(roleId)
            return next
        })
    }

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault()
        router.get(rolesService.indexUrl(), { search: searchTerm }, { preserveState: true, preserveScroll: true })
    }

    const clearFilters = () => {
        setSearchTerm('')
        router.get(rolesService.indexUrl())
    }

    const pedirEliminar = (role: Role) => {
        if ((role.users_count ?? 0) > 0) {
            toast.error(`No se puede eliminar el rol "${role.name}" porque tiene ${role.users_count} usuario(s) asignado(s).`)
            return
        }
        setPendiente({ tipo: 'eliminar-rol', role })
    }

    const confirmar = () => {
        if (!pendiente) return

        if (pendiente.tipo === 'eliminar-rol') {
            const { role } = pendiente
            router.delete(rolesService.destroyUrl(role.id), {
                preserveScroll: true,
                onSuccess: () => toast.success('Rol eliminado exitosamente.'),
                onError: () => toast.error('Ocurrió un error al eliminar el rol.'),
            })
        } else {
            const { role, user } = pendiente
            setRemovingKey(`${role.id}-${user.id}`)
            router.delete(`/usuarios/${user.id}/remove-role`, {
                data: { role: role.name },
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => toast.success(`Rol "${role.name}" quitado a ${user.name}.`),
                onError: () => toast.error('No se pudo quitar el rol al usuario.'),
                onFinish: () => setRemovingKey(null),
            })
        }
        setPendiente(null)
    }

    const esUsuarioActual = pendiente?.tipo === 'quitar-usuario' && auth?.user?.id === pendiente.user.id

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Gestión de Roles" />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title="Gestión de roles"
                    description="Roles del sistema, sus usuarios y permisos asignados"
                    actions={
                        <Can permission="roles.create">
                            <Button size="sm" asChild>
                                <Link href={rolesService.createUrl()}>
                                    <Plus className="h-4 w-4" />
                                    Crear rol
                                </Link>
                            </Button>
                        </Can>
                    }
                />

                <BentoGrid className="md:grid-cols-8">
                    {/* KPIs */}
                    <StatTile label="Roles" value={total} icon={Shield} hint={paginado ? `${roles.data.length} en esta página` : 'en el sistema'} />
                    <StatTile label="Usuarios con rol" value={kpis.usuariosUnicos} icon={Users} hint={`${kpis.asignaciones} asignaciones${paginado ? ' · esta página' : ''}`} />
                    <StatTile label="Permisos por rol" value={kpis.promedioPermisos} icon={KeyRound} hint={`promedio · máx. ${kpis.maxPermisos}`} />
                    <StatTile
                        label="Roles sin usuarios"
                        value={kpis.sinUsuarios}
                        icon={UserX}
                        hint={kpis.sinUsuarios ? 'candidatos a revisar' : 'todos en uso'}
                    />

                    {/* Tabla */}
                    <BentoCard
                        className="md:col-span-8"
                        title="Roles"
                        icon={Shield}
                        aside={
                            <form onSubmit={handleSearch} className="flex items-center gap-1.5">
                                <div className="relative">
                                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        placeholder="Rol, usuario o email…"
                                        className="h-7 w-44 pl-7 text-xs sm:w-64"
                                        aria-label="Buscar roles"
                                    />
                                </div>
                                <Button type="submit" size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                                    Buscar
                                </Button>
                                {filters.search && (
                                    <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clearFilters} title="Limpiar búsqueda">
                                        <X className="h-3.5 w-3.5" />
                                    </Button>
                                )}
                            </form>
                        }
                        bodyClassName="p-0"
                    >
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                                    <tr>
                                        <th className="px-4 py-2 font-medium">Rol</th>
                                        <th className="px-4 py-2 font-medium">Usuarios</th>
                                        <th className="w-56 px-4 py-2 font-medium">Permisos</th>
                                        <th className="px-4 py-2 font-medium">Creado</th>
                                        <th className="px-4 py-2 text-right font-medium">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {roles.data.map((role) => {
                                        const usuarios = role.users ?? []
                                        const abierto = expandedRoles.has(role.id)
                                        const nPermisos = role.permissions_count ?? 0
                                        return (
                                            <React.Fragment key={role.id}>
                                                <tr className={cn('group hover:bg-muted/30', abierto && 'bg-muted/20')}>
                                                    <td className="px-4 py-2">
                                                        <div className="flex items-center gap-2.5">
                                                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
                                                                <Shield className="h-3.5 w-3.5" />
                                                            </span>
                                                            <div className="min-w-0">
                                                                <div className="truncate font-medium">{role.name}</div>
                                                                <div className="font-mono text-[11px] text-muted-foreground">guard: {role.guard_name}</div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleUsuarios(role.id)}
                                                            disabled={!role.users_count}
                                                            aria-expanded={abierto}
                                                            className="-ml-1.5 flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
                                                            title={role.users_count ? 'Ver usuarios' : 'Sin usuarios asignados'}
                                                        >
                                                            {role.users_count ? (
                                                                abierto ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                                                            ) : (
                                                                <span className="w-3.5" />
                                                            )}
                                                            {usuarios.length > 0 && (
                                                                <span className="flex -space-x-1.5">
                                                                    {usuarios.slice(0, 4).map((u) => (
                                                                        <span
                                                                            key={u.id}
                                                                            className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-semibold text-foreground"
                                                                            title={u.name}
                                                                        >
                                                                            {inicial(u.name)}
                                                                        </span>
                                                                    ))}
                                                                </span>
                                                            )}
                                                            <span className={cn('font-mono text-xs tabular-nums', role.users_count ? 'text-foreground' : 'text-muted-foreground')}>
                                                                {role.users_count ?? 0}
                                                            </span>
                                                        </button>
                                                    </td>
                                                    <td className="px-4 py-2">
                                                        <div className="flex items-center gap-2">
                                                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                                                                <div className="h-full rounded-full bg-foreground/70" style={{ width: `${(nPermisos / kpis.maxPermisos) * 100}%` }} />
                                                            </div>
                                                            <span className="w-8 text-right font-mono text-xs tabular-nums">{nPermisos}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                        {new Date(role.created_at).toLocaleDateString('es-BO')}
                                                    </td>
                                                    <td className="px-4 py-2">
                                                        <div className="flex justify-end gap-0.5">
                                                            <Can permission="roles.show">
                                                                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Ver detalle">
                                                                    <Link href={rolesService.showUrl(role.id)} aria-label={`Ver rol ${role.name}`}>
                                                                        <Eye className="h-3.5 w-3.5" />
                                                                    </Link>
                                                                </Button>
                                                            </Can>
                                                            <Can permission="roles.edit">
                                                                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Editar">
                                                                    <Link href={rolesService.editUrl(role.id)} aria-label={`Editar rol ${role.name}`}>
                                                                        <Pencil className="h-3.5 w-3.5" />
                                                                    </Link>
                                                                </Button>
                                                            </Can>
                                                            <Can permission="roles.delete">
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    onClick={() => pedirEliminar(role)}
                                                                    className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                                                                    title={role.users_count ? 'Tiene usuarios asignados' : 'Eliminar'}
                                                                    aria-label={`Eliminar rol ${role.name}`}
                                                                >
                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                </Button>
                                                            </Can>
                                                        </div>
                                                    </td>
                                                </tr>

                                                {abierto && (
                                                    <tr className="bg-muted/20">
                                                        <td colSpan={5} className="px-4 pt-1 pb-3">
                                                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                                                                {usuarios.map((user) => (
                                                                    <div key={user.id} className="flex items-center gap-1 rounded-md border bg-card pr-1 transition-colors hover:border-foreground/30">
                                                                        <Link href={`/usuarios/${user.id}`} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5">
                                                                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">
                                                                                {inicial(user.name)}
                                                                            </span>
                                                                            <span className="min-w-0">
                                                                                <span className="block truncate text-xs font-medium">{user.name}</span>
                                                                                <span className="block truncate text-[11px] text-muted-foreground">{user.email}</span>
                                                                            </span>
                                                                        </Link>
                                                                        <Can permission="usuarios.manage-roles">
                                                                            <Button
                                                                                size="sm"
                                                                                variant="ghost"
                                                                                onClick={() => setPendiente({ tipo: 'quitar-usuario', role, user })}
                                                                                disabled={removingKey === `${role.id}-${user.id}`}
                                                                                title={`Quitar el rol ${role.name} a ${user.name}`}
                                                                                aria-label={`Quitar el rol ${role.name} a ${user.name}`}
                                                                                className="h-6 w-6 shrink-0 p-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                                                                            >
                                                                                <UserMinus className="h-3.5 w-3.5" />
                                                                            </Button>
                                                                        </Can>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </React.Fragment>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {roles.data.length === 0 && (
                            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                                {filters.search ? `Ningún rol coincide con "${filters.search}".` : 'No hay roles registrados.'}
                            </p>
                        )}

                        {/* Pie: rango + paginación */}
                        {roles.data.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
                                <span className="text-xs text-muted-foreground">
                                    {desde && hasta ? (
                                        <>
                                            <span className="font-mono tabular-nums">{desde}–{hasta}</span> de <span className="font-mono tabular-nums">{total}</span>
                                        </>
                                    ) : (
                                        <CountPill>{total}</CountPill>
                                    )}
                                </span>
                                {roles.links && roles.links.length > 3 && (
                                    <nav className="flex gap-1" aria-label="Paginación">
                                        {roles.links.map((link, index) => (
                                            <button
                                                key={index}
                                                type="button"
                                                onClick={() => link.url && router.get(link.url, {}, { preserveScroll: true })}
                                                disabled={!link.url}
                                                aria-current={link.active ? 'page' : undefined}
                                                className={cn(
                                                    'h-7 min-w-7 rounded-md border px-2 text-xs tabular-nums transition-colors disabled:opacity-40',
                                                    link.active ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted',
                                                )}
                                                dangerouslySetInnerHTML={{ __html: link.label }}
                                            />
                                        ))}
                                    </nav>
                                )}
                            </div>
                        )}
                    </BentoCard>
                </BentoGrid>
            </div>

            <ConfirmDialog
                open={pendiente !== null}
                onOpenChange={(open) => !open && setPendiente(null)}
                title={pendiente?.tipo === 'eliminar-rol' ? 'Eliminar rol' : 'Quitar rol al usuario'}
                confirmLabel={pendiente?.tipo === 'eliminar-rol' ? 'Eliminar rol' : 'Quitar rol'}
                description={
                    pendiente?.tipo === 'eliminar-rol' ? (
                        <>Se eliminará el rol <strong>{pendiente.role.name}</strong> y sus {pendiente.role.permissions_count ?? 0} permisos asignados. Esta acción no se puede deshacer.</>
                    ) : pendiente?.tipo === 'quitar-usuario' ? (
                        esUsuarioActual ? (
                            <>Vas a quitarte <strong>a ti mismo</strong> el rol <strong>{pendiente.role.name}</strong>. Podrías perder acceso a esta pantalla.</>
                        ) : (
                            <>Se quitará el rol <strong>{pendiente.role.name}</strong> a <strong>{pendiente.user.name}</strong>.</>
                        )
                    ) : null
                }
                onConfirm={confirmar}
            />
        </AppLayout>
    )
}
