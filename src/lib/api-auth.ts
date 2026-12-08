import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { normalizeRole, ROLE_META } from '@/lib/rbac';
import { formatStaffName } from '@/lib/staff-name';
import { evaluateStoreAccess, type StoreAccessInfo } from '@/lib/subscription';
import type { CanonicalStoreRole } from '@/types/database';

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type ApiAuthResult =
  | {
      ok: true;
      userId: string;
      userEmail: string;
      displayName: string;
      role: CanonicalStoreRole;
      access: StoreAccessInfo;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export const SUBSCRIPTION_LOCKED_ERROR =
  'Akses toko terkunci: masa trial 14 hari atau langganan telah berakhir. Silakan hubungi admin PoshCash untuk aktivasi atau perpanjangan.';

/**
 * Mengecek apakah langganan / masa trial toko masih aktif di sisi server API.
 * Digunakan oleh requireApiRole dan endpoint yang memakai storeId dari record turunan.
 */
export async function checkStoreSubscriptionAccess(
  supabase: SupabaseServerClient,
  storeId: string
): Promise<{ ok: true; access: StoreAccessInfo } | { ok: false; response: NextResponse }> {
  const { data: storeRow, error: storeErr } = await supabase
    .from('stores')
    .select('*')
    .eq('id', storeId)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Data toko tidak ditemukan atau Anda tidak memiliki akses.', code: 'FORBIDDEN' },
        { status: 403 }
      ),
    };
  }

  const access = evaluateStoreAccess(storeRow);
  if (!access.isValid) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: SUBSCRIPTION_LOCKED_ERROR,
          code: 'SUBSCRIPTION_EXPIRED',
          lock_reason: access.lockReason,
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, access };
}

/**
 * Memvalidasi autentikasi user, status aktif keanggotaan pada store_id,
 * kecocokan peran terhadap allowedRoles, serta validitas masa trial / langganan toko.
 */
export async function requireApiRole(
  supabase: SupabaseServerClient,
  storeId: string,
  allowedRoles: CanonicalStoreRole[]
): Promise<ApiAuthResult> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Sesi login Anda telah berakhir. Silakan masuk kembali.' },
        { status: 401 }
      ),
    };
  }

  if (!storeId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Parameter store_id wajib diisi.' },
        { status: 400 }
      ),
    };
  }

  // Ambil keanggotaan & profil langganan toko secara paralel agar tanpa latency tambahan
  const [
    { data: membership, error: memberErr },
    { data: storeRow, error: storeErr },
  ] = await Promise.all([
    supabase
      .from('store_members')
      .select('role, is_active, display_name')
      .eq('store_id', storeId)
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase.from('stores').select('*').eq('id', storeId).maybeSingle(),
  ]);

  if (memberErr) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Gagal memverifikasi hak akses toko.' },
        { status: 403 }
      ),
    };
  }

  if (!membership) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Anda tidak terdaftar sebagai anggota toko ini.' },
        { status: 403 }
      ),
    };
  }

  if (membership.is_active === false) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Akses akun Anda pada toko ini telah dinonaktifkan oleh Owner.' },
        { status: 403 }
      ),
    };
  }

  const canonicalRole = normalizeRole(membership.role);

  if (!allowedRoles.includes(canonicalRole)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden: peran akun Anda tidak memiliki izin untuk aksi ini.' },
        { status: 403 }
      ),
    };
  }

  if (storeErr || !storeRow) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Data toko tidak ditemukan.' },
        { status: 404 }
      ),
    };
  }

  const access = evaluateStoreAccess(storeRow);
  if (!access.isValid) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: SUBSCRIPTION_LOCKED_ERROR,
          code: 'SUBSCRIPTION_EXPIRED',
          lock_reason: access.lockReason,
        },
        { status: 403 }
      ),
    };
  }

  const metadataName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === 'string'
        ? user.user_metadata.name
        : null;
  const displayName = formatStaffName(
    membership.display_name?.trim() || metadataName?.trim() || user.email,
    ROLE_META[canonicalRole].label
  );

  return {
    ok: true,
    userId: user.id,
    userEmail: user.email ?? '',
    displayName,
    role: canonicalRole,
    access,
  };
}
