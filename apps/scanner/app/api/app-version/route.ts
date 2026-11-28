import { NextResponse } from 'next/server';

/** V3.4-E3 — Deployed scanner build id for the update banner. Never cached. */
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    { buildId: process.env.NEXT_PUBLIC_APP_BUILD_ID ?? '' },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}
