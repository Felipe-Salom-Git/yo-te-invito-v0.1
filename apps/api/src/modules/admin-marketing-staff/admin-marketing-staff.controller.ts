import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  Role,
  createMarketingStaffBodySchema,
  marketingStaffListQuerySchema,
  marketingStaffUserIdSchema,
  resetMarketingStaffPasswordBodySchema,
  revokeMarketingStaffBodySchema,
  updateMarketingStaffBodySchema,
  type CreateMarketingStaffBody,
  type MarketingStaffListQuery,
  type ResetMarketingStaffPasswordBody,
  type RevokeMarketingStaffBody,
  type UpdateMarketingStaffBody,
} from '@yo-te-invito/shared';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRole } from '../../common/decorators/require-role.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AdminMarketingStaffService, type StaffActor } from './admin-marketing-staff.service';

const userIdPipe = new ZodValidationPipe(marketingStaffUserIdSchema);

/**
 * M1-S3 — Lifecycle of internal MARKETING staff accounts. ADMIN ONLY (class-level @RequireRole).
 * The tenant comes exclusively from the authenticated ADMIN (`@CurrentUser`), never from the client.
 * Ciclo de vida de cuentas de staff MARKETING. Solo ADMIN; el tenant sale del ADMIN autenticado.
 */
@Controller('admin/marketing-staff')
@UseGuards(JwtOrDevAuthGuard, RolesGuard)
@RequireRole(Role.ADMIN)
export class AdminMarketingStaffController {
  constructor(private readonly staff: AdminMarketingStaffService) {}

  @Get()
  list(
    @CurrentUser() actor: StaffActor,
    @Query(new ZodValidationPipe(marketingStaffListQuerySchema)) query: MarketingStaffListQuery,
  ) {
    return this.staff.list(actor.tenantId, query);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  create(
    @CurrentUser() actor: StaffActor,
    @Body(new ZodValidationPipe(createMarketingStaffBodySchema)) body: CreateMarketingStaffBody,
  ) {
    return this.staff.create(actor, body);
  }

  @Get(':userId')
  getOne(@CurrentUser() actor: StaffActor, @Param('userId', userIdPipe) userId: string) {
    return this.staff.getOne(actor.tenantId, userId);
  }

  @Patch(':userId')
  update(
    @CurrentUser() actor: StaffActor,
    @Param('userId', userIdPipe) userId: string,
    @Body(new ZodValidationPipe(updateMarketingStaffBodySchema)) body: UpdateMarketingStaffBody,
  ) {
    return this.staff.update(actor, userId, body);
  }

  @Post(':userId/suspend')
  suspend(@CurrentUser() actor: StaffActor, @Param('userId', userIdPipe) userId: string) {
    return this.staff.suspend(actor, userId);
  }

  @Post(':userId/reactivate')
  reactivate(@CurrentUser() actor: StaffActor, @Param('userId', userIdPipe) userId: string) {
    return this.staff.reactivate(actor, userId);
  }

  @Post(':userId/revoke')
  revoke(
    @CurrentUser() actor: StaffActor,
    @Param('userId', userIdPipe) userId: string,
    @Body(new ZodValidationPipe(revokeMarketingStaffBodySchema)) body: RevokeMarketingStaffBody,
  ) {
    return this.staff.revoke(actor, userId, body);
  }

  @Post(':userId/password')
  @Header('Cache-Control', 'no-store')
  resetPassword(
    @CurrentUser() actor: StaffActor,
    @Param('userId', userIdPipe) userId: string,
    @Body(new ZodValidationPipe(resetMarketingStaffPasswordBodySchema)) body: ResetMarketingStaffPasswordBody,
  ) {
    return this.staff.resetPassword(actor, userId, body);
  }

  @Delete(':userId')
  remove(@CurrentUser() actor: StaffActor, @Param('userId', userIdPipe) userId: string) {
    return this.staff.remove(actor, userId);
  }
}
