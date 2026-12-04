import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { normalizeRole } from '@/lib/rbac';
import type { CanonicalStoreRole } from '@/types/database';

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type ApiAuthResult =
  | {
      ok: true;
      userId: string;
      userEmail: string;
      role: CanonicalStoreRole;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Memvalidasi autentikasi user, status aktif keanggotaan pada store_id,
 * serta mencocokkan peran terhadap allowedRoles di sisi server API.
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

  const { data: membership, error: memberErr } = await supabase
    .from('store_members')
    .select('role, is_active')
    .eq('store_id', storeId)
    .eq('user_id', user.id)
    .maybeSingle();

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

  return {
    ok: true,
    userId: user.id,
    userEmail: user.email ?? '',
    role: canonicalRole,
  };
}
