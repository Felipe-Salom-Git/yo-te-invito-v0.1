import { z } from 'zod';
import { ADMIN_CAMPAIGN_CONTENT_TYPES } from '../schemas/admin-campaigns';

/**
 * M5-S3 (D-MKT-44) — Block model of Marketing e-mails. Plain data validated with Zod; the server renders it (no free HTML, no
 * scripts, no tracking). Variables come from a CLOSED list. Modelo de bloques de los emails de Marketing (datos puros).
 */
export const CAMPAIGN_SCHEMA_VERSION = 1;
/**
 * Types of content a PUBLICATION block can promote (D-MKT-49). Marketing's OWN list: the legacy engine's list/enum
 * (`ADMIN_CAMPAIGN_CONTENT_TYPES`) is untouched. `GASTRO_LOCATION` = one `GastroProfile` (an establishment, D-GAS-1).
 * Tipos promocionables por Marketing (lista propia; el enum heredado no cambia).
 */
export const MARKETING_PUBLICATION_TYPES = [...ADMIN_CAMPAIGN_CONTENT_TYPES, 'GASTRO_LOCATION'] as const;
export type MarketingPublicationType = (typeof MARKETING_PUBLICATION_TYPES)[number];
export const CAMPAIGN_MAX_BLOCKS = 30;
export const CAMPAIGN_MAX_PUBLICATIONS = 10;
/** Closed list of merge variables. `firstName` falls back to a neutral greeting when the contact has no first name. */
export const CAMPAIGN_VARIABLES = ['firstName'] as const;
export type CampaignVariable = (typeof CAMPAIGN_VARIABLES)[number];

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const VARIABLE_TOKEN = /\{\{\s*([A-Za-z0-9_]*)\s*\}\}/g;

/** Returns the variables used in a text (lower/upper case sensitive) — useful for the editor and for validation. */
export function variablesIn(text: string): string[] {
  return [...text.matchAll(VARIABLE_TOKEN)].map((m) => m[1]);
}

/** A text is valid when it has no control characters, only whitelisted variables and no stray braces. */
export function isValidTemplateText(text: string): boolean {
  if (CONTROL_CHARS.test(text)) return false;
  if (!variablesIn(text).every((v) => (CAMPAIGN_VARIABLES as readonly string[]).includes(v))) return false;
  const rest = text.replace(VARIABLE_TOKEN, '');
  return !rest.includes('{{') && !rest.includes('}}');
}

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(isValidTemplateText, 'Texto con caracteres de control o variables no permitidas (solo {{firstName}})');

/** https URL without credentials or whitespace. The ALLOWED HOSTS are enforced by the server (configuration), not here. */
export const httpsUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (/\s/.test(v)) return false;
    try {
      const u = new URL(v);
      return u.protocol === 'https:' && !u.username && !u.password && u.hostname.length > 0;
    } catch {
      return false;
    }
  }, 'Debe ser una URL https válida sin credenciales');

export const headingBlockSchema = z.object({ type: z.literal('heading'), text: plainText(120) }).strict();
export const paragraphBlockSchema = z.object({ type: z.literal('paragraph'), text: plainText(2000) }).strict();
export const imageBlockSchema = z.object({ type: z.literal('image'), url: httpsUrlSchema, alt: plainText(120) }).strict();
export const buttonBlockSchema = z.object({ type: z.literal('button'), label: plainText(40), url: httpsUrlSchema }).strict();
export const dividerBlockSchema = z.object({ type: z.literal('divider') }).strict();
/** Promotes EXISTING platform content. The target URL is NEVER supplied by the client: the server builds it from the public route. */
export const publicationBlockSchema = z
  .object({ type: z.literal('publication'), contentType: z.enum(MARKETING_PUBLICATION_TYPES), contentId: z.string().trim().min(1).max(64) })
  .strict();

export const campaignBlockSchema = z.discriminatedUnion('type', [
  headingBlockSchema,
  paragraphBlockSchema,
  imageBlockSchema,
  buttonBlockSchema,
  dividerBlockSchema,
  publicationBlockSchema,
]);
export type CampaignBlock = z.infer<typeof campaignBlockSchema>;
export type PublicationBlock = z.infer<typeof publicationBlockSchema>;

const publicationsOk = (blocks: CampaignBlock[]) => blocks.filter((b) => b.type === 'publication').length <= CAMPAIGN_MAX_PUBLICATIONS;

/** Draft: may be empty/incomplete while it is being edited. */
export const campaignDraftBlocksSchema = z
  .array(campaignBlockSchema)
  .max(CAMPAIGN_MAX_BLOCKS)
  .refine(publicationsOk, `Máximo ${CAMPAIGN_MAX_PUBLICATIONS} publicaciones por email`);

/** To confirm / to save a template: at least one block with content. */
export const campaignSendableBlocksSchema = z
  .array(campaignBlockSchema)
  .min(1, 'El email necesita al menos un bloque')
  .max(CAMPAIGN_MAX_BLOCKS)
  .refine(publicationsOk, `Máximo ${CAMPAIGN_MAX_PUBLICATIONS} publicaciones por email`)
  .refine((blocks) => blocks.some((b) => b.type !== 'divider'), 'El email necesita contenido, no solo separadores');

/** Frozen card of a PUBLICATION block (what the recipient sees), captured at confirmation. */
export const publicationSnapshotSchema = z.object({
  contentType: z.enum(MARKETING_PUBLICATION_TYPES),
  contentId: z.string(),
  typeLabel: z.string().max(60),
  title: z.string().max(200),
  description: z.string().max(300).nullable(),
  imageUrl: z.string().nullable(),
  commercialInfo: z.string().max(200).nullable(),
  url: z.string(),
});
export type PublicationSnapshot = z.infer<typeof publicationSnapshotSchema>;

/** Block of the FROZEN content: a publication carries its snapshot. */
export type FrozenBlock = Exclude<CampaignBlock, PublicationBlock> | (PublicationBlock & { snapshot: PublicationSnapshot });

export interface FrozenContent {
  schemaVersion: number;
  subject: string;
  preheader: string | null;
  blocks: FrozenBlock[];
}

/** Deterministic JSON (sorted keys) used to hash content and filters: same data => same text, whatever the key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}
