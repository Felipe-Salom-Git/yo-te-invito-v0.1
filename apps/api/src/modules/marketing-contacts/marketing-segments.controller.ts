import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  createSegmentBodySchema,
  updateSegmentBodySchema,
  type CreateSegmentBody,
  type SegmentListResponse,
  type SegmentPreview,
  type SegmentView,
  type UpdateSegmentBody,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import type { RateRule } from '../../common/rate-limit/rate-limit.types';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { marketingContactsErrorToHttp } from './marketing-contacts.errors';
import { MarketingSegmentsService } from './marketing-segments.service';

/** Personal data: never stored by browsers, proxies or shared caches (D-MKT-32). */
const NO_STORE = 'private, no-store';

const idParam = z.string().min(1).max(64);

/**
 * M4-S4 (D-MKT-33) — Shared dynamic segments of Marketing. Tenant, creator and role come from the guard context, never from the
 * body (strict Zod bodies). Reading is open to the whole Marketing area; writes are limited to ADMIN or the creator by the service.
 */
@Controller('marketing/segments')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingSegmentsController {
  constructor(
    private readonly segments: MarketingSegmentsService,
    private readonly limiter: RateLimiterService,
  ) {}

  /** Distributed limit (Redis), per tenant + user + operation; blocked (503) if the limiter is unavailable (D-MKT-46). */
  private async throttle(rule: RateRule, ctx: MarketingContext): Promise<void> {
    await this.limiter.enforce(rule, { tenantId: ctx.tenantId, subject: ctx.userId });
  }

  private async run<T>(op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  @Get()
  @Header('Cache-Control', NO_STORE)
  async list(@CurrentMarketingContext() ctx: MarketingContext): Promise<SegmentListResponse> {
    await this.throttle(RATE_RULES.SEGMENTS_READ, ctx);
    return this.run(() => this.segments.list(ctx));
  }

  @Get(':id/preview')
  @Header('Cache-Control', NO_STORE)
  async preview(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<SegmentPreview> {
    await this.throttle(RATE_RULES.SEGMENTS_PREVIEW, ctx);
    return this.run(() => this.segments.preview(ctx, id));
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  async get(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<SegmentView> {
    await this.throttle(RATE_RULES.SEGMENTS_READ, ctx);
    return this.run(() => this.segments.get(ctx, id));
  }

  @Post()
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.CREATED)
  async create(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(createSegmentBodySchema)) body: CreateSegmentBody): Promise<SegmentView> {
    await this.throttle(RATE_RULES.SEGMENTS_WRITE, ctx);
    return this.run(() => this.segments.create(ctx, body));
  }

  @Patch(':id')
  @Header('Cache-Control', NO_STORE)
  async update(
    @CurrentMarketingContext() ctx: MarketingContext,
    @Param('id', new ZodValidationPipe(idParam)) id: string,
    @Body(new ZodValidationPipe(updateSegmentBodySchema)) body: UpdateSegmentBody,
  ): Promise<SegmentView> {
    await this.throttle(RATE_RULES.SEGMENTS_WRITE, ctx);
    return this.run(() => this.segments.update(ctx, id, body));
  }

  @Delete(':id')
  @Header('Cache-Control', NO_STORE)
  async remove(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<{ deleted: true }> {
    await this.throttle(RATE_RULES.SEGMENTS_WRITE, ctx);
    return this.run(() => this.segments.remove(ctx, id));
  }
}
