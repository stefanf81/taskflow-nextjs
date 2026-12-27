import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Lightweight local health probe for Docker `local` target HEALTHCHECK. */
export function GET() {
  return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
}
