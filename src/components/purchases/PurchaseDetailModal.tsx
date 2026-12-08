'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  X,
  Truck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Ban,
  CreditCard,
  History,
  Printer,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import { PrintDocumentHeader } from '@/components/print/PrintDocumentHeader';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type {
  PaymentMethod,
  Purchase,
  PurchaseItem,
  PurchasePayment,
  Store,
  Supplier,
} from '@/types/database';

interface PurchaseDetailModalProps {
  store: Store;
  storeId: string;
  purchase: Purchase;
  canManage: boolean;
  defaultDate: string;
  onClose: () => void;
  onUpdated: (message: string) => void;
}

const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

export function PurchaseDetailModal({
  store,
  storeId,
  purchase: initialPurchase,
  canManage,
  defaultDate,
  onClose,
  onUpdated,
}: PurchaseDetailModalProps) {
  const [purchase, setPurchase] = useState<Purchase>(initialPurchase);
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [payments, setPayments] = useState<PurchasePayment[]>([]);
  const [createdByName, setCreatedByName] = useState<string>('Petugas Pembelian');
  const [voidedByName, setVoidedByName] = useState<string>('Owner');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form Cicilan / Pelunasan
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(defaultDate);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('transfer');
  const [payNotes, setPayNotes] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  // Form Void
  const [showVoidBox, setShowVoidBox] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [submittingVoid, setSubmittingVoid] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadDetail() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/purchases/${initialPurchase.id}`, {
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          purchase?: Purchase;
          supplier?: Supplier | null;
          items?: PurchaseItem[];
          payments?: PurchasePayment[];
          created_by_name?: string | null;
          voided_by_name?: string | null;
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'Gagal memuat detail nota pembelian.');
          return;
        }
        if (data.purchase) setPurchase(data.purchase);
        setSupplier(data.supplier ?? null);
        setItems(data.items ?? []);
        setPayments(data.payments ?? []);
        if (data.created_by_name) {
          setCreatedByName(formatStaffName(data.created_by_name, 'Petugas Pembelian'));
        }
        if (data.voided_by_name) {
          setVoidedByName(formatStaffName(data.voided_by_name, 'Owner'));
        }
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
  }, [initialPurchase.id]);

  const remaining = Number(purchase.remaining_amount || 0);
  const paid = Number(purchase.paid_amount || 0);
  const total = Number(purchase.total_amount || 0);
  const paidPct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Nominal pembayaran harus lebih dari Rp0.');
      return;
    }
    if (amt > remaining) {
      setError(`Nominal melebihi sisa hutang (${formatRupiah(remaining)}).`);
      return;
    }

    setSubmittingPay(true);
    try {
      const res = await fetch(`/api/purchases/${purchase.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          amount: amt,
          payment_date: payDate,
          payment_method: payMethod,
          notes: payNotes.trim() || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: { purchase: Purchase; payment: PurchasePayment };
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.data) {
        setError(payload.error || 'Gagal mencatat pembayaran.');
        return;
      }

      setPurchase(payload.data.purchase);
      setPayments((prev) => [payload.data!.payment, ...prev]);
      setPayAmount('');
      setPayNotes('');
      onUpdated(
        `Pembayaran ${formatRupiah(amt)} untuk nota ${purchase.invoice_number} berhasil dicatat.`
      );
    } catch {
      setError('Terjadi gangguan jaringan saat mencatat pembayaran.');
    } finally {
      setSubmittingPay(false);
    }
  }

  async function handleVoidPurchase(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (voidReason.trim().length < 3) {
      setError('Alasan void wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmittingVoid(true);
    try {
      const res = await fetch(`/api/purchases/${purchase.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          void_reason: voidReason.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        purchase?: Purchase;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.purchase) {
        setError(payload.error || 'Gagal membatalkan pembelian.');
        return;
      }

      onUpdated(
        `Nota pembelian ${purchase.invoice_number} berhasil di-void dan stok telah dikembalikan.`
      );
      onClose();
    } catch {
      setError('Terjadi gangguan jaringan saat memproses void pembelian.');
    } finally {
      setSubmittingVoid(false);
    }
  }

  const statusLabel =
    purchase.status === 'voided'
      ? 'Void (Dibatalkan)'
      : purchase.payment_status === 'paid'
        ? 'Lunas'
        : purchase.payment_status === 'partial'
          ? 'Cicilan / Sebagian'
          : 'Belum Bayar';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px] print:static print:bg-white print:p-0">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        {/* Sticky Modal Header (Non-Print) */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-white px-5 py-4 border-b border-slate-100 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Truck className="h-5 w-5 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Detail Nota {purchase.invoice_number}
              </h2>
              <p className="text-xs text-slate-500">
                {formatDateID(`${purchase.purchase_date}T00:00:00+07:00`)} &middot;{' '}
                {supplier?.name ?? 'Memuat supplier...'}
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
              Cetak Nota
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Tutup detail"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div
          id="printable-purchase-detail"
          data-print-modal="a4"
          className="p-5 space-y-5 print:p-0 print:space-y-4"
        >
          {/* Formal Print Header */}
          <PrintDocumentHeader title="Nota Pembelian Barang Supplier" store={store}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                No. Nota: <strong className="font-mono">{purchase.invoice_number}</strong> &middot;
                Tanggal:{' '}
                <strong>{formatDateID(`${purchase.purchase_date}T00:00:00+07:00`)}</strong>
              </p>
              <p>
                Status: <strong className="uppercase">{statusLabel}</strong>
              </p>
            </div>
          </PrintDocumentHeader>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 print:hidden">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {purchase.status === 'voided' && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 space-y-1 print:border-slate-400 print:bg-white print:text-slate-900">
              <div className="flex items-center gap-1.5 font-bold text-red-700 print:text-slate-900">
                <Ban className="h-4 w-4" />
                <span>NOTA PEMBELIAN DI-VOID (DIBATALKAN)</span>
              </div>
              <p>Alasan: {purchase.void_reason || '-'}</p>
              {purchase.voided_by && (
                <p>
                  Di-void oleh: <strong>{voidedByName}</strong>
                </p>
              )}
            </div>
          )}

          {/* Informasi Nota & Supplier */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs print:rounded-lg print:border-slate-300 print:bg-white break-inside-avoid">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Informasi Supplier
              </p>
              <p className="text-sm font-bold text-slate-900">
                {supplier?.name ?? (loading ? 'Memuat supplier...' : '-')}
              </p>
              {supplier?.phone && <p className="text-slate-600">Telp/WA: {supplier.phone}</p>}
              {supplier?.address && <p className="text-slate-600">{supplier.address}</p>}
            </div>
            <div className="space-y-1 sm:text-right print:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Informasi Nota
              </p>
              <p className="font-mono font-bold text-slate-900">{purchase.invoice_number}</p>
              <p className="text-slate-600">
                Tanggal:{' '}
                <strong className="text-slate-800">
                  {formatDateID(`${purchase.purchase_date}T00:00:00+07:00`)}
                </strong>
              </p>
              <p className="text-slate-600">
                Status:{' '}
                <strong
                  className={
                    purchase.status === 'voided'
                      ? 'text-red-700 print:text-slate-900'
                      : purchase.payment_status === 'paid'
                        ? 'text-emerald-700 print:text-slate-900'
                        : 'text-amber-700 print:text-slate-900'
                  }
                >
                  {statusLabel}
                </strong>
              </p>
            </div>
            {purchase.notes && (
              <div className="sm:col-span-2 print:col-span-2 pt-2 border-t border-slate-200 text-slate-700">
                <span className="font-semibold text-slate-800">Catatan Nota:</span> {purchase.notes}
              </div>
            )}
          </div>

          {/* Payment Progress Box */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3 print:rounded-lg print:bg-white print:border-slate-300 break-inside-avoid">
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <p className="text-slate-500 print:text-slate-700">Total Nota</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                  {formatRupiah(total)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 print:text-slate-700">Sudah Dibayar</p>
                <p className="mt-0.5 text-sm font-bold text-emerald-700 tabular-nums print:text-slate-900">
                  {formatRupiah(paid)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 print:text-slate-700">Sisa Hutang</p>
                <p
                  className={`mt-0.5 text-sm font-extrabold tabular-nums ${
                    remaining > 0 ? 'text-amber-700' : 'text-emerald-700'
                  } print:text-slate-900`}
                >
                  {formatRupiah(remaining)}
                </p>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-medium text-slate-600">
                <span>Progres Pembayaran ({statusLabel})</span>
                <span>{paidPct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden print:border print:border-slate-300">
                <div
                  className={`h-full rounded-full ${
                    remaining === 0 ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                  style={{ width: `${paidPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Items Table */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 print:text-slate-800 mb-2">
              Rincian Barang Dibeli ({items.length} item)
            </h3>
            {loading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                <span>Memuat barang...</span>
              </div>
            ) : (
              <div className="overflow-x-auto print:overflow-visible rounded-xl border border-slate-200 print:rounded-lg print:border-slate-300">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                      <th className="px-3 py-2 w-9 text-center">No</th>
                      <th className="px-3 py-2">Produk / Bahan</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Harga Beli</th>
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
                          {item.item_type === 'ingredient' && item.qty_in_base_unit ? (
                            <p className="text-[11px] text-emerald-700 print:text-slate-600">
                              Bahan Baku &bull; {formatNumber(item.quantity)}{' '}
                              {item.purchase_unit_snapshot ?? ''} &rarr;{' '}
                              {formatNumber(Number(item.qty_in_base_unit))}{' '}
                              {item.base_unit_snapshot ?? ''}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {formatNumber(item.quantity)}
                          {item.purchase_unit_snapshot ? ` ${item.purchase_unit_snapshot}` : ''}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(item.unit_cost)}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRupiah(item.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900 print:border-slate-400 print:bg-slate-100">
                      <td colSpan={4} className="px-3 py-2.5 text-right uppercase text-[11px]">
                        Total Nota Pembelian
                      </td>
                      <td className="px-3 py-2.5 text-right text-sm tabular-nums whitespace-nowrap">
                        {formatRupiah(total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Form Catat Pembayaran / Cicilan (Non-Print) */}
          {canManage && purchase.status === 'completed' && remaining > 0 && (
            <form
              onSubmit={handleRecordPayment}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3 print:hidden"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                  <CreditCard className="h-4 w-4 text-emerald-600" />
                  <span>Catat Pembayaran / Cicilan</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPayAmount(String(remaining))}
                  className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  Bayar Lunas ({formatRupiah(remaining)})
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nominal Bayar (Rp) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={remaining}
                    step="1000"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Nominal cicilan"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Metode</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="transfer">Transfer</option>
                    <option value="cash">Tunai</option>
                    <option value="qris">QRIS</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Catatan pembayaran (opsional, mis. Cicilan ke-2 via BCA)"
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingPay}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {submittingPay ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Simpan Pembayaran
                </button>
              </div>
            </form>
          )}

          {/* Payment History */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 print:text-slate-800 mb-2">
              <History className="h-3.5 w-3.5 print:hidden" />
              <span>Riwayat Pembayaran ({payments.length})</span>
            </div>
            {payments.length === 0 ? (
              <p className="text-xs text-slate-400 print:text-slate-600">
                Belum ada pembayaran tercatat untuk nota ini.
              </p>
            ) : (
              <div className="overflow-x-auto print:overflow-visible rounded-xl border border-slate-200 print:rounded-lg print:border-slate-300">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                      <th className="px-3 py-2">Tanggal</th>
                      <th className="px-3 py-2">Metode</th>
                      <th className="px-3 py-2">Catatan</th>
                      <th className="px-3 py-2 text-right">Nominal Bayar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                    {payments.map((pm) => (
                      <tr key={pm.id} className="break-inside-avoid">
                        <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                          {formatDateID(`${pm.payment_date}T00:00:00+07:00`)}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                          {METHOD_LABEL[pm.payment_method]}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{pm.notes || '-'}</td>
                        <td className="px-3 py-2 text-right font-bold text-emerald-700 print:text-slate-900 tabular-nums whitespace-nowrap">
                          {formatRupiah(pm.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900 print:border-slate-400 print:bg-slate-100">
                      <td colSpan={3} className="px-3 py-2 text-right uppercase text-[11px]">
                        Total Pembayaran Tercatat
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(paid)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Blok Tanda Tangan (khusus cetak) */}
          <div className="hidden print:grid grid-cols-2 gap-8 pt-6 text-center text-xs text-slate-700 break-inside-avoid">
            <div>
              <p className="mb-14">Disiapkan / Diperiksa Oleh,</p>
              <p className="border-t border-slate-400 pt-1 font-semibold text-slate-900 max-w-[200px] mx-auto">
                {store.name}
              </p>
            </div>
            <div>
              <p className="mb-14">Pihak Supplier,</p>
              <p className="border-t border-slate-400 pt-1 font-semibold text-slate-900 max-w-[200px] mx-auto">
                {supplier?.name ?? '( ................................ )'}
              </p>
            </div>
          </div>

          {/* Void Section (Non-Print) */}
          {canManage && purchase.status === 'completed' && (
            <div className="pt-3 border-t border-slate-100 print:hidden">
              {!showVoidBox ? (
                <button
                  type="button"
                  onClick={() => setShowVoidBox(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Ban className="h-3.5 w-3.5" />
                  Void / Batalkan Nota Pembelian
                </button>
              ) : (
                <form
                  onSubmit={handleVoidPurchase}
                  className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-red-800">
                    Konfirmasi Void Pembelian (Stok barang akan dikurangi kembali)
                  </p>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    placeholder="Tulis alasan void minimal 3 karakter..."
                    className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-red-500 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowVoidBox(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={submittingVoid || voidReason.trim().length < 3}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {submittingVoid && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Ya, Void Nota
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Print Document Footer */}
          <PrintDocumentFooter store={store} printedBy={createdByName} />
        </div>

        {/* Sticky Footer Bar (Non-Print) */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak Nota Pembelian (A4)
          </button>
        </div>
      </div>
    </div>
  );
}
