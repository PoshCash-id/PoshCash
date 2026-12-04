'use client';

import { useState, type FormEvent } from 'react';
import { X, Wallet, Loader2, AlertCircle } from 'lucide-react';
import type { Expense } from '@/types/database';

export const EXPENSE_CATEGORIES = [
  'Gaji & Upah',
  'Listrik & Air',
  'Sewa & Tempat',
  'Kemasan & Perlengkapan',
  'Pemasaran',
  'Transportasi',
  'Operasional Lainnya',
];

interface ExpenseFormModalProps {
  storeId: string;
  defaultDate: string;
  editingExpense: Expense | null;
  onClose: () => void;
  onSaved: (expense: Expense, isEdit: boolean) => void;
}

export function ExpenseFormModal({
  storeId,
  defaultDate,
  editingExpense,
  onClose,
  onSaved,
}: ExpenseFormModalProps) {
  const isEdit = Boolean(editingExpense);

  const [expenseDate, setExpenseDate] = useState(editingExpense?.expense_date ?? defaultDate);
  const [category, setCategory] = useState(editingExpense?.category ?? EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState(editingExpense ? String(editingExpense.amount) : '');
  const [description, setDescription] = useState(editingExpense?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const numericAmount = Number(amount);
    if (!expenseDate) {
      setError('Tanggal pengeluaran wajib diisi.');
      return;
    }
    if (!category.trim()) {
      setError('Kategori pengeluaran wajib diisi.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Nominal pengeluaran harus lebih dari Rp0.');
      return;
    }

    setSaving(true);
    try {
      const endpoint = isEdit
        ? `/api/finance/expenses/${editingExpense!.id}`
        : '/api/finance/expenses';
      const method = isEdit ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          expense_date: expenseDate,
          category: category.trim(),
          amount: numericAmount,
          description: description.trim() || null,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        expense?: Expense;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.expense) {
        setError(payload.error || 'Gagal menyimpan pengeluaran.');
        return;
      }

      onSaved(payload.expense, isEdit);
    } catch {
      setError('Terjadi gangguan jaringan saat menyimpan pengeluaran.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              {isEdit ? 'Edit Pengeluaran' : 'Catat Pengeluaran Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal pengeluaran"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="expenseDate" className="block text-sm font-medium text-slate-700 mb-1">
              Tanggal <span className="text-red-500">*</span>
            </label>
            <input
              id="expenseDate"
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Kategori <span className="text-red-500">*</span>
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {EXPENSE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    category === cat
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Atau ketik kategori lainnya..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label htmlFor="expenseAmount" className="block text-sm font-medium text-slate-700 mb-1">
              Nominal (Rp) <span className="text-red-500">*</span>
            </label>
            <input
              id="expenseAmount"
              type="number"
              min={1}
              step="500"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Contoh: 150000"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div>
            <label
              htmlFor="expenseDescription"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Catatan / Deskripsi <span className="text-slate-400 font-normal">(opsional)</span>
            </label>
            <textarea
              id="expenseDescription"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Token listrik PLN bulan November / Gaji shift barista"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
