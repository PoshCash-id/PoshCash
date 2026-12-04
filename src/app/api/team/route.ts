import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { CANONICAL_ROLES } from '@/lib/rbac';
import type { CanonicalStoreRole, TeamMemberItem } from '@/types/database';

interface AddTeamMemberBody {
  store_id?: string;
  email?: string;
  role?: string;
  display_name?: string | null;
  notes?: string | null;
  password?: string | null;
}

function hasServiceRoleConfig(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase.rpc('list_store_team_members', {
      p_store_id: storeId,
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database list_store_team_members belum tersedia. Jalankan migrasi 012_rbac_team_accounts.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: error.code === '42501' ? 403 : 400 });
    }

    const members = Array.isArray(data) ? (data as TeamMemberItem[]) : [];

    return NextResponse.json({
      members,
      canCreateDirectAccount: hasServiceRoleConfig(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as AddTeamMemberBody;

    const storeId = (body.store_id ?? '').trim();
    const email = (body.email ?? '').trim().toLowerCase();
    const role = (body.role ?? '').trim().toLowerCase() as CanonicalStoreRole;
    const displayName = body.display_name?.trim() || null;
    const notes = body.notes?.trim() || null;
    const password = body.password?.trim() || null;

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (!email || !email.includes('@')) {
      return NextResponse.json(
        { error: 'Alamat email anggota wajib diisi dengan format yang valid.' },
        { status: 400 }
      );
    }

    if (!CANONICAL_ROLES.includes(role)) {
      return NextResponse.json(
        { error: 'Peran tidak valid. Pilih antara owner, kasir, atau produksi.' },
        { status: 400 }
      );
    }

    let createdNewAuthUser = false;

    // Opsional: jika server punya SUPABASE_SERVICE_ROLE_KEY dan Owner mengisi password,
    // buat akun login Supabase Auth terlebih dahulu secara otomatis.
    if (password) {
      if (password.length < 6) {
        return NextResponse.json(
          { error: 'Kata sandi minimal 6 karakter.' },
          { status: 400 }
        );
      }

      if (!hasServiceRoleConfig()) {
        return NextResponse.json(
          {
            error:
              'Pembuatan akun langsung belum diaktifkan di server (SUPABASE_SERVICE_ROLE_KEY belum diatur). Kosongkan kolom kata sandi lalu minta anggota mendaftar di /register terlebih dahulu.',
          },
          { status: 400 }
        );
      }

      const adminClient = createAdminClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
      );

      const { error: createUserError } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: displayName ? { full_name: displayName } : undefined,
      });

      if (createUserError) {
        const lower = createUserError.message.toLowerCase();
        // Jika email ternyata sudah terdaftar di auth.users, lanjutkan saja untuk menautkan ke toko
        if (!lower.includes('already') && !lower.includes('exists') && !lower.includes('registered')) {
          return NextResponse.json(
            { error: `Gagal membuat akun login baru: ${createUserError.message}` },
            { status: 400 }
          );
        }
      } else {
        createdNewAuthUser = true;
      }
    }

    const { data, error } = await supabase.rpc('add_store_team_member_by_email', {
      p_store_id: storeId,
      p_email: email,
      p_role: role,
      p_display_name: displayName,
      p_notes: notes,
    });

    if (error) {
      if (error.code === 'PGRST202') {
        return NextResponse.json(
          {
            error:
              'Fungsi database add_store_team_member_by_email belum tersedia. Jalankan migrasi 012_rbac_team_accounts.sql di Supabase SQL Editor.',
          },
          { status: 400 }
        );
      }
      if (error.message.includes('USER_NOT_FOUND')) {
        return NextResponse.json(
          {
            code: 'USER_NOT_FOUND',
            error: error.message.replace(/^USER_NOT_FOUND:\s*/i, ''),
          },
          { status: 404 }
        );
      }
      const status = error.code === '42501' ? 403 : error.code === '23505' ? 409 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json(
      {
        ok: true,
        member: data as TeamMemberItem,
        createdNewAuthUser,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
