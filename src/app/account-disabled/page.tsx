'use client';

import { useState } from 'react';
import { ShieldOff, LogOut, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export default function AccountDisabledPage() {
  const [loggingOut, setLoggingOut] = useState(false);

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
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-7 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 border border-red-200 text-red-600">
          <ShieldOff className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Akses Akun Dinonaktifkan</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Keanggotaan akun Anda pada toko ini sedang berstatus <strong>Nonaktif</strong>. Silakan
          hubungi <strong>Owner</strong> toko apabila Anda masih memerlukan akses ke sistem.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {loggingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            {loggingOut ? 'Keluar...' : 'Keluar Akun'}
          </button>
        </div>
      </div>
    </main>
  );
}
