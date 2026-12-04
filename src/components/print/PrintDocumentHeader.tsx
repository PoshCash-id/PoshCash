import type { ReactNode } from 'react';
import type { Store } from '@/types/database';

interface PrintDocumentHeaderProps {
  title: string;
  store: Store;
  children?: ReactNode;
}

/**
 * Kop surat standar untuk seluruh dokumen cetak A4/Letter & PDF
 * (Laporan Laba Rugi, Kartu Stok, Pembelian Supplier, dan Bukti Produksi).
 * Selalu menarik identitas merchant terbaru dari tabel `stores`.
 */
export function PrintDocumentHeader({
  title,
  store,
  children,
}: PrintDocumentHeaderProps) {
  return (
    <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-600">
            {title}
          </p>
          <h1 className="text-xl font-bold text-slate-900 mt-0.5">{store.name}</h1>
          {store.tagline && (
            <p className="text-xs font-medium text-slate-700">{store.tagline}</p>
          )}
          {store.address && (
            <p className="text-xs text-slate-700 mt-0.5">{store.address}</p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-700 mt-0.5">
            {store.phone && <span>Telp/WA: {store.phone}</span>}
            {store.tax_id && <span>{store.tax_id}</span>}
          </div>
        </div>
      </div>

      {children && (
        <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-800 space-y-0.5">
          {children}
        </div>
      )}
    </div>
  );
}
