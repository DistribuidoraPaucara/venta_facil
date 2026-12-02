// Presentation Layer: Generic form fields — Enterprise Minimal + Data-Dense
import { Input } from '@/presentation/components/ui/input';
import { Label } from '@/presentation/components/ui/label';
import { useState, useEffect } from 'react';
import SearchSelect from '@/presentation/components/ui/search-select';
import SearchMultiSelect from '@/presentation/components/ui/search-multi-select';
import ColorPickerField from '@/presentation/components/fields/color-picker-field';
import type { BaseFormData, FormField } from '@/domain/entities/generic';
import { AlertCircle, Eye, EyeOff, ImageIcon, Trash2 } from 'lucide-react';

interface GenericFormFieldsProps<F extends BaseFormData> {
  data: F;
  errors: Partial<Record<keyof F, string>>;
  fields: FormField<F>[];
  onChange: (field: keyof F, value: unknown) => void;
  disabled?: boolean;
  loadOptions?: (fieldKey: string) => Promise<Array<{ value: string | number; label: string }>>;
  extraData?: Record<string, unknown>;
  /** Oculta la nota "* Campos obligatorios" (cuando el contenedor ya la muestra) */
  hideRequiredHint?: boolean;
}

export default function GenericFormFields<F extends BaseFormData>({
  data,
  errors,
  fields,
  onChange,
  disabled = false,
  loadOptions,
  extraData,
  hideRequiredHint = false,
}: GenericFormFieldsProps<F>) {
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, Array<{ value: string | number; label: string }>>>({});
  const [showPassword, setShowPassword] = useState<Record<string, boolean>>({});

  // Cargar opciones dinámicas cuando sea necesario
  useEffect(() => {
    const loadDynamicOptions = async () => {
      if (!loadOptions) return;

      const newOptions: Record<string, Array<{ value: string | number; label: string }>> = {};

      for (const field of fields) {
        if ((field.type === 'select' || field.type === 'multiselect') && field.options && field.options.length === 0) {
          try {
            const options = await loadOptions(String(field.key));
            newOptions[String(field.key)] = options;
          } catch (error) {
            console.error(`Error loading options for ${String(field.key)}:`, error);
            newOptions[String(field.key)] = [];
          }
        }
      }

      setDynamicOptions(newOptions);
    };

    loadDynamicOptions();
  }, [fields, loadOptions]);

  // 🆕 Verificar si un campo es visible según condiciones
  const isFieldVisible = (field: FormField<F>): boolean => {
    if (field.hidden) return false;
    if (field.visible) return field.visible(data);
    return true;
  };

  // 🆕 Verificar si un campo está deshabilitado según condiciones
  const isFieldDisabled = (field: FormField<F>): boolean => {
    if (disabled) return true;
    if (field.disabled) return field.disabled(data);
    return false;
  };

  // ✨ NUEVO: Verificar si un campo es requerido (puede ser función o boolean)
  const isFieldRequired = (field: FormField<F>): boolean => {
    if (typeof field.required === 'function') {
      return field.required(data);
    }
    return !!field.required;
  };

  const renderField = (field: FormField<F>) => {
    const value = data[field.key];
    const error = errors[field.key];
    const fieldDisabled = isFieldDisabled(field);

    // Si el campo tiene un render personalizado, usarlo
    if (typeof field.render === 'function') {
      return field.render({
        value,
        onChange: (v: unknown) => onChange(field.key, v),
        setFieldValue: (v: unknown) => onChange(field.key, v), // 🆕 Alias para onChange para componentes que necesiten setFieldValue
        updateField: (fieldKey: keyof F, fieldValue: unknown) => onChange(fieldKey, fieldValue), // 🆕 Permitir actualizar otros campos
        label: field.label,
        error,
        disabled: fieldDisabled,
        field,
        formData: data, // 🆕 Pasar todo el formData para campos que lo necesiten (como MapPicker)
        extraData, // 🆕 Pasar extraData para campos como EmpleadoAccesoSistema
      });
    }

    // 🆕 Wrapper para prefix/suffix
    const withPrefixSuffix = (input: React.ReactNode) => {
      if (!field.prefix && !field.suffix) return input;

      return (
        <div className="flex h-9 items-center rounded-md border border-input bg-background shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
          {field.prefix && (
            <span className="border-r pr-2 pl-3 text-xs text-muted-foreground">
              {field.prefix}
            </span>
          )}
          <div className="flex-1 [&_input]:border-0 [&_input]:shadow-none [&_input]:focus-visible:ring-0 [&_input]:focus-visible:ring-offset-0">
            {input}
          </div>
          {field.suffix && (
            <span className="border-l pr-3 pl-2 text-xs text-muted-foreground">
              {field.suffix}
            </span>
          )}
        </div>
      );
    };

    switch (field.type) {
      case 'textarea': {
        const placeholderValue = typeof field.placeholder === 'function' ? field.placeholder(data) : field.placeholder;
        return (
          <textarea
            id={String(field.key)}
            value={value ? String(value) : ''}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onChange(field.key, e.target.value)}
            placeholder={placeholderValue}
            disabled={fieldDisabled}
            rows={3}
            className={`flex min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
          />
        );
      }

      case 'number': {
        const placeholderValue = typeof field.placeholder === 'function' ? field.placeholder(data) : field.placeholder;
        const numberInput = (
          <Input
            id={String(field.key)}
            type="number"
            value={value ? String(value) : ''}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.value === '' ? null : parseFloat(e.target.value))}
            placeholder={placeholderValue}
            disabled={fieldDisabled}
            className={`${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
            min={field.validation?.min}
            max={field.validation?.max}
            step="any"
          />
        );
        return withPrefixSuffix(numberInput);
      }

      case 'boolean':
        return (
          <label
            htmlFor={String(field.key)}
            className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md border bg-background px-3 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
          >
            <input
              type="checkbox"
              id={String(field.key)}
              checked={Boolean(value)}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.checked)}
              disabled={fieldDisabled}
              className="h-4 w-4 shrink-0 cursor-pointer rounded border-input accent-primary disabled:cursor-not-allowed"
            />
            <span className="font-medium">{field.label}</span>
          </label>
        );

      case 'date':
        return (
          <Input
            id={String(field.key)}
            type="date"
            value={value ? String(value) : ''}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            className={`${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
          />
        );

      case 'select': {
        const fieldKey = String(field.key);
        const options = dynamicOptions[fieldKey] || field.options || [];
        const hasDynamicOptions = dynamicOptions[fieldKey] && dynamicOptions[fieldKey].length > 0;

        // Use SearchSelect if field has extraDataKey (for dynamic data like localidades)
        if (field.extraDataKey && extraData?.[field.extraDataKey]) {
          const rawExtraData = extraData[field.extraDataKey] as Array<any>;

          // Check if data is already in the correct format (has 'value' and 'label')
          const isAlreadyFormatted = rawExtraData.length > 0 &&
            'value' in rawExtraData[0] &&
            'label' in rawExtraData[0];

          const searchSelectOptions = isAlreadyFormatted
            ? rawExtraData.map(opt => ({
                value: opt.value,
                label: opt.label
              }))
            : rawExtraData.map(opt => ({
                value: opt.id,
                label: opt.codigo ? `${opt.nombre} (${opt.codigo})` : opt.nombre
              }));

          return (
            <SearchSelect
              id={fieldKey}
              placeholder={field.placeholder || 'Seleccionar...'}
              value={value ? String(value) : ''}
              options={searchSelectOptions}
              onChange={(val) => {
                if (val === '') {
                  onChange(field.key, null);
                } else {
                  const numValue = Number(val);
                  onChange(field.key, isNaN(numValue) ? val : numValue);
                }
              }}
              disabled={fieldDisabled}
              required={isFieldRequired(field)}
              error={error}
              allowClear={!isFieldRequired(field)}
            />
          );
        }

        // ✅ Use SearchSelect for dynamic options loaded via loadOptions
        if (hasDynamicOptions && options.length > 0) {
          return (
            <SearchSelect
              id={fieldKey}
              placeholder={field.placeholder || 'Seleccionar...'}
              value={value ? String(value) : ''}
              options={options.map(opt => ({
                value: String(opt.value),
                label: opt.label
              }))}
              onChange={(val) => {
                if (val === '') {
                  onChange(field.key, null);
                } else {
                  const numValue = Number(val);
                  onChange(field.key, isNaN(numValue) ? val : numValue);
                }
              }}
              disabled={fieldDisabled}
              required={isFieldRequired(field)}
              error={error}
              allowClear={!isFieldRequired(field)}
            />
          );
        }

        // Use regular select for static options
        return (
          <select
            id={fieldKey}
            value={value ? String(value) : ''}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
              const newValue = e.target.value;
              // ✅ Mantener valor como string si es texto, convertir a número solo si es numérico
              if (newValue === '') {
                onChange(field.key, null);
              } else {
                const numValue = Number(newValue);
                onChange(field.key, isNaN(numValue) ? newValue : numValue);
              }
            }}
            disabled={fieldDisabled}
            className={`flex h-9 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
          >
            <option value="">Seleccionar...</option>
            {options.map((option) => (
              <option key={String(option.value)} value={String(option.value)}>
                {option.label}
              </option>
            ))}
          </select>
        );
      }

      case 'multiselect': {
        const fieldKey = String(field.key);
        const options = dynamicOptions[fieldKey] || field.options || [];

        // Ensure value is always an array for multiselect
        const multiValue = Array.isArray(value) ? value : (value ? [value] : []);

        return (
          <SearchMultiSelect
            id={fieldKey}
            placeholder={field.placeholder || 'Seleccionar opciones...'}
            value={multiValue}
            options={options.map(opt => ({
              value: String(opt.value),
              label: opt.label,
              description: (opt as any).description
            }))}
            onChange={(values) => onChange(field.key, values)}
            disabled={fieldDisabled}
            required={field.required}
            error={error}
            allowClear={!field.required}
            maxSelections={field.maxSelections}
          />
        );
      }

      case 'file':
        {
          const fileValue = value as File | string | null | undefined;
          const previewValue = (data as any)[`${String(field.key)}_preview`];
          const fieldKey = String(field.key);

          // Determinar accept attribute basado en el nombre del campo o configuración
          let acceptAttribute = (field as any).accept || 'image/*';
          if (fieldKey.includes('fav') || fieldKey.includes('favicon')) {
            acceptAttribute = 'image/*,.ico,image/x-icon,image/svg+xml';
          }

          let previewSrc: string | null = null;

          if (fileValue instanceof File) {
            previewSrc = URL.createObjectURL(fileValue);
          } else if (previewValue && typeof previewValue === 'string' && previewValue.length > 0) {
            previewSrc = previewValue.startsWith('http') || previewValue.startsWith('data:') ? previewValue : previewValue.startsWith('/storage/') ? previewValue : `/storage/${previewValue}`;
          } else if (typeof fileValue === 'string' && fileValue.length > 0) {
            previewSrc = fileValue.startsWith('http') || fileValue.startsWith('data:') ? fileValue : `/storage/${fileValue}`;
          }

          return (
            <div className={`flex items-center gap-3 rounded-md border border-dashed bg-muted/20 p-2 ${error ? 'border-red-500' : ''}`}>
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-background">
                {previewSrc ? (
                  <img src={previewSrc} alt="Vista previa" className="h-full w-full object-contain" />
                ) : (
                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <input
                  id={fieldKey}
                  type="file"
                  accept={acceptAttribute}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.files && e.target.files[0] ? e.target.files[0] : null)}
                  disabled={fieldDisabled}
                  className="block w-full cursor-pointer text-xs text-muted-foreground file:mr-2 file:h-7 file:cursor-pointer file:rounded-md file:border file:bg-background file:px-2.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                />
                <p className="truncate text-[11px] text-muted-foreground">
                  {fileValue instanceof File
                    ? `${fileValue.name} · ${(fileValue.size / 1024).toFixed(0)} KB`
                    : previewSrc
                      ? 'Archivo actual'
                      : fieldKey.includes('fav')
                        ? 'ICO, PNG o SVG · máx. 2 MB'
                        : 'JPG, PNG o GIF · máx. 5 MB'}
                </p>
              </div>
              {(fileValue || previewSrc) && (
                <button
                  type="button"
                  onClick={() => {
                    // Quitar archivo nuevo o imagen ya guardada.
                    // Si había una guardada, se marca `<campo>_eliminar` para que el backend la borre.
                    onChange(field.key, null);
                    if (previewValue) {
                      onChange(`${fieldKey}_preview` as keyof F, null);
                      onChange(`${fieldKey}_eliminar` as keyof F, true);
                    }
                  }}
                  disabled={fieldDisabled}
                  className="shrink-0 rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  title="Quitar archivo"
                  aria-label="Quitar archivo"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        }

      case 'password': {
        const placeholderValue = typeof field.placeholder === 'function' ? field.placeholder(data) : field.placeholder;
        const fieldKey = String(field.key);
        const isPasswordVisible = showPassword[fieldKey] || false;
        const isRequired = typeof field.required === 'function' ? field.required(data) : field.required;

        const passwordInput = (
          <div className="relative">
            <Input
              id={fieldKey}
              type={isPasswordVisible ? 'text' : 'password'}
              value={value ? String(value) : ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.value)}
              placeholder={placeholderValue}
              disabled={fieldDisabled}
              required={isRequired}
              autoComplete="new-password"
              className={`pr-10 ${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
              minLength={field.validation?.minLength}
              maxLength={field.validation?.maxLength}
            />
            <button
              type="button"
              onClick={() => setShowPassword(prev => ({ ...prev, [fieldKey]: !prev[fieldKey] }))}
              disabled={fieldDisabled}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors"
              tabIndex={-1}
            >
              {isPasswordVisible ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        );
        return withPrefixSuffix(passwordInput);
      }

      case 'color': {
        const placeholderValue = typeof field.placeholder === 'function' ? field.placeholder(data) : field.placeholder || '#6366F1';
        return (
          <ColorPickerField
            id={String(field.key)}
            value={value ? String(value) : ''}
            onChange={(val) => onChange(field.key, val)}
            placeholder={placeholderValue}
            disabled={fieldDisabled}
            error={error}
          />
        );
      }

      case 'email': {
        const isRequired = typeof field.required === 'function' ? field.required(data) : field.required;
        const placeholderValue = typeof field.placeholder === 'function' ? field.placeholder(data) : field.placeholder;
        const emailInput = (
          <input
            id={String(field.key)}
            type="email"
            value={value ? String(value) : ''}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.value)}
            placeholder={placeholderValue}
            disabled={fieldDisabled}
            autoComplete="off"
            spellCheck={false}
            data-form-type="other"
            data-lpignore="true"
            required={isRequired}
            className={`flex h-9 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
            minLength={field.validation?.minLength}
            maxLength={field.validation?.maxLength}
          />
        );
        return withPrefixSuffix(emailInput);
      }

      default: { // text
        const isRequired = typeof field.required === 'function' ? field.required(data) : field.required;
        const placeholderValue = typeof field.placeholder === 'function' ? field.placeholder(data) : field.placeholder;
        const textInput = (
          <Input
            id={String(field.key)}
            value={value ? String(value) : ''}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(field.key, e.target.value)}
            placeholder={placeholderValue}
            disabled={fieldDisabled}
            required={isRequired}
            className={`${error ? 'border-red-500 focus-visible:ring-red-500/30 dark:border-red-500' : ''}`}
            minLength={field.validation?.minLength}
            maxLength={field.validation?.maxLength}
          />
        );
        return withPrefixSuffix(textInput);
      }
    }
  };

  // Columnas por colSpan (clases estáticas para que Tailwind las genere)
  const COL_SPAN: Record<number, string> = {
    1: '',
    2: 'sm:col-span-2',
    3: 'sm:col-span-2 lg:col-span-3',
  };

  // 🆕 Renderizar un campo completo con label, descripción y error
  const renderFieldBlock = (field: FormField<F>) => {
    if (!isFieldVisible(field)) return null;

    const error = errors[field.key];

    // Evaluar descripción si es función, sino usar como string
    const descriptionValue = typeof field.description === 'function'
      ? field.description(data)
      : field.description;

    const isRequired = isFieldRequired(field);

    return (
      <div className="grid gap-1.5">
        {(!field.render && field.type !== 'boolean') && (
          <Label htmlFor={String(field.key)} className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {field.icon && <span className={field.icon}></span>}
            {field.label}
            {isRequired && <span className="text-red-600 dark:text-red-400">*</span>}
          </Label>
        )}

        {renderField(field)}

        {error ? (
          <p className="flex items-center gap-1 text-xs text-red-600 dark:text-red-400" role="alert">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        ) : (
          descriptionValue && !field.render && <p className="text-[11px] text-muted-foreground">{descriptionValue}</p>
        )}
      </div>
    );
  };

  // 🆕 Agrupar campos por sección (solo campos visibles)
  const groupedFields = fields.reduce((acc, field) => {
    if (!isFieldVisible(field)) return acc;
    const section = field.section || 'default';
    if (!acc[section]) acc[section] = [];
    acc[section].push(field);
    return acc;
  }, {} as Record<string, FormField<F>[]>);

  const sections = Object.keys(groupedFields);
  const hasMultipleSections = sections.length > 1;

  return (
    <div className="space-y-5">
      {sections.map((sectionKey) => {
        const sectionFields = groupedFields[sectionKey];
        const normalFields = sectionFields.filter(field => !field.fullWidth);
        const fullWidthFields = sectionFields.filter(field => field.fullWidth);

        return (
          <div key={sectionKey} className="space-y-3">
            {hasMultipleSections && sectionKey !== 'default' && (
              <h3 className="border-b pb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{sectionKey}</h3>
            )}

            {normalFields.length > 0 && (
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                {normalFields.map((field) => (
                  <div key={String(field.key)} className={COL_SPAN[field.colSpan ?? 1] ?? ''}>
                    {renderFieldBlock(field)}
                  </div>
                ))}
              </div>
            )}

            {fullWidthFields.length > 0 && (
              <div className="space-y-3">
                {fullWidthFields.map((field) => (
                  <div key={String(field.key)}>{renderFieldBlock(field)}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {!hideRequiredHint && (
        <p className="border-t pt-3 text-[11px] text-muted-foreground">
          <span className="text-red-600 dark:text-red-400">*</span> Campos obligatorios
        </p>
      )}
    </div>
  );
}
