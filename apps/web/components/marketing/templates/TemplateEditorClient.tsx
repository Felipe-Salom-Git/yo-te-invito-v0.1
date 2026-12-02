'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CampaignBlock, MarketingTemplateView } from '@yo-te-invito/shared';
import { Button, Input, QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { hasIssues, keyed, plain, validateBlocks, type KeyedBlock } from '@/lib/marketing/blockEditor';
import { useUnsavedChangesGuard } from '@/lib/marketing/useUnsavedChangesGuard';
import { useMarketingTemplates, useTemplateMutations } from '@/lib/query/marketing-campaigns';
import { SkeletonRows } from '../campaigns/CampaignBits';
import { BlockEditorList } from '../editor/BlockEditorList';
import { EmailPreviewPane } from '../editor/EmailPreviewPane';
import { useMarketingIdentity } from '../MarketingIdentityContext';

const stable = (v: unknown) => JSON.stringify(v);

function TemplateForm({ template }: { template: MarketingTemplateView | null }) {
  const identity = useMarketingIdentity();
  const router = useRouter();
  const m = useTemplateMutations(identity.id);
  const readOnly = identity.role !== 'MARKETING' || (template !== null && !template.mine);
  const [name, setName] = useState(template?.name ?? '');
  const [subject, setSubject] = useState(template?.defaultSubject ?? '');
  const [items, setItems] = useState<KeyedBlock[]>(() => keyed((template?.blocks ?? []) as CampaignBlock[]));
  const [savedKey, setSavedKey] = useState(() => stable([template?.name ?? '', template?.defaultSubject ?? '', template?.blocks ?? []]));
  const blocks = plain(items);
  const dirty = stable([name, subject, blocks]) !== savedKey;
  useUnsavedChangesGuard(dirty);
  const issues = validateBlocks(blocks, { forSend: true });
  const problems = [
    ...(name.trim() ? [] : ['El nombre no puede estar vacío.']),
    ...(subject.trim() ? [] : ['El asunto sugerido no puede estar vacío.']),
    ...(/\{\{/.test(subject) ? ['El asunto no admite variables.'] : []),
    ...(hasIssues(issues) ? ['Corregí los errores de los bloques.'] : []),
  ];
  const error = m.create.error ?? m.update.error;

  const save = () => {
    if (problems.length > 0) return;
    const body = { defaultSubject: subject.trim(), blocks: blocks as never };
    if (template) {
      m.update.mutate({ id: template.id, body: { name: name.trim(), ...body } }, { onSuccess: (t) => setSavedKey(stable([t.name, t.defaultSubject, t.blocks])) });
    } else {
      m.create.mutate({ name: name.trim(), ...body }, { onSuccess: () => { setSavedKey(stable([name, subject, blocks])); router.push('/marketing/plantillas'); } });
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <Link href="/marketing/plantillas" className="text-sm text-text-muted underline">← Plantillas</Link>
        <SectionTitle>{template ? `Editar «${template.name}»` : 'Nueva plantilla'}</SectionTitle>
        <p className="mt-1 text-sm text-text-muted">Cada cambio de contenido crea una versión nueva e inmutable. Las campañas ya creadas conservan el contenido con el que nacieron.</p>
      </header>
      {readOnly ? <p className="rounded-lg border border-border bg-bg-muted/40 p-3 text-sm text-text-muted" role="note">Solo la persona que creó la plantilla puede editarla. Podés duplicarla desde el listado.</p> : null}
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <Input label="Nombre de la plantilla" value={name} maxLength={120} disabled={readOnly} onChange={(e) => setName(e.target.value)} />
        <Input label="Asunto sugerido" value={subject} maxLength={200} disabled={readOnly} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <BlockEditorList items={items} onChange={setItems} readOnly={readOnly} />
      <EmailPreviewPane
        buildBody={(viewport) => ({ ...(subject.trim() ? { subject: subject.trim() } : {}), blocks, viewport })}
        disabledReason={hasIssues(validateBlocks(blocks)) ? 'Corregí los errores de los bloques para generar la vista previa.' : undefined}
      />
      {!readOnly ? (
        <div className="space-y-2 border-t border-border pt-3">
          {problems.length > 0 && dirty ? <ul className="text-sm text-red-300" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          {error ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(error)}</p> : null}
          <div className="flex items-center gap-3">
            <Button onClick={save} disabled={!dirty || problems.length > 0 || m.create.isPending || m.update.isPending}>{template ? 'Guardar nueva versión' : 'Crear plantilla'}</Button>
            <span className="text-xs text-text-muted" role="status">{dirty ? 'Hay cambios sin guardar.' : 'Todo guardado.'}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Create (no id) or edit (id) a template with the same block editor as campaigns. */
export function TemplateEditorClient({ id }: { id?: string }) {
  const identity = useMarketingIdentity();
  const templates = useMarketingTemplates(identity.id);
  if (!id) return <TemplateForm template={null} />;
  if (templates.isError) return <QueryError message={getErrorMessage(templates.error)} onRetry={() => templates.refetch()} />;
  if (templates.isLoading) return <SkeletonRows rows={2} label="Cargando plantilla" />;
  const t = (templates.data ?? []).find((x) => x.id === id);
  if (!t) return <QueryError message="La plantilla no existe o ya no está disponible." />;
  return <TemplateForm key={t.id + t.version} template={t} />;
}
