'use client';

import type { ExcelSheetSpec } from './excel-export';

export async function downloadStandardExcel(params: {
  storeId: string;
  storeName: string;
  filename: string;
  sheets: ExcelSheetSpec[];
}): Promise<void> {
  const res = await fetch('/api/finance/export-sheet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      store_id: params.storeId,
      creator: params.storeName || 'PoshCash · by AlTech05',
      filename: params.filename,
      sheets: params.sheets,
    }),
  });

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || 'Gagal mengunduh file Excel (.xlsx).');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const finalName = match?.[1] ?? params.filename;

  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(downloadUrl);
}
