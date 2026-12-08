'use client';

import { useState } from 'react';
import { Printer, X, Receipt, FileText, CheckCircle2 } from 'lucide-react';
import { formatDateTimeWIB, formatRupiah } from '@/lib/format';
import type { OnlineOrderChannel, OnlineOrderSaleReceipt, Store } from '@/types/database';

interface OnlineOrderPrintModalProps {
  store: Store;
  cashierName: string;
  receipt: OnlineOrderSaleReceipt;
  onClose: () => void;
}

type PrintFormat = 'thermal80' | 'invoiceA4';

const CHANNEL_BADGE: Record<OnlineOrderChannel, { label: string; className: string }> = {
  gofood: { label: 'GOFOOD', className: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  grabfood: { label: 'GRABFOOD', className: 'bg-green-100 text-green-800 border-green-300' },
  shopeefood: { label: 'SHOPEEFOOD', className: 'bg-orange-100 text-orange-800 border-orange-300' },
  online_web: { label: 'ONLINE WEB', className: 'bg-blue-100 text-blue-800 border-blue-300' },
  other: { label: 'CHANNEL ONLINE', className: 'bg-slate-100 text-slate-800 border-slate-300' },
};

export function OnlineOrderPrintModal({
  store,
  cashierName,
  receipt,
  onClose,
}: OnlineOrderPrintModalProps) {
  const [format, setFormat] = useState<PrintFormat>('thermal80');
  const badge = CHANNEL_BADGE[receipt.order_channel] ?? CHANNEL_BADGE.other;
  const netStoreEstimate = Math.max(
    0,
    Number(receipt.total_amount || 0) - Number(receipt.platform_commission || 0)
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div
        className={`w-full ${
          format === 'thermal80' ? 'max-w-md' : 'max-w-2xl'
        } max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 print:shadow-none print:border-0 print:max-h-none print:max-w-full`}
      >
        {/* Header Non-Print + Switcher 80mm / A4 */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-100 bg-emerald-50/60 print:hidden">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-sm font-bold">Cetak Struk / Invoice Order Online</h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFormat('thermal80')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                  format === 'thermal80'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="h-3.5 w-3.5" />
                Thermal 80mm
              </button>
              <button
                type="button"
                onClick={() => setFormat('invoiceA4')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                  format === 'invoiceA4'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Invoice A4
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-700"
              aria-label="Tutup modal cetak"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Konten Cetak: Mode Thermal 80mm vs Mode Invoice A4/PDF */}
        {format === 'thermal80' ? (
          <div id="printable-receipt" className="p-6 text-slate-900 space-y-4">
            {/* Kop Merchant */}
            <div className="text-center border-b border-dashed border-slate-300 pb-3.5">
              <span
                className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-extrabold tracking-wider mb-1.5 ${badge.className}`}
              >
                {badge.label}
              </span>
              <h3 className="text-lg font-bold tracking-tight">{store.name}</h3>
              {store.tagline && (
                <p className="text-xs font-medium text-slate-600">{store.tagline}</p>
              )}
              {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
              {store.phone && <p className="text-xs text-slate-600">Telp/WA: {store.phone}</p>}
              {store.tax_id && <p className="text-[11px] text-slate-500 mt-0.5">{store.tax_id}</p>}
            </div>

            {/* Metadata Order */}
            <div className="space-y-1 text-xs text-slate-600 border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between gap-2">
                <span>No. Order {badge.label}</span>
                <span className="font-mono font-bold text-slate-900">
                  #{receipt.external_order_id}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>No. Struk</span>
                <span className="font-mono font-semibold text-slate-900">
                  {receipt.receipt_number}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Waktu</span>
                <span className="tabular-nums">{formatDateTimeWIB(receipt.created_at)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Kasir</span>
                <span className="truncate max-w-[170px]">{cashierName}</span>
              </div>
              {receipt.customer_name && (
                <div className="flex justify-between gap-2">
                  <span>Pelanggan</span>
                  <span className="font-semibold text-slate-900 truncate max-w-[170px]">
                    {receipt.customer_name}
                    {receipt.customer_phone ? ` (${receipt.customer_phone})` : ''}
                  </span>
                </div>
              )}
              {receipt.driver_name && (
                <div className="flex justify-between gap-2">
                  <span>Driver</span>
                  <span className="font-semibold text-slate-900 truncate max-w-[170px]">
                    {receipt.driver_name}
                    {receipt.driver_phone ? ` (${receipt.driver_phone})` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Daftar Item */}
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

            {/* Ringkasan Harga */}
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
              {Number(receipt.delivery_fee) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Ongkir / Biaya Antar</span>
                  <span>{formatRupiah(receipt.delivery_fee)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                <span>Total Order ({badge.label})</span>
                <span>{formatRupiah(receipt.total_amount)}</span>
              </div>
            </div>

            {receipt.notes && (
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <span className="font-semibold">Catatan:</span> {receipt.notes}
              </div>
            )}

            {/* Info Internal Komisi Platform (tersembunyi saat print struk pelanggan) */}
            {Number(receipt.platform_commission) > 0 && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-center justify-between tabular-nums print:hidden">
                <span>Komisi Platform: -{formatRupiah(receipt.platform_commission)}</span>
                <span className="font-bold text-emerald-700">
                  Est. Net Toko: {formatRupiah(netStoreEstimate)}
                </span>
              </div>
            )}

            {/* Footer */}
            <p className="text-center text-xs text-slate-500 pt-2 border-t border-dashed border-slate-300 whitespace-pre-line">
              {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
            </p>
          </div>
        ) : (
          /* Mode Invoice A4 / PDF */
          <div
            id="printable-online-invoice"
            data-print-modal="a4"
            className="p-6 text-slate-900 space-y-5 print:p-0"
          >
            {/* Kop Surat Resmi */}
            <div className="border-b-2 border-slate-900 pb-3.5 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
                  INVOICE PENJUALAN ORDER ONLINE
                </p>
                <h3 className="text-xl font-bold text-slate-900 mt-0.5">{store.name}</h3>
                {store.tagline && (
                  <p className="text-xs font-medium text-slate-600">{store.tagline}</p>
                )}
                {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
                <div className="flex flex-wrap gap-x-4 text-xs text-slate-600 mt-0.5">
                  {store.phone && <span>Telp/WA: {store.phone}</span>}
                  {store.tax_id && <span>{store.tax_id}</span>}
                </div>
              </div>
              <div className="text-right shrink-0">
                <span
                  className={`inline-block rounded-lg border px-2.5 py-1 text-xs font-extrabold tracking-wide ${badge.className}`}
                >
                  {badge.label}
                </span>
                <p className="font-mono text-xs font-bold text-slate-900 mt-1.5">
                  Order #{receipt.external_order_id}
                </p>
                <p className="font-mono text-[11px] text-slate-500">{receipt.receipt_number}</p>
              </div>
            </div>

            {/* Info Pelanggan, Driver & Waktu */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs print:bg-white">
              <div className="space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Informasi Pelanggan
                </p>
                <p className="font-bold text-slate-900">
                  {receipt.customer_name || 'Pelanggan Online'}
                </p>
                {receipt.customer_phone && (
                  <p className="text-slate-600">HP: {receipt.customer_phone}</p>
                )}
                {receipt.delivery_address && (
                  <p className="text-slate-600">{receipt.delivery_address}</p>
                )}
              </div>
              <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Pengiriman &amp; Pemrosesan
                </p>
                <p className="text-slate-700">
                  Waktu: <strong className="tabular-nums">{formatDateTimeWIB(receipt.created_at)}</strong>
                </p>
                <p className="text-slate-700">
                  Driver:{' '}
                  <strong>
                    {receipt.driver_name || '-'}
                    {receipt.driver_phone ? ` (${receipt.driver_phone})` : ''}
                  </strong>
                </p>
                <p className="text-slate-700">
                  Kasir: <strong>{cashierName}</strong>
                </p>
              </div>
            </div>

            {/* Tabel Item */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3.5 py-2.5 font-semibold">Menu / Produk</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Qty</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Harga Satuan</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {receipt.items.map((item, idx) => (
                    <tr key={`${item.product_id}-${idx}`}>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-slate-900">{item.product_name}</p>
                        {item.variant_summary && (
                          <p className="text-[11px] text-slate-500">{item.variant_summary}</p>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-slate-700">{item.quantity}</td>
                      <td className="px-3.5 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatRupiah(item.unit_price)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                        {formatRupiah(item.line_subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Ringkasan Total Invoice */}
            <div className="flex justify-end">
              <div className="w-full max-w-xs space-y-1.5 text-xs tabular-nums">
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
                {Number(receipt.delivery_fee) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Biaya Pengantaran</span>
                    <span>{formatRupiah(receipt.delivery_fee)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t-2 border-slate-300">
                  <span>Total Invoice</span>
                  <span>{formatRupiah(receipt.total_amount)}</span>
                </div>
                {Number(receipt.platform_commission) > 0 && (
                  <div className="pt-1.5 border-t border-dashed border-slate-200 space-y-0.5 text-[11px] text-slate-500">
                    <div className="flex justify-between">
                      <span>Komisi Platform ({badge.label})</span>
                      <span>-{formatRupiah(receipt.platform_commission)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-emerald-700">
                      <span>Estimasi Net Diterima Toko</span>
                      <span>{formatRupiah(netStoreEstimate)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {receipt.notes && (
              <div className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs text-slate-700">
                <span className="font-semibold text-slate-900">Catatan Order:</span> {receipt.notes}
              </div>
            )}

            {/* Footer Merchant */}
            <div className="border-t border-dashed border-slate-300 pt-3 flex items-center justify-between gap-4 text-[11px] text-slate-500">
              <p className="whitespace-pre-line">
                {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
              </p>
              <span className="shrink-0">LUNAS VIA {badge.label}</span>
            </div>
          </div>
        )}

        {/* Action Buttons Non-Print */}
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
            {format === 'thermal80' ? 'Cetak Struk 80mm' : 'Cetak Invoice A4 / PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
