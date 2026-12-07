/**
 * Página: Editar transferencia en borrador (/inventario/transferencias/{id}/edit)
 *
 * Solo borradores (no movieron stock). El origen queda fijo; se cambian destino, observaciones y productos.
 * Guardar NO envía: la transferencia sigue en borrador hasta que se envíe desde el listado o el detalle.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { PageHeader } from '@/presentation/components/bento/bento-ui';
import FormularioTransferencia, { type AlmacenOpcion, type DetalleForm } from '@/presentation/components/transferencias/FormularioTransferencia';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, FilePen } from 'lucide-react';

interface Props {
    transferencia: { id: number; numero: string; fecha: string; almacen_origen_id: number; almacen_destino_id: number; observaciones: string | null };
    detalles: Omit<DetalleForm, 'key'>[];
    almacenes: AlmacenOpcion[];
}

export default function EditarTransferencia({ transferencia, detalles, almacenes }: Props) {
    const breadcrumbs = [
        { title: 'Inventario', href: '/inventario' },
        { title: 'Transferencias', href: '/inventario/transferencias' },
        { title: transferencia.numero, href: `/inventario/transferencias/${transferencia.id}` },
        { title: 'Editar', href: `/inventario/transferencias/${transferencia.id}/edit` },
    ];

    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={`Editar ${transferencia.numero}`} />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title={
                        <span className="inline-flex items-center gap-2">
                            Editar <span className="font-mono">{transferencia.numero}</span>
                            <span className="inline-flex items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                <FilePen className="h-3 w-3" /> Borrador
                            </span>
                        </span>
                    }
                    description="Aún no movió stock. Guardar no la envía: sigue en borrador."
                    actions={
                        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                            <Link href={`/inventario/transferencias/${transferencia.id}`}>
                                <ArrowLeft className="h-3.5 w-3.5" /> Volver al detalle
                            </Link>
                        </Button>
                    }
                />

                <FormularioTransferencia
                    modo="editar"
                    almacenes={almacenes}
                    accion={`/inventario/transferencias/${transferencia.id}`}
                    inicial={{
                        almacen_origen_id: String(transferencia.almacen_origen_id),
                        almacen_destino_id: String(transferencia.almacen_destino_id),
                        observaciones: transferencia.observaciones ?? '',
                        detalles: detalles.map((d, i) => ({ ...d, key: `d${i}-${d.producto_id}-${d.lote ?? ''}` })),
                    }}
                    textoGuardar="Guardar cambios"
                    avisoGuardar="Sigue en borrador: no mueve stock"
                    cancelarHref={`/inventario/transferencias/${transferencia.id}`}
                />
            </div>
        </AppLayout>
    );
}
