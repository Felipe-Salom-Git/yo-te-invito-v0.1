import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ErrorCode } from '@yo-te-invito/shared';
import {
  isDevAuthHeaderAllowed,
  loadActiveDevHeaderUser,
} from '../../auth/auth-request-user.util';

@Injectable()
export class DevAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!isDevAuthHeaderAllowed()) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Dev auth is disabled',
      });
    }

    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | string[] | undefined>; user?: unknown }>();
    const raw = request.headers['x-dev-user-id'];
    const userId = (Array.isArray(raw) ? raw[0] : raw) as string | undefined;

    if (!userId?.trim()) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'X-Dev-User-Id header is required',
      });
    }

    const user = await loadActiveDevHeaderUser(this.prisma, userId);
    if (!user) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'User not found or inactive',
      });
    }

    request.user = user;
    return true;
  }
}
