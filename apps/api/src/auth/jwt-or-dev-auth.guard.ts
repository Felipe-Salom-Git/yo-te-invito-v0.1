import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { ErrorCode } from '@yo-te-invito/shared';
import {
  loadActiveDevHeaderUser,
  verifyBearerAndLoadActiveUser,
  type AccessTokenJwtPayload,
} from './auth-request-user.util';

export type JwtPayload = AccessTokenJwtPayload;

@Injectable()
export class JwtOrDevAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      user?: { id: string; tenantId: string; role: string; sessionId?: string };
    }>();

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

    const allowDevUserIdHeader =
      process.env.NODE_ENV !== 'production' || process.env.DEV_AUTH_ENABLED === 'true';
    if (!allowDevUserIdHeader) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Authorization required (Bearer token or X-Dev-User-Id in dev)',
      });
    }

    const raw = request.headers['x-dev-user-id'];
    const userId = (Array.isArray(raw) ? raw[0] : raw) as string | undefined;
    if (!userId?.trim()) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'X-Dev-User-Id header is required when not using Bearer token',
      });
    }

    const devUser = await loadActiveDevHeaderUser(this.prisma, userId);
    if (!devUser) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'User not found or inactive',
      });
    }
    request.user = devUser;
    return true;
  }
}
