/**
 * M5.1-S3 — Pure logic of the visual block editor (no React, no HTTP). Lógica pura del editor de bloques.
 *
 * The block contract is the SHARED Zod schema (`campaignBlockSchema`): the editor never defines its own rules, and the server remains
 * the authority (allowed hosts, publications, content integrity). There is no free HTML, no script and no arbitrary variable: the
 * only variable is `{{firstName}}`. Reordering is done with explicit «Subir»/«Bajar» moves (keyboard and screen-reader friendly).
 */
import {
  CAMPAIGN_MAX_BLOCKS,
  CAMPAIGN_MAX_PUBLICATIONS,
  CAMPAIGN_VARIABLES,
  campaignBlockSchema,
  isValidTemplateText,
  type CampaignAudience,
  type CampaignBlock,
  type ContactFilters,
  type MarketingCampaignObjective,
  type MarketingPublicationType,
  type UpdateCampaignBody,
} from '@yo-te-invito/shared';

export type BlockType = CampaignBlock['type'];

export const BLOCK_TYPE_LABELS: Record<BlockType, string> = {
  heading: 'Título',
  paragraph: 'Párrafo',
  image: 'Imagen',
  button: 'Botón',
  divider: 'Separador',
  publication: 'Publicación',
};

/** Types that can be added with one click. PUBLICATION needs a selection (it references existing content), so it has its own picker. */
export const SIMPLE_BLOCK_TYPES: Exclude<BlockType, 'publication'>[] = ['heading', 'paragraph', 'image', 'button', 'divider'];

export const PUBLICATION_TYPE_LABELS: Record<MarketingPublicationType, string> = {
  GASTRO_LOCATION: 'Locales gastronómicos',
  GASTRO_DISCOUNT: 'Descuentos gastronómicos',
  ACTIVITY_COUPON: 'Cupones de actividades',
  EVENT: 'Eventos',
  EXCURSION: 'Excursiones',
};

/** A block with a client-side key (React identity). The key is never sent to the server. */
export interface KeyedBlock {
  key: string;
  block: CampaignBlock;
}

let counter = 0;
export const nextBlockKey = (): string => `blk-${Date.now().toString(36)}-${++counter}`;

export const keyed = (blocks: readonly CampaignBlock[], gen: () => string = nextBlockKey): KeyedBlock[] => blocks.map((block) => ({ key: gen(), block }));
export const plain = (items: readonly KeyedBlock[]): CampaignBlock[] => items.map((i) => i.block);

/** Defaults are INCOMPLETE on purpose where the content must come from the person (an image URL, a link): validation flags it. */
export function newBlock(type: Exclude<BlockType, 'publication'>): CampaignBlock {
  switch (type) {
    case 'heading':
      return { type: 'heading', text: 'Título' };
    case 'paragraph':
      return { type: 'paragraph', text: 'Escribí tu mensaje acá.' };
    case 'image':
      return { type: 'image', url: 'https://', alt: '' };
    case 'button':
      return { type: 'button', label: 'Ver más', url: 'https://' };
    case 'divider':
      return { type: 'divider' };
  }
}

export const publicationBlock = (contentType: MarketingPublicationType, contentId: string): CampaignBlock => ({ type: 'publication', contentType, contentId });

export function insertAt<T>(list: readonly T[], item: T, index?: number): T[] {
  const at = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** Moves one position up (-1) or down (+1). Out of range is a no-op (the same array contents). */
export function moveBlock<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const to = index + direction;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return [...list];
  const copy = [...list];
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

export const removeAt = <T>(list: readonly T[], index: number): T[] => list.filter((_, i) => i !== index);
export const replaceAt = <T>(list: readonly T[], index: number, item: T): T[] => list.map((x, i) => (i === index ? item : x));
export const canAddBlock = (count: number): boolean => count < CAMPAIGN_MAX_BLOCKS;
export const countPublications = (blocks: readonly CampaignBlock[]): number => blocks.filter((b) => b.type === 'publication').length;
export const canAddPublication = (blocks: readonly CampaignBlock[]): boolean => blocks.length < CAMPAIGN_MAX_BLOCKS && countPublications(blocks) < CAMPAIGN_MAX_PUBLICATIONS;

/** Announcement for screen readers after a move. */
export function moveAnnouncement(label: string, from: number, to: number, total: number): string {
  return from === to ? `${label} ya está en esa posición.` : `${label} movido a la posición ${to + 1} de ${total}.`;
}

export function blockSummary(b: CampaignBlock): string {
  switch (b.type) {
    case 'heading':
    case 'paragraph':
      return b.text.replace(/\s+/g, ' ').trim().slice(0, 60) || '(vacío)';
    case 'image':
      return b.alt.trim() || b.url;
    case 'button':
      return b.label.trim() || '(sin texto)';
    case 'divider':
      return 'Línea divisoria';
    case 'publication':
      return `${PUBLICATION_TYPE_LABELS[b.contentType]} · ${b.contentId}`;
  }
}

// ---------------------------------------------------------------- validation (same Zod contract as the server)
export interface BlockIssues {
  /** Per block (by index): human messages. */
  byBlock: Record<number, string[]>;
  /** Whole-email messages. */
  general: string[];
}

const FIELD_LABELS: Record<string, string> = { text: 'El texto', url: 'El enlace', alt: 'El texto alternativo', label: 'El texto del botón', contentId: 'La publicación' };

export function validateBlocks(blocks: readonly CampaignBlock[], opts: { forSend?: boolean } = {}): BlockIssues {
  const out: BlockIssues = { byBlock: {}, general: [] };
  blocks.forEach((b, i) => {
    const r = campaignBlockSchema.safeParse(b);
    if (r.success) return;
    const msgs = new Set<string>();
    for (const issue of r.error.issues) {
      const field = String(issue.path[0] ?? '');
      const name = FIELD_LABELS[field] ?? 'El bloque';
      if (field === 'alt' || field === 'text' || field === 'label') {
        const v = (b as unknown as Record<string, string>)[field] ?? '';
        if (v.trim() === '') msgs.add(`${name} no puede estar vacío.`);
        else if (!isValidTemplateText(v)) msgs.add(`${name} solo admite la variable {{${CAMPAIGN_VARIABLES[0]}}}.`);
        else msgs.add(`${name} es demasiado largo o inválido.`);
      } else if (field === 'url') msgs.add(`${name} tiene que ser una dirección https:// válida.`);
      else msgs.add(`${name} no es válido.`);
    }
    out.byBlock[i] = [...msgs];
  });
  if (blocks.length > CAMPAIGN_MAX_BLOCKS) out.general.push(`Máximo ${CAMPAIGN_MAX_BLOCKS} bloques por email.`);
  if (countPublications(blocks) > CAMPAIGN_MAX_PUBLICATIONS) out.general.push(`Máximo ${CAMPAIGN_MAX_PUBLICATIONS} publicaciones por email.`);
  if (opts.forSend) {
    if (blocks.length === 0) out.general.push('El email necesita al menos un bloque.');
    else if (!blocks.some((b) => b.type !== 'divider')) out.general.push('El email necesita contenido, no solo separadores.');
  }
  return out;
}

export const hasIssues = (v: BlockIssues): boolean => v.general.length > 0 || Object.keys(v.byBlock).length > 0;

// ---------------------------------------------------------------- draft state, dirty tracking and save body
export interface EditorDraft {
  name: string;
  subject: string;
  preheader: string;
  senderId: string | null;
  blocks: CampaignBlock[];
  audience: CampaignAudience | null;
  timezone: string;
  /** M5.3: classification only (a change never invalidates a confirmation, D-MKT-63). `null` = unclassified. */
  objective: MarketingCampaignObjective | null;
}

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
export const isDirty = (saved: EditorDraft, current: EditorDraft): boolean => stable(saved) !== stable(current);

/** Keys that invalidate a confirmation (D-MKT-40): the same list as the server. A rename does not. */
const INVALIDATING: Array<keyof EditorDraft> = ['subject', 'preheader', 'senderId', 'blocks', 'audience', 'timezone'];
export const invalidatesConfirmation = (saved: EditorDraft, current: EditorDraft): boolean => INVALIDATING.some((k) => stable(saved[k]) !== stable(current[k]));

/** Only the changed fields (a strict PATCH). Empty = nothing to save. */
export function saveBody(saved: EditorDraft, current: EditorDraft): UpdateCampaignBody {
  const body: Record<string, unknown> = {};
  if (saved.name !== current.name) body.name = current.name.trim();
  if (saved.subject !== current.subject) body.subject = current.subject.trim();
  if (saved.preheader !== current.preheader) body.preheader = current.preheader.trim() === '' ? null : current.preheader.trim();
  if (saved.senderId !== current.senderId) body.senderId = current.senderId;
  if (stable(saved.blocks) !== stable(current.blocks)) body.blocks = current.blocks;
  if (stable(saved.audience) !== stable(current.audience)) body.audience = current.audience;
  if (saved.timezone !== current.timezone) body.timezone = current.timezone;
  if (saved.objective !== current.objective) body.objective = current.objective;
  return body as UpdateCampaignBody;
}

/** Client-side check before saving: only what blocks a save (a draft may be incomplete; the server enforces the rest). */
export function draftSaveProblems(d: EditorDraft): string[] {
  const out: string[] = [];
  if (d.name.trim() === '') out.push('El nombre interno no puede estar vacío.');
  if (d.name.trim().length > 120) out.push('El nombre interno es demasiado largo (máximo 120).');
  if (d.subject.length > 200) out.push('El asunto es demasiado largo (máximo 200).');
  if (/[\u0000-\u001F\u007F]/.test(d.subject)) out.push('El asunto no admite saltos de línea.');
  if (/\{\{/.test(d.subject)) out.push('El asunto no admite variables.');
  const issues = validateBlocks(d.blocks);
  if (hasIssues(issues)) out.push('Hay bloques con errores: corregilos para guardar.');
  return out;
}

// ---------------------------------------------------------------- audience helpers
/** Direct identifiers can never be a campaign audience criterion (no way around the CRM): they are dropped, and the caller is told. */
export function sanitizeAudienceFilters(f: ContactFilters): { filters: ContactFilters; removed: string[] } {
  const { email, phone, ...rest } = f;
  const removed: string[] = [];
  if (email !== undefined) removed.push('email');
  if (phone !== undefined) removed.push('teléfono');
  return { filters: rest, removed };
}

/**
 * M5.3 (D-MKT-75) — Shortcuts of the audience editor. They only FILL the filters (which stay editable); the commercial objective
 * never selects them and no shortcut skips the consent check: every one asks for e-mail eligibility, which the server re-verifies.
 */
export const AUDIENCE_PRESETS: { id: 'EXTERNAL' | 'REGISTERED' | 'MIXED'; label: string; help: string; filters: ContactFilters }[] = [
  { id: 'EXTERNAL', label: 'Contactos externos elegibles', help: 'Personas sin cuenta que confirmaron o consintieron recibir correos.', filters: { population: 'EXTERNAL', eligibleEmail: true } },
  { id: 'REGISTERED', label: 'Usuarios registrados elegibles', help: 'Usuarios con cuenta y consentimiento vigente.', filters: { population: 'REGISTERED', eligibleEmail: true } },
  { id: 'MIXED', label: 'Audiencia mixta elegible', help: 'Usuarios registrados y contactos externos con consentimiento vigente.', filters: { eligibleEmail: true } },
];

/** What kind of people the filters describe (a label only; the server decides who is eligible). */
export function audienceKindOf(f: ContactFilters): 'EXTERNAL' | 'REGISTERED' | 'MIXED' {
  if (f.population === 'EXTERNAL' || f.account === 'NO_ACCOUNT') return 'EXTERNAL';
  if (f.population === 'REGISTERED' || f.population === 'CONVERTED' || f.account === 'REGISTERED') return 'REGISTERED';
  return 'MIXED';
}
export const AUDIENCE_KIND_LABELS = { EXTERNAL: 'Solo contactos externos', REGISTERED: 'Solo usuarios registrados', MIXED: 'Audiencia mixta (usuarios y contactos externos)' } as const;

export const audienceIsEmpty = (a: CampaignAudience | null): boolean => !a || (a.kind === 'FILTERS' && Object.values(a.filters).every((v) => v === undefined));

/** An audience that is not usable yet (no segment picked, no filter applied) is «not chosen»: it is never sent to the server. */
export function normalizeAudience(a: CampaignAudience | null): CampaignAudience | null {
  if (!a) return null;
  if (a.kind === 'SEGMENT') return a.segmentId ? a : null;
  return Object.values(a.filters).every((v) => v === undefined) ? null : a;
}
