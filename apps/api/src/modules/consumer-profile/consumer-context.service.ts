import { ForbiddenException, Injectable } from '@nestjs/common';
import { ErrorCode, Role } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';

export interface ConsumerAccount {
  id: string;
  tenantId: string;
  email: string | null;
  emailVerified: Date | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  preferences: unknown;
  role: string;
  updatedAt: Date;
}

/**
 * M3-S3 — Trusted context of the authenticated CONSUMER (D-MKT-30, M3-S1 §8). The account is reloaded from the database on
 * every call: the tenant, status and role used afterwards are the CURRENT ones, never the claims of the token, and the tenant
 * of the token must match the stored one. MARKETING, SCANNER and any staff/technical account are excluded.
 * La cuenta se vuelve a cargar de la base de datos: nunca se confía en claims vencidos del JWT.
 */
@Injectable()
export class ConsumerContextService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(auth: { id?: string; tenantId?: string } | null | undefined): Promise<ConsumerAccount> {
    const deny = (): never => {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'This feature is only available to consumer accounts' });
    };
    if (!auth?.id || !auth.tenantId) return deny();
    const user = await this.prisma.user.findFirst({
      where: { id: auth.id },
      select: {
        id: true, tenantId: true, email: true, emailVerified: true, firstName: true, lastName: true, phone: true,
        preferences: true, role: true, status: true, deletedAt: true, updatedAt: true,
      },
    });
    if (!user || user.deletedAt || user.status !== 'ACTIVE' || user.tenantId !== auth.tenantId) return deny();
    if (user.role === Role.MARKETING || user.role === Role.SCANNER) return deny();
    const [marketingStaff, scanner] = await Promise.all([
      this.prisma.marketingStaffAccount.findFirst({ where: { userId: user.id }, select: { id: true } }),
      this.prisma.scannerAccount.findFirst({ where: { scannerUserId: user.id }, select: { id: true } }),
    ]);
    if (marketingStaff || scanner) return deny();
    return user as ConsumerAccount;
  }
}
