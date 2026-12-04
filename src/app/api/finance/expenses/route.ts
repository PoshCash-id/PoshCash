import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface CreateExpenseBody {
  store_id?: string;
  expense_date?: string;
  category?: string;
  amount?: number;
  description?: string | null;
}

export async function POST(request: Request) {
  try {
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

    const body = (await request.json().catch(() => ({}))) as CreateExpenseBody;
    const storeId = (body.store_id ?? '').trim();
    const expenseDate = (body.expense_date ?? '').trim();
    const category = (body.category ?? '').trim();
    const amount = Number(body.amount);
    const description = body.description?.trim() || null;

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }
    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      return NextResponse.json({ error: 'Format tanggal pengeluaran tidak valid.' }, { status: 400 });
    }
    if (!category) {
      return NextResponse.json({ error: 'Kategori pengeluaran wajib diisi.' }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Nominal pengeluaran harus lebih dari Rp0.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('expenses')
      .insert({
        store_id: storeId,
        expense_date: expenseDate,
        category,
        amount: Math.round(amount * 100) / 100,
        description,
        created_by: user.id,
      })
      .select('*')
      .single();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json(
        {
          error:
            error.code === '42501'
              ? 'Hanya Owner atau Admin yang dapat mencatat pengeluaran.'
              : error.message,
        },
        { status }
      );
    }

    return NextResponse.json({ ok: true, expense: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
