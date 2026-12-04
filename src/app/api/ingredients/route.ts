import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface CreateIngredientBody {
  store_id?: string;
  name?: string;
  category?: string;
  base_unit?: string;
  purchase_unit?: string;
  conversion_factor?: number;
  current_stock?: number;
  unit_cost?: number;
  min_stock?: number;
}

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

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase
      .from('ingredients')
      .select('*')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ingredients: data ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as CreateIngredientBody;
    const storeId = (body.store_id ?? '').trim();
    const name = (body.name ?? '').trim();
    const category = (body.category ?? 'Lainnya').trim() || 'Lainnya';
    const baseUnit = (body.base_unit ?? 'gram').trim() || 'gram';
    const purchaseUnit = (body.purchase_unit ?? baseUnit).trim() || baseUnit;
    const conversionFactor = Number(body.conversion_factor ?? 1);
    const currentStock = Math.max(0, Number(body.current_stock ?? 0) || 0);
    const unitCost = Math.max(0, Number(body.unit_cost ?? 0) || 0);
    const minStock = Math.max(0, Number(body.min_stock ?? 0) || 0);

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }
    if (!name) {
      return NextResponse.json({ error: 'Nama bahan baku wajib diisi.' }, { status: 400 });
    }
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
      return NextResponse.json({ error: 'Faktor konversi harus lebih dari 0.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('ingredients')
      .insert({
        store_id: storeId,
        name,
        category,
        base_unit: baseUnit,
        purchase_unit: purchaseUnit,
        conversion_factor: conversionFactor,
        current_stock: currentStock,
        unit_cost: unitCost,
        min_stock: minStock,
        is_active: true,
      })
      .select('*')
      .single();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json(
        {
          error:
            error.code === '42501'
              ? 'Hanya Owner atau Admin yang dapat menambah bahan baku.'
              : error.message,
        },
        { status }
      );
    }

    // Catat log stok awal bila stok awal > 0
    if (currentStock > 0) {
      await supabase.from('ingredient_stock_logs').insert({
        store_id: storeId,
        ingredient_id: data.id,
        change_qty: currentStock,
        balance_after: currentStock,
        unit_cost: unitCost,
        reference_type: 'initial',
        reference_id: null,
        notes: 'Stok awal bahan baku baru',
        created_by: user.id,
      });
    }

    return NextResponse.json({ ok: true, ingredient: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
