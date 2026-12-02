import { Link, Head } from '@inertiajs/react'
import { useMemo, useState } from 'react'
import { CalendarDays, KeyRound, LayoutGrid, Pencil, Search, Users } from 'lucide-react'

import AppLayout from '@/layouts/app-layout'
import Can from '@/presentation/components/auth/Can'
import { BentoCard, BentoGrid, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui'
import { Button } from '@/presentation/components/ui/button'
import { Input } from '@/presentation/components/ui/input'
import { type BreadcrumbItem } from '@/types'
import type { Role } from '@/domain/entities/admin-permisos'
import { rolesService } from '@/infrastructure/services/roles.service'

interface PageProps {
    role: Role
    [key: string]: unknown
}

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Centro de Permisos', href: '/admin/permisos' },
    { title: 'Detalles del Rol', href: '/roles/show' },
]

export default function Show({ role }: PageProps) {
    const [filtro, setFiltro] = useState('')
    const permisos = useMemo(() => role.permissions ?? [], [role.permissions])
    const usuarios = role.users ?? []

    // Permisos agrupados por módulo ("ventas.create" → ventas: [create])
    const grupos = useMemo(() => {
        const q = filtro.trim().toLowerCase()
        const mapa = new Map<string, string[]>()
        for (const p of permisos) {
            if (q && !p.name.toLowerCase().includes(q)) continue
            const i = p.name.indexOf('.')
            const modulo = i > 0 ? p.name.slice(0, i) : 'general'
            mapa.set(modulo, [...(mapa.get(modulo) ?? []), i > 0 ? p.name.slice(i + 1) : p.name])
        }
        return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b))
    }, [permisos, filtro])

    const totalModulos = useMemo(() => new Set(permisos.map((p) => (p.name.includes('.') ? p.name.split('.')[0] : 'general'))).size, [permisos])

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Rol: ${role.name}`} />

            <div className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={<>Rol · <span className="font-mono">{role.name}</span></>}
                    description={<>guard <span className="font-mono">{role.guard_name}</span></>}
                    actions={
                        <Can permission="roles.edit">
                            <Button size="sm" variant="outline" asChild>
                                <Link href={rolesService.editUrl(role.id)}>
                                    <Pencil className="h-3.5 w-3.5" />
                                    Editar
                                </Link>
                            </Button>
                        </Can>
                    }
                />

                <BentoGrid className="md:grid-cols-8">
                    <StatTile label="Usuarios" value={usuarios.length} icon={Users} />
                    <StatTile label="Permisos" value={permisos.length} icon={KeyRound} />
                    <StatTile label="Módulos con acceso" value={totalModulos} icon={LayoutGrid} />
                    <StatTile label="Creado" value={<span className="text-lg">{new Date(role.created_at).toLocaleDateString('es-BO')}</span>} icon={CalendarDays} />

                    {/* Permisos agrupados */}
                    <BentoCard
                        title="Permisos asignados"
                        icon={KeyRound}
                        className="md:col-span-5"
                        bodyClassName="p-0"
                        aside={
                            <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                <Input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Filtrar…" className="h-7 w-36 pl-7 text-xs" aria-label="Filtrar permisos" />
                            </div>
                        }
                    >
                        {grupos.length ? (
                            <div className="max-h-[32rem] overflow-auto">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-muted/80 text-left text-[11px] tracking-wide text-muted-foreground uppercase backdrop-blur">
                                        <tr>
                                            <th className="w-40 px-4 py-1.5 font-medium">Módulo</th>
                                            <th className="px-4 py-1.5 font-medium">Acciones</th>
                                            <th className="w-12 px-4 py-1.5 text-right font-medium">#</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {grupos.map(([modulo, acciones]) => (
                                            <tr key={modulo} className="align-top hover:bg-muted/30">
                                                <td className="px-4 py-1.5 font-mono text-xs font-medium">{modulo}</td>
                                                <td className="px-4 py-1.5">
                                                    <div className="flex flex-wrap gap-1">
                                                        {acciones.map((a) => (
                                                            <span key={a} className="rounded border bg-background px-1.5 py-px font-mono text-[11px] text-muted-foreground">
                                                                {a}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-1.5 text-right font-mono text-xs text-muted-foreground tabular-nums">{acciones.length}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                                {filtro ? 'Ningún permiso coincide con el filtro.' : 'Este rol no tiene permisos asignados.'}
                            </p>
                        )}
                    </BentoCard>

                    {/* Usuarios */}
                    <BentoCard title="Usuarios" icon={Users} aside={<CountPill>{usuarios.length}</CountPill>} className="md:col-span-3" bodyClassName="p-0">
                        {usuarios.length ? (
                            <ul className="max-h-[32rem] divide-y overflow-auto">
                                {usuarios.map((user) => (
                                    <li key={user.id}>
                                        <Link href={`/usuarios/${user.id}`} className="flex items-center gap-2.5 px-4 py-2 hover:bg-muted/40">
                                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">
                                                {user.name.trim().charAt(0).toUpperCase()}
                                            </span>
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-medium">{user.name}</span>
                                                <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Ningún usuario tiene este rol.</p>
                        )}
                    </BentoCard>
                </BentoGrid>
            </div>
        </AppLayout>
    )
}
