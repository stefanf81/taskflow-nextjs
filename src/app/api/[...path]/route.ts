import type { NextRequest } from 'next/server';
import { proxyApiRequest } from '@/lib/server/backend-proxy';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function handle(request: NextRequest, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  const safePath = `/api/${path.map((segment) => encodeURIComponent(segment)).join('/')}`;
  return proxyApiRequest(request, safePath);
}

export {
  handle as GET,
  handle as HEAD,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as OPTIONS,
};
