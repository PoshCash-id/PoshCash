'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  ListTree,
  Plus,
  Search,
  Pencil,
  Check,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Printer,
} from 'lucide-react';
import type { FinanceAccount, FinanceAccountType, Store } from '@/types/database';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import { FinanceSubNav } from './FinanceSubNav';

interface CoaManagerProps {
  store: Store;
  initialAccounts: FinanceAccount[];
  initialError?: string | null;
}

interface HierarchyRow {
  account: FinanceAccount;
  depth: number;
  hasChildren: boolean;
}

const CATEGORY_TABS: { value: 'all' | FinanceAccountType; label: string }[] = [
  { value: 'all', label: 'Semua' },
  { value: 'asset', label: 'Aset' },
  { value: 'liability', label: 'Kewajiban' },
  { value: 'equity', label: 'Ekuitas' },
  { value: 'revenue', label: 'Pendapatan' },
  { value: 'expense', label: 'Beban' },
];

const TYPE_LABEL: Record<FinanceAccountType, string> = {
  asset: 'Aset',
  liability: 'Kewajiban',
  equity: 'Ekuitas',
  revenue: 'Pendapatan',
  expense: 'Beban',
};

const DEFAULT_NORMAL_BALANCE: Record<FinanceAccountType, 'debit' | 'credit'> = {
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  revenue: 'credit',
};

function buildHierarchyRows(accounts: FinanceAccount[]): HierarchyRow[] {
  const sorted = [...accounts].sort((a, b) => a.code.localeCompare(b.code));
  const idSet = new Set(sorted.map((a) => a.id));
  const childrenMap = new Map<string | null, FinanceAccount[]>();

  for (const acc of sorted) {
    const parentKey = acc.parent_id && idSet.has(acc.parent_id) ? acc.parent_id : null;
    const list = childrenMap.get(parentKey) ?? [];
    list.push(acc);
    childrenMap.set(parentKey, list);
  }

  const rows: HierarchyRow[] = [];
  const visited = new Set<string>();

  function visit(parentKey: string | null, depth: number) {
    const list = childrenMap.get(parentKey) ?? [];
    for (const acc of list) {
      if (visited.has(acc.id)) continue;
      visited.add(acc.id);
      const kids = childrenMap.get(acc.id) ?? [];
      rows.push({
        account: acc,
        depth,
        hasChildren: kids.length > 0,
      });
      visit(acc.id, depth + 1);
    }
  }

  visit(null, 0);

  // Fallback jika ada akun yang punya siklus parent_id (tidak mungkin normal, tapi aman)
  for (const acc of sorted) {
    if (!visited.has(acc.id)) {
      rows.push({ account: acc, depth: 0, hasChildren: false });
    }
  }

  return rows;
}

export function CoaManager({
  store,
  initialAccounts,
  initialError,
}: CoaManagerProps) {
  const [accounts, setAccounts] = useState<FinanceAccount[]>(initialAccounts);
  const [categoryFilter, setCategoryFilter] = useState<'all' | FinanceAccountType>('all');
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');

  // Inline Edit Nama
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingEditId, setSavingEditId] = useState<string | null>(null);

  // Toggle status aktif
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Modal Tambah COA
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<FinanceAccountType>('asset');
  const [newNormalBalance, setNewNormalBalance] = useState<'debit' | 'credit'>('debit');
  const [newParentId, setNewParentId] = useState('');
  const [newPostable, setNewPostable] = useState(true);
  const [newActive, setNewActive] = useState(true);
  const [creating, setCreating] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  const visibleAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (!showInactive && !acc.is_active) return false;
      if (categoryFilter !== 'all' && acc.account_type !== categoryFilter) return false;
      if (q && !acc.code.toLowerCase().includes(q) && !acc.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [accounts, categoryFilter, showInactive, search]);

  const hierarchyRows = useMemo(() => buildHierarchyRows(visibleAccounts), [visibleAccounts]);

  const parentCandidates = useMemo(
    () =>
      accounts
        .filter((a) => a.account_type === newType && a.is_active)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [accounts, newType]
  );

  const inactiveCount = useMemo(
    () => accounts.filter((a) => !a.is_active).length,
    [accounts]
  );

  function startEditName(acc: FinanceAccount) {
    setEditingId(acc.id);
    setEditingName(acc.name);
    setFeedback(null);
  }

  async function saveEditName(acc: FinanceAccount) {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', text: 'Nama akun tidak boleh kosong.' });
      return;
    }

    if (trimmed === acc.name) {
      setEditingId(null);
      return;
    }

    setSavingEditId(acc.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/finance/accounts/${acc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          name: trimmed,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        account?: FinanceAccount;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.account) {
        setFeedback({ type: 'error', text: json.error || 'Gagal memperbarui nama akun.' });
        return;
      }
      setAccounts((prev) => prev.map((a) => (a.id === json.account!.id ? json.account! : a)));
      setEditingId(null);
      setFeedback({
        type: 'success',
        text: `Nama akun ${json.account.code} berhasil diubah menjadi "${json.account.name}".`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat menyimpan perubahan.' });
    } finally {
      setSavingEditId(null);
    }
  }

  async function handleToggleActive(acc: FinanceAccount) {
    setTogglingId(acc.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/finance/accounts/${acc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          is_active: !acc.is_active,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        account?: FinanceAccount;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.account) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mengubah status akun.' });
        return;
      }
      setAccounts((prev) => prev.map((a) => (a.id === json.account!.id ? json.account! : a)));
      setFeedback({
        type: 'success',
        text: json.account.is_active
          ? `Akun ${json.account.code} — ${json.account.name} diaktifkan kembali.`
          : `Akun ${json.account.code} — ${json.account.name} dinonaktifkan.`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan.' });
    } finally {
      setTogglingId(null);
    }
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!newCode.trim() || !newName.trim()) {
      setFeedback({ type: 'error', text: 'Kode akun dan nama akun wajib diisi.' });
      return;
    }

    setCreating(true);
    try {
      const res = await fetch('/api/finance/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: store.id,
          code: newCode.trim(),
          name: newName.trim(),
          account_type: newType,
          normal_balance: newNormalBalance,
          parent_id: newParentId || null,
          is_postable: newPostable,
          is_pl_account: newType === 'revenue' || newType === 'expense',
          is_active: newActive,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        account?: FinanceAccount;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.account) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menambahkan akun COA.' });
        return;
      }

      setAccounts((prev) => [...prev, json.account!]);
      setNewCode('');
      setNewName('');
      setNewParentId('');
      setNewPostable(true);
      setNewActive(true);
      setShowAddModal(false);
      setFeedback({
        type: 'success',
        text: `Akun baru "${json.account.code} — ${json.account.name}" berhasil ditambahkan.`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Terjadi gangguan jaringan saat menambah akun.' });
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-5">
      <FinanceSubNav />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Daftar Akun (Chart of Accounts)</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Kelola hierarki akun induk-anak, tambah akun baru, dan ubah nama COA. Perubahan otomatis
            tercermin di Jurnal Manual, Buku Besar, dan Neraca.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Printer className="h-4 w-4 text-emerald-600" />
            Cetak Daftar COA
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddModal(true);
              setFeedback(null);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 transition-colors"
          >
            <Plus className="h-4 w-4" />
            Tambah COA
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm print:hidden ${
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

      {/* Filter Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-xs space-y-3 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_TABS.map((tab) => {
            const active = categoryFilter === tab.value;
            const count =
              tab.value === 'all'
                ? accounts.filter((a) => showInactive || a.is_active).length
                : accounts.filter(
                    (a) => (showInactive || a.is_active) && a.account_type === tab.value
                  ).length;

            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setCategoryFilter(tab.value)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                    active ? 'bg-emerald-500 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode akun (misal 1101) atau nama akun..."
              className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowInactive((prev) => !prev)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
              showInactive
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showInactive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showInactive
              ? `Menampilkan Nonaktif (${inactiveCount})`
              : `Tampilkan Nonaktif (${inactiveCount})`}
          </button>
        </div>
      </div>

      {/* Hierarchical COA Table (Printable) */}
      <div id="printable-coa-report" className="space-y-4">
        <PrintDocumentHeader title="Daftar Akun (Chart of Accounts)" store={store}>
          <p>
            Kategori:{' '}
            <strong>
              {categoryFilter === 'all' ? 'Semua Kategori' : TYPE_LABEL[categoryFilter]}
            </strong>{' '}
            &middot; Status: <strong>{showInactive ? 'Termasuk Nonaktif' : 'Aktif Saja'}</strong>{' '}
            &middot; Total Akun: <strong>{hierarchyRows.length}</strong>
            {search.trim() ? ` · Cari: "${search.trim()}"` : ''}
          </p>
        </PrintDocumentHeader>

        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden print:rounded-lg print:border-slate-300 print:shadow-none">
          <div className="border-b border-slate-100 px-5 py-3.5 flex items-center justify-between print:border-slate-300">
            <div className="flex items-center gap-2">
              <ListTree className="h-4 w-4 text-emerald-600 print:hidden" />
              <h2 className="text-sm font-bold text-slate-900">
                Struktur Hierarki COA ({hierarchyRows.length} akun)
              </h2>
            </div>
            <span className="text-[11px] text-slate-400 hidden sm:inline print:inline print:text-slate-600">
              Postable = bisa diposting ke jurnal &bull; P/L = akun Laba Rugi
            </span>
          </div>

          {hierarchyRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Tidak ada akun COA yang sesuai dengan filter.
            </div>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                    <th className="px-4 py-3 font-semibold w-28">Kode</th>
                    <th className="px-4 py-3 font-semibold min-w-[260px]">Nama Akun</th>
                    <th className="px-3 py-3 font-semibold">Kategori</th>
                    <th className="px-3 py-3 font-semibold">Saldo Normal</th>
                    <th className="px-3 py-3 font-semibold text-center">Postable</th>
                    <th className="px-3 py-3 font-semibold text-center">Valid</th>
                    <th className="px-3 py-3 font-semibold text-center">P/L</th>
                    <th className="px-4 py-3 font-semibold text-right print:hidden">Aksi</th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-slate-100">
                {hierarchyRows.map(({ account, depth }) => {
                  const isHeader = account.is_postable === false;
                  const isPl =
                    account.is_pl_account ??
                    (account.account_type === 'revenue' || account.account_type === 'expense');
                  const isEditing = editingId === account.id;
                  const isBusy = savingEditId === account.id || togglingId === account.id;

                  return (
                    <tr
                      key={account.id}
                      className={`${
                        !account.is_active
                          ? 'bg-slate-50/70 opacity-65'
                          : isHeader
                          ? 'bg-slate-50/80'
                          : 'hover:bg-slate-50/50'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-800 tabular-nums whitespace-nowrap">
                        {account.code}
                      </td>

                      <td className="px-4 py-2.5">
                        <div
                          className="flex items-center gap-1.5"
                          style={{ paddingLeft: `${depth * 20}px` }}
                        >
                          {depth > 0 && (
                            <span className="text-slate-300 select-none font-mono">└</span>
                          )}

                          {isEditing ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <input
                                type="text"
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveEditName(account);
                                  } else if (e.key === 'Escape') {
                                    setEditingId(null);
                                  }
                                }}
                                autoFocus
                                className="w-full max-w-xs rounded-lg border border-emerald-500 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => saveEditName(account)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {savingEditId === account.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Check className="h-3 w-3" />
                                )}
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100"
                                title="Batal"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span
                              className={
                                isHeader
                                  ? 'font-bold text-slate-900 tracking-wide'
                                  : 'font-medium text-slate-800'
                              }
                            >
                              {account.name}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {TYPE_LABEL[account.account_type]}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap font-medium text-slate-700">
                        {account.normal_balance === 'debit' ? 'Debit' : 'Kredit'}
                      </td>

                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex h-5 w-6 items-center justify-center rounded font-bold text-[11px] ${
                            account.is_postable !== false
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {account.is_postable !== false ? 'Y' : 'N'}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex h-5 w-6 items-center justify-center rounded font-bold text-[11px] ${
                            account.is_active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {account.is_active ? 'Y' : 'N'}
                        </span>
                      </td>

                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-flex h-5 w-6 items-center justify-center rounded font-bold text-[11px] ${
                            isPl
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {isPl ? 'Y' : 'N'}
                        </span>
                      </td>

                      <td className="px-4 py-2.5 text-right whitespace-nowrap print:hidden">
                        {!isEditing && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditName(account)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3 text-emerald-600" />
                              Edit Nama
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleActive(account)}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-semibold disabled:opacity-50 ${
                                account.is_active
                                  ? 'border-red-200 text-red-600 hover:bg-red-50'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              {account.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        </div>

        <PrintDocumentFooter store={store} />
      </div>

      {/* Modal Tambah COA */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:hidden">
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">Tambah Akun COA Baru</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode Akun <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Contoh: 1103"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Akun <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Contoh: Kas Kecil / Bank BCA Operasional"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Utama <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={newType}
                    onChange={(e) => {
                      const nextType = e.target.value as FinanceAccountType;
                      setNewType(nextType);
                      setNewNormalBalance(DEFAULT_NORMAL_BALANCE[nextType]);
                      setNewParentId('');
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="asset">Aset</option>
                    <option value="liability">Kewajiban</option>
                    <option value="equity">Ekuitas</option>
                    <option value="revenue">Pendapatan</option>
                    <option value="expense">Beban</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Saldo Normal
                  </label>
                  <select
                    value={newNormalBalance}
                    onChange={(e) => setNewNormalBalance(e.target.value as 'debit' | 'credit')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="debit">Debit</option>
                    <option value="credit">Kredit</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Akun Induk (Opsional — untuk hierarki)
                </label>
                <select
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">-- Tanpa Induk (Level Utama) --</option>
                  {parentCandidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPostable}
                    onChange={(e) => setNewPostable(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span>
                    <strong>Postable</strong> (bisa dipilih di Jurnal Manual)
                  </span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newActive}
                    onChange={(e) => setNewActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span>
                    <strong>Valid / Aktif</strong>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {creating ? 'Menyimpan...' : 'Simpan Akun COA'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
