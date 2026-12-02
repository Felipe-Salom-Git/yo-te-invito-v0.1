import { ApiClientError } from '@/lib/api/client';

export type ProfileFieldErrors = Partial<Record<'firstName' | 'lastName' | 'phone' | 'city' | 'dateOfBirth', string>>;

/**
 * Field errors reported by the API (`PROFILE_INVALID`, same contract as the registration); `null` when the error is something
 * else. Light module (no phone library) so the `/me` pages can use it.
 */
export function profileErrorsFromApi(err: unknown): ProfileFieldErrors | null {
  if (!(err instanceof ApiClientError)) return null;
  const body = err.body && typeof err.body === 'object' ? (err.body as Record<string, unknown>) : null;
  if (body?.code !== 'PROFILE_INVALID') return null;
  const fields = (body.details as { fields?: Array<{ field?: string; message?: string }> } | undefined)?.fields;
  if (!Array.isArray(fields)) return null;
  const out: ProfileFieldErrors = {};
  for (const f of fields) {
    if (
      (f.field === 'firstName' || f.field === 'lastName' || f.field === 'phone' || f.field === 'city' || f.field === 'dateOfBirth') &&
      typeof f.message === 'string'
    ) {
      out[f.field] = f.message;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}
