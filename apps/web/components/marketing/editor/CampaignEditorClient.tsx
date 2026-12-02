'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { CampaignAudience, CampaignBlock, CampaignDetailView } from '@yo-te-invito/shared';
import { Button, Input, QueryError, SectionTitle, Select, useToast } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import {
  draftSaveProblems,
  invalidatesConfirmation,
  isDirty,
  keyed,
  normalizeAudience,
  plain,
  saveBody,
  validateBlocks,
  hasIssues,
  type EditorDraft,
  type KeyedBlock,
} from '@/lib/marketing/blockEditor';
import { OBJECTIVE_OPTIONS, campaignActions, isObjective } from '@/lib/marketing/campaignsView';
import { useUnsavedChangesGuard } from '@/lib/marketing/useUnsavedChangesGuard';
import { useCampaign, useCampaignMutations, useMarketingSenders, useMarketingTemplates, useTemplateMutations } from '@/lib/query/marketing-campaigns';
import { CampaignStatusBadge, SendingNotice, SkeletonRows } from '../campaigns/CampaignBits';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { AudiencePanel } from './AudiencePanel';
import { BlockEditorList } from './BlockEditorList';
import { EmailPreviewPane } from './EmailPreviewPane';

type Tab = 'contenido' | 'audiencia' | 'vista' | 'datos';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'contenido', label: 'Contenido' },
  { id: 'audiencia', label: 'Audiencia' },
  { id: 'vista', label: 'Vista previa' },
  { id: 'datos', label: 'Datos del envío' },
];

const draftOf = (c: CampaignDetailView): EditorDraft => ({
  name: c.name,
  subject: c.subject,
  preheader: c.preheader ?? '',
  senderId: c.senderId,
  blocks: c.blocks as CampaignBlock[],
  audience: c.audience as CampaignAudience | null,
  timezone: c.timezone,
  objective: c.objective,
});

function EditorForm({ campaign }: { campaign: CampaignDetailView }) {
  const identity = useMarketingIdentity();
  const { addToast } = useToast();
  const m = useCampaignMutations(identity.id);
  const senders = useMarketingSenders(identity.id);
  const templates = useMarketingTemplates(identity.id);
  const templateMutations = useTemplateMutations(identity.id);
  const actions = campaignActions(identity.role, campaign);
  const readOnly = !actions.canEdit;

  const [saved, setSaved] = useState<EditorDraft>(() => draftOf(campaign));
  const [draft, setDraft] = useState<EditorDraft>(() => draftOf(campaign));
  const [items, setItems] = useState<KeyedBlock[]>(() => keyed(draftOf(campaign).blocks));
  const [tab, setTab] = useState<Tab>('contenido');
  const [ack, setAck] = useState(false);
  const [applyId, setApplyId] = useState('');
  const [confirmApply, setConfirmApply] = useState(false);
  const [tplName, setTplName] = useState('');

  const current: EditorDraft = { ...draft, blocks: plain(items), audience: normalizeAudience(draft.audience) };
  const dirty = isDirty(saved, current);
  useUnsavedChangesGuard(dirty);
  const problems = draftSaveProblems(current);
  const needsAck = campaign.status !== 'DRAFT' && invalidatesConfirmation(saved, current);
  const set = (patch: Partial<EditorDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const blockIssues = validateBlocks(current.blocks);

  const save = () => {
    const body = saveBody(saved, current);
    if (Object.keys(body).length === 0 || problems.length > 0 || (needsAck && !ack)) return;
    m.update.mutate(
      { id: campaign.id, body },
      {
        onSuccess: (c) => {
          setSaved(draftOf(c));
          setAck(false);
          addToast(c.status === 'DRAFT' && campaign.status !== 'DRAFT' ? 'Guardado. La campaña volvió a borrador: hay que confirmarla de nuevo.' : 'Cambios guardados', 'success');
        },
      },
    );
  };

  const apply = () => {
    const t = (templates.data ?? []).find((x) => x.id === applyId);
    if (!t) return;
    setItems(keyed(t.blocks as CampaignBlock[]));
    if (!draft.subject.trim()) set({ subject: t.defaultSubject });
    setConfirmApply(false);
    setApplyId('');
  };

  const saveAsTemplate = () =>
    templateMutations.create.mutate(
      { name: tplName.trim(), defaultSubject: current.subject.trim(), blocks: current.blocks as never },
      { onSuccess: () => { setTplName(''); addToast('Plantilla guardada', 'success'); } },
    );

  const previewBody = (viewport: 'desktop' | 'mobile') => ({
    ...(current.subject.trim() ? { subject: current.subject.trim() } : {}),
    preheader: current.preheader.trim() || null,
    blocks: current.blocks,
    viewport,
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/marketing/campanas/${encodeURIComponent(campaign.id)}`} className="text-sm text-text-muted underline">← Volver al detalle</Link>
          <SectionTitle>Editar «{campaign.name}»</SectionTitle>
        </div>
        <CampaignStatusBadge status={campaign.status} />
      </header>
      <SendingNotice />
      {readOnly ? (
        <p className="rounded-lg border border-border bg-bg-muted/40 p-3 text-sm text-text-muted" role="note">
          Esta campaña no se puede editar{campaign.mine ? ' en su estado actual' : ': es de otra cuenta'}. Podés consultarla y duplicarla para trabajar sobre una copia.
        </p>
      ) : null}
      {!readOnly && campaign.status !== 'DRAFT' ? (
        <p className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 text-sm text-sky-200" role="note">
          Esta campaña está confirmada. Cambiar el asunto, el contenido, el remitente o la audiencia invalida la confirmación y la devuelve a borrador.
        </p>
      ) : null}

      <div role="tablist" aria-label="Secciones del editor" className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} onClick={() => setTab(t.id)} className={`px-3 py-2 text-sm ${tab === t.id ? 'border-b-2 border-primary text-text' : 'text-text-muted hover:text-text'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="space-y-4">
        {tab === 'contenido' ? (
          <>
            {!readOnly ? (
              <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-bg-muted/20 p-3">
                <div className="min-w-[14rem] flex-1">
                  <Select label="Usar una plantilla" value={applyId} onChange={(e) => { setApplyId(e.target.value); setConfirmApply(false); }} options={[{ value: '', label: templates.isLoading ? 'Cargando…' : 'Elegí una plantilla' }, ...(templates.data ?? []).map((t) => ({ value: t.id, label: `${t.name} (v${t.version})` }))]} />
                </div>
                {confirmApply ? (
                  <>
                    <span className="text-sm text-amber-300">Reemplaza los bloques actuales.</span>
                    <Button size="sm" onClick={apply}>Reemplazar</Button>
                    <Button size="sm" variant="outline" onClick={() => setConfirmApply(false)}>Cancelar</Button>
                  </>
                ) : (
                  <Button size="sm" variant="outline" disabled={!applyId} onClick={() => (items.length > 0 ? setConfirmApply(true) : apply())}>Aplicar plantilla</Button>
                )}
              </div>
            ) : null}
            <BlockEditorList items={items} onChange={setItems} readOnly={readOnly} />
            {!readOnly ? (
              <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-bg-muted/20 p-3">
                <div className="min-w-[14rem] flex-1"><Input label="Guardar este contenido como plantilla" value={tplName} maxLength={120} onChange={(e) => setTplName(e.target.value)} /></div>
                <Button size="sm" variant="outline" disabled={!tplName.trim() || templateMutations.create.isPending} onClick={saveAsTemplate}>Guardar plantilla</Button>
                {templateMutations.create.isError ? <p className="w-full text-sm text-red-300" role="alert">{getErrorMessage(templateMutations.create.error)}</p> : null}
              </div>
            ) : null}
          </>
        ) : null}
        {tab === 'audiencia' ? <AudiencePanel audience={draft.audience} onChange={(a) => set({ audience: a })} readOnly={readOnly} objective={draft.objective} /> : null}
        {tab === 'vista' ? <EmailPreviewPane buildBody={previewBody} disabledReason={hasIssues(blockIssues) ? 'Corregí los errores de los bloques para generar la vista previa.' : undefined} /> : null}
        {tab === 'datos' ? (
          <div className="max-w-xl space-y-4">
            <Select
              label="Objetivo comercial"
              value={draft.objective ?? ''}
              disabled={readOnly}
              onChange={(e) => set({ objective: isObjective(e.target.value) ? e.target.value : null })}
              options={OBJECTIVE_OPTIONS}
            />
            <p className="-mt-2 text-xs text-text-muted">Solo clasifica la campaña; no cambia la audiencia ni la elegibilidad, y modificarlo no invalida la confirmación.</p>
            <Input label="Nombre interno" value={draft.name} maxLength={120} disabled={readOnly} onChange={(e) => set({ name: e.target.value })} />
            <Input label="Asunto" value={draft.subject} maxLength={200} disabled={readOnly} onChange={(e) => set({ subject: e.target.value })} />
            <Input label="Texto de vista previa del correo (opcional)" value={draft.preheader} maxLength={200} disabled={readOnly} onChange={(e) => set({ preheader: e.target.value })} />
            {senders.isError ? (
              <QueryError message={getErrorMessage(senders.error)} onRetry={() => senders.refetch()} />
            ) : (
              <Select
                label="Remitente autorizado"
                value={draft.senderId ?? ''}
                disabled={readOnly}
                onChange={(e) => set({ senderId: e.target.value || null })}
                options={[{ value: '', label: senders.isLoading ? 'Cargando…' : 'Elegí un remitente' }, ...(senders.data ?? []).filter((s) => s.status === 'ACTIVE' && s.authorizedByServer).map((s) => ({ value: s.id, label: `${s.fromName} <${s.fromAddress}>` }))]}
              />
            )}
            {!senders.isLoading && (senders.data ?? []).length === 0 ? <p className="text-sm text-amber-300">No hay remitentes autorizados todavía. Un administrador debe registrarlos.</p> : null}
            <p className="text-sm text-text-muted">Zona horaria: <strong>{draft.timezone}</strong></p>
          </div>
        ) : null}
      </div>

      {!readOnly ? (
        <div className="sticky bottom-0 -mx-1 space-y-2 border-t border-border bg-bg/95 p-3 backdrop-blur" role="region" aria-label="Guardar cambios">
          {problems.length > 0 && dirty ? <ul className="text-sm text-red-300" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          {needsAck ? (
            <label className="flex items-start gap-2 text-sm text-text">
              <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span>Entiendo que guardar invalida la confirmación y la campaña vuelve a borrador.</span>
            </label>
          ) : null}
          {m.update.isError ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(m.update.error)}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={save} disabled={!dirty || problems.length > 0 || (needsAck && !ack) || m.update.isPending}>{m.update.isPending ? 'Guardando…' : 'Guardar cambios'}</Button>
            <span className="text-xs text-text-muted" role="status">{dirty ? 'Hay cambios sin guardar.' : 'Todo guardado.'}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Visual editor of a campaign (M5.1-S3). Loads the saved version and edits a local copy; nothing is lost silently (guard + errors). */
export function CampaignEditorClient({ id }: { id: string }) {
  const identity = useMarketingIdentity();
  const campaign = useCampaign(identity.id, id);
  if (campaign.isError) return <QueryError message={getErrorMessage(campaign.error)} onRetry={() => campaign.refetch()} />;
  if (campaign.isLoading || !campaign.data) return <SkeletonRows rows={2} label="Cargando campaña" />;
  return <EditorForm key={campaign.data.id} campaign={campaign.data} />;
}
