import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { Category } from '@/types/database';

interface CreateCategoryBody {
  store_id?: string;
  name?: string;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as CreateCategoryBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const trimmed = (body.name ?? '').trim();
    if (!trimmed) {
      return NextResponse.json({ error: 'Nama kategori wajib diisi.' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('categories')
      .insert({ store_id: storeId, name: trimmed })
      .select('*')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        return NextResponse.json(
          { error: `Kategori "${trimmed}" sudah ada.` },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: error?.message || 'Gagal menambahkan kategori.' },
        { status: error?.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true, category: data as Category }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
