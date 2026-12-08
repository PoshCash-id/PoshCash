'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Mail, Lock, Loader2, AlertCircle, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDefaultRouteForRole, normalizeRole } from '@/lib/rbac';
import { AuthMinimalBackdrop } from '@/components/auth/AuthMinimalBackdrop';

function mapAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi salah. Silakan periksa kembali.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email Anda belum dikonfirmasi. Silakan cek kotak masuk email Anda.';
  }
  if (lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.';
  }
  return message;
}

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(mapAuthError(signInError.message));
        return;
      }

      if (data.user) {
        const { data: memberships } = await supabase
          .from('store_members')
          .select('store_id, role, is_active')
          .eq('user_id', data.user.id)
          .order('created_at', { ascending: true });

        if (!memberships || memberships.length === 0) {
          window.location.assign('/onboarding');
          return;
        }

        const activeMembership = memberships.find((m) => m.is_active !== false);
        if (!activeMembership) {
          window.location.assign('/account-disabled');
          return;
        }

        let storeBusinessType: string | null = null;
        if (normalizeRole(activeMembership.role) === 'produksi') {
          const { data: storeRow } = await supabase
            .from('stores')
            .select('business_type')
            .eq('id', activeMembership.store_id)
            .maybeSingle();
          storeBusinessType = storeRow?.business_type ?? null;
        }

        window.location.assign(getDefaultRouteForRole(activeMembership.role, storeBusinessType));
      }
    } catch {
      setError('Terjadi gangguan jaringan. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthMinimalBackdrop
      title="Masuk ke PoshCash"
      subtitle="Kelola kasir, stok, produksi, dan keuangan usaha Anda dengan tenang dan rapi."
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Email Akun
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="nama@usahaanda.com"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
            />
          </div>
        </div>

        <div>
          <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Kata Sandi
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Masukkan kata sandi"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/40 pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Tampilkan atau sembunyikan kata sandi"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="mt-1 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-emerald-500/35 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Memeriksa akun...</span>
            </>
          ) : (
            <>
              <span>Masuk</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <div className="mt-6 pt-5 border-t border-slate-100 text-center">
        <p className="text-sm text-slate-600">
          Belum punya akun?{' '}
          <Link
            href="/register"
            className="font-semibold text-emerald-700 hover:text-emerald-800 hover:underline underline-offset-4"
          >
            Daftar Sekarang
          </Link>
        </p>
        <p className="mt-2 text-[11px] text-slate-400">
          Otomatis diarahkan sesuai peran akun (Owner, Kasir, atau Produksi).
        </p>
      </div>
    </AuthMinimalBackdrop>
  );
}
