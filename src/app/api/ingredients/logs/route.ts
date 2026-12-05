import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();
    const ingredientId = (searchParams.get('ingredient_id') ?? '').trim();
    const limit = Math.min(100, Math.max(5, Number.parseInt(searchParams.get('limit') ?? '30', 10) || 30));

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    let query = supabase
      .from('ingredient_stock_logs')
      .select('*')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (ingredientId) {
      query = query.eq('ingredient_id', ingredientId);
    }

    const { data, error } = await query;

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ logs: data ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
