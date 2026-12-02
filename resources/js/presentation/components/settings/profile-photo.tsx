import { router } from '@inertiajs/react';
import { Camera, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';

import { Avatar, AvatarFallback, AvatarImage } from '@/presentation/components/ui/avatar';
import { Button } from '@/presentation/components/ui/button';
import { useInitials } from '@/presentation/hooks/use-initials';

interface ProfilePhotoProps {
    name: string;
    /** URL efectiva (propia → empleado → cliente) */
    avatar?: string | null;
    /** true si la foto es del propio usuario (solo entonces se puede quitar) */
    tieneFotoPropia?: boolean;
}

const MAX_BYTES = 2 * 1024 * 1024;

/** Foto de perfil con subida inmediata al elegir archivo y opción de quitarla. */
export function ProfilePhoto({ name, avatar, tieneFotoPropia }: ProfilePhotoProps) {
    const getInitials = useInitials();
    const inputRef = useRef<HTMLInputElement>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [procesando, setProcesando] = useState(false);
    const [confirmarQuitar, setConfirmarQuitar] = useState(false);

    const subir = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        if (file.size > MAX_BYTES) {
            setError('La imagen supera 2 MB.');
            return;
        }

        setError(null);
        setPreview(URL.createObjectURL(file));
        router.post(
            '/settings/profile/foto',
            { foto_perfil: file },
            {
                forceFormData: true,
                preserveScroll: true,
                onStart: () => setProcesando(true),
                onFinish: () => setProcesando(false),
                onSuccess: () => setPreview(null),
                onError: (errors) => {
                    setPreview(null);
                    setError(errors.foto_perfil ?? 'No se pudo subir la foto.');
                },
            },
        );
    };

    const quitar = () => {
        setError(null);
        setConfirmarQuitar(false);
        router.delete('/settings/profile/foto', {
            preserveScroll: true,
            onStart: () => setProcesando(true),
            onFinish: () => setProcesando(false),
            onError: () => setError('No se pudo quitar la foto.'),
        });
    };

    const src = preview ?? avatar ?? undefined;

    return (
        <div className="flex items-center gap-3">
            <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={procesando}
                className="group relative shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label="Cambiar foto de perfil"
                title="Cambiar foto"
            >
                <Avatar className="h-14 w-14 border">
                    <AvatarImage src={src} alt={name} className="object-cover" />
                    <AvatarFallback className="bg-foreground text-base font-semibold text-background">{getInitials(name)}</AvatarFallback>
                </Avatar>
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    <Camera className="h-4 w-4" />
                </span>
                {procesando && <span className="absolute inset-0 animate-pulse rounded-full bg-background/60" />}
            </button>

            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap gap-1.5">
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => inputRef.current?.click()} disabled={procesando}>
                        <Camera className="h-3.5 w-3.5" />
                        {avatar ? 'Cambiar' : 'Subir foto'}
                    </Button>
                    {tieneFotoPropia && !confirmarQuitar && (
                        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground hover:text-red-600" onClick={() => setConfirmarQuitar(true)} disabled={procesando}>
                            <Trash2 className="h-3.5 w-3.5" />
                            Quitar
                        </Button>
                    )}
                    {tieneFotoPropia && confirmarQuitar && (
                        <span className="flex items-center gap-1 rounded-md border border-red-200 bg-red-50 py-0.5 pr-0.5 pl-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                            ¿Quitar foto?
                            <Button type="button" size="sm" variant="destructive" className="h-6 px-2 text-xs" onClick={quitar} disabled={procesando}>
                                Sí, quitar
                            </Button>
                            <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setConfirmarQuitar(false)}>
                                No
                            </Button>
                        </span>
                    )}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                    {error ? <span className="text-red-600 dark:text-red-400">{error}</span> : avatar && !tieneFotoPropia ? 'Foto de tu ficha de empleado/cliente' : 'JPG, PNG o WEBP · máx. 2 MB'}
                </p>
            </div>

            <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={subir} tabIndex={-1} />
        </div>
    );
}
