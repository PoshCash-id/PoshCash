'use client';

import Link from 'next/link';
import { Clock, MessageCircle, Sparkles, ArrowRight } from 'lucide-react';
import { formatDateID } from '@/lib/format';
import {
  buildWhatsAppActivationUrl,
  getPlanDisplayName,
  type StoreAccessInfo,
} from '@/lib/subscription';
import type { CanonicalStoreRole } from '@/types/database';

interface SubscriptionBannerProps {
  storeId: string;
  storeName: string;
  userEmail: string;
  role: CanonicalStoreRole;
  access: StoreAccessInfo;
}

export function SubscriptionBanner({
  storeId,
  storeName,
  userEmail,
  role,
  access,
}: SubscriptionBannerProps) {
  if (!access.isValid) return null;

  const isTrial = access.planType === 'trial' || access.effectiveStatus === 'trial';
  const isExpiringSoonActive =
    !isTrial && access.remainingDays !== null && access.remainingDays <= 7;

  if (!isTrial && !isExpiringSoonActive) return null;

  const remaining = access.remainingDays ?? 0;
  const isUrgent = remaining <= 3;

  const whatsappUrl = buildWhatsAppActivationUrl({
    storeName,
    storeId,
    userEmail,
    selectedPlanLabel: isTrial
      ? 'Upgrade dari Trial 14 Hari'
      : getPlanDisplayName(access.planType, access.perTxFee),
  });

  const expiryLabel = access.expiresAt ? formatDateID(access.expiresAt.slice(0, 10)) : null;

  return (
    <div
      className={`mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs shadow-2xs print:hidden animate-posh-in ${
        isUrgent
          ? 'border-amber-200/90 bg-amber-50/85 text-amber-950'
          : 'border-emerald-200/80 bg-white text-slate-800'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
            isUrgent
              ? 'bg-amber-500 text-white'
              : 'bg-emerald-50 border border-emerald-200/70 text-emerald-600'
          }`}
        >
          {isTrial ? <Sparkles className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-semibold text-xs sm:text-[13px] text-slate-900">
              {isTrial ? 'Masa Trial Gratis 14 Hari' : 'Pengingat Masa Aktif Langganan'}
            </p>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                isUrgent
                  ? 'border-amber-300 bg-amber-100 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              Sisa {remaining} hari
            </span>
          </div>
          <p className={`text-[11px] mt-0.5 ${isUrgent ? 'text-amber-800' : 'text-slate-500'}`}>
            {expiryLabel ? `Berlaku hingga ${expiryLabel}. ` : ''}
            Tersedia Paket Bulanan, Tahunan, atau Per Transaksi (Rp500 / Rp1.000).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {role === 'owner' && (
          <Link
            href="/settings#paket-langganan"
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
              isUrgent
                ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100/70'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Info Paket
            <ArrowRight className="h-3 w-3" />
          </Link>
        )}
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-2xs transition-colors ${
            isUrgent
              ? 'bg-amber-600 hover:bg-amber-700'
              : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          <MessageCircle className="h-3.5 w-3.5" />
          Aktivasi via WhatsApp
        </a>
      </div>
    </div>
  );
}
