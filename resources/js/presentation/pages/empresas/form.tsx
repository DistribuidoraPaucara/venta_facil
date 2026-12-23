/**
 * Pages: Empresas form page (crear / editar) — Enterprise Minimal + Bento + Data-Dense
 * Logos: solo se envía un logo si es un File nuevo; para quitar uno guardado se envía `<campo>_eliminar=1`
 * (ver EmpresaController::procesarLogos).
 */
import { Head, Link, useForm } from '@inertiajs/react';
import { Building2, Image, MessageSquareText, Phone, Save, SlidersHorizontal, Star, ToggleRight } from 'lucide-react';
import React from 'react';
import toast from 'react-hot-toast';

import AppLayout from '@/layouts/app-layout';
import { cn } from '@/lib/utils';
import { BentoCard, BentoGrid, CountPill, Field, FormActions, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';
import empresasService from '@/infrastructure/services/empresas.service';
import type { Empresa } from '@/domain/entities/empresas';
import { FUNCIONALIDADES, type FuncionalidadKey } from '@/presentation/components/empresas/funcionalidades';
import { LogoUpload } from './components/logo-upload';

interface EmpresaFormPageProps {
    empresa?: Empresa | null;
}

type LogoKey = 'logo_principal' | 'logo_compacto' | 'logo_footer' | 'qr_pago' | 'fav_ico';

const LOGOS: { key: LogoKey; label: string; hint: string; accept: string; aspecto: 'square' | 'wide' }[] = [
    { key: 'logo_principal', label: 'Logo principal', hint: 'JPG, PNG, GIF · 4 MB', accept: 'image/jpeg,image/png,image/gif', aspecto: 'square' },
    { key: 'logo_compacto', label: 'Logo compacto', hint: 'JPG, PNG, GIF · 4 MB', accept: 'image/jpeg,image/png,image/gif', aspecto: 'square' },
    // Columna logo_footer: es el logo de la CABECERA de tickets y hojas A4 (no un pie)
    { key: 'logo_footer', label: 'Logo de impresiones', hint: 'Tickets y A4 · ideal en blanco y negro', accept: 'image/jpeg,image/png,image/gif', aspecto: 'square' },
    { key: 'qr_pago', label: 'QR de pago', hint: 'Se muestra en la venta para cobrar', accept: 'image/jpeg,image/png,image/gif', aspecto: 'square' },
    { key: 'fav_ico', label: 'Favicon', hint: 'ICO, PNG, SVG · 2 MB', accept: '.ico,image/png,image/svg+xml,image/x-icon', aspecto: 'square' },
];

type FormState = {
    nombre_comercial: string;
    razon_social: string;
    nit: string;
    telefono: string;
    email: string;
    sitio_web: string;
    direccion: string;
    ciudad: string;
    pais: string;
    mensaje_footer: string;
    mensaje_legal: string;
    activo: boolean;
    es_principal: boolean;
} & Record<FuncionalidadKey, boolean> &
    Record<LogoKey, File | null> &
    Record<`${LogoKey}_eliminar`, boolean>;

export default function EmpresaForm({ empresa }: EmpresaFormPageProps) {
    const editando = !!empresa;

    const breadcrumbs = [
        { title: 'Dashboard', href: '/' },
        { title: 'Empresas', href: empresasService.indexUrl() },
        { title: editando ? empresa!.nombre_comercial : 'Nueva empresa', href: '#' },
    ];

    const { data, setData, post, processing, errors, isDirty, transform } = useForm<FormState>({
        nombre_comercial: empresa?.nombre_comercial ?? '',
        razon_social: empresa?.razon_social ?? '',
        nit: empresa?.nit ?? '',
        telefono: empresa?.telefono ?? '',
        email: empresa?.email ?? '',
        sitio_web: empresa?.sitio_web ?? '',
        direccion: empresa?.direccion ?? '',
        ciudad: empresa?.ciudad ?? '',
        pais: empresa?.pais ?? '',
        mensaje_footer: empresa?.mensaje_footer ?? '',
        mensaje_legal: empresa?.mensaje_legal ?? '',
        activo: empresa?.activo ?? true,
        es_principal: empresa?.es_principal ?? false,
        ...(Object.fromEntries(FUNCIONALIDADES.map((f) => [f.key, empresa ? Boolean(empresa[f.key]) : f.key === 'imprimir_al_crear_venta'])) as Record<FuncionalidadKey, boolean>),
        logo_principal: null,
        logo_compacto: null,
        logo_footer: null,
        qr_pago: null,
        fav_ico: null,
        logo_principal_eliminar: false,
        logo_compacto_eliminar: false,
        logo_footer_eliminar: false,
        qr_pago_eliminar: false,
        fav_ico_eliminar: false,
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        // No enviar logos sin cambios (el backend los valida como archivo) ni flags de quitar en falso
        transform((d) => {
            const out: Record<string, unknown> = { ...d };
            LOGOS.forEach(({ key }) => {
                if (!(d[key] instanceof File)) delete out[key];
                if (!d[`${key}_eliminar`]) delete out[`${key}_eliminar`];
            });
            if (editando) out._method = 'put';
            return out;
        });
        post(editando ? empresasService.updateUrl(empresa!.id) : empresasService.storeUrl(), {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => toast.success(editando ? 'Empresa actualizada.' : 'Empresa creada.'),
            onError: () => toast.error('Revisa los campos marcados.'),
        });
    };

    const nFuncs = FUNCIONALIDADES.filter((f) => data[f.key]).length;
    const err = errors as Record<string, string | undefined>;

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={editando ? `Editar ${empresa!.nombre_comercial}` : 'Nueva empresa'} />

            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={editando ? <>Editar empresa · {empresa!.nombre_comercial}</> : 'Nueva empresa'}
                    description={editando ? <span className="font-mono">ID {empresa!.id}</span> : 'Identidad, contacto, logos y funcionalidades habilitadas'}
                />

                <BentoGrid>
                    {/* Columna principal */}
                    <div className="flex flex-col gap-3 md:col-span-4">
                        <BentoCard title="Identidad" icon={Building2}>
                            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem]">
                                <Field label="Nombre comercial" htmlFor="nombre_comercial" error={err.nombre_comercial} required>
                                    <Input id="nombre_comercial" className={denseInput} value={data.nombre_comercial} onChange={(e) => setData('nombre_comercial', e.target.value)} required autoFocus={!editando} />
                                </Field>
                                <Field label="Razón social" htmlFor="razon_social" error={err.razon_social} required>
                                    <Input id="razon_social" className={denseInput} value={data.razon_social} onChange={(e) => setData('razon_social', e.target.value)} required />
                                </Field>
                                <Field label="NIT" htmlFor="nit" error={err.nit}>
                                    <Input id="nit" className={`${denseInput} font-mono`} value={data.nit} onChange={(e) => setData('nit', e.target.value)} maxLength={20} />
                                </Field>
                            </div>
                        </BentoCard>

                        <BentoCard title="Contacto y ubicación" icon={Phone} bodyClassName="grid gap-3">
                            <div className="grid gap-3 sm:grid-cols-3">
                                <Field label="Teléfono" htmlFor="telefono" error={err.telefono}>
                                    <Input id="telefono" type="tel" className={denseInput} value={data.telefono} onChange={(e) => setData('telefono', e.target.value)} maxLength={20} />
                                </Field>
                                <Field label="Correo" htmlFor="email" error={err.email}>
                                    <Input id="email" type="email" className={denseInput} value={data.email} onChange={(e) => setData('email', e.target.value)} />
                                </Field>
                                <Field label="Sitio web" htmlFor="sitio_web" error={err.sitio_web}>
                                    <Input id="sitio_web" className={denseInput} value={data.sitio_web} onChange={(e) => setData('sitio_web', e.target.value)} placeholder="https://" />
                                </Field>
                            </div>
                            <div className="grid gap-3 border-t pt-3 sm:grid-cols-4">
                                <Field label="Dirección" htmlFor="direccion" error={err.direccion} className="sm:col-span-2">
                                    <Input id="direccion" className={denseInput} value={data.direccion} onChange={(e) => setData('direccion', e.target.value)} />
                                </Field>
                                <Field label="Ciudad" htmlFor="ciudad" error={err.ciudad}>
                                    <Input id="ciudad" className={denseInput} value={data.ciudad} onChange={(e) => setData('ciudad', e.target.value)} />
                                </Field>
                                <Field label="País" htmlFor="pais" error={err.pais}>
                                    <Input id="pais" className={denseInput} value={data.pais} onChange={(e) => setData('pais', e.target.value)} />
                                </Field>
                            </div>
                        </BentoCard>

                        <BentoCard title="Logos y QR" description="Se aplican al guardar" icon={Image}>
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                                {LOGOS.map((l) => (
                                    <LogoUpload
                                        key={l.key}
                                        id={l.key}
                                        label={l.label}
                                        hint={l.hint}
                                        accept={l.accept}
                                        aspecto={l.aspecto}
                                        actual={empresa?.[l.key]}
                                        archivo={data[l.key]}
                                        quitar={data[`${l.key}_eliminar`]}
                                        onArchivo={(f) => setData(l.key, f)}
                                        onQuitar={(q) => setData(`${l.key}_eliminar`, q)}
                                        error={err[l.key]}
                                    />
                                ))}
                            </div>
                        </BentoCard>

                        <BentoCard title="Mensajes en documentos" icon={MessageSquareText}>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field label="Pie de página" htmlFor="mensaje_footer" error={err.mensaje_footer} hint="Máx. 500 caracteres">
                                    <Textarea id="mensaje_footer" className="min-h-20 text-sm" value={data.mensaje_footer} onChange={(e) => setData('mensaje_footer', e.target.value)} rows={3} maxLength={500} />
                                </Field>
                                <Field label="Mensaje legal" htmlFor="mensaje_legal" error={err.mensaje_legal}>
                                    <Textarea id="mensaje_legal" className="min-h-20 text-sm" value={data.mensaje_legal} onChange={(e) => setData('mensaje_legal', e.target.value)} rows={3} />
                                </Field>
                            </div>
                        </BentoCard>
                    </div>

                    {/* Columna lateral */}
                    <div className="flex flex-col gap-3 md:col-span-2">
                        <BentoCard title="Estado" icon={ToggleRight} bodyClassName="grid gap-1 p-2">
                            <label htmlFor="activo" className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/50">
                                <Checkbox id="activo" checked={data.activo} onCheckedChange={(c) => setData('activo', c === true)} className="mt-0.5" />
                                <span>
                                    <span className="block text-sm font-medium">Empresa activa</span>
                                    <span className="block text-[11px] text-muted-foreground">Desmárcala para desactivarla sin borrarla</span>
                                </span>
                            </label>
                            <label htmlFor="es_principal" className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/50">
                                <Checkbox id="es_principal" checked={data.es_principal} onCheckedChange={(c) => setData('es_principal', c === true)} className="mt-0.5" />
                                <span>
                                    <span className="flex items-center gap-1 text-sm font-medium">
                                        <Star className="h-3 w-3" /> Empresa principal
                                    </span>
                                    <span className="block text-[11px] text-muted-foreground">Solo una puede serlo: si está activa, al guardar se desmarca la anterior</span>
                                </span>
                            </label>
                        </BentoCard>

                        <BentoCard title="Funcionalidades" icon={SlidersHorizontal} aside={<CountPill>{nFuncs}/{FUNCIONALIDADES.length}</CountPill>} bodyClassName="grid gap-px p-2">
                            {FUNCIONALIDADES.map((f) => (
                                <label
                                    key={f.key}
                                    htmlFor={f.key}
                                    className={cn('flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/50', data[f.key] && 'bg-muted/40')}
                                >
                                    <Checkbox id={f.key} checked={data[f.key]} onCheckedChange={(c) => setData(f.key, c === true)} className="mt-0.5" />
                                    <f.icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', data[f.key] ? 'text-foreground' : 'text-muted-foreground')} />
                                    <span className="min-w-0">
                                        <span className="block text-sm font-medium">{f.label}</span>
                                        <span className="block text-[11px] text-muted-foreground">{f.descripcion}</span>
                                    </span>
                                </label>
                            ))}
                        </BentoCard>

                    </div>

                    <FormActions saved={false}>
                        {isDirty && editando && (
                            <span className="mr-auto rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Sin guardar</span>
                        )}
                        <Button type="button" variant="outline" size="sm" asChild>
                            <Link href={empresasService.indexUrl()}>Cancelar</Link>
                        </Button>
                        <Button type="submit" size="sm" disabled={processing}>
                            <Save className="h-4 w-4" />
                            {processing ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear empresa'}
                        </Button>
                    </FormActions>
                </BentoGrid>
            </form>
        </AppLayout>
    );
}
