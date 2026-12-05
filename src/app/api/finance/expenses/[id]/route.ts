import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface UpdateExpenseBody {
  store_id?: string;
  expense_date?: string;
  category?: string;
  amount?: number;
  description?: string | null;
}

export async function PATCH(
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
      return NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login kembali.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as UpdateExpenseBody;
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
      .update({
        expense_date: expenseDate,
        category,
        amount: Math.round(amount * 100) / 100,
        description,
      })
      .eq('id', id)
      .eq('store_id', storeId)
      .select('*')
      .single();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json(
        {
          error:
            error.code === '42501'
              ? 'Hanya Owner atau Admin yang dapat mengubah pengeluaran.'
              : error.message,
        },
        { status }
      );
    }

    return NextResponse.json({ ok: true, expense: data }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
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
      return NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login kembali.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', id)
      .eq('store_id', storeId);

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json(
        {
          error:
            error.code === '42501'
              ? 'Hanya Owner atau Admin yang dapat menghapus pengeluaran.'
              : error.message,
        },
        { status }
      );
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
