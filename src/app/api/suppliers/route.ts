import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

interface CreateSupplierBody {
  store_id?: string;
  name?: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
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

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .eq('store_id', storeId)
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ suppliers: data ?? [] });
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

    const body = (await request.json().catch(() => ({}))) as CreateSupplierBody;
    const storeId = (body.store_id ?? '').trim();
    const name = (body.name ?? '').trim();

    if (!storeId) {
      return NextResponse.json({ error: 'ID toko wajib diisi.' }, { status: 400 });
    }

    if (!name) {
      return NextResponse.json({ error: 'Nama supplier wajib diisi.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('suppliers')
      .insert({
        store_id: storeId,
        name,
        phone: body.phone?.trim() || null,
        address: body.address?.trim() || null,
        notes: body.notes?.trim() || null,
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
              ? 'Hanya Owner atau Admin yang dapat menambah supplier.'
              : error.message,
        },
        { status }
      );
    }

    return NextResponse.json({ ok: true, supplier: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
