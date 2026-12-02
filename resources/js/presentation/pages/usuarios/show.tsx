import { Link, Head } from '@inertiajs/react'
import { useMemo, useState } from 'react'
import { CalendarDays, CircleCheck, CircleSlash, KeyRound, Pencil, Search, Shield, UserRound } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import Can from '@/presentation/components/auth/Can'
import { BentoCard, BentoGrid, CountPill, KeyValueList, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui'
import { Avatar, AvatarFallback, AvatarImage } from '@/presentation/components/ui/avatar'
import { Button } from '@/presentation/components/ui/button'
import { Input } from '@/presentation/components/ui/input'
import { useInitials } from '@/presentation/hooks/use-initials'
import { type BreadcrumbItem } from '@/types'
import type { UsersShowPageProps } from '@/domain/entities/usuarios'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-BO')
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' })

interface PermisoEfectivo {
    nombre: string
    origenes: string[] // nombres de rol y/o "directo"
}

export default function Show({ user }: UsersShowPageProps) {
    const getInitials = useInitials()
    const [filtro, setFiltro] = useState('')
    const activo = user.activo !== false

    const breadcrumbs: BreadcrumbItem[] = [
        { title: 'Gestión de Usuarios', href: '/usuarios' },
        { title: user.name, href: `/usuarios/${user.id}` },
    ]

    // Permisos efectivos = directos ∪ de roles, con su origen
    const efectivos = useMemo(() => {
        const mapa = new Map<string, PermisoEfectivo>()
        const agregar = (nombre: string, origen: string) => {
            const e = mapa.get(nombre) ?? { nombre, origenes: [] }
            if (!e.origenes.includes(origen)) e.origenes.push(origen)
            mapa.set(nombre, e)
        }
        user.permissions.forEach((p) => agregar(p.name, 'directo'))
        user.roles.forEach((r) => (r.permissions ?? []).forEach((p) => agregar(p.name, r.name)))
        return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre))
    }, [user])

    const filtrados = useMemo(() => {
        const q = filtro.trim().toLowerCase()
        return q ? efectivos.filter((e) => e.nombre.includes(q) || e.origenes.some((o) => o.toLowerCase().includes(q))) : efectivos
    }, [efectivos, filtro])

    const modulos = new Set(efectivos.map((e) => e.nombre.split('.')[0])).size

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Usuario: ${user.name}`} />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={
                        <span className="flex items-center gap-3">
                            <Avatar className="h-9 w-9 border">
                                <AvatarImage src={user.foto_perfil ? `/storage/${user.foto_perfil}` : undefined} alt={user.name} className="object-cover" />
                                <AvatarFallback className="bg-muted text-xs font-semibold">{getInitials(user.name)}</AvatarFallback>
                            </Avatar>
                            <span className="min-w-0">
                                <span className="block truncate">{user.name}</span>
                                <span className="block font-mono text-xs font-normal text-muted-foreground">@{user.usernick}</span>
                            </span>
                        </span>
                    }
                    actions={
                        <Can permission="usuarios.edit">
                            <Button size="sm" variant="outline" asChild>
                                <Link href={`/usuarios/${user.id}/edit`}>
                                    <Pencil className="h-3.5 w-3.5" />
                                    Editar
                                </Link>
                            </Button>
                        </Can>
                    }
                />

                <BentoGrid className="md:grid-cols-8">
                    <StatTile label="Roles" value={user.roles.length} icon={Shield} />
                    <StatTile label="Permisos efectivos" value={efectivos.length} icon={KeyRound} hint={`${modulos} módulos`} />
                    <StatTile label="Permisos directos" value={user.permissions.length} icon={KeyRound} hint="además de los roles" />
                    <StatTile label="Registrado" value={<span className="text-lg">{fecha(user.created_at)}</span>} icon={CalendarDays} />

                    {/* Cuenta */}
                    <BentoCard title="Cuenta" icon={UserRound} className="md:col-span-3">
                        <KeyValueList
                            items={[
                                {
                                    label: 'Estado',
                                    value: activo ? (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-800 dark:bg-green-950/50 dark:text-green-300">
                                            <CircleCheck className="h-3 w-3" /> Activo
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                            <CircleSlash className="h-3 w-3" /> Inactivo
                                        </span>
                                    ),
                                },
                                { label: 'Usuario', value: `@${user.usernick}`, mono: true },
                                { label: 'Correo', value: user.email || '—' },
                                { label: 'Acceso web', value: user.can_access_web === undefined ? undefined : user.can_access_web ? 'Sí' : 'No' },
                                { label: 'Acceso app móvil', value: user.can_access_mobile === undefined ? undefined : user.can_access_mobile ? 'Sí' : 'No' },
                                { label: 'Registrado', value: fechaHora(user.created_at), mono: true },
                                { label: 'Última actualización', value: fechaHora(user.updated_at), mono: true },
                            ]}
                        />
                    </BentoCard>

                    {/* Roles */}
                    <BentoCard title="Roles" icon={Shield} aside={<CountPill>{user.roles.length}</CountPill>} className="md:col-span-5" bodyClassName="p-0">
                        {user.roles.length ? (
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
                                    <tr>
                                        <th className="px-4 py-1.5 font-medium">Rol</th>
                                        <th className="px-4 py-1.5 text-right font-medium">Permisos</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {user.roles.map((role) => (
                                        <tr key={role.id} className="hover:bg-muted/30">
                                            <td className="px-4 py-1.5">
                                                <Link href={`/roles/${role.id}`} className="inline-flex items-center gap-1.5 font-medium hover:underline">
                                                    <Shield className="h-3 w-3 text-muted-foreground" />
                                                    {role.name}
                                                </Link>
                                            </td>
                                            <td className="px-4 py-1.5 text-right font-mono text-xs tabular-nums">{role.permissions?.length ?? 0}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No tiene roles asignados.</p>
                        )}
                    </BentoCard>

                    {/* Permisos efectivos */}
                    <BentoCard
                        title="Permisos efectivos"
                        description="Todo lo que el usuario puede hacer, y de dónde viene cada permiso"
                        icon={KeyRound}
                        className="md:col-span-8"
                        bodyClassName="p-0"
                        aside={
                            <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <Input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Permiso o rol…" className="h-7 w-40 pl-7 text-xs sm:w-56" aria-label="Filtrar permisos" />
                            </div>
                        }
                    >
                        {filtrados.length ? (
                            <div className="max-h-[32rem] overflow-auto">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-muted/80 text-left text-[11px] tracking-wide text-muted-foreground uppercase backdrop-blur">
                                        <tr>
                                            <th className="px-4 py-1.5 font-medium">Permiso</th>
                                            <th className="px-4 py-1.5 font-medium">Origen</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {filtrados.map((p) => {
                                            const i = p.nombre.indexOf('.')
                                            return (
                                                <tr key={p.nombre} className="hover:bg-muted/30">
                                                    <td className="px-4 py-1 font-mono text-xs whitespace-nowrap">
                                                        {i > 0 ? (
                                                            <>
                                                                <span className="rounded border bg-muted/50 px-1.5 py-px text-muted-foreground">{p.nombre.slice(0, i)}</span>{' '}
                                                                <span className="font-medium">{p.nombre.slice(i + 1)}</span>
                                                            </>
                                                        ) : (
                                                            p.nombre
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-1">
                                                        <div className="flex flex-wrap gap-1">
                                                            {p.origenes.map((o) =>
                                                                o === 'directo' ? (
                                                                    <span key={o} className="rounded border border-foreground/30 px-1.5 py-px text-[11px] font-medium">
                                                                        Directo
                                                                    </span>
                                                                ) : (
                                                                    <span key={o} className="inline-flex items-center gap-1 rounded border bg-muted/40 px-1.5 py-px text-[11px] text-muted-foreground">
                                                                        <Shield className="h-2.5 w-2.5" />
                                                                        {o}
                                                                    </span>
                                                                ),
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                                {filtro ? 'Ningún permiso coincide con el filtro.' : 'El usuario no tiene permisos.'}
                            </p>
                        )}
                    </BentoCard>
                </BentoGrid>
            </div>
        </AppLayout>
    )
}
