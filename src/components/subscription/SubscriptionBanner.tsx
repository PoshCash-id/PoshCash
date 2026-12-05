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
    selectedPlanLabel: isTrial ? 'Upgrade dari Trial 14 Hari' : getPlanDisplayName(access.planType, access.perTxFee),
  });

  const expiryLabel = access.expiresAt ? formatDateID(access.expiresAt.slice(0, 10)) : null;

  return (
    <div
      className={`mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border px-4 py-3 text-xs shadow-xs print:hidden ${
        isUrgent
          ? 'border-amber-300 bg-amber-50 text-amber-950'
          : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
      }`}
    >
      <div className="flex items-start sm:items-center gap-2.5">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
            isUrgent ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {isTrial ? <Sparkles className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
        </span>
        <div>
          <p className="font-bold text-xs sm:text-sm">
            {isTrial
              ? `Masa Trial Gratis: Tersisa ${remaining} hari lagi sebelum akses dikunci otomatis`
              : `Pengingat Langganan: Tersisa ${remaining} hari lagi sebelum jatuh tempo`}
          </p>
          <p className={`text-[11px] ${isUrgent ? 'text-amber-800' : 'text-emerald-800/90'}`}>
            {expiryLabel ? `Berlaku hingga ${expiryLabel}. ` : ''}
            Tersedia pilihan Paket Bulanan, Tahunan, atau Per Transaksi (Rp500/Rp1.000).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {role === 'owner' && (
          <Link
            href="/settings#paket-langganan"
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
              isUrgent
                ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100/60'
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
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-white transition-colors ${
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
