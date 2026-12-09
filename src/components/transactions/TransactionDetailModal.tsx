'use client';

import { useEffect, useState } from 'react';
import {
  X,
  Printer,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  Ban,
  ReceiptText,
  Receipt,
  FileText,
} from 'lucide-react';
import { formatDateTimeWIB, formatRupiah } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type { PaymentMethod, Store, Transaction, TransactionItem } from '@/types/database';

interface TransactionDetailModalProps {
  store: Store;
  transaction: Transaction;
  canVoid: boolean;
  onClose: () => void;
  onRequestVoid: (transaction: Transaction) => void;
}

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

export function TransactionDetailModal({
  store,
  transaction,
  canVoid,
  onClose,
  onRequestVoid,
}: TransactionDetailModalProps) {
  const [items, setItems] = useState<TransactionItem[]>([]);
  const [cashierName, setCashierName] = useState<string>('Petugas Kasir');
  const [voidedByName, setVoidedByName] = useState<string>('Owner / Admin');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [printFormat, setPrintFormat] = useState<'thermal80' | 'detailA4'>('thermal80');

  useEffect(() => {
    let active = true;
    async function loadDetail() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/transactions/${transaction.id}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          items?: TransactionItem[];
          cashier_name?: string | null;
          voided_by_name?: string | null;
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'Gagal memuat rincian transaksi.');
          return;
        }
        setItems(data.items ?? []);
        setCashierName(formatStaffName(data.cashier_name, 'Petugas Kasir'));
        setVoidedByName(formatStaffName(data.voided_by_name, 'Owner / Admin'));
      } catch {
        if (active) setError('Terjadi gangguan jaringan saat memuat detail.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadDetail();
    return () => {
      active = false;
    };
  }, [transaction.id]);

  const totalCogs = items.reduce((acc, item) => acc + Number(item.line_cogs || 0), 0);
  const appFeeAmount = Number(transaction.app_fee_amount ?? 0);
  const grossProfit =
    Number(transaction.total_amount) - Number(transaction.tax_amount) - appFeeAmount - totalCogs;

  function buildReceiptText(): string {
    const lines: string[] = [];
    lines.push(store.name.toUpperCase());
    if (store.tagline) lines.push(store.tagline);
    if (store.address) lines.push(store.address);
    if (store.phone) lines.push(`Telp/WA: ${store.phone}`);
    if (store.tax_id) lines.push(store.tax_id);
    lines.push('------------------------------');
    lines.push(`No. Struk : ${transaction.receipt_number}`);
    lines.push(`Waktu     : ${formatDateTimeWIB(transaction.created_at)}`);
    lines.push(`Kasir     : ${cashierName}`);
    lines.push(`Metode    : ${PAYMENT_LABEL[transaction.payment_method]}`);
    lines.push(`Status    : ${transaction.status === 'voided' ? 'VOID (DIBATALKAN)' : 'SELESAI'}`);
    lines.push('------------------------------');
    for (const item of items) {
      lines.push(item.product_name_snapshot);
      lines.push(
        `  ${item.quantity} x ${formatRupiah(item.unit_price)} = ${formatRupiah(item.line_subtotal)}`
      );
    }
    lines.push('------------------------------');
    lines.push(`Subtotal  : ${formatRupiah(transaction.subtotal)}`);
    if (Number(transaction.discount_amount) > 0) {
      lines.push(`Diskon    : -${formatRupiah(transaction.discount_amount)}`);
    }
    if (Number(transaction.tax_amount) > 0) {
      lines.push(`Pajak (${transaction.tax_rate}%): ${formatRupiah(transaction.tax_amount)}`);
    }
    if (appFeeAmount > 0) {
      lines.push(`Biaya Layanan Aplikasi: ${formatRupiah(appFeeAmount)}`);
    }
    lines.push(`TOTAL     : ${formatRupiah(transaction.total_amount)}`);
    lines.push(`Bayar     : ${formatRupiah(transaction.amount_paid)}`);
    if (transaction.payment_method === 'cash') {
      lines.push(`Kembalian : ${formatRupiah(transaction.change_amount)}`);
    }
    if (transaction.status === 'voided') {
      lines.push('------------------------------');
      if (transaction.void_reason) {
        lines.push(`Alasan Void: ${transaction.void_reason}`);
      }
      if (transaction.voided_by) {
        lines.push(`Di-void oleh: ${voidedByName}`);
      }
    }
    lines.push('------------------------------');
    lines.push(store.receipt_footer || 'Terima kasih atas kunjungan Anda!');
    return lines.join('\n');
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(buildReceiptText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Gagal menyalin ke clipboard.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div
        className={`w-full ${
          printFormat === 'detailA4' ? 'max-w-2xl' : 'max-w-lg'
        } max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 print:shadow-none print:border-0 print:max-h-none print:max-w-full print:overflow-visible`}
      >
        {/* Top Bar (Non-Print) */}
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-100 bg-white print:hidden">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Detail Struk Transaksi</h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPrintFormat('thermal80')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors ${
                  printFormat === 'thermal80'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="h-3 w-3" />
                Struk 80mm
              </button>
              <button
                type="button"
                onClick={() => setPrintFormat('detailA4')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors ${
                  printFormat === 'detailA4'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3 w-3" />
                Invoice A4
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Tutup detail struk"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Content: Mode Thermal 80mm vs Mode Invoice A4 */}
        {printFormat === 'thermal80' ? (
          <div id="printable-receipt" className="p-6 text-slate-900 space-y-4">
            <div className="text-center border-b border-dashed border-slate-300 pb-4">
              <h3 className="text-lg font-bold tracking-tight">{store.name}</h3>
              {store.tagline && <p className="text-xs font-medium text-slate-600">{store.tagline}</p>}
              {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
              {store.phone && <p className="text-xs text-slate-600">Telp/WA: {store.phone}</p>}
              {store.tax_id && <p className="text-[11px] text-slate-500 mt-0.5">{store.tax_id}</p>}
            </div>

            {/* Void Audit Trail Banner */}
            {transaction.status === 'voided' && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-red-700">
                  <Ban className="h-4 w-4 shrink-0" />
                  <span>TRANSAKSI DI-VOID (DIBATALKAN)</span>
                </div>
                <p>
                  <span className="font-semibold">Alasan:</span>{' '}
                  {transaction.void_reason || '-'}
                </p>
                {transaction.voided_at && (
                  <p>
                    <span className="font-semibold">Waktu Void:</span>{' '}
                    {formatDateTimeWIB(transaction.voided_at)}
                  </p>
                )}
                {transaction.voided_by && (
                  <p>
                    <span className="font-semibold">Di-void oleh:</span> {voidedByName}
                  </p>
                )}
              </div>
            )}

            {/* Metadata */}
            <div className="space-y-1 text-xs text-slate-600 border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between">
                <span>No. Struk</span>
                <span className="font-mono font-bold text-slate-900">
                  {transaction.receipt_number}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Waktu Transaksi</span>
                <span>{formatDateTimeWIB(transaction.created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span>Kasir / Petugas</span>
                <span className="font-semibold text-slate-900 truncate max-w-[190px]">
                  {cashierName}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Metode Pembayaran</span>
                <span className="font-semibold text-slate-900">
                  {PAYMENT_LABEL[transaction.payment_method]}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Status</span>
                <span
                  className={`font-semibold ${
                    transaction.status === 'voided' ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {transaction.status === 'voided' ? 'Void' : 'Selesai'}
                </span>
              </div>
            </div>

            {/* Items */}
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                <span>Memuat rincian item...</span>
              </div>
            ) : error ? (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : (
              <div className="space-y-2.5 border-b border-dashed border-slate-300 pb-3">
                {items.map((item) => (
                  <div key={item.id} className="text-xs">
                    <p className="font-semibold text-slate-900">{item.product_name_snapshot}</p>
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
            )}

            {/* Totals */}
            <div className="space-y-1.5 text-xs tabular-nums">
              {(transaction.customer_name || transaction.table_number) && (
                <div className="flex justify-between text-slate-600 pb-1 border-b border-dashed border-slate-200">
                  <span>Pelanggan / Meja</span>
                  <span className="font-semibold text-slate-900">
                    {[
                      transaction.customer_name,
                      transaction.table_number ? `Meja ${transaction.table_number}` : null,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatRupiah(transaction.subtotal)}</span>
              </div>
              {Number(transaction.discount_amount) > 0 && (
                <div className="flex justify-between text-red-600">
                  <span>Diskon</span>
                  <span>-{formatRupiah(transaction.discount_amount)}</span>
                </div>
              )}
              {Number(transaction.service_charge_amount ?? 0) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Service Charge ({transaction.service_charge_rate ?? 0}%)</span>
                  <span>{formatRupiah(transaction.service_charge_amount ?? 0)}</span>
                </div>
              )}
              {Number(transaction.tax_amount) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>
                    Pajak ({transaction.tax_rate}%
                    {transaction.tax_inclusive ? ' - Inklusif' : ''})
                  </span>
                  <span>{formatRupiah(transaction.tax_amount)}</span>
                </div>
              )}
              {appFeeAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Biaya Layanan Aplikasi</span>
                  <span>{formatRupiah(appFeeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                <span>Total</span>
                <span className={transaction.status === 'voided' ? 'line-through text-slate-400' : ''}>
                  {formatRupiah(transaction.total_amount)}
                </span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>Bayar ({PAYMENT_LABEL[transaction.payment_method]})</span>
                <span className="font-semibold">{formatRupiah(transaction.amount_paid)}</span>
              </div>
              {transaction.payment_method === 'cash' && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Kembalian</span>
                  <span>{formatRupiah(transaction.change_amount)}</span>
                </div>
              )}
            </div>

            {transaction.notes && (
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <span className="font-semibold">Catatan:</span> {transaction.notes}
              </div>
            )}

            {/* Internal Margin Info (khusus Owner/Admin, disembunyikan saat cetak & untuk Kasir) */}
            {canVoid && !loading && items.length > 0 && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-center justify-between print:hidden">
                <span>Info Internal &bull; HPP: {formatRupiah(totalCogs)}</span>
                <span className="font-semibold text-emerald-700">
                  Laba Kotor: {formatRupiah(grossProfit)}
                </span>
              </div>
            )}

            <p className="text-center text-xs text-slate-500 pt-2 border-t border-dashed border-slate-300">
              {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
            </p>
          </div>
        ) : (
          <div
            id="printable-transaction-detail"
            data-print-modal="a4"
            className="p-6 text-slate-900 space-y-5 print:p-0"
          >
            <PrintDocumentHeader title="Invoice / Bukti Transaksi Penjualan" store={store}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  No. Struk: <strong className="font-mono">{transaction.receipt_number}</strong>{' '}
                  &middot; Waktu: <strong>{formatDateTimeWIB(transaction.created_at)}</strong>
                </p>
                <p>
                  Status:{' '}
                  <strong className="uppercase">
                    {transaction.status === 'voided' ? 'VOID (DIBATALKAN)' : 'SELESAI'}
                  </strong>
                </p>
              </div>
            </PrintDocumentHeader>

            {/* Screen-only Header Preview */}
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 print:hidden">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  INVOICE / BUKTI TRANSAKSI PENJUALAN
                </p>
                <h3 className="text-lg font-bold text-slate-900">{store.name}</h3>
                {store.address && <p className="text-xs text-slate-600">{store.address}</p>}
              </div>
              <div className="text-right text-xs">
                <p className="font-mono font-bold text-slate-900">{transaction.receipt_number}</p>
                <p className="text-slate-500">{formatDateTimeWIB(transaction.created_at)}</p>
              </div>
            </div>

            {transaction.status === 'voided' && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 space-y-1 print:border-slate-400 print:bg-white print:text-slate-900">
                <div className="flex items-center gap-1.5 font-bold text-red-700 print:text-slate-900">
                  <Ban className="h-4 w-4 shrink-0" />
                  <span>TRANSAKSI DI-VOID (DIBATALKAN)</span>
                </div>
                <p>Alasan: {transaction.void_reason || '-'}</p>
                {transaction.voided_at && (
                  <p>Waktu Void: {formatDateTimeWIB(transaction.voided_at)}</p>
                )}
                {transaction.voided_by && (
                  <p>
                    Di-void oleh: <strong>{voidedByName}</strong>
                  </p>
                )}
              </div>
            )}

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs print:bg-white print:border-slate-300">
              <div className="space-y-1">
                <p className="text-slate-500">
                  Pelanggan / Meja:{' '}
                  <strong className="text-slate-900">
                    {[
                      transaction.customer_name,
                      transaction.table_number ? `Meja ${transaction.table_number}` : null,
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'Pelanggan Umum'}
                  </strong>
                </p>
                <p className="text-slate-500">
                  Kasir / Petugas: <strong className="text-slate-900">{cashierName}</strong>
                </p>
                <p className="text-slate-500">
                  Metode Bayar:{' '}
                  <strong className="text-slate-900">
                    {PAYMENT_LABEL[transaction.payment_method]}
                  </strong>
                </p>
              </div>
              <div className="space-y-1 text-right">
                <p className="text-slate-500">
                  No. Struk:{' '}
                  <strong className="font-mono text-slate-900">{transaction.receipt_number}</strong>
                </p>
                <p className="text-slate-500">
                  Status:{' '}
                  <strong className="text-slate-900">
                    {transaction.status === 'voided' ? 'Void' : 'Selesai / Lunas'}
                  </strong>
                </p>
              </div>
            </div>

            {/* Tabular Items */}
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                <span>Memuat rincian item...</span>
              </div>
            ) : error ? (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : (
              <div className="overflow-x-auto print:overflow-visible rounded-xl border border-slate-200 print:border-slate-300">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                      <th className="px-3 py-2 w-9 text-center">No</th>
                      <th className="px-3 py-2">Item / Produk</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Harga Satuan</th>
                      <th className="px-3 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                    {items.map((item, idx) => (
                      <tr key={item.id} className="break-inside-avoid">
                        <td className="px-3 py-2 text-center text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-slate-900">
                            {item.product_name_snapshot}
                          </p>
                          {item.variant_summary && (
                            <p className="text-[11px] text-slate-500">{item.variant_summary}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {item.quantity}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(item.unit_price)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRupiah(item.line_subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Totals Breakdown */}
            <div className="ml-auto max-w-xs space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatRupiah(transaction.subtotal)}</span>
              </div>
              {Number(transaction.discount_amount) > 0 && (
                <div className="flex justify-between text-red-600">
                  <span>Diskon</span>
                  <span>-{formatRupiah(transaction.discount_amount)}</span>
                </div>
              )}
              {Number(transaction.service_charge_amount ?? 0) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Service Charge ({transaction.service_charge_rate ?? 0}%)</span>
                  <span>{formatRupiah(transaction.service_charge_amount ?? 0)}</span>
                </div>
              )}
              {Number(transaction.tax_amount) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>
                    Pajak ({transaction.tax_rate}%
                    {transaction.tax_inclusive ? ' - Inklusif' : ''})
                  </span>
                  <span>{formatRupiah(transaction.tax_amount)}</span>
                </div>
              )}
              {appFeeAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Biaya Layanan Aplikasi</span>
                  <span>{formatRupiah(appFeeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t-2 border-slate-800">
                <span>Total Transaksi</span>
                <span className={transaction.status === 'voided' ? 'line-through text-slate-400' : ''}>
                  {formatRupiah(transaction.total_amount)}
                </span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>Bayar ({PAYMENT_LABEL[transaction.payment_method]})</span>
                <span className="font-semibold">{formatRupiah(transaction.amount_paid)}</span>
              </div>
              {transaction.payment_method === 'cash' && (
                <div className="flex justify-between text-emerald-700 print:text-slate-900 font-bold">
                  <span>Kembalian</span>
                  <span>{formatRupiah(transaction.change_amount)}</span>
                </div>
              )}
            </div>

            {transaction.notes && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Catatan:</span> {transaction.notes}
              </div>
            )}

            {canVoid && !loading && items.length > 0 && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-center justify-between print:hidden">
                <span>Info Internal &bull; HPP: {formatRupiah(totalCogs)}</span>
                <span className="font-semibold text-emerald-700">
                  Laba Kotor: {formatRupiah(grossProfit)}
                </span>
              </div>
            )}

            <PrintDocumentFooter store={store} printedBy={cashierName} />
          </div>
        )}

        {/* Footer Action Buttons (Non-Print) */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-4 border-t border-slate-100 bg-slate-50/70 print:hidden">
          <button
            type="button"
            disabled={loading}
            onClick={() => window.print()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            {printFormat === 'thermal80' ? 'Cetak Struk 80mm' : 'Cetak Invoice A4'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={loading}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Tersalin!' : 'Salin Ringkasan'}
          </button>
          {canVoid && transaction.status === 'completed' && (
            <button
              type="button"
              onClick={() => onRequestVoid(transaction)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Ban className="h-4 w-4" />
              Void Transaksi
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
