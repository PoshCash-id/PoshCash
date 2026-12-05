import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { PaymentMethod } from '@/types/database';

interface PaymentBody {
  store_id?: string;
  amount?: number;
  payment_date?: string;
  payment_method?: PaymentMethod;
  notes?: string | null;
}

const VALID_METHODS: PaymentMethod[] = ['cash', 'qris', 'transfer'];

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

    const body = (await request.json().catch(() => ({}))) as PaymentBody;
    const storeId = (body.store_id ?? '').trim();
    const amount = Number(body.amount);
    const paymentMethod = body.payment_method ?? 'transfer';

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Nominal pembayaran harus lebih dari Rp0.' }, { status: 400 });
    }
    if (!VALID_METHODS.includes(paymentMethod)) {
      return NextResponse.json({ error: 'Metode pembayaran tidak valid.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('record_purchase_payment', {
      p_store_id: storeId,
      p_purchase_id: id,
      p_amount: amount,
      p_payment_date: body.payment_date && /^\d{4}-\d{2}-\d{2}$/.test(body.payment_date)
        ? body.payment_date
        : null,
      p_payment_method: paymentMethod,
      p_notes: body.notes?.trim() || null,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
