'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Phone,
  MapPin,
  Loader2,
  AlertCircle,
  CheckCircle2,
  LogOut,
  ArrowRight,
  Check,
  Briefcase,
  Users,
  Copy,
  RefreshCw,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDefaultRouteForRole } from '@/lib/rbac';
import { formatStaffName } from '@/lib/staff-name';
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPE_VALUES,
  type BusinessType,
} from '@/lib/business-profile';
import { AuthMinimalBackdrop } from '@/components/auth/AuthMinimalBackdrop';

interface CreateStoreApiResponse {
  ok?: boolean;
  alreadyExists?: boolean;
  error?: string;
  code?: string;
  details?: string;
}

export default function OnboardingPage() {
  const [storeName, setStoreName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('fnb');
  const [storeAddress, setStoreAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userDisplayName, setUserDisplayName] = useState<string | null>(null);
  const [recheckingAccess, setRecheckingAccess] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedProfile = BUSINESS_PROFILES[businessType];

  useEffect(() => {
    let active = true;
    async function verifySession() {
      try {
        const supabase = createClient();
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (!active) return;

        if (userError || !user) {
          window.location.assign('/login');
          return;
        }

        setUserEmail(user.email ?? null);
        const metaName =
          typeof user.user_metadata?.full_name === 'string'
            ? user.user_metadata.full_name
            : typeof user.user_metadata?.name === 'string'
              ? user.user_metadata.name
              : null;
        setUserDisplayName(formatStaffName(metaName || user.email, 'Pengguna'));

        // Jika user ternyata sudah memiliki toko, langsung arahkan sesuai peran / status aktif
        const { data: memberships } = await supabase
          .from('store_members')
          .select('store_id, role, is_active')
          .eq('user_id', user.id)
          .order('created_at', { ascending: true });

        if (!active) return;

        if (memberships && memberships.length > 0) {
          const activeMembership = memberships.find((m) => m.is_active !== false);
          if (!activeMembership) {
            window.location.assign('/account-disabled');
          } else {
            let storeBusinessType: string | null = null;
            if (activeMembership.role === 'produksi') {
              const { data: storeRow } = await supabase
                .from('stores')
                .select('business_type')
                .eq('id', activeMembership.store_id)
                .maybeSingle();
              storeBusinessType = storeRow?.business_type ?? null;
            }
            window.location.assign(
              getDefaultRouteForRole(activeMembership.role, storeBusinessType)
            );
          }
          return;
        }
      } catch {
        // Biarkan halaman tetap tampil; submit akan memvalidasi ulang di sisi server
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    }

    verifySession();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!storeName.trim()) {
      setError('Nama toko wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/stores/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: storeName.trim(),
          business_type: businessType,
          address: storeAddress.trim() || null,
          phone: phone.trim() || null,
          default_tax_rate: 0,
          receipt_footer: 'Terima kasih atas kunjungan Anda!',
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as CreateStoreApiResponse;

      if (!response.ok || !payload.ok) {
        if (response.status === 401) {
          setError(payload.error || 'Sesi login Anda telah berakhir. Silakan masuk kembali.');
          return;
        }

        const detailSuffix =
          payload.details && payload.details !== payload.error ? ` (${payload.details})` : '';
        setError(
          `${payload.error || 'Gagal membuat toko. Silakan coba lagi.'}${detailSuffix}`
        );
        return;
      }

      setSuccess(
        payload.alreadyExists
          ? 'Toko Anda sudah terdaftar. Mengarahkan ke Dashboard...'
          : 'Toko berhasil dibuat! Mengarahkan ke Dashboard...'
      );

      // Hard navigation agar middleware & Server Component membaca membership terbaru tanpa cache router
      window.location.assign('/dashboard');
    } catch {
      setError('Terjadi gangguan jaringan saat menghubungi server. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRecheckStoreAccess() {
    setAccessNotice(null);
    setRecheckingAccess(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        window.location.assign('/login');
        return;
      }

      const { data: memberships } = await supabase
        .from('store_members')
        .select('store_id, role, is_active')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });

      if (memberships && memberships.length > 0) {
        const activeMembership = memberships.find((m) => m.is_active !== false);
        if (!activeMembership) {
          window.location.assign('/account-disabled');
          return;
        }
        let storeBusinessType: string | null = null;
        if (activeMembership.role === 'produksi') {
          const { data: storeRow } = await supabase
            .from('stores')
            .select('business_type')
            .eq('id', activeMembership.store_id)
            .maybeSingle();
          storeBusinessType = storeRow?.business_type ?? null;
        }
        window.location.assign(
          getDefaultRouteForRole(activeMembership.role, storeBusinessType)
        );
        return;
      }

      setAccessNotice(
        'Akun Anda belum ditautkan ke toko mana pun. Minta Owner menautkan email Anda di menu Tim & Peran, lalu klik Cek Ulang lagi.'
      );
    } catch {
      setAccessNotice('Gagal memeriksa status keanggotaan toko. Silakan coba lagi.');
    } finally {
      setRecheckingAccess(false);
    }
  }

  async function handleCopyEmail() {
    if (!userEmail) return;
    try {
      await navigator.clipboard.writeText(userEmail);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Abaikan jika browser memblokir clipboard
    }
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.assign('/login');
  }

  if (checkingSession) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#f7faf9] px-4">
        <div className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600 shadow-xs">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          <span>Memeriksa sesi akun Anda...</span>
        </div>
      </main>
    );
  }

  return (
    <AuthMinimalBackdrop
      maxWidthClass="max-w-xl"
      title="Buat Toko Pertama Anda"
      subtitle="Akun Anda otomatis terdaftar sebagai Owner dengan masa uji coba gratis 14 hari."
      topSlot={
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/85 px-3.5 py-2 backdrop-blur-xs">
          <p className="text-xs text-slate-600 truncate">
            {userDisplayName ? (
              <>
                Masuk sebagai <span className="font-semibold text-slate-800">{userDisplayName}</span>
              </>
            ) : (
              ''
            )}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      }
    >
      {/* Panduan khusus anggota tim (Kasir / Produksi) agar tidak salah membuat toko baru */}
      <div className="mb-5 rounded-xl border border-sky-200/90 bg-sky-50/75 p-3.5 text-xs text-sky-950 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <Users className="h-4 w-4 shrink-0 mt-0.5 text-sky-700" />
          <div className="space-y-1">
            <p className="font-bold text-sky-900">
              Diundang sebagai staf (Kasir / Produksi)?
            </p>
            <p className="text-sky-800 leading-relaxed">
              <strong>Jangan buat toko baru.</strong> Kirimkan email pendaftaran Anda ke Owner agar
              ditautkan melalui menu <strong>Tim &amp; Peran</strong>, lalu klik{' '}
              <strong>Cek Ulang Akses Toko</strong> di bawah ini.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pl-6">
          <button
            type="button"
            disabled={recheckingAccess}
            onClick={handleRecheckStoreAccess}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${recheckingAccess ? 'animate-spin' : ''}`} />
            {recheckingAccess ? 'Memeriksa akses...' : 'Cek Ulang Akses Toko'}
          </button>
          {userEmail && (
            <button
              type="button"
              onClick={handleCopyEmail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100/60"
            >
              {copiedEmail ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Email Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-sky-600" />
                  Salin Email untuk Owner
                </>
              )}
            </button>
          )}
        </div>
        {accessNotice && (
          <p className="pl-6 text-[11px] font-medium text-amber-800">{accessNotice}</p>
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-sm text-red-700 animate-posh-in"
        >
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          role="status"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-3 text-sm text-emerald-800 animate-posh-in"
        >
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
            <Briefcase className="h-3.5 w-3.5 text-emerald-600" />
            <span>
              Pilih Bidang Usaha <span className="text-red-500">*</span>
            </span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {BUSINESS_TYPE_VALUES.map((bt) => {
              const profile = BUSINESS_PROFILES[bt];
              const active = businessType === bt;
              return (
                <button
                  key={bt}
                  type="button"
                  onClick={() => setBusinessType(bt)}
                  className={`text-left rounded-xl border p-3 transition-all ${
                    active
                      ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/15'
                      : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-bold ${
                        active ? 'text-emerald-900' : 'text-slate-800'
                      }`}
                    >
                      {profile.label}
                    </span>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        active
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {active && <Check className="h-2.5 w-2.5" />}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-500 line-clamp-2">
                    {profile.description}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            Menu &amp; istilah otomatis disesuaikan dengan bidang usaha. Dapat diubah kapan saja di
            Pengaturan Toko.
          </p>
        </div>

        <div>
          <label htmlFor="storeName" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Nama Toko / Usaha <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="storeName"
              type="text"
              required
              autoFocus
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder={selectedProfile.storeNamePlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="storeAddress"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Alamat Singkat Toko{' '}
            <span className="text-slate-400 font-normal">(opsional · tampil di struk)</span>
          </label>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <textarea
              id="storeAddress"
              rows={2}
              value={storeAddress}
              onChange={(e) => setStoreAddress(e.target.value)}
              placeholder="Contoh: Jl. Merdeka No. 12, Kel. Sukamaju, Kota Bandung"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
            />
          </div>
        </div>

        <div>
          <label htmlFor="phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Nomor WhatsApp / Telepon Toko{' '}
            <span className="text-slate-400 font-normal">(opsional)</span>
          </label>
          <div className="relative">
            <Phone className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Contoh: 0812-3456-7890"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || Boolean(success)}
          className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-emerald-500/35 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Menyiapkan Toko Anda...</span>
            </>
          ) : (
            <>
              <span>Buat Toko &amp; Mulai Berjualan</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthMinimalBackdrop>
  );
}
