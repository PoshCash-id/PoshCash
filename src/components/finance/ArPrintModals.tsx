'use client';

import { Printer, X } from 'lucide-react';
import { formatDateID, formatDateShortID, formatRupiah, terbilangRupiah } from '@/lib/format';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type { Store } from '@/types/database';
import type { ArInvoice, ArPayment } from '@/types/enterprise';

interface KwitansiModalProps {
  store: Store;
  payment: ArPayment | null;
  invoice?: ArInvoice | null;
  onClose: () => void;
}

export function ArKwitansiModal({ store, payment, invoice, onClose }: KwitansiModalProps) {
  if (!payment && !invoice) return null;

  const docNumber = payment ? payment.receipt_number : `KW-${invoice?.invoice_number ?? ''}`;
  const docDate = payment ? payment.payment_date : invoice?.invoice_date ?? '';
  const partyName = payment ? payment.party_name : invoice?.party_name ?? '';
  const nominal = payment ? payment.total_received : invoice?.total_amount ?? 0;
  const description = payment
    ? `Pembayaran tagihan piutang (${payment.allocations.map((a) => a.invoice_number).join(', ')})${
        payment.notes ? ` — ${payment.notes}` : ''
      }`
    : `Tagihan Piutang No. ${invoice?.invoice_number ?? ''}${
        invoice?.notes ? ` — ${invoice.notes}` : ''
      }`;
  const methodLabel = payment
    ? `${payment.payment_method.toUpperCase()} · ${payment.account_label}${
        payment.reference_no ? ` (Ref: ${payment.reference_no})` : ''
      }`
    : `Jatuh Tempo: ${formatDateShortID(invoice?.due_date ?? '')}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Toolbar (Non-Print) */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3.5 print:hidden">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Pratinjau Kwitansi Resmi</h3>
            <p className="text-xs text-slate-500">Siap cetak A4 / A5 dengan terbilang otomatis</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Kwitansi
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-100"
              aria-label="Tutup pratinjau kwitansi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Kwitansi Content */}
        <div
          id="printable-kwitansi"
          data-print-modal="a4"
          className="p-6 sm:p-8 bg-white text-slate-900 print:p-0"
        >
          <div className="rounded-xl border-2 border-slate-800 p-6 space-y-5">
            {/* Kop Toko */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b-2 border-slate-800 pb-4">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight uppercase text-slate-900">
                  {store.name}
                </h2>
                {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
                {store.phone && <p className="text-xs text-slate-600">Telp: {store.phone}</p>}
              </div>
              <div className="sm:text-right">
                <p className="text-xl font-black tracking-widest uppercase text-emerald-800 print:text-slate-900">
                  KWITANSI
                </p>
                <p className="text-xs font-mono font-semibold text-slate-700 mt-0.5">
                  No. {docNumber}
                </p>
              </div>
            </div>

            {/* Rincian Kwitansi */}
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-12 gap-2 items-baseline">
                <span className="col-span-4 sm:col-span-3 font-semibold text-slate-600">
                  Sudah Terima Dari
                </span>
                <span className="col-span-8 sm:col-span-9 border-b border-dotted border-slate-400 pb-1 font-bold text-slate-900">
                  : {partyName}
                </span>
              </div>

              <div className="grid grid-cols-12 gap-2 items-baseline">
                <span className="col-span-4 sm:col-span-3 font-semibold text-slate-600">
                  Uang Sejumlah
                </span>
                <div className="col-span-8 sm:col-span-9 rounded-lg bg-slate-100/90 border border-slate-300 px-3 py-2 text-xs sm:text-sm font-semibold italic text-slate-900">
                  {terbilangRupiah(nominal)}
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2 items-baseline">
                <span className="col-span-4 sm:col-span-3 font-semibold text-slate-600">
                  Untuk Pembayaran
                </span>
                <span className="col-span-8 sm:col-span-9 border-b border-dotted border-slate-400 pb-1 text-slate-800 leading-relaxed">
                  : {description}
                </span>
              </div>

              <div className="grid grid-cols-12 gap-2 items-baseline">
                <span className="col-span-4 sm:col-span-3 font-semibold text-slate-600">
                  Keterangan / Akun
                </span>
                <span className="col-span-8 sm:col-span-9 border-b border-dotted border-slate-400 pb-1 text-xs text-slate-700">
                  : {methodLabel}
                </span>
              </div>
            </div>

            {/* Nominal Box + Signature Block */}
            <div className="pt-4 grid grid-cols-1 sm:grid-cols-12 gap-6 items-end">
              <div className="sm:col-span-6 space-y-2">
                <div className="inline-flex items-center gap-3 rounded-xl border-2 border-slate-800 bg-slate-50 px-4 py-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Jumlah
                  </span>
                  <span className="text-xl font-black text-slate-900 tabular-nums">
                    {formatRupiah(nominal)}
                  </span>
                </div>
                {payment && payment.total_discount > 0 && (
                  <p className="text-[11px] text-slate-600">
                    * Termasuk potongan/diskon pelunasan: {formatRupiah(payment.total_discount)}
                  </p>
                )}
                <p className="text-[10px] text-slate-400">
                  Dicetak melalui PoshCash · by AlTech05
                </p>
              </div>

              <div className="sm:col-span-6 grid grid-cols-2 gap-4 text-center text-xs">
                <div>
                  <p className="text-slate-600 mb-14">Penyetor / Pembayar,</p>
                  <p className="border-t border-slate-500 pt-1 font-semibold text-slate-800 truncate">
                    {partyName}
                  </p>
                </div>
                <div>
                  <p className="text-slate-600">
                    {formatDateID(`${docDate}T00:00:00+07:00`)}
                  </p>
                  <p className="text-slate-600 mb-10">Bagian Keuangan,</p>
                  <p className="border-t border-slate-500 pt-1 font-semibold text-slate-800">
                    Keuangan {store.name}
                  </p>
                </div>
              </div>
            </div>
          </div>
          <PrintDocumentFooter store={store} />
        </div>
      </div>
    </div>
  );
}

interface ArRecapModalProps {
  store: Store;
  invoice: ArInvoice | null;
  onClose: () => void;
}

export function ArInvoiceRecapModal({ store, invoice, onClose }: ArRecapModalProps) {
  if (!invoice) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="w-full max-w-4xl rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Toolbar */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3.5 print:hidden">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Rekapitulasi Rincian Tagihan Piutang
            </h3>
            <p className="text-xs text-slate-500">Dokumen lampiran tagihan siap cetak A4</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Rekap A4
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-100"
              aria-label="Tutup rekap tagihan"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Recap Content */}
        <div
          id="printable-ar-recap"
          data-print-modal="a4"
          className="p-6 sm:p-8 bg-white text-slate-900 space-y-5 print:p-0"
        >
          {/* Kop */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b-2 border-slate-800 pb-4">
            <div>
              <h2 className="text-lg font-extrabold uppercase tracking-tight">{store.name}</h2>
              {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
              {store.phone && <p className="text-xs text-slate-600">Telp: {store.phone}</p>}
            </div>
            <div className="sm:text-right">
              <p className="text-base font-extrabold uppercase text-slate-900">
                REKAPITULASI RINCIAN TAGIHAN
              </p>
              <p className="text-xs font-mono font-semibold text-slate-700 mt-0.5">
                No. Tagihan: {invoice.invoice_number}
              </p>
            </div>
          </div>

          {/* Info Penjamin / Pelanggan */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
            <div className="space-y-1">
              <p className="text-slate-500 font-medium">Ditagihkan Kepada (Penjamin / Mitra)</p>
              <p className="text-sm font-bold text-slate-900">{invoice.party_name}</p>
              <p className="text-slate-600 capitalize">
                Kategori: {invoice.party_type}
                {invoice.party_contact ? ` · ${invoice.party_contact}` : ''}
              </p>
            </div>
            <div className="space-y-1 sm:text-right">
              <p className="text-slate-600">
                Tanggal Tagihan:{' '}
                <strong className="text-slate-900">
                  {formatDateID(`${invoice.invoice_date}T00:00:00+07:00`)}
                </strong>
              </p>
              <p className="text-slate-600">
                Jatuh Tempo:{' '}
                <strong className="text-slate-900">
                  {formatDateID(`${invoice.due_date}T00:00:00+07:00`)}
                </strong>
              </p>
              <p className="text-slate-600">
                Kelengkapan Dokumen:{' '}
                <strong className="text-slate-800">
                  {invoice.document_checklist.length > 0
                    ? invoice.document_checklist.join(', ')
                    : 'Standar'}
                </strong>
              </p>
            </div>
          </div>

          {/* Tabel Rincian Item */}
          <table className="w-full text-left border-collapse text-xs border border-slate-300">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 font-bold text-slate-800">
                <th className="px-3 py-2.5 border-r border-slate-300 w-10 text-center">No</th>
                <th className="px-3 py-2.5 border-r border-slate-300">Uraian Tagihan / Layanan</th>
                <th className="px-3 py-2.5 border-r border-slate-300 w-24 text-center">Ref</th>
                <th className="px-3 py-2.5 border-r border-slate-300 w-20 text-right">Qty</th>
                <th className="px-3 py-2.5 border-r border-slate-300 w-32 text-right">
                  Harga Satuan
                </th>
                <th className="px-3 py-2.5 w-36 text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoice.items.map((item, index) => (
                <tr key={item.id}>
                  <td className="px-3 py-2 border-r border-slate-200 text-center">{index + 1}</td>
                  <td className="px-3 py-2 border-r border-slate-200 font-medium text-slate-800">
                    {item.description}
                  </td>
                  <td className="px-3 py-2 border-r border-slate-200 text-center font-mono text-[11px] text-slate-500">
                    {item.ref_receipt || '-'}
                  </td>
                  <td className="px-3 py-2 border-r border-slate-200 text-right tabular-nums">
                    {item.quantity} {item.unit}
                  </td>
                  <td className="px-3 py-2 border-r border-slate-200 text-right tabular-nums">
                    {formatRupiah(item.unit_price)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {formatRupiah(item.subtotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Ringkasan Nominal */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-7 space-y-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Terbilang</p>
                <p className="mt-1 font-semibold italic text-slate-800">
                  {terbilangRupiah(invoice.total_amount)}
                </p>
              </div>
              {invoice.notes && (
                <p className="text-slate-600">
                  <strong>Catatan:</strong> {invoice.notes}
                </p>
              )}
            </div>
            <div className="sm:col-span-5 space-y-1.5 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Subtotal</span>
                <span className="font-semibold tabular-nums">{formatRupiah(invoice.subtotal)}</span>
              </div>
              {invoice.discount_amount > 0 && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">Diskon / Potongan</span>
                  <span className="font-semibold text-red-600 tabular-nums">
                    -{formatRupiah(invoice.discount_amount)}
                  </span>
                </div>
              )}
              {invoice.tax_amount > 0 && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">Pajak ({invoice.tax_rate}%)</span>
                  <span className="font-semibold tabular-nums">
                    {formatRupiah(invoice.tax_amount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2 border-y-2 border-slate-800 font-bold text-sm">
                <span>Total Tagihan</span>
                <span className="tabular-nums">{formatRupiah(invoice.total_amount)}</span>
              </div>
              <div className="flex justify-between py-1 text-slate-600">
                <span>Sudah Dibayar</span>
                <span className="tabular-nums">{formatRupiah(invoice.paid_amount)}</span>
              </div>
              <div className="flex justify-between py-1 font-bold text-emerald-800 print:text-slate-900">
                <span>Sisa Tagihan</span>
                <span className="tabular-nums">{formatRupiah(invoice.remaining_amount)}</span>
              </div>
            </div>
          </div>

          {/* Tanda Tangan */}
          <div className="pt-6 grid grid-cols-2 gap-8 text-center text-xs break-inside-avoid">
            <div>
              <p className="text-slate-600 mb-14">Diterima Oleh (Penjamin / Pelanggan),</p>
              <p className="border-t border-slate-400 pt-1 font-semibold max-w-[220px] mx-auto">
                {invoice.party_name}
              </p>
            </div>
            <div>
              <p className="text-slate-600">
                {formatDateID(`${invoice.invoice_date}T00:00:00+07:00`)}
              </p>
              <p className="text-slate-600 mb-10">Bagian Keuangan,</p>
              <p className="border-t border-slate-400 pt-1 font-semibold max-w-[220px] mx-auto">
                {store.name}
              </p>
            </div>
          </div>

          <PrintDocumentFooter store={store} />
        </div>
      </div>
    </div>
  );
}
