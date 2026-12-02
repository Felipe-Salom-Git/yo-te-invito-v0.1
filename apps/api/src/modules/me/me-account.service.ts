import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  ChangePasswordBody,
  ChangePasswordResponse,
  MeAccount,
  PatchMeAccountBody,
} from '@yo-te-invito/shared';
import {
  AUTH_SESSION_REVOKE_REASONS,
  ErrorCode,
  Role,
  readUserAvatarUrl,
} from '@yo-te-invito/shared';
import { revokeAllUserSessionsInDb } from '../../auth/auth-session-revoke.util';
import { toProfileErrorPayload } from '../../auth/auth-consumer-register.util';
import { validateConsumerProfile, type ConsumerProfileInput } from '@yo-te-invito/shared/consumer-profile';
import { ConsumerContextService } from '../consumer-profile/consumer-context.service';
import { ConsumerContactSyncService } from '../consumer-profile/consumer-contact-sync.service';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt.toString('hex')}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [saltHex, hashHex] = storedHash.split(':');
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const hash = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

@Injectable()
export class MeAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consumerContext: ConsumerContextService,
    private readonly contactSync: ConsumerContactSyncService,
  ) {}

  private readAccountFields(preferences: unknown): {
    city: string | null;
    avatarUrl: string | null;
    dateOfBirth: string | null;
  } {
    const p = (preferences as Record<string, unknown> | null) ?? {};
    return {
      city: typeof p.city === 'string' ? p.city : null,
      avatarUrl: readUserAvatarUrl(preferences),
      dateOfBirth: typeof p.dateOfBirth === 'string' ? p.dateOfBirth : null,
    };
  }

  async getAccount(tenantId: string, userId: string): Promise<MeAccount> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, deletedAt: null },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        preferences: true,
      },
    });
    if (!user) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    }
    const extra = this.readAccountFields(user.preferences);
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      city: extra.city,
      avatarUrl: extra.avatarUrl,
      dateOfBirth: extra.dateOfBirth,
    };
  }

  async patchAccount(
    tenantId: string,
    userId: string,
    body: PatchMeAccountBody,
  ): Promise<MeAccount> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, deletedAt: null },
      select: { preferences: true, phone: true, firstName: true, lastName: true },
    });
    if (!user) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    }

    // M3 (D-MKT-25): only the values that CHANGE are validated with the shared contract (a legacy value that is sent back
    // unchanged never blocks an edit). The age is NOT enforced here: existing accounts are never blocked by age.
    const stored = this.readAccountFields(user.preferences);
    const toValidate: ConsumerProfileInput = {};
    if (body.firstName !== undefined && body.firstName !== user.firstName) toValidate.firstName = body.firstName;
    if (body.lastName !== undefined && body.lastName !== user.lastName) toValidate.lastName = body.lastName;
    if (body.phone != null && body.phone !== user.phone) toValidate.phone = body.phone;
    if (body.city != null && body.city !== stored.city) toValidate.city = body.city;
    if (body.dateOfBirth != null && body.dateOfBirth !== stored.dateOfBirth) toValidate.dateOfBirth = body.dateOfBirth;
    const checked = validateConsumerProfile(toValidate, { requireAll: false, enforceMinAge: false });
    if (!checked.ok) throw new BadRequestException(toProfileErrorPayload(checked.errors));
    const valid = checked.value;

    const prev = (user.preferences as Record<string, unknown> | null) ?? {};
    const nextPrefs = { ...prev };
    if (body.city !== undefined) {
      const city = valid.city ?? body.city;
      nextPrefs.city = city;
      nextPrefs.preferredCity = city;
      nextPrefs.preferredCities = city ? [city] : [];
    }
    if (body.avatarUrl !== undefined) nextPrefs.avatarUrl = body.avatarUrl;
    if (body.dateOfBirth !== undefined) nextPrefs.dateOfBirth = valid.dateOfBirth ?? body.dateOfBirth;

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.firstName !== undefined ? { firstName: valid.firstName ?? body.firstName } : {}),
        ...(body.lastName !== undefined ? { lastName: valid.lastName ?? body.lastName } : {}),
        ...(body.phone !== undefined ? { phone: valid.phone ?? body.phone } : {}),
        preferences: nextPrefs as Prisma.InputJsonValue,
      },
    });

    const touchedPersonalData = ['firstName', 'lastName', 'phone', 'city', 'dateOfBirth'].some((k) => (body as Record<string, unknown>)[k] !== undefined);
    if (touchedPersonalData) await this.syncContact(tenantId, userId);

    return this.getAccount(tenantId, userId);
  }

  /** Keeps the linked contact in sync after a personal-data edit (M3-S3). Never fails the edit already committed. */
  private async syncContact(tenantId: string, userId: string): Promise<void> {
    try {
      const account = await this.consumerContext.resolve({ id: userId, tenantId });
      await this.contactSync.sync(account);
    } catch (error) {
      if (error instanceof ForbiddenException) return; // staff/technical accounts have no contact
      throw error;
    }
  }

  async changePassword(
    tenantId: string,
    userId: string,
    body: ChangePasswordBody,
  ): Promise<ChangePasswordResponse> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, deletedAt: null },
      select: { passwordHash: true, role: true },
    });
    // Staff MARKETING credentials are managed only by ADMIN (D-MKT-8): no self-service change.
    // Las credenciales de staff MARKETING las gestiona solo ADMIN: sin cambio autónomo.
    if ((user?.role as string | undefined) === Role.MARKETING) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Marketing staff passwords are managed by an administrator',
      });
    }
    if (!user?.passwordHash) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'Password login is not configured for this account',
      });
    }
    if (!verifyPassword(body.currentPassword, user.passwordHash)) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Current password is incorrect',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: hashPassword(body.newPassword) },
      });
      await revokeAllUserSessionsInDb(
        tx,
        userId,
        AUTH_SESSION_REVOKE_REASONS.PASSWORD_CHANGED,
      );
    });
    return { message: 'Password updated' };
  }
}
