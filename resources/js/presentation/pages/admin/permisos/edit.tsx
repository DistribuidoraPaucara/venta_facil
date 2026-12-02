// Presentation: Página de editar Permiso
import { Head, Link, useForm } from '@inertiajs/react';
import { Info, KeyRound, Lock, Save } from 'lucide-react';

import AppLayout from '@/layouts/app-layout';
import { BentoCard, BentoGrid, Field, FormActions, KeyValueList, PageHeader } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Textarea } from '@/presentation/components/ui/textarea';
import { type BreadcrumbItem } from '@/types';

interface Permission {
  id: number;
  name: string;
  description?: string;
  guard_name: string;
}

interface Props {
  permission: Permission;
}

export default function PermisosEditPage({ permission }: Props) {
  const { data, setData, put, errors, processing, isDirty, recentlySuccessful } = useForm({
    description: permission.description || '',
  });

  const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Centro de Permisos', href: '/permisos' },
    { title: 'Permisos', href: '/permisos' },
    { title: permission.name, href: `/permisos/${permission.id}/edit` },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    put(`/permisos/${permission.id}`, { preserveScroll: true });
  };

  const i = permission.name.indexOf('.');
  const modulo = i > 0 ? permission.name.slice(0, i) : permission.name;
  const accion = i > 0 ? permission.name.slice(i + 1) : '—';

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <Head title="Editar Permiso" />

      <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
        <PageHeader
          title={
            <>
              Editar permiso · <span className="font-mono">{permission.name}</span>
            </>
          }
          description="Solo se puede modificar la descripción"
        />

        <BentoGrid>
          <BentoCard title="Descripción" icon={KeyRound} className="md:col-span-4" bodyClassName="grid gap-3">
            <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2">
              <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="font-mono text-sm">{permission.name}</span>
              <span className="ml-auto text-[11px] text-muted-foreground">El nombre no se puede cambiar</span>
            </div>
            <Field label="Descripción" htmlFor="description" error={errors.description} hint="Qué permite hacer, en lenguaje simple. Máx. 500 caracteres">
              <Textarea
                id="description"
                className="min-h-20 text-sm"
                value={data.description}
                onChange={(e) => setData('description', e.target.value)}
                rows={3}
                maxLength={500}
                autoFocus
              />
            </Field>
          </BentoCard>

          <BentoCard title="Detalles" icon={Info} className="md:col-span-2">
            <KeyValueList
              items={[
                { label: 'ID', value: permission.id, mono: true },
                { label: 'Módulo', value: modulo, mono: true },
                { label: 'Acción', value: accion, mono: true },
                { label: 'Guard', value: permission.guard_name, mono: true },
              ]}
            />
          </BentoCard>

          <FormActions saved={recentlySuccessful}>
            {isDirty && (
              <span className="mr-auto rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Sin guardar</span>
            )}
            <Button type="button" variant="outline" size="sm" asChild>
              <Link href="/permisos">Volver</Link>
            </Button>
            <Button type="submit" size="sm" disabled={processing || !isDirty}>
              <Save className="h-4 w-4" />
              {processing ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </FormActions>
        </BentoGrid>
      </form>
    </AppLayout>
  );
}
