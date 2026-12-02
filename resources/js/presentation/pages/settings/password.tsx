import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';
import { type BreadcrumbItem } from '@/types';
import { Form, Head } from '@inertiajs/react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useRef } from 'react';

import { BentoCard, BentoGrid, CardActions, Field, denseInput } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';

const breadcrumbs: BreadcrumbItem[] = [
    {
        title: 'Configuración de contraseña',
        href: '/settings/password',
    },
];

const recomendaciones = [
    'Mínimo 8 caracteres (obligatorio); mejor 12 o más',
    'Combina mayúsculas, minúsculas, números y símbolos',
    'No reutilices contraseñas de otros servicios',
    'Evita datos personales (nombre, fecha, CI)',
];

export default function Password() {
    const passwordInput = useRef<HTMLInputElement>(null);
    const currentPasswordInput = useRef<HTMLInputElement>(null);

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Configuración de contraseña" />

            <SettingsLayout>
                <BentoGrid>
                    <BentoCard title="Actualizar contraseña" icon={KeyRound} className="md:col-span-4">
                        <Form
                            method="PUT"
                            action="/settings/password"
                            options={{ preserveScroll: true }}
                            resetOnError={['password', 'password_confirmation', 'current_password']}
                            resetOnSuccess
                            onError={(errors) => {
                                if (errors.password) passwordInput.current?.focus();
                                if (errors.current_password) currentPasswordInput.current?.focus();
                            }}
                            className="grid gap-3"
                        >
                            {({ errors, processing, recentlySuccessful }) => (
                                <>
                                    <Field label="Contraseña actual" htmlFor="current_password" error={errors.current_password}>
                                        <Input id="current_password" ref={currentPasswordInput} name="current_password" type="password" className={denseInput} autoComplete="current-password" />
                                    </Field>

                                    <div className="grid gap-3 sm:grid-cols-2">
                                        <Field label="Nueva contraseña" htmlFor="password" error={errors.password}>
                                            <Input id="password" ref={passwordInput} name="password" type="password" className={denseInput} autoComplete="new-password" />
                                        </Field>
                                        <Field label="Confirmar contraseña" htmlFor="password_confirmation" error={errors.password_confirmation}>
                                            <Input id="password_confirmation" name="password_confirmation" type="password" className={denseInput} autoComplete="new-password" />
                                        </Field>
                                    </div>

                                    <CardActions saved={recentlySuccessful} savedLabel="Contraseña actualizada">
                                        <Button size="sm" disabled={processing}>
                                            Guardar contraseña
                                        </Button>
                                    </CardActions>
                                </>
                            )}
                        </Form>
                    </BentoCard>

                    <BentoCard title="Recomendaciones" icon={ShieldCheck} className="md:col-span-2">
                        <ul className="space-y-2 text-xs text-muted-foreground">
                            {recomendaciones.map((r) => (
                                <li key={r} className="flex gap-2">
                                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                                    {r}
                                </li>
                            ))}
                        </ul>
                    </BentoCard>
                </BentoGrid>
            </SettingsLayout>
        </AppLayout>
    );
}
