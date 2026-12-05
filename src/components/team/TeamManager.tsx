'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  Users,
  UserPlus,
  ShieldCheck,
  ShieldOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
  Lock,
  Search,
  X,
} from 'lucide-react';
import { CANONICAL_ROLES, ROLE_META } from '@/lib/rbac';
import { formatNumber } from '@/lib/format';
import type { CanonicalStoreRole, TeamMemberItem } from '@/types/database';

interface TeamManagerProps {
  storeId: string;
  storeName: string;
  currentUserId: string;
  initialMembers: TeamMemberItem[];
  canCreateDirectAccount: boolean;
  initialError?: string | null;
}

const ROLE_SCOPE_BULLETS: Record<CanonicalStoreRole, string[]> = {
  owner: [
    'Ringkasan bisnis, laporan keuangan & jurnal manual',
    'Pengaturan toko, tim, dan status langganan/trial',
    'Akses penuh ke POS, produk, bahan baku & pembelian',
  ],
  kasir: [
    'Fokus transaksi Kasir (POS), Open Bill & shift harian',
    'Menerima & memproses Order Online masuk',
    'Melihat riwayat transaksi & cetak ulang struk',
  ],
  produksi: [
    'Mengelola bahan baku, mutasi stok & resep (BOM)',
    'Memproduksi stok menu jadi & cetak bukti produksi',
    'Memantau kartu stok jadi tanpa distraksi menu keuangan',
  ],
};

function formatDateWib(iso: string | null): string {
  if (!iso) return 'Belum pernah masuk';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getInitials(nameOrEmail: string): string {
  const clean = nameOrEmail.trim();
  if (!clean) return 'U';
  const words = clean.split(/[\s@._-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function TeamManager({
  storeId,
  storeName,
  currentUserId,
  initialMembers,
  canCreateDirectAccount,
  initialError,
}: TeamManagerProps) {
  const [members, setMembers] = useState<TeamMemberItem[]>(initialMembers);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    initialError ? { type: 'error', text: initialError } : null
  );

  // Filter daftar tim
  const [roleFilter, setRoleFilter] = useState<'all' | CanonicalStoreRole>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Form tambah anggota
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<CanonicalStoreRole>('kasir');
  const [notes, setNotes] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Loading state per member row
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const activeMembers = useMemo(() => members.filter((m) => m.is_active), [members]);

  const activeCounts = useMemo(() => {
    let owner = 0;
    let kasir = 0;
    let produksi = 0;
    for (const m of activeMembers) {
      if (m.role === 'owner') owner += 1;
      else if (m.role === 'kasir') kasir += 1;
      else if (m.role === 'produksi') produksi += 1;
    }
    return { owner, kasir, produksi };
  }, [activeMembers]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (
        q &&
        !m.email.toLowerCase().includes(q) &&
        !(m.display_name ?? '').toLowerCase().includes(q) &&
        !(m.notes ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [members, roleFilter, searchQuery]);

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFeedback({ type: 'error', text: 'Masukkan alamat email anggota yang valid.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          email: cleanEmail,
          role,
          display_name: displayName.trim() || null,
          notes: notes.trim() || null,
          password: canCreateDirectAccount && password.trim() ? password.trim() : null,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        member?: TeamMemberItem;
        createdNewAuthUser?: boolean;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.member) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal menambahkan anggota tim.',
        });
        return;
      }

      setMembers((prev) => [...prev, json.member!]);
      setEmail('');
      setDisplayName('');
      setNotes('');
      setPassword('');
      setRole('kasir');

      setFeedback({
        type: 'success',
        text: json.createdNewAuthUser
          ? `Akun baru "${json.member.email}" berhasil dibuat & ditautkan sebagai ${ROLE_META[json.member.role].label}.`
          : `Akun "${json.member.email}" berhasil ditautkan ke ${storeName} sebagai ${ROLE_META[json.member.role].label}.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Terjadi gangguan jaringan saat menambahkan anggota.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateMember(
    member: TeamMemberItem,
    patch: { role?: CanonicalStoreRole; is_active?: boolean }
  ) {
    setFeedback(null);

    if (patch.is_active === false) {
      const confirmed = window.confirm(
        `Nonaktifkan akses akun "${member.display_name || member.email}"? Akun ini tidak akan bisa mengakses data toko sampai diaktifkan kembali.`
      );
      if (!confirmed) return;
    }

    setUpdatingId(member.id);
    try {
      const res = await fetch(`/api/team/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          ...patch,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        member?: TeamMemberItem;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.member) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal memperbarui anggota tim.',
        });
        return;
      }

      setMembers((prev) =>
        prev.map((m) => (m.id === json.member!.id ? json.member! : m))
      );

      if (patch.role) {
        setFeedback({
          type: 'success',
          text: `Peran "${json.member.display_name || json.member.email}" diubah menjadi ${ROLE_META[json.member.role].label}.`,
        });
      } else if (patch.is_active !== undefined) {
        setFeedback({
          type: 'success',
          text: patch.is_active
            ? `Akses "${json.member.display_name || json.member.email}" telah diaktifkan kembali.`
            : `Akses "${json.member.display_name || json.member.email}" telah dinonaktifkan.`,
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: 'Terjadi gangguan jaringan saat memperbarui anggota.',
      });
    } finally {
      setUpdatingId(null);
    }
  }

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 transition-colors';

  return (
    <div className="space-y-6 animate-posh-in">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Manajemen Akun &amp; Hak Akses
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Kelola akun login tim untuk <strong className="text-slate-800">{storeName}</strong>{' '}
          dengan pemisahan peran yang jelas antara <strong>Owner</strong>, <strong>Kasir</strong>,
          dan <strong>Produksi</strong>.
        </p>
      </div>

      {/* Feedback Banner */}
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

      {/* 3 Ringkasan Peran & Matriks Hak Akses (interaktif sebagai filter cepat) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {CANONICAL_ROLES.map((r) => {
          const meta = ROLE_META[r];
          const count = activeCounts[r];
          const isSelected = roleFilter === r;
          return (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter((prev) => (prev === r ? 'all' : r))}
              className={`text-left rounded-2xl border p-4 shadow-2xs space-y-3 transition-all ${
                isSelected
                  ? 'border-emerald-400 bg-emerald-50/30 ring-2 ring-emerald-500/15'
                  : 'border-slate-200/90 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                >
                  {meta.label}
                </span>
                <span className="text-xl font-bold text-slate-900 tabular-nums">
                  {formatNumber(count)}{' '}
                  <span className="text-xs font-normal text-slate-500">aktif</span>
                </span>
              </div>
              <ul className="space-y-1 text-xs text-slate-600 leading-relaxed">
                {ROLE_SCOPE_BULLETS[r].map((point) => (
                  <li key={point} className="flex items-start gap-1.5">
                    <span className="mt-1.5 h-1 w-1 rounded-full bg-slate-400 shrink-0" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>

      {/* Form Tambah / Tautkan Anggota Tim */}
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <UserPlus className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Tambah / Tautkan Akun Anggota</h2>
            <p className="text-xs text-slate-500">
              Setiap anggota menggunakan email &amp; kata sandi masing-masing agar jejak pelaku
              transaksi &amp; produksi tercatat akurat.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddMember} className="p-5 space-y-4">
          {!canCreateDirectAccount && (
            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-3 text-xs text-slate-700">
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <p className="leading-relaxed">
                <strong>Cara menautkan anggota baru:</strong> minta anggota mendaftar sekali di
                halaman <strong>Daftar (/register)</strong> memakai email &amp; kata sandi
                pribadinya (tidak perlu membuat toko baru), lalu masukkan emailnya di form ini dan
                pilih perannya.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label
                htmlFor="member-email"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Email Login <span className="text-red-500">*</span>
              </label>
              <input
                id="member-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kasir1@usahaanda.com"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="member-name"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Nama Tampil
              </label>
              <input
                id="member-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Contoh: Budi (Shift Pagi)"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="member-role"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Peran Akses <span className="text-red-500">*</span>
              </label>
              <select
                id="member-role"
                value={role}
                onChange={(e) => setRole(e.target.value as CanonicalStoreRole)}
                className={`${inputClass} font-medium`}
              >
                {CANONICAL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="member-notes"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Catatan (Opsional)
              </label>
              <input
                id="member-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Shift / bagian / info singkat"
                className={inputClass}
              />
            </div>
          </div>

          {canCreateDirectAccount && (
            <div className="max-w-sm">
              <label
                htmlFor="member-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Kata Sandi Awal (Opsional — untuk buat akun baru langsung)
              </label>
              <input
                id="member-password"
                type="password"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kosongkan jika email sudah terdaftar"
                className={inputClass}
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <p className="text-xs text-slate-500">
              Hak akses <strong className="text-slate-700">{ROLE_META[role].label}</strong>:{' '}
              {ROLE_META[role].shortDesc}
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60 shrink-0"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {submitting ? 'Menambahkan...' : 'Tautkan Anggota ke Toko'}
            </button>
          </div>
        </form>
      </div>

      {/* Daftar Anggota Tim */}
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Users className="h-4 w-4 text-slate-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Daftar Akun Tim ({formatNumber(filteredMembers.length)}
              {filteredMembers.length !== members.length
                ? ` dari ${formatNumber(members.length)}`
                : ''}
              )
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau email..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setRoleFilter('all')}
                className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                  roleFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Semua
              </button>
              {CANONICAL_ROLES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    roleFilter === r
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {ROLE_META[r].label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {members.length === 0
              ? 'Belum ada data anggota tim yang dapat ditampilkan.'
              : 'Tidak ada anggota tim yang cocok dengan filter saat ini.'}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="px-5 py-3">Anggota &amp; Email</th>
                    <th className="px-4 py-3">Peran</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Login Terakhir</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredMembers.map((member) => {
                    const isSelf = member.user_id === currentUserId;
                    const isLastActiveOwner =
                      member.role === 'owner' && member.is_active && activeCounts.owner <= 1;
                    const busy = updatingId === member.id;

                    return (
                      <tr
                        key={member.id}
                        className={
                          member.is_active ? 'hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-75'
                        }
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${
                                ROLE_META[member.role].badgeClass
                              }`}
                            >
                              {getInitials(member.display_name || member.email)}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="font-semibold text-slate-900 truncate">
                                  {member.display_name || member.email}
                                </p>
                                {isSelf && (
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                    Anda
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 truncate">{member.email}</p>
                              {member.notes && (
                                <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                                  {member.notes}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="inline-flex items-center gap-1.5">
                            <select
                              value={member.role}
                              disabled={busy || isLastActiveOwner}
                              onChange={(e) =>
                                handleUpdateMember(member, {
                                  role: e.target.value as CanonicalStoreRole,
                                })
                              }
                              title={
                                isLastActiveOwner
                                  ? 'Owner aktif terakhir tidak dapat diturunkan perannya'
                                  : 'Ubah peran anggota'
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-slate-300 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-100 disabled:text-slate-500"
                            >
                              {CANONICAL_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_META[r].label}
                                </option>
                              ))}
                            </select>
                            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />}
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          {member.is_active ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Aktif
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                              <ShieldOff className="h-3.5 w-3.5" />
                              Nonaktif
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                          {formatDateWib(member.last_sign_in_at)}
                        </td>

                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {isLastActiveOwner ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
                              <Lock className="h-3 w-3" />
                              Owner terakhir
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleUpdateMember(member, { is_active: !member.is_active })
                              }
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                                member.is_active
                                  ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              {member.is_active ? 'Nonaktifkan' : 'Aktifkan Kembali'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredMembers.map((member) => {
                const isSelf = member.user_id === currentUserId;
                const isLastActiveOwner =
                  member.role === 'owner' && member.is_active && activeCounts.owner <= 1;
                const busy = updatingId === member.id;

                return (
                  <div
                    key={member.id}
                    className={`p-4 space-y-3 ${member.is_active ? '' : 'bg-slate-50/70 opacity-80'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${
                            ROLE_META[member.role].badgeClass
                          }`}
                        >
                          {getInitials(member.display_name || member.email)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-slate-900 truncate">
                              {member.display_name || member.email}
                            </p>
                            {isSelf && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 shrink-0">
                                Anda
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 truncate">{member.email}</p>
                          {member.notes && (
                            <p className="text-[11px] text-slate-400 mt-0.5">{member.notes}</p>
                          )}
                        </div>
                      </div>
                      {member.is_active ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-700 shrink-0">
                          Nonaktif
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <select
                        value={member.role}
                        disabled={busy || isLastActiveOwner}
                        onChange={(e) =>
                          handleUpdateMember(member, {
                            role: e.target.value as CanonicalStoreRole,
                          })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 disabled:bg-slate-100"
                      >
                        {CANONICAL_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_META[r].label}
                          </option>
                        ))}
                      </select>

                      {isLastActiveOwner ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Lock className="h-3 w-3" />
                          Owner terakhir
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleUpdateMember(member, { is_active: !member.is_active })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                            member.is_active
                              ? 'border-red-200 text-red-600 hover:bg-red-50'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                          {member.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
