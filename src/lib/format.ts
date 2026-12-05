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

/** Format tanggal singkat DD/MM/YYYY ala teraMedik */
export function formatDateShortID(isoDate: string | Date | null | undefined): string {
  if (!isoDate) return '-';
  const date =
    typeof isoDate === 'string'
      ? new Date(isoDate.length === 10 ? `${isoDate}T00:00:00+07:00` : isoDate)
      : isoDate;
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

const TERBILANG_WORDS = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangChunk(n: number): string {
  if (n < 12) return TERBILANG_WORDS[n] ?? '';
  if (n < 20) return `${terbilangChunk(n - 10)} Belas`;
  if (n < 100) {
    const puluh = Math.floor(n / 10);
    const sisa = n % 10;
    return `${TERBILANG_WORDS[puluh]} Puluh${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  if (n < 200) {
    const sisa = n - 100;
    return `Seratus${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  if (n < 1000) {
    const ratus = Math.floor(n / 100);
    const sisa = n % 100;
    return `${TERBILANG_WORDS[ratus]} Ratus${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  if (n < 2000) {
    const sisa = n - 1000;
    return `Seribu${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  if (n < 1_000_000) {
    const ribu = Math.floor(n / 1000);
    const sisa = n % 1000;
    return `${terbilangChunk(ribu)} Ribu${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  if (n < 1_000_000_000) {
    const juta = Math.floor(n / 1_000_000);
    const sisa = n % 1_000_000;
    return `${terbilangChunk(juta)} Juta${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  if (n < 1_000_000_000_000) {
    const miliar = Math.floor(n / 1_000_000_000);
    const sisa = n % 1_000_000_000;
    return `${terbilangChunk(miliar)} Miliar${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
  }
  const triliun = Math.floor(n / 1_000_000_000_000);
  const sisa = n % 1_000_000_000_000;
  return `${terbilangChunk(triliun)} Triliun${sisa > 0 ? ` ${terbilangChunk(sisa)}` : ''}`;
}

/** Mengonversi nominal angka ke teks terbilang Rupiah resmi untuk Kwitansi */
export function terbilangRupiah(amount: number | string | null | undefined): string {
  const num = Math.round(Math.abs(Number(amount ?? 0) || 0));
  if (num === 0) return 'Nol Rupiah';
  const words = terbilangChunk(num).replace(/\s+/g, ' ').trim();
  const prefix = Number(amount ?? 0) < 0 ? 'Minus ' : '';
  return `${prefix}${words} Rupiah`;
}
