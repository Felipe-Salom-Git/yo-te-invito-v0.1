/**
 * NextAuth Credentials + Google providers with V3.4-E3.2 server-side opaque refresh custody.
 * `refreshToken` stays exclusively inside NextAuth's encrypted HttpOnly JWE cookie.
 */
import CredentialsProvider from 'next-auth/providers/credentials';
import GoogleProvider from 'next-auth/providers/google';
import type { NextAuthOptions } from 'next-auth';
import { AUTH_LOGIN_ERROR_CODES, type Role } from '@yo-te-invito/shared';
import {
  maybeRefreshNextAuthJwt,
  revokeBackendSessionOnSignOut,
} from './serverRefresh';

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001').replace(
  /\/$/,
  '',
);
const TENANT_ID = 'tenant-demo';

export const ACCOUNT_INACTIVE_AUTH_ERROR = 'ACCOUNT_INACTIVE';

type AuthorizedWebUser = {
  id: string;
  email: string | null;
  name: string;
  role: Role;
  tenantId: string;
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresAt?: string;
  sessionExpiresAt?: string;
};

async function loginViaApi(email: string, password: string): Promise<AuthorizedWebUser | null> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        tenantId: TENANT_ID,
        clientType: 'WEB',
      }),
      cache: 'no-store',
    });
  } catch {
    return null;
  }

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
    };
    if (errBody.code === AUTH_LOGIN_ERROR_CODES.EMAIL_NOT_VERIFIED) {
      throw new Error(AUTH_LOGIN_ERROR_CODES.EMAIL_NOT_VERIFIED);
    }
    if (
      typeof errBody.message === 'string' &&
      errBody.message.toLowerCase().includes('suspendida')
    ) {
      throw new Error(ACCOUNT_INACTIVE_AUTH_ERROR);
    }
    return null;
  }

  const data = (await res.json()) as {
    token?: string;
    refreshToken?: string;
    accessTokenExpiresAt?: string;
    sessionExpiresAt?: string;
    user?: {
      id?: string;
      email?: string | null;
      firstName?: string;
      lastName?: string;
      role?: Role;
      tenantId?: string;
    };
  };
  const user = data.user;
  const token = data.token;
  if (!user?.id || !token) return null;

  return {
    id: user.id,
    // Accounts without email (internal staff) must NOT inherit the typed username as their email (D-MKT-8).
    // Las cuentas sin email (staff interno) no heredan el username tipeado como email.
    email: user.email ?? null,
    name: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email || 'Cuenta interna',
    role: user.role ?? ('USER' as Role),
    tenantId: user.tenantId ?? TENANT_ID,
    accessToken: token,
    refreshToken: data.refreshToken,
    accessTokenExpiresAt: data.accessTokenExpiresAt,
    sessionExpiresAt: data.sessionExpiresAt,
  };
}

export const authOptions: NextAuthOptions = {
  providers: [
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : []),
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        return loginViaApi(credentials.email, credentials.password);
      },
    }),
  ],
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === 'google') {
        const googleIdToken =
          typeof account.id_token === 'string' ? account.id_token.trim() : '';
        if (!user?.email || !googleIdToken) {
          return false;
        }
        try {
          const res = await fetch(`${API_BASE}/auth/google`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              idToken: googleIdToken,
              email: user.email,
              name: user.name,
              image: user.image,
              clientType: 'WEB',
            }),
            cache: 'no-store',
          });
          if (!res.ok) return false;
          const data = await res.json();
          // D-MKT-27: a NEW Google consumer must complete the mandatory sign-up first: no account and no session exist yet.
          // The one-use ticket travels in the URL fragment (never sent to servers or logs) and is read once by the page.
          if (data?.onboardingRequired === true && typeof data.ticket === 'string') {
            const params = new URLSearchParams({ t: data.ticket, e: String(data.email ?? '') });
            return `/register/google#${params.toString()}`;
          }
          const mutableUser = user as Partial<AuthorizedWebUser>;
          mutableUser.id = data.user?.id;
          mutableUser.role = data.user?.role;
          mutableUser.tenantId = data.user?.tenantId ?? TENANT_ID;
          mutableUser.accessToken = data.token;
          mutableUser.refreshToken = data.refreshToken;
          mutableUser.accessTokenExpiresAt = data.accessTokenExpiresAt;
          mutableUser.sessionExpiresAt = data.sessionExpiresAt;
        } catch {
          return false;
        }
      }
      return true;
    },
    async jwt({ token, user, trigger, session }) {
      if (user) {
        const authUser = user as Partial<AuthorizedWebUser>;
        token.userId = authUser.id ?? user.id ?? token.sub;
        token.role = authUser.role;
        token.tenantId = authUser.tenantId ?? TENANT_ID;
        token.accessToken = authUser.accessToken;
        token.refreshToken = authUser.refreshToken;
        token.accessTokenExpiresAt = authUser.accessTokenExpiresAt;
        token.sessionExpiresAt = authUser.sessionExpiresAt;
        token.sessionError = undefined;
        return token;
      }

      const forceRefresh =
        trigger === 'update' &&
        Boolean((session as { forceRefresh?: boolean } | undefined)?.forceRefresh);

      const nextToken = await maybeRefreshNextAuthJwt(token, { forceRefresh });
      const accessToken = nextToken.accessToken;
      if (accessToken?.includes('.')) {
        try {
          const payload = JSON.parse(
            Buffer.from(accessToken.split('.')[1]!, 'base64url').toString('utf8'),
          ) as { sub?: string };
          if (payload.sub) nextToken.userId = payload.sub;
        } catch {
          /* keep existing userId */
        }
      }
      return nextToken;
    },
    async session({ session, token }) {
      if (token.sessionError === 'SESSION_EXPIRED') {
        session.error = 'SESSION_EXPIRED';
      }
      if (session?.user) {
        session.user.userId = token.userId ?? token.sub;
        session.user.id = token.userId ?? token.sub;
        session.user.role = token.role;
        session.user.tenantId = token.tenantId;
        session.user.accessToken =
          token.sessionError === 'SESSION_EXPIRED' ? undefined : token.accessToken;
        session.user.accessTokenExpiresAt = token.accessTokenExpiresAt;
        session.user.sessionExpiresAt = token.sessionExpiresAt;
        // Defense-in-depth: guarantee `refreshToken` is NEVER serialized into client session JSON.
        delete (session.user as Record<string, unknown>).refreshToken;
      }
      delete (session as unknown as Record<string, unknown>).refreshToken;
      return session;
    },
  },
  events: {
    async signOut({ token }) {
      await revokeBackendSessionOnSignOut(token);
    },
  },
};
