'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Phone,
  FileText,
  Loader2,
  AlertCircle,
  CheckCircle2,
  LogOut,
  ArrowRight,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDefaultRouteForRole } from '@/lib/rbac';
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
  const [businessNote, setBusinessNote] = useState('');
  const [phone, setPhone] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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
            window.location.assign(getDefaultRouteForRole(activeMembership.role));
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
          address: businessNote.trim() || null,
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
      maxWidthClass="max-w-lg"
      title="Buat Toko Pertama Anda"
      subtitle="Akun Anda otomatis terdaftar sebagai Owner dengan masa uji coba gratis 14 hari."
      topSlot={
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/85 px-3.5 py-2 backdrop-blur-xs">
          <p className="text-xs text-slate-600 truncate">
            {userEmail ? (
              <>
                Masuk sebagai <span className="font-semibold text-slate-800">{userEmail}</span>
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
              placeholder="Contoh: Kopi Nusantara / Toko Sembako Berkah"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="businessNote"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Jenis Usaha / Alamat Singkat{' '}
            <span className="text-slate-400 font-normal">(opsional)</span>
          </label>
          <div className="relative">
            <FileText className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <textarea
              id="businessNote"
              rows={2}
              value={businessNote}
              onChange={(e) => setBusinessNote(e.target.value)}
              placeholder="Contoh: Kedai Kopi & Makanan Ringan — Jl. Merdeka No. 12"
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
