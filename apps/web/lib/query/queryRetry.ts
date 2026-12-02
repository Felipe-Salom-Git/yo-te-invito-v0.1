import { ApiClientError } from '../api/client';

/**
 * React Query default (3 retries), except 401 (a rejected token only repeats the 401) and 403 (an authorization
 * denial, e.g. an internal staff account calling consumer endpoints, is deterministic).
 */
export const QUERY_MAX_RETRIES = 3;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) return false;
  return failureCount < QUERY_MAX_RETRIES;
}
