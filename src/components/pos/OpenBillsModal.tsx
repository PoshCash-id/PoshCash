'use client';

import { X, ClipboardList, Trash2, ArrowRightCircle, Loader2 } from 'lucide-react';
import { formatDateTimeWIB, formatRupiah } from '@/lib/format';
import type { OpenBill } from '@/types/database';

interface OpenBillsModalProps {
  openBills: OpenBill[];
  deletingId: string | null;
  onSelect: (bill: OpenBill) => void;
  onCancelBill: (bill: OpenBill) => void;
  onClose: () => void;
}

export function OpenBillsModal({
  openBills,
  deletingId,
  onSelect,
  onCancelBill,
  onClose,
}: OpenBillsModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Pesanan Terbuka / Open Bill ({openBills.length})
              </h2>
              <p className="text-xs text-slate-500">
                Pilih pesanan untuk menambah item atau menyelesaikan pembayaran.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {openBills.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              Belum ada pesanan terbuka (Open Bill) saat ini.
            </div>
          ) : (
            openBills.map((bill) => {
              const items = Array.isArray(bill.items) ? bill.items : [];
              const totalQty = items.reduce((acc, i) => acc + Number(i.quantity || 0), 0);
              const estTotal = items.reduce(
                (acc, i) => acc + Number(i.quantity || 0) * Number(i.unit_price || 0),
                0
              );

              return (
                <div
                  key={bill.id}
                  className="rounded-2xl border border-slate-200 p-4 space-y-2.5 hover:border-emerald-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-slate-700">
                          {bill.bill_number}
                        </span>
                        {bill.table_number && (
                          <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            Meja {bill.table_number}
                          </span>
                        )}
                        {bill.customer_name && (
                          <span className="text-sm font-bold text-slate-900">
                            {bill.customer_name}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {formatDateTimeWIB(bill.updated_at)} &bull; {totalQty} item
                      </p>
                    </div>
                    <p className="text-sm font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatRupiah(estTotal)}
                    </p>
                  </div>

                  {bill.notes && (
                    <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5">
                      Catatan: {bill.notes}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={deletingId === bill.id}
                      onClick={() => onCancelBill(bill)}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {deletingId === bill.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Batalkan
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelect(bill)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <ArrowRightCircle className="h-3.5 w-3.5" />
                      Muat ke Kasir
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
