import { ApiClientError } from '../api/client';

/** React Query default (3 retries), except 401: retrying a rejected token only repeats the 401. */
export const QUERY_MAX_RETRIES = 3;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiClientError && error.status === 401) return false;
  return failureCount < QUERY_MAX_RETRIES;
}
