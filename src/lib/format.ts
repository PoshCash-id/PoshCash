const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});

/** Format nominal ke Rupiah (contoh: Rp 18.000) */
export function formatRupiah(amount: number | string | null | undefined): string {
  const numeric = typeof amount === 'string' ? Number(amount) : (amount ?? 0);
  if (Number.isNaN(numeric)) return rupiahFormatter.format(0);
  return rupiahFormatter.format(Math.round(numeric));
}

/** Format angka biasa dengan pemisah ribuan Indonesia */
export function formatNumber(value: number | null | undefined): string {
  return numberFormatter.format(value ?? 0);
}

/** Format persentase (contoh: 52,3%) */
export function formatPercent(ratio: number, digits = 1): string {
  if (!Number.isFinite(ratio)) return '0%';
  return `${(ratio * 100).toFixed(digits).replace('.', ',')}%`;
}

/** Format timestamp ISO ke waktu WIB (contoh: 25 Nov 2026, 12.30 WIB) */
export function formatDateTimeWIB(isoDate: string | Date): string {
  const date = typeof isoDate === 'string' ? new Date(isoDate) : isoDate;
  return `${dateTimeFormatter.format(date)} WIB`;
}

/** Format tanggal panjang Indonesia */
export function formatDateID(isoDate: string | Date): string {
  const date = typeof isoDate === 'string' ? new Date(isoDate) : isoDate;
  return dateFormatter.format(date);
}
