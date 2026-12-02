import { type BreadcrumbItem, type SharedData } from '@/types';
import { Form, Head, Link, usePage } from '@inertiajs/react';
import { Building2, CircleCheck, CircleAlert, KeyRound, ShieldCheck, UserRound, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

import DeleteUser from '@/presentation/components/delete-user';
import { BentoCard, BentoGrid, CardActions, CountPill, Field, KeyValueList, denseInput } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { ProfilePhoto } from '@/presentation/components/settings/profile-photo';
import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';

const breadcrumbs: BreadcrumbItem[] = [
    {
        title: 'Configuración de perfil',
        href: '/settings/profile',
    },
];

const nombreDe = (x: unknown) => (typeof x === 'string' ? x : ((x as { name?: string })?.name ?? ''));

/** Agrupa permisos "modulo.accion" por módulo. */
function agruparPermisos(permisos: string[]) {
    const grupos = new Map<string, string[]>();
    for (const p of permisos) {
        const idx = p.indexOf('.');
        const modulo = idx > 0 ? p.slice(0, idx) : 'general';
        const accion = idx > 0 ? p.slice(idx + 1) : p;
        grupos.set(modulo, [...(grupos.get(modulo) ?? []), accion]);
    }
    return [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export default function Profile({ mustVerifyEmail, status }: { mustVerifyEmail: boolean; status?: string }) {
    const { auth } = usePage<SharedData>().props;
    const [filtro, setFiltro] = useState('');

    const roles: string[] = (auth.roles ?? []).map(nombreDe);
    const permisos: string[] = (auth.permissions ?? []).map(nombreDe);
    const empresa = auth.user.empresa as { nombre_comercial?: string; razon_social?: string; nit?: string } | undefined;
    const verificado = auth.user.email_verified_at !== null;

    const grupos = useMemo(() => {
        const q = filtro.trim().toLowerCase();
        return agruparPermisos(q ? permisos.filter((p) => p.toLowerCase().includes(q)) : permisos);
    }, [permisos, filtro]);

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Configuración de perfil" />

            <SettingsLayout>
                <BentoGrid>
                    {/* Datos personales */}
                    <BentoCard title="Información de perfil" description="Nombre y correo de acceso" icon={UserRound} className="md:col-span-4">
                        <Form method="PATCH" action="/settings/profile" options={{ preserveScroll: true }} className="grid gap-3">
                            {({ processing, recentlySuccessful, errors }) => (
                                <>
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        <Field label="Nombre" htmlFor="name" error={errors.name} required>
                                            <Input id="name" name="name" className={denseInput} defaultValue={auth.user.name} required autoComplete="name" placeholder="Nombre completo" />
                                        </Field>
                                        <Field label="Correo electrónico" htmlFor="email" error={errors.email} required>
                                            <Input id="email" name="email" type="email" className={denseInput} defaultValue={auth.user.email} required autoComplete="username" placeholder="correo@empresa.com" />
                                        </Field>
                                    </div>

                                    {mustVerifyEmail && !verificado && (
                                        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                                            Su correo no está verificado.{' '}
                                            <Link href="/email/verification-notification" method="post" as="button" className="font-medium underline underline-offset-2">
                                                Reenviar verificación
                                            </Link>
                                            {status === 'verification-link-sent' && <span className="mt-1 block font-medium">Se envió un nuevo enlace de verificación.</span>}
                                        </div>
                                    )}

                                    <CardActions saved={recentlySuccessful} savedLabel="Guardado">
                                        <Button size="sm" disabled={processing}>
                                            Guardar
                                        </Button>
                                    </CardActions>
                                </>
                            )}
                        </Form>
                    </BentoCard>

                    {/* Resumen de cuenta */}
                    <BentoCard className="md:col-span-2" bodyClassName="flex flex-col gap-3">
                        <ProfilePhoto name={auth.user.name} avatar={auth.user.avatar} tieneFotoPropia={auth.user.tiene_foto_propia} />
                        <div className="min-w-0 border-t pt-3">
                            <p className="truncate text-sm font-semibold">{auth.user.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{auth.user.email}</p>
                        </div>
                        <KeyValueList
                            items={[
                                {
                                    label: 'Correo',
                                    value: verificado ? (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-800 dark:bg-green-950/50 dark:text-green-300">
                                            <CircleCheck className="h-3 w-3" /> Verificado
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                                            <CircleAlert className="h-3 w-3" /> Sin verificar
                                        </span>
                                    ),
                                },
                                { label: 'Roles', value: <span className="tabular-nums">{roles.length}</span> },
                                { label: 'Permisos', value: <span className="tabular-nums">{permisos.length}</span> },
                                { label: 'Miembro desde', value: auth.user.created_at ? new Date(auth.user.created_at).toLocaleDateString('es-BO') : undefined },
                            ]}
                        />
                    </BentoCard>

                    {/* Empresa */}
                    <BentoCard title="Empresa" icon={Building2} className="md:col-span-3">
                        {empresa ? (
                            <KeyValueList
                                items={[
                                    { label: 'Nombre comercial', value: empresa.nombre_comercial },
                                    { label: 'Razón social', value: empresa.razon_social },
                                    { label: 'NIT', value: empresa.nit, mono: true },
                                ]}
                            />
                        ) : (
                            <p className="text-xs text-muted-foreground">Sin empresa asignada.</p>
                        )}
                    </BentoCard>

                    {/* Roles */}
                    <BentoCard title="Roles" icon={ShieldCheck} aside={<CountPill>{roles.length}</CountPill>} className="md:col-span-3">
                        {roles.length ? (
                            <div className="flex flex-wrap gap-1.5">
                                {roles.map((r) => (
                                    <span key={r} className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium">
                                        {r}
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <p className="text-xs text-muted-foreground">Sin roles asignados.</p>
                        )}
                    </BentoCard>

                    {/* Permisos: tabla densa agrupada por módulo */}
                    <BentoCard
                        title="Permisos"
                        description="Acciones habilitadas, agrupadas por módulo"
                        icon={KeyRound}
                        aside={
                            <>
                                <div className="relative hidden sm:block">
                                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                    <Input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Filtrar…" className="h-7 w-40 pl-7 text-xs" aria-label="Filtrar permisos" />
                                </div>
                                <CountPill>{permisos.length}</CountPill>
                            </>
                        }
                        bodyClassName="p-0"
                    >
                        {grupos.length ? (
                            <div className="max-h-96 overflow-auto">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-muted/60 text-left text-[11px] tracking-wide text-muted-foreground uppercase backdrop-blur">
                                        <tr>
                                            <th className="w-48 px-4 py-1.5 font-medium">Módulo</th>
                                            <th className="px-4 py-1.5 font-medium">Acciones</th>
                                            <th className="w-14 px-4 py-1.5 text-right font-medium">#</th>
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
                                                <td className="px-4 py-1.5 text-right font-mono text-xs tabular-nums text-muted-foreground">{acciones.length}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p className="px-4 py-3 text-xs text-muted-foreground">{filtro ? 'Ningún permiso coincide con el filtro.' : 'Sin permisos asignados.'}</p>
                        )}
                    </BentoCard>

                    {/* Zona de peligro */}
                    <DeleteUser />
                </BentoGrid>
            </SettingsLayout>
        </AppLayout>
    );
}
