// Crear / editar Tipo de Operación de Caja — Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui.tsx)
import { Head, Link, useForm } from '@inertiajs/react';
import AppLayout from '@/layouts/app-layout';
import type { TipoOperacionCaja, TipoOperacionCajaFormData } from '@/domain/entities/tipo-operacion-caja';
import { BentoCard, BentoGrid, Field, FormActions, KeyValueList, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';
import { cn } from '@/lib/utils';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Info, Lock, Save, Tag, Wrench, type LucideIcon } from 'lucide-react';

type Item = TipoOperacionCaja & { movimientos_count?: number };

interface Props {
    'tipo-operacion-caja'?: Item | null;
}

const BASE = '/tipo-operacion-caja';

const DIRECCIONES: { valor: string; label: string; icon: LucideIcon; iconCls: string; efecto: string }[] = [
    { valor: 'ENTRADA', label: 'Entrada', icon: ArrowDownLeft, iconCls: 'text-green-600 dark:text-green-400', efecto: 'Suma al saldo de caja y al cierre. Aparece al registrar ingresos.' },
    { valor: 'SALIDA', label: 'Salida', icon: ArrowUpRight, iconCls: 'text-red-600 dark:text-red-400', efecto: 'Resta del saldo de caja y del cierre. Aparece al registrar egresos.' },
    { valor: 'AJUSTE', label: 'Ajuste', icon: Wrench, iconCls: 'text-muted-foreground', efecto: 'Corrección de diferencias (sobrante / faltante al cerrar).' },
    { valor: 'ESPECIAL', label: 'Especial', icon: Lock, iconCls: 'text-muted-foreground', efecto: 'Operación del sistema, como apertura y cierre.' },
];

export default function TipoOperacionCajaFormPage({ 'tipo-operacion-caja': tipo }: Props) {
    const esEdicion = Boolean(tipo?.id);
    const usos = tipo?.movimientos_count ?? 0;
    const codigoBloqueado = esEdicion && usos > 0;

    const { data, setData, post, put, processing, errors, isDirty } = useForm<TipoOperacionCajaFormData>({
        codigo: tipo?.codigo ?? '',
        nombre: tipo?.nombre ?? '',
        descripcion: tipo?.descripcion ?? '',
        direccion: tipo?.direccion ?? '',
        activo: tipo?.activo ?? true,
    });

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (esEdicion) put(`${BASE}/${tipo!.id}`, { preserveScroll: true });
        else post(BASE, { preserveScroll: true });
    };

    const direccionCambiada = esEdicion && usos > 0 && (data.direccion || '') !== (tipo?.direccion || '');
    const titulo = esEdicion ? `Editar: ${tipo!.nombre}` : 'Nuevo tipo de operación';

    return (
        <AppLayout
            breadcrumbs={[
                { title: 'Tipos de operación de caja', href: BASE },
                { title: esEdicion ? 'Editar' : 'Nuevo', href: esEdicion ? `${BASE}/${tipo!.id}/edit` : `${BASE}/create` },
            ]}
        >
            <Head title={titulo} />

            <form onSubmit={submit} className="mx-auto w-full max-w-7xl px-4 py-5">
                <PageHeader
                    title={titulo}
                    description={esEdicion ? 'Actualice los datos del tipo de operación' : 'Defina cómo se clasifica un nuevo movimiento de caja'}
                />

                <BentoGrid>
                    <div className="grid content-start gap-3 md:col-span-4">
                        <BentoCard title="Datos" icon={Tag} bodyClassName="grid gap-3">
                            <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
                                <Field
                                    label="Código"
                                    htmlFor="codigo"
                                    error={errors.codigo}
                                    required
                                    hint={codigoBloqueado ? 'Bloqueado: el tipo ya tiene movimientos' : 'MAYÚSCULAS, sin espacios (ej. GASTOS)'}
                                >
                                    <Input
                                        id="codigo"
                                        value={data.codigo}
                                        onChange={(e) => setData('codigo', e.target.value.toUpperCase().replace(/\s+/g, '_'))}
                                        placeholder="CODIGO"
                                        maxLength={50}
                                        readOnly={codigoBloqueado}
                                        className={cn(denseInput, 'font-mono', codigoBloqueado && 'bg-muted/50 text-muted-foreground')}
                                        autoFocus={!esEdicion}
                                        required
                                    />
                                </Field>
                                <Field label="Nombre" htmlFor="nombre" error={errors.nombre} required>
                                    <Input
                                        id="nombre"
                                        value={data.nombre}
                                        onChange={(e) => setData('nombre', e.target.value)}
                                        placeholder="Ej: Gastos Generales"
                                        maxLength={255}
                                        className={denseInput}
                                        required
                                    />
                                </Field>
                            </div>

                            <Field label="Descripción" htmlFor="descripcion" error={errors.descripcion}>
                                <Textarea
                                    id="descripcion"
                                    rows={2}
                                    className="min-h-14 text-sm"
                                    value={data.descripcion ?? ''}
                                    onChange={(e) => setData('descripcion', e.target.value)}
                                    placeholder="Para qué se usa (opcional)"
                                />
                            </Field>

                            <label htmlFor="activo" className="flex items-center gap-2 text-sm">
                                <input
                                    id="activo"
                                    type="checkbox"
                                    checked={data.activo ?? true}
                                    onChange={(e) => setData('activo', e.target.checked)}
                                    className="h-4 w-4 rounded border-input accent-foreground"
                                />
                                Activo
                                <span className="text-xs text-muted-foreground">· los inactivos no aparecen al registrar movimientos</span>
                            </label>
                        </BentoCard>

                        <BentoCard title="Dirección" description="Define si el movimiento suma o resta al saldo de caja" bodyClassName="grid gap-2">
                            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Dirección">
                                {DIRECCIONES.map((d) => {
                                    const Icon = d.icon;
                                    const activo = data.direccion === d.valor;
                                    return (
                                        <button
                                            key={d.valor}
                                            type="button"
                                            role="radio"
                                            aria-checked={activo}
                                            onClick={() => setData('direccion', d.valor)}
                                            className={cn(
                                                'flex items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors',
                                                activo ? 'border-foreground bg-muted/50 ring-1 ring-foreground' : 'hover:bg-muted/40',
                                            )}
                                        >
                                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-background">
                                                <Icon className={cn('h-3.5 w-3.5', d.iconCls)} />
                                            </span>
                                            <span className="min-w-0">
                                                <span className="block text-sm font-medium">{d.label}</span>
                                                <span className="block text-[11px] text-muted-foreground">{d.efecto}</span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            {!data.direccion && (
                                <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                    <AlertTriangle className="h-3.5 w-3.5" /> Sin dirección, el cierre de caja no considera los movimientos de este tipo.
                                </p>
                            )}
                            {direccionCambiada && (
                                <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                    <AlertTriangle className="h-3.5 w-3.5" /> Cambiar la dirección afecta cómo se calculan los {usos.toLocaleString('es-BO')} movimientos existentes.
                                </p>
                            )}
                            {errors.direccion && <p className="text-xs text-red-600 dark:text-red-400">{errors.direccion}</p>}
                        </BentoCard>
                    </div>

                    <BentoCard title="Resumen" icon={Info} className="md:sticky md:top-4 md:col-span-2 md:self-start" bodyClassName="grid gap-3">
                        <KeyValueList
                            items={[
                                { label: 'Código', value: data.codigo || '—', mono: true },
                                { label: 'Dirección', value: DIRECCIONES.find((d) => d.valor === data.direccion)?.label ?? 'Sin dirección' },
                                { label: 'Estado', value: data.activo ? 'Activo' : 'Inactivo' },
                                ...(esEdicion ? [{ label: 'Movimientos registrados', value: usos.toLocaleString('es-BO'), mono: true }] : []),
                                ...(esEdicion ? [{ label: 'ID', value: `#${tipo!.id}`, mono: true }] : []),
                            ]}
                        />
                        {codigoBloqueado && (
                            <p className="rounded-md border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
                                Este tipo ya se usó en movimientos de caja. El código no se puede cambiar y el tipo no se puede eliminar; si ya no se usa, desactívelo.
                            </p>
                        )}
                    </BentoCard>

                    <FormActions saved={false}>
                        <Button type="button" variant="outline" size="sm" asChild>
                            <Link href={BASE}>Cancelar</Link>
                        </Button>
                        <Button type="submit" size="sm" disabled={processing || (esEdicion && !isDirty)}>
                            <Save className="h-4 w-4" />
                            {processing ? 'Guardando…' : esEdicion ? 'Guardar cambios' : 'Crear tipo'}
                        </Button>
                    </FormActions>
                </BentoGrid>
            </form>
        </AppLayout>
    );
}
