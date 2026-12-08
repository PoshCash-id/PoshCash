'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  Ban,
  Search,
  X,
  ChevronDown,
  Scale,
  RotateCcw,
  Printer,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type {
  FinanceAccount,
  FinanceAccountType,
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

const ACCOUNT_TYPE_LABEL: Record<FinanceAccountType, string> = {
  asset: 'Aset',
  liability: 'Kewajiban',
  equity: 'Ekuitas',
  revenue: 'Pendapatan',
  expense: 'Beban',
};

const ACCOUNT_TYPE_BADGE: Record<FinanceAccountType, string> = {
  asset: 'bg-blue-50 text-blue-700',
  liability: 'bg-amber-50 text-amber-800',
  equity: 'bg-purple-50 text-purple-700',
  revenue: 'bg-emerald-50 text-emerald-700',
  expense: 'bg-rose-50 text-rose-700',
};

function makeLineId() {
  return `jl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface AccountComboboxProps {
  accounts: FinanceAccount[];
  value: string;
  onChange: (accountId: string) => void;
  hasError?: boolean;
}

function AccountCombobox({ accounts, value, onChange, hasError }: AccountComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === value) ?? null,
    [accounts, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (acc) =>
        acc.code.toLowerCase().includes(q) ||
        acc.name.toLowerCase().includes(q) ||
        ACCOUNT_TYPE_LABEL[acc.account_type].toLowerCase().includes(q)
    );
  }, [accounts, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  function openDropdown() {
    setOpen(true);
    setQuery('');
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
  }

  function pickAccount(accountId: string) {
    onChange(accountId);
    setOpen(false);
    setQuery('');
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : openDropdown())}
          className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
            hasError
              ? 'border-amber-300 bg-amber-50/40 text-slate-900'
              : open
                ? 'border-emerald-500 bg-white ring-2 ring-emerald-500/15 text-slate-900'
                : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 text-slate-900'
          }`}
        >
          {selectedAccount ? (
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono font-bold text-slate-700 shrink-0">
                {selectedAccount.code}
              </span>
              <span className="truncate font-medium text-slate-900">{selectedAccount.name}</span>
            </span>
          ) : (
            <span className="text-slate-400 truncate">Cari kode atau nama akun (CoA)...</span>
          )}
          <span className="flex items-center gap-1 shrink-0">
            {selectedAccount && (
              <span
                role="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange('');
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                title="Hapus pilihan akun"
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </span>
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden animate-posh-in min-w-[260px]">
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((prev) => Math.min(filtered.length - 1, prev + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((prev) => Math.max(0, prev - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const picked = filtered[activeIndex];
                    if (picked) pickAccount(picked.id);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setOpen(false);
                  }
                }}
                placeholder="Ketik kode (mis. 1101) atau nama akun..."
                className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Hapus kata kunci akun"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto thin-scrollbar py-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-500">
                Akun CoA tidak ditemukan.
              </p>
            ) : (
              filtered.map((acc, idx) => {
                const isSelected = acc.id === value;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => pickAccount(acc.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-emerald-50 text-emerald-900 font-semibold'
                        : isHighlighted
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-slate-600 shrink-0">
                        {acc.code}
                      </span>
                      <span className="truncate">{acc.name}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        ACCOUNT_TYPE_BADGE[acc.account_type]
                      }`}
                    >
                      {ACCOUNT_TYPE_LABEL[acc.account_type]}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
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

  // Filter riwayat jurnal
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<'all' | 'posted' | 'voided'>('all');

  const [saving, setSaving] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  const postableAccounts = useMemo(
    () =>
      accounts
        .filter((acc) => acc.is_postable !== false)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [accounts]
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

  const missingAccountLineCount = useMemo(
    () =>
      draftLines.filter(
        (l) => !l.account_id && (Math.max(0, Number(l.debit) || 0) > 0 || Math.max(0, Number(l.credit) || 0) > 0)
      ).length,
    [draftLines]
  );

  const validLinesCount = useMemo(
    () =>
      draftLines.filter(
        (l) =>
          Boolean(l.account_id) &&
          (Math.max(0, Number(l.debit) || 0) > 0 || Math.max(0, Number(l.credit) || 0) > 0)
      ).length,
    [draftLines]
  );

  const filteredJournals = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return journals.filter((j) => {
      if (historyStatus !== 'all' && j.status !== historyStatus) return false;
      if (!q) return true;
      const jLines = linesByJournal.get(j.id) ?? [];
      const matchHeader =
        j.journal_number.toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        (j.reference ?? '').toLowerCase().includes(q);
      if (matchHeader) return true;
      return jLines.some((l) => {
        const acc = accountMap.get(l.account_id);
        return (
          (acc && (acc.code.toLowerCase().includes(q) || acc.name.toLowerCase().includes(q))) ||
          (l.description ?? '').toLowerCase().includes(q)
        );
      });
    });
  }, [journals, historySearch, historyStatus, linesByJournal, accountMap]);

  function handleAddLine() {
    setDraftLines((prev) => [
      ...prev,
      { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
    ]);
  }

  function handleResetDraft() {
    setDescription('');
    setReference('');
    setDraftLines([
      { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
      { localId: makeLineId(), account_id: '', description: '', debit: '', credit: '' },
    ]);
    setFeedback(null);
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

  function handleFillBalancingAmount(localId: string, side: 'debit' | 'credit') {
    const absDiff = Math.abs(difference);
    if (absDiff <= 0) return;
    handleUpdateLine(localId, side, String(absDiff));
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

    if (missingAccountLineCount > 0) {
      setFeedback({
        type: 'error',
        text: `Ada ${missingAccountLineCount} baris yang sudah diisi nominal tetapi belum memilih akun (CoA).`,
      });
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

  const canSubmit = isBalanced && missingAccountLineCount === 0 && validLinesCount >= 2;

  return (
    <div className="space-y-5 animate-posh-in">
      <FinanceSubNav />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Jurnal Manual (Jurnal Umum)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Catat setoran modal, prive pemilik, pembelian aset/peralatan, atau penyesuaian akuntansi
            dengan prinsip berpasangan (Total Debit = Total Kredit).
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={filteredJournals.length === 0}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Printer className="h-4 w-4 text-emerald-600" />
          Cetak Jurnal A4
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm animate-posh-in print:hidden ${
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

      {/* Form Input Jurnal (Non-Print) */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs print:hidden"
      >
        <div className="border-b border-slate-100 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Buat Entri Jurnal Baru</h2>
              <p className="text-xs text-slate-500">
                Ketik kode atau nama akun pada kolom CoA untuk pencarian cepat.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDraft}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={handleAddLine}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Baris
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Jurnal <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={journalDate}
                onChange={(e) => setJournalDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-sm text-slate-900 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Keterangan / Memo <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Setoran modal awal pemilik / Beli mesin kopi"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                No. Referensi (Opsional)
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="No. kwitansi / bukti"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          {/* Baris Debit / Kredit — Desktop */}
          <div className="hidden md:block rounded-xl border border-slate-200/90">
            <div className="grid grid-cols-12 gap-2.5 border-b border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs font-semibold text-slate-600 rounded-t-xl">
              <div className="col-span-4">Akun (CoA)</div>
              <div className="col-span-3">Catatan Baris</div>
              <div className="col-span-2 text-right">Debit (Rp)</div>
              <div className="col-span-2 text-right">Kredit (Rp)</div>
              <div className="col-span-1 text-right">Hapus</div>
            </div>

            <div className="divide-y divide-slate-100">
              {draftLines.map((line, idx) => {
                const debitNum = Math.max(0, Number(line.debit) || 0);
                const creditNum = Math.max(0, Number(line.credit) || 0);
                const missingAcc = !line.account_id && (debitNum > 0 || creditNum > 0);
                const canFillDebit = difference < 0 && debitNum === 0 && creditNum === 0;
                const canFillCredit = difference > 0 && debitNum === 0 && creditNum === 0;

                return (
                  <div
                    key={line.localId}
                    className="grid grid-cols-12 gap-2.5 items-start px-3.5 py-2.5 hover:bg-slate-50/40 transition-colors"
                  >
                    <div className="col-span-4">
                      <AccountCombobox
                        accounts={postableAccounts}
                        value={line.account_id}
                        onChange={(val) => handleUpdateLine(line.localId, 'account_id', val)}
                        hasError={missingAcc}
                      />
                      {missingAcc && (
                        <p className="mt-1 text-[10px] font-medium text-amber-700">
                          Pilih akun untuk baris #{idx + 1}
                        </p>
                      )}
                    </div>

                    <div className="col-span-3">
                      <input
                        type="text"
                        value={line.description}
                        onChange={(e) =>
                          handleUpdateLine(line.localId, 'description', e.target.value)
                        }
                        placeholder="Catatan opsional"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                      />
                    </div>

                    <div className="col-span-2">
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={line.debit}
                        onChange={(e) => handleUpdateLine(line.localId, 'debit', e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 text-right text-xs font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                      />
                      {canFillDebit && (
                        <button
                          type="button"
                          onClick={() => handleFillBalancingAmount(line.localId, 'debit')}
                          className="mt-1 w-full text-right text-[10px] font-semibold text-emerald-700 hover:underline tabular-nums"
                        >
                          Isi {formatRupiah(Math.abs(difference))}
                        </button>
                      )}
                    </div>

                    <div className="col-span-2">
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={line.credit}
                        onChange={(e) => handleUpdateLine(line.localId, 'credit', e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 text-right text-xs font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                      />
                      {canFillCredit && (
                        <button
                          type="button"
                          onClick={() => handleFillBalancingAmount(line.localId, 'credit')}
                          className="mt-1 w-full text-right text-[10px] font-semibold text-emerald-700 hover:underline tabular-nums"
                        >
                          Isi {formatRupiah(Math.abs(difference))}
                        </button>
                      )}
                    </div>

                    <div className="col-span-1 flex justify-end pt-0.5">
                      <button
                        type="button"
                        disabled={draftLines.length <= 2}
                        onClick={() => handleRemoveLine(line.localId)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                        title="Hapus baris"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-12 gap-2.5 border-t border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs font-bold text-slate-900 tabular-nums rounded-b-xl">
              <div className="col-span-7 text-right text-slate-600">Total Debit &amp; Kredit</div>
              <div className="col-span-2 text-right text-slate-900">{formatRupiah(totalDebit)}</div>
              <div className="col-span-2 text-right text-slate-900">
                {formatRupiah(totalCredit)}
              </div>
              <div className="col-span-1" />
            </div>
          </div>

          {/* Baris Debit / Kredit — Mobile Stacked Cards */}
          <div className="md:hidden space-y-3">
            {draftLines.map((line, idx) => {
              const debitNum = Math.max(0, Number(line.debit) || 0);
              const creditNum = Math.max(0, Number(line.credit) || 0);
              const missingAcc = !line.account_id && (debitNum > 0 || creditNum > 0);
              const canFillDebit = difference < 0 && debitNum === 0 && creditNum === 0;
              const canFillCredit = difference > 0 && debitNum === 0 && creditNum === 0;

              return (
                <div
                  key={line.localId}
                  className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Baris #{idx + 1}
                    </span>
                    <button
                      type="button"
                      disabled={draftLines.length <= 2}
                      onClick={() => handleRemoveLine(line.localId)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-30"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Akun (CoA)
                    </label>
                    <AccountCombobox
                      accounts={postableAccounts}
                      value={line.account_id}
                      onChange={(val) => handleUpdateLine(line.localId, 'account_id', val)}
                      hasError={missingAcc}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Debit (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={line.debit}
                        onChange={(e) => handleUpdateLine(line.localId, 'debit', e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right text-xs font-semibold text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none"
                      />
                      {canFillDebit && (
                        <button
                          type="button"
                          onClick={() => handleFillBalancingAmount(line.localId, 'debit')}
                          className="mt-1 text-[10px] font-semibold text-emerald-700 hover:underline tabular-nums"
                        >
                          Isi selisih ({formatRupiah(Math.abs(difference))})
                        </button>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Kredit (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="100"
                        value={line.credit}
                        onChange={(e) => handleUpdateLine(line.localId, 'credit', e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right text-xs font-semibold text-slate-900 tabular-nums focus:border-emerald-500 focus:outline-none"
                      />
                      {canFillCredit && (
                        <button
                          type="button"
                          onClick={() => handleFillBalancingAmount(line.localId, 'credit')}
                          className="mt-1 text-[10px] font-semibold text-emerald-700 hover:underline tabular-nums"
                        >
                          Isi selisih ({formatRupiah(Math.abs(difference))})
                        </button>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    value={line.description}
                    onChange={(e) => handleUpdateLine(line.localId, 'description', e.target.value)}
                    placeholder="Catatan baris (opsional)"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              );
            })}

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs tabular-nums">
              <div>
                <p className="text-[11px] text-slate-500">Total Debit</p>
                <p className="font-bold text-slate-900">{formatRupiah(totalDebit)}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-500">Total Kredit</p>
                <p className="font-bold text-slate-900">{formatRupiah(totalCredit)}</p>
              </div>
            </div>
          </div>

          {/* Indikator Keseimbangan Debit vs Kredit & Tombol Simpan */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div
              className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold tabular-nums ${
                totalDebit === 0 && totalCredit === 0
                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                  : isBalanced && missingAccountLineCount === 0
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : isBalanced && missingAccountLineCount > 0
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {isBalanced && missingAccountLineCount === 0 ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Seimbang (Balanced) &mdash; Debit &amp; Kredit sama-sama{' '}
                    {formatRupiah(totalDebit)}
                  </span>
                </>
              ) : isBalanced && missingAccountLineCount > 0 ? (
                <>
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Nominal seimbang, namun masih ada {missingAccountLineCount} baris belum memilih
                    akun CoA.
                  </span>
                </>
              ) : totalDebit === 0 && totalCredit === 0 ? (
                <>
                  <Scale className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>Isi akun serta nominal Debit dan Kredit hingga seimbang.</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                  <span>
                    Belum Seimbang &mdash; Selisih {formatRupiah(Math.abs(difference))} (
                    {difference > 0 ? 'butuh tambahan di sisi Kredit' : 'butuh tambahan di sisi Debit'})
                  </span>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={saving || !canSubmit}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? 'Menyimpan...' : 'Simpan & Posting Jurnal'}
            </button>
          </div>
        </div>
      </form>

      {/* Daftar Riwayat Jurnal (Printable) */}
      <div id="printable-journals-report" className="space-y-4">
        <PrintDocumentHeader title="Laporan Jurnal Manual (Jurnal Umum)" store={store}>
          <p>
            Status Filter:{' '}
            <strong className="uppercase">
              {historyStatus === 'all' ? 'Semua' : historyStatus}
            </strong>{' '}
            &middot; Jumlah Jurnal: <strong>{filteredJournals.length}</strong>
            {historySearch.trim() ? ` · Pencarian: "${historySearch.trim()}"` : ''}
          </p>
        </PrintDocumentHeader>

        <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
          <div className="border-b border-slate-100 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:border-slate-300">
            <h2 className="text-sm font-bold text-slate-900">
              Riwayat Jurnal Manual ({filteredJournals.length}
              {filteredJournals.length !== journals.length ? ` dari ${journals.length}` : ''})
            </h2>

            {journals.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="relative flex-1 sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari no. jurnal, memo, akun..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                />
                {historySearch && (
                  <button
                    type="button"
                    onClick={() => setHistorySearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Hapus pencarian riwayat"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50/70 p-0.5 text-xs">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'posted', label: 'Posted' },
                    { id: 'voided', label: 'Void' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHistoryStatus(tab.id)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                      historyStatus === tab.id
                        ? 'bg-white text-emerald-700 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {filteredJournals.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {journals.length === 0
              ? 'Belum ada Jurnal Manual yang dicatat.'
              : 'Tidak ada jurnal yang cocok dengan kata kunci atau status yang dipilih.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredJournals.map((j) => {
              const jLines = linesByJournal.get(j.id) ?? [];
              const isVoid = j.status === 'voided';
              return (
                <div
                  key={j.id}
                  className={`p-5 space-y-3 break-inside-avoid ${isVoid ? 'bg-slate-50/70 opacity-75' : ''}`}
                >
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

                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatRupiah(j.total_debit)}
                      </span>
                      {!isVoid && (
                        <button
                          type="button"
                          disabled={voidingId === j.id}
                          onClick={() => handleVoidJournal(j)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 print:hidden"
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
                    <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-500">
                            <th className="px-3 py-2 font-semibold">Akun</th>
                            <th className="px-3 py-2 font-semibold">Keterangan</th>
                            <th className="px-3 py-2 font-semibold text-right">Debit</th>
                            <th className="px-3 py-2 font-semibold text-right">Kredit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 tabular-nums">
                          {jLines.map((line) => {
                            const acc = accountMap.get(line.account_id);
                            return (
                              <tr key={line.id}>
                                <td className="px-3 py-2 font-medium text-slate-800">
                                  {acc ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className="font-mono text-slate-500">{acc.code}</span>
                                      <span>{acc.name}</span>
                                    </span>
                                  ) : (
                                    line.account_id
                                  )}
                                </td>
                                <td className="px-3 py-2 text-slate-500">
                                  {line.description || '-'}
                                </td>
                                <td className="px-3 py-2 text-right font-medium text-slate-900 whitespace-nowrap">
                                  {Number(line.debit) > 0 ? formatRupiah(line.debit) : '-'}
                                </td>
                                <td className="px-3 py-2 text-right font-medium text-slate-900 whitespace-nowrap">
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

        <PrintDocumentFooter store={store} />
      </div>
    </div>
  );
}
