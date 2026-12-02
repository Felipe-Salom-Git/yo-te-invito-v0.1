import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import {
  Role,
  consentTextListQuerySchema,
  publishConsentTextBodySchema,
  type ConsentTextListQuery,
  type PublishConsentTextBody,
} from '@yo-te-invito/shared';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRole } from '../../common/decorators/require-role.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { ConsentTextService } from './consent-text.service';
import { consentErrorToHttp } from './consent-http.util';

type Actor = { id: string; tenantId: string };

/**
 * M3-S4 (D-MKT-29) — ADMIN-only management of the commercial consent texts (list, version in force, publish). Class-level
 * @RequireRole(ADMIN) plus a database check of the actor inside the service; MARKETING has no access. Tenant and actor come from
 * the authenticated ADMIN, never from the client. Published versions are immutable: there is no update or delete.
 */
@Controller('admin/consent/text-versions')
@UseGuards(JwtOrDevAuthGuard, RolesGuard)
@RequireRole(Role.ADMIN)
export class ConsentTextAdminController {
  constructor(private readonly texts: ConsentTextService) {}

  @Get()
  async list(@CurrentUser() actor: Actor, @Query(new ZodValidationPipe(consentTextListQuerySchema)) query: ConsentTextListQuery) {
    try {
      return { versions: await this.texts.list(actor.tenantId, actor.id, query.channel, query.purpose) };
    } catch (error) {
      throw consentErrorToHttp(error);
    }
  }

  @Get('current')
  async current(@CurrentUser() actor: Actor, @Query(new ZodValidationPipe(consentTextListQuerySchema)) query: ConsentTextListQuery) {
    try {
      const versions = await this.texts.list(actor.tenantId, actor.id, query.channel, query.purpose);
      return { current: versions[0] ?? null };
    } catch (error) {
      throw consentErrorToHttp(error);
    }
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async publish(@CurrentUser() actor: Actor, @Body(new ZodValidationPipe(publishConsentTextBodySchema)) body: PublishConsentTextBody) {
    try {
      return await this.texts.register({ tenantId: actor.tenantId, actorUserId: actor.id, channel: body.channel, purpose: body.purpose, text: body.text });
    } catch (error) {
      throw consentErrorToHttp(error);
    }
  }
}
