import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getDefaultRouteForRole, normalizeRole, ROLE_META } from '@/lib/rbac';
import { formatStaffName } from '@/lib/staff-name';
import { evaluateStoreAccess, type StoreAccessInfo } from '@/lib/subscription';
import {
  getBusinessTypeCookieName,
  normalizeBusinessType,
} from '@/lib/business-profile';
import type { CanonicalStoreRole, Store } from '@/types/database';

export interface ActiveStoreContext {
  user: {
    id: string;
    email: string;
  };
  store: Store;
  role: CanonicalStoreRole;
  displayName: string;
  access: StoreAccessInfo;
}

/**
 * Mengambil konteks user & toko aktif pada Server Component.
 * Dibungkus React `cache()` agar pemanggilan bersamaan di layout.tsx dan page.tsx
 * dalam satu render RSC tidak mengulang query Supabase dua kali.
 * - Belum login -> /login
 * - Belum punya keanggotaan toko -> /onboarding
 * - Punya keanggotaan tapi semua dinonaktifkan (is_active = false) -> /account-disabled
 */
export const getActiveStoreContext = cache(async (): Promise<ActiveStoreContext> => {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  // Ambil daftar keanggotaan & data toko secara paralel (RLS stores otomatis membatasi ke toko milik user)
  const [{ data: memberships }, { data: stores }] = await Promise.all([
    supabase
      .from('store_members')
      .select('store_id, role, is_active, display_name')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true }),
    supabase.from('stores').select('*'),
  ]);

  if (!memberships || memberships.length === 0) {
    redirect('/onboarding');
  }

  // Cari keanggotaan yang aktif (fallback true bila kolom is_active belum dimigrasi)
  const activeMembership = memberships.find((m) => m.is_active !== false);

  if (!activeMembership) {
    redirect('/account-disabled');
  }

  let store = (stores ?? []).find((s) => s.id === activeMembership.store_id) ?? null;

  if (!store) {
    const { data: fallbackStore } = await supabase
      .from('stores')
      .select('*')
      .eq('id', activeMembership.store_id)
      .single();
    store = fallbackStore ?? null;
  }

  if (!store) {
    redirect('/onboarding');
  }

  // Selesaikan profil bidang usaha: utamakan kolom DB stores.business_type,
  // fallback aman ke cookie per toko (bila migrasi 020 belum dijalankan), bawaan 'fnb'.
  let resolvedBusinessType = store.business_type;
  if (!resolvedBusinessType) {
    try {
      const cookieStore = await cookies();
      const cookieVal = cookieStore.get(getBusinessTypeCookieName(store.id))?.value;
      resolvedBusinessType = normalizeBusinessType(cookieVal);
    } catch {
      resolvedBusinessType = 'fnb';
    }
  } else {
    resolvedBusinessType = normalizeBusinessType(resolvedBusinessType);
  }
  const canonicalRole = normalizeRole(activeMembership.role);
  const storeWithBusinessType: Store = {
    ...store,
    business_type: resolvedBusinessType,
    // Cegah kebocoran webhook_secret toko ke RSC payload/browser peran non-owner (kasir/produksi)
    webhook_secret: canonicalRole === 'owner' ? store.webhook_secret : null,
  };
  const metadataName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === 'string'
        ? user.user_metadata.name
        : null;
  const displayName = formatStaffName(
    activeMembership.display_name?.trim() || metadataName?.trim() || user.email,
    ROLE_META[canonicalRole].label
  );
  const access = evaluateStoreAccess(storeWithBusinessType);

  return {
    user: {
      id: user.id,
      email: user.email ?? '',
    },
    store: storeWithBusinessType,
    role: canonicalRole,
    displayName,
    access,
  };
});

/**
 * Memastikan Server Component hanya bisa dibuka oleh peran yang diizinkan.
 * Jika peran user tidak termasuk allowedRoles, otomatis redirect ke halaman default perannya.
 */
export async function requireStoreRole(
  allowedRoles: CanonicalStoreRole[]
): Promise<ActiveStoreContext> {
  const ctx = await getActiveStoreContext();
  if (!allowedRoles.includes(ctx.role)) {
    redirect(getDefaultRouteForRole(ctx.role, ctx.store.business_type));
  }
  return ctx;
}
