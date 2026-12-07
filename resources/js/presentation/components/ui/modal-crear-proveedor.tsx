/**
 * Modal para crear un proveedor sin salir del formulario (lo usa Nueva compra).
 * Pre-llena el campo según lo buscado (nombre, NIT, teléfono o email). Al crear, devuelve el proveedor al padre.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import type { Proveedor, ProveedorFormData } from '@/domain/entities/proveedores';
import { Field } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Checkbox } from '@/presentation/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog';
import axios from 'axios';
import { Loader2, Truck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

interface ModalCrearProveedorProps {
    isOpen: boolean;
    onClose: () => void;
    onProveedorCreated: (proveedor: Proveedor) => void;
    searchQuery?: string; // Para pre-llenar campos según lo buscado
}

const VACIO: ProveedorFormData = {
    nombre: '',
    razon_social: '',
    nit: null,
    telefono: null,
    email: null,
    direccion: null,
    contacto: null,
    foto_perfil: null,
    ci_anverso: null,
    ci_reverso: null,
    activo: true,
};

const inputDenso =
    'h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm md:text-sm! shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';

/** Lo buscado → campo que probablemente es (email, teléfono, NIT o nombre). */
function prellenar(busqueda: string): Partial<ProveedorFormData> {
    const q = busqueda.trim();
    if (!q) return {};
    if (q.includes('@') && q.includes('.')) return { email: q };
    if (/^[\d\-.]+$/.test(q) && q.replace(/\D/g, '').length >= 9) return { nit: q }; // NIT/CI largos
    if (/^[\d\s\-+()]+$/.test(q)) return { telefono: q.replace(/\s+/g, '') };
    return { nombre: q, razon_social: q };
}

export default function ModalCrearProveedor({ isOpen, onClose, onProveedorCreated, searchQuery = '' }: ModalCrearProveedorProps) {
    const [data, setDataState] = useState<ProveedorFormData>(VACIO);
    const [errores, setErrores] = useState<Record<string, string>>({});
    const [enviando, setEnviando] = useState(false);

    const setData = <K extends keyof ProveedorFormData>(campo: K, valor: ProveedorFormData[K]) => setDataState((prev) => ({ ...prev, [campo]: valor }));

    // Al abrir: formulario limpio + lo buscado en el campo que corresponda
    useEffect(() => {
        if (!isOpen) return;
        setDataState({ ...VACIO, ...prellenar(searchQuery) });
        setErrores({});
    }, [isOpen, searchQuery]);

    const cerrar = () => {
        if (enviando) return;
        onClose();
    };

    const crear = async (e: React.FormEvent) => {
        e.preventDefault();
        if (enviando) return;
        if (!data.nombre.trim()) {
            setErrores({ nombre: 'Escribe el nombre del proveedor' });
            return;
        }
        setEnviando(true);
        setErrores({});
        try {
            const { data: res } = await axios.post('/proveedores', { ...data, nombre: data.nombre.trim(), modal: true }, { headers: { Accept: 'application/json' } });
            const proveedor: Proveedor | undefined = res?.data?.proveedor;
            if (!res?.success || !proveedor) {
                toast.error(res?.message ?? 'No se pudo crear el proveedor');
                return;
            }
            toast.success(`Proveedor ${proveedor.nombre} creado`);
            onClose();
            onProveedorCreated(proveedor);
        } catch (err) {
            if (axios.isAxiosError(err) && err.response?.status === 422) {
                const errs = (err.response.data?.errors ?? {}) as Record<string, string[]>;
                setErrores(Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, v[0]])));
                toast.error(Object.values(errs)[0]?.[0] ?? 'Revisa los datos del proveedor');
            } else {
                toast.error(axios.isAxiosError(err) ? (err.response?.data?.message ?? 'No se pudo crear el proveedor') : 'No se pudo crear el proveedor');
            }
        } finally {
            setEnviando(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(abierto) => !abierto && cerrar()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Truck className="h-4 w-4 text-muted-foreground" /> Nuevo proveedor
                    </DialogTitle>
                    <DialogDescription>Solo el nombre es obligatorio. Lo demás puedes completarlo después.</DialogDescription>
                </DialogHeader>

                <form onSubmit={crear} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Nombre" htmlFor="prov_nombre" required error={errores.nombre} className="sm:col-span-2">
                            <input
                                id="prov_nombre"
                                autoFocus
                                maxLength={255}
                                value={data.nombre}
                                onChange={(e) => setData('nombre', e.target.value)}
                                placeholder="Como lo conoces"
                                className={inputDenso}
                            />
                        </Field>
                        <Field label="Razón social" htmlFor="prov_razon" error={errores.razon_social}>
                            <input
                                id="prov_razon"
                                value={data.razon_social || ''}
                                onChange={(e) => setData('razon_social', e.target.value)}
                                placeholder="Opcional"
                                className={inputDenso}
                            />
                        </Field>
                        <Field label="NIT / CI" htmlFor="prov_nit" error={errores.nit}>
                            <input id="prov_nit" value={data.nit || ''} onChange={(e) => setData('nit', e.target.value || null)} placeholder="Opcional" className={inputDenso} />
                        </Field>
                        <Field label="Teléfono" htmlFor="prov_telefono" error={errores.telefono}>
                            <input
                                id="prov_telefono"
                                inputMode="tel"
                                value={data.telefono || ''}
                                onChange={(e) => setData('telefono', e.target.value || null)}
                                placeholder="Opcional"
                                className={inputDenso}
                            />
                        </Field>
                        <Field label="Email" htmlFor="prov_email" error={errores.email}>
                            <input
                                id="prov_email"
                                type="email"
                                value={data.email || ''}
                                onChange={(e) => setData('email', e.target.value || null)}
                                placeholder="correo@ejemplo.com"
                                className={inputDenso}
                            />
                        </Field>
                        <Field label="Persona de contacto" htmlFor="prov_contacto" error={errores.contacto}>
                            <input
                                id="prov_contacto"
                                value={data.contacto || ''}
                                onChange={(e) => setData('contacto', e.target.value || null)}
                                placeholder="Opcional"
                                className={inputDenso}
                            />
                        </Field>
                        <Field label="Dirección" htmlFor="prov_direccion" error={errores.direccion} className="sm:col-span-2">
                            <textarea
                                id="prov_direccion"
                                rows={2}
                                value={data.direccion || ''}
                                onChange={(e) => setData('direccion', e.target.value || null)}
                                placeholder="Opcional"
                                className="w-full rounded-md border border-input bg-transparent px-2 py-1.5 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm! dark:bg-input/30"
                            />
                        </Field>
                    </div>

                    <label htmlFor="prov_activo" className="flex items-center gap-2 text-sm">
                        <Checkbox id="prov_activo" checked={data.activo ?? true} onCheckedChange={(v) => setData('activo', v === true)} />
                        Proveedor activo
                    </label>

                    <DialogFooter className="border-t pt-3">
                        <Button type="button" variant="ghost" size="sm" className="h-8" onClick={cerrar} disabled={enviando}>
                            Cancelar
                        </Button>
                        <Button type="submit" size="sm" className="h-8 gap-1.5" disabled={enviando || !data.nombre.trim()}>
                            {enviando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            Crear proveedor
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
