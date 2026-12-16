import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { DEMO_COOKIE_NAME, isDemoMode, resolveDemoUser } from '@/lib/mock-supabase';

const publicPrefixes = ['/assets', '/login', '/auth', '/api/demo-auth', '/api/whatsapp/webhook', '/api/mpesa/result', '/api/mpesa/timeout', '/contracts', '/api/contracts/sign', '/lookbook', '/portal', '/api/cron', '/q', '/l', '/api/leads', '/api/portal', '/api/lookbook', '/t'];
const machineCallers = ['/api/whatsapp/webhook', '/api/mpesa/', '/api/cron'];
const isPublic = (path: string) => publicPrefixes.some(p => path === p || path.startsWith(`${p}/`));

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;

  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && path.startsWith('/api/') && !machineCallers.some(p => path.startsWith(p))) {
    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
    const origin = req.headers.get('origin');
    let sameOrigin = true;
    if (origin) { try { sameOrigin = new URL(origin).host === host; } catch { sameOrigin = false; } }
    else if (req.headers.get('sec-fetch-site') === 'cross-site') sameOrigin = false;
    if (!sameOrigin) return NextResponse.json({ error: 'Bad origin' }, { status: 403 });
  }

  if (isPublic(path)) return NextResponse.next({ request: req });

  if (isDemoMode()) {
    const demoUser = resolveDemoUser(req.cookies.get(DEMO_COOKIE_NAME)?.value);
    if (!demoUser) {
      if (path.startsWith('/api/')) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
      const url = req.nextUrl.clone(); url.pathname = '/login'; url.searchParams.set('next', path);
      return NextResponse.redirect(url);
    }
    return NextResponse.next({ request: req });
  }

  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list: Array<{ name: string; value: string; options?: Record<string, unknown> }>) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    if (path.startsWith('/api/')) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
    const url = req.nextUrl.clone(); url.pathname = '/login'; url.searchParams.set('next', path);
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };
