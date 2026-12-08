import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { canAccessPath, getDefaultRouteForRole, normalizeRole } from '@/lib/rbac';
import { getBusinessTypeCookieName } from '@/lib/business-profile';
import type { Database } from '@/types/database';

const AUTH_ROUTES = ['/login', '/register'];
const DASHBOARD_PREFIXES = [
  '/dashboard',
  '/pos',
  '/online-orders',
  '/products',
  '/ingredients',
  '/purchases',
  '/transactions',
  '/finance',
  '/team',
  '/settings',
];
const PROTECTED_PREFIXES = [...DASHBOARD_PREFIXES, '/onboarding', '/account-disabled'];

/**
 * Membuat NextResponse.redirect sambil menyalin seluruh cookie sesi Supabase
 * yang mungkin baru saja di-refresh oleh supabase.auth.getUser().
 */
function redirectWithCookies(
  request: NextRequest,
  supabaseResponse: NextResponse,
  pathname: string,
  nextParam?: string
) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = '';
  if (nextParam) {
    url.searchParams.set('next', nextParam);
  }

  const redirectResponse = NextResponse.redirect(url);
  supabaseResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });
  return redirectResponse;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return supabaseResponse;
  }

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  // Jangan intercept API routes dengan redirect HTML
  if (pathname.startsWith('/api/')) {
    return supabaseResponse;
  }

  const isAuthRoute = AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const isDashboardRoute = DASHBOARD_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const isProtectedRoute =
    pathname === '/' ||
    PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  // 1. Belum login tapi mengakses rute terproteksi -> arahkan ke /login
  if (!user && isProtectedRoute) {
    const nextPath =
      pathname !== '/' && pathname !== '/login' && pathname !== '/account-disabled'
        ? pathname
        : undefined;
    return redirectWithCookies(request, supabaseResponse, '/login', nextPath);
  }

  // 2. Sudah login -> cek keanggotaan toko, status aktif, dan hak akses peran
  if (user && (isAuthRoute || isProtectedRoute)) {
    const { data: memberships, error: membershipError } = await supabase
      .from('store_members')
      .select('store_id, role, is_active')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true });

    // Jika query gagal karena error sementara (misal migrasi 012 belum dijalankan), biarkan halaman menangani
    if (membershipError) {
      return supabaseResponse;
    }

    if (!memberships || memberships.length === 0) {
      if (pathname !== '/onboarding') {
        return redirectWithCookies(request, supabaseResponse, '/onboarding');
      }
      return supabaseResponse;
    }

    const activeMembership = memberships.find((m) => m.is_active !== false);

    // Semua keanggotaan toko untuk akun ini dinonaktifkan oleh Owner
    if (!activeMembership) {
      if (pathname !== '/account-disabled') {
        return redirectWithCookies(request, supabaseResponse, '/account-disabled');
      }
      return supabaseResponse;
    }

    let storeBusinessType: string | null = null;
    if (normalizeRole(activeMembership.role) === 'produksi') {
      const cookieBt = request.cookies.get(
        getBusinessTypeCookieName(activeMembership.store_id)
      )?.value;
      if (cookieBt) {
        storeBusinessType = cookieBt;
      } else {
        const { data: storeRow } = await supabase
          .from('stores')
          .select('business_type')
          .eq('id', activeMembership.store_id)
          .maybeSingle();
        storeBusinessType = storeRow?.business_type ?? null;
      }
    }

    const defaultHome = getDefaultRouteForRole(activeMembership.role, storeBusinessType);

    // Jika membuka auth route, root '/', '/onboarding', atau '/account-disabled' padahal akun aktif -> arahkan ke beranda perannya
    if (
      isAuthRoute ||
      pathname === '/' ||
      pathname === '/onboarding' ||
      pathname === '/account-disabled'
    ) {
      return redirectWithCookies(request, supabaseResponse, defaultHome);
    }

    // Jika membuka rute dashboard di luar hak akses perannya -> redirect rapi ke beranda perannya
    if (isDashboardRoute && !canAccessPath(activeMembership.role, pathname)) {
      return redirectWithCookies(request, supabaseResponse, defaultHome);
    }
  }

  return supabaseResponse;
}
