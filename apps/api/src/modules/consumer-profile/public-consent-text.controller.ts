import { Controller, Get, HttpException, HttpStatus, Req } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { extractTrustedClientIp } from '../../auth/auth-refresh-binding.util';
import { AUTH_DEFAULT_TENANT_ID } from '../../auth/auth-consumer-register.util';
import { SlidingWindowRateLimiter } from '../../auth/auth-verify-email.util';
import { findCurrentEmailText } from './consent-intent.util';

type HttpReq = Parameters<typeof extractTrustedClientIp>[0];

/**
 * M3-S2 — Public read of the CURRENT commercial consent text (what the sign-up form shows next to the checkbox).
 * Tenant from the server, no personal data, per-IP limit. Returns `email: null` when no text has been published: the form
 * then hides the checkbox. WhatsApp stays unavailable (D-MKT-3).
 */
@Controller('public/consent')
export class PublicConsentTextController {
  private readonly limiter = new SlidingWindowRateLimiter(60, 60_000);

  constructor(private readonly prisma: PrismaService) {}

  @Get('text')
  async current(@Req() req: HttpReq) {
    const ip = (extractTrustedClientIp(req) ?? 'unknown').trim() || 'unknown';
    if (!this.limiter.consume(`consent-text-ip:${ip}`).ok) {
      throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Demasiadas consultas. Intentá de nuevo en un minuto.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const current = await findCurrentEmailText(this.prisma, AUTH_DEFAULT_TENANT_ID);
    return {
      email: current ? { textVersionId: current.id, version: current.version, text: current.text } : null,
      whatsapp: { available: false as const },
    };
  }
}
