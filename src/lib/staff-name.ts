import { normalizeRole, ROLE_META } from '@/lib/rbac';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_HEX_ID_REGEX = /^(?:petugas\s+id\s*:\s*)?[0-9a-f]{8}(?:\.{3})?$/i;

function toTitleCaseWords(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length <= 1) return word.toUpperCase();
      // Pertahankan akronim singkat huruf besar (misal "PT", "CV", "SPV")
      if (word === word.toUpperCase() && word.length <= 4) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Mengubah identitas mentah petugas (nama tampil, alamat email, atau ID)
 * menjadi nama petugas yang terbaca rapi di UI/struk/dokumen cetak.
 * - Tidak pernah mengembalikan alamat email mentah (mengandung '@').
 * - Tidak pernah mengembalikan UUID / potongan kode ID mentah.
 * - Selalu menyediakan fallback aman bila nama belum tersedia.
 */
export function formatStaffName(
  rawValue: string | null | undefined,
  fallback = 'Petugas'
): string {
  const clean = (rawValue ?? '').trim();
  if (!clean) return fallback;

  if (UUID_REGEX.test(clean) || SHORT_HEX_ID_REGEX.test(clean)) {
    return fallback;
  }

  // Jika nilai berupa alamat email, ambil bagian lokal sebelum '@' lalu rapikan jadi nama terbaca
  if (clean.includes('@')) {
    const localPart = clean.split('@')[0] ?? '';
    const words = localPart
      .replace(/[._+\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!words || /^\d+$/.test(words.replace(/\s+/g, ''))) {
      return fallback;
    }

    return toTitleCaseWords(words);
  }

  return clean;
}

/**
 * Menentukan nama tampil petugas terbaik dari data anggota toko (`store_members`)
 * dengan urutan prioritas: display_name -> format dari email -> label peran -> fallback.
 */
export function resolveMemberDisplayName(
  member?: {
    display_name?: string | null;
    email?: string | null;
    role?: string | null;
  } | null,
  fallback = 'Petugas'
): string {
  if (!member) return fallback;

  const roleFallback = member.role
    ? ROLE_META[normalizeRole(member.role)].label
    : fallback;

  const fromDisplayName = formatStaffName(member.display_name, '');
  if (fromDisplayName) return fromDisplayName;

  const fromEmail = formatStaffName(member.email, '');
  if (fromEmail) return fromEmail;

  return roleFallback || fallback;
}
