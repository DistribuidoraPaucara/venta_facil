import { ImageIcon, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';

import { cn } from '@/lib/utils';

interface LogoUploadProps {
    id: string;
    label: string;
    hint: string;
    accept: string;
    /** URL guardada en el servidor (si existe) */
    actual?: string | null;
    /** Archivo nuevo elegido (aún no guardado) */
    archivo: File | null;
    /** true si el usuario marcó quitar el logo guardado */
    quitar: boolean;
    onArchivo: (f: File | null) => void;
    onQuitar: (q: boolean) => void;
    error?: string;
    /** Proporción de la vista previa */
    aspecto?: 'square' | 'wide';
}

/** Recuadro compacto para subir/reemplazar/quitar un logo con vista previa. */
export function LogoUpload({ id, label, hint, accept, actual, archivo, quitar, onArchivo, onQuitar, error, aspecto = 'square' }: LogoUploadProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const previewNuevo = useMemo(() => (archivo ? URL.createObjectURL(archivo) : null), [archivo]);
    useEffect(() => () => {
        if (previewNuevo) URL.revokeObjectURL(previewNuevo);
    }, [previewNuevo]);

    const src = previewNuevo ?? (quitar ? null : actual ?? null);
    const estado = archivo ? 'nuevo' : quitar ? 'quitar' : actual ? 'actual' : 'vacio';

    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{label}</span>
                {estado === 'nuevo' && <span className="rounded bg-amber-50 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Nuevo</span>}
                {estado === 'quitar' && <span className="rounded bg-red-50 px-1 text-[10px] font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">Se quitará</span>}
            </div>
            <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className={cn(
                    'group relative flex w-full items-center justify-center overflow-hidden rounded-md border border-dashed bg-muted/30 transition-colors hover:border-foreground/40 hover:bg-muted/50',
                    aspecto === 'square' ? 'aspect-square' : 'aspect-[3/1]',
                    error && 'border-red-400',
                )}
                aria-label={`${src ? 'Cambiar' : 'Subir'} ${label}`}
            >
                {src ? (
                    <img src={src} alt={label} className="h-full w-full object-contain p-2" />
                ) : (
                    <span className="flex flex-col items-center gap-1 text-[11px] text-muted-foreground">
                        {estado === 'quitar' ? <ImageIcon className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                        {estado === 'quitar' ? 'Sin logo' : 'Subir'}
                    </span>
                )}
                {src && (
                    <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-background/90 py-1 text-[11px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
                        <Upload className="h-3 w-3" /> Cambiar
                    </span>
                )}
            </button>
            <input
                ref={inputRef}
                id={id}
                type="file"
                accept={accept}
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    if (f) {
                        onArchivo(f);
                        onQuitar(false);
                    }
                }}
            />
            <div className="flex min-h-5 items-center justify-between gap-1">
                <span className="truncate text-[10px] text-muted-foreground">{archivo ? `${archivo.name} · ${(archivo.size / 1024).toFixed(0)} KB` : hint}</span>
                {archivo ? (
                    <button type="button" onClick={() => onArchivo(null)} className="shrink-0 text-muted-foreground hover:text-foreground" title="Descartar archivo nuevo" aria-label="Descartar archivo nuevo">
                        <RotateCcw className="h-3 w-3" />
                    </button>
                ) : actual && !quitar ? (
                    <button type="button" onClick={() => onQuitar(true)} className="shrink-0 text-muted-foreground hover:text-red-600" title="Quitar logo guardado" aria-label={`Quitar ${label}`}>
                        <Trash2 className="h-3 w-3" />
                    </button>
                ) : quitar ? (
                    <button type="button" onClick={() => onQuitar(false)} className="shrink-0 text-muted-foreground hover:text-foreground" title="Deshacer" aria-label="Deshacer quitar">
                        <RotateCcw className="h-3 w-3" />
                    </button>
                ) : null}
            </div>
            {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}
        </div>
    );
}
