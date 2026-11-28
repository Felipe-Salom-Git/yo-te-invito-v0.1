import {
  Injectable,
  CanActivate,
  ExecutionContext,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import {
  isDevAuthHeaderAllowed,
  loadActiveDevHeaderUser,
  verifyBearerAndLoadActiveUser,
} from './auth-request-user.util';

/**
 * Attaches `request.user` when Bearer or X-Dev-User-Id is valid; otherwise leaves user unset (guest).
 * If an Authorization Bearer header is present but invalid, expired, revoked, or belongs to a
 * suspended/deleted user, rejects with 401 (never silently downgrades invalid Bearer to guest).
 */
@Injectable()
export class OptionalJwtOrDevAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      user?: { id: string; tenantId: string; role: string; sessionId?: string };
    }>();

    request.user = undefined;

    const authHeader = request.headers['authorization'];
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : undefined;

    if (bearerToken) {
      request.user = await verifyBearerAndLoadActiveUser(
        this.jwtService,
        this.prisma,
        bearerToken,
      );
      return true;
    }

    if (isDevAuthHeaderAllowed()) {
      const raw = request.headers['x-dev-user-id'];
      const userId = (Array.isArray(raw) ? raw[0] : raw) as string | undefined;
      if (userId?.trim()) {
        const devUser = await loadActiveDevHeaderUser(this.prisma, userId);
        if (devUser) {
          request.user = devUser;
        }
      }
    }

    return true;
  }
}
