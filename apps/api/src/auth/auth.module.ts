import { forwardRef, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { WEB_ACCESS_TOKEN_TTL_SECONDS } from '@yo-te-invito/shared';
import { PrismaModule } from '../prisma/prisma.module';
import { ReferrerModule } from '../modules/referrer/referrer.module';
import { LegalModule } from '../modules/legal/legal.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthSessionService } from './auth-session.service';
import { GoogleOnboardingService } from './auth-google-onboarding.service';
import { ProfileRegistrationService } from './profile-registration.service';
import { JwtOrDevAuthGuard } from './jwt-or-dev-auth.guard';
import { OptionalJwtOrDevAuthGuard } from './optional-jwt-or-dev-auth.guard';

const DEV_JWT_FALLBACK = 'dev-secret-change-in-production';
const PLACEHOLDER_JWT_SECRETS = new Set([DEV_JWT_FALLBACK, 'placeholder_secret_here']);

export function resolveValidatedJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.JWT_SECRET?.trim();
  if (env.NODE_ENV === 'production') {
    if (!configured || configured.length < 32 || PLACEHOLDER_JWT_SECRETS.has(configured)) {
      throw new Error(
        'FATAL: JWT_SECRET must be set to a cryptographically strong secret (>= 32 chars) in production.',
      );
    }
    return configured;
  }
  return configured || DEV_JWT_FALLBACK;
}

@Module({
  imports: [
    PrismaModule,
    ReferrerModule,
    forwardRef(() => LegalModule),
    JwtModule.register({
      secret: resolveValidatedJwtSecret(),
      signOptions: { expiresIn: WEB_ACCESS_TOKEN_TTL_SECONDS },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthSessionService,
    GoogleOnboardingService,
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
