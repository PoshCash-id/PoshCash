import type { CanonicalStoreRole, StoreRole } from '@/types/database';
import { getBusinessProfile, type BusinessType } from '@/lib/business-profile';

export const CANONICAL_ROLES: CanonicalStoreRole[] = ['owner', 'kasir', 'produksi'];

/**
 * Menormalkan peran dari database (termasuk nilai legacy 'admin' & 'cashier')
 * menjadi salah satu dari 3 peran utama Warsita: 'owner' | 'kasir' | 'produksi'.
 */
export function normalizeRole(role: string | null | undefined): CanonicalStoreRole {
  const lower = (role ?? '').toLowerCase().trim();
  if (lower === 'owner' || lower === 'admin') return 'owner';
  if (lower === 'produksi') return 'produksi';
  return 'kasir';
}

export function isOwnerRole(role: StoreRole | string | null | undefined): boolean {
  return normalizeRole(role) === 'owner';
}

export function isKasirRole(role: StoreRole | string | null | undefined): boolean {
  return normalizeRole(role) === 'kasir';
}

export function isProduksiRole(role: StoreRole | string | null | undefined): boolean {
  return normalizeRole(role) === 'produksi';
}

/**
 * Halaman utama default saat user berhasil login atau membuka '/'.
 * Jika peran adalah 'produksi' pada profil usaha non-resep (Ritel / Umum),
 * diarahkan ke Pengadaan & Distribusi (/purchases/procurement) alih-alih /ingredients.
 */
export function getDefaultRouteForRole(
  role: StoreRole | string | null | undefined,
  businessType?: BusinessType | string | null
): string {
  const canonical = normalizeRole(role);
  if (canonical === 'owner') return '/dashboard';
  if (canonical === 'produksi') {
    if (businessType && !getBusinessProfile(businessType).showRecipesAndMaterials) {
      return '/purchases/procurement';
    }
    return '/ingredients';
  }
  return '/pos';
}

/**
 * Matriks hak akses halaman dashboard per peran.
 * - owner: akses penuh ke semua halaman
 * - kasir: fokus operasional kasir (/pos) & riwayat transaksi (/transactions)
 * - produksi: fokus bahan baku, resep/BOM, produksi barang jadi (/ingredients) & kartu stok (/products/stock-card)
 */
export function canAccessPath(
  role: StoreRole | string | null | undefined,
  pathname: string
): boolean {
  const canonical = normalizeRole(role);
  if (canonical === 'owner') return true;

  if (canonical === 'kasir') {
    return (
      pathname === '/pos' ||
      pathname.startsWith('/pos/') ||
      pathname === '/online-orders' ||
      pathname.startsWith('/online-orders/') ||
      pathname === '/transactions' ||
      pathname.startsWith('/transactions/')
    );
  }

  // produksi
  return (
    pathname === '/ingredients' ||
    pathname.startsWith('/ingredients/') ||
    pathname === '/products/stock-card' ||
    pathname.startsWith('/products/stock-card/') ||
    pathname === '/purchases/procurement' ||
    pathname.startsWith('/purchases/procurement/')
  );
}

export const ROLE_META: Record<
  CanonicalStoreRole,
  {
    label: string;
    shortDesc: string;
    badgeClass: string;
  }
> = {
  owner: {
    label: 'Owner',
    shortDesc: 'Akses penuh: pengaturan toko, tim, kasir, produksi, pembelian, & laba rugi.',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  kasir: {
    label: 'Kasir',
    shortDesc: 'Fokus operasional kasir (POS) & melihat riwayat transaksi penjualan.',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  produksi: {
    label: 'Produksi',
    shortDesc: 'Kelola bahan baku, resep/BOM, stok jadi, permintaan pembelian & distribusi.',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
};
