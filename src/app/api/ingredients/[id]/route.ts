import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface UpdateIngredientBody {
  store_id?: string;
  name?: string;
  category?: string;
  base_unit?: string;
  purchase_unit?: string;
  conversion_factor?: number;
  unit_cost?: number;
  min_stock?: number;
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
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as UpdateIngredientBody;
    const storeId = (body.store_id ?? '').trim();
    const name = (body.name ?? '').trim();
    const category = (body.category ?? 'Lainnya').trim() || 'Lainnya';
    const baseUnit = (body.base_unit ?? 'gram').trim() || 'gram';
    const purchaseUnit = (body.purchase_unit ?? baseUnit).trim() || baseUnit;
    const conversionFactor = Number(body.conversion_factor ?? 1);
    const unitCost = Math.max(0, Number(body.unit_cost ?? 0) || 0);
    const minStock = Math.max(0, Number(body.min_stock ?? 0) || 0);

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;
    if (!name) {
      return NextResponse.json({ error: 'Nama bahan baku wajib diisi.' }, { status: 400 });
    }
    if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
      return NextResponse.json({ error: 'Faktor konversi harus lebih dari 0.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('ingredients')
      .update({
        name,
        category,
        base_unit: baseUnit,
        purchase_unit: purchaseUnit,
        conversion_factor: conversionFactor,
        unit_cost: unitCost,
        min_stock: minStock,
      })
      .eq('id', id)
      .eq('store_id', storeId)
      .select('*')
      .single();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ ok: true, ingredient: data });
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
      return NextResponse.json({ error: 'Sesi login berakhir.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    if (!storeId) {
      return NextResponse.json({ error: 'Parameter store_id wajib diisi.' }, { status: 400 });
    }

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    // Soft delete agar riwayat pembelian lama tetap utuh
    const { error } = await supabase
      .from('ingredients')
      .update({ is_active: false })
      .eq('id', id)
      .eq('store_id', storeId);

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
