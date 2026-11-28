/**
 * HTTP client for API calls.
 * - Base URL from NEXT_PUBLIC_API_BASE_URL
 * - Auth: Authorization: Bearer <token> or X-Dev-User-Id (dev)
 * - V3.4-E3.2: Pre-flight proactive refresh + safe single GET/HEAD 401 retry (never replays mutations).
 */
import {
  API_TOKEN_REJECTED_MESSAGE,
  isApiBearerRejection,
  shouldProactivelyRefreshApiToken,
} from '../auth/apiSessionExpiry';

export type ApiRefreshOutcome = {
  status: 'refreshed' | 'unchanged_valid' | 'unrecoverable' | 'transient_failure';
  token: string | null;
};

export interface ApiClientOptions {
  baseUrl: string;
  getAuth?: () => Promise<{ token?: string | null; userId?: string | null }>;
  /** Optional single-flight refresh callback wired by RepositoriesProvider. */
  refreshAuth?: (ctx: {
    reason: 'proactive' | 'reactive_401';
    staleToken: string;
  }) => Promise<ApiRefreshOutcome>;
  /** Called when the API rejects the Bearer and the session cannot be renewed. */
  onBearerRejected?: () => void;
}

export class ApiClientError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: unknown
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

function isSafeRetryableReadMethod(method: string): boolean {
  const upper = method.toUpperCase();
  return upper === 'GET' || upper === 'HEAD';
}

function isPublicAnonymousGetPath(method: string, path: string): boolean {
  if (!isSafeRetryableReadMethod(method)) return false;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return normalized === '/public' || normalized.startsWith('/public/');
}

export class ApiClient {
  private baseUrl: string;
  private getAuth?: () => Promise<{ token?: string | null; userId?: string | null }>;
  private refreshAuth?: ApiClientOptions['refreshAuth'];
  private onBearerRejected?: () => void;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getAuth = options.getAuth;
    this.refreshAuth = options.refreshAuth;
    this.onBearerRejected = options.onBearerRejected;
  }

  private async resolveRequestAuth(
    method: string,
    path: string,
    overrideToken?: string | null,
    forceGuest?: boolean,
  ): Promise<{ authHeaderToken: string | null; devUserId: string | null }> {
    if (forceGuest) {
      return { authHeaderToken: null, devUserId: null };
    }
    if (overrideToken) {
      return { authHeaderToken: overrideToken, devUserId: null };
    }
    if (!this.getAuth) {
      return { authHeaderToken: null, devUserId: null };
    }

    const auth = await this.getAuth();
    const currentToken = auth.token ?? null;
    if (!currentToken) {
      return {
        authHeaderToken: null,
        devUserId: process.env.NODE_ENV === 'development' ? (auth.userId ?? null) : null,
      };
    }

    if (this.refreshAuth && shouldProactivelyRefreshApiToken(currentToken)) {
      const refreshed = await this.refreshAuth({
        reason: 'proactive',
        staleToken: currentToken,
      });
      if (refreshed.status === 'refreshed' && refreshed.token) {
        return { authHeaderToken: refreshed.token, devUserId: null };
      }
      if (refreshed.status === 'unrecoverable') {
        this.onBearerRejected?.();
        if (isPublicAnonymousGetPath(method, path)) {
          return { authHeaderToken: null, devUserId: null };
        }
        throw new ApiClientError(API_TOKEN_REJECTED_MESSAGE, 401, {
          code: 'UNAUTHORIZED',
          message: API_TOKEN_REJECTED_MESSAGE,
        });
      }
    }

    return { authHeaderToken: currentToken, devUserId: null };
  }

  private async executeJsonFetch<T>(
    method: string,
    path: string,
    options: {
      query?: Record<string, string | number | boolean | undefined>;
      body?: unknown;
      overrideToken?: string | null;
      forceGuest?: boolean;
      isRetry?: boolean;
    } = {},
  ): Promise<T> {
    const url = new URL(path.startsWith('/') ? path : `/${path}`, this.baseUrl);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const resolvedAuth = await this.resolveRequestAuth(
      method,
      path,
      options.overrideToken,
      options.forceGuest,
    );
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (resolvedAuth.authHeaderToken) {
      headers['Authorization'] = `Bearer ${resolvedAuth.authHeaderToken}`;
    } else if (resolvedAuth.devUserId) {
      headers['X-Dev-User-Id'] = resolvedAuth.devUserId;
    }

    const res = await fetch(url.toString(), {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }

    if (!res.ok) {
      const bearerRejected = isApiBearerRejection(
        res.status,
        body,
        Boolean(resolvedAuth.authHeaderToken),
      );

      if (bearerRejected && resolvedAuth.authHeaderToken) {
        if (this.refreshAuth && !options.isRetry) {
          if (isSafeRetryableReadMethod(method)) {
            const refreshed = await this.refreshAuth({
              reason: 'reactive_401',
              staleToken: resolvedAuth.authHeaderToken,
            });
            if (
              refreshed.status === 'refreshed' &&
              refreshed.token &&
              refreshed.token !== resolvedAuth.authHeaderToken
            ) {
              return this.executeJsonFetch<T>(method, path, {
                ...options,
                overrideToken: refreshed.token,
                isRetry: true,
              });
            }
            if (refreshed.status === 'unrecoverable') {
              this.onBearerRejected?.();
              if (isPublicAnonymousGetPath(method, path)) {
                return this.executeJsonFetch<T>(method, path, {
                  ...options,
                  forceGuest: true,
                  isRetry: true,
                });
              }
            }
          } else {
            // Sensitive mutation already dispatched: NEVER replay automatically; refresh in background for next call.
            void this.refreshAuth({
              reason: 'reactive_401',
              staleToken: resolvedAuth.authHeaderToken,
            }).then((r) => {
              if (r.status === 'unrecoverable') {
                this.onBearerRejected?.();
              }
            });
          }
        } else {
          this.onBearerRejected?.();
        }
      }

      const msg =
        (body && typeof body === 'object' && 'message' in body
          ? String((body as { message?: string }).message)
          : null) || res.statusText || `HTTP ${res.status}`;
      throw new ApiClientError(msg, res.status, body);
    }

    return body as T;
  }

  async get<T>(path: string, query?: Record<string, string | number | boolean | undefined>): Promise<T> {
    return this.executeJsonFetch<T>('GET', path, { query });
  }

  async post<T>(path: string, body?: unknown, query?: Record<string, string | number | boolean | undefined>): Promise<T> {
    return this.executeJsonFetch<T>('POST', path, { body, query });
  }

  async put<T>(path: string, body?: unknown, query?: Record<string, string | number | boolean | undefined>): Promise<T> {
    return this.executeJsonFetch<T>('PUT', path, { body, query });
  }

  async patch<T>(path: string, body?: unknown, query?: Record<string, string | number | boolean | undefined>): Promise<T> {
    return this.executeJsonFetch<T>('PATCH', path, { body, query });
  }

  async delete<T>(
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
    body?: unknown,
  ): Promise<T> {
    return this.executeJsonFetch<T>('DELETE', path, { query, body });
  }

  /** Multipart upload — pre-flight refreshes expired token; never replays an already-sent upload. */
  async postFormData<T>(path: string, formData: FormData): Promise<T> {
    const url = new URL(path.startsWith('/') ? path : `/${path}`, this.baseUrl);
    const resolvedAuth = await this.resolveRequestAuth('POST', path);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (resolvedAuth.authHeaderToken) {
      headers['Authorization'] = `Bearer ${resolvedAuth.authHeaderToken}`;
    } else if (resolvedAuth.devUserId) {
      headers['X-Dev-User-Id'] = resolvedAuth.devUserId;
    }

    const res = await fetch(url.toString(), { method: 'POST', headers, body: formData });
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }
    if (!res.ok) {
      if (isApiBearerRejection(res.status, body, Boolean(resolvedAuth.authHeaderToken))) {
        if (this.refreshAuth && resolvedAuth.authHeaderToken) {
          void this.refreshAuth({
            reason: 'reactive_401',
            staleToken: resolvedAuth.authHeaderToken,
          }).then((r) => {
            if (r.status === 'unrecoverable') this.onBearerRejected?.();
          });
        } else {
          this.onBearerRejected?.();
        }
      }
      const msg =
        (body && typeof body === 'object' && 'message' in body
          ? String((body as { message?: string }).message)
          : null) || res.statusText || `HTTP ${res.status}`;
      throw new ApiClientError(msg, res.status, body);
    }
    return body as T;
  }
}
