import { formatDateTimeWIB } from '@/lib/format';
import type { Store } from '@/types/database';

interface PrintDocumentFooterProps {
  store: Store;
  printedBy?: string;
}

/**
 * Catatan kaki standar untuk dokumen cetak A4/Letter & PDF.
 * Menampilkan catatan kaki toko (`store.receipt_footer`) dan waktu cetak WIB.
 */
export function PrintDocumentFooter({ store, printedBy }: PrintDocumentFooterProps) {
  const nowIso = new Date().toISOString();
  return (
    <div className="hidden print:flex items-center justify-between gap-4 border-t border-dashed border-slate-400 pt-2.5 mt-6 text-[10px] text-slate-600">
      <p className="max-w-[65%] whitespace-pre-line">
        {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
      </p>
      <div className="text-right shrink-0 tabular-nums">
        <p>Dicetak: {formatDateTimeWIB(nowIso)}</p>
        {printedBy && <p>Petugas: {printedBy}</p>}
      </div>
    </div>
  );
}
