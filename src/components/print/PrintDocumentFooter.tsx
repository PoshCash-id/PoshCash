'use client';

import { useEffect, useState } from 'react';
import { formatDateTimeWIB } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import type { Store } from '@/types/database';

interface PrintDocumentFooterProps {
  store: Store;
  printedBy?: string;
}

/**
 * Catatan kaki standar untuk dokumen cetak A4/Letter & PDF.
 * Menampilkan catatan kaki toko (`store.receipt_footer`), branding PoshCash · by AlTech05,
 * dan waktu cetak WIB yang otomatis diperbarui tepat saat dialog cetak dibuka.
 */
export function PrintDocumentFooter({ store, printedBy }: PrintDocumentFooterProps) {
  const [printedAt, setPrintedAt] = useState<string>('');

  useEffect(() => {
    const refreshTime = () => setPrintedAt(formatDateTimeWIB(new Date().toISOString()));
    refreshTime();
    window.addEventListener('beforeprint', refreshTime);
    return () => window.removeEventListener('beforeprint', refreshTime);
  }, []);

  const safePrintedBy = printedBy ? formatStaffName(printedBy, 'Petugas') : '';

  return (
    <div className="hidden print:flex items-end justify-between gap-4 border-t border-dashed border-slate-400 pt-2.5 mt-6 text-[10px] text-slate-600 break-inside-avoid">
      <div className="max-w-[65%] space-y-0.5">
        <p className="whitespace-pre-line">
          {store.receipt_footer || 'Terima kasih atas kunjungan Anda!'}
        </p>
        <p className="text-[9px] text-slate-400">PoshCash &middot; by AlTech05</p>
      </div>
      <div className="text-right shrink-0 tabular-nums space-y-0.5">
        <p suppressHydrationWarning>
          Dicetak: {printedAt || formatDateTimeWIB(new Date().toISOString())}
        </p>
        {safePrintedBy && <p>Petugas: {safePrintedBy}</p>}
      </div>
    </div>
  );
}
