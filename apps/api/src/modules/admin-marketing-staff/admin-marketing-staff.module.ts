import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminMarketingStaffController } from './admin-marketing-staff.controller';
import { AdminMarketingStaffService } from './admin-marketing-staff.service';

/** M1-S3 — ADMIN management of internal MARKETING staff accounts. / Gestión ADMIN de cuentas de staff. */
@Module({
  imports: [AuthModule],
  controllers: [AdminMarketingStaffController],
  providers: [RolesGuard, AdminMarketingStaffService],
})
export class AdminMarketingStaffModule {}
