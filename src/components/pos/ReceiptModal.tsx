'use client';

import { CheckCircle2, Printer, X, PlusCircle } from 'lucide-react';
import { formatDateTimeWIB, formatRupiah } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import type { CheckoutReceiptResult, PaymentMethod, Store } from '@/types/database';

interface ReceiptModalProps {
  store: Store;
  isOwner?: boolean;
  cashierName: string;
  receipt: CheckoutReceiptResult;
  onClose: () => void;
}

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

export function ReceiptModal({
  store,
  isOwner = false,
  cashierName,
  receipt,
  onClose,
}: ReceiptModalProps) {
  const safeCashierName = formatStaffName(cashierName, 'Petugas Kasir');
  const totalCogs = receipt.items.reduce((acc, item) => acc + Number(item.line_cogs || 0), 0);
  const appFeeAmount = Number(receipt.app_fee_amount ?? 0);
  const grossProfit =
    Number(receipt.total_amount) - Number(receipt.tax_amount) - appFeeAmount - totalCogs;

  function handlePrint() {
    window.print();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 print:shadow-none print:border-0 print:max-h-none print:max-w-full">
        {/* Header Non-Print */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-emerald-50/60 print:hidden">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold">Transaksi Berhasil!</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-700"
            aria-label="Tutup struk"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Printable Receipt Body */}
        <div id="printable-receipt" className="p-6 text-slate-900 space-y-4">
          {/* Store Header */}
          <div className="text-center border-b border-dashed border-slate-300 pb-4">
            <h3 className="text-lg font-bold tracking-tight">{store.name}</h3>
            {store.tagline && <p className="text-xs font-medium text-slate-600">{store.tagline}</p>}
            {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
            {store.phone && <p className="text-xs text-slate-600">Telp/WA: {store.phone}</p>}
            {store.tax_id && <p className="text-[11px] text-slate-500 mt-0.5">{store.tax_id}</p>}
          </div>

          {/* Receipt Metadata */}
          <div className="space-y-1 text-xs text-slate-600 border-b border-dashed border-slate-300 pb-3">
            <div className="flex justify-between">
              <span>No. Struk</span>
              <span className="font-mono font-semibold text-slate-900">{receipt.receipt_number}</span>
            </div>
            <div className="flex justify-between">
              <span>Waktu</span>
              <span>{formatDateTimeWIB(receipt.created_at)}</span>
            </div>
            <div className="flex justify-between">
              <span>Kasir</span>
              <span className="font-semibold text-slate-900 truncate max-w-[180px]">
                {safeCashierName}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Pembayaran</span>
              <span className="font-semibold text-slate-900">
                {PAYMENT_LABEL[receipt.payment_method]}
              </span>
            </div>
            {(receipt.customer_name || receipt.table_number) && (
              <div className="flex justify-between">
                <span>Pelanggan / Meja</span>
                <span className="font-semibold text-slate-900 truncate max-w-[180px]">
                  {[receipt.customer_name, receipt.table_number ? `Meja ${receipt.table_number}` : null]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              </div>
            )}
          </div>

          {/* Items List */}
          <div className="space-y-2.5 border-b border-dashed border-slate-300 pb-3">
            {receipt.items.map((item, idx) => (
              <div key={`${item.product_id}-${idx}`} className="text-xs">
                <p className="font-semibold text-slate-900">{item.product_name}</p>
                {item.variant_summary && (
                  <p className="text-[11px] text-slate-500">{item.variant_summary}</p>
                )}
                <div className="flex justify-between text-slate-600 mt-0.5 tabular-nums">
                  <span>
                    {item.quantity} x {formatRupiah(item.unit_price)}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatRupiah(item.line_subtotal)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatRupiah(receipt.subtotal)}</span>
            </div>
            {Number(receipt.discount_amount) > 0 && (
              <div className="flex justify-between text-red-600">
                <span>Diskon</span>
                <span>-{formatRupiah(receipt.discount_amount)}</span>
              </div>
            )}
            {Number(receipt.service_charge_amount ?? 0) > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Service Charge ({receipt.service_charge_rate ?? 0}%)</span>
                <span>{formatRupiah(receipt.service_charge_amount ?? 0)}</span>
              </div>
            )}
            {Number(receipt.tax_amount) > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>
                  Pajak ({receipt.tax_rate}%{receipt.tax_inclusive ? ' - Inklusif' : ''})
                </span>
                <span>{formatRupiah(receipt.tax_amount)}</span>
              </div>
            )}
            {appFeeAmount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Biaya Layanan Aplikasi</span>
                <span>{formatRupiah(appFeeAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
              <span>Total Belanja</span>
              <span>{formatRupiah(receipt.total_amount)}</span>
            </div>
            <div className="flex justify-between text-slate-700">
              <span>Bayar ({PAYMENT_LABEL[receipt.payment_method]})</span>
              <span className="font-semibold">{formatRupiah(receipt.amount_paid)}</span>
            </div>
            {receipt.payment_method === 'cash' && (
              <div className="flex justify-between text-emerald-700 font-bold text-sm">
                <span>Kembalian</span>
                <span>{formatRupiah(receipt.change_amount)}</span>
              </div>
            )}
          </div>

          {receipt.notes && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span className="font-semibold">Catatan:</span> {receipt.notes}
            </div>
          )}

          {/* Internal Margin Info (khusus Owner/Admin, disembunyikan saat cetak & untuk Kasir) */}
          {isOwner && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-center justify-between print:hidden">
              <span>Info Internal &bull; Total HPP: {formatRupiah(totalCogs)}</span>
              <span className="font-semibold text-emerald-700">
                Laba Kotor: {formatRupiah(grossProfit)}
              </span>
            </div>
          )}

          {/* Footer */}
          <p className="text-center text-xs text-slate-500 pt-2 border-t border-dashed border-slate-300 whitespace-pre-line">
            {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
          </p>
        </div>

        {/* Action Buttons (Non-Print) */}
        <div className="flex items-center gap-2.5 px-5 py-4 border-t border-slate-100 bg-slate-50/70 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
          >
            <Printer className="h-4 w-4" />
            Cetak Struk
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            <PlusCircle className="h-4 w-4" />
            Transaksi Baru
          </button>
        </div>
      </div>
    </div>
  );
}
