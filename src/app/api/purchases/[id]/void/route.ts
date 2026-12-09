import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface VoidPurchaseBody {
  store_id?: string;
  void_reason?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test((id ?? '').trim())) {
      return NextResponse.json({ error: 'ID nota pembelian tidak valid.' }, { status: 400 });
    }
    const supabase = await createClient();

    const body = (await request.json().catch(() => ({}))) as VoidPurchaseBody;
    const storeId = (body.store_id ?? '').trim();
    const voidReason = (body.void_reason ?? '').trim();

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
