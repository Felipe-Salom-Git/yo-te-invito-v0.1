import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  Prisma,
  Role as PrismaRole,
  ScannerParentProfileType,
  UserStatus,
} from '@prisma/client';
import {
  AUTH_SESSION_REVOKE_REASONS,
  ErrorCode,
  Role,
  canScannerAccessActivityCoupon,
  ACTIVITY_COUPON_EVENT_CATEGORY,
  type AdminScannerAccountsListQuery,
  type CreateScannerUserBody,
  type CreateScannerUserResponse,
  type LinkScannerAccountBody,
  type ResetScannerPasswordBody,
  type ResetScannerPasswordResponse,
  type ScannerAccountSelfResponse,
  type ScannerAccountSummary,
  type ScannerAccountsListResponse,
  type ScannerParentProfileType as SharedScannerParentProfileType,
  type ScannerScanTargetsResponse,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ProfilesAuthorizationService } from '../../common/profiles-authorization.service';
import { AuditService } from '../audit/audit.service';
import { generateTemporaryPassword, hashPassword } from '../../common/password.util';
import { scannerGastroDiscountMatchesParentProfile } from './scanner-gastro-discount-scope.util';
import { isEventScannableForScanner } from '../../common/utils/scanner-event-eligibility.util';
import { revokeAllUserSessionsInDb } from '../../auth/auth-session-revoke.util';

type AuthUser = { id: string; tenantId: string; role: string };

@Injectable()
export class ScannerAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesAuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private mapRow(
    row: Prisma.ScannerAccountGetPayload<{
      include: {
        scannerUser: {
          select: {
            id: true;
            email: true;
            username: true;
            firstName: true;
            lastName: true;
            status: true;
            role: true;
          };
        };
      };
    }>,
  ): ScannerAccountSummary {
    return {
      id: row.id,
      scannerUserId: row.scannerUserId,
      email: row.scannerUser.email,
      username: row.scannerUser.username,
      firstName: row.scannerUser.firstName,
      lastName: row.scannerUser.lastName,
      userStatus: row.scannerUser.status,
      isActive: row.isActive,
      parentProfileType: row.parentProfileType,
      parentProfileId: row.parentProfileId,
      parentDisplayName: null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async resolveParentDisplayNames(
    rows: Array<{ parentProfileType: ScannerParentProfileType; parentProfileId: string }>,
  ): Promise<Map<string, string>> {
    const byType = new Map<ScannerParentProfileType, Set<string>>();
    for (const row of rows) {
      const set = byType.get(row.parentProfileType) ?? new Set<string>();
      set.add(row.parentProfileId);
      byType.set(row.parentProfileType, set);
    }
    const labels = new Map<string, string>();
    const key = (type: ScannerParentProfileType, id: string) => `${type}:${id}`;

    const gastroIds = [...(byType.get(ScannerParentProfileType.GASTRO) ?? [])];
    if (gastroIds.length > 0) {
      const profiles = await this.prisma.gastroProfile.findMany({
        where: { id: { in: gastroIds } },
        select: { id: true, displayName: true },
      });
      for (const p of profiles) {
        labels.set(key(ScannerParentProfileType.GASTRO, p.id), p.displayName);
      }
    }

    const producerIds = [...(byType.get(ScannerParentProfileType.PRODUCER) ?? [])];
    if (producerIds.length > 0) {
      const profiles = await this.prisma.producerProfile.findMany({
        where: { id: { in: producerIds } },
        select: { id: true, displayName: true },
      });
      for (const p of profiles) {
        labels.set(key(ScannerParentProfileType.PRODUCER, p.id), p.displayName);
      }
    }

    return labels;
  }

  private async listRows(where: Prisma.ScannerAccountWhereInput): Promise<ScannerAccountsListResponse> {
    const rows = await this.prisma.scannerAccount.findMany({
      where,
      include: {
        scannerUser: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
            status: true,
            role: true,
            deletedAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const filtered = rows.filter(
      (r) => r.scannerUser.deletedAt == null && r.scannerUser.role === PrismaRole.SCANNER,
    );
    const labels = await this.resolveParentDisplayNames(filtered);
    const labelKey = (type: ScannerParentProfileType, id: string) => `${type}:${id}`;

    return {
      data: filtered.map((r) => {
        const base = this.mapRow(r);
        return {
          ...base,
          parentDisplayName:
            labels.get(labelKey(r.parentProfileType, r.parentProfileId)) ?? null,
        };
      }),
    };
  }

  async assertParentProfileAccess(
    tenantId: string,
    userId: string,
    userRole: string,
    parentProfileType: ScannerParentProfileType,
    parentProfileId: string,
  ): Promise<void> {
    if (userRole === Role.ADMIN) return;

    switch (parentProfileType) {
      case ScannerParentProfileType.PRODUCER: {
        const ok = await this.profiles.canManageProducerProfile(tenantId, userId, parentProfileId);
        if (!ok) throw this.forbiddenParent();
        return;
      }
      case ScannerParentProfileType.GASTRO: {
        const ok = await this.profiles.canManageGastroProfile(tenantId, userId, parentProfileId);
        if (!ok) throw this.forbiddenParent();
        return;
      }
      case ScannerParentProfileType.EXCURSION_OPERATOR:
      case ScannerParentProfileType.RENTAL_LOCATION:
        throw this.forbiddenParent();
      default:
        throw this.forbiddenParent();
    }
  }

  private forbiddenParent(): ForbiddenException {
    return new ForbiddenException({
      code: ErrorCode.FORBIDDEN,
      message: 'No tenés permiso para gestionar scanners de esta cuenta',
    });
  }

  private async assertParentProfileExists(
    tenantId: string,
    parentProfileType: ScannerParentProfileType,
    parentProfileId: string,
  ): Promise<void> {
    let found = false;
    switch (parentProfileType) {
      case ScannerParentProfileType.PRODUCER:
        found = !!(await this.prisma.producerProfile.findFirst({
          where: { id: parentProfileId, tenantId, status: 'ACTIVE' },
          select: { id: true },
        }));
        break;
      case ScannerParentProfileType.GASTRO:
        found = !!(await this.prisma.gastroProfile.findFirst({
          where: { id: parentProfileId, tenantId, status: 'ACTIVE' },
          select: { id: true },
        }));
        break;
      case ScannerParentProfileType.EXCURSION_OPERATOR:
        found = !!(await this.prisma.excursionOperator.findFirst({
          where: { id: parentProfileId, tenantId, isActive: true, deletedAt: null },
          select: { id: true },
        }));
        break;
      case ScannerParentProfileType.RENTAL_LOCATION:
        found = !!(await this.prisma.rentalLocation.findFirst({
          where: { id: parentProfileId, tenantId, isActive: true, deletedAt: null },
          select: { id: true },
        }));
        break;
    }
    if (!found) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Parent profile not found or inactive',
      });
    }
  }

  private async getManagedProducerProfileIds(tenantId: string, userId: string): Promise<string[]> {
    const memberships = await this.prisma.userProducerMembership.findMany({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { profileId: true },
    });
    const owned = await this.prisma.producerProfile.findMany({
      where: { tenantId, status: 'ACTIVE', createdByUserId: userId },
      select: { id: true },
    });
    return [...new Set([...memberships.map((m) => m.profileId), ...owned.map((p) => p.id)])];
  }

  private async getManagedGastroProfileIds(tenantId: string, userId: string): Promise<string[]> {
    const memberships = await this.prisma.userGastroMembership.findMany({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { profileId: true },
    });
    const owned = await this.prisma.gastroProfile.findMany({
      where: { tenantId, status: 'ACTIVE', createdByUserId: userId },
      select: { id: true },
    });
    return [...new Set([...memberships.map((m) => m.profileId), ...owned.map((p) => p.id)])];
  }

  private async getPrimaryGastroProfileId(tenantId: string, userId: string): Promise<string | null> {
    const membership = await this.prisma.userGastroMembership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { profileId: true },
      orderBy: { profile: { updatedAt: 'desc' } },
    });
    return membership?.profileId ?? null;
  }

  private async getPrimaryProducerProfileId(
    tenantId: string,
    userId: string,
  ): Promise<string | null> {
    const membership = await this.prisma.userProducerMembership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { profileId: true },
      orderBy: { profile: { updatedAt: 'desc' } },
    });
    return membership?.profileId ?? null;
  }

  async listGastroParentProfiles(user: AuthUser) {
    if (
      user.role !== Role.ADMIN &&
      !(await this.profiles.hasGastroAccess(user.tenantId, user.id))
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }
    return this.listParentProfileOptions(
      user.tenantId,
      user.id,
      ScannerParentProfileType.GASTRO,
    );
  }

  async listProducerParentProfiles(user: AuthUser) {
    if (
      user.role !== Role.ADMIN &&
      !(await this.profiles.hasProducerAccess(user.tenantId, user.id))
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }
    return this.listParentProfileOptions(
      user.tenantId,
      user.id,
      ScannerParentProfileType.PRODUCER,
    );
  }

  private async listParentProfileOptions(
    tenantId: string,
    userId: string,
    parentProfileType: ScannerParentProfileType,
  ) {
    const ids =
      parentProfileType === ScannerParentProfileType.PRODUCER
        ? await this.getManagedProducerProfileIds(tenantId, userId)
        : await this.getManagedGastroProfileIds(tenantId, userId);

    if (ids.length === 0) {
      throw this.portalParentProfileNotFound(parentProfileType);
    }

    const primaryId =
      parentProfileType === ScannerParentProfileType.GASTRO
        ? await this.getPrimaryGastroProfileId(tenantId, userId)
        : await this.getPrimaryProducerProfileId(tenantId, userId);

    if (parentProfileType === ScannerParentProfileType.GASTRO) {
      const rows = await this.prisma.gastroProfile.findMany({
        where: { tenantId, id: { in: ids } },
        select: { id: true, displayName: true },
        orderBy: { displayName: 'asc' },
      });
      return {
        data: rows.map((row) => ({
          id: row.id,
          displayName: row.displayName,
          isPrimary: row.id === primaryId,
        })),
      };
    }

    const rows = await this.prisma.producerProfile.findMany({
      where: { tenantId, id: { in: ids } },
      select: { id: true, displayName: true },
      orderBy: { displayName: 'asc' },
    });
    return {
      data: rows.map((row) => ({
        id: row.id,
        displayName: row.displayName,
        isPrimary: row.id === primaryId,
      })),
    };
  }

  private portalParentProfileNotFound(
    parentProfileType: ScannerParentProfileType,
  ): NotFoundException {
    const isProducer = parentProfileType === ScannerParentProfileType.PRODUCER;
    return new NotFoundException({
      code: isProducer ? ErrorCode.PRODUCER_PROFILE_NOT_FOUND : ErrorCode.GASTRO_PROFILE_NOT_FOUND,
      message: isProducer
        ? 'No tenés una productora activa asociada a tu cuenta'
        : 'No tenés un local gastronómico activo asociado a tu cuenta',
    });
  }

  /** Portal create: infer parent from session memberships — never admin-only parentProfileId rule. */
  private async resolvePortalParentProfileId(
    tenantId: string,
    userId: string,
    parentProfileType: ScannerParentProfileType,
    explicitId?: string,
  ): Promise<string> {
    const ids =
      parentProfileType === ScannerParentProfileType.PRODUCER
        ? await this.getManagedProducerProfileIds(tenantId, userId)
        : await this.getManagedGastroProfileIds(tenantId, userId);

    if (explicitId?.trim()) {
      const id = explicitId.trim();
      if (!ids.includes(id)) {
        throw this.forbiddenParent();
      }
      return id;
    }

    if (ids.length === 1) return ids[0]!;
    if (ids.length === 0) {
      throw this.portalParentProfileNotFound(parentProfileType);
    }

    const primaryId =
      parentProfileType === ScannerParentProfileType.GASTRO
        ? await this.getPrimaryGastroProfileId(tenantId, userId)
        : await this.getPrimaryProducerProfileId(tenantId, userId);
    if (primaryId && ids.includes(primaryId)) {
      return primaryId;
    }

    throw new BadRequestException({
      code: ErrorCode.VALIDATION_FAILED,
      message: 'Seleccioná el local o perfil comercial al que pertenece el scanner',
    });
  }

  async listForProducer(user: AuthUser): Promise<ScannerAccountsListResponse> {
    if (user.role !== Role.ADMIN && !(await this.profiles.hasProducerAccess(user.tenantId, user.id))) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }

    const profileIds = await this.getManagedProducerProfileIds(user.tenantId, user.id);
    if (profileIds.length === 0 && user.role !== Role.ADMIN) {
      return { data: [] };
    }

    return this.listRows({
      tenantId: user.tenantId,
      parentProfileType: ScannerParentProfileType.PRODUCER,
      ...(user.role === Role.ADMIN ? {} : { parentProfileId: { in: profileIds } }),
    });
  }

  private async getAccountForParentManagement(
    tenantId: string,
    userId: string,
    userRole: string,
    accountId: string,
    expectedType: ScannerParentProfileType,
  ) {
    const row = await this.prisma.scannerAccount.findFirst({
      where: { id: accountId, tenantId, parentProfileType: expectedType },
      include: {
        scannerUser: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
            status: true,
            role: true,
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Scanner account not found',
      });
    }
    await this.assertParentProfileAccess(
      tenantId,
      userId,
      userRole,
      expectedType,
      row.parentProfileId,
    );
    return row;
  }

  private async createScannerForParent(
    actor: AuthUser,
    parentProfileType: ScannerParentProfileType,
    body: CreateScannerUserBody,
  ): Promise<CreateScannerUserResponse> {
    if (actor.role === Role.SCANNER) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Scanner users cannot create other scanners',
      });
    }

    const parentProfileId = await this.resolvePortalParentProfileId(
      actor.tenantId,
      actor.id,
      parentProfileType,
      body.parentProfileId,
    );
    await this.assertParentProfileAccess(
      actor.tenantId,
      actor.id,
      actor.role,
      parentProfileType,
      parentProfileId,
    );
    await this.assertParentProfileExists(actor.tenantId, parentProfileType, parentProfileId);

    const username = body.username;
    const existingUsername = await this.prisma.user.findFirst({
      where: { username, deletedAt: null },
    });
    if (existingUsername) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'Ya existe un usuario con ese nombre',
      });
    }

    let temporaryPassword: string | undefined;
    const plainPassword = body.password ?? (temporaryPassword = generateTemporaryPassword());
    const firstName = body.firstName?.trim() || username;
    const lastName = body.lastName?.trim() || '';

    const row = await this.prisma.$transaction(async (tx) => {
      const scannerUser = await tx.user.create({
        data: {
          tenantId: actor.tenantId,
          username,
          email: null,
          firstName,
          lastName,
          role: PrismaRole.SCANNER,
          status: UserStatus.ACTIVE,
          passwordHash: hashPassword(plainPassword),
        },
      });

      return tx.scannerAccount.create({
        data: {
          tenantId: actor.tenantId,
          scannerUserId: scannerUser.id,
          parentUserId: actor.id,
          parentProfileType,
          parentProfileId,
        },
        include: {
          scannerUser: {
            select: {
              id: true,
              email: true,
            username: true,
              firstName: true,
              lastName: true,
              status: true,
              role: true,
            },
          },
        },
      });
    });

    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.SCANNER_ACCOUNT_LINKED,
      entityType: 'ScannerAccount',
      entityId: row.id,
      after: {
        scannerUserId: row.scannerUserId,
        parentProfileType: row.parentProfileType,
        parentProfileId: row.parentProfileId,
        source: 'portal_create',
      },
    });

    return {
      ...this.mapRow(row),
      ...(temporaryPassword ? { temporaryPassword } : {}),
    };
  }

  async createForProducer(
    actor: AuthUser,
    body: CreateScannerUserBody,
  ): Promise<CreateScannerUserResponse> {
    const managedIds = await this.getManagedProducerProfileIds(actor.tenantId, actor.id);
    if (managedIds.length === 0) {
      throw this.portalParentProfileNotFound(ScannerParentProfileType.PRODUCER);
    }
    if (
      actor.role !== Role.ADMIN &&
      !(await this.profiles.hasProducerAccess(actor.tenantId, actor.id))
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }
    return this.createScannerForParent(actor, ScannerParentProfileType.PRODUCER, body);
  }

  async createForGastro(
    actor: AuthUser,
    body: CreateScannerUserBody,
  ): Promise<CreateScannerUserResponse> {
    const managedIds = await this.getManagedGastroProfileIds(actor.tenantId, actor.id);
    if (managedIds.length === 0) {
      throw this.portalParentProfileNotFound(ScannerParentProfileType.GASTRO);
    }
    if (
      actor.role !== Role.ADMIN &&
      !(await this.profiles.hasGastroAccess(actor.tenantId, actor.id))
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }
    return this.createScannerForParent(actor, ScannerParentProfileType.GASTRO, body);
  }

  private async setAccountActive(
    actor: AuthUser,
    accountId: string,
    expectedType: ScannerParentProfileType,
    isActive: boolean,
  ): Promise<ScannerAccountSummary> {
    const row = await this.getAccountForParentManagement(
      actor.tenantId,
      actor.id,
      actor.role,
      accountId,
      expectedType,
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const account = await tx.scannerAccount.update({
        where: { id: row.id },
        data: { isActive },
        include: {
          scannerUser: {
            select: {
              id: true,
              email: true,
            username: true,
              firstName: true,
              lastName: true,
              status: true,
              role: true,
            },
          },
        },
      });

      await tx.user.update({
        where: { id: row.scannerUserId },
        data: { status: isActive ? UserStatus.ACTIVE : UserStatus.SUSPENDED },
      });

      if (!isActive) {
        await revokeAllUserSessionsInDb(
          tx,
          row.scannerUserId,
          AUTH_SESSION_REVOKE_REASONS.SCANNER_DEACTIVATED,
        );
      }

      return account;
    });

    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: isActive
        ? AuditAction.SCANNER_ACCOUNT_ACTIVATED
        : AuditAction.SCANNER_ACCOUNT_DEACTIVATED,
      entityType: 'ScannerAccount',
      entityId: updated.id,
      before: { isActive: row.isActive, userStatus: row.scannerUser.status },
      after: { isActive: updated.isActive, userStatus: isActive ? 'ACTIVE' : 'SUSPENDED' },
    });

    return this.mapRow(updated);
  }

  async updateProducerAccountStatus(
    actor: AuthUser,
    accountId: string,
    isActive: boolean,
  ): Promise<ScannerAccountSummary> {
    return this.setAccountActive(
      actor,
      accountId,
      ScannerParentProfileType.PRODUCER,
      isActive,
    );
  }

  async updateGastroAccountStatus(
    actor: AuthUser,
    accountId: string,
    isActive: boolean,
  ): Promise<ScannerAccountSummary> {
    return this.setAccountActive(actor, accountId, ScannerParentProfileType.GASTRO, isActive);
  }

  async resetProducerPassword(
    actor: AuthUser,
    accountId: string,
    body: ResetScannerPasswordBody,
  ): Promise<ResetScannerPasswordResponse> {
    return this.resetPasswordForParent(
      actor,
      accountId,
      ScannerParentProfileType.PRODUCER,
      body,
    );
  }

  async resetGastroPassword(
    actor: AuthUser,
    accountId: string,
    body: ResetScannerPasswordBody,
  ): Promise<ResetScannerPasswordResponse> {
    return this.resetPasswordForParent(actor, accountId, ScannerParentProfileType.GASTRO, body);
  }

  private async resetPasswordForParent(
    actor: AuthUser,
    accountId: string,
    expectedType: ScannerParentProfileType,
    body: ResetScannerPasswordBody,
  ): Promise<ResetScannerPasswordResponse> {
    const row = await this.getAccountForParentManagement(
      actor.tenantId,
      actor.id,
      actor.role,
      accountId,
      expectedType,
    );

    let temporaryPassword: string | undefined;
    const plainPassword = body.password ?? (temporaryPassword = generateTemporaryPassword());

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: row.scannerUserId },
        data: { passwordHash: hashPassword(plainPassword) },
      });
      await revokeAllUserSessionsInDb(
        tx,
        row.scannerUserId,
        AUTH_SESSION_REVOKE_REASONS.PASSWORD_RESET,
      );
    });

    const refreshed = await this.prisma.scannerAccount.findUniqueOrThrow({
      where: { id: row.id },
      include: {
        scannerUser: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
            status: true,
            role: true,
          },
        },
      },
    });

    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.SCANNER_PASSWORD_RESET,
      entityType: 'ScannerAccount',
      entityId: row.id,
      metadata: { scannerUserId: row.scannerUserId },
    });

    return {
      account: this.mapRow(refreshed),
      ...(temporaryPassword ? { temporaryPassword } : {}),
    };
  }

  async listForGastro(user: AuthUser): Promise<ScannerAccountsListResponse> {
    if (user.role !== Role.ADMIN && !(await this.profiles.hasGastroAccess(user.tenantId, user.id))) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Insufficient permissions',
      });
    }

    const profileIds = await this.getManagedGastroProfileIds(user.tenantId, user.id);
    if (profileIds.length === 0 && user.role !== Role.ADMIN) {
      return { data: [] };
    }

    return this.listRows({
      tenantId: user.tenantId,
      parentProfileType: ScannerParentProfileType.GASTRO,
      ...(user.role === Role.ADMIN ? {} : { parentProfileId: { in: profileIds } }),
    });
  }

  async listForAdmin(
    tenantId: string,
    query: AdminScannerAccountsListQuery,
  ): Promise<ScannerAccountsListResponse> {
    const where: Prisma.ScannerAccountWhereInput = { tenantId };
    if (query.parentProfileType) where.parentProfileType = query.parentProfileType;
    if (query.parentProfileId) where.parentProfileId = query.parentProfileId;
    return this.listRows(where);
  }

  async getSelfForScanner(user: AuthUser): Promise<ScannerAccountSelfResponse | null> {
    if (user.role !== Role.SCANNER && user.role !== Role.ADMIN) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Scanner account required',
      });
    }

    const row = await this.prisma.scannerAccount.findFirst({
      where: { tenantId: user.tenantId, scannerUserId: user.id },
    });
    if (!row) return null;

    const parentDisplayName = await this.resolveParentDisplayName(
      user.tenantId,
      row.parentProfileType,
      row.parentProfileId,
    );

    return {
      id: row.id,
      tenantId: row.tenantId,
      parentProfileType: row.parentProfileType,
      parentProfileId: row.parentProfileId,
      parentDisplayName,
      isActive: row.isActive,
    };
  }

  private async resolveParentDisplayName(
    tenantId: string,
    type: ScannerParentProfileType,
    profileId: string,
  ): Promise<string | null> {
    switch (type) {
      case ScannerParentProfileType.PRODUCER: {
        const p = await this.prisma.producerProfile.findFirst({
          where: { id: profileId, tenantId },
          select: { displayName: true },
        });
        return p?.displayName ?? null;
      }
      case ScannerParentProfileType.GASTRO: {
        const p = await this.prisma.gastroProfile.findFirst({
          where: { id: profileId, tenantId },
          select: { displayName: true },
        });
        return p?.displayName ?? null;
      }
      case ScannerParentProfileType.EXCURSION_OPERATOR: {
        const p = await this.prisma.excursionOperator.findFirst({
          where: { id: profileId, tenantId },
          select: { name: true },
        });
        return p?.name ?? null;
      }
      case ScannerParentProfileType.RENTAL_LOCATION: {
        const p = await this.prisma.rentalLocation.findFirst({
          where: { id: profileId, tenantId },
          select: { name: true },
        });
        return p?.name ?? null;
      }
      default:
        return null;
    }
  }

  async linkScannerAccountAdmin(
    actor: AuthUser,
    body: LinkScannerAccountBody,
  ): Promise<ScannerAccountSummary> {
    const parentType = body.parentProfileType as ScannerParentProfileType;
    await this.assertParentProfileExists(actor.tenantId, parentType, body.parentProfileId);

    const scannerUser = await this.prisma.user.findFirst({
      where: {
        id: body.scannerUserId,
        tenantId: actor.tenantId,
        deletedAt: null,
      },
    });
    if (!scannerUser) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Scanner user not found',
      });
    }
    if (scannerUser.role !== PrismaRole.SCANNER) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'User must have SCANNER role',
      });
    }
    if (scannerUser.status !== UserStatus.ACTIVE) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'Scanner user must be active',
      });
    }

    const existing = await this.prisma.scannerAccount.findUnique({
      where: { scannerUserId: body.scannerUserId },
    });
    if (existing) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'Scanner user is already linked to a parent account',
      });
    }

    const row = await this.prisma.scannerAccount.create({
      data: {
        tenantId: actor.tenantId,
        scannerUserId: body.scannerUserId,
        parentUserId: actor.id,
        parentProfileType: parentType,
        parentProfileId: body.parentProfileId,
      },
      include: {
        scannerUser: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
            status: true,
            role: true,
          },
        },
      },
    });

    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.SCANNER_ACCOUNT_LINKED,
      entityType: 'ScannerAccount',
      entityId: row.id,
      after: {
        scannerUserId: row.scannerUserId,
        parentProfileType: row.parentProfileType,
        parentProfileId: row.parentProfileId,
      },
    });

    return this.mapRow(row);
  }

  /** Used by scanner validation (Slice 5.7) — returns null if unlinked or inactive. */
  async getActiveAccountForScanner(
    tenantId: string,
    scannerUserId: string,
  ): Promise<{
    parentProfileType: SharedScannerParentProfileType;
    parentProfileId: string;
  } | null> {
    const row = await this.prisma.scannerAccount.findFirst({
      where: {
        tenantId,
        scannerUserId,
        isActive: true,
        scannerUser: { status: UserStatus.ACTIVE, role: PrismaRole.SCANNER, deletedAt: null },
      },
    });
    if (!row) return null;
    return {
      parentProfileType: row.parentProfileType,
      parentProfileId: row.parentProfileId,
    };
  }

  private scannerScopeForbidden(): ForbiddenException {
    return new ForbiddenException({
      code: ErrorCode.FORBIDDEN,
      message: 'No tenés permiso para escanear en este contexto',
    });
  }

  private scannerInactiveForbidden(): ForbiddenException {
    return new ForbiddenException({
      code: 'SCANNER_INACTIVE',
      message: 'La cuenta scanner está inactiva',
    });
  }

  /** Throws if scanner user has no active linked account (Slice 5.7). */
  async requireActiveAccountForScanning(
    tenantId: string,
    scannerUserId: string,
  ): Promise<{
    parentProfileType: SharedScannerParentProfileType;
    parentProfileId: string;
  }> {
    const linked = await this.prisma.scannerAccount.findFirst({
      where: { tenantId, scannerUserId },
      select: { isActive: true, parentProfileType: true, parentProfileId: true },
    });
    if (!linked) throw this.scannerScopeForbidden();
    if (!linked.isActive) throw this.scannerInactiveForbidden();
    return {
      parentProfileType: linked.parentProfileType as SharedScannerParentProfileType,
      parentProfileId: linked.parentProfileId,
    };
  }

  private scannerEventUnavailableForbidden(): ForbiddenException {
    return new ForbiddenException({
      code: ErrorCode.FORBIDDEN,
      message: 'Este evento ya no está disponible para escanear',
    });
  }

  async assertScannerCanAccessEvent(
    tenantId: string,
    scannerUserId: string,
    eventId: string,
  ): Promise<void> {
    const account = await this.requireActiveAccountForScanning(tenantId, scannerUserId);
    if (account.parentProfileType !== ScannerParentProfileType.PRODUCER) {
      throw this.scannerScopeForbidden();
    }
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, tenantId, deletedAt: null },
      select: {
        producerProfileId: true,
        status: true,
        startAt: true,
        endAt: true,
        category: true,
        occurrences: {
          where: { status: { not: 'CANCELLED' } },
          select: { startAt: true, endAt: true, status: true },
        },
      },
    });
    if (!event?.producerProfileId || event.producerProfileId !== account.parentProfileId) {
      throw this.scannerScopeForbidden();
    }
    if (event.status !== 'APPROVED') {
      throw this.scannerEventUnavailableForbidden();
    }
    if (!isEventScannableForScanner(event, event.occurrences)) {
      throw this.scannerEventUnavailableForbidden();
    }
  }

  async assertScannerCanAccessGastroDiscount(
    tenantId: string,
    scannerUserId: string,
    discountId: string,
  ): Promise<void> {
    const account = await this.requireActiveAccountForScanning(tenantId, scannerUserId);
    if (account.parentProfileType !== ScannerParentProfileType.GASTRO) {
      throw this.scannerScopeForbidden();
    }
    const discount = await this.prisma.gastroDiscount.findFirst({
      where: { id: discountId, tenantId },
      select: { gastroProfileId: true },
    });
    if (
      !discount ||
      !scannerGastroDiscountMatchesParentProfile(
        account.parentProfileId,
        discount.gastroProfileId,
      )
    ) {
      throw this.scannerScopeForbidden();
    }
  }

  async assertScannerCanAccessActivityCoupon(
    tenantId: string,
    scannerUserId: string,
    couponId: string,
  ): Promise<void> {
    const account = await this.requireActiveAccountForScanning(tenantId, scannerUserId);
    if (account.parentProfileType !== ScannerParentProfileType.EXCURSION_OPERATOR) {
      throw this.scannerScopeForbidden();
    }
    const coupon = await this.prisma.activityCoupon.findFirst({
      where: { id: couponId, tenantId },
      select: {
        tenantId: true,
        excursionOperatorId: true,
        event: { select: { category: true } },
      },
    });
    if (
      !coupon ||
      !canScannerAccessActivityCoupon({
        scannerParentType: account.parentProfileType,
        scannerParentProfileId: account.parentProfileId,
        scannerTenantId: tenantId,
        couponTenantId: coupon.tenantId,
        couponExcursionOperatorId: coupon.excursionOperatorId,
        eventCategory: coupon.event.category,
      })
    ) {
      throw this.scannerScopeForbidden();
    }
  }

  async getScanTargetsForScanner(user: AuthUser): Promise<ScannerScanTargetsResponse> {
    if (user.role !== Role.SCANNER) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Scanner role required',
      });
    }

    const account = await this.requireActiveAccountForScanning(user.tenantId, user.id);
    const parentDisplayName = await this.resolveParentDisplayName(
      user.tenantId,
      account.parentProfileType as ScannerParentProfileType,
      account.parentProfileId,
    );

    if (account.parentProfileType === ScannerParentProfileType.PRODUCER) {
      const now = new Date();
      const rawEvents = await this.prisma.event.findMany({
        where: {
          tenantId: user.tenantId,
          deletedAt: null,
          producerProfileId: account.parentProfileId,
          status: 'APPROVED',
          ticketTypes: { some: {} },
        },
        select: {
          id: true,
          title: true,
          startAt: true,
          endAt: true,
          city: true,
          category: true,
          status: true,
          occurrences: {
            where: { status: { not: 'CANCELLED' } },
            select: { startAt: true, endAt: true, status: true },
          },
          _count: {
            select: {
              tickets: { where: { status: 'VALID' } },
              ticketScanLogs: true,
            },
          },
        },
        orderBy: [{ startAt: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      });

      const events = rawEvents.filter((e) => isEventScannableForScanner(e, e.occurrences, now));

      return {
        parentProfileType: account.parentProfileType,
        parentProfileId: account.parentProfileId,
        parentDisplayName,
        events: events.map((e) => ({
          id: e.id,
          title: e.title,
          startAt: e.startAt?.toISOString() ?? null,
          city: e.city,
          status: e.status,
          ticketsValid: e._count.tickets,
          scanCount: e._count.ticketScanLogs,
        })),
        discounts: [],
      };
    }

    if (account.parentProfileType === ScannerParentProfileType.GASTRO) {
      const now = new Date();
      const discounts = await this.prisma.gastroDiscount.findMany({
        where: {
          tenantId: user.tenantId,
          gastroProfileId: account.parentProfileId,
          status: { in: ['ACTIVE', 'APPROVED'] },
          OR: [{ validTo: null }, { validTo: { gte: now } }],
        },
        select: {
          id: true,
          displayTitle: true,
          code: true,
          status: true,
          validFrom: true,
          validTo: true,
          _count: { select: { validations: true } },
        },
        orderBy: [{ validTo: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      });

      return {
        parentProfileType: account.parentProfileType,
        parentProfileId: account.parentProfileId,
        parentDisplayName,
        events: [],
        discounts: discounts.map((d) => ({
          id: d.id,
          title: d.displayTitle?.trim() || d.code,
          status: d.status,
          validFrom: d.validFrom?.toISOString() ?? null,
          validTo: d.validTo?.toISOString() ?? null,
          validationCount: d._count.validations,
        })),
      };
    }

    if (account.parentProfileType === ScannerParentProfileType.EXCURSION_OPERATOR) {
      const now = new Date();
      const coupons = await this.prisma.activityCoupon.findMany({
        where: {
          tenantId: user.tenantId,
          excursionOperatorId: account.parentProfileId,
          archivedAt: null,
          status: { in: ['ACTIVE', 'APPROVED'] },
          event: {
            deletedAt: null,
            category: ACTIVITY_COUPON_EVENT_CATEGORY,
          },
          OR: [{ validTo: null }, { validTo: { gte: now } }],
        },
        select: {
          id: true,
          title: true,
          status: true,
          validFrom: true,
          validTo: true,
          _count: { select: { validations: true } },
        },
        orderBy: [{ validTo: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      });
      return {
        parentProfileType: account.parentProfileType,
        parentProfileId: account.parentProfileId,
        parentDisplayName,
        events: [],
        discounts: coupons.map((d) => ({
          id: d.id,
          title: d.title,
          status: d.status,
          validFrom: d.validFrom?.toISOString() ?? null,
          validTo: d.validTo?.toISOString() ?? null,
          validationCount: d._count.validations,
        })),
      };
    }

    return {
      parentProfileType: account.parentProfileType,
      parentProfileId: account.parentProfileId,
      parentDisplayName,
      events: [],
      discounts: [],
    };
  }
}
