/**
 * Página: Nueva transferencia (/inventario/transferencias/crear)
 *
 * Al guardar, la transferencia se envía y se recibe en el mismo paso: el stock sale del origen y entra al destino.
 * Estilo Enterprise Minimal + Bento + Data-Dense (ver components/bento/bento-ui).
 */
import AppLayout from '@/layouts/app-layout';
import { PageHeader } from '@/presentation/components/bento/bento-ui';
import FormularioTransferencia, { type AlmacenOpcion } from '@/presentation/components/transferencias/FormularioTransferencia';
import { Button } from '@/presentation/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';

const breadcrumbs = [
    { title: 'Inventario', href: '/inventario' },
    { title: 'Transferencias', href: '/inventario/transferencias' },
    { title: 'Nueva', href: '/inventario/transferencias/crear' },
];

export default function CrearTransferencia({ almacenes }: { almacenes: AlmacenOpcion[] }) {
    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title="Nueva transferencia" />

            <div className="space-y-3 p-3 md:p-4">
                <PageHeader
                    title="Nueva transferencia"
                    description="Mueve productos de un almacén a otro. Al guardar, el stock sale del origen y entra al destino en el mismo momento."
                    actions={
                        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
                            <Link href="/inventario/transferencias">
                                <ArrowLeft className="h-3.5 w-3.5" /> Transferencias
                            </Link>
                        </Button>
                    }
                />

                <FormularioTransferencia
                    modo="crear"
                    almacenes={almacenes}
                    accion="/inventario/transferencias/crear"
                    textoGuardar="Transferir"
                    avisoGuardar="El stock se mueve al guardar"
                    cancelarHref="/inventario/transferencias"
                />
            </div>
        </AppLayout>
    );
}
