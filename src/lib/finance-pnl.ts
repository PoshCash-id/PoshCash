import type { SupabaseClient } from '@supabase/supabase-js';
import type { JournalPnlLineSummary } from '@/types/enterprise';

/**
 * Mengambil ringkasan mutasi akun Laba Rugi (revenue & expense) dari Jurnal Manual
 * yang berstatus 'posted' dalam rentang tanggal tertentu.
 * Aman bila tabel belum dimigrasi — akan mengembalikan array kosong tanpa mengganggu RPC utama.
 */
export async function fetchJournalPnlLines(
  supabase: SupabaseClient,
  storeId: string,
  fromDate: string,
  toDate: string
): Promise<JournalPnlLineSummary[]> {
  try {
    const { data: journals, error: jErr } = await supabase
      .from('manual_journals')
      .select('id')
      .eq('store_id', storeId)
      .eq('status', 'posted')
      .gte('journal_date', fromDate)
      .lte('journal_date', toDate);

    if (jErr || !journals || journals.length === 0) {
      return [];
    }

    const journalIds = journals.map((j) => j.id as string);

    const [{ data: lines, error: lErr }, { data: accounts, error: aErr }] = await Promise.all([
      supabase
        .from('manual_journal_lines')
        .select('account_id, debit, credit')
        .eq('store_id', storeId)
        .in('journal_id', journalIds),
      supabase
        .from('finance_accounts')
        .select('id, code, name, account_type')
        .eq('store_id', storeId)
        .in('account_type', ['revenue', 'expense']),
    ]);

    if (lErr || aErr || !lines || !accounts) {
      return [];
    }

    const accountMap = new Map<
      string,
      { code: string; name: string; account_type: 'revenue' | 'expense' }
    >();
    for (const acc of accounts) {
      if (acc.account_type === 'revenue' || acc.account_type === 'expense') {
        accountMap.set(acc.id as string, {
          code: String(acc.code),
          name: String(acc.name),
          account_type: acc.account_type,
        });
      }
    }

    const agg = new Map<string, JournalPnlLineSummary>();
    for (const line of lines) {
      const acc = accountMap.get(line.account_id as string);
      if (!acc) continue;
      const debit = Number(line.debit ?? 0);
      const credit = Number(line.credit ?? 0);
      const delta = acc.account_type === 'revenue' ? credit - debit : debit - credit;
      const existing = agg.get(acc.code);
      if (existing) {
        existing.net_amount += delta;
      } else {
        agg.set(acc.code, {
          account_code: acc.code,
          account_name: acc.name,
          account_type: acc.account_type,
          net_amount: delta,
        });
      }
    }

    return Array.from(agg.values())
      .filter((item) => Math.abs(item.net_amount) >= 0.01)
      .sort((a, b) => a.account_code.localeCompare(b.account_code));
  } catch {
    return [];
  }
}

/**
 * Mengembalikan tanggal ISO (YYYY-MM-DD) H-1 dari tanggal input (tanpa pergeseran timezone).
 */
export function getPreviousIsoDate(isoDate: string): string {
  const parts = isoDate.split('-').map((v) => Number.parseInt(v, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  d.setUTCDate(d.getUTCDate() - 1);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
