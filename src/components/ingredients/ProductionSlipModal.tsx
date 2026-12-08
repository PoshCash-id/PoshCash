'use client';

import { Printer, X, CheckCircle2 } from 'lucide-react';
import { formatDateTimeWIB, formatNumber } from '@/lib/format';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type { ProduceFromRecipeResult, Store } from '@/types/database';

export interface ProductionSlipData {
  referenceNo: string;
  producedAt: string;
  actorName: string;
  notes: string | null;
  result: ProduceFromRecipeResult;
}

interface ProductionSlipModalProps {
  store: Store;
  slip: ProductionSlipData;
  onClose: () => void;
}

function formatQty(value: number): string {
  const num = Number(value || 0);
  if (Number.isInteger(num)) return formatNumber(num);
  return num.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

/**
 * Modal & Lembar Cetak Bukti Produksi Stok Barang Jadi (A4/Letter & PDF).
 * Sengaja tidak menampilkan harga jual maupun margin agar privasi HPP/margin terjaga.
 */
export function ProductionSlipModal({ store, slip, onClose }: ProductionSlipModalProps) {
  const { result } = slip;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 print:shadow-none print:border-0 print:max-h-none print:max-w-full">
        {/* Header Non-Print */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-emerald-50/60 print:hidden">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold">Bukti Produksi Stok Barang Jadi</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-700"
            aria-label="Tutup bukti produksi"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Printable Production Slip Body */}
        <div
          id="printable-production-slip"
          data-print-modal="a4"
          className="p-6 text-slate-900 space-y-5 print:p-0"
        >
          {/* Kop Identitas Merchant */}
          <div className="border-b-2 border-slate-900 pb-3">
            <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
              BUKTI PRODUKSI &amp; PENAMBAHAN STOK BARANG JADI
            </p>
            <h3 className="text-xl font-bold tracking-tight text-slate-900 mt-0.5">
              {store.name}
            </h3>
            {store.tagline && (
              <p className="text-xs font-medium text-slate-600">{store.tagline}</p>
            )}
            {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
            <div className="flex flex-wrap gap-x-4 text-xs text-slate-600 mt-0.5">
              {store.phone && <span>Telp/WA: {store.phone}</span>}
              {store.tax_id && <span>{store.tax_id}</span>}
            </div>
          </div>

          {/* Metadata Produksi */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs print:bg-white">
            <div className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">No. Referensi</span>
                <span className="font-mono font-bold text-slate-900">{slip.referenceNo}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Waktu Produksi</span>
                <span className="font-medium text-slate-900 tabular-nums">
                  {formatDateTimeWIB(slip.producedAt)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Petugas Produksi</span>
                <span className="font-semibold text-slate-900 truncate max-w-[180px]">
                  {slip.actorName}
                </span>
              </div>
            </div>

            <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-3">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Menu / Produk Jadi</span>
                <span className="font-bold text-slate-900">{result.product_name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Jumlah Diproduksi</span>
                <span className="font-bold text-emerald-700 tabular-nums">
                  +{formatNumber(result.produced_qty)} {result.unit}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Stok Setelah Produksi</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatNumber(result.new_stock)} {result.unit}
                </span>
              </div>
            </div>
          </div>

          {slip.notes && (
            <div className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Catatan Batch:</span> {slip.notes}
            </div>
          )}

          {/* Rincian Bahan Baku Terpakai */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
              Rincian Pemakaian Bahan Baku
            </h4>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3.5 py-2.5 font-semibold">Nama Bahan Baku</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Jumlah Terpakai</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Sisa Stok Bahan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(result.consumed_ingredients ?? []).map((item) => (
                    <tr key={item.ingredient_id}>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                        {item.ingredient_name}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-red-700 tabular-nums whitespace-nowrap">
                        -{formatQty(item.consumed_qty)} {item.base_unit}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-slate-700 tabular-nums whitespace-nowrap">
                        {formatQty(item.balance_after)} {item.base_unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tanda Tangan Ringkas (tampil saat print) */}
          <div className="hidden print:grid grid-cols-2 gap-8 pt-6 text-xs text-slate-700">
            <div className="text-center">
              <p>Disiapkan Oleh (Produksi),</p>
              <div className="h-14" />
              <p className="font-semibold text-slate-900 border-t border-slate-400 pt-1 mx-6">
                {slip.actorName}
              </p>
            </div>
            <div className="text-center">
              <p>Diketahui Oleh (Owner / Gudang),</p>
              <div className="h-14" />
              <p className="font-semibold text-slate-900 border-t border-slate-400 pt-1 mx-6">
                ( ................................ )
              </p>
            </div>
          </div>

          {/* Footer Merchant (Screen) */}
          <p className="text-center text-xs text-slate-500 pt-3 border-t border-dashed border-slate-300 whitespace-pre-line print:hidden">
            {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
          </p>
          <PrintDocumentFooter store={store} printedBy={slip.actorName} />
        </div>

        {/* Tombol Aksi Non-Print */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-slate-100 bg-slate-50/70 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <Printer className="h-4 w-4" />
            Cetak Bukti Produksi
          </button>
        </div>
      </div>
    </div>
  );
}
