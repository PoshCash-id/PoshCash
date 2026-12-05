import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

const VALID_TYPES = ['all', 'sale', 'void', 'restock', 'opname', 'initial'];

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export async function GET(request: Request) {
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

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const productId = (searchParams.get('product_id') ?? '').trim();
    const fromDate = (searchParams.get('from') ?? '').trim();
    const toDate = (searchParams.get('to') ?? '').trim();
    const mutationType = (searchParams.get('type') ?? 'all').trim();
    const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(10, Number.parseInt(searchParams.get('pageSize') ?? '25', 10) || 25)
    );

    if (!storeId || !productId) {
      return NextResponse.json(
        { error: 'Parameter store_id dan product_id wajib diisi.' },
        { status: 400 }
      );
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
      return NextResponse.json({ error: 'Rentang tanggal tidak valid.' }, { status: 400 });
    }

    const safeType = VALID_TYPES.includes(mutationType) ? mutationType : 'all';
    const offset = (page - 1) * pageSize;

    const { data, error } = await supabase.rpc('get_stock_card', {
      p_store_id: storeId,
      p_product_id: productId,
      p_from_date: fromDate,
      p_to_date: toDate,
      p_mutation_type: safeType,
      p_limit: pageSize,
      p_offset: offset,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi database get_stock_card belum tersedia. Jalankan migrasi 008_stock_card_and_opname.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status });
    }

    const totalCount = data?.summary?.total_mutations ?? 0;

    return NextResponse.json({
      product: data.product,
      summary: data.summary,
      rows: data.rows ?? [],
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
