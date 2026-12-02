'use client';

import { useState } from 'react';
import Link from 'next/link';
import { IMPORT_TEMPLATE_HEADERS, type ImportDetailView, type ImportField, type ImportPreviewView } from '@yo-te-invito/shared';
import { Button, SectionTitle } from '@/components';
import {
  FILE_PROBLEM_MESSAGES,
  captationErrorMessage,
  confirmGate,
  importHeadline,
  mappingToSelection,
  precheckFile,
  provenanceFromDraft,
  selectionToMapping,
  type EvidenceDraft,
} from '@/lib/marketing/captation';
import { useCaptationMutations } from '@/lib/query/marketing-captation';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { MappingStep, PreviewStep, ProvenanceStep } from './ImportSteps';
import { ImportCountsGrid } from './ImportBits';

type Step = 'FILE' | 'MAPPING' | 'PREVIEW' | 'DONE';
const STEPS: Array<[Step, string]> = [['FILE', '1. Archivo'], ['MAPPING', '2. Columnas'], ['PREVIEW', '3. Vista previa'], ['DONE', '4. Informe']];

/** Static empty template: headers only, generated in the browser. It carries no data of anyone (there is no export of contacts). */
function downloadTemplate() {
  const blob = new Blob([`${IMPORT_TEMPLATE_HEADERS.join(',')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'plantilla-contactos.csv';
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Import wizard (M5.2-S4): file → columns → preview → confirm → report. The file lives only in this page's memory: the server reads it
 * twice (preview and confirmation) and stores nothing. An import with problems is shown, and confirmed, as PARTIAL.
 */
export function ImportWizard() {
  const identity = useMarketingIdentity();
  const { validateImport, confirmImport } = useCaptationMutations(identity.id);
  const [step, setStep] = useState<Step>('FILE');
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState('');
  const [evidence, setEvidence] = useState<EvidenceDraft>({ basis: 'NO_COMMUNICATION_BASIS', kind: '', reference: '', date: '' });
  const [headers, setHeaders] = useState<string[]>([]);
  const [selection, setSelection] = useState<Partial<Record<ImportField, string>>>({});
  const [preview, setPreview] = useState<ImportPreviewView | null>(null);
  const [ack, setAck] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportDetailView | null>(null);

  if (identity.role !== 'MARKETING') {
    return (
      <div className="space-y-3">
        <SectionTitle>Nueva importación</SectionTitle>
        <p className="rounded-lg border border-border bg-bg-muted/40 p-4 text-sm text-text-muted" role="note">
          Las importaciones las hace el equipo de Marketing. Como administrador podés ver el historial y revisar la evidencia.
        </p>
        <Link href="/marketing/importaciones" className="text-sm underline">Ver importaciones</Link>
      </div>
    );
  }

  const provenance = provenanceFromDraft(source, evidence);
  async function readFile() {
    setError(null);
    const problem = precheckFile(file);
    if (problem) return setError(FILE_PROBLEM_MESSAGES[problem]);
    if (!provenance.ok) return setError(provenance.message);
    try {
      const r = await validateImport.mutateAsync({ file: file as File, options: {} });
      setHeaders(r.headers);
      setSelection(mappingToSelection(r.suggestedMapping));
      setStep('MAPPING');
    } catch (e) {
      setError(captationErrorMessage(e));
    }
  }
  async function runPreview() {
    setError(null);
    const m = selectionToMapping(selection);
    if (!m.ok) return setError(m.message);
    if (!provenance.ok) return setError(provenance.message);
    try {
      const r = await validateImport.mutateAsync({ file: file as File, options: { mapping: m.mapping, provenance: provenance.provenance as never } });
      setPreview(r);
      setAck(false);
      setStep('PREVIEW');
    } catch (e) {
      setError(captationErrorMessage(e));
    }
  }
  async function runConfirm() {
    setError(null);
    const m = selectionToMapping(selection);
    if (!m.ok || !provenance.ok) return;
    try {
      // The same file is sent AGAIN with what the person saw: the server re-validates everything.
      setReport(await confirmImport.mutateAsync({ file: file as File, options: { mapping: m.mapping, provenance: provenance.provenance as never } }));
      setStep('DONE');
    } catch (e) {
      setError(captationErrorMessage(e));
    }
  }
  const gate = confirmGate(preview);
  const busy = validateImport.isPending || confirmImport.isPending;

  return (
    <div className="max-w-3xl space-y-4">
      <SectionTitle>Nueva importación</SectionTitle>
      <ol className="flex flex-wrap gap-2 text-xs" aria-label="Pasos">
        {STEPS.map(([id, label]) => (
          <li key={id} aria-current={id === step ? 'step' : undefined} className={`rounded-full border px-3 py-1 ${id === step ? 'border-accent text-text' : 'border-border text-text-muted'}`}>{label}</li>
        ))}
      </ol>
      <p className="rounded-lg border border-border bg-bg-muted/40 p-3 text-sm text-text-muted" role="note">
        Importar contactos <strong>no les da consentimiento</strong>. El archivo se procesa en memoria y no se guarda; el informe no incluye datos de las personas.
      </p>

      {step === 'FILE' ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <label className="block text-sm text-text">
              Archivo (.csv o .xlsx, sin macros)
              <input type="file" accept=".csv,.xlsx" className="mt-1 block w-full text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button type="button" className="text-sm underline" onClick={downloadTemplate}>Descargar plantilla vacía</button>
          </div>
          <ProvenanceStep source={source} onSource={setSource} evidence={evidence} onEvidence={setEvidence} />
          <Button onClick={readFile} disabled={busy}>{validateImport.isPending ? 'Leyendo…' : 'Leer archivo'}</Button>
        </div>
      ) : null}

      {step === 'MAPPING' ? (
        <div className="space-y-4">
          <MappingStep headers={headers} selection={selection} onChange={(f, v) => setSelection((s) => ({ ...s, [f]: v }))} />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep('FILE')}>Atrás</Button>
            <Button onClick={runPreview} disabled={busy}>{validateImport.isPending ? 'Calculando…' : 'Ver vista previa'}</Button>
          </div>
        </div>
      ) : null}

      {step === 'PREVIEW' && preview ? (
        <div className="space-y-4">
          <PreviewStep preview={preview} />
          {gate.needsAcknowledgement ? (
            <label className="flex items-start gap-2 text-sm text-text">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />
              <span>Entiendo que la importación quedará parcial: las filas con problemas no se incorporan.</span>
            </label>
          ) : null}
          {gate.reason ? <p className="text-sm text-text-muted">{gate.reason}</p> : null}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep('MAPPING')}>Atrás</Button>
            <Button onClick={runConfirm} disabled={busy || !gate.canConfirm || (gate.needsAcknowledgement && !ack)}>{confirmImport.isPending ? 'Importando…' : 'Confirmar importación'}</Button>
          </div>
        </div>
      ) : null}

      {step === 'DONE' && report ? (
        <div className="space-y-3" role="status">
          <p className="text-sm text-text">{importHeadline(report)}</p>
          <ImportCountsGrid counts={report.counts} />
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="underline" href={`/marketing/importaciones/${encodeURIComponent(report.id)}`}>Ver el informe</Link>
            <Link className="underline" href="/marketing/importaciones">Historial</Link>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-300" role="alert">{error}</p> : null}
    </div>
  );
}
