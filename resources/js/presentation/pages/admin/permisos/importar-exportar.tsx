import { useRef, useState } from 'react';
import { Head } from '@inertiajs/react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, KeyRound, Loader2, RefreshCw, Shield, Upload, Users, X } from 'lucide-react';
import AppLayout from '@/layouts/app-layout';
import { BentoCard, BentoGrid, CountPill, PageHeader, StatTile } from '@/presentation/components/bento/bento-ui';
import { Badge } from '@/presentation/components/ui/badge';
import { Button } from '@/presentation/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table';
import type { BreadcrumbItem } from '@/types';

interface Props {
    totales: { roles: number; permisos: number; usuarios: number };
    permisoPantalla: string;
}

interface Mensaje {
    hoja: string;
    fila: number;
    referencia: string | null;
    mensaje: string;
}

interface CambioCatalogo {
    fila: number;
    nombre: string;
    accion: 'crear' | 'actualizar';
    descripcion: string | null;
}

interface CambioRol {
    rol: string;
    agregar: string[];
    quitar: string[];
    total: number;
}

interface CambioUsuario {
    fila: number;
    usuario: string;
    nombre: string;
    roles_agregar?: string[];
    roles_quitar?: string[];
    permisos_agregar?: string[];
    permisos_quitar?: string[];
}

interface Resultado {
    hojas: string[];
    errores: Mensaje[];
    avisos: Mensaje[];
    roles: CambioCatalogo[];
    permisos: CambioCatalogo[];
    matriz: CambioRol[];
    usuarios: CambioUsuario[];
    resumen: {
        roles_crear: number;
        roles_actualizar: number;
        permisos_crear: number;
        permisos_actualizar: number;
        roles_con_cambios: number;
        asignaciones_agregar: number;
        asignaciones_quitar: number;
        usuarios_con_cambios: number;
        usuarios_omitidos: number;
    };
    solo_agregar: boolean;
    importado?: boolean;
}

const BASE_URL = '/roles-permisos/importar-exportar';

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Roles', href: '/roles' },
    { title: 'Importar / Exportar', href: BASE_URL },
];

export default function ImportarExportarRolesPermisos({ totales, permisoPantalla }: Props) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [archivo, setArchivo] = useState<File | null>(null);
    const [soloAgregar, setSoloAgregar] = useState(false);
    const [resultado, setResultado] = useState<Resultado | null>(null);
    const [procesando, setProcesando] = useState<'validar' | 'importar' | null>(null);
    const [arrastrando, setArrastrando] = useState(false);

    const enviar = async (accion: 'validar' | 'importar', file: File | null = archivo, agregar: boolean = soloAgregar) => {
        if (!file) return;
        if (accion === 'importar' && resultado && resultado.resumen.asignaciones_quitar > 0) {
            if (!confirm(`Se quitarán ${resultado.resumen.asignaciones_quitar} permisos de roles. ¿Deseas continuar?`)) return;
        }

        setProcesando(accion);
        const datos = new FormData();
        datos.append('archivo', file);
        datos.append('solo_agregar', agregar ? '1' : '0');

        try {
            const { data } = await axios.post<Resultado>(`${BASE_URL}/${accion}`, datos, { headers: { Accept: 'application/json' } });
            setResultado(data);
            if (accion === 'importar' && data.importado) {
                toast.success('Roles y permisos importados correctamente.');
            }
        } catch (error: any) {
            const data = error.response?.data;
            if (data?.resumen) {
                setResultado(data);
                toast.error('La planilla tiene errores. No se guardó ningún cambio.');
            } else {
                toast.error(data?.errors?.archivo?.[0] ?? data?.message ?? 'Error al procesar el archivo');
            }
        } finally {
            setProcesando(null);
        }
    };

    const seleccionarArchivo = (file: File | null) => {
        setArchivo(file);
        setResultado(null);
        if (file) enviar('validar', file);
    };

    const limpiar = () => {
        setArchivo(null);
        setResultado(null);
        if (inputRef.current) inputRef.current.value = '';
    };

    const cambiarSoloAgregar = (valor: boolean) => {
        setSoloAgregar(valor);
        setResultado(null);
        if (archivo) enviar('validar', archivo, valor);
    };

    const r = resultado?.resumen;
    const hayErrores = (resultado?.errores.length ?? 0) > 0;
    const importado = resultado?.importado === true;
    const totalCambios = r
        ? r.roles_crear + r.roles_actualizar + r.permisos_crear + r.permisos_actualizar + r.asignaciones_agregar + r.asignaciones_quitar + r.usuarios_con_cambios
        : 0;

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Importar / Exportar roles y permisos" />

            <div className="space-y-4 p-4">
                <PageHeader
                    title="Importar / Exportar roles y permisos"
                    description="Descarga roles, permisos y sus asignaciones en Excel y súbelos en esta u otra base. Todo se identifica por nombre."
                />

                <BentoGrid>
                    <StatTile label="Roles" value={totales.roles} icon={Shield} />
                    <StatTile label="Permisos" value={totales.permisos} icon={KeyRound} />
                    <StatTile label="Usuarios" value={totales.usuarios} icon={Users} />

                    <BentoCard
                        className="md:col-span-3"
                        title="1. Descargar planilla"
                        icon={Download}
                        description="Hojas Roles, Permisos, Roles y permisos (una columna por rol, X = tiene el permiso) y Usuarios."
                    >
                        <Button asChild size="sm">
                            <a href={`${BASE_URL}/descargar`}>
                                <Download className="mr-2 h-4 w-4" />
                                Descargar Excel
                            </a>
                        </Button>
                    </BentoCard>

                    <BentoCard
                        className="md:col-span-3"
                        title="2. Subir planilla"
                        icon={Upload}
                        description="Se revisa primero y no se guarda nada hasta que confirmes."
                    >
                        <input
                            ref={inputRef}
                            type="file"
                            accept=".xlsx,.xls"
                            className="hidden"
                            onChange={(e) => seleccionarArchivo(e.target.files?.[0] ?? null)}
                        />
                        {archivo ? (
                            <div className="flex items-center gap-3 rounded-md border p-2.5">
                                <FileSpreadsheet className="h-7 w-7 shrink-0 text-emerald-600" />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-medium">{archivo.name}</div>
                                    <div className="text-xs text-muted-foreground">{(archivo.size / 1024).toFixed(0)} KB</div>
                                </div>
                                <Button variant="ghost" size="sm" onClick={() => enviar('validar')} disabled={!!procesando} title="Volver a revisar">
                                    <RefreshCw className="h-4 w-4" />
                                </Button>
                                <Button variant="ghost" size="sm" onClick={limpiar} disabled={!!procesando} title="Quitar archivo">
                                    <X className="h-4 w-4" />
                                </Button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => inputRef.current?.click()}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setArrastrando(true);
                                }}
                                onDragLeave={() => setArrastrando(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setArrastrando(false);
                                    seleccionarArchivo(e.dataTransfer.files?.[0] ?? null);
                                }}
                                className={`flex w-full flex-col items-center gap-1.5 rounded-md border-2 border-dashed p-5 text-sm transition-colors ${
                                    arrastrando ? 'border-primary bg-muted' : 'hover:border-primary/60'
                                }`}
                            >
                                <Upload className="h-6 w-6 text-muted-foreground" />
                                <span className="font-medium">Arrastra el archivo aquí o haz clic para elegirlo</span>
                                <span className="text-xs text-muted-foreground">.xlsx o .xls (máx. 5 MB)</span>
                            </button>
                        )}

                        <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={soloAgregar}
                                onChange={(e) => cambiarSoloAgregar(e.target.checked)}
                                disabled={!!procesando}
                                className="mt-0.5 h-4 w-4 rounded border-gray-300"
                            />
                            <span>
                                Solo agregar (no quitar nada)
                                <span className="block text-xs text-muted-foreground">
                                    Sin marcar, cada rol y usuario de la planilla queda exactamente como está en ella: lo que no tenga marcado se le quita.
                                </span>
                            </span>
                        </label>
                    </BentoCard>
                </BentoGrid>

                {procesando && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {procesando === 'validar' ? 'Revisando la planilla…' : 'Importando…'}
                    </div>
                )}

                {resultado && r && (
                    <BentoGrid>
                        <BentoCard
                            title="Revisión"
                            icon={hayErrores ? AlertTriangle : CheckCircle2}
                            accent={hayErrores ? 'red' : importado ? 'emerald' : 'blue'}
                            description={
                                importado
                                    ? 'Importación completada.'
                                    : hayErrores
                                      ? 'Corrige los errores y vuelve a subir el archivo. No se guardó nada.'
                                      : totalCambios === 0
                                        ? 'La planilla coincide con lo que hay en la base: no hay cambios.'
                                        : 'Revisa los cambios y confirma la importación.'
                            }
                            aside={<span className="text-xs text-muted-foreground">Hojas: {resultado.hojas.join(', ') || '—'}</span>}
                        >
                            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm md:grid-cols-4">
                                <Dato label="Roles nuevos" valor={r.roles_crear} />
                                <Dato label="Roles con descripción nueva" valor={r.roles_actualizar} />
                                <Dato label="Permisos nuevos" valor={r.permisos_crear} />
                                <Dato label="Permisos con descripción nueva" valor={r.permisos_actualizar} />
                                <Dato label="Permisos que se agregan a roles" valor={r.asignaciones_agregar} />
                                <Dato label="Permisos que se quitan de roles" valor={r.asignaciones_quitar} alerta />
                                <Dato label="Usuarios con cambios" valor={r.usuarios_con_cambios} />
                                <Dato label="Usuarios que no existen (se omiten)" valor={r.usuarios_omitidos} />
                            </div>
                        </BentoCard>

                        {hayErrores && (
                            <BentoCard title="Errores" icon={AlertTriangle} tone="danger" aside={<CountPill>{resultado.errores.length}</CountPill>}>
                                <TablaMensajes items={resultado.errores} />
                            </BentoCard>
                        )}

                        {resultado.avisos.length > 0 && (
                            <BentoCard
                                title="Avisos"
                                icon={AlertTriangle}
                                description="No impiden la importación."
                                aside={<CountPill>{resultado.avisos.length}</CountPill>}
                            >
                                <TablaMensajes items={resultado.avisos} />
                            </BentoCard>
                        )}

                        {(resultado.roles.length > 0 || resultado.permisos.length > 0) && (
                            <BentoCard title="Roles y permisos nuevos o modificados" icon={Shield}>
                                <div className="max-h-72 overflow-auto rounded-md border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead className="w-24">Tipo</TableHead>
                                                <TableHead>Nombre</TableHead>
                                                <TableHead className="w-28">Acción</TableHead>
                                                <TableHead>Descripción</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {[...resultado.roles.map((x) => ({ ...x, tipo: 'Rol' })), ...resultado.permisos.map((x) => ({ ...x, tipo: 'Permiso' }))].map((x) => (
                                                <TableRow key={`${x.tipo}-${x.nombre}`}>
                                                    <TableCell className="text-xs text-muted-foreground">{x.tipo}</TableCell>
                                                    <TableCell className="font-mono text-xs">{x.nombre}</TableCell>
                                                    <TableCell>
                                                        <Badge variant={x.accion === 'crear' ? 'default' : 'secondary'}>{x.accion === 'crear' ? 'Crear' : 'Actualizar'}</Badge>
                                                    </TableCell>
                                                    <TableCell className="text-xs">{x.descripcion ?? '—'}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </BentoCard>
                        )}

                        {resultado.matriz.length > 0 && (
                            <BentoCard title="Permisos por rol" icon={KeyRound} aside={<CountPill>{resultado.matriz.length} roles</CountPill>}>
                                <div className="space-y-2">
                                    {resultado.matriz.map((m) => (
                                        <details key={m.rol} className="rounded-md border px-3 py-2">
                                            <summary className="cursor-pointer text-sm">
                                                <span className="font-medium">{m.rol}</span>
                                                <span className="ml-2 text-xs text-muted-foreground">
                                                    {m.agregar.length > 0 && <span className="text-emerald-700 dark:text-emerald-400">+{m.agregar.length} </span>}
                                                    {m.quitar.length > 0 && <span className="text-red-600 dark:text-red-400">−{m.quitar.length} </span>}
                                                    · quedará con {m.total} permisos
                                                </span>
                                            </summary>
                                            <ListaPermisos agregar={m.agregar} quitar={m.quitar} />
                                        </details>
                                    ))}
                                </div>
                            </BentoCard>
                        )}

                        {resultado.usuarios.length > 0 && (
                            <BentoCard title="Usuarios" icon={Users} aside={<CountPill>{resultado.usuarios.length}</CountPill>}>
                                <div className="space-y-2">
                                    {resultado.usuarios.map((u) => (
                                        <details key={u.usuario} className="rounded-md border px-3 py-2">
                                            <summary className="cursor-pointer text-sm">
                                                <span className="font-medium">{u.usuario}</span>
                                                <span className="ml-2 text-xs text-muted-foreground">{u.nombre}</span>
                                            </summary>
                                            {((u.roles_agregar?.length ?? 0) > 0 || (u.roles_quitar?.length ?? 0) > 0) && (
                                                <div className="mt-2 text-xs">
                                                    <div className="mb-1 font-medium">Roles</div>
                                                    <ListaPermisos agregar={u.roles_agregar ?? []} quitar={u.roles_quitar ?? []} />
                                                </div>
                                            )}
                                            {((u.permisos_agregar?.length ?? 0) > 0 || (u.permisos_quitar?.length ?? 0) > 0) && (
                                                <div className="mt-2 text-xs">
                                                    <div className="mb-1 font-medium">Permisos directos</div>
                                                    <ListaPermisos agregar={u.permisos_agregar ?? []} quitar={u.permisos_quitar ?? []} />
                                                </div>
                                            )}
                                        </details>
                                    ))}
                                </div>
                            </BentoCard>
                        )}

                        {!importado && (
                            <div className="flex justify-end gap-2 md:col-span-6">
                                <Button variant="outline" onClick={limpiar} disabled={!!procesando}>
                                    Cancelar
                                </Button>
                                <Button onClick={() => enviar('importar')} disabled={!!procesando || hayErrores || totalCambios === 0}>
                                    {procesando === 'importar' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                                    Importar {totalCambios > 0 ? `(${totalCambios} cambios)` : ''}
                                </Button>
                            </div>
                        )}
                    </BentoGrid>
                )}

                <BentoCard title="Cómo funciona" icon={FileSpreadsheet}>
                    <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                        <li>
                            Roles y permisos se identifican por su <strong>nombre exacto</strong> (distingue mayúsculas: "Chofer" y "chofer" son roles
                            distintos). Los que no existen se crean; nunca se borra un rol ni un permiso.
                        </li>
                        <li>
                            En <strong>Roles y permisos</strong>, cada columna es un rol: marca con <strong>X</strong> los permisos que debe tener. Si quitas
                            una columna, ese rol no se toca.
                        </li>
                        <li>
                            En <strong>Usuarios</strong>, roles y permisos directos van separados por coma. Solo se descargan y actualizan los usuarios{' '}
                            <strong>de tu empresa</strong> que ya existen (se buscan por usuario y luego por email); los demás se omiten con un aviso.
                        </li>
                        <li>
                            Los roles y permisos son <strong>comunes a todas las empresas</strong> de esta base: cambiar los permisos de un rol afecta a
                            todos los usuarios que lo tengan.
                        </li>
                        <li>
                            La carga no se aplica si te dejaría sin el permiso <code className="text-xs">{permisoPantalla}</code>, para que no pierdas
                            acceso a esta pantalla.
                        </li>
                    </ul>
                </BentoCard>
            </div>
        </AppLayout>
    );
}

function Dato({ label, valor, alerta = false }: { label: string; valor: number; alerta?: boolean }) {
    return (
        <div className="flex items-baseline justify-between gap-2 border-b border-dashed py-1">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className={`font-mono tabular-nums ${alerta && valor > 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{valor}</span>
        </div>
    );
}

function ListaPermisos({ agregar, quitar }: { agregar: string[]; quitar: string[] }) {
    return (
        <div className="mt-2 flex flex-wrap gap-1">
            {agregar.map((p) => (
                <span key={`+${p}`} className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    + {p}
                </span>
            ))}
            {quitar.map((p) => (
                <span key={`-${p}`} className="rounded bg-red-500/10 px-1.5 py-0.5 font-mono text-[11px] text-red-600 dark:text-red-400">
                    − {p}
                </span>
            ))}
        </div>
    );
}

function TablaMensajes({ items }: { items: Mensaje[] }) {
    return (
        <div className="max-h-72 overflow-auto rounded-md border">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-36">Hoja</TableHead>
                        <TableHead className="w-16">Fila</TableHead>
                        <TableHead className="w-48">Referencia</TableHead>
                        <TableHead>Mensaje</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {items.map((m, i) => (
                        <TableRow key={i}>
                            <TableCell className="text-xs">{m.hoja}</TableCell>
                            <TableCell className="font-mono text-xs">{m.fila}</TableCell>
                            <TableCell className="font-mono text-xs">{m.referencia ?? '—'}</TableCell>
                            <TableCell className="text-xs">{m.mensaje}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
}
