// Application Layer: Generic form container — Enterprise Minimal + Bento + Data-Dense
import { useGenericForm } from '@/application/hooks/use-generic-form';
import type { BaseEntity, BaseFormData, BaseService, FormSection, ModuleConfig } from '@/domain/entities/generic';
import { cn } from '@/lib/utils';
import { BentoCard } from '@/presentation/components/bento/bento-ui';
import GenericFormFields from '@/presentation/components/generic/generic-form-fields';
import { resolverIcono } from '@/presentation/components/modulo-icon';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import { AlertCircle, ArrowLeft, Loader2, RotateCcw, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface GenericFormContainerProps<T extends BaseEntity, F extends BaseFormData> {
    entity?: T | null;
    config: ModuleConfig<T, F>;
    service: BaseService<T, F>;
    initialData: F;
    loadOptions?: (fieldKey: string) => Promise<Array<{ value: string | number; label: string }>>;
    extraData?: Record<string, unknown>;
}

// Secciones: navegación vertical (como Ajustes) + tarjeta con los campos de la sección activa
interface SectionsProps<F extends BaseFormData> {
    sections: FormSection[];
    groupedFields: Record<string, ModuleConfig<BaseEntity, F>['formFields']>;
    data: F;
    errors: Partial<Record<keyof F, string>>;
    onChange: (key: keyof F, value: unknown) => void;
    disabled: boolean;
    loadOptions?: (fieldKey: string) => Promise<Array<{ value: string | number; label: string }>>;
    extraData?: Record<string, unknown>;
}

function FormSections<F extends BaseFormData>({
    sections,
    groupedFields,
    data,
    errors,
    onChange,
    disabled,
    loadOptions,
    extraData,
}: SectionsProps<F>) {
    const [activeTab, setActiveTab] = useState(sections[0]?.id || '');

    // Errores por sección, para marcar la pestaña que necesita atención
    const erroresPorSeccion = useMemo(() => {
        const out: Record<string, number> = {};
        sections.forEach((s) => {
            out[s.id] = (groupedFields[s.id] || []).filter((f) => errors[f.key as keyof F]).length;
        });
        return out;
    }, [sections, groupedFields, errors]);

    // Al fallar el guardado, saltar a la primera sección con errores
    useEffect(() => {
        if (erroresPorSeccion[activeTab]) return;
        const primera = sections.find((s) => erroresPorSeccion[s.id] > 0);
        if (primera) setActiveTab(primera.id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [erroresPorSeccion]);

    return (
        <div className="grid gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
            <nav
                className="flex gap-1 self-start overflow-x-auto md:sticky md:top-4 md:flex-col md:overflow-visible"
                aria-label="Secciones del formulario"
            >
                {sections.map((section) => {
                    const Icon = resolverIcono(section.icon);
                    const activo = activeTab === section.id;
                    const nErr = erroresPorSeccion[section.id] || 0;
                    return (
                        <button
                            key={section.id}
                            type="button"
                            onClick={() => setActiveTab(section.id)}
                            aria-current={activo ? 'true' : undefined}
                            className={cn(
                                'flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-left text-sm whitespace-nowrap transition-colors',
                                activo ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                            )}
                        >
                            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
                            <span className="flex-1 truncate">{section.title}</span>
                            {nErr > 0 && (
                                <span
                                    className="inline-flex items-center gap-0.5 rounded bg-red-50 px-1 text-[10px] font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300"
                                    title={`${nErr} error${nErr > 1 ? 'es' : ''}`}
                                >
                                    <AlertCircle className="h-2.5 w-2.5" />
                                    {nErr}
                                </span>
                            )}
                        </button>
                    );
                })}
            </nav>

            {/* Columna de contenido: todas las tarjetas viven aquí (BentoCard trae md:col-span-6, que rompía la grilla de 2 columnas) */}
            <div className="min-w-0">
                {sections.map((section) => (
                    <BentoCard
                        key={section.id}
                        title={section.title}
                        description={section.description}
                        icon={resolverIcono(section.icon) ?? undefined}
                        className={activeTab === section.id ? '' : 'hidden'}
                    >
                        <GenericFormFields<F>
                            data={data}
                            errors={errors}
                            fields={groupedFields[section.id] || []}
                            onChange={onChange}
                            disabled={disabled}
                            loadOptions={loadOptions}
                            extraData={extraData}
                            hideRequiredHint
                        />
                    </BentoCard>
                ))}
            </div>
        </div>
    );
}

export default function GenericFormContainer<T extends BaseEntity, F extends BaseFormData>({
    entity,
    config,
    service,
    initialData,
    loadOptions,
    extraData,
}: GenericFormContainerProps<T, F>) {
    // Aplicar valores por defecto solo en modo creación (cuando no hay entity)
    const dataWithDefaults = !entity
        ? config.formFields.reduce(
              (acc, field) => {
                  // Solo aplicar defaultValue si el campo no tiene ya un valor en initialData
                  if (field.defaultValue !== undefined && (acc[field.key] === undefined || acc[field.key] === null)) {
                      (acc as Record<string, unknown>)[field.key as string] = field.defaultValue;
                  }
                  return acc;
              },
              { ...initialData } as F,
          )
        : initialData;

    const { data, errors, processing, handleSubmit, handleFieldChange, handleReset, isEditing } = useGenericForm(entity, service, dataWithDefaults);

    // Escuchar evento de detección automática de localidad desde el mapa
    useEffect(() => {
        const handleLocalidadDetected = (event: Event) => {
            const { localidadId } = (event as CustomEvent).detail;
            if (localidadId) {
                handleFieldChange('localidad_id', localidadId);
            }
        };

        window.addEventListener('localidadDetected', handleLocalidadDetected);
        return () => window.removeEventListener('localidadDetected', handleLocalidadDetected);
    }, [handleFieldChange]);

    const pageTitle = isEditing ? `Editar ${config.singularName}` : `Nuevo ${config.singularName}`;
    const submitButtonText = isEditing ? 'Guardar cambios' : `Crear ${config.singularName}`;
    const totalErrores = Object.keys(errors).length;

    // Agrupar campos por sección si hay formSections en la configuración
    const shouldShowTabs = !!config.formSections && config.formSections.length > 0;

    const groupedFields = useMemo(() => {
        if (!shouldShowTabs) return {};

        const groups: Record<string, typeof config.formFields> = {};
        config.formSections?.forEach((section) => {
            groups[section.id] = [];
        });
        config.formFields.forEach((field) => {
            const section = field.section || 'Sin sección';
            if (!groups[section]) groups[section] = [];
            groups[section].push(field);
        });

        // Ordenar secciones por el orden definido en formSections
        const orderedGroups: Record<string, typeof config.formFields> = {};
        config.formSections?.forEach((section) => {
            if (groups[section.id]) orderedGroups[section.id] = groups[section.id];
        });
        return orderedGroups;
    }, [config, shouldShowTabs]);

    return (
        <>
            <Head title={pageTitle} />

            <form id="generic-form" onSubmit={handleSubmit} className="flex flex-col gap-3 p-4">
                {/* Encabezado */}
                <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-3">
                    <div className="min-w-0">
                        <h1 className="truncate text-lg font-semibold tracking-tight">{pageTitle}</h1>
                        <p className="text-sm text-muted-foreground">{config.displayName}</p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                        <Link href={service.indexUrl()}>
                            <ArrowLeft className="h-4 w-4" />
                            Volver
                        </Link>
                    </Button>
                </div>

                {/* Resumen de errores */}
                {totalErrores > 0 && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 dark:border-red-900/60 dark:bg-red-950/30"
                    >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                        <div className="text-xs">
                            <p className="font-medium text-red-800 dark:text-red-300">
                                Hay {totalErrores} error{totalErrores > 1 ? 'es' : ''} en el formulario
                            </p>
                            <p className="text-red-700 dark:text-red-400">Revisa los campos marcados en rojo.</p>
                        </div>
                    </div>
                )}

                {shouldShowTabs ? (
                    <FormSections<F>
                        sections={config.formSections!}
                        groupedFields={groupedFields as SectionsProps<F>['groupedFields']}
                        data={data}
                        errors={errors as Partial<Record<keyof F, string>>}
                        onChange={handleFieldChange}
                        disabled={processing}
                        loadOptions={loadOptions}
                        extraData={extraData}
                    />
                ) : (
                    <BentoCard title={`Datos del ${config.singularName}`} description={config.description}>
                        <GenericFormFields<F>
                            data={data}
                            errors={errors as Partial<Record<keyof F, string>>}
                            fields={config.formFields}
                            onChange={handleFieldChange}
                            disabled={processing}
                            loadOptions={loadOptions}
                            extraData={extraData}
                            hideRequiredHint
                        />
                    </BentoCard>
                )}

                {/* Barra de acciones fija */}
                <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 rounded-lg border bg-background/90 px-4 py-2.5 shadow-xs backdrop-blur">
                    <p className="hidden text-[11px] text-muted-foreground sm:block">
                        <span className="text-red-600 dark:text-red-400">*</span> Campos obligatorios
                    </p>
                    <div className="ml-auto flex items-center gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={handleReset}
                            disabled={processing}
                            title="Volver a los valores iniciales"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Restablecer</span>
                        </Button>
                        <Button type="submit" size="sm" disabled={processing}>
                            {processing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            {processing ? 'Guardando…' : submitButtonText}
                        </Button>
                    </div>
                </div>
            </form>
        </>
    );
}
