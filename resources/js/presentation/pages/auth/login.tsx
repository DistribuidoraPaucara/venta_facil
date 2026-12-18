/**
 * Login — Enterprise Minimal + Bento + Data-Dense
 *  - Grilla bento de 6 columnas: panel de marca/módulos (3) + tarjeta de acceso (3).
 *  - Neutros para casi todo; color solo en chips de módulos y estados (éxito / aviso).
 */
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, Field, STAT_ACCENTS, type StatAccent } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { home } from '@/routes';
import { Form, Head, Link, usePage } from '@inertiajs/react';
import {
    BarChart3,
    CheckCircle2,
    Eye,
    EyeOff,
    LoaderCircle,
    Lock,
    LogIn,
    type LucideIcon,
    Package,
    ShieldCheck,
    ShoppingCart,
    Truck,
    TriangleAlert,
    User,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useState } from 'react';

interface LoginProps {
    status?: string;
}

interface SiteConfiguration {
    nombre: string;
    imagen: string | null;
}

const MODULES: { label: string; hint: string; icon: LucideIcon; accent: StatAccent }[] = [
    { label: 'Ventas', hint: 'Proformas y facturación', icon: ShoppingCart, accent: 'emerald' },
    { label: 'Inventario', hint: 'Stock por almacén', icon: Package, accent: 'cyan' },
    { label: 'Logística', hint: 'Entregas y rutas', icon: Truck, accent: 'violet' },
    { label: 'Reportes', hint: 'Indicadores del negocio', icon: BarChart3, accent: 'blue' },
];

export default function Login({ status }: LoginProps) {
    const { props } = usePage<{ site?: SiteConfiguration | null; auth?: any }>();
    const [showPassword, setShowPassword] = useState(false);
    const [capsLock, setCapsLock] = useState(false);

    const logoSrc = props.site?.imagen || import.meta.env.VITE_LOGO_SVG || '/logo.svg';
    const siteName = props.site?.nombre || import.meta.env.VITE_LOGO_ALT || 'Distribuidora Paucara';
    const today = new Date().toLocaleDateString('es-BO', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' });

    // ✅ Log cuando el usuario se autentica (el token está disponible en props.auth.sanctumToken)
    useEffect(() => {
        console.log('🔍 [Login Debug] Verificando autenticación...');
        console.log(
            '🔍 [Login Debug] props.auth:',
            JSON.stringify(
                props?.auth,
                (key, value) => {
                    // No mostrar el token completo en logs (seguridad), solo primeros 20 caracteres
                    if (key === 'sanctumToken' && typeof value === 'string') {
                        return `${value.substring(0, 20)}...`;
                    }
                    return value;
                },
                2,
            ),
        );

        if (props?.auth?.user) {
            console.log(`✅ Usuario autenticado: ${props?.auth?.user?.name} (ID: ${props?.auth?.user?.id})`);

            const sanctumToken = props?.auth?.sanctumToken;
            if (sanctumToken) {
                console.log(`✅ ✓ Token SANCTUM disponible en props.auth.sanctumToken`);
                console.log(`✅ Token: ${sanctumToken.substring(0, 20)}...`);
            } else {
                console.error(`❌ ✗ Token SANCTUM NO disponible en props.auth.sanctumToken`);
                console.error(`❌ Esto causará fallback a localStorage (puede reutilizar token viejo)`);
            }
        } else {
            console.log('⏳ Usuario aún no autenticado...');
        }
    }, [props?.auth?.sanctumToken, props?.auth?.user]);

    const detectCapsLock = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState?.('CapsLock') ?? false);

    return (
        <div className="relative flex min-h-svh items-center justify-center bg-muted/40 p-4 md:p-8">
            <Head title="Iniciar sesión" />

            {/* Retícula sutil de fondo */}
            <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(0_0_0/0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgb(0_0_0/0.04)_1px,transparent_1px)] [background-size:32px_32px] dark:bg-[linear-gradient(to_right,rgb(255_255_255/0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.03)_1px,transparent_1px)]"
            />

            <BentoGrid className="relative z-10 w-full max-w-4xl animate-in fade-in duration-300">
                {/* ── Panel de marca (solo escritorio) ─────────────────────────── */}
                <aside className="hidden flex-col rounded-lg border bg-card shadow-xs md:col-span-3 md:flex">
                    <Link href={home()} className="flex items-center gap-3 border-b px-4 py-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-background p-1">
                            <img src={logoSrc} alt={siteName} className="h-full w-full object-contain" />
                        </span>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-semibold tracking-tight">{siteName}</p>
                            <p className="text-xs text-muted-foreground">Sistema de gestión comercial</p>
                        </div>
                    </Link>

                    <div className="grid flex-1 grid-cols-2 gap-2 p-4">
                        {MODULES.map(({ label, hint, icon: Icon, accent }) => (
                            <div
                                key={label}
                                className={cn(
                                    'relative flex flex-col gap-2 overflow-hidden rounded-md border bg-background px-3 py-2.5',
                                    'before:absolute before:inset-y-0 before:left-0 before:w-0.5',
                                    STAT_ACCENTS[accent].bar,
                                )}
                            >
                                <span className={cn('flex h-6 w-6 items-center justify-center rounded-md', STAT_ACCENTS[accent].chip)}>
                                    <Icon className="h-3.5 w-3.5" />
                                </span>
                                <div>
                                    <p className="text-sm font-medium leading-5">{label}</p>
                                    <p className="text-[11px] text-muted-foreground">{hint}</p>
                                </div>
                            </div>
                        ))}
                    </div>

                    <footer className="flex items-center justify-between gap-3 border-t px-4 py-2.5 text-[11px] text-muted-foreground">
                        <span className="capitalize">{today}</span>
                        <span className="flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            Conexión segura
                        </span>
                    </footer>
                </aside>

                {/* ── Tarjeta de acceso ────────────────────────────────────────── */}
                <BentoCard
                    icon={LogIn}
                    title="Iniciar sesión"
                    description="Ingresa tu correo o usuario y contraseña"
                    className="md:col-span-3"
                    bodyClassName="flex flex-col justify-center"
                >
                    {/* Logo compacto en móvil */}
                    <div className="mb-4 flex items-center gap-2.5 md:hidden">
                        <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-md border bg-background p-1">
                            <img src={logoSrc} alt={siteName} className="h-full w-full object-contain" />
                        </span>
                        <span className="truncate text-sm font-semibold">{siteName}</span>
                    </div>

                    {status && (
                        <p className="mb-4 flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            {status}
                        </p>
                    )}

                    <Form method="POST" action="/login" resetOnSuccess={['password']} className="grid gap-4">
                        {({ processing, errors }) => (
                            <>
                                <Field label="Correo o usuario" htmlFor="email" error={errors.email}>
                                    <div className="relative">
                                        <User className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            id="email"
                                            type="text"
                                            name="email"
                                            required
                                            autoFocus
                                            tabIndex={1}
                                            autoComplete="username"
                                            placeholder="correo@ejemplo.com o usuario"
                                            aria-invalid={!!errors.email}
                                            className="h-9 pl-8 text-sm"
                                        />
                                    </div>
                                </Field>

                                <Field
                                    label="Contraseña"
                                    htmlFor="password"
                                    error={errors.password}
                                    hint={
                                        capsLock ? (
                                            <span className="flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                                                <TriangleAlert className="h-3 w-3" />
                                                Bloq Mayús activado
                                            </span>
                                        ) : undefined
                                    }
                                >
                                    <div className="relative">
                                        <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            id="password"
                                            type={showPassword ? 'text' : 'password'}
                                            name="password"
                                            required
                                            tabIndex={2}
                                            autoComplete="current-password"
                                            placeholder="••••••••"
                                            aria-invalid={!!errors.password}
                                            onKeyDown={detectCapsLock}
                                            onKeyUp={detectCapsLock}
                                            onBlur={() => setCapsLock(false)}
                                            className="h-9 pl-8 pr-9 text-sm"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword((v) => !v)}
                                            className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                            tabIndex={-1}
                                            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                        >
                                            {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                        </button>
                                    </div>
                                </Field>

                                <div className="flex items-center gap-2">
                                    <Checkbox id="remember" name="remember" tabIndex={3} />
                                    <Label htmlFor="remember" className="cursor-pointer text-xs font-normal text-muted-foreground">
                                        Mantener la sesión iniciada
                                    </Label>
                                </div>

                                <Button
                                    type="submit"
                                    tabIndex={4}
                                    disabled={processing}
                                    className="h-9 w-full bg-red-600 text-white shadow-xs hover:bg-red-700 focus-visible:ring-red-500/30 dark:bg-red-600 dark:hover:bg-red-500"
                                >
                                    {processing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                                    {processing ? 'Verificando…' : 'Iniciar sesión'}
                                </Button>
                            </>
                        )}
                    </Form>

                    <p className="mt-4 border-t pt-3 text-center text-[11px] text-muted-foreground">
                        ¿Problemas para ingresar? Contacta al administrador del sistema.
                    </p>
                </BentoCard>
            </BentoGrid>
        </div>
    );
}
