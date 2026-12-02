import { BadRequestException, Injectable } from '@nestjs/common';
import type { AdminCampaignContentType, CampaignBlock, FrozenBlock, PublicationSnapshot } from '@yo-te-invito/shared';
import { CampaignContentService } from '../admin-campaigns/campaign-content.service';
import { CampaignError } from './campaign-errors';

const TYPE_LABELS: Record<AdminCampaignContentType, string> = {
  GASTRO_DISCOUNT: 'Descuento gastronómico',
  ACTIVITY_COUPON: 'Cupón de actividad',
  EVENT: 'Evento',
  EXCURSION: 'Excursión',
};

/**
 * M5-S3 (D-MKT-44) — Resolves PUBLICATION blocks against the platform content of the SAME tenant. It reuses the existing
 * eligibility rules of `CampaignContentService` (public, approved/active, not expired, not archived), so private or pending
 * content can never be promoted, and builds the link from the server's public route (never from the client). The snapshot freezes
 * the card at confirmation; availability is checked again before sending.
 * Resuelve bloques PUBLICATION con las reglas de contenido público existentes; el enlace lo arma el servidor.
 */
@Injectable()
export class PublicationResolverService {
  constructor(private readonly content: CampaignContentService) {}

  async snapshotOf(tenantId: string, contentType: AdminCampaignContentType, contentId: string): Promise<PublicationSnapshot> {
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

  /** Search for the editor's selector (public, tenant-scoped, ≤ 20 rows). Reuses the existing picker. */
  search(tenantId: string, contentType: AdminCampaignContentType, q?: string) {
    return this.content.listPicker(tenantId, contentType, q);
  }
}
