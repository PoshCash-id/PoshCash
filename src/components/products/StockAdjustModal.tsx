'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X, Loader2, AlertCircle, ArrowUpDown, History } from 'lucide-react';
import { formatDateTimeWIB, formatNumber } from '@/lib/format';
import type { Product, StockLog } from '@/types/database';

interface StockAdjustModalProps {
  storeId: string;
  product: Product;
  onClose: () => void;
  onAdjusted: (updatedProduct: Product, message: string) => void;
}

type AdjustMode = 'restock' | 'adjustment';

const CHANGE_LABEL: Record<StockLog['change_type'], string> = {
  initial: 'Stok Awal',
  sale: 'Penjualan',
  restock: 'Restock',
  adjustment: 'Koreksi',
};

export function StockAdjustModal({
  storeId,
  product,
  onClose,
  onAdjusted,
}: StockAdjustModalProps) {
  const [mode, setMode] = useState<AdjustMode>('restock');
  const [restockQty, setRestockQty] = useState('');
  const [targetStock, setTargetStock] = useState(String(product.stock));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentLogs, setRecentLogs] = useState<StockLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadLogs() {
      try {
        const res = await fetch(
          `/api/products/${product.id}/stock?store_id=${encodeURIComponent(storeId)}`,
          { credentials: 'same-origin' }
        );
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          logs?: StockLog[];
          code?: string;
        };
        if (res.status === 403 && payload.code === 'SUBSCRIPTION_EXPIRED') {
          window.location.reload();
          return;
        }
        if (active && res.ok && Array.isArray(payload.logs)) {
          setRecentLogs(payload.logs);
        }
      } catch {
        // Abaikan jika gagal memuat riwayat singkat
      } finally {
        if (active) setLoadingLogs(false);
      }
    }
    void loadLogs();
    return () => {
      active = false;
    };
  }, [storeId, product.id]);

  const quantityChange =
    mode === 'restock'
      ? Math.floor(Number(restockQty) || 0)
      : Math.floor(Number(targetStock) || 0) - product.stock;

  const previewStockAfter = product.stock + quantityChange;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'restock' && quantityChange <= 0) {
      setError('Jumlah penambahan stok harus lebih dari 0.');
      return;
    }

    if (mode === 'adjustment' && quantityChange === 0) {
      setError('Stok fisik baru sama dengan stok saat ini. Tidak ada perubahan.');
      return;
    }

    if (previewStockAfter < 0) {
      setError('Stok akhir tidak boleh kurang dari 0.');
      return;
    }

    setSaving(true);
    try {
      const defaultNote =
        mode === 'restock'
          ? `Restock +${quantityChange} ${product.unit}`
          : `Koreksi stok fisik (${product.stock} -> ${previewStockAfter} ${product.unit})`;

      const res = await fetch(`/api/products/${product.id}/stock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          change_type: mode,
          quantity_change: quantityChange,
          notes: notes.trim() || defaultNote,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        product?: Product;
        error?: string;
        code?: string;
      };

      if (res.status === 403 && payload.code === 'SUBSCRIPTION_EXPIRED') {
        setError(payload.error || 'Masa trial / langganan telah berakhir. Mengalihkan...');
        window.location.reload();
        return;
      }

      if (!res.ok || !payload.ok || !payload.product) {
        setError(payload.error || 'Gagal memperbarui stok.');
        return;
      }

      onAdjusted(
        payload.product,
        `Stok "${product.name}" berhasil diperbarui menjadi ${formatNumber(payload.product.stock)} ${product.unit}.`
      );
    } catch {
      setError('Gagal memperbarui stok. Silakan coba lagi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowUpDown className="h-5 w-5 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">Atur Stok Produk</h2>
              <p className="text-xs text-slate-500 truncate">{product.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal"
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

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('restock')}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'restock'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              + Tambah Stok (Restock)
            </button>
            <button
              type="button"
              onClick={() => setMode('adjustment')}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'adjustment'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Koreksi Stok (Opname)
            </button>
          </div>

          {mode === 'restock' ? (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Jumlah Tambahan ({product.unit})
              </label>
              <input
                type="number"
                min={1}
                step="1"
                required
                value={restockQty}
                onChange={(e) => setRestockQty(e.target.value)}
                placeholder="Contoh: 20"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
          ) : (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Stok Fisik Aktual Sekarang ({product.unit})
              </label>
              <input
                type="number"
                min={0}
                step="1"
                required
                value={targetStock}
                onChange={(e) => setTargetStock(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          )}

          {/* Live Preview */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-between text-xs">
            <div>
              <p className="text-slate-500">Stok Saat Ini</p>
              <p className="text-base font-bold text-slate-800">
                {formatNumber(product.stock)} {product.unit}
              </p>
            </div>
            <div className="text-right">
              <p className="text-slate-500">Stok Setelah Disimpan</p>
              <p
                className={`text-base font-bold ${
                  previewStockAfter < 0
                    ? 'text-red-600'
                    : quantityChange > 0
                      ? 'text-emerald-700'
                      : quantityChange < 0
                        ? 'text-amber-700'
                        : 'text-slate-800'
                }`}
              >
                {formatNumber(previewStockAfter)} {product.unit}{' '}
                {quantityChange !== 0 && (
                  <span className="text-xs font-semibold">
                    ({quantityChange > 0 ? `+${quantityChange}` : quantityChange})
                  </span>
                )}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Catatan <span className="text-slate-400 font-normal">(opsional)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                mode === 'restock'
                  ? 'Contoh: Belanja pagi dari supplier'
                  : 'Contoh: Hasil stock opname mingguan'
              }
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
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
              {saving ? 'Menyimpan...' : 'Simpan Stok'}
            </button>
          </div>

          {/* Recent Logs */}
          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
              <History className="h-3.5 w-3.5 text-slate-400" />
              <span>5 Riwayat Stok Terakhir</span>
            </div>
            {loadingLogs ? (
              <p className="text-xs text-slate-400 py-2">Memuat riwayat...</p>
            ) : recentLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">Belum ada riwayat perubahan stok.</p>
            ) : (
              <div className="space-y-1.5">
                {recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-slate-700">
                        {CHANGE_LABEL[log.change_type]}{' '}
                        <span
                          className={
                            log.quantity_change > 0 ? 'text-emerald-600' : 'text-red-600'
                          }
                        >
                          ({log.quantity_change > 0 ? `+${log.quantity_change}` : log.quantity_change})
                        </span>
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {log.notes || `${log.stock_before} -> ${log.stock_after}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-slate-800">
                        {log.stock_before} &rarr; {log.stock_after}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {formatDateTimeWIB(log.created_at)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
