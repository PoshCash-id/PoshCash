import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type {
  ManualJournal,
  ManualJournalLine,
  ManualJournalLineInput,
} from '@/types/database';

interface CreateJournalBody {
  store_id?: string;
  journal_date?: string;
  description?: string;
  reference?: string | null;
  lines?: ManualJournalLineInput[];
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const [{ data: journals, error: jErr }, { data: lines, error: lErr }] = await Promise.all([
      supabase
        .from('manual_journals')
        .select('*')
        .eq('store_id', storeId)
        .order('journal_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('manual_journal_lines')
        .select('*')
        .eq('store_id', storeId)
        .order('created_at', { ascending: true }),
    ]);

    if (jErr || lErr) {
      const err = jErr || lErr;
      const msg =
        err?.code === '42P01'
          ? 'Tabel manual_journals belum tersedia. Jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
          : err?.message || 'Gagal memuat jurnal manual.';
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    return NextResponse.json({
      journals: (journals ?? []) as ManualJournal[],
      lines: (lines ?? []) as ManualJournalLine[],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as CreateJournalBody;
    const storeId = (body.store_id ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const journalDate = (body.journal_date ?? '').trim();
    const description = (body.description ?? '').trim();
    const reference = body.reference?.trim() || null;
    const lines = Array.isArray(body.lines) ? body.lines : [];

    if (!/^\d{4}-\d{2}-\d{2}$/.test(journalDate)) {
      return NextResponse.json({ error: 'Format tanggal jurnal tidak valid.' }, { status: 400 });
    }
    if (description.length < 2) {
      return NextResponse.json({ error: 'Keterangan / memo jurnal wajib diisi.' }, { status: 400 });
    }
    if (lines.length < 2) {
      return NextResponse.json(
        { error: 'Jurnal manual minimal memiliki 2 baris (Debit dan Kredit).' },
        { status: 400 }
      );
    }

    const sanitizedLines: ManualJournalLineInput[] = lines.map((l) => ({
      account_id: String(l.account_id),
      description: l.description?.trim() || null,
      debit: Math.max(0, Number(l.debit) || 0),
      credit: Math.max(0, Number(l.credit) || 0),
    }));

    const { data, error } = await supabase.rpc('create_manual_journal', {
      p_store_id: storeId,
      p_journal_date: journalDate,
      p_description: description,
      p_reference: reference,
      p_lines: sanitizedLines,
    });

    if (error) {
      const msg =
        error.code === 'PGRST202'
          ? 'Fungsi create_manual_journal belum tersedia. Jalankan migrasi 015_finance_accounting_module.sql di Supabase SQL Editor.'
          : error.message;
      return NextResponse.json({ error: msg }, { status: error.code === '42501' ? 403 : 400 });
    }

    return NextResponse.json({ ok: true, journal: data as ManualJournal }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
