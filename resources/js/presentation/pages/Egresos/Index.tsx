import { useAuth } from '@/application/hooks/use-auth';
import type { Pagination } from '@/domain/entities/shared';
import AppLayout from '@/layouts/app-layout';
import { ListadoDocumentosCaja, type DocumentoCaja, type FiltrosListado, type ResumenListado } from '@/presentation/components/caja/ListadoDocumentosCaja';
import { PageProps as InertiaPageProps } from '@inertiajs/core';
import { Head, usePage } from '@inertiajs/react';

interface PageProps extends InertiaPageProps {
    egresos: Pagination<DocumentoCaja>;
    resumen: ResumenListado;
    filtros: FiltrosListado;
    tipos_operacion: { id: number; nombre: string }[];
    usuarios: { id: number; name: string }[];
}

export default function EgresosIndex() {
    const { props } = usePage<PageProps>();
    const { can } = useAuth();

    return (
        <AppLayout breadcrumbs={[{ title: 'Egresos', href: '/egresos' }]}>
            <Head title="Egresos" />
            <ListadoDocumentosCaja
                tipo="egreso"
                documentos={props.egresos}
                resumen={props.resumen}
                filtros={props.filtros}
                tiposOperacion={props.tipos_operacion}
                usuarios={props.usuarios}
                puedeCrear={can('egresos.create')}
            />
        </AppLayout>
    );
}
