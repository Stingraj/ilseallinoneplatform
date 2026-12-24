import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isStudioOwner } from '@/lib/auth/owner';
import { safeNext } from '@/lib/auth/next-page';
import { signedIn } from '@/lib/auth/two-step';

const LEGACY_DASHBOARD_ROUTES: [RegExp, string][] = [
  [/^\/dashboard\/artworks\/new\/?$/, '/studio/archive/new'],
  [/^\/dashboard\/artworks\/([^/]+)\/?$/, '/studio/archive/$1'],
  [/^\/dashboard\/catalog\/?$/, '/studio/archive/catalog'],
  [/^\/dashboard\/sales\/?$/, '/studio/sales'],
  [/^\/dashboard\/profile\/?$/, '/studio/website/profile'],
  [/^\/dashboard(\/artworks)?\/?$/, '/studio/archive'],
];

/** Refreshes the Supabase session cookie and keeps everyone but the studio owner out of /studio, except its marketing area. */
export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Bookmarks to the old archive dashboard keep working.
  for (const [pattern, target] of LEGACY_DASHBOARD_ROUTES) {
    if (pattern.test(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = pathname.replace(pattern, target);
      return NextResponse.redirect(url, 308);
    }
  }

  let response = NextResponse.next({ request });
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isStudio = pathname === '/studio' || pathname.startsWith('/studio/');

  if (!supabaseUrl || !supabaseAnonKey) {
    if (isStudio) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      return NextResponse.redirect(url);
    }
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Do not put logic between createServerClient and this: it validates the token with Supabase Auth.
  const { user, waiting } = await signedIn(supabase);
  /** A redirect that keeps the cookies of a session that was renewed just now. */
  const send = (target: string, search = '') => {
    const url = request.nextUrl.clone();
    url.pathname = target;
    url.search = search;
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  };

  // The password was right, the code of two-step sign-in is still missing: only the page that asks for it is open.
  if (waiting) {
    if (pathname === '/login/code') return response;
    const next = pathname === '/login' ? request.nextUrl.searchParams.get('next') : pathname + request.nextUrl.search;
    return send('/login/code', next ? `?next=${encodeURIComponent(next)}` : '');
  }

  // The marketing platform can have team members and customers. They get its pages only, and every one of those pages
  // and actions checks workspace membership again (src/lib/marketing/context.ts).
  // Everyone who is signed in may reach the page about their own account.
  const isShared = pathname === '/studio/account' || pathname === '/studio/marketing' || pathname.startsWith('/studio/marketing/');

  if (isStudio && !isStudioOwner(user) && !(isShared && user)) {
    // Signing in without a particular page in mind leads to /studio. For everyone but the owner, that is marketing.
    if (user && pathname === '/studio') return send('/studio/marketing');
    return send('/login', user ? '?error=not-owner' : `?next=${encodeURIComponent(pathname)}`);
  }

  // Somebody who is signed in already goes where they were going.
  if (pathname === '/login' && isStudioOwner(user)) {
    const next = new URL(safeNext(request.nextUrl.searchParams.get('next')), request.nextUrl.origin);
    return send(next.pathname, next.search);
  }

  return response;
}
