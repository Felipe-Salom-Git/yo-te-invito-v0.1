import { createParamDecorator, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ErrorCode } from '@yo-te-invito/shared';
import type { MarketingContext } from './marketing-access.util';
import { MARKETING_CONTEXT_REQUEST_KEY } from './marketing.guard';

/**
 * Trusted marketing context set by `MarketingGuard` (tenant from the database, never from the client).
 * Fails closed if the guard did not run.
 * Contexto de marketing confiable fijado por `MarketingGuard`; falla cerrado si el guard no corrió.
 */
export const CurrentMarketingContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): MarketingContext => {
    const request = ctx.switchToHttp().getRequest<Record<string, unknown>>();
    const value = request[MARKETING_CONTEXT_REQUEST_KEY] as MarketingContext | undefined;
    if (!value || !value.userId || !value.tenantId) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Marketing context unavailable',
      });
    }
    return value;
  },
);
