import { Body, Controller, Delete, Get, Header, HttpCode, HttpException, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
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
import { SlidingWindowRateLimiter } from '../../auth/auth-verify-email.util';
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
  private readonly readLimiter = new SlidingWindowRateLimiter(60, 60_000);
  private readonly writeLimiter = new SlidingWindowRateLimiter(20, 60_000);
  private readonly previewLimiter = new SlidingWindowRateLimiter(20, 60_000);

  constructor(private readonly segments: MarketingSegmentsService) {}

  private throttle(limiter: SlidingWindowRateLimiter, scope: string, ctx: MarketingContext): void {
    if (!limiter.consume(`${scope}:${ctx.tenantId}:${ctx.userId}`).ok) {
      throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Demasiadas solicitudes. Intentá de nuevo en un minuto.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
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
  list(@CurrentMarketingContext() ctx: MarketingContext): Promise<SegmentListResponse> {
    this.throttle(this.readLimiter, 'mkt-seg-read', ctx);
    return this.run(() => this.segments.list(ctx));
  }

  @Get(':id/preview')
  @Header('Cache-Control', NO_STORE)
  preview(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<SegmentPreview> {
    this.throttle(this.previewLimiter, 'mkt-seg-preview', ctx);
    return this.run(() => this.segments.preview(ctx, id));
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  get(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<SegmentView> {
    this.throttle(this.readLimiter, 'mkt-seg-read', ctx);
    return this.run(() => this.segments.get(ctx, id));
  }

  @Post()
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(createSegmentBodySchema)) body: CreateSegmentBody): Promise<SegmentView> {
    this.throttle(this.writeLimiter, 'mkt-seg-write', ctx);
    return this.run(() => this.segments.create(ctx, body));
  }

  @Patch(':id')
  @Header('Cache-Control', NO_STORE)
  update(
    @CurrentMarketingContext() ctx: MarketingContext,
    @Param('id', new ZodValidationPipe(idParam)) id: string,
    @Body(new ZodValidationPipe(updateSegmentBodySchema)) body: UpdateSegmentBody,
  ): Promise<SegmentView> {
    this.throttle(this.writeLimiter, 'mkt-seg-write', ctx);
    return this.run(() => this.segments.update(ctx, id, body));
  }

  @Delete(':id')
  @Header('Cache-Control', NO_STORE)
  remove(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<{ deleted: true }> {
    this.throttle(this.writeLimiter, 'mkt-seg-write', ctx);
    return this.run(() => this.segments.remove(ctx, id));
  }
}
