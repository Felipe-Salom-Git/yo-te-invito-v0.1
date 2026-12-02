import { createHash } from 'node:crypto';
import { canonicalJson, type CampaignBlock } from '@yo-te-invito/shared';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { CampaignRuntimeConfig } from './campaign-config';
import { CampaignError } from './campaign-errors';

/**
 * M5-S3 (D-MKT-39) — Access and content policy of Marketing campaigns, as pure functions called by the SERVICES (not only by the
 * controllers), so a direct call can never skip them. Políticas de acceso y de contenido, aplicadas en los servicios.
 */

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
export const contentHashOf = (value: unknown): string => sha256(canonicalJson(value));

export const displayName = (ctx: Pick<MarketingContext, 'firstName' | 'lastName'>): string => `${ctx.firstName} ${ctx.lastName}`.trim().slice(0, 120) || 'Marketing';

/**
 * Only MARKETING staff accounts write campaigns, templates and drafts. ADMIN supervises (read, stop, senders) and has NO tool of
 * its own to create, edit, schedule or send campaigns — even through a direct call to a write endpoint (D-MKT-39).
 */
export function assertMarketingWriter(ctx: MarketingContext): void {
  if (ctx.role !== 'MARKETING') throw new CampaignError('FORBIDDEN_ROLE');
}

export function assertAdmin(ctx: MarketingContext): void {
  if (ctx.role !== 'ADMIN') throw new CampaignError('FORBIDDEN_ROLE');
}

/** A writer modifies only what they created. The creator is the snapshot id kept on the row. */
export function assertOwner(ctx: MarketingContext, row: { createdByUserId: string | null }): void {
  if (!row.createdByUserId || row.createdByUserId !== ctx.userId) throw new CampaignError('FORBIDDEN_OWNER');
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const hostAllowed = (url: string, allowed: readonly string[]): boolean => {
  const host = hostOf(url);
  return host !== null && allowed.includes(host);
};

/** Buttons and images may only point at the hosts the server authorises (platform, public bucket and configured extras). */
export function assertAllowedUrls(blocks: readonly CampaignBlock[], config: Pick<CampaignRuntimeConfig, 'allowedLinkHosts' | 'allowedImageHosts'>): void {
  blocks.forEach((b, index) => {
    if (b.type === 'button' && !hostAllowed(b.url, config.allowedLinkHosts)) throw new CampaignError('INVALID_LINK', { block: index });
    if (b.type === 'image' && !hostAllowed(b.url, config.allowedImageHosts)) throw new CampaignError('INVALID_IMAGE', { block: index });
  });
}

/** The sender address must be in the server list (configuration), never an arbitrary value (D-MKT-47). */
export function isAllowedSenderAddress(address: string, config: Pick<CampaignRuntimeConfig, 'allowedSenderAddresses'>): boolean {
  return config.allowedSenderAddresses.includes(address.trim().toLowerCase());
}

export function assertSubjectHasNoVariables(subject: string): void {
  if (subject.includes('{{') || subject.includes('}}')) throw new CampaignError('INVALID_CONTENT', { field: 'subject' });
}

/** First name for the `{{firstName}}` variable: first token of the contact's full name. */
export function firstNameOf(fullName: string | null | undefined): string | null {
  const token = (fullName ?? '').trim().split(/\s+/)[0];
  return token ? token.slice(0, 60) : null;
}
