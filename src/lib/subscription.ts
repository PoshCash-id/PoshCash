import type { Store, StorePlanType, SubscriptionStatus } from '@/types/database';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type StoreSubscriptionFields = Partial<
  Pick<
    Store,
    | 'plan_type'
    | 'subscription_status'
    | 'trial_ends_at'
    | 'subscription_ends_at'
    | 'per_tx_fee'
    | 'charge_fee_to_customer'
  >
>;

export type StoreLockReason = 'trial_expired' | 'subscription_expired' | 'suspended' | null;

export interface StoreAccessInfo {
  /** True hanya jika paket aktif & belum lewat jatuh tempo, atau masih dalam masa trial 14 hari. */
  isValid: boolean;
  planType: StorePlanType;
  subscriptionStatus: SubscriptionStatus;
  /** Status efektif setelah membandingkan waktu sekarang terhadap trial_ends_at / subscription_ends_at. */
  effectiveStatus: SubscriptionStatus;
  trialEndsAt: string | null;
  subscriptionEndsAt: string | null;
  perTxFee: number;
  chargeFeeToCustomer: boolean;
  /** Sisa hari aktif (dibulatkan ke atas). Null jika langganan aktif tanpa tanggal berakhir. */
  remainingDays: number | null;
  /** Tanggal berakhir aktif yang berlaku saat ini (trial_ends_at atau subscription_ends_at). */
  expiresAt: string | null;
  lockReason: StoreLockReason;
}

export interface CommercialPlanOption {
  id: 'monthly' | 'yearly' | 'per_tx';
  title: string;
  badge?: string;
  priceLabel: string;
  subtitle: string;
  features: string[];
}

export const COMMERCIAL_PLANS: CommercialPlanOption[] = [
  {
    id: 'monthly',
    title: 'Paket Bulanan',
    priceLabel: 'Langganan Bulanan',
    subtitle: 'Fleksibel tanpa kontrak panjang, transaksi tanpa batas.',
    features: [
      'Transaksi POS & Open Bill tanpa batas',
      'Stok, Bahan Baku, Resep (BOM) & Pembelian',
      'Order Online + Modul Keuangan & Akuntansi',
      'Dukungan multi-peran (Owner, Kasir, Produksi)',
    ],
  },
  {
    id: 'yearly',
    title: 'Paket Tahunan',
    badge: 'Paling Hemat',
    priceLabel: 'Langganan Tahunan',
    subtitle: 'Akses penuh 12 bulan nonstop untuk operasional usaha yang stabil.',
    features: [
      'Semua fitur POS, Stok/BOM, Order Online & Akuntansi',
      'Tanpa biaya per transaksi & hemat biaya tahunan',
      'Prioritas bantuan teknis & setup awal',
      'Cocok untuk kedai, resto, bakery & toko aktif',
    ],
  },
  {
    id: 'per_tx',
    title: 'Paket Per Transaksi',
    badge: 'Bayar Sesuai Pakai',
    priceLabel: 'Rp500 / Rp1.000 per transaksi',
    subtitle: 'Tanpa biaya langganan tetap — bayar hanya saat ada transaksi sukses.',
    features: [
      'Pilihan tarif Rp500 atau Rp1.000 per transaksi sukses',
      'Opsi dibebankan ke pembeli di struk atau ditagih bulanan',
      'Rekap transaksi & estimasi tagihan otomatis di Pengaturan',
      'Cocok untuk UMKM baru berkembang atau usaha musiman',
    ],
  },
];

function parseDateMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Validasi akses toko berdasarkan status langganan dan masa trial 14 hari.
 * Aturan validitas:
 *   (subscription_status === 'active' AND (subscription_ends_at IS NULL OR now <= subscription_ends_at))
 *   ATAU
 *   (subscription_status === 'trial' AND now <= trial_ends_at)
 */
export function evaluateStoreAccess(
  store: StoreSubscriptionFields | null | undefined,
  now: Date = new Date()
): StoreAccessInfo {
  // Fallback aman bila kolom migrasi 018 belum dijalankan di database agar tidak memicu crash
  if (
    !store ||
    (store.plan_type === undefined && store.subscription_status === undefined)
  ) {
    return {
      isValid: true,
      planType: 'yearly',
      subscriptionStatus: 'active',
      effectiveStatus: 'active',
      trialEndsAt: null,
      subscriptionEndsAt: null,
      perTxFee: 0,
      chargeFeeToCustomer: false,
      remainingDays: null,
      expiresAt: null,
      lockReason: null,
    };
  }

  const planType: StorePlanType = store.plan_type ?? 'trial';
  const subscriptionStatus: SubscriptionStatus = store.subscription_status ?? 'trial';
  const trialEndsAt = store.trial_ends_at ?? null;
  const subscriptionEndsAt = store.subscription_ends_at ?? null;
  const perTxFee = Math.max(0, Math.round(Number(store.per_tx_fee ?? 0) || 0));
  const chargeFeeToCustomer = Boolean(store.charge_fee_to_customer ?? false);

  const nowMs = now.getTime();
  const trialMs = parseDateMs(trialEndsAt);
  const subEndsMs = parseDateMs(subscriptionEndsAt);

  const isActiveValid =
    subscriptionStatus === 'active' && (subEndsMs === null || nowMs <= subEndsMs);
  const isTrialValid =
    subscriptionStatus === 'trial' && trialMs !== null && nowMs <= trialMs;

  const isValid = isActiveValid || isTrialValid;

  let remainingDays: number | null = 0;
  let expiresAt: string | null = null;
  let effectiveStatus: SubscriptionStatus = subscriptionStatus;
  let lockReason: StoreLockReason = null;

  if (isTrialValid && trialMs !== null) {
    remainingDays = Math.max(1, Math.ceil((trialMs - nowMs) / MS_PER_DAY));
    expiresAt = trialEndsAt;
    effectiveStatus = 'trial';
  } else if (isActiveValid) {
    if (subEndsMs !== null) {
      remainingDays = Math.max(1, Math.ceil((subEndsMs - nowMs) / MS_PER_DAY));
      expiresAt = subscriptionEndsAt;
    } else {
      remainingDays = null;
      expiresAt = null;
    }
    effectiveStatus = 'active';
  } else {
    remainingDays = 0;
    if (subscriptionStatus === 'suspended') {
      effectiveStatus = 'suspended';
      lockReason = 'suspended';
      expiresAt = subscriptionEndsAt ?? trialEndsAt;
    } else if (subscriptionStatus === 'trial' || planType === 'trial') {
      effectiveStatus = 'expired';
      lockReason = 'trial_expired';
      expiresAt = trialEndsAt;
    } else {
      effectiveStatus = 'expired';
      lockReason = 'subscription_expired';
      expiresAt = subscriptionEndsAt;
    }
  }

  return {
    isValid,
    planType,
    subscriptionStatus,
    effectiveStatus,
    trialEndsAt,
    subscriptionEndsAt,
    perTxFee,
    chargeFeeToCustomer,
    remainingDays,
    expiresAt,
    lockReason,
  };
}

/**
 * Mengembalikan nominal "Biaya Layanan Aplikasi" yang ditambahkan ke struk pembeli
 * jika plan_type === 'per_tx' dan charge_fee_to_customer === true.
 */
export function getCustomerAppFee(store: StoreSubscriptionFields | null | undefined): number {
  if (!store) return 0;
  if (
    store.plan_type === 'per_tx' &&
    store.charge_fee_to_customer === true &&
    Number(store.per_tx_fee ?? 0) > 0
  ) {
    return Math.round(Number(store.per_tx_fee));
  }
  return 0;
}

/**
 * Helper kalkulasi tagihan bulanan untuk skema Per Transaksi (completedTxCount × perTxFee).
 */
export function calculatePerTxBilling(
  completedTxCount: number,
  perTxFee: number,
  customerChargedFeeTotal = 0
): {
  completedTxCount: number;
  perTxFee: number;
  estimatedBillAmount: number;
  customerChargedFeeTotal: number;
  merchantAbsorbedFeeTotal: number;
} {
  const safeCount = Math.max(0, Math.floor(Number(completedTxCount) || 0));
  const safeFee = Math.max(0, Math.round(Number(perTxFee) || 0));
  const safeCustomerFee = Math.max(0, Math.round(Number(customerChargedFeeTotal) || 0));
  const estimatedBillAmount = safeCount * safeFee;

  return {
    completedTxCount: safeCount,
    perTxFee: safeFee,
    estimatedBillAmount,
    customerChargedFeeTotal: safeCustomerFee,
    merchantAbsorbedFeeTotal: Math.max(0, estimatedBillAmount - safeCustomerFee),
  };
}

export function getPlanDisplayName(planType: StorePlanType, perTxFee?: number): string {
  switch (planType) {
    case 'trial':
      return 'Trial Gratis 14 Hari';
    case 'monthly':
      return 'Paket Bulanan';
    case 'yearly':
      return 'Paket Tahunan';
    case 'per_tx': {
      const fee = Math.round(Number(perTxFee ?? 0) || 0);
      return fee > 0
        ? `Paket Per Transaksi (Rp${fee.toLocaleString('id-ID')}/trx)`
        : 'Paket Per Transaksi';
    }
    default:
      return 'Paket PoshCash';
  }
}

export function getAdminWhatsAppNumber(): string {
  const raw = process.env.NEXT_PUBLIC_ADMIN_WHATSAPP || '6281234567890';
  const digits = raw.replace(/\D/g, '');
  return digits || '6281234567890';
}

export function buildWhatsAppActivationUrl(params: {
  storeName: string;
  storeId: string;
  userEmail?: string;
  selectedPlanLabel?: string;
}): string {
  const phone = getAdminWhatsAppNumber();
  const lines = [
    'Halo Admin PoshCash, saya ingin mengaktifkan / memperpanjang langganan toko:',
    '',
    `Nama Toko: ${params.storeName}`,
    `ID Toko: ${params.storeId}`,
  ];
  if (params.userEmail) {
    lines.push(`Email Akun: ${params.userEmail}`);
  }
  if (params.selectedPlanLabel) {
    lines.push(`Pilihan Paket: ${params.selectedPlanLabel}`);
  }
  lines.push('', 'Mohon informasi langkah aktivasi selanjutnya. Terima kasih.');

  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}
