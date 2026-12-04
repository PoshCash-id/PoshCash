import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getDefaultRouteForRole, normalizeRole } from '@/lib/rbac';
import type { CanonicalStoreRole, Store } from '@/types/database';

export interface ActiveStoreContext {
  user: {
    id: string;
    email: string;
  };
  store: Store;
  role: CanonicalStoreRole;
  displayName: string;
}

/**
 * Mengambil konteks user & toko aktif pada Server Component.
 * - Belum login -> /login
 * - Belum punya keanggotaan toko -> /onboarding
 * - Punya keanggotaan tapi semua dinonaktifkan (is_active = false) -> /account-disabled
 */
export async function getActiveStoreContext(): Promise<ActiveStoreContext> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: memberships } = await supabase
    .from('store_members')
    .select('store_id, role, is_active, display_name')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (!memberships || memberships.length === 0) {
    redirect('/onboarding');
  }

  // Cari keanggotaan yang aktif (fallback true bila kolom is_active belum dimigrasi)
  const activeMembership = memberships.find((m) => m.is_active !== false);

  if (!activeMembership) {
    redirect('/account-disabled');
  }

  const { data: store } = await supabase
    .from('stores')
    .select('*')
    .eq('id', activeMembership.store_id)
    .single();

  if (!store) {
    redirect('/onboarding');
  }

  const canonicalRole = normalizeRole(activeMembership.role);
  const displayName =
    activeMembership.display_name?.trim() ||
    (user.email ? user.email.split('@')[0] : 'Pengguna');

  return {
    user: {
      id: user.id,
      email: user.email ?? '',
    },
    store,
    role: canonicalRole,
    displayName,
  };
}

/**
 * Memastikan Server Component hanya bisa dibuka oleh peran yang diizinkan.
 * Jika peran user tidak termasuk allowedRoles, otomatis redirect ke halaman default perannya.
 */
export async function requireStoreRole(
  allowedRoles: CanonicalStoreRole[]
): Promise<ActiveStoreContext> {
  const ctx = await getActiveStoreContext();
  if (!allowedRoles.includes(ctx.role)) {
    redirect(getDefaultRouteForRole(ctx.role));
  }
  return ctx;
}
