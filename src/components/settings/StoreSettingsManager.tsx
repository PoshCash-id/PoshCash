'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Store as StoreIcon,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Receipt,
  FileText,
  RotateCcw,
  Crown,
  MessageCircle,
  Copy,
  Check,
  Calculator,
  Percent,
  Sparkles,
  Briefcase,
  SlidersHorizontal,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import {
  COMMERCIAL_PLANS,
  buildWhatsAppActivationUrl,
  getPlanDisplayName,
  type StoreAccessInfo,
} from '@/lib/subscription';
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPE_VALUES,
  getBusinessProfile,
  normalizeBusinessType,
  type BusinessType,
} from '@/lib/business-profile';
import type { Store, StoreBillingSummary } from '@/types/database';
import { BusinessCustomizationModal } from './BusinessCustomizationModal';

interface StoreSettingsManagerProps {
  initialStore: Store;
  ownerEmail: string;
  ownerDisplayName: string;
  access: StoreAccessInfo;
  billingSummary: StoreBillingSummary;
}

type PreviewMode = 'receipt' | 'document';

export function StoreSettingsManager({
  initialStore,
  ownerEmail,
  ownerDisplayName,
  access,
  billingSummary,
}: StoreSettingsManagerProps) {
  const safeOwnerName = formatStaffName(ownerDisplayName || ownerEmail, 'Owner');
  const router = useRouter();

  const [savedStore, setSavedStore] = useState<Store>(initialStore);
  const [businessType, setBusinessType] = useState<BusinessType>(
    normalizeBusinessType(initialStore.business_type)
  );
  const [name, setName] = useState(initialStore.name ?? '');
  const [tagline, setTagline] = useState(initialStore.tagline ?? '');
  const [address, setAddress] = useState(initialStore.address ?? '');
  const [phone, setPhone] = useState(initialStore.phone ?? '');
  const [taxId, setTaxId] = useState(initialStore.tax_id ?? '');
  const [receiptFooter, setReceiptFooter] = useState(
    initialStore.receipt_footer ?? 'Terima kasih atas kunjungan Anda!'
  );
  const [defaultTaxRate, setDefaultTaxRate] = useState(
    String(Number(initialStore.default_tax_rate ?? 0))
  );
  const [taxInclusive, setTaxInclusive] = useState(Boolean(initialStore.tax_inclusive ?? false));
  const [serviceChargeRate, setServiceChargeRate] = useState(
    String(Number(initialStore.service_charge_rate ?? 0))
  );
  const [chargeFeeToCustomer, setChargeFeeToCustomer] = useState(
    Boolean(initialStore.charge_fee_to_customer ?? false)
  );
  const [copiedStoreId, setCopiedStoreId] = useState(false);
  const [showPlanOptions, setShowPlanOptions] = useState(access.effectiveStatus === 'trial');
  const [showCustomizationModal, setShowCustomizationModal] = useState(false);

  const selectedProfile = getBusinessProfile(businessType);

  const isPerTxPlan = access.planType === 'per_tx';
  const perTxFee = access.perTxFee;

  const [previewMode, setPreviewMode] = useState<PreviewMode>('receipt');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const hasChanges =
    businessType !== normalizeBusinessType(savedStore.business_type) ||
    name.trim() !== (savedStore.name ?? '').trim() ||
    tagline.trim() !== (savedStore.tagline ?? '').trim() ||
    address.trim() !== (savedStore.address ?? '').trim() ||
    phone.trim() !== (savedStore.phone ?? '').trim() ||
    taxId.trim() !== (savedStore.tax_id ?? '').trim() ||
    receiptFooter.trim() !==
      (savedStore.receipt_footer ?? 'Terima kasih atas kunjungan Anda!').trim() ||
    Number(defaultTaxRate || 0) !== Number(savedStore.default_tax_rate ?? 0) ||
    taxInclusive !== Boolean(savedStore.tax_inclusive ?? false) ||
    Number(serviceChargeRate || 0) !== Number(savedStore.service_charge_rate ?? 0) ||
    chargeFeeToCustomer !== Boolean(savedStore.charge_fee_to_customer ?? false);

  function handleReset() {
    setBusinessType(normalizeBusinessType(savedStore.business_type));
    setName(savedStore.name ?? '');
    setTagline(savedStore.tagline ?? '');
    setAddress(savedStore.address ?? '');
    setPhone(savedStore.phone ?? '');
    setTaxId(savedStore.tax_id ?? '');
    setReceiptFooter(savedStore.receipt_footer ?? 'Terima kasih atas kunjungan Anda!');
    setDefaultTaxRate(String(Number(savedStore.default_tax_rate ?? 0)));
    setTaxInclusive(Boolean(savedStore.tax_inclusive ?? false));
    setServiceChargeRate(String(Number(savedStore.service_charge_rate ?? 0)));
    setChargeFeeToCustomer(Boolean(savedStore.charge_fee_to_customer ?? false));
    setFeedback(null);
  }

  async function handleCopyStoreId() {
    try {
      await navigator.clipboard.writeText(savedStore.id);
      setCopiedStoreId(true);
      setTimeout(() => setCopiedStoreId(false), 2000);
    } catch {
      // Abaikan bila clipboard dibatasi browser
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!name.trim()) {
      setFeedback({ type: 'error', text: 'Nama toko wajib diisi.' });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/store/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: savedStore.id,
          business_type: businessType,
          name: name.trim(),
          tagline: tagline.trim() || null,
          address: address.trim() || null,
          phone: phone.trim() || null,
          tax_id: taxId.trim() || null,
          receipt_footer: receiptFooter.trim() || 'Terima kasih atas kunjungan Anda!',
          default_tax_rate: Math.max(0, Math.min(100, Number(defaultTaxRate) || 0)),
          tax_inclusive: taxInclusive,
          service_charge_rate: Math.max(0, Math.min(100, Number(serviceChargeRate) || 0)),
          ...(isPerTxPlan ? { charge_fee_to_customer: chargeFeeToCustomer } : {}),
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        store?: Store;
        businessTypeStorageMode?: 'supabase' | 'cookie_fallback';
        warning?: string;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.store) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal menyimpan pengaturan toko.',
        });
        return;
      }

      setSavedStore(json.store);
      setBusinessType(normalizeBusinessType(json.store.business_type));
      setName(json.store.name ?? '');
      setTagline(json.store.tagline ?? '');
      setAddress(json.store.address ?? '');
      setPhone(json.store.phone ?? '');
      setTaxId(json.store.tax_id ?? '');
      setReceiptFooter(json.store.receipt_footer ?? 'Terima kasih atas kunjungan Anda!');
      setDefaultTaxRate(String(Number(json.store.default_tax_rate ?? 0)));
      setTaxInclusive(Boolean(json.store.tax_inclusive ?? false));
      setServiceChargeRate(String(Number(json.store.service_charge_rate ?? 0)));
      setChargeFeeToCustomer(Boolean(json.store.charge_fee_to_customer ?? false));

      const fallbackNotice =
        json.businessTypeStorageMode === 'cookie_fallback'
          ? 'Profil utama tersimpan, namun bidang usaha masih memakai cookie browser karena kolom stores.business_type belum aktif di database. Jalankan migrasi 020_business_profile_and_customization_requests.sql di Supabase SQL Editor.'
          : null;

      setFeedback({
        type: 'success',
        text:
          json.warning ||
          fallbackNotice ||
          'Identitas merchant & profil bidang usaha berhasil disimpan ke database. Sidebar dan seluruh cetakan telah diperbarui.',
      });

      // Segarkan Server Components (termasuk nama toko di DashboardShell sidebar/header) tanpa relogin
      router.refresh();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Terjadi gangguan jaringan saat menyimpan pengaturan toko.',
      });
    } finally {
      setSaving(false);
    }
  }

  const previewName = name.trim() || 'Nama Toko Anda';
  const previewTagline = tagline.trim();
  const previewAddress = address.trim();
  const previewPhone = phone.trim();
  const previewTaxId = taxId.trim();
  const previewFooter = receiptFooter.trim() || 'Terima kasih atas kunjungan Anda!';

  // Kalkulasi pratinjau pajak, service charge & biaya layanan aplikasi sesuai alur POS
  const previewSubtotal = 36000;
  const parsedServiceRate = Math.max(0, Math.min(100, Number(serviceChargeRate) || 0));
  const parsedTaxRate = Math.max(0, Math.min(100, Number(defaultTaxRate) || 0));
  const previewServiceAmount = Math.round(previewSubtotal * (parsedServiceRate / 100));
  const previewBaseBeforeTax = previewSubtotal + previewServiceAmount;
  const previewTaxAmount = taxInclusive
    ? parsedTaxRate > 0
      ? Math.round(previewBaseBeforeTax - previewBaseBeforeTax / (1 + parsedTaxRate / 100))
      : 0
    : Math.round(previewBaseBeforeTax * (parsedTaxRate / 100));
  const previewAppFee = isPerTxPlan && chargeFeeToCustomer && perTxFee > 0 ? perTxFee : 0;
  const previewSampleTotal =
    (taxInclusive ? previewBaseBeforeTax : previewBaseBeforeTax + previewTaxAmount) +
    previewAppFee;

  const planLabel = getPlanDisplayName(access.planType, access.perTxFee);
  const isTrial = access.effectiveStatus === 'trial';
  const expiryText =
    access.expiresAt
      ? `${formatDateID(access.expiresAt.slice(0, 10))}${
          access.remainingDays !== null ? ` (tersisa ${access.remainingDays} hari)` : ''
        }`
      : 'Aktif Berkelanjutan';
  const whatsappUrl = buildWhatsAppActivationUrl({
    storeName: savedStore.name,
    storeId: savedStore.id,
    userEmail: ownerEmail,
    selectedPlanLabel: `Upgrade / Perpanjangan (${planLabel})`,
  });

  const inputBaseClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors';

  return (
    <div className="space-y-6 animate-posh-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Pengaturan Toko &amp; Standar Cetakan
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Atur identitas usaha, pajak, standar struk thermal 80mm, kop laporan A4, serta status
            langganan PoshCash.
          </p>
        </div>
        {hasChanges && (
          <span className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Ada perubahan belum disimpan
          </span>
        )}
      </div>

      {/* Ringkasan Paket & Langganan PoshCash */}
      <section
        id="paket-langganan"
        className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isTrial ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">Paket &amp; Langganan</h2>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    isTrial
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {isTrial ? 'Masa Trial 14 Hari' : 'Aktif'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="font-semibold text-slate-700">{planLabel}</span> &bull; Masa
                berlaku: <span className="font-semibold text-slate-800">{expiryText}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPlanOptions((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              {showPlanOptions ? 'Sembunyikan Pilihan Paket' : 'Lihat Pilihan Paket'}
            </button>
            <button
              type="button"
              onClick={handleCopyStoreId}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              title={`ID Toko: ${savedStore.id}`}
            >
              {copiedStoreId ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-500" />
              )}
              {copiedStoreId ? 'ID Disalin' : 'Salin ID Toko'}
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 shadow-2xs"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Aktivasi / Upgrade via WA
            </a>
          </div>
        </div>

        {/* Pilihan Paket Komersial (dapat dibuka/tutup dengan rapi) */}
        {showPlanOptions && (
          <div className="p-5 bg-slate-50/50 border-b border-slate-100 space-y-3 animate-posh-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">
                Pilihan Skema Langganan PoshCash
              </p>
              <p className="text-[11px] text-slate-500">
                Klik tombol WhatsApp pada paket pilihan untuk aktivasi langsung bersama admin.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {COMMERCIAL_PLANS.map((plan) => {
                const isCurrent = access.planType === plan.id;
                const planWaUrl = buildWhatsAppActivationUrl({
                  storeName: savedStore.name,
                  storeId: savedStore.id,
                  userEmail: ownerEmail,
                  selectedPlanLabel: `${plan.title} (${plan.priceLabel})`,
                });
                return (
                  <div
                    key={plan.id}
                    className={`rounded-xl border p-4 bg-white flex flex-col justify-between gap-3 ${
                      isCurrent
                        ? 'border-emerald-300 ring-1 ring-emerald-500/15'
                        : 'border-slate-200/90'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900">{plan.title}</p>
                        {isCurrent ? (
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Paket Saat Ini
                          </span>
                        ) : plan.badge ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {plan.badge}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs font-bold text-emerald-700">{plan.priceLabel}</p>
                      <p className="text-[11px] text-slate-500 leading-relaxed">{plan.subtitle}</p>
                    </div>
                    <a
                      href={planWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Pilih via WhatsApp
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Ringkasan Khusus Paket Per Transaksi (per_tx) */}
        {isPerTxPlan && (
          <div className="p-5 bg-emerald-50/35 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-900">
                <Calculator className="h-4 w-4 text-emerald-600 shrink-0" />
                <p className="text-xs font-bold">
                  Tarif Paket Per Transaksi: {formatRupiah(perTxFee)} / transaksi sukses
                </p>
              </div>
              <span className="text-[11px] font-medium text-slate-600">
                Periode rekap: {formatDateID(billingSummary.period_from)} s/d{' '}
                {formatDateID(billingSummary.period_to)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-white border border-slate-200/90 px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  Transaksi Sukses Periode Ini
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                  {formatNumber(billingSummary.completed_tx_count)}{' '}
                  <span className="text-xs font-medium text-slate-500">transaksi</span>
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200/90 px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">
                  Estimasi Tagihan ({formatNumber(billingSummary.completed_tx_count)} &times;{' '}
                  {formatRupiah(perTxFee)})
                </p>
                <p className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
                  {formatRupiah(billingSummary.estimated_bill_amount)}
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200/90 px-4 py-3">
                <p className="text-[11px] font-medium text-slate-500">Pembebanan Biaya Saat Ini</p>
                <p className="mt-1 text-xs font-bold text-slate-900">
                  {savedStore.charge_fee_to_customer
                    ? 'Ditambahkan ke struk pembeli'
                    : 'Ditanggung pemilik usaha'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  Struk pembeli: {formatRupiah(billingSummary.customer_charged_fee_total)} &bull;
                  Usaha: {formatRupiah(billingSummary.merchant_absorbed_fee_total)}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Feedback */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm animate-posh-in ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form Pengaturan Terstruktur */}
        <form onSubmit={handleSubmit} className="lg:col-span-7 space-y-5">
          {/* Kartu 1: Preset Bidang Usaha */}
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Briefcase className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">1. Preset Bidang Usaha</h2>
                  <p className="text-xs text-slate-500">
                    Sesuaikan visibilitas fitur (seperti Resep/BOM &amp; Order Online) dan istilah
                    menu secara otomatis.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomizationModal(true)}
                className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100/80 transition-colors shrink-0"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Request Penyesuaian
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {BUSINESS_TYPE_VALUES.map((typeId) => {
                  const prof = BUSINESS_PROFILES[typeId];
                  const active = businessType === typeId;
                  return (
                    <button
                      key={typeId}
                      type="button"
                      onClick={() => setBusinessType(typeId)}
                      className={`text-left rounded-xl border p-3.5 transition-all ${
                        active
                          ? 'border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/15'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">{prof.label}</span>
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-full border ${
                            active
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {active && <Check className="h-2.5 w-2.5" />}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                        {prof.description}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            prof.showRecipesAndMaterials
                              ? 'bg-emerald-100/80 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {prof.showRecipesAndMaterials
                            ? typeId === 'manufacturing'
                              ? 'Material & BOM Aktif'
                              : 'Resep & Bahan Aktif'
                            : 'Tanpa Menu Resep'}
                        </span>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {prof.terms.catalogNav}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="text-slate-600">
                  <strong className="text-slate-800">Aktif dipilih ({selectedProfile.label}):</strong>{' '}
                  {selectedProfile.highlights.join(' • ')}
                </div>
                <button
                  type="button"
                  onClick={() => setShowCustomizationModal(true)}
                  className="shrink-0 font-semibold text-emerald-700 hover:underline text-left sm:text-right"
                >
                  Butuh alur / laporan khusus?
                </button>
              </div>
            </div>
          </div>

          {/* Kartu 2: Identitas Merchant */}
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <StoreIcon className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">2. Identitas &amp; Profil Usaha</h2>
                <p className="text-xs text-slate-500">
                  Tampil di sidebar aplikasi, kop struk thermal, dan seluruh dokumen cetak A4.
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="store-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Nama Toko / Usaha <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="store-name"
                    type="text"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={selectedProfile.storeNamePlaceholder}
                    className={`${inputBaseClass} font-medium`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="store-tagline"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tagline / Jenis Usaha{' '}
                    <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    id="store-tagline"
                    type="text"
                    maxLength={120}
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder={selectedProfile.taglinePlaceholder}
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="store-address"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Alamat Toko <span className="font-normal text-slate-400">(opsional)</span>
                </label>
                <textarea
                  id="store-address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Contoh: Jl. Merdeka No. 12, Kel. Sukamaju, Bandung"
                  className={inputBaseClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="store-phone"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    No. Telepon / WhatsApp{' '}
                    <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    id="store-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Contoh: 0812-3456-7890"
                    className={inputBaseClass}
                  />
                </div>

                <div>
                  <label
                    htmlFor="store-tax-id"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    NPWP / NIB / ID Usaha{' '}
                    <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    id="store-tax-id"
                    type="text"
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder="Contoh: NIB 1234567890123"
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="store-footer"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Catatan Kaki Struk &amp; Dokumen
                </label>
                <textarea
                  id="store-footer"
                  rows={2}
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  placeholder="Terima kasih atas kunjungan Anda! Barang yang sudah dibeli tidak dapat ditukar."
                  className={inputBaseClass}
                />
              </div>
            </div>
          </div>

          {/* Kartu 2: Pajak, Service Charge & Biaya Layanan */}
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                <Percent className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  3. Pajak (PB1 / PPN) &amp; Service Charge
                </h2>
                <p className="text-xs text-slate-500">
                  Otomatis diterapkan pada perhitungan kasir (/pos) dan rincian struk transaksi.
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="store-tax-rate"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tarif Pajak (%)
                  </label>
                  <input
                    id="store-tax-rate"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={defaultTaxRate}
                    onChange={(e) => setDefaultTaxRate(e.target.value)}
                    placeholder="0"
                    className={`${inputBaseClass} tabular-nums font-semibold`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="store-service-rate"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Service Charge (%)
                  </label>
                  <input
                    id="store-service-rate"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={serviceChargeRate}
                    onChange={(e) => setServiceChargeRate(e.target.value)}
                    placeholder="0"
                    className={`${inputBaseClass} tabular-nums font-semibold`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTaxInclusive(false)}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                    !taxInclusive
                      ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500/15'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <p className="font-bold">Pajak Eksklusif</p>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Pajak ditambahkan di atas harga menu saat checkout.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setTaxInclusive(true)}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                    taxInclusive
                      ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500/15'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <p className="font-bold">Pajak Inklusif</p>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Harga menu di katalog sudah termasuk pajak.
                  </p>
                </button>
              </div>

              {/* Opsi Pembebanan Biaya Layanan Aplikasi (Khusus Paket Per Transaksi) */}
              {isPerTxPlan && (
                <div className="pt-4 border-t border-slate-100 space-y-2.5">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Biaya Layanan Aplikasi ({formatRupiah(perTxFee)} / Transaksi)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pilih apakah biaya layanan per transaksi ditambahkan ke struk pembeli atau
                      ditanggung pemilik usaha pada rekap tagihan bulanan.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setChargeFeeToCustomer(false)}
                      className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                        !chargeFeeToCustomer
                          ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500/15'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-bold">Ditanggung Pemilik Usaha</p>
                      <p className="text-[11px] opacity-80 mt-0.5">
                        Tidak muncul di struk pembeli; direkap di tagihan bulanan.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setChargeFeeToCustomer(true)}
                      className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                        chargeFeeToCustomer
                          ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500/15'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-bold">Tambahkan ke Struk Pembeli</p>
                      <p className="text-[11px] opacity-80 mt-0.5">
                        Otomatis tambah &ldquo;Biaya Layanan Aplikasi&rdquo;{' '}
                        {formatRupiah(perTxFee)} di kasir &amp; struk.
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
              <button
                type="button"
                onClick={handleReset}
                disabled={!hasChanges || saving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Batal Perubahan
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan Toko'}
              </button>
            </div>
          </div>
        </form>

        {/* Sticky Live Preview Panel */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pratinjau Cetakan
              </span>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewMode('receipt')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    previewMode === 'receipt'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Receipt className="h-3.5 w-3.5" />
                  Struk 80mm
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('document')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    previewMode === 'document'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Dokumen A4
                </button>
              </div>
            </div>

            <div className="p-5 bg-slate-100/60">
              {previewMode === 'receipt' ? (
                /* Simulasi Struk Thermal 80mm */
                <div className="mx-auto max-w-[300px] rounded-xl bg-white border border-slate-200 shadow-xs p-5 text-slate-900 space-y-3">
                  <div className="text-center border-b border-dashed border-slate-300 pb-3">
                    <p className="text-base font-bold tracking-tight leading-snug">
                      {previewName}
                    </p>
                    {previewTagline && (
                      <p className="text-[11px] font-medium text-slate-600 mt-0.5">
                        {previewTagline}
                      </p>
                    )}
                    {previewAddress && (
                      <p className="text-[11px] text-slate-600 mt-1">{previewAddress}</p>
                    )}
                    {previewPhone && (
                      <p className="text-[11px] text-slate-600">Telp/WA: {previewPhone}</p>
                    )}
                    {previewTaxId && (
                      <p className="text-[10px] text-slate-500 mt-0.5">{previewTaxId}</p>
                    )}
                  </div>

                  <div className="space-y-1 text-[11px] text-slate-600 border-b border-dashed border-slate-300 pb-2.5">
                    <div className="flex justify-between">
                      <span>No. Struk</span>
                      <span className="font-mono font-semibold text-slate-900">
                        INV-2026-0001
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Kasir</span>
                      <span className="font-semibold text-slate-800 truncate max-w-[150px]">
                        {safeOwnerName}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[11px] border-b border-dashed border-slate-300 pb-2.5">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {selectedProfile.terms.receiptSampleItem1}
                      </p>
                      <div className="flex justify-between text-slate-600 tabular-nums">
                        <span>2 x Rp 18.000</span>
                        <span className="font-semibold text-slate-900">Rp 36.000</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-[11px] text-slate-600 tabular-nums">
                    {parsedServiceRate > 0 && (
                      <div className="flex justify-between">
                        <span>Service Charge ({parsedServiceRate}%)</span>
                        <span>{formatRupiah(previewServiceAmount)}</span>
                      </div>
                    )}
                    {parsedTaxRate > 0 && (
                      <div className="flex justify-between">
                        <span>
                          Pajak ({parsedTaxRate}%{taxInclusive ? ' - Inklusif' : ''})
                        </span>
                        <span>{formatRupiah(previewTaxAmount)}</span>
                      </div>
                    )}
                    {previewAppFee > 0 && (
                      <div className="flex justify-between">
                        <span>Biaya Layanan Aplikasi</span>
                        <span>{formatRupiah(previewAppFee)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-xs font-bold text-slate-900 pt-1">
                      <span>Total Belanja</span>
                      <span>{formatRupiah(previewSampleTotal)}</span>
                    </div>
                  </div>

                  <p className="text-center text-[11px] text-slate-500 pt-2.5 border-t border-dashed border-slate-300 whitespace-pre-line">
                    {previewFooter}
                  </p>
                </div>
              ) : (
                /* Simulasi Kop Surat Dokumen A4 (Laporan / Kartu Stok / Bukti Produksi) */
                <div className="rounded-xl bg-white border border-slate-200 shadow-xs p-5 text-slate-900 space-y-4">
                  <div className="border-b-2 border-slate-900 pb-3">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      BUKTI PRODUKSI / LAPORAN OPERASIONAL
                    </p>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{previewName}</h3>
                    {previewTagline && (
                      <p className="text-xs text-slate-600">{previewTagline}</p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                      {previewAddress && <span>{previewAddress}</span>}
                      {previewPhone && <span>Telp/WA: {previewPhone}</span>}
                      {previewTaxId && <span>{previewTaxId}</span>}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 p-3 text-[11px] text-slate-600 space-y-1">
                    <div className="flex justify-between tabular-nums">
                      <span>Contoh {selectedProfile.terms.itemSingular}</span>
                      <span className="font-semibold text-slate-900">
                        {businessType === 'fnb' ? '20 porsi' : '20 pcs'}
                      </span>
                    </div>
                    <div className="flex justify-between tabular-nums">
                      <span>Penanggung Jawab</span>
                      <span className="font-medium text-slate-800 truncate max-w-[160px]">
                        {safeOwnerName}
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-dashed border-slate-300 pt-2.5 flex items-center justify-between text-[10px] text-slate-500">
                    <span className="truncate pr-2">{previewFooter}</span>
                    <span className="shrink-0">Format A4 / PDF</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* Modal Request Penyesuaian Bidang Usaha */}
      <BusinessCustomizationModal
        open={showCustomizationModal}
        storeId={savedStore.id}
        storeName={savedStore.name}
        userEmail={ownerEmail}
        currentBusinessType={businessType}
        onClose={() => setShowCustomizationModal(false)}
      />
    </div>
  );
}
