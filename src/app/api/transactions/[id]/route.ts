import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { checkStoreSubscriptionAccess } from '@/lib/api-auth';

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
      return NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login kembali.' },
        { status: 401 }
      );
    }

    const { data: transaction, error: trxError } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (trxError) {
      return NextResponse.json({ error: trxError.message }, { status: 400 });
    }

    if (!transaction) {
      return NextResponse.json({ error: 'Transaksi tidak ditemukan.' }, { status: 404 });
    }

    const subCheck = await checkStoreSubscriptionAccess(supabase, transaction.store_id);
    if (!subCheck.ok) return subCheck.response;

    const { data: items, error: itemsError } = await supabase
      .from('transaction_items')
      .select('*')
      .eq('transaction_id', transaction.id)
      .order('created_at', { ascending: true });

    if (itemsError) {
      return NextResponse.json({ error: itemsError.message }, { status: 400 });
    }

    return NextResponse.json({
      transaction,
      items: items ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
