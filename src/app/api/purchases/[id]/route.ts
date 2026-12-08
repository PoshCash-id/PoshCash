import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

export async function GET(
  _request: Request,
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

    const { data: purchase, error: purchaseError } = await supabase
      .from('purchases')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (purchaseError) {
      return NextResponse.json({ error: purchaseError.message }, { status: 400 });
    }
    if (!purchase) {
      return NextResponse.json({ error: 'Nota pembelian tidak ditemukan.' }, { status: 404 });
    }

    const auth = await requireApiRole(supabase, purchase.store_id, ['owner']);
    if (!auth.ok) return auth.response;

    const [{ data: supplier }, { data: items }, { data: payments }] = await Promise.all([
      supabase
        .from('suppliers')
        .select('*')
        .eq('id', purchase.supplier_id)
        .eq('store_id', purchase.store_id)
        .maybeSingle(),
      supabase
        .from('purchase_items')
        .select('*')
        .eq('purchase_id', purchase.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('purchase_payments')
        .select('*')
        .eq('purchase_id', purchase.id)
        .eq('store_id', purchase.store_id)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    return NextResponse.json({
      purchase,
      supplier: supplier ?? null,
      items: items ?? [],
      payments: payments ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
