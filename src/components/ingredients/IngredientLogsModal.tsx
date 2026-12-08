'use client';

import { useEffect, useState } from 'react';
import { X, History, Loader2, AlertCircle, Printer } from 'lucide-react';
import { formatDateTimeWIB, formatNumber } from '@/lib/format';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type {
  Ingredient,
  IngredientLogReferenceType,
  IngredientStockLog,
  Store,
} from '@/types/database';

interface IngredientLogsModalProps {
  store: Store;
  storeId: string;
  ingredient: Ingredient;
  onClose: () => void;
}

const REF_LABEL: Record<IngredientLogReferenceType, { label: string; className: string }> = {
  initial: { label: 'Stok Awal', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  purchase: {
    label: 'Pembelian Supplier',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  opname: { label: 'Stok Opname', className: 'bg-purple-50 text-purple-700 border-purple-200' },
  void_purchase: { label: 'Void Pembelian', className: 'bg-red-50 text-red-700 border-red-200' },
  recipe_usage: { label: 'Pemakaian Resep', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  adjustment: { label: 'Penyesuaian', className: 'bg-amber-50 text-amber-800 border-amber-200' },
};

function formatUnitCost(value: number): string {
  const num = Number(value || 0);
  if (num === 0) return 'Rp 0';
  if (Number.isInteger(num)) {
    return `Rp ${formatNumber(num)}`;
  }
  return `Rp ${num.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function IngredientLogsModal({
  store,
  storeId,
  ingredient,
  onClose,
}: IngredientLogsModalProps) {
  const [logs, setLogs] = useState<IngredientStockLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadLogs() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          store_id: storeId,
          ingredient_id: ingredient.id,
          limit: '40',
        });
        const res = await fetch(`/api/ingredients/logs?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          logs?: IngredientStockLog[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'Gagal memuat riwayat mutasi bahan baku.');
          return;
        }
        setLogs(data.logs ?? []);
      } catch {
        if (active) setError('Terjadi gangguan jaringan saat memuat riwayat.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadLogs();
    return () => {
      active = false;
    };
  }, [storeId, ingredient.id]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-white px-5 py-4 border-b border-slate-100 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-5 w-5 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Mutasi Bahan Baku: {ingredient.name}
              </h2>
              <p className="text-xs text-slate-500">
                Stok saat ini:{' '}
                <strong>
                  {formatNumber(ingredient.current_stock)} {ingredient.base_unit}
                </strong>{' '}
                &middot; HPP:{' '}
                <strong>
                  {formatUnitCost(ingredient.unit_cost)}/{ingredient.base_unit}
                </strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak A4
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Tutup modal riwayat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div id="printable-ingredient-logs" data-print-modal="a4" className="p-5 print:p-0">
          <PrintDocumentHeader title="Kartu Mutasi Bahan Baku" store={store}>
            <p>
              Bahan Baku: <strong>{ingredient.name}</strong> ({ingredient.category}) &middot; Stok
              Aktual:{' '}
              <strong>
                {formatNumber(ingredient.current_stock)} {ingredient.base_unit}
              </strong>{' '}
              &middot; HPP:{' '}
              <strong>
                {formatUnitCost(ingredient.unit_cost)}/{ingredient.base_unit}
              </strong>
            </p>
          </PrintDocumentHeader>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
              <span>Memuat riwayat mutasi...</span>
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada mutasi stok untuk bahan baku ini.
            </div>
          ) : (
            <>
              {/* Tampilan Kartu (Layar) */}
              <div className="space-y-2 print:hidden">
                {logs.map((log) => {
                  const meta = REF_LABEL[log.reference_type] ?? REF_LABEL.adjustment;
                  const isPositive = Number(log.change_qty) > 0;
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatDateTimeWIB(log.created_at)}
                          </span>
                        </div>
                        <p className="text-slate-700">{log.notes || '-'}</p>
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <p
                          className={`text-sm font-extrabold tabular-nums ${
                            isPositive ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {isPositive ? '+' : ''}
                          {formatNumber(Number(log.change_qty))} {ingredient.base_unit}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Saldo: <strong>{formatNumber(Number(log.balance_after))}</strong>{' '}
                          {ingredient.base_unit} &middot; {formatUnitCost(log.unit_cost)}/
                          {ingredient.base_unit}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tampilan Tabel Formal (Cetak) */}
              <div className="hidden print:block rounded-lg border border-slate-300">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 text-slate-900 font-semibold">
                      <th className="px-3 py-2">Waktu (WIB)</th>
                      <th className="px-3 py-2">Jenis Mutasi</th>
                      <th className="px-3 py-2">Catatan</th>
                      <th className="px-3 py-2 text-right">Perubahan</th>
                      <th className="px-3 py-2 text-right">Saldo</th>
                      <th className="px-3 py-2 text-right">HPP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums">
                    {logs.map((log) => {
                      const meta = REF_LABEL[log.reference_type] ?? REF_LABEL.adjustment;
                      const isPositive = Number(log.change_qty) > 0;
                      return (
                        <tr key={log.id} className="break-inside-avoid">
                          <td className="px-3 py-2 whitespace-nowrap">
                            {formatDateTimeWIB(log.created_at)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap font-semibold">
                            {meta.label}
                          </td>
                          <td className="px-3 py-2">{log.notes || '-'}</td>
                          <td className="px-3 py-2 text-right font-bold whitespace-nowrap">
                            {isPositive ? '+' : ''}
                            {formatNumber(Number(log.change_qty))} {ingredient.base_unit}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                            {formatNumber(Number(log.balance_after))} {ingredient.base_unit}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {formatUnitCost(log.unit_cost)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <PrintDocumentFooter store={store} />
        </div>
      </div>
    </div>
  );
}
