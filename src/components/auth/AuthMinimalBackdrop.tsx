'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import poshCashLogoMark from '@/app/icon.png';

interface AuthMinimalBackdropProps {
  children: ReactNode;
  maxWidthClass?: string;
  showBrandHeader?: boolean;
  title?: string;
  subtitle?: string;
  topSlot?: ReactNode;
}

/**
 * Latar minimalis terpusat dengan ilustrasi vektor kasir/ritel pastel yang sangat halus.
 * Dirancang tenang, lapang, tanpa elemen promosi yang ramai, agar pengguna tetap fokus.
 */
export function AuthMinimalBackdrop({
  children,
  maxWidthClass = 'max-w-[420px]',
  showBrandHeader = true,
  title,
  subtitle,
  topSlot,
}: AuthMinimalBackdropProps) {
  return (
    <main className="relative min-h-screen w-full overflow-hidden bg-[#f7faf9] flex flex-col items-center justify-center px-4 py-10 sm:py-12">
      {/* Lapisan gradien pastel sangat lembut */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 14% 20%, rgba(16, 185, 129, 0.065), transparent 42%), radial-gradient(circle at 86% 78%, rgba(14, 165, 233, 0.05), transparent 44%), radial-gradient(circle at 50% 0%, rgba(209, 250, 229, 0.35), transparent 48%)',
        }}
      />

      {/* Ilustrasi Vektor Samar Kiri: Terminal Kasir & Struk Pastel */}
      <svg
        aria-hidden="true"
        viewBox="0 0 320 420"
        fill="none"
        className="pointer-events-none hidden md:block absolute -left-8 lg:left-4 xl:left-12 bottom-6 w-64 lg:w-72 opacity-[0.48] select-none"
      >
        {/* Meja kasir halus */}
        <rect x="24" y="330" width="256" height="14" rx="7" fill="#E2EFEA" />
        {/* Layar terminal POS */}
        <rect
          x="52"
          y="168"
          width="148"
          height="104"
          rx="16"
          fill="#FFFFFF"
          stroke="#A7D7C5"
          strokeWidth="2"
        />
        <rect x="66" y="182" width="72" height="12" rx="6" fill="#D1FAE5" />
        <rect x="66" y="204" width="44" height="32" rx="8" fill="#ECFDF5" stroke="#B7E4D3" strokeWidth="1.5" />
        <rect x="118" y="204" width="44" height="32" rx="8" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.5" />
        <rect x="66" y="244" width="118" height="14" rx="7" fill="#E2F5ED" />
        {/* Stand POS */}
        <path d="M114 272H138L146 330H106L114 272Z" fill="#DCEEE7" />
        <rect x="86" y="318" width="80" height="12" rx="6" fill="#C6E4D8" />
        {/* Printer struk mini & kertas struk */}
        <rect
          x="208"
          y="258"
          width="62"
          height="72"
          rx="12"
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth="1.75"
        />
        <path
          d="M220 258V204C220 200.686 222.686 198 226 198H252C255.314 198 258 200.686 258 204V258"
          fill="#F8FAFC"
          stroke="#B7E4D3"
          strokeWidth="1.5"
        />
        <line x1="227" y1="214" x2="251" y2="214" stroke="#A7D7C5" strokeWidth="2" strokeLinecap="round" />
        <line x1="227" y1="225" x2="246" y2="225" stroke="#CBD5E1" strokeWidth="2" strokeLinecap="round" />
        <line x1="227" y1="236" x2="249" y2="236" stroke="#CBD5E1" strokeWidth="2" strokeLinecap="round" />
        <rect x="220" y="276" width="38" height="8" rx="4" fill="#E2E8F0" />
        {/* Aksen koin/badge halus melayang */}
        <circle cx="88" cy="112" r="24" fill="#ECFDF5" stroke="#B7E4D3" strokeWidth="1.5" />
        <path
          d="M80 112L85.5 117.5L96.5 106.5"
          stroke="#6EE7B7"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="228" cy="138" r="14" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.5" />
      </svg>

      {/* Ilustrasi Vektor Samar Kanan: Tas Belanja, Kartu QR & Boks Stok Pastel */}
      <svg
        aria-hidden="true"
        viewBox="0 0 320 420"
        fill="none"
        className="pointer-events-none hidden md:block absolute -right-8 lg:right-4 xl:right-12 top-10 w-64 lg:w-72 opacity-[0.46] select-none"
      >
        {/* Kartu QR & Ringkasan Penjualan */}
        <rect
          x="108"
          y="58"
          width="154"
          height="112"
          rx="18"
          fill="#FFFFFF"
          stroke="#B7E4D3"
          strokeWidth="1.75"
        />
        <rect x="126" y="78" width="44" height="44" rx="10" fill="#ECFDF5" stroke="#A7D7C5" strokeWidth="1.5" />
        <rect x="135" y="87" width="10" height="10" rx="2" fill="#6EE7B7" />
        <rect x="151" y="87" width="10" height="10" rx="2" fill="#A7F3D0" />
        <rect x="135" y="103" width="10" height="10" rx="2" fill="#A7F3D0" />
        <rect x="151" y="103" width="10" height="10" rx="2" fill="#6EE7B7" />
        <rect x="182" y="84" width="62" height="10" rx="5" fill="#D1FAE5" />
        <rect x="182" y="102" width="46" height="8" rx="4" fill="#E2E8F0" />
        <rect x="126" y="136" width="118" height="16" rx="8" fill="#F1F5F9" />

        {/* Tas Belanja Ritel */}
        <path
          d="M128 232C128 214 140 202 156 202C172 202 184 214 184 232"
          stroke="#A7D7C5"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <rect
          x="104"
          y="230"
          width="104"
          height="112"
          rx="16"
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth="1.75"
        />
        <rect x="124" y="254" width="64" height="10" rx="5" fill="#E2F5ED" />
        <rect x="132" y="274" width="48" height="8" rx="4" fill="#E2E8F0" />
        {/* Barcode halus di tas */}
        <g stroke="#CBD5E1" strokeWidth="2" strokeLinecap="round">
          <line x1="130" y1="302" x2="130" y2="320" />
          <line x1="138" y1="302" x2="138" y2="320" />
          <line x1="144" y1="302" x2="144" y2="320" />
          <line x1="154" y1="302" x2="154" y2="320" />
          <line x1="162" y1="302" x2="162" y2="320" />
          <line x1="170" y1="302" x2="170" y2="320" />
          <line x1="178" y1="302" x2="178" y2="320" />
        </g>

        {/* Boks stok / cangkir kopi minimalis */}
        <rect
          x="218"
          y="272"
          width="60"
          height="70"
          rx="12"
          fill="#ECFDF5"
          stroke="#B7E4D3"
          strokeWidth="1.5"
        />
        <line x1="218" y1="296" x2="278" y2="296" stroke="#B7E4D3" strokeWidth="1.5" />
        <rect x="238" y="308" width="20" height="8" rx="4" fill="#A7F3D0" />
        <circle cx="80" cy="284" r="16" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.5" />
      </svg>

      {/* Konten Utama Terpusat */}
      <div className={`relative z-10 w-full ${maxWidthClass} animate-posh-in`}>
        {topSlot && <div className="mb-4">{topSlot}</div>}

        {showBrandHeader && (
          <div className="text-center mb-7">
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-white border border-emerald-100/90 p-2 shadow-[0_8px_20px_rgba(5,150,105,0.12)] mb-3.5">
              <Image
                src={poshCashLogoMark}
                alt="PoshCash"
                width={40}
                height={40}
                priority
                className="h-9 w-9 object-contain"
              />
            </div>
            <div className="flex items-center justify-center gap-1.5 mb-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700/80">
                PoshCash
              </span>
            </div>
            {title && (
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
            )}
            {subtitle && (
              <p className="mt-1.5 text-sm text-slate-500 leading-relaxed max-w-sm mx-auto">
                {subtitle}
              </p>
            )}
          </div>
        )}

        <div className="rounded-2xl bg-white/95 backdrop-blur-xs border border-slate-200/90 p-6 sm:p-8 shadow-[0_8px_30px_rgba(15,23,42,0.045)]">
          {children}
        </div>

        {/* Badge / Catatan Identitas Minimalis AlTech05 */}
        <div className="mt-6 flex items-center justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/80 px-3 py-1 text-[11px] font-medium text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/80" />
            <span>PoshCash</span>
            <span className="text-slate-300">&middot;</span>
            <span className="text-slate-500">by AlTech05</span>
          </span>
        </div>
      </div>
    </main>
  );
}
