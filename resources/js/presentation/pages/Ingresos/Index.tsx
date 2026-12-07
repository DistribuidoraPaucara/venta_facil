import { useAuth } from '@/application/hooks/use-auth';
import type { Pagination } from '@/domain/entities/shared';
import AppLayout from '@/layouts/app-layout';
import { ListadoDocumentosCaja, type DocumentoCaja, type FiltrosListado, type ResumenListado } from '@/presentation/components/caja/ListadoDocumentosCaja';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, usePage } from '@inertiajs/react';

interface PageProps extends InertiaPageProps {
    ingresos: Pagination<DocumentoCaja>;
    resumen: ResumenListado;
    filtros: FiltrosListado;
    tipos_operacion: { id: number; nombre: string }[];
    usuarios: { id: number; name: string }[];
}

export default function IngresosIndex() {
    const { props } = usePage<PageProps>();
    const { can } = useAuth();

    return (
        <AppLayout breadcrumbs={[{ title: 'Ingresos', href: '/ingresos' }]}>
            <Head title="Ingresos" />
            <ListadoDocumentosCaja
                tipo="ingreso"
                documentos={props.ingresos}
                resumen={props.resumen}
                filtros={props.filtros}
                tiposOperacion={props.tipos_operacion}
                usuarios={props.usuarios}
                puedeCrear={can('ingresos.create')}
            />
        </AppLayout>
    );
}
