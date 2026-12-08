'use client';

import { useState } from 'react';
import {
  Lock,
  CheckCircle2,
  MessageCircle,
  LogOut,
  Loader2,
  Copy,
  Check,
  Store as StoreIcon,
  CalendarClock,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatDateTimeWIB } from '@/lib/format';
import { ROLE_META } from '@/lib/rbac';
import {
  COMMERCIAL_PLANS,
  buildWhatsAppActivationUrl,
  type StoreAccessInfo,
} from '@/lib/subscription';
import { formatStaffName } from '@/lib/staff-name';
import type { CanonicalStoreRole, Store } from '@/types/database';

interface SubscriptionLockedScreenProps {
  store: Store;
  userEmail: string;
  displayName?: string;
  role: CanonicalStoreRole;
  access: StoreAccessInfo;
}

export function SubscriptionLockedScreen({
  store,
  userEmail,
  displayName,
  role,
  access,
}: SubscriptionLockedScreenProps) {
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'yearly' | 'per_tx'>('yearly');
  const [perTxTier, setPerTxTier] = useState<500 | 1000>(500);
  const [copiedId, setCopiedId] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const badge = ROLE_META[role];

  const selectedPlanLabel =
    selectedPlan === 'monthly'
      ? 'Paket Bulanan'
      : selectedPlan === 'yearly'
        ? 'Paket Tahunan (Paling Hemat)'
        : `Paket Per Transaksi (Rp${perTxTier.toLocaleString('id-ID')}/transaksi)`;

  const whatsappUrl = buildWhatsAppActivationUrl({
    storeName: store.name,
    storeId: store.id,
    userEmail,
    selectedPlanLabel,
  });

  const headline =
    access.lockReason === 'suspended'
      ? 'Akses Toko Sementara Ditangguhkan'
      : 'Masa Trial / Langganan Telah Berakhir';

  const description =
    access.lockReason === 'suspended'
      ? 'Akses operasional toko Anda saat ini sedang ditangguhkan. Silakan hubungi tim admin PoshCash untuk verifikasi dan pengaktifan kembali.'
      : 'Seluruh data transaksi, produk, stok, dan laporan keuangan Anda tetap tersimpan dengan aman. Pilih paket di bawah ini dan hubungi admin via WhatsApp untuk mengaktifkan kembali akses penuh.';

  async function handleCopyStoreId() {
    try {
      await navigator.clipboard.writeText(store.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Abaikan bila clipboard dibatasi browser
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      window.location.assign('/login');
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div
      className="min-h-screen bg-[#f7faf9] flex flex-col items-center justify-center px-4 py-8 sm:py-12"
      style={{
        backgroundImage:
          'radial-gradient(circle at 12% 15%, rgba(16, 185, 129, 0.06), transparent 40%), radial-gradient(circle at 88% 85%, rgba(14, 165, 233, 0.045), transparent 40%)',
      }}
    >
      <div className="w-full max-w-4xl space-y-6 animate-posh-in">
        {/* Main Lock Card */}
        <div className="rounded-3xl bg-white border border-slate-200/90 shadow-[0_12px_36px_rgba(15,23,42,0.055)] overflow-hidden">
          {/* Calm Refined Top Header */}
          <div className="border-b border-slate-100 bg-gradient-to-b from-slate-50/90 to-white px-6 py-6 sm:px-8 sm:py-7">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 border border-red-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                      Akses Operasional Terkunci
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                      <ShieldCheck className="h-3 w-3" />
                      Data Toko Tersimpan Aman
                    </span>
                  </div>
                  <h1 className="mt-2.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                    {headline}
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-600 max-w-2xl leading-relaxed">
                    {description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="self-start inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-60 shrink-0"
              >
                {loggingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                {loggingOut ? 'Keluar...' : 'Keluar Akun'}
              </button>
            </div>
          </div>

          {/* Store Identity Strip */}
          <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-4 sm:px-8">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="flex items-center gap-2.5 rounded-xl bg-white border border-slate-200/85 px-3.5 py-2.5">
                <StoreIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">Nama Toko</p>
                  <p className="font-bold text-slate-900 truncate" title={store.name}>
                    {store.name}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-white border border-slate-200/85 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">ID Toko (untuk Aktivasi)</p>
                  <p className="font-mono font-semibold text-slate-900 truncate" title={store.id}>
                    {store.id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyStoreId}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors shrink-0 ${
                    copiedId
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {copiedId ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      Disalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Salin
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2.5 rounded-xl bg-white border border-slate-200/85 px-3.5 py-2.5">
                <CalendarClock className="h-4 w-4 text-amber-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">
                    {formatStaffName(displayName || userEmail, badge.label)} ({badge.label}) &bull; Berakhir
                  </p>
                  <p className="font-semibold text-slate-900 truncate tabular-nums">
                    {access.expiresAt
                      ? formatDateTimeWIB(access.expiresAt)
                      : formatStaffName(displayName || userEmail, badge.label)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* 3 Commercial Plans Selector */}
          <div className="p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Pilih Skema Paket PoshCash
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Pilih paket yang paling sesuai dengan ritme usaha Anda, lalu klik tombol WhatsApp di
                bawah untuk aktivasi cepat bersama admin.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {COMMERCIAL_PLANS.map((plan) => {
                const isSelected = selectedPlan === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlan(plan.id)}
                    className={`relative text-left rounded-2xl border-2 p-5 transition-all flex flex-col justify-between gap-4 ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/35 shadow-xs ring-2 ring-emerald-500/15'
                        : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/40'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">{plan.title}</span>
                        {plan.badge && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                            <Sparkles className="h-3 w-3" />
                            {plan.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                        {plan.priceLabel}
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">{plan.subtitle}</p>

                      {plan.id === 'per_tx' && (
                        <div
                          className="pt-1 flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {([500, 1000] as const).map((tier) => (
                            <span
                              key={tier}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                setSelectedPlan('per_tx');
                                setPerTxTier(tier);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedPlan('per_tx');
                                  setPerTxTier(tier);
                                }
                              }}
                              className={`flex-1 text-center rounded-lg border px-2 py-1.5 text-[11px] font-bold tabular-nums transition-colors ${
                                isSelected && perTxTier === tier
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              Rp{tier.toLocaleString('id-ID')}/trx
                            </span>
                          ))}
                        </div>
                      )}

                      <ul className="pt-2.5 space-y-1.5 border-t border-slate-100">
                        {plan.features.map((feat) => (
                          <li
                            key={feat}
                            className="flex items-start gap-2 text-[11px] text-slate-700 leading-snug"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div
                      className={`text-center rounded-xl py-2 text-xs font-semibold transition-colors ${
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {isSelected ? 'Paket Dipilih' : 'Pilih Paket Ini'}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bottom CTA Bar */}
            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-emerald-950">
                  Paket dipilih: <span className="font-extrabold">{selectedPlanLabel}</span>
                </p>
                <p className="text-xs text-emerald-900/75 leading-relaxed">
                  Pesan WhatsApp otomatis menyertakan Nama Toko &amp; ID Toko Anda agar proses
                  aktivasi berjalan lebih cepat.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 active:scale-[0.99] transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  Aktivasi / Perpanjang via WhatsApp
                </a>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {loggingOut ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="h-4 w-4" />
                  )}
                  Keluar
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/80 px-3 py-1 text-[11px] font-medium text-slate-500 shadow-2xs">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
            <span>PoshCash</span>
            <span className="text-slate-300">&middot;</span>
            <span>by AlTech05</span>
          </span>
        </div>
      </div>
    </div>
  );
}
