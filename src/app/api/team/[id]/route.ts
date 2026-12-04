import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { CANONICAL_ROLES } from '@/lib/rbac';
import type { CanonicalStoreRole, TeamMemberItem } from '@/types/database';

interface UpdateTeamMemberBody {
  store_id?: string;
  role?: string;
  is_active?: boolean;
  display_name?: string | null;
  notes?: string | null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: memberId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as UpdateTeamMemberBody;

    const storeId = (body.store_id ?? '').trim();
    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (!memberId) {
      return NextResponse.json({ error: 'ID anggota tidak valid.' }, { status: 400 });
    }

    let nextRole: CanonicalStoreRole | null = null;
    if (body.role !== undefined) {
      const candidate = body.role.trim().toLowerCase() as CanonicalStoreRole;
      if (!CANONICAL_ROLES.includes(candidate)) {
        return NextResponse.json(
          { error: 'Peran tidak valid. Pilih antara owner, kasir, atau produksi.' },
          { status: 400 }
        );
      }
      nextRole = candidate;
    }

    const { data, error } = await supabase.rpc('update_store_team_member', {
      p_store_id: storeId,
      p_member_id: memberId,
      p_role: nextRole,
      p_is_active: typeof body.is_active === 'boolean' ? body.is_active : null,
      p_display_name: body.display_name !== undefined ? body.display_name : null,
      p_notes: body.notes !== undefined ? body.notes : null,
    });

    if (error) {
      if (error.code === 'PGRST202') {
        return NextResponse.json(
          {
            error:
              'Fungsi database update_store_team_member belum tersedia. Jalankan migrasi 012_rbac_team_accounts.sql di Supabase SQL Editor.',
          },
          { status: 400 }
        );
      }
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({
      ok: true,
      member: data as TeamMemberItem,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
