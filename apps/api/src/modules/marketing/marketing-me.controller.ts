import { Controller, Get, UseGuards } from '@nestjs/common';
import type { MarketingMeResponse } from '@yo-te-invito/shared';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import type { MarketingContext } from './marketing-access.util';
import { CurrentMarketingContext } from './marketing-context.decorator';
import { MarketingGuard } from './marketing.guard';

/**
 * M1-S2 — Identity of the authenticated Marketing-area account (MARKETING staff or ADMIN). Read-only, no inputs.
 * Identidad de la cuenta MARKETING autenticada. Solo lectura, sin entradas.
 * Authorization: JwtOrDevAuthGuard (identity) + MarketingGuard (MARKETING|ADMIN, status, tenant). No campaigns or contacts yet.
 */
@Controller('marketing')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingMeController {
  @Get('me')
  me(@CurrentMarketingContext() ctx: MarketingContext): MarketingMeResponse {
    return {
      id: ctx.userId,
      tenantId: ctx.tenantId,
      email: ctx.email,
      firstName: ctx.firstName,
      lastName: ctx.lastName,
      role: ctx.role,
    };
  }
}
