'use client';

import { useState, type FormEvent } from 'react';
import { X, AlertTriangle, Loader2, AlertCircle, RotateCcw } from 'lucide-react';
import { formatRupiah } from '@/lib/format';
import type { Transaction } from '@/types/database';

interface VoidTransactionModalProps {
  storeId: string;
  transaction: Transaction;
  onClose: () => void;
  onVoided: (updated: Transaction) => void;
}

const QUICK_REASONS = [
  'Salah input item / jumlah',
  'Pelanggan membatalkan pesanan',
  'Salah pilih metode pembayaran',
  'Transaksi ganda (double input)',
];

export function VoidTransactionModal({
  storeId,
  transaction,
  onClose,
  onVoided,
}: VoidTransactionModalProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError('Alasan void wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/transactions/${transaction.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          void_reason: trimmed,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        transaction?: Transaction;
        error?: string;
      };

      if (!response.ok || !payload.ok || !payload.transaction) {
        setError(payload.error || 'Gagal membatalkan transaksi. Silakan coba lagi.');
        return;
      }

      onVoided(payload.transaction);
    } catch {
      setError('Terjadi gangguan jaringan saat memproses void.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-red-100 bg-red-50/70">
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <h2 className="text-base font-bold">Konfirmasi Void Transaksi</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-700"
            aria-label="Tutup modal void"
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

          {/* Transaction Info Summary */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Nomor Struk</span>
              <span className="font-mono font-bold text-slate-900">
                {transaction.receipt_number}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Transaksi</span>
              <span className="font-bold text-slate-900">
                {formatRupiah(transaction.total_amount)}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
            <RotateCcw className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              Tindakan ini akan mengubah status transaksi menjadi <strong>Void</strong>, mencatat
              audit trail, dan <strong>mengembalikan stok produk</strong> terkait secara otomatis.
            </span>
          </div>

          <div>
            <label htmlFor="voidReason" className="block text-sm font-medium text-slate-700 mb-1.5">
              Alasan Void <span className="text-red-500">*</span>
            </label>

            <div className="flex flex-wrap gap-1.5 mb-2">
              {QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    reason === preset
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <textarea
              id="voidReason"
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Tuliskan alasan pembatalan transaksi secara jelas..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || reason.trim().length < 3}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? 'Memproses Void...' : 'Ya, Void Transaksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
