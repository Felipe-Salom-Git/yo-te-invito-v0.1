import type { Role } from '@yo-te-invito/shared';

/**
 * V3.4-E3.2 — NextAuth session & JWE token augmentation.
 * SECURITY INVARIANT: `refreshToken` lives ONLY on server-side `JWT` (encrypted HttpOnly cookie)
 * and MUST NEVER be added to `Session` or `Session['user']`.
 */
declare module 'next-auth' {
  interface Session {
    error?: 'SESSION_EXPIRED';
    user: {
      id?: string;
      email?: string | null;
      name?: string | null;
      image?: string | null;
      role?: Role;
      tenantId?: string;
      userId?: string;
      accessToken?: string;
      accessTokenExpiresAt?: string;
      sessionExpiresAt?: string;
    };
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    role?: Role;
    tenantId?: string;
    userId?: string;
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpiresAt?: string;
    sessionExpiresAt?: string;
    sessionError?: 'SESSION_EXPIRED';
  }
}

export type { Role };
