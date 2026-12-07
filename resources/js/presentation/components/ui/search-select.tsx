// Components: SearchSelect - Componente de select con búsqueda reutilizable
import { useState, useRef, useEffect, useMemo } from 'react';
import { Input } from '@/presentation/components/ui/input';
import { Button } from '@/presentation/components/ui/button';
import { Label } from '@/presentation/components/ui/label';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';

export interface SelectOption {
  value: string | number;
  label: string;
  description?: string;
  disabled?: boolean;
  meta?: Record<string, any>; // Datos adicionales asociados a la opción
}

interface SearchSelectProps {
  id?: string;
  label?: string;
  placeholder?: string;
  value: string | number | '';
  options: SelectOption[];
  onChange: (value: string | number | '') => void;
  onSearch?: (query: string) => void;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  emptyText?: string;
  searchPlaceholder?: string;
  className?: string;
  renderOption?: (option: SelectOption, isSelected: boolean) => React.ReactNode;
  allowClear?: boolean;
  loading?: boolean;
  maxHeight?: number;
  /** 'sm' = alto h-8, para formularios y filtros densos */
  size?: 'default' | 'sm';
}

export default function SearchSelect({
  id,
  label,
  placeholder = "Seleccione una opción",
  value,
  options = [],
  onChange,
  onSearch,
  disabled = false,
  required = false,
  error,
  emptyText = "No se encontraron opciones",
  searchPlaceholder = "Buscar...",
  className = "",
  renderOption,
  allowClear = true,
  loading = false,
  maxHeight = 200,
  size = 'default'
}: SearchSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Filtrar opciones basado en la búsqueda
  // IMPORTANTE: Si onSearch está presente, el servidor ya filtra las opciones
  // No hacer filtrado local para evitar duplicar la lógica
  const filteredOptions = useMemo(() => {
    // Si hay búsqueda en servidor, NO filtrar localmente
    if (onSearch) {
      return options;
    }

    // Filtrado local solo si NO hay búsqueda en servidor
    if (!searchQuery.trim()) {
      return options;
    }

    const query = searchQuery.toLowerCase();
    const filtered = options.filter(option =>
      (option.label?.toLowerCase() ?? '').includes(query) ||
      (option.description?.toLowerCase() ?? '').includes(query)
    );
    return filtered;
  }, [options, searchQuery, onSearch]);

  // Encontrar la opción seleccionada
  const selectedOption = useMemo(() => {
    const found = options.find(option => String(option.value) === String(value));
    return found;
  }, [options, value]);

  // Cerrar dropdown al hacer clic fuera
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };

    // Usar mousedown para detectar clicks más rápidamente
    document.addEventListener('mousedown', handleClickOutside);
    // También agregar touchstart para dispositivos móviles
    document.addEventListener('touchstart', handleClickOutside as EventListener);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside as EventListener);
    };
  }, []);

  // Manejar búsqueda externa (para casos de búsqueda en servidor)
  useEffect(() => {
    if (onSearch && searchQuery) {
      const timeoutId = setTimeout(() => {
        onSearch(searchQuery);
      }, 300); // Debounce de 300ms

      return () => clearTimeout(timeoutId);
    }
  }, [searchQuery, onSearch]);

  // Enfocar input cuando se abre el dropdown
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const handleToggle = () => {
    if (!disabled) {
      setIsOpen(!isOpen);
      if (!isOpen) {
        setSearchQuery('');
      }
    }
  };

  const handleSelect = (option: SelectOption) => {
    console.log('✅ [SearchSelect] Seleccionando:', option);
    if (!option.disabled) {
      onChange(option.value);
      setIsOpen(false);
      setSearchQuery('');
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setSearchQuery('');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions.length === 1 && !filteredOptions[0].disabled) {
        handleSelect(filteredOptions[0]);
      }
    }
  };

  const defaultRenderOption = (option: SelectOption, isSelected: boolean) => (
    <div className={`flex items-center justify-between gap-2 py-1.5 px-3 ${isSelected ? 'bg-accent' : ''}`}>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-xs text-foreground">{option.label}</span>
        {option.description && (
          <span className="truncate text-xs text-muted-foreground">{option.description}</span>
        )}
      </div>
      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-foreground" />}
    </div>
  );

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      {/* Trigger Button */}
      <div
        className={`
          relative flex items-center justify-between w-full text-sm border rounded-md cursor-pointer shadow-xs
          transition-[color,box-shadow,border-color] duration-200 ${size === 'sm' ? 'min-h-8 px-2 py-1' : 'min-h-[36px] px-3 py-2'}
          ${disabled
            ? 'bg-muted/50 text-muted-foreground/70 cursor-not-allowed border-input opacity-60'
            : isOpen
              ? 'border-ring ring-[3px] ring-ring/50 bg-transparent dark:bg-input/30'
              : error
                ? 'border-destructive ring-[3px] ring-destructive/20 bg-transparent dark:bg-input/30'
                : 'border-input hover:border-ring/60 bg-transparent dark:bg-input/30'
          }
          ${label ? 'pt-3' : ''}
        `}
        onClick={handleToggle}
      >
        {label && (
          <label
            htmlFor={id}
            className={`absolute left-3 transition-all duration-200 pointer-events-none ${selectedOption || isOpen
                ? 'top-[-6px] text-xs font-medium text-muted-foreground'
                : 'top-1/2 -translate-y-1/2 text-sm text-muted-foreground'
              }`}
          >
            {label} {required && <span className="text-destructive">*</span>}
          </label>
        )}

        <span className={`${label ? 'w-full' : ''} ${selectedOption ? 'text-foreground' : 'text-muted-foreground'}`}>
          {selectedOption ? selectedOption.label : label ? '' : placeholder}
        </span>

        <div className="flex items-center gap-0.5">
          {allowClear && selectedOption && !disabled && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 w-5 p-0 text-muted-foreground hover:bg-muted hover:text-foreground rounded-full"
              onClick={handleClear}
              title="Quitar selección"
              aria-label="Quitar selección"
            >
              <X className="h-3 w-3" />
            </Button>
          )}

          <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </div>
      </div>

      {/* Dropdown */}
      {isOpen && (
        <>
          <div className="absolute z-50 w-full mt-1 bg-popover text-popover-foreground border border-border rounded-md shadow-md">
            {/* Search Input with Close Button */}
            <div className="p-1.5 border-b border-border flex gap-1.5 items-center">
              <Input
                ref={inputRef}
                type="text"
                placeholder={searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                className="h-7 text-xs flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 hover:bg-muted rounded-md flex-shrink-0"
                onClick={() => {
                  setIsOpen(false);
                  setSearchQuery('');
                }}
                title="Cerrar"
                aria-label="Cerrar"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>

            {/* Options List */}
            <div
              className="overflow-y-auto"
              style={{ maxHeight: `${maxHeight}px` }}
            >
              {loading ? (
                <div className="flex items-center justify-center py-2">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="text-xs">Cargando…</span>
                  </div>
                </div>
              ) : filteredOptions.length === 0 ? (
                <div className="py-2 text-center text-muted-foreground text-xs">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((option, index) => (
                  <div
                    key={`${option.value}-${index}`}
                    className={`
                    cursor-pointer transition-colors duration-150
                    ${option.disabled
                        ? 'opacity-50 cursor-not-allowed'
                        : 'hover:bg-muted/60'
                      }
                  `}
                    onClick={() => handleSelect(option)}
                  >
                    {renderOption
                      ? renderOption(option, option.value === value)
                      : defaultRenderOption(option, option.value === value)
                    }
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* Error Message */}
      {error && (
        <p className="mt-0.5 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
