import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import { fetchStoreBillingSummary } from '@/lib/subscription-server';
import type { Store } from '@/types/database';

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const fromDate = (searchParams.get('from') ?? '').trim() || undefined;
    const toDate = (searchParams.get('to') ?? '').trim() || undefined;

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { data: store, error: storeErr } = await supabase
      .from('stores')
      .select('*')
      .eq('id', storeId)
      .single();

    if (storeErr || !store) {
      return NextResponse.json({ error: 'Data toko tidak ditemukan.' }, { status: 404 });
    }

    const summary = await fetchStoreBillingSummary(
      supabase,
      store as Store,
      fromDate,
      toDate
    );

    return NextResponse.json({
      ok: true,
      summary,
      access: auth.access,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
