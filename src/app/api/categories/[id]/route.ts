import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { error } = await supabase
      .from('categories')
      .delete()
      .eq('id', id)
      .eq('store_id', storeId);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: error.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
