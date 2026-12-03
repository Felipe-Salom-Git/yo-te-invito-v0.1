import { Injectable } from '@nestjs/common';
import { AnalyticsPeriodError, type AnalyticsCategory, type AnalyticsData, type AnalyticsEnvelope, type AnalyticsQuery } from '@yo-te-invito/shared';
import { ValidationException } from '../../common/exceptions/validation.exception';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { ActivityAnalyticsService } from './activity-analytics.service';
import { AnalyticsWindowService, type AnalyticsWindow } from './analytics-window.service';
import { CampaignsAnalyticsService } from './campaigns-analytics.service';
import { CaptationAnalyticsService } from './captation-analytics.service';
import { ConsentsAnalyticsService } from './consents-analytics.service';
import { ContactsAnalyticsService } from './contacts-analytics.service';
import { DemographicsAnalyticsService } from './demographics-analytics.service';

/**
 * M7-S2 (D-MKT-81) — Entry point of the READ-ONLY analytics: one category per request (the active tab asks only for its own), always
 * scoped to the tenant of the guard. It writes nothing, sends nothing and calls no provider.
 * Punto de entrada de las métricas: una categoría por consulta, solo lectura, siempre acotada al tenant del guard.
 */
@Injectable()
export class MarketingAnalyticsService {
  constructor(
    private readonly windows: AnalyticsWindowService,
    private readonly contacts: ContactsAnalyticsService,
    private readonly demographics: DemographicsAnalyticsService,
    private readonly captation: CaptationAnalyticsService,
    private readonly consents: ConsentsAnalyticsService,
    private readonly campaigns: CampaignsAnalyticsService,
    private readonly activity: ActivityAnalyticsService,
  ) {}

  async read(ctx: MarketingContext, category: AnalyticsCategory, query: AnalyticsQuery, now?: Date): Promise<AnalyticsEnvelope<AnalyticsData>> {
    let w: AnalyticsWindow;
    try {
      w = await this.windows.open(ctx, query, now);
    } catch (error) {
      if (error instanceof AnalyticsPeriodError) throw new ValidationException([{ path: [error.field], message: error.message }]);
      throw error;
    }
    return w.envelope(category, await this.compute(ctx, category, w));
  }

  private compute(ctx: MarketingContext, category: AnalyticsCategory, w: AnalyticsWindow): Promise<AnalyticsData> {
    switch (category) {
      case 'contacts':
        return this.contacts.analytics(ctx, w);
      case 'demographics':
        return this.demographics.analytics(ctx, w);
      case 'captation':
        return this.captation.analytics(ctx, w);
      case 'consents':
        return this.consents.analytics(ctx, w);
      case 'campaigns':
        return this.campaigns.analytics(ctx, w);
      case 'activity':
        return this.activity.analytics(ctx, w);
    }
  }
}
