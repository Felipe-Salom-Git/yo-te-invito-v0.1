import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditAction, Prisma, Role as PrismaRole, UserStatus } from '@prisma/client';
import {
  AUTH_SESSION_REVOKE_REASONS,
  ErrorCode,
  type CreateMarketingStaffBody,
  type MarketingStaffCredentialResponse,
  type MarketingStaffListQuery,
  type MarketingStaffListResponse,
  type MarketingStaffSummary,
  type ResetMarketingStaffPasswordBody,
  type RevokeMarketingStaffBody,
  type UpdateMarketingStaffBody,
} from '@yo-te-invito/shared';
import { revokeAllUserSessionsInDb } from '../../auth/auth-session-revoke.util';
import { hashPassword } from '../../common/password.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  buildStaffListWhere,
  generateStaffPassword,
  staffStateOf,
  toStaffSummary,
  type StaffAccountWithUser,
} from './marketing-staff.util';

export type StaffActor = { id: string; tenantId: string; role: string };

const ACCOUNT_INCLUDE = {
  user: {
    select: { username: true, firstName: true, lastName: true, status: true, deletedAt: true },
  },
} satisfies Prisma.MarketingStaffAccountInclude;

/**
 * M1-S3 — ADMIN-only lifecycle of internal MARKETING staff accounts (D-MKT-8).
 * Ciclo de vida de cuentas internas MARKETING, solo ADMIN.
 *
 * Invariants / Invariantes:
 * - Only NEW accounts are created; an existing user is never converted.
 * - The tenant ALWAYS comes from the authenticated ADMIN; a target outside it is "not found".
 * - Passwords: only the scrypt hash is stored; clear text is never logged nor audited.
 * - States: ACTIVE ⇄ SUSPENDED; REVOKED and DELETED are permanent. Revocation never changes the role.
 * - Deletion is logical: the username is released (null) and history/audit are preserved.
 */
@Injectable()
export class AdminMarketingStaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string, query: MarketingStaffListQuery): Promise<MarketingStaffListResponse> {
    const where = buildStaffListWhere(tenantId, query);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.marketingStaffAccount.count({ where }),
      this.prisma.marketingStaffAccount.findMany({
        where,
        include: ACCOUNT_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      items: rows.map(toStaffSummary),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit) || 1,
      },
    };
  }

  async getOne(tenantId: string, userId: string): Promise<MarketingStaffSummary> {
    return toStaffSummary(await this.findAccount(tenantId, userId));
  }

  async create(actor: StaffActor, body: CreateMarketingStaffBody): Promise<MarketingStaffCredentialResponse> {
    // Username is globally unique INCLUDING soft-deleted rows (deleted accounts have it released to null).
    const taken = await this.prisma.user.findFirst({ where: { username: body.username }, select: { id: true } });
    if (taken) throw this.usernameTaken();

    const generated = body.password ? undefined : generateStaffPassword();
    const plain = body.password ?? generated!;
    const now = new Date();

    let account: StaffAccountWithUser;
    try {
      account = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            tenantId: actor.tenantId,
            username: body.username,
            email: null,
            firstName: body.firstName,
            lastName: body.lastName,
            role: PrismaRole.MARKETING,
            status: UserStatus.ACTIVE,
            passwordHash: hashPassword(plain),
            // Administrative enablement only: there is no email, so this is NOT proof of ownership.
            emailVerified: now,
          },
          select: { id: true },
        });
        return tx.marketingStaffAccount.create({
          data: {
            tenantId: actor.tenantId,
            userId: user.id,
            createdByUserId: actor.id,
            adminEnabledAt: now,
            adminEnabledByUserId: actor.id,
          },
          include: ACCOUNT_INCLUDE,
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw this.usernameTaken();
      }
      throw error;
    }

    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.MARKETING_USER_CREATED,
      entityType: 'MarketingStaffAccount',
      entityId: account.userId,
      after: { username: body.username, firstName: body.firstName, lastName: body.lastName },
      metadata: {
        accountId: account.id,
        emailVerification: 'ADMIN_ENABLED_NOT_OWNERSHIP_PROOF',
        passwordSource: generated ? 'GENERATED' : 'ADMIN_DEFINED',
      },
    });
    return { ...toStaffSummary(account), ...(generated ? { generatedPassword: generated } : {}) };
  }

  async update(actor: StaffActor, userId: string, body: UpdateMarketingStaffBody): Promise<MarketingStaffSummary> {
    const account = await this.findAccount(actor.tenantId, userId);
    this.assertState(account, ['ACTIVE', 'SUSPENDED'], 'Solo se pueden editar cuentas activas o suspendidas');
    const before = { firstName: account.user.firstName, lastName: account.user.lastName };
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
        ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
      },
    });
    const fresh = await this.findAccount(actor.tenantId, userId);
    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.MARKETING_USER_UPDATED,
      entityType: 'MarketingStaffAccount',
      entityId: userId,
      before,
      after: { firstName: fresh.user.firstName, lastName: fresh.user.lastName },
    });
    return toStaffSummary(fresh);
  }

  suspend(actor: StaffActor, userId: string) {
    return this.transition(actor, userId, {
      from: ['ACTIVE'],
      message: 'Solo una cuenta activa se puede suspender',
      action: AuditAction.MARKETING_USER_DEACTIVATED,
      apply: async (tx, now) => {
        await tx.user.update({ where: { id: userId }, data: { status: UserStatus.SUSPENDED } });
        await revokeAllUserSessionsInDb(tx, userId, AUTH_SESSION_REVOKE_REASONS.USER_SUSPENDED, now);
      },
    });
  }

  reactivate(actor: StaffActor, userId: string) {
    return this.transition(actor, userId, {
      from: ['SUSPENDED'],
      message: 'Solo una cuenta suspendida se puede reactivar (revocada y eliminada son permanentes)',
      action: AuditAction.MARKETING_USER_ACTIVATED,
      apply: async (tx) => {
        await tx.user.update({ where: { id: userId }, data: { status: UserStatus.ACTIVE } });
      },
    });
  }

  revoke(actor: StaffActor, userId: string, body: RevokeMarketingStaffBody) {
    return this.transition(actor, userId, {
      from: ['ACTIVE', 'SUSPENDED'],
      message: 'La cuenta ya está revocada o eliminada',
      action: AuditAction.MARKETING_ACCESS_REVOKED,
      metadata: { reason: body.reason ?? null },
      apply: async (tx, now) => {
        // The role stays MARKETING (never converted to USER); status SUSPENDED also denies any status check.
        await tx.marketingStaffAccount.update({
          where: { userId },
          data: {
            accessRevokedAt: now,
            accessRevokedByUserId: actor.id,
            accessRevokedReason: body.reason ?? null,
          },
        });
        await tx.user.update({ where: { id: userId }, data: { status: UserStatus.SUSPENDED } });
        await revokeAllUserSessionsInDb(tx, userId, AUTH_SESSION_REVOKE_REASONS.ADMIN_REVOKED, now);
      },
    });
  }

  async resetPassword(
    actor: StaffActor,
    userId: string,
    body: ResetMarketingStaffPasswordBody,
  ): Promise<MarketingStaffCredentialResponse> {
    const account = await this.findAccount(actor.tenantId, userId);
    this.assertState(account, ['ACTIVE', 'SUSPENDED'], 'No se puede cambiar la contraseña de una cuenta revocada o eliminada');
    const generated = body.password ? undefined : generateStaffPassword();
    const plain = body.password ?? generated!;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash: hashPassword(plain) } });
      await revokeAllUserSessionsInDb(tx, userId, AUTH_SESSION_REVOKE_REASONS.PASSWORD_RESET);
    });
    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.MARKETING_USER_PASSWORD_SET,
      entityType: 'MarketingStaffAccount',
      entityId: userId,
      metadata: { passwordSource: generated ? 'GENERATED' : 'ADMIN_DEFINED', sessionsRevoked: true },
    });
    return { ...toStaffSummary(await this.findAccount(actor.tenantId, userId)), ...(generated ? { generatedPassword: generated } : {}) };
  }

  /** Logical delete: history and audit are preserved; the username is released for reuse. */
  async remove(actor: StaffActor, userId: string): Promise<MarketingStaffSummary> {
    const account = await this.findAccount(actor.tenantId, userId);
    this.assertState(account, ['ACTIVE', 'SUSPENDED', 'REVOKED'], 'La cuenta ya está eliminada');
    const before = {
      username: account.user.username,
      firstName: account.user.firstName,
      lastName: account.user.lastName,
      state: staffStateOf(account),
    };
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { status: UserStatus.DELETED, deletedAt: now, passwordHash: null, username: null, sessionsRevokedAt: now },
      });
      await revokeAllUserSessionsInDb(tx, userId, AUTH_SESSION_REVOKE_REASONS.USER_DELETED, now);
    });
    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: AuditAction.MARKETING_USER_DELETED,
      entityType: 'MarketingStaffAccount',
      entityId: userId,
      before,
      after: { state: 'DELETED', usernameReleased: true },
      metadata: { accountId: account.id },
    });
    return toStaffSummary(await this.findAccount(actor.tenantId, userId));
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  private async transition(
    actor: StaffActor,
    userId: string,
    spec: {
      from: Array<ReturnType<typeof staffStateOf>>;
      message: string;
      action: AuditAction;
      metadata?: Record<string, unknown>;
      apply: (tx: Prisma.TransactionClient, now: Date) => Promise<void>;
    },
  ): Promise<MarketingStaffSummary> {
    const account = await this.findAccount(actor.tenantId, userId);
    this.assertState(account, spec.from, spec.message);
    const before = { state: staffStateOf(account) };
    const now = new Date();
    await this.prisma.$transaction(async (tx) => spec.apply(tx, now));
    const fresh = await this.findAccount(actor.tenantId, userId);
    await this.audit.logAction({
      tenantId: actor.tenantId,
      actorId: actor.id,
      actorRole: actor.role,
      action: spec.action,
      entityType: 'MarketingStaffAccount',
      entityId: userId,
      before,
      after: { state: staffStateOf(fresh) },
      ...(spec.metadata ? { metadata: spec.metadata } : {}),
    });
    return toStaffSummary(fresh);
  }

  /** Tenant-scoped lookup; a staff account of another tenant is reported as not found. */
  private async findAccount(tenantId: string, userId: string): Promise<StaffAccountWithUser> {
    const account = await this.prisma.marketingStaffAccount.findFirst({
      where: { userId, tenantId, user: { role: PrismaRole.MARKETING } },
      include: ACCOUNT_INCLUDE,
    });
    if (!account) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Marketing staff account not found' });
    }
    return account;
  }

  private assertState(account: StaffAccountWithUser, allowed: string[], message: string) {
    if (!allowed.includes(staffStateOf(account))) {
      throw new ConflictException({ code: ErrorCode.CONFLICT, message });
    }
  }

  private usernameTaken() {
    return new ConflictException({ code: ErrorCode.CONFLICT, message: 'Ya existe un usuario con ese nombre' });
  }
}
