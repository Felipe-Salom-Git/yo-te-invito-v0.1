'use client';

import type { ImportField, ImportPreviewView } from '@yo-te-invito/shared';
import { Input, Select } from '@/components';
import {
  COUNT_ROWS,
  DECLARABLE_SOURCE_OPTIONS,
  EVIDENCE_KIND_OPTIONS,
  FIELD_LABELS,
  IMPORT_BASIS_OPTIONS,
  ISSUE_LABELS,
  type EvidenceDraft,
} from '@/lib/marketing/captation';

/** Step 1 (declared provenance). The declaration of an employee is NOT consent; evidence is a structured reference reviewed by an ADMIN. */
export function ProvenanceStep(props: { source: string; onSource: (v: string) => void; evidence: EvidenceDraft; onEvidence: (e: EvidenceDraft) => void }) {
  const { source, evidence } = props;
  return (
    <div className="space-y-3">
      <Select label="Fuente de los contactos" value={source} onChange={(e) => props.onSource(e.target.value)} options={[{ value: '', label: 'Elegí una fuente' }, ...DECLARABLE_SOURCE_OPTIONS]} required />
      <Select
        label="Base para comunicarnos"
        value={evidence.basis}
        onChange={(e) => props.onEvidence({ ...evidence, basis: e.target.value as EvidenceDraft['basis'] })}
        options={IMPORT_BASIS_OPTIONS}
      />
      {evidence.basis === 'PRIOR_REQUEST_EVIDENCED' ? (
        <fieldset className="space-y-3 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-medium text-text-muted">Evidencia (referencia estructurada)</legend>
          <p className="text-xs text-text-muted">
            Tu declaración no alcanza: un administrador revisa la evidencia antes de que se pueda pedir la confirmación. No adjuntes documentos ni datos personales: solo un código que permita encontrarla.
          </p>
          <Select label="Tipo de evidencia" value={evidence.kind} onChange={(e) => props.onEvidence({ ...evidence, kind: e.target.value })} options={[{ value: '', label: 'Elegí un tipo' }, ...EVIDENCE_KIND_OPTIONS]} />
          <Input label="Referencia (código)" value={evidence.reference} onChange={(e) => props.onEvidence({ ...evidence, reference: e.target.value })} maxLength={64} />
          <Input label="Fecha de la evidencia" type="date" value={evidence.date} onChange={(e) => props.onEvidence({ ...evidence, date: e.target.value })} />
        </fieldset>
      ) : (
        <p className="text-xs text-text-muted">Los contactos se guardan pero no se les puede pedir confirmación ni escribir hasta que sus titulares se suscriban por su cuenta.</p>
      )}
    </div>
  );
}

const MAPPABLE: ImportField[] = ['email', 'firstName', 'lastName', 'fullName', 'phone', 'city'];

/** Step 2: the person chooses which column feeds which field (the server only SUGGESTED it). */
export function MappingStep(props: { headers: string[]; selection: Partial<Record<ImportField, string>>; onChange: (field: ImportField, value: string) => void }) {
  const options = [{ value: '', label: 'No usar' }, ...props.headers.map((h, i) => ({ value: String(i), label: h }))];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {MAPPABLE.map((field) => (
        <Select key={field} label={`${FIELD_LABELS[field]}${field === 'email' ? ' (obligatorio)' : ''}`} value={props.selection[field] ?? ''} onChange={(e) => props.onChange(field, e.target.value)} options={options} />
      ))}
      <p className="text-xs text-text-muted sm:col-span-2">Usá «Nombre completo» o «Nombre» y «Apellido», no ambos. No hay columna de fecha de nacimiento: la declara el titular al confirmar.</p>
    </div>
  );
}

/** Step 3: the result of the dry run. Nothing has been written yet. */
export function PreviewStep({ preview }: { preview: ImportPreviewView }) {
  const counts = preview.counts;
  if (!counts) return null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-text-muted">Vista previa: <strong>todavía no se guardó nada</strong>. {counts.totalRows} fila(s) con datos.</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {COUNT_ROWS.map((r) => (
          <div key={r.key} className={`rounded-lg border p-3 ${r.problem && counts[r.key] > 0 ? 'border-amber-400/60' : 'border-border'}`}>
            <dt className="text-xs text-text-muted">{r.label}</dt>
            <dd className="text-lg font-semibold text-text">{counts[r.key]}</dd>
          </div>
        ))}
      </dl>
      {preview.clean ? (
        <p className="text-sm text-text" role="status">No se detectaron problemas.</p>
      ) : (
        <div className="space-y-1" role="status">
          <p className="text-sm text-text">Hay filas que no se incorporarían. Si seguís, la importación quedará <strong>parcial</strong>.</p>
          <ul className="max-h-56 space-y-1 overflow-auto text-sm text-text-muted">
            {preview.issues.slice(0, 100).map((i, n) => (
              <li key={`${i.row}-${n}`}>Fila {i.row}{i.field ? ` · ${FIELD_LABELS[i.field]}` : ''}: {ISSUE_LABELS[i.code]}</li>
            ))}
          </ul>
          {preview.issues.length > 100 || preview.issuesTruncated ? <p className="text-xs text-text-muted">Se muestran las primeras 100 incidencias.</p> : null}
        </div>
      )}
      <p className="text-xs text-text-muted">El informe lleva números de fila y códigos, nunca los datos de las personas.</p>
    </div>
  );
}
