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
  type MarketingStaffAccessState,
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
import { writeStaffAudit } from './marketing-staff-audit.util';
import {
  buildStaffListWhere,
  generateStaffPassword,
  staffStateOf,
  toStaffSummary,
  type StaffAccountWithUser,
} from './marketing-staff.util';

export type StaffActor = { id: string; tenantId: string; role: string };

type Tx = Prisma.TransactionClient;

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
 * - Every state change runs under a row lock on the staff account and RE-VALIDATES the state inside the
 *   transaction, so concurrent operations cannot resurrect a REVOKED/DELETED account (M1 audit M-2).
 * - ATOMICITY (M1.1-S3): the audit row is written INSIDE the same transaction as the state change. If the audit
 *   write fails, everything rolls back: an error response always means "nothing happened", and a generated password
 *   is only ever returned after the commit. A lost response after a successful commit is recovered by resetting the
 *   password (a new one is generated and every session is revoked).
 *   Atomicidad: la auditoría se escribe en la misma transacción; un error siempre significa «no pasó nada».
 */
@Injectable()
export class AdminMarketingStaffService {
  constructor(private readonly prisma: PrismaService) {}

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
    return toStaffSummary(await this.findAccount(this.prisma, tenantId, userId));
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
        const created = await tx.marketingStaffAccount.create({
          data: {
            tenantId: actor.tenantId,
            userId: user.id,
            createdByUserId: actor.id,
            adminEnabledAt: now,
            adminEnabledByUserId: actor.id,
          },
          include: ACCOUNT_INCLUDE,
        });
        await writeStaffAudit(tx, {
          tenantId: actor.tenantId,
          actor,
          action: AuditAction.MARKETING_USER_CREATED,
          entityId: user.id,
          after: { username: body.username, firstName: body.firstName, lastName: body.lastName },
          metadata: {
            accountId: created.id,
            emailVerification: 'ADMIN_ENABLED_NOT_OWNERSHIP_PROOF',
            passwordSource: generated ? 'GENERATED' : 'ADMIN_DEFINED',
          },
        });
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw this.usernameTaken();
      }
      throw error;
    }

    // Only after the commit is the generated password disclosed (once).
    return { ...toStaffSummary(account), ...(generated ? { generatedPassword: generated } : {}) };
  }

  async update(actor: StaffActor, userId: string, body: UpdateMarketingStaffBody): Promise<MarketingStaffSummary> {
    const fresh = await this.withLockedAccount(actor.tenantId, userId, async (tx, account) => {
      this.assertState(account, ['ACTIVE', 'SUSPENDED'], 'Solo se pueden editar cuentas activas o suspendidas');
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
          ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
        },
      });
      const updated = await this.findAccount(tx, actor.tenantId, userId);
      await writeStaffAudit(tx, {
        tenantId: actor.tenantId,
        actor,
        action: AuditAction.MARKETING_USER_UPDATED,
        entityId: userId,
        before: { firstName: account.user.firstName, lastName: account.user.lastName },
        after: { firstName: updated.user.firstName, lastName: updated.user.lastName },
      });
      return updated;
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

  /**
   * Sets a new password (ADMIN-defined or generated). It is also the safe recovery path when the response of a
   * successful create/reset was lost: a new password is generated and every existing session is revoked.
   */
  async resetPassword(
    actor: StaffActor,
    userId: string,
    body: ResetMarketingStaffPasswordBody,
  ): Promise<MarketingStaffCredentialResponse> {
    const generated = body.password ? undefined : generateStaffPassword();
    const plain = body.password ?? generated!;
    const fresh = await this.withLockedAccount(actor.tenantId, userId, async (tx, account) => {
      this.assertState(account, ['ACTIVE', 'SUSPENDED'], 'No se puede cambiar la contraseña de una cuenta revocada o eliminada');
      await tx.user.update({ where: { id: userId }, data: { passwordHash: hashPassword(plain) } });
      await revokeAllUserSessionsInDb(tx, userId, AUTH_SESSION_REVOKE_REASONS.PASSWORD_RESET);
      await writeStaffAudit(tx, {
        tenantId: actor.tenantId,
        actor,
        action: AuditAction.MARKETING_USER_PASSWORD_SET,
        entityId: userId,
        metadata: { passwordSource: generated ? 'GENERATED' : 'ADMIN_DEFINED', sessionsRevoked: true },
      });
      return this.findAccount(tx, actor.tenantId, userId);
    });
    return { ...toStaffSummary(fresh), ...(generated ? { generatedPassword: generated } : {}) };
  }

  /** Logical delete: history and audit are preserved; the username is released for reuse. */
  async remove(actor: StaffActor, userId: string): Promise<MarketingStaffSummary> {
    const now = new Date();
    const fresh = await this.withLockedAccount(actor.tenantId, userId, async (tx, account) => {
      this.assertState(account, ['ACTIVE', 'SUSPENDED', 'REVOKED'], 'La cuenta ya está eliminada');
      const before = {
        username: account.user.username,
        firstName: account.user.firstName,
        lastName: account.user.lastName,
        state: staffStateOf(account),
      };
      await tx.user.update({
        where: { id: userId },
        data: { status: UserStatus.DELETED, deletedAt: now, passwordHash: null, username: null, sessionsRevokedAt: now },
      });
      await revokeAllUserSessionsInDb(tx, userId, AUTH_SESSION_REVOKE_REASONS.USER_DELETED, now);
      await writeStaffAudit(tx, {
        tenantId: actor.tenantId,
        actor,
        action: AuditAction.MARKETING_USER_DELETED,
        entityId: userId,
        before,
        after: { state: 'DELETED', usernameReleased: true },
        metadata: { accountId: account.id },
      });
      return this.findAccount(tx, actor.tenantId, userId);
    });
    return toStaffSummary(fresh);
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  private async transition(
    actor: StaffActor,
    userId: string,
    spec: {
      from: MarketingStaffAccessState[];
      message: string;
      action: AuditAction;
      metadata?: Record<string, unknown>;
      apply: (tx: Tx, now: Date) => Promise<void>;
    },
  ): Promise<MarketingStaffSummary> {
    const now = new Date();
    const fresh = await this.withLockedAccount(actor.tenantId, userId, async (tx, account) => {
      this.assertState(account, spec.from, spec.message);
      const stateBefore = staffStateOf(account);
      await spec.apply(tx, now);
      const updated = await this.findAccount(tx, actor.tenantId, userId);
      await writeStaffAudit(tx, {
        tenantId: actor.tenantId,
        actor,
        action: spec.action,
        entityId: userId,
        before: { state: stateBefore },
        after: { state: staffStateOf(updated) },
        ...(spec.metadata ? { metadata: spec.metadata } : {}),
      });
      return updated;
    });
    return toStaffSummary(fresh);
  }

  /**
   * Runs `fn` in a transaction holding a row lock on the staff account, with the account re-read AFTER the
   * lock is acquired (READ COMMITTED sees the latest committed state). Serializes concurrent operations.
   */
  private async withLockedAccount<T>(
    tenantId: string,
    userId: string,
    fn: (tx: Tx, account: StaffAccountWithUser) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "MarketingStaffAccount"
        WHERE "userId" = ${userId} AND "tenantId" = ${tenantId}
        FOR UPDATE
      `;
      const account = await this.findAccount(tx, tenantId, userId);
      return fn(tx, account);
    });
  }

  /** Tenant-scoped lookup; a staff account of another tenant is reported as not found. */
  private async findAccount(
    client: Pick<Tx, 'marketingStaffAccount'>,
    tenantId: string,
    userId: string,
  ): Promise<StaffAccountWithUser> {
    const account = await client.marketingStaffAccount.findFirst({
      where: { userId, tenantId, user: { role: PrismaRole.MARKETING } },
      include: ACCOUNT_INCLUDE,
    });
    if (!account) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Marketing staff account not found' });
    }
    return account;
  }

  private assertState(account: StaffAccountWithUser, allowed: MarketingStaffAccessState[], message: string) {
    if (!allowed.includes(staffStateOf(account))) {
      throw new ConflictException({ code: ErrorCode.CONFLICT, message });
    }
  }

  private usernameTaken() {
    return new ConflictException({ code: ErrorCode.CONFLICT, message: 'Ya existe un usuario con ese nombre' });
  }
}
