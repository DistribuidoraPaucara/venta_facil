import { Link, router, usePage, Head } from '@inertiajs/react'
import { useMemo, useState } from 'react'
import { CircleCheck, CircleSlash, Eye, Pencil, Plus, Power, Search, Shield, ShieldOff, Trash2, Users, X } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import { cn } from '@/lib/utils'
import Can from '@/presentation/components/auth/Can'
import { BentoCard, BentoGrid, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui'
import { ConfirmDialog } from '@/presentation/components/bento/confirm-dialog'
import { Avatar, AvatarFallback, AvatarImage } from '@/presentation/components/ui/avatar'
import { Button } from '@/presentation/components/ui/button'
import { Input } from '@/presentation/components/ui/input'
import { useInitials } from '@/presentation/hooks/use-initials'
import { NotificationService } from '@/infrastructure/services/notification.service'
import { type BreadcrumbItem } from '@/types'
import type { Usuario, UsersIndexPageProps } from '@/domain/entities/usuarios'

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Gestión de Usuarios', href: '/usuarios' }
]

type Pendiente = { tipo: 'eliminar' | 'desactivar'; user: Usuario } | null

const fotoUrl = (path?: string | null) => (path ? (path.startsWith('http') ? path : `/storage/${path}`) : undefined)

export default function Index() {
    const { users, roles, filters } = usePage<UsersIndexPageProps>().props
    const getInitials = useInitials()
    const [searchTerm, setSearchTerm] = useState(filters.search || '')
    const [pendiente, setPendiente] = useState<Pendiente>(null)
    const [cambiando, setCambiando] = useState<Usuario['id'] | null>(null)

    const total = users.total ?? users.meta?.total ?? users.data.length
    const desde = users.from ?? users.meta?.from
    const hasta = users.to ?? users.meta?.to
    const paginado = total > users.data.length
    const hayFiltros = Boolean(filters.search || filters.role)

    const kpis = useMemo(() => {
        const activos = users.data.filter((u) => u.activo !== false).length
        const sinRol = users.data.filter((u) => u.roles.length === 0).length
        return { activos, inactivos: users.data.length - activos, sinRol }
    }, [users.data])

    const filtrar = (search: string, role: string) => {
        router.get('/usuarios', { search: search || undefined, role: role || undefined }, { preserveState: true, preserveScroll: true, replace: true })
    }

    const handleSearch = (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        filtrar(searchTerm, filters.role || '')
    }

    const clearFilters = () => {
        setSearchTerm('')
        router.get('/usuarios')
    }

    const toggleStatus = (user: Usuario) => {
        setCambiando(user.id)
        router.patch(`/usuarios/${user.id}/toggle-status`, {}, { preserveScroll: true, onFinish: () => setCambiando(null) })
    }

    const confirmar = () => {
        if (!pendiente) return
        const { tipo, user } = pendiente
        if (tipo === 'eliminar') {
            router.delete(`/usuarios/${user.id}`, {
                preserveScroll: true,
                onSuccess: () => NotificationService.success('Usuario eliminado exitosamente.'),
                onError: () => NotificationService.error('Ocurrió un error al eliminar el usuario.'),
            })
        } else {
            toggleStatus(user)
        }
        setPendiente(null)
    }

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Gestión de Usuarios" />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title="Usuarios"
                    description="Cuentas del sistema, sus roles y estado de acceso"
                    actions={
                        <Can permission="usuarios.create">
                            <Button size="sm" asChild>
                                <Link href="/usuarios/create">
                                    <Plus className="h-4 w-4" />
                                    Crear usuario
                                </Link>
                            </Button>
                        </Can>
                    }
                />

                <BentoGrid className="md:grid-cols-8">
                    <StatTile label={hayFiltros ? 'Coincidencias' : 'Usuarios'} value={total} icon={Users} hint={paginado ? `${users.data.length} en esta página` : hayFiltros ? 'con los filtros actuales' : 'registrados'} />
                    <StatTile label="Activos" value={kpis.activos} icon={CircleCheck} hint={paginado ? 'en esta página' : 'pueden iniciar sesión'} />
                    <StatTile label="Inactivos" value={kpis.inactivos} icon={CircleSlash} hint={kpis.inactivos ? 'sin acceso al sistema' : 'ninguno'} />
                    <StatTile label="Sin rol" value={kpis.sinRol} icon={ShieldOff} hint={kpis.sinRol ? 'revisar asignación' : 'todos con rol'} />

                    <BentoCard
                        className="md:col-span-8"
                        title="Usuarios"
                        icon={Users}
                        bodyClassName="p-0"
                        aside={
                            <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-1.5">
                                <div className="relative">
                                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        placeholder="Nombre, email o usuario…"
                                        className="h-7 w-44 pl-7 text-xs sm:w-60"
                                        aria-label="Buscar usuarios"
                                    />
                                </div>
                                <select
                                    value={filters.role || ''}
                                    onChange={(e) => filtrar(searchTerm, e.target.value)}
                                    className="h-7 rounded-md border border-input bg-transparent px-2 text-xs shadow-xs"
                                    aria-label="Filtrar por rol"
                                >
                                    <option value="">Todos los roles</option>
                                    {roles.map((role) => (
                                        <option key={role.id} value={role.name}>
                                            {role.name}
                                        </option>
                                    ))}
                                </select>
                                <Button type="submit" size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                                    Buscar
                                </Button>
                                {hayFiltros && (
                                    <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={clearFilters} title="Limpiar filtros">
                                        <X className="h-3.5 w-3.5" />
                                    </Button>
                                )}
                            </form>
                        }
                    >
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                                    <tr>
                                        <th className="w-14 px-4 py-2 font-medium">ID</th>
                                        <th className="px-4 py-2 font-medium">Usuario</th>
                                        <th className="px-4 py-2 font-medium">Roles</th>
                                        <th className="px-4 py-2 font-medium">Estado</th>
                                        <th className="px-4 py-2 font-medium">Registro</th>
                                        <th className="px-4 py-2 text-right font-medium">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {users.data.map((user) => {
                                        const activo = user.activo !== false
                                        return (
                                            <tr key={user.id} className={cn('hover:bg-muted/30', !activo && 'text-muted-foreground')}>
                                                <td className="px-4 py-2 font-mono text-xs text-muted-foreground tabular-nums">{user.id}</td>
                                                <td className="px-4 py-2">
                                                    <div className="flex items-center gap-2.5">
                                                        <Avatar className={cn('h-7 w-7 border', !activo && 'opacity-60 grayscale')}>
                                                            <AvatarImage src={fotoUrl(user.foto_perfil)} alt={user.name} className="object-cover" />
                                                            <AvatarFallback className="bg-muted text-[10px] font-semibold">{getInitials(user.name)}</AvatarFallback>
                                                        </Avatar>
                                                        <div className="min-w-0">
                                                            <div className="truncate font-medium">{user.name}</div>
                                                            <div className="truncate text-xs text-muted-foreground">
                                                                <span className="font-mono">@{user.usernick}</span>
                                                                {user.email && <span> · {user.email}</span>}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-2">
                                                    <div className="flex max-w-xs flex-wrap gap-1">
                                                        {user.roles.map((role) => (
                                                            <button
                                                                key={role.id}
                                                                type="button"
                                                                onClick={() => filtrar(searchTerm, role.name)}
                                                                className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-px text-[11px] font-medium hover:border-foreground/30"
                                                                title={`Filtrar por ${role.name}`}
                                                            >
                                                                <Shield className="h-2.5 w-2.5 text-muted-foreground" />
                                                                {role.name}
                                                            </button>
                                                        ))}
                                                        {user.roles.length === 0 && (
                                                            <span className="rounded-md bg-amber-50 px-1.5 py-px text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Sin rol</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-2">
                                                    {activo ? (
                                                        <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-800 dark:bg-green-950/50 dark:text-green-300">
                                                            <CircleCheck className="h-3 w-3" /> Activo
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                                            <CircleSlash className="h-3 w-3" /> Inactivo
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                                    {new Date(user.created_at).toLocaleDateString('es-BO')}
                                                </td>
                                                <td className="px-4 py-2">
                                                    <div className="flex justify-end gap-0.5">
                                                        <Can permission="usuarios.show">
                                                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Ver detalle">
                                                                <Link href={`/usuarios/${user.id}`} aria-label={`Ver ${user.name}`}>
                                                                    <Eye className="h-3.5 w-3.5" />
                                                                </Link>
                                                            </Button>
                                                        </Can>
                                                        <Can permission="usuarios.edit">
                                                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" asChild title="Editar">
                                                                <Link href={`/usuarios/${user.id}/edit`} aria-label={`Editar ${user.name}`}>
                                                                    <Pencil className="h-3.5 w-3.5" />
                                                                </Link>
                                                            </Button>
                                                        </Can>
                                                        <Can permission="usuarios.toggle-status">
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                                                disabled={cambiando === user.id}
                                                                onClick={() => (activo ? setPendiente({ tipo: 'desactivar', user }) : toggleStatus(user))}
                                                                title={activo ? 'Desactivar' : 'Activar'}
                                                                aria-label={`${activo ? 'Desactivar' : 'Activar'} ${user.name}`}
                                                            >
                                                                <Power className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </Can>
                                                        <Can permission="usuarios.delete">
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                onClick={() => setPendiente({ tipo: 'eliminar', user })}
                                                                className="h-7 w-7 p-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                                                                title="Eliminar"
                                                                aria-label={`Eliminar ${user.name}`}
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </Can>
                                                    </div>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {users.data.length === 0 && (
                            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                                {hayFiltros ? 'Ningún usuario coincide con los filtros.' : 'No hay usuarios registrados.'}
                                {hayFiltros && (
                                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={clearFilters}>
                                        Limpiar filtros
                                    </Button>
                                )}
                            </div>
                        )}

                        {users.data.length > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
                                <span className="text-xs text-muted-foreground">
                                    {desde && hasta ? (
                                        <>
                                            <span className="font-mono tabular-nums">
                                                {desde}–{hasta}
                                            </span>{' '}
                                            de <span className="font-mono tabular-nums">{total}</span>
                                        </>
                                    ) : (
                                        <span className="font-mono tabular-nums">{total}</span>
                                    )}
                                </span>
                                {users.links && users.links.length > 3 && (
                                    <nav className="flex flex-wrap gap-1" aria-label="Paginación">
                                        {users.links.map((link, index) => (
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
                title={pendiente?.tipo === 'eliminar' ? 'Eliminar usuario' : 'Desactivar usuario'}
                confirmLabel={pendiente?.tipo === 'eliminar' ? 'Eliminar usuario' : 'Desactivar'}
                description={
                    pendiente?.tipo === 'eliminar' ? (
                        <>
                            Se eliminará la cuenta de <strong>{pendiente.user.name}</strong>. Esta acción no se puede deshacer.
                        </>
                    ) : pendiente ? (
                        <>
                            <strong>{pendiente.user.name}</strong> no podrá iniciar sesión hasta que se vuelva a activar.
                        </>
                    ) : null
                }
                onConfirm={confirmar}
            />
        </AppLayout>
    )
}
