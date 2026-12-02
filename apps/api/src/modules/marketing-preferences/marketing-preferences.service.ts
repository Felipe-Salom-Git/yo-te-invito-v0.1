import { randomBytes } from 'crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ErrorCode,
  buildMarketingUnsubscribePreview,
  buildMarketingUnsubscribeResult,
  emptyMeMarketingPreferences,
  isMarketingUnsubscribeTokenShape,
  type MeMarketingPreferences,
  type MarketingPreferenceSource,
  type PatchMeMarketingPreferencesBody,
  type PublicMarketingUnsubscribePreview,
  type PublicMarketingUnsubscribeResponse,
} from '@yo-te-invito/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsentOptOutService } from '../consent/consent-opt-out.service';
import { isWhatsAppCampaignProviderConfigured } from './whatsapp-campaign-provider.util';

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function newUnsubscribeToken(): string {
  return randomBytes(32).toString('hex');
}

@Injectable()
export class MarketingPreferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly optOut: ConsentOptOutService,
  ) {}

  async getMine(tenantId: string, userId: string): Promise<MeMarketingPreferences> {
    const row = await this.prisma.userMarketingPreference.findFirst({
      where: { tenantId, userId },
    });
    return this.toDto(row);
  }

  async patchMine(
    tenantId: string,
    userId: string,
    body: PatchMeMarketingPreferencesBody,
  ): Promise<MeMarketingPreferences> {
    if (body.whatsappOptIn === true && !isWhatsAppCampaignProviderConfigured()) {
      throw new BadRequestException({
        code: ErrorCode.WHATSAPP_PROVIDER_NOT_CONFIGURED,
        message: 'WhatsApp promotions are not available yet',
      });
    }

    // M3 (D-MKT-28): an e-mail OPT-OUT is also recorded in the commercial ledger and invalidates pending consent intents, all in
    // ONE transaction with the legacy write. The compatibility is one-directional: it never writes an opt-in.
    if (body.emailOptIn === false) {
      let dto: MeMarketingPreferences | null = null;
      await this.optOut.recordOptOut({
        tenantId,
        userId,
        source: 'ACCOUNT_PREFERENCES',
        legacyWrite: async (tx) => {
          dto = await this.writePatch(tx, tenantId, userId, body);
        },
      });
      return dto ?? this.getMine(tenantId, userId);
    }
    return this.writePatch(this.prisma, tenantId, userId, body);
  }

  private async writePatch(
    db: Pick<Prisma.TransactionClient, 'userMarketingPreference'>,
    tenantId: string,
    userId: string,
    body: PatchMeMarketingPreferencesBody,
  ): Promise<MeMarketingPreferences> {
    const existing = await db.userMarketingPreference.findFirst({
      where: { tenantId, userId },
    });
    const now = new Date();
    const data = this.buildPatchData(existing, body, now);

    if (!existing) {
      const created = await db.userMarketingPreference.create({
        data: {
          tenantId,
          userId,
          ...data,
        },
      });
      return this.toDto(created);
    }

    const updated = await db.userMarketingPreference.update({
      where: { id: existing.id },
      data,
    });
    return this.toDto(updated);
  }

  async previewUnsubscribeByToken(token: string): Promise<PublicMarketingUnsubscribePreview> {
    const row = await this.findPreferenceByUnsubscribeToken(token);
    return buildMarketingUnsubscribePreview(row.emailOptIn);
  }

  async unsubscribeByToken(token: string): Promise<PublicMarketingUnsubscribeResponse> {
    // The token (validated here, no session) identifies the holder. M3 (D-MKT-28): the opt-out is ALWAYS propagated to the ledger
    // and to the pending intents, also when the legacy flag was already off (a newer ledger grant may exist). Atomic.
    const row = await this.findPreferenceByUnsubscribeToken(token);
    let changedLegacy = false;
    await this.optOut.recordOptOut({
      tenantId: row.tenantId,
      userId: row.userId,
      source: 'UNSUBSCRIBE_TOKEN',
      legacyWrite: async (tx) => {
        const current = await tx.userMarketingPreference.findFirst({ where: { id: row.id } });
        if (!current || !current.emailOptIn) return;
        await tx.userMarketingPreference.update({
          where: { id: row.id },
          data: { emailOptIn: false, emailOptOutAt: new Date(), source: 'UNSUBSCRIBE' },
        });
        changedLegacy = true;
      },
    });
    return buildMarketingUnsubscribeResult(changedLegacy);
  }

  private async findPreferenceByUnsubscribeToken(token: string) {
    if (!isMarketingUnsubscribeTokenShape(token)) {
      throw new NotFoundException({
        code: ErrorCode.MARKETING_UNSUBSCRIBE_INVALID,
        message: 'Enlace inválido o vencido',
      });
    }

    const row = await this.prisma.userMarketingPreference.findUnique({
      where: { emailUnsubscribeToken: token },
    });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCode.MARKETING_UNSUBSCRIBE_INVALID,
        message: 'Enlace inválido o vencido',
      });
    }
    return row;
  }

  private buildPatchData(
    existing: {
      emailOptIn: boolean;
      emailOptInAt: Date | null;
      emailOptOutAt: Date | null;
      emailUnsubscribeToken: string | null;
      whatsappOptIn: boolean;
      whatsappOptInAt: Date | null;
      whatsappOptOutAt: Date | null;
      source: string;
    } | null,
    body: PatchMeMarketingPreferencesBody,
    now: Date,
  ): {
    emailOptIn: boolean;
    emailOptInAt: Date | null;
    emailOptOutAt: Date | null;
    emailUnsubscribeToken: string | null;
    whatsappOptIn: boolean;
    whatsappOptInAt: Date | null;
    whatsappOptOutAt: Date | null;
    source: MarketingPreferenceSource;
  } {
    let emailOptIn = existing?.emailOptIn ?? false;
    let emailOptInAt = existing?.emailOptInAt ?? null;
    let emailOptOutAt = existing?.emailOptOutAt ?? null;
    let emailUnsubscribeToken = existing?.emailUnsubscribeToken ?? null;
    let source: MarketingPreferenceSource =
      (existing?.source as MarketingPreferenceSource | undefined) ?? 'ACCOUNT';

    if (body.emailOptIn === true && !emailOptIn) {
      emailOptIn = true;
      emailOptInAt = now;
      emailOptOutAt = null;
      emailUnsubscribeToken = newUnsubscribeToken();
      source = 'ACCOUNT';
    } else if (body.emailOptIn === false && emailOptIn) {
      emailOptIn = false;
      emailOptOutAt = now;
      source = 'ACCOUNT';
    }

    let whatsappOptIn = existing?.whatsappOptIn ?? false;
    let whatsappOptInAt = existing?.whatsappOptInAt ?? null;
    let whatsappOptOutAt = existing?.whatsappOptOutAt ?? null;
    if (body.whatsappOptIn === true && !whatsappOptIn) {
      whatsappOptIn = true;
      whatsappOptInAt = now;
      whatsappOptOutAt = null;
      source = 'ACCOUNT';
    } else if (body.whatsappOptIn === false && whatsappOptIn) {
      whatsappOptIn = false;
      whatsappOptOutAt = now;
      source = 'ACCOUNT';
    }

    return {
      emailOptIn,
      emailOptInAt,
      emailOptOutAt,
      emailUnsubscribeToken,
      whatsappOptIn,
      whatsappOptInAt,
      whatsappOptOutAt,
      source,
    };
  }

  private toDto(
    row: {
      emailOptIn: boolean;
      emailOptInAt: Date | null;
      emailOptOutAt: Date | null;
      whatsappOptIn: boolean;
      whatsappOptInAt: Date | null;
      whatsappOptOutAt: Date | null;
      source: string;
    } | null,
  ): MeMarketingPreferences {
    const whatsappAvailable = isWhatsAppCampaignProviderConfigured();
    if (!row) {
      return emptyMeMarketingPreferences(whatsappAvailable);
    }
    return {
      emailOptIn: row.emailOptIn,
      emailOptInAt: iso(row.emailOptInAt),
      emailOptOutAt: iso(row.emailOptOutAt),
      whatsappOptIn: row.whatsappOptIn && whatsappAvailable,
      whatsappOptInAt: iso(row.whatsappOptInAt),
      whatsappOptOutAt: iso(row.whatsappOptOutAt),
      whatsappAvailable,
      source: (row.source as MarketingPreferenceSource) ?? 'ACCOUNT',
    };
  }
}
