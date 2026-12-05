import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface VoidPurchaseBody {
  store_id?: string;
  void_reason?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as VoidPurchaseBody;
    const storeId = (body.store_id ?? '').trim();
    const voidReason = (body.void_reason ?? '').trim();

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;
    if (voidReason.length < 3) {
      return NextResponse.json(
        { error: 'Alasan void pembelian wajib diisi minimal 3 karakter.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('void_purchase', {
      p_store_id: storeId,
      p_purchase_id: id,
      p_void_reason: voidReason,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ ok: true, purchase: data }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
