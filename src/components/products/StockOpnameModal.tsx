'use client';

import { useState, type FormEvent } from 'react';
import { X, ClipboardCheck, Loader2, AlertCircle } from 'lucide-react';
import { formatNumber } from '@/lib/format';
import type { Product, RecordStockOpnameResult, StockAdjustmentMode } from '@/types/database';

interface StockOpnameModalProps {
  storeId: string;
  product: Product;
  onClose: () => void;
  onCompleted: (result: RecordStockOpnameResult) => void;
}

const OPNAME_REASONS = [
  'Stok Opname',
  'Restock / Belanja',
  'Barang Rusak / Basi',
  'Barang Hilang',
  'Koreksi Input',
];

export function StockOpnameModal({
  storeId,
  product,
  onClose,
  onCompleted,
}: StockOpnameModalProps) {
  const [mode, setMode] = useState<StockAdjustmentMode>('set_physical');
  const [valueInput, setValueInput] = useState(String(product.stock));
  const [reason, setReason] = useState('Stok Opname');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numericValue = Math.floor(Number(valueInput) || 0);

  let delta = 0;
  let stockAfter = product.stock;
  if (mode === 'set_physical') {
    stockAfter = numericValue;
    delta = stockAfter - product.stock;
  } else if (mode === 'add') {
    delta = numericValue;
    stockAfter = product.stock + delta;
  } else {
    delta = -numericValue;
    stockAfter = product.stock + delta;
  }

  function handleModeChange(nextMode: StockAdjustmentMode) {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'set_physical') {
      setValueInput(String(product.stock));
      setReason('Stok Opname');
    } else if (nextMode === 'add') {
      setValueInput('');
      setReason('Restock / Belanja');
    } else {
      setValueInput('');
      setReason('Barang Rusak / Basi');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (valueInput === '') {
      setError('Masukkan nilai stok/jumlah terlebih dahulu.');
      return;
    }

    if (delta === 0) {
      setError('Tidak ada perubahan stok. Masukkan nilai yang berbeda dari stok saat ini.');
      return;
    }

    if (stockAfter < 0) {
      setError('Stok akhir tidak boleh kurang dari 0.');
      return;
    }

    if (!reason.trim()) {
      setError('Alasan penyesuaian wajib dipilih atau diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/stock-card/opname', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          product_id: product.id,
          mode,
          value: numericValue,
          reason: reason.trim(),
          notes: notes.trim() || null,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: RecordStockOpnameResult;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.data) {
        setError(payload.error || 'Gagal menyimpan stok opname.');
        return;
      }

      onCompleted(payload.data);
    } catch {
      setError('Terjadi gangguan jaringan saat menyimpan stok opname.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <ClipboardCheck className="h-5 w-5 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">Stok Opname / Penyesuaian</h2>
              <p className="text-xs text-slate-500 truncate">
                {product.name} ({product.unit})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal stok opname"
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

          {/* Mode Selector */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
            {[
              { id: 'set_physical', label: 'Set Stok Fisik' },
              { id: 'add', label: 'Tambah (+)' },
              { id: 'subtract', label: 'Kurangi (-)' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeChange(item.id as StockAdjustmentMode)}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  mode === item.id
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Numeric Input */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {mode === 'set_physical'
                ? `Jumlah Stok Fisik Hasil Hitung (${product.unit})`
                : mode === 'add'
                  ? `Jumlah Penambahan (${product.unit})`
                  : `Jumlah Pengurangan (${product.unit})`}
            </label>
            <input
              type="number"
              min={mode === 'set_physical' ? 0 : 1}
              step="1"
              required
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          {/* Preview Box */}
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-center text-xs">
            <div>
              <p className="text-slate-500">Stok Sistem</p>
              <p className="mt-0.5 text-sm font-bold text-slate-800 tabular-nums">
                {formatNumber(product.stock)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Selisih</p>
              <p
                className={`mt-0.5 text-sm font-bold tabular-nums ${
                  delta > 0 ? 'text-emerald-700' : delta < 0 ? 'text-red-600' : 'text-slate-500'
                }`}
              >
                {delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Stok Akhir</p>
              <p
                className={`mt-0.5 text-sm font-extrabold tabular-nums ${
                  stockAfter < 0 ? 'text-red-600' : 'text-slate-900'
                }`}
              >
                {formatNumber(stockAfter)}
              </p>
            </div>
          </div>

          {/* Reason Chips */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Alasan Penyesuaian <span className="text-red-500">*</span>
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {OPNAME_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    reason === preset
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Atau tulis alasan lain..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          {/* Optional Notes */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Catatan Tambahan <span className="text-slate-400 font-normal">(opsional)</span>
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Hitung fisik rak sore hari bersama kasir"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || delta === 0 || stockAfter < 0}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting ? 'Menyimpan...' : 'Simpan Stok Opname'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
