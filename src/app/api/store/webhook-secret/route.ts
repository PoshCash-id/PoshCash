import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as { store_id?: string };
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase.rpc('regenerate_store_webhook_secret', {
      p_store_id: storeId,
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi regenerate_store_webhook_secret belum tersedia. Jalankan migrasi 017_online_orders_and_webhooks.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: error.code === '42501' ? 403 : 400 });
    }

    return NextResponse.json({ ok: true, webhook_secret: String(data) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
