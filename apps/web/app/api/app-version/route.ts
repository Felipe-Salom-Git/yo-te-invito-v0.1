import { NextResponse } from 'next/server';
import { CURRENT_APP_BUILD_ID } from '@/lib/app-update/buildId';

/** V3.4-E3 — Deployed build id for the "Hay una nueva versión" banner. Never cached. */
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    { buildId: CURRENT_APP_BUILD_ID },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}
