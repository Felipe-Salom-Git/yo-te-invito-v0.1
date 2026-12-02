import { BadRequestException, Injectable } from '@nestjs/common';
import { ADMIN_CAMPAIGN_CONTENT_TYPES, type AdminCampaignContentType, type CampaignBlock, type FrozenBlock, type MarketingPublicationType, type PublicationSnapshot } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { CampaignContentService } from '../admin-campaigns/campaign-content.service';
import { CampaignConfigService } from './campaign-config';
import { CampaignError } from './campaign-errors';

const TYPE_LABELS: Record<MarketingPublicationType, string> = {
  GASTRO_DISCOUNT: 'Descuento gastronómico',
  ACTIVITY_COUPON: 'Cupón de actividad',
  EVENT: 'Evento',
  EXCURSION: 'Excursión',
  GASTRO_LOCATION: 'Local gastronómico',
};

/** Tenant of the public site without a `?tenantId=` suffix (same rule as `apps/web/lib/home/contentRoutes.ts`). */
const DEFAULT_PUBLIC_TENANT_ID = 'tenant-demo';

const isLegacyType = (t: MarketingPublicationType): t is AdminCampaignContentType => (ADMIN_CAMPAIGN_CONTENT_TYPES as readonly string[]).includes(t);
const httpsOrNull = (v: unknown): string | null => (typeof v === 'string' && v.startsWith('https://') ? v : null);
const clip = (v: string | null | undefined, n: number): string | null => {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, n) : null;
};

export interface GastroLocationRow {
  id: string;
  displayName: string;
  summary: string | null;
  description: string | null;
  city: string | null;
  bannerUrl: string | null;
  logoUrl: string | null;
  galleryUrls: unknown;
}

/** Card of ONE establishment (`GastroProfile`, D-GAS-1). PURE: the URL is built here from the public route, never supplied by a client. */
export function gastroLocationSnapshot(row: GastroLocationRow, tenantId: string, webBaseUrl: string): PublicationSnapshot {
  const gallery = Array.isArray(row.galleryUrls) ? row.galleryUrls.find((u) => httpsOrNull(u)) : null;
  const path = `/gastronomicos/${encodeURIComponent(row.id)}`;
  return {
    contentType: 'GASTRO_LOCATION',
    contentId: row.id,
    typeLabel: TYPE_LABELS.GASTRO_LOCATION,
    title: (clip(row.displayName, 200) ?? 'Local gastronómico'),
    description: clip(row.summary ?? row.description, 300),
    imageUrl: httpsOrNull(row.bannerUrl) ?? httpsOrNull(gallery) ?? httpsOrNull(row.logoUrl),
    commercialInfo: clip(row.city, 200),
    url: `${webBaseUrl}${path}${tenantId === DEFAULT_PUBLIC_TENANT_ID ? '' : `?tenantId=${encodeURIComponent(tenantId)}`}`,
  };
}

/** Publicly visible establishment of the tenant (same rule as the gastro map, D-GAS-8): ACTIVE + public page + same tenant. */
const visibleLocationWhere = (tenantId: string) => ({ tenantId, status: 'ACTIVE' as const, publicEventId: { not: null } });
const LOCATION_SELECT = { id: true, displayName: true, summary: true, description: true, city: true, bannerUrl: true, logoUrl: true, galleryUrls: true } as const;

/**
 * M5-S3 / M5.1 (D-MKT-44, D-MKT-49) — Resolves PUBLICATION blocks against the platform content of the SAME tenant. Discounts, coupons,
 * events and excursions reuse the existing eligibility rules of `CampaignContentService` (public, approved/active, not expired, not
 * archived); establishments (`GASTRO_LOCATION`) are public `GastroProfile` rows. Private or pending content can never be promoted and
 * the link is built from the server's public route. The snapshot freezes the card at confirmation; availability is checked again
 * before sending. Resuelve bloques PUBLICATION con las reglas de contenido público; el enlace lo arma el servidor.
 */
@Injectable()
export class PublicationResolverService {
  constructor(
    private readonly content: CampaignContentService,
    private readonly prisma: PrismaService,
    private readonly cfg: CampaignConfigService,
  ) {}

  async snapshotOf(tenantId: string, contentType: MarketingPublicationType, contentId: string): Promise<PublicationSnapshot> {
    if (contentType === 'GASTRO_LOCATION') {
      const row = await this.prisma.gastroProfile.findFirst({ where: { id: contentId, ...visibleLocationWhere(tenantId) }, select: LOCATION_SELECT });
      if (!row) throw new CampaignError('PUBLICATION_UNAVAILABLE', { contentType });
      return gastroLocationSnapshot(row as GastroLocationRow, tenantId, this.cfg.get().webBaseUrl);
    }
    if (!isLegacyType(contentType)) throw new CampaignError('PUBLICATION_UNAVAILABLE', { contentType });
    try {
      const s = await this.content.resolveEligible(tenantId, contentType, contentId);
      return {
        contentType,
        contentId: s.contentId,
        typeLabel: TYPE_LABELS[contentType],
        title: s.title.slice(0, 200),
        description: null,
        // Only https images (the existing content already passed the upload policies).
        imageUrl: s.imageUrl && s.imageUrl.startsWith('https://') ? s.imageUrl : null,
        commercialInfo: s.benefit ? s.benefit.slice(0, 200) : null,
        url: s.canonicalUrl,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw new CampaignError('PUBLICATION_UNAVAILABLE', { contentType });
      throw error;
    }
  }

  /** Freezes every block: publications get their snapshot. Any unavailable publication aborts (nothing is promoted silently). */
  async freezeBlocks(tenantId: string, blocks: readonly CampaignBlock[]): Promise<FrozenBlock[]> {
    const out: FrozenBlock[] = [];
    for (const b of blocks) {
      if (b.type === 'publication') out.push({ ...b, snapshot: await this.snapshotOf(tenantId, b.contentType, b.contentId) });
      else out.push(b);
    }
    return out;
  }

  /** Availability of every publication of a draft (for the confirmation summary): never throws. */
  async availability(tenantId: string, blocks: readonly CampaignBlock[]): Promise<Array<{ title: string; typeLabel: string; available: boolean }>> {
    const out: Array<{ title: string; typeLabel: string; available: boolean }> = [];
    for (const b of blocks) {
      if (b.type !== 'publication') continue;
      try {
        const s = await this.snapshotOf(tenantId, b.contentType, b.contentId);
        out.push({ title: s.title, typeLabel: s.typeLabel, available: true });
      } catch {
        out.push({ title: 'Publicación no disponible', typeLabel: TYPE_LABELS[b.contentType], available: false });
      }
    }
    return out;
  }

  /** Before sending: every frozen publication must still be available. Returns the content types that are not. */
  async unavailableAfterFreeze(tenantId: string, frozen: readonly FrozenBlock[]): Promise<string[]> {
    const bad: string[] = [];
    for (const b of frozen) {
      if (b.type !== 'publication') continue;
      try {
        await this.snapshotOf(tenantId, b.contentType, b.contentId);
      } catch {
        bad.push(b.contentType);
      }
    }
    return bad;
  }

  /**
   * For the PREVIEW only: like `freezeBlocks`, but an unavailable publication becomes a visible placeholder card (and a warning)
   * instead of aborting. The placeholder is never sent: confirming still requires every publication to be available.
   */
  async previewBlocks(tenantId: string, blocks: readonly CampaignBlock[]): Promise<{ blocks: FrozenBlock[]; warnings: string[] }> {
    const warnings: string[] = [];
    const out: FrozenBlock[] = [];
    for (const b of blocks) {
      if (b.type !== 'publication') {
        out.push(b);
        continue;
      }
      try {
        out.push({ ...b, snapshot: await this.snapshotOf(tenantId, b.contentType, b.contentId) });
      } catch {
        warnings.push(`PUBLICATION_UNAVAILABLE:${b.contentType}`);
        out.push({
          ...b,
          snapshot: { contentType: b.contentType, contentId: b.contentId, typeLabel: TYPE_LABELS[b.contentType], title: 'Publicación no disponible', description: null, imageUrl: null, commercialInfo: null, url: this.cfg.get().webBaseUrl },
        });
      }
    }
    return { blocks: out, warnings };
  }

  /** Search for the editor's selector (public, tenant-scoped, ≤ 20 rows). Reuses the existing picker; establishments are listed here. */
  async search(tenantId: string, contentType: MarketingPublicationType, q?: string): Promise<Array<{ id: string; title: string; benefit: string | null }>> {
    if (contentType === 'GASTRO_LOCATION') {
      const term = q?.trim();
      const rows = await this.prisma.gastroProfile.findMany({
        where: {
          ...visibleLocationWhere(tenantId),
          ...(term ? { OR: [{ displayName: { contains: term, mode: 'insensitive' as const } }, { city: { contains: term, mode: 'insensitive' as const } }] } : {}),
        },
        select: { id: true, displayName: true, city: true },
        orderBy: { displayName: 'asc' },
        take: 20,
      });
      return rows.map((r) => ({ id: r.id, title: r.displayName, benefit: r.city ?? null }));
    }
    if (!isLegacyType(contentType)) return [];
    return this.content.listPicker(tenantId, contentType, q);
  }
}
