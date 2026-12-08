'use client';

import { Printer, X } from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import { PrintDocumentFooter } from '@/components/print/PrintDocumentFooter';
import type { Store } from '@/types/database';
import type {
  ProcurementOrder,
  ProcurementReceipt,
  ProcurementRequest,
  StockDistribution,
} from '@/types/enterprise';

export type PrintableProcurementPayload =
  | { kind: 'pr'; doc: ProcurementRequest }
  | { kind: 'po'; doc: ProcurementOrder }
  | { kind: 'grn'; doc: ProcurementReceipt }
  | { kind: 'dist'; doc: StockDistribution };

interface ProcurementPrintModalProps {
  store: Store;
  payload: PrintableProcurementPayload | null;
  onClose: () => void;
}

export function ProcurementPrintModal({ store, payload, onClose }: ProcurementPrintModalProps) {
  if (!payload) return null;

  const title =
    payload.kind === 'pr'
      ? 'PERMINTAAN PEMBELIAN / PURCHASE REQUEST (PR)'
      : payload.kind === 'po'
        ? 'SURAT PESANAN / PURCHASE ORDER (PO)'
        : payload.kind === 'grn'
          ? 'BUKTI PENERIMAAN BARANG (GRN)'
          : 'BUKTI DISTRIBUSI / PEMINDAHAN STOK';

  const docNumber =
    payload.kind === 'pr'
      ? payload.doc.pr_number
      : payload.kind === 'po'
        ? payload.doc.po_number
        : payload.kind === 'grn'
          ? payload.doc.grn_number
          : payload.doc.dist_number;

  const docDate =
    payload.kind === 'pr'
      ? payload.doc.pr_date
      : payload.kind === 'po'
        ? payload.doc.po_date
        : payload.kind === 'grn'
          ? payload.doc.receipt_date
          : payload.doc.dist_date;

  const totalAmount =
    payload.kind === 'pr' ? payload.doc.estimated_total : payload.doc.total_amount;

  const showActualQtyCol = payload.kind === 'grn' || payload.kind === 'dist';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200 print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3.5 print:hidden">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Pratinjau Dokumen Pengadaan</h3>
            <p className="text-xs text-slate-500">
              {title} — {docNumber}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak A4
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-100"
              aria-label="Tutup pratinjau dokumen"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          id="printable-procurement-doc"
          data-print-modal="a4"
          className="p-6 sm:p-8 bg-white text-slate-900 space-y-5 print:p-0"
        >
          {/* Header */}
          <div className="flex flex-col sm:flex-row print:flex-row sm:items-start sm:justify-between print:items-start print:justify-between gap-3 border-b-2 border-slate-800 pb-4">
            <div>
              <h2 className="text-lg font-extrabold uppercase">{store.name}</h2>
              {store.tagline && <p className="text-xs text-slate-600">{store.tagline}</p>}
              {store.address && <p className="text-xs text-slate-600 mt-0.5">{store.address}</p>}
              {store.phone && <p className="text-xs text-slate-600">Telp/WA: {store.phone}</p>}
              {store.tax_id && <p className="text-[11px] text-slate-500">{store.tax_id}</p>}
            </div>
            <div className="sm:text-right print:text-right">
              <p className="text-base font-extrabold uppercase">{title}</p>
              <p className="text-xs font-mono font-bold text-slate-700 mt-0.5">No. {docNumber}</p>
              <p className="text-xs text-slate-600">
                Tanggal: {formatDateID(`${docDate}T00:00:00+07:00`)}
              </p>
            </div>
          </div>

          {/* Meta Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs print:bg-white print:border-slate-300">
            {payload.kind === 'pr' && (
              <>
                <div className="space-y-1">
                  <p className="text-slate-500">Unit / Bagian Peminta:</p>
                  <p className="text-sm font-bold text-slate-900">{payload.doc.requester_unit}</p>
                  <p className="text-slate-600 capitalize">
                    Prioritas: <strong>{payload.doc.priority}</strong>
                  </p>
                </div>
                <div className="space-y-1 sm:text-right print:text-right">
                  <p className="text-slate-600">
                    Tanggal Dibutuhkan:{' '}
                    <strong>
                      {payload.doc.needed_date
                        ? formatDateID(`${payload.doc.needed_date}T00:00:00+07:00`)
                        : '-'}
                    </strong>
                  </p>
                  <p className="text-slate-600">
                    Status:{' '}
                    <strong className="uppercase">
                      {payload.doc.status === 'converted_po'
                        ? `PO: ${payload.doc.po_number || '-'}`
                        : payload.doc.status}
                    </strong>
                  </p>
                </div>
              </>
            )}

            {payload.kind === 'po' && (
              <>
                <div className="space-y-1">
                  <p className="text-slate-500">Kepada Supplier:</p>
                  <p className="text-sm font-bold text-slate-900">{payload.doc.supplier_name}</p>
                  <p className="text-slate-600">Termin Pembayaran: {payload.doc.payment_terms}</p>
                </div>
                <div className="space-y-1 sm:text-right print:text-right">
                  <p className="text-slate-600">
                    Ref. PR: <strong className="font-mono">{payload.doc.pr_number || '-'}</strong>
                  </p>
                  <p className="text-slate-600">
                    Estimasi Tiba:{' '}
                    <strong>
                      {payload.doc.expected_date
                        ? formatDateID(`${payload.doc.expected_date}T00:00:00+07:00`)
                        : '-'}
                    </strong>
                  </p>
                </div>
              </>
            )}

            {payload.kind === 'grn' && (
              <>
                <div className="space-y-1">
                  <p className="text-slate-500">Supplier Pengirim:</p>
                  <p className="text-sm font-bold text-slate-900">{payload.doc.supplier_name}</p>
                  <p className="text-slate-600">Gudang Penerima: {payload.doc.warehouse_name}</p>
                </div>
                <div className="space-y-1 sm:text-right print:text-right">
                  <p className="text-slate-600">
                    Ref. PO: <strong className="font-mono">{payload.doc.po_number || '-'}</strong>
                  </p>
                  <p className="text-slate-600">
                    No. Surat Jalan: <strong>{payload.doc.delivery_note_no || '-'}</strong>
                  </p>
                  <p className="text-slate-600">
                    No. Invoice Supplier: <strong>{payload.doc.supplier_invoice_no || '-'}</strong>
                  </p>
                </div>
              </>
            )}

            {payload.kind === 'dist' && (
              <>
                <div className="space-y-1">
                  <p className="text-slate-500">Asal Gudang / Unit:</p>
                  <p className="text-sm font-bold text-slate-900">{payload.doc.from_location}</p>
                  <p className="text-slate-600">
                    Ref. GRN/PR:{' '}
                    <span className="font-mono">
                      {[payload.doc.grn_reference, payload.doc.pr_reference]
                        .filter(Boolean)
                        .join(' · ') || '-'}
                    </span>
                  </p>
                </div>
                <div className="space-y-1 sm:text-right print:text-right">
                  <p className="text-slate-500">Tujuan Gudang / Unit:</p>
                  <p className="text-sm font-bold text-slate-900">{payload.doc.to_location}</p>
                  <p className="text-slate-600">
                    Status Verifikasi:{' '}
                    <strong className="uppercase">{payload.doc.status}</strong>
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Items Table */}
          <table className="w-full text-left border-collapse text-xs border border-slate-300">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 font-bold text-slate-800">
                <th className="px-3 py-2 border-r border-slate-300 w-10 text-center">No</th>
                <th className="px-3 py-2 border-r border-slate-300">Nama Barang / Bahan Baku</th>
                <th className="px-3 py-2 border-r border-slate-300 w-24 text-right">
                  {payload.kind === 'pr'
                    ? 'Qty Diminta'
                    : payload.kind === 'dist'
                      ? 'Jml Dipesan'
                      : 'Qty Pesan'}
                </th>
                {showActualQtyCol && (
                  <th className="px-3 py-2 border-r border-slate-300 w-28 text-right">
                    {payload.kind === 'dist' ? 'Jml Didistribusi' : 'Qty Diterima'}
                  </th>
                )}
                <th className="px-3 py-2 border-r border-slate-300 w-20 text-center">Satuan</th>
                <th className="px-3 py-2 border-r border-slate-300 w-32 text-right">
                  {payload.kind === 'pr' ? 'Est. Harga' : 'Harga Satuan'}
                </th>
                <th className="px-3 py-2 w-32 text-right">Nominal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {payload.doc.items.map((item, idx) => {
                const ordered = Number(item.qty_ordered ?? item.qty_requested ?? 0);
                const actual =
                  payload.kind === 'dist'
                    ? Number(item.qty_distributed ?? item.qty_requested ?? 0)
                    : payload.kind === 'grn'
                      ? Number(item.qty_received ?? ordered)
                      : payload.kind === 'pr'
                        ? Number(item.qty_requested ?? 0)
                        : ordered;
                return (
                  <tr key={item.id} className="break-inside-avoid">
                    <td className="px-3 py-2 border-r border-slate-200 text-center">{idx + 1}</td>
                    <td className="px-3 py-2 border-r border-slate-200 font-medium text-slate-800">
                      {item.name}
                    </td>
                    <td className="px-3 py-2 border-r border-slate-200 text-right tabular-nums">
                      {payload.kind === 'pr' ? actual : ordered}
                    </td>
                    {showActualQtyCol && (
                      <td className="px-3 py-2 border-r border-slate-200 text-right font-bold tabular-nums">
                        {actual}
                      </td>
                    )}
                    <td className="px-3 py-2 border-r border-slate-200 text-center">{item.unit}</td>
                    <td className="px-3 py-2 border-r border-slate-200 text-right tabular-nums">
                      {formatRupiah(item.unit_price)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {formatRupiah(actual * Number(item.unit_price || 0))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              {payload.kind === 'po' && Number(payload.doc.tax_amount || 0) > 0 && (
                <tr className="border-t border-slate-300 bg-slate-50/70">
                  <td colSpan={5} className="px-3 py-2 text-right text-slate-600 font-semibold">
                    Subtotal {formatRupiah(payload.doc.subtotal)} + PPN ({payload.doc.tax_rate}%)
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {formatRupiah(payload.doc.tax_amount)}
                  </td>
                </tr>
              )}
              <tr className="border-t-2 border-slate-800 bg-slate-50 font-bold">
                <td
                  colSpan={showActualQtyCol ? 6 : 5}
                  className="px-3 py-2.5 text-right uppercase"
                >
                  {payload.kind === 'pr' ? 'Total Estimasi PR' : 'Total Nilai Dokumen'}
                </td>
                <td className="px-3 py-2.5 text-right text-sm tabular-nums">
                  {formatRupiah(totalAmount)}
                </td>
              </tr>
            </tfoot>
          </table>

          {payload.doc.notes && (
            <p className="text-xs text-slate-600">
              <strong>Catatan:</strong> {payload.doc.notes}
            </p>
          )}

          {/* Signatures */}
          <div className="pt-6 grid grid-cols-2 gap-8 text-center text-xs break-inside-avoid">
            <div>
              <p className="text-slate-600 mb-14">
                {payload.kind === 'pr'
                  ? 'Diajukan Oleh,'
                  : payload.kind === 'dist'
                    ? 'Pengirim / Gudang Asal,'
                    : 'Dibuat Oleh,'}
              </p>
              <p className="border-t border-slate-400 pt-1 font-semibold max-w-[220px] mx-auto">
                {formatStaffName(
                  payload.kind === 'pr'
                    ? payload.doc.created_by_email
                    : payload.kind === 'po'
                      ? payload.doc.created_by_email
                      : payload.kind === 'grn'
                        ? payload.doc.received_by_email
                        : payload.doc.sent_by_email,
                  'Petugas'
                )}
              </p>
            </div>
            <div>
              <p className="text-slate-600 mb-14">
                {payload.kind === 'pr'
                  ? 'Disetujui Oleh (Owner / Pengadaan),'
                  : payload.kind === 'po'
                    ? 'Disetujui / Supplier,'
                    : payload.kind === 'grn'
                      ? 'Verifikasi Gudang / Keuangan,'
                      : 'Verifikasi Penerima Unit,'}
              </p>
              <p className="border-t border-slate-400 pt-1 font-semibold max-w-[220px] mx-auto">
                {payload.kind === 'pr' && payload.doc.approved_by
                  ? formatStaffName(payload.doc.approved_by, 'Owner')
                  : payload.kind === 'dist' && payload.doc.verified_by_email
                    ? formatStaffName(payload.doc.verified_by_email, 'Petugas')
                    : '_______________________'}
              </p>
            </div>
          </div>

          <PrintDocumentFooter store={store} />
        </div>
      </div>
    </div>
  );
}
