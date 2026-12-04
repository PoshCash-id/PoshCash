'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  Ban,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import type {
  FinanceAccount,
  ManualJournal,
  ManualJournalLine,
  Store,
} from '@/types/database';
import { FinanceSubNav } from './FinanceSubNav';

interface DraftLine {
  localId: string;
  account_id: string;
  description: string;
  debit: string;
  credit: string;
}

interface ManualJournalsManagerProps {
  store: Store;
  defaultDate: string;
  initialAccounts: FinanceAccount[];
  initialJournals: ManualJournal[];
  initialLines: ManualJournalLine[];
  initialError?: string | null;
}

function makeLineId() {
  return `jl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function ManualJournalsManager({
  store,
  defaultDate,
  initialAccounts,
  initialJournals,
  initialLines,
  initialError,
}: ManualJournalsManagerProps) {
  const [accounts] = useState<FinanceAccount[]>(initialAccounts);
  const [journals, setJournals] = useState<ManualJournal[]>(initialJournals);
  const [lines, setLines] = useState<ManualJournalLine[]>(initialLines);

  const [journalDate, setJournalDate] = useState(defaultDate);
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([
    { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
    { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
  ]);

  const [saving, setSaving] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  const accountMap = useMemo(() => {
    const map = new Map<string, FinanceAccount>();
    accounts.forEach((a) => map.set(a.id, a));
    return map;
  }, [accounts]);

  const linesByJournal = useMemo(() => {
    const map = new Map<string, ManualJournalLine[]>();
    for (const l of lines) {
      const list = map.get(l.journal_id) ?? [];
      list.push(l);
      map.set(l.journal_id, list);
    }
    return map;
  }, [lines]);

  const totalDebit = useMemo(
    () => draftLines.reduce((sum, l) => sum + Math.max(0, Number(l.debit) || 0), 0),
    [draftLines]
  );

  const totalCredit = useMemo(
    () => draftLines.reduce((sum, l) => sum + Math.max(0, Number(l.credit) || 0), 0),
    [draftLines]
  );

  const difference = Math.round((totalDebit - totalCredit) * 100) / 100;
  const isBalanced = totalDebit > 0 && Math.abs(difference) < 0.01;

  function handleAddLine() {
    setDraftLines((prev) => [
      ...prev,
      { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
    ]);
  }

  function handleRemoveLine(localId: string) {
    if (draftLines.length <= 2) return;
    setDraftLines((prev) => prev.filter((l) => l.localId !== localId));
  }

  function handleUpdateLine(localId: string, field: keyof DraftLine, value: string) {
    setDraftLines((prev) =>
      prev.map((l) => {
        if (l.localId !== localId) return l;
        // Jika mengisi debit, kosongkan kredit (dan sebaliknya)
        if (field === 'debit' && Number(value) > 0) {
          return { ...l, debit: value, credit: '' };
        }
        if (field === 'credit' && Number(value) > 0) {
          return { ...l, credit: value, debit: '' };
        }
        return { ...l, [field]: value };
      })
    );
  }

  async function refreshJournals() {
    const res = await fetch(
      `/api/finance/journals?store_id=${encodeURIComponent(store.id)}`,
      { credentials: 'same-origin' }
    );
    const json = (await res.json().catch(() => ({}))) as {
      journals?: ManualJournal[];
      lines?: ManualJournalLine[];
    };
    if (res.ok) {
      setJournals(json.journals ?? []);
      setLines(json.lines ?? []);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!description.trim()) {
      setFeedback({ type: 'error', text: 'Keterangan / memo jurnal wajib diisi.' });
      return;
    }

    const payloadLines = draftLines
      .map((l) => ({
        account_id: l.account_id,
        description: l.description.trim() || null,
        debit: Math.max(0, Number(l.debit) || 0),
        credit: Math.max(0, Number(l.credit) || 0),
      }))
      .filter((l) => l.account_id && (l.debit > 0 || l.credit > 0));

    if (payloadLines.length < 2) {
      setFeedback({
        type: 'error',
        text: 'Isi minimal 2 baris akun yang valid (satu sisi Debit dan satu sisi Kredit).',
      });
      return;
    }

    if (!isBalanced) {
      setFeedback({
        type: 'error',
        text: `Jurnal belum seimbang! Selisih Debit vs Kredit sebesar ${formatRupiah(Math.abs(difference))}.`,
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/finance/journals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          journal_date: journalDate,
          description: description.trim(),
          reference: reference.trim() || null,
          lines: payloadLines,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        journal?: ManualJournal;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menyimpan jurnal manual.' });
        return;
      }

      setDescription('');
      setReference('');
      setDraftLines([
        { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
        { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
      ]);
      setFeedback({
        type: 'success',
        text: `Jurnal ${json.journal?.journal_number ?? ''} berhasil disimpan & diposting ke Buku Besar.`,
      });
      await refreshJournals();
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat menyimpan jurnal.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleVoidJournal(journal: ManualJournal) {
    const confirmed = window.confirm(
      `Batalkan (void) jurnal ${journal.journal_number}? Jurnal yang dibatalkan tidak akan dihitung di Buku Besar, Neraca, maupun Arus Kas.`
    );
    if (!confirmed) return;

    setVoidingId(journal.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/finance/journals/${journal.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: store.id }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membatalkan jurnal.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Jurnal ${journal.journal_number} telah dibatalkan (void).`,
      });
      await refreshJournals();
    } finally {
      setVoidingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <FinanceSubNav />

      <div>
        <h1 className="text-2xl font-bold text-slate-900">Jurnal Manual (Jurnal Umum)</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Catat setoran modal, prive pemilik, pembelian aset/peralatan, atau penyesuaian akuntansi
          dengan prinsip berpasangan (Total Debit = Total Kredit).
        </p>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Form Input Jurnal */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden"
      >
        <div className="border-b border-slate-100 px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Buat Entri Jurnal Baru</h2>
          </div>
          <button
            type="button"
            onClick={handleAddLine}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Baris
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Jurnal <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={journalDate}
                onChange={(e) => setJournalDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Keterangan / Memo <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Setoran modal awal pemilik / Beli mesin kopi"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                No. Referensi (Opsional)
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="No. kwitansi / bukti"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          {/* Tabel Baris Debit / Kredit */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3 py-2.5 font-semibold min-w-[220px]">Akun</th>
                  <th className="px-3 py-2.5 font-semibold min-w-[160px]">Catatan Baris</th>
                  <th className="px-3 py-2.5 font-semibold text-right w-40">Debit (Rp)</th>
                  <th className="px-3 py-2.5 font-semibold text-right w-40">Kredit (Rp)</th>
                  <th className="px-3 py-2.5 font-semibold text-right w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {draftLines.map((line) => (
                  <tr key={line.localId}>
                    <td className="px-3 py-2">
                      <select
                        value={line.account_id}
                        onChange={(e) =>
                          handleUpdateLine(line.localId, 'account_id', e.target.value)
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        <option value="">-- Pilih Akun --</option>
                        {accounts
                          .filter((acc) => acc.is_postable !== false)
                          .map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.code} — {acc.name}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={line.description}
                        onChange={(e) =>
                          handleUpdateLine(line.localId, 'description', e.target.value)
                        }
                        placeholder="Opsional"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={line.debit}
                        onChange={(e) => handleUpdateLine(line.localId, 'debit', e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs font-semibold text-slate-900 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={line.credit}
                        onChange={(e) => handleUpdateLine(line.localId, 'credit', e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs font-semibold text-slate-900 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={draftLines.length <= 2}
                        onClick={() => handleRemoveLine(line.localId)}
                        className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-30"
                        title="Hapus baris"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900 tabular-nums">
                  <td colSpan={2} className="px-3 py-2.5 text-right">
                    Total
                  </td>
                  <td className="px-3 py-2.5 text-right">{formatRupiah(totalDebit)}</td>
                  <td className="px-3 py-2.5 text-right">{formatRupiah(totalCredit)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Indikator Seimbang Real-time */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-nums ${
                totalDebit === 0 && totalCredit === 0
                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                  : isBalanced
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {isBalanced ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Seimbang (Balanced) — {formatRupiah(totalDebit)}</span>
                </>
              ) : totalDebit === 0 && totalCredit === 0 ? (
                <span>Isi nominal Debit dan Kredit hingga seimbang</span>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Belum Seimbang — Selisih {formatRupiah(Math.abs(difference))}
                  </span>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={saving || !isBalanced}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? 'Menyimpan...' : 'Simpan & Posting Jurnal'}
            </button>
          </div>
        </div>
      </form>

      {/* Daftar Riwayat Jurnal */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Riwayat Jurnal Manual ({journals.length})
          </h2>
        </div>

        {journals.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada Jurnal Manual yang dicatat.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {journals.map((j) => {
              const jLines = linesByJournal.get(j.id) ?? [];
              const isVoid = j.status === 'voided';
              return (
                <div key={j.id} className={`p-5 space-y-3 ${isVoid ? 'bg-slate-50/70 opacity-70' : ''}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-800">
                          {j.journal_number}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDateID(`${j.journal_date}T00:00:00+07:00`)}
                        </span>
                        {isVoid ? (
                          <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            VOID
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                            POSTED
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-slate-900 mt-1">{j.description}</p>
                      {j.reference && (
                        <p className="text-xs text-slate-500">Ref: {j.reference}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatRupiah(j.total_debit)}
                      </span>
                      {!isVoid && (
                        <button
                          type="button"
                          disabled={voidingId === j.id}
                          onClick={() => handleVoidJournal(j)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          {voidingId === j.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Ban className="h-3 w-3" />
                          )}
                          Void
                        </button>
                      )}
                    </div>
                  </div>

                  {jLines.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
                            <th className="px-3 py-1.5 font-semibold">Akun</th>
                            <th className="px-3 py-1.5 font-semibold">Keterangan</th>
                            <th className="px-3 py-1.5 font-semibold text-right">Debit</th>
                            <th className="px-3 py-1.5 font-semibold text-right">Kredit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {jLines.map((line) => {
                            const acc = accountMap.get(line.account_id);
                            return (
                              <tr key={line.id}>
                                <td className="px-3 py-1.5 font-medium text-slate-800">
                                  {acc ? `${acc.code} — ${acc.name}` : line.account_id}
                                </td>
                                <td className="px-3 py-1.5 text-slate-500">
                                  {line.description || '-'}
                                </td>
                                <td className="px-3 py-1.5 text-right text-slate-900">
                                  {Number(line.debit) > 0 ? formatRupiah(line.debit) : '-'}
                                </td>
                                <td className="px-3 py-1.5 text-right text-slate-900">
                                  {Number(line.credit) > 0 ? formatRupiah(line.credit) : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
