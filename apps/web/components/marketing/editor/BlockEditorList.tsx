'use client';

import { useState } from 'react';
import type { MarketingPublicationType } from '@yo-te-invito/shared';
import { Button } from '@/components';
import {
  BLOCK_TYPE_LABELS,
  SIMPLE_BLOCK_TYPES,
  blockSummary,
  canAddBlock,
  canAddPublication,
  insertAt,
  moveAnnouncement,
  moveBlock,
  newBlock,
  plain,
  publicationBlock,
  removeAt,
  replaceAt,
  nextBlockKey,
  validateBlocks,
  type KeyedBlock,
} from '@/lib/marketing/blockEditor';
import { BlockFields } from './BlockFields';
import { PublicationPicker } from './PublicationPicker';

/** Locked block: the institutional header/footer and the unsubscribe link are fixed by the server and cannot be removed. */
function FixedBlock({ title, text }: { title: string; text: string }) {
  return (
    <li className="rounded-lg border border-dashed border-border bg-bg-muted/20 p-3 text-sm text-text-muted">
      <span className="font-medium text-text">{title}</span> · {text} <span className="text-xs">(fijo; no se puede quitar)</span>
    </li>
  );
}

/**
 * Block list of the editor. Reordering uses explicit «Subir» / «Bajar» buttons (keyboard and screen-reader friendly; no
 * drag-and-drop, no new dependency); every move is announced in a polite live region. Validation is the shared Zod contract.
 */
export function BlockEditorList({ items, onChange, readOnly = false }: { items: KeyedBlock[]; onChange: (next: KeyedBlock[]) => void; readOnly?: boolean }) {
  const [announce, setAnnounce] = useState('');
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const blocks = plain(items);
  const issues = validateBlocks(blocks);
  const full = !canAddBlock(items.length);

  const move = (index: number, dir: -1 | 1) => {
    const to = Math.max(0, Math.min(items.length - 1, index + dir));
    onChange(moveBlock(items, index, dir));
    setAnnounce(moveAnnouncement(BLOCK_TYPE_LABELS[items[index].block.type], index, to, items.length));
  };

  return (
    <section className="space-y-3" aria-label="Bloques del email">
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      <ol className="space-y-3">
        <FixedBlock title="Encabezado institucional" text="Yo Te Invito" />
        {items.map((it, i) => {
          const b = it.block;
          const label = `${BLOCK_TYPE_LABELS[b.type]} ${i + 1} de ${items.length}`;
          return (
            <li key={it.key} className="space-y-3 rounded-xl border border-border bg-bg-muted/30 p-4" aria-label={label}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-text">{i + 1}. {BLOCK_TYPE_LABELS[b.type]} <span className="font-normal text-text-muted">— {blockSummary(b)}</span></h3>
                {!readOnly ? (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Acciones del bloque ${label}`}>
                    <Button size="sm" variant="outline" disabled={i === 0} aria-label={`Subir ${label}`} onClick={() => move(i, -1)}>Subir</Button>
                    <Button size="sm" variant="outline" disabled={i === items.length - 1} aria-label={`Bajar ${label}`} onClick={() => move(i, 1)}>Bajar</Button>
                    {removing === it.key ? (
                      <>
                        <Button size="sm" aria-label={`Confirmar eliminación de ${label}`} onClick={() => { onChange(removeAt(items, i)); setRemoving(null); setAnnounce(`${BLOCK_TYPE_LABELS[b.type]} eliminado.`); }}>Confirmar</Button>
                        <Button size="sm" variant="outline" onClick={() => setRemoving(null)}>No</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="outline" aria-label={`Eliminar ${label}`} onClick={() => setRemoving(it.key)}>Eliminar</Button>
                    )}
                  </div>
                ) : null}
              </div>
              {readOnly ? <p className="text-sm text-text-muted">{blockSummary(b)}</p> : <BlockFields block={b} idPrefix={`blk-${it.key}`} issues={issues.byBlock[i] ?? []} onChange={(nb) => onChange(replaceAt(items, i, { key: it.key, block: nb }))} />}
            </li>
          );
        })}
        <FixedBlock title="Pie institucional y enlace de baja" text="Obligatorio en todos los emails comerciales" />
      </ol>
      {items.length === 0 ? <p className="text-sm text-text-muted">Todavía no hay bloques. Agregá el primero con los botones de abajo.</p> : null}
      {issues.general.map((m) => <p key={m} className="text-sm text-red-300" role="alert">{m}</p>)}

      {!readOnly ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Agregar bloque">
            {SIMPLE_BLOCK_TYPES.map((t) => (
              <Button key={t} size="sm" variant="outline" disabled={full} onClick={() => { onChange(insertAt(items, { key: nextBlockKey(), block: newBlock(t) })); setAnnounce(`${BLOCK_TYPE_LABELS[t]} agregado al final.`); }}>
                + {BLOCK_TYPE_LABELS[t]}
              </Button>
            ))}
            <Button size="sm" variant="outline" disabled={!canAddPublication(blocks)} onClick={() => setPicking((v) => !v)} aria-expanded={picking}>+ Publicación</Button>
          </div>
          {full ? <p className="text-xs text-text-muted">Llegaste al máximo de bloques por email.</p> : null}
          {picking ? (
            <PublicationPicker
              disabledReason={!canAddPublication(blocks) ? 'Llegaste al máximo de publicaciones por email.' : undefined}
              onClose={() => setPicking(false)}
              onPick={(type: MarketingPublicationType, id: string) => {
                onChange(insertAt(items, { key: nextBlockKey(), block: publicationBlock(type, id) }));
                setAnnounce('Publicación agregada al final.');
              }}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
