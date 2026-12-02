// Presentation: Página de crear Permiso
import { Head, Link, useForm } from '@inertiajs/react';
import { BookOpen, KeyRound, Save } from 'lucide-react';
import { useState } from 'react';

import AppLayout from '@/layouts/app-layout';
import { BentoCard, BentoGrid, Field, FormActions, PageHeader, denseInput } from '@/presentation/components/bento/bento-ui';
import { Button } from '@/presentation/components/ui/button';
import { Input } from '@/presentation/components/ui/input';
import { Textarea } from '@/presentation/components/ui/textarea';
import { type BreadcrumbItem } from '@/types';

interface Props {
  modulosSugeridos: string[];
}

const breadcrumbs: BreadcrumbItem[] = [
  { title: 'Centro de Permisos', href: '/permisos' },
  { title: 'Permisos', href: '/permisos' },
  { title: 'Nuevo permiso', href: '/permisos/create' },
];

const GUARDS = ['web', 'api', 'sanctum'] as const;
const ACCIONES_COMUNES = ['index', 'show', 'create', 'edit', 'delete', 'manage'];

export default function PermisosCreatePage({ modulosSugeridos = [] }: Props) {
  const { data, setData, post, errors, processing } = useForm({
    name: '',
    description: '',
    guard_name: 'web',
  });
  const [filtroModulo, setFiltroModulo] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    post('/permisos');
  };

  const i = data.name.indexOf('.');
  const modulo = i > 0 ? data.name.slice(0, i) : data.name;
  const accion = i > 0 ? data.name.slice(i + 1) : '';
  const moduloNuevo = modulo !== '' && !modulosSugeridos.includes(modulo);

  const usarModulo = (m: string) => setData('name', `${m}.${accion}`);
  const usarAccion = (a: string) => setData('name', `${modulo}.${a}`);

  const sugeridos = filtroModulo ? modulosSugeridos.filter((m) => m.includes(filtroModulo.toLowerCase())) : modulosSugeridos;

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <Head title="Crear Permiso" />

      <form onSubmit={handleSubmit} className="mx-auto w-full max-w-7xl px-4 py-5">
        <PageHeader title="Nuevo permiso" description="Los permisos siguen el formato módulo.acción (ej. ventas.create)" />

        <BentoGrid>
          <BentoCard title="Datos del permiso" icon={KeyRound} className="md:col-span-4" bodyClassName="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <Field label="Nombre" htmlFor="name" error={errors.name} required>
                <Input
                  id="name"
                  className={`${denseInput} font-mono`}
                  value={data.name}
                  onChange={(e) => setData('name', e.target.value.trim().toLowerCase())}
                  placeholder="modulo.accion"
                  autoFocus
                  required
                />
              </Field>
              <Field label="Guard" htmlFor="guard_name" error={errors.guard_name} required>
                <select
                  id="guard_name"
                  value={data.guard_name}
                  onChange={(e) => setData('guard_name', e.target.value)}
                  className="h-8 w-full rounded-md border border-input bg-transparent px-2 font-mono text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {GUARDS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {/* Vista previa módulo / acción */}
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
              <span className="text-muted-foreground">Vista previa:</span>
              <span className="rounded border bg-background px-1.5 py-px font-mono">{modulo || 'módulo'}</span>
              <span className="text-muted-foreground">·</span>
              <span className="font-mono font-medium">{accion || 'acción'}</span>
              {moduloNuevo && (
                <span className="ml-auto rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Módulo nuevo</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[11px] text-muted-foreground">Acciones comunes:</span>
              {ACCIONES_COMUNES.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => usarAccion(a)}
                  disabled={!modulo}
                  className="rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground hover:border-foreground/30 hover:text-foreground disabled:opacity-40"
                >
                  {a}
                </button>
              ))}
            </div>

            <Field label="Descripción" htmlFor="description" error={errors.description} hint="Qué permite hacer, en lenguaje simple. Máx. 500 caracteres">
              <Textarea
                id="description"
                className="min-h-16 text-sm"
                value={data.description}
                onChange={(e) => setData('description', e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Ej: Permite registrar nuevas ventas"
              />
            </Field>
          </BentoCard>

          <BentoCard title="Módulos existentes" description="Clic para usarlo" icon={BookOpen} className="md:col-span-2" bodyClassName="flex flex-col gap-2 p-2">
            <Input value={filtroModulo} onChange={(e) => setFiltroModulo(e.target.value)} placeholder="Buscar módulo…" className="h-7 text-xs" aria-label="Buscar módulo" />
            <div className="flex max-h-72 flex-wrap content-start gap-1 overflow-y-auto">
              {sugeridos.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => usarModulo(m)}
                  className={
                    m === modulo
                      ? 'rounded border border-foreground bg-foreground px-1.5 py-px font-mono text-[11px] text-background'
                      : 'rounded border px-1.5 py-px font-mono text-[11px] text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                  }
                >
                  {m}
                </button>
              ))}
              {sugeridos.length === 0 && <p className="px-1 text-xs text-muted-foreground">Sin coincidencias.</p>}
            </div>
          </BentoCard>

          <FormActions saved={false}>
            <Button type="button" variant="outline" size="sm" asChild>
              <Link href="/permisos">Cancelar</Link>
            </Button>
            <Button type="submit" size="sm" disabled={processing || !data.name}>
              <Save className="h-4 w-4" />
              {processing ? 'Guardando…' : 'Crear permiso'}
            </Button>
          </FormActions>
        </BentoGrid>
      </form>
    </AppLayout>
  );
}
