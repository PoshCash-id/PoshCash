import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { FinanceAccount } from '@/types/database';

interface UpdateAccountBody {
  store_id?: string;
  name?: string;
  is_postable?: boolean;
  is_active?: boolean;
  parent_id?: string | null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: accountId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as UpdateAccountBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (!accountId) {
      return NextResponse.json({ error: 'ID akun tidak valid.' }, { status: 400 });
    }

    if (body.name !== undefined && !body.name.trim()) {
      return NextResponse.json({ error: 'Nama akun tidak boleh kosong.' }, { status: 400 });
    }

    const clearParent = body.parent_id === null || body.parent_id === '';
    const parentId =
      typeof body.parent_id === 'string' && body.parent_id.trim() !== ''
        ? body.parent_id.trim()
        : null;

    const { data, error } = await supabase.rpc('update_finance_account', {
      p_store_id: storeId,
      p_account_id: accountId,
      p_name: body.name !== undefined ? body.name.trim() : null,
      p_is_postable: typeof body.is_postable === 'boolean' ? body.is_postable : null,
      p_is_active: typeof body.is_active === 'boolean' ? body.is_active : null,
      p_parent_id: parentId,
      p_clear_parent: clearParent && body.parent_id !== undefined,
    });

    if (error) {
      // Fallback aman bila migrasi 016 belum dijalankan di Supabase
      if (error.code === 'PGRST202') {
        const updatePayload: { name?: string; is_active?: boolean } = {};
        if (body.name !== undefined) updatePayload.name = body.name.trim();
        if (typeof body.is_active === 'boolean') updatePayload.is_active = body.is_active;

        const { data: fallbackAcc, error: fbErr } = await supabase
          .from('finance_accounts')
          .update(updatePayload)
          .eq('id', accountId)
          .eq('store_id', storeId)
          .select('*')
          .single();

        if (fbErr || !fallbackAcc) {
          return NextResponse.json(
            { error: fbErr?.message || 'Gagal memperbarui akun COA.' },
            { status: 400 }
          );
        }

        return NextResponse.json({
          ok: true,
          account: fallbackAcc as FinanceAccount,
        });
      }

      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({
      ok: true,
      account: data as FinanceAccount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
