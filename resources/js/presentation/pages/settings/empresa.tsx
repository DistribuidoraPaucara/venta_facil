import { type BreadcrumbItem, type SharedData } from '@/types';
import { Form, Head, usePage } from '@inertiajs/react';
import { Building2, ImageIcon, MapPin, MessageSquareText, Phone, ShieldAlert, SlidersHorizontal, Upload } from 'lucide-react';
import { useState } from 'react';

import { BentoCard, BentoGrid, CountPill, Field, FormActions, denseInput } from '@/presentation/components/bento/bento-ui';
import { FUNCIONALIDADES, type FuncionalidadKey } from '@/presentation/components/empresas/funcionalidades';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';
import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';

interface EmpresaData {
    id: number;
    nombre_comercial: string;
    razon_social: string;
    nit: string;
    telefono?: string;
    email?: string;
    sitio_web?: string;
    direccion?: string;
    ciudad?: string;
    pais?: string;
    logo_principal?: string;
    mensaje_footer?: string;
    mensaje_legal?: string;
}

type EmpresaConFuncionalidades = EmpresaData & Partial<Record<FuncionalidadKey, boolean>>;

const breadcrumbs: BreadcrumbItem[] = [
    {
        title: 'Configuración de empresa',
        href: '/settings/empresa',
    },
];

export default function EmpresaSettings({ empresa }: { empresa: EmpresaConFuncionalidades }) {
    const { auth } = usePage<SharedData>().props;
    const [logoPreview, setLogoPreview] = useState<string | null>(empresa?.logo_principal || null);
    const [logoNombre, setLogoNombre] = useState<string | null>(null);

    // Verificar permiso (misma regla que la ruta en routes/settings.php)
    const canEditEmpresa = auth.permissions?.includes('empresas.edit');

    if (!canEditEmpresa) {
        return (
            <AppLayout breadcrumbs={breadcrumbs}>
                <Head title="Configuración de empresa" />
                <SettingsLayout>
                    <BentoCard title="Acceso restringido" icon={ShieldAlert} tone="danger">
                        <p className="text-sm text-muted-foreground">
                            No tienes el permiso <code className="rounded bg-muted px-1 font-mono text-xs">empresas.edit</code> para editar la información de la empresa.
                        </p>
                    </BentoCard>
                </SettingsLayout>
            </AppLayout>
        );
    }

    const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setLogoNombre(`${file.name} · ${(file.size / 1024).toFixed(0)} KB`);
        const reader = new FileReader();
        reader.onloadend = () => setLogoPreview(reader.result as string);
        reader.readAsDataURL(file);
    };

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Configuración de empresa" />

            <SettingsLayout>
                <Form method="post" action="/settings/empresa" options={{ preserveScroll: true }} encType="multipart/form-data">
                    {({ processing, recentlySuccessful, errors }) => (
                        <BentoGrid>
                            {/* PATCH vía POST para que PHP procese el archivo del logo (multipart) */}
                            <input type="hidden" name="_method" value="PATCH" />

                            {/* Logo */}
                            <BentoCard title="Logo" description="JPEG, PNG o GIF · máx. 4 MB" icon={ImageIcon} className="md:col-span-2 md:row-span-2" bodyClassName="flex flex-col gap-3">
                                <label
                                    htmlFor="logo_principal"
                                    className="group relative flex aspect-square w-full cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed bg-muted/30 transition-colors hover:border-foreground/40 hover:bg-muted/50"
                                >
                                    {logoPreview ? (
                                        <img src={logoPreview} alt="Vista previa del logo" className="h-full w-full object-contain p-4" />
                                    ) : (
                                        <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
                                            <Upload className="h-5 w-5" />
                                            Subir logo
                                        </span>
                                    )}
                                    {logoPreview && (
                                        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-background/90 py-1.5 text-xs font-medium opacity-0 transition-opacity group-hover:opacity-100">
                                            <Upload className="h-3.5 w-3.5" /> Cambiar
                                        </span>
                                    )}
                                </label>
                                <input id="logo_principal" type="file" name="logo_principal" accept="image/jpeg,image/png,image/gif" onChange={handleLogoChange} className="sr-only" />
                                <p className="truncate text-[11px] text-muted-foreground">{logoNombre ?? (empresa.logo_principal ? 'Logo actual' : 'Sin logo')}</p>
                                {errors.logo_principal && <p className="text-xs text-red-600 dark:text-red-400">{errors.logo_principal}</p>}
                            </BentoCard>

                            {/* Identidad */}
                            <BentoCard title="Datos básicos" description="Identidad legal y comercial" icon={Building2} className="md:col-span-4">
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <Field label="Nombre comercial" htmlFor="nombre_comercial" error={errors.nombre_comercial} required>
                                        <Input id="nombre_comercial" name="nombre_comercial" className={denseInput} defaultValue={empresa.nombre_comercial} required />
                                    </Field>
                                    <Field label="Razón social" htmlFor="razon_social" error={errors.razon_social} required>
                                        <Input id="razon_social" name="razon_social" className={denseInput} defaultValue={empresa.razon_social} required />
                                    </Field>
                                    <Field label="NIT" htmlFor="nit" error={errors.nit}>
                                        <Input id="nit" name="nit" className={`${denseInput} font-mono`} defaultValue={empresa.nit || ''} maxLength={20} />
                                    </Field>
                                </div>
                            </BentoCard>

                            {/* Contacto */}
                            <BentoCard title="Contacto" icon={Phone} className="md:col-span-4">
                                <div className="grid gap-3 sm:grid-cols-3">
                                    <Field label="Teléfono" htmlFor="telefono" error={errors.telefono}>
                                        <Input id="telefono" name="telefono" type="tel" className={denseInput} defaultValue={empresa.telefono || ''} maxLength={20} />
                                    </Field>
                                    <Field label="Email" htmlFor="email" error={errors.email}>
                                        <Input id="email" name="email" type="email" className={denseInput} defaultValue={empresa.email || ''} />
                                    </Field>
                                    <Field label="Sitio web" htmlFor="sitio_web" error={errors.sitio_web}>
                                        <Input id="sitio_web" name="sitio_web" type="url" className={denseInput} defaultValue={empresa.sitio_web || ''} placeholder="https://" />
                                    </Field>
                                </div>
                            </BentoCard>

                            {/* Ubicación */}
                            <BentoCard title="Ubicación" icon={MapPin}>
                                <div className="grid gap-3 sm:grid-cols-4">
                                    <Field label="Dirección" htmlFor="direccion" error={errors.direccion} className="sm:col-span-2">
                                        <Input id="direccion" name="direccion" className={denseInput} defaultValue={empresa.direccion || ''} />
                                    </Field>
                                    <Field label="Ciudad" htmlFor="ciudad" error={errors.ciudad}>
                                        <Input id="ciudad" name="ciudad" className={denseInput} defaultValue={empresa.ciudad || ''} />
                                    </Field>
                                    <Field label="País" htmlFor="pais" error={errors.pais}>
                                        <Input id="pais" name="pais" className={denseInput} defaultValue={empresa.pais || ''} />
                                    </Field>
                                </div>
                            </BentoCard>

                            {/* Mensajes */}
                            <BentoCard title="Mensajes en documentos" description="Textos que aparecen en los documentos impresos" icon={MessageSquareText}>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <Field label="Pie de página" htmlFor="mensaje_footer" error={errors.mensaje_footer} hint="Máx. 500 caracteres">
                                        <Textarea id="mensaje_footer" name="mensaje_footer" className="min-h-20 text-sm" defaultValue={empresa.mensaje_footer || ''} rows={3} maxLength={500} />
                                    </Field>
                                    <Field label="Mensaje legal" htmlFor="mensaje_legal" error={errors.mensaje_legal}>
                                        <Textarea id="mensaje_legal" name="mensaje_legal" className="min-h-20 text-sm" defaultValue={empresa.mensaje_legal || ''} rows={3} />
                                    </Field>
                                </div>
                            </BentoCard>

                            {/* Funcionalidades: hidden "0" + checkbox "1" para que también se envíen las desmarcadas */}
                            <BentoCard
                                title="Funcionalidades"
                                description="Opciones del sistema habilitadas para tu empresa"
                                icon={SlidersHorizontal}
                                aside={<CountPill>{FUNCIONALIDADES.filter((f) => empresa[f.key]).length}/{FUNCIONALIDADES.length}</CountPill>}
                                bodyClassName="grid gap-1 p-2 sm:grid-cols-2 lg:grid-cols-4"
                            >
                                {FUNCIONALIDADES.map((f) => (
                                    <label key={f.key} htmlFor={f.key} className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/50">
                                        <input type="hidden" name={f.key} value="0" />
                                        <Checkbox id={f.key} name={f.key} value="1" defaultChecked={Boolean(empresa[f.key])} className="mt-0.5" />
                                        <f.icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                        <span className="min-w-0">
                                            <span className="block text-sm font-medium">{f.label}</span>
                                            <span className="block text-[11px] text-muted-foreground">{f.descripcion}</span>
                                            {errors[f.key] && <span className="block text-[11px] text-red-600 dark:text-red-400">{errors[f.key]}</span>}
                                        </span>
                                    </label>
                                ))}
                            </BentoCard>

                            <FormActions saved={recentlySuccessful}>
                                <Button size="sm" disabled={processing}>
                                    {processing ? 'Guardando…' : 'Guardar cambios'}
                                </Button>
                            </FormActions>
                        </BentoGrid>
                    )}
                </Form>
            </SettingsLayout>
        </AppLayout>
    );
}
