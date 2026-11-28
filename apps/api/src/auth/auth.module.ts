import { forwardRef, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { WEB_ACCESS_TOKEN_TTL_SECONDS } from '@yo-te-invito/shared';
import { PrismaModule } from '../prisma/prisma.module';
import { ReferrerModule } from '../modules/referrer/referrer.module';
import { LegalModule } from '../modules/legal/legal.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthSessionService } from './auth-session.service';
import { ProfileRegistrationService } from './profile-registration.service';
import { JwtOrDevAuthGuard } from './jwt-or-dev-auth.guard';
import { OptionalJwtOrDevAuthGuard } from './optional-jwt-or-dev-auth.guard';

@Module({
  imports: [
    PrismaModule,
    ReferrerModule,
    forwardRef(() => LegalModule),
    JwtModule.register({
      secret: process.env.JWT_SECRET ?? 'dev-secret-change-in-production',
      signOptions: { expiresIn: WEB_ACCESS_TOKEN_TTL_SECONDS },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthSessionService,
    ProfileRegistrationService,
    JwtOrDevAuthGuard,
    OptionalJwtOrDevAuthGuard,
  ],
  exports: [
    AuthService,
    AuthSessionService,
    ProfileRegistrationService,
    JwtOrDevAuthGuard,
    OptionalJwtOrDevAuthGuard,
    JwtModule,
    PrismaModule,
  ],
})
export class AuthModule {}
