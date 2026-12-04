import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: journalId } = await context.params;
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as { store_id?: string };
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const { data, error } = await supabase.rpc('void_manual_journal', {
      p_store_id: storeId,
      p_journal_id: journalId,
    });

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: error.code === '42501' ? 403 : 400 }
      );
    }

    return NextResponse.json({ ok: true, journal: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
