'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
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
  Pencil,
  Copy,
  Check,
  Eye,
  EyeOff,
  KeyRound,
} from 'lucide-react';
import { CANONICAL_ROLES, ROLE_META } from '@/lib/rbac';
import { formatNumber } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import { getBusinessProfile, type BusinessType } from '@/lib/business-profile';
import type { CanonicalStoreRole, TeamMemberItem } from '@/types/database';

interface TeamManagerProps {
  storeId: string;
  storeName: string;
  businessType?: BusinessType;
  currentUserId: string;
  initialMembers: TeamMemberItem[];
  canCreateDirectAccount: boolean;
  initialError?: string | null;
}

function getRoleScopeBullets(showRecipesAndMaterials: boolean): Record<CanonicalStoreRole, string[]> {
  return {
    owner: [
      'Ringkasan bisnis, laporan keuangan & jurnal manual',
      'Pengaturan toko, tim, dan status langganan/trial',
      'Akses penuh ke POS, produk, persediaan & pembelian',
    ],
    kasir: [
      'Fokus transaksi Kasir (POS), Open Bill & shift harian',
      'Menerima & memproses Order Online masuk',
      'Melihat riwayat transaksi & cetak ulang struk',
    ],
    produksi: showRecipesAndMaterials
      ? [
          'Mengelola bahan baku, mutasi stok & resep (BOM)',
          'Memproduksi stok menu jadi & cetak bukti produksi',
          'Mengajukan PR, distribusi stok & memantau kartu stok',
        ]
      : [
          'Mengajukan permintaan pembelian (PR) & distribusi stok',
          'Memverifikasi penerimaan distribusi antar unit/gudang',
          'Memantau kartu stok barang tanpa menu keuangan',
        ],
  };
}

function generateInitialPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 10; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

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
  businessType,
  currentUserId,
  initialMembers,
  canCreateDirectAccount,
  initialError,
}: TeamManagerProps) {
  const router = useRouter();
  const businessProfile = getBusinessProfile(businessType);
  const roleScopeBullets = useMemo(
    () => getRoleScopeBullets(businessProfile.showRecipesAndMaterials),
    [businessProfile.showRecipesAndMaterials]
  );

  const [members, setMembers] = useState<TeamMemberItem[]>(initialMembers);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    showInviteHelper?: boolean;
  } | null>(initialError ? { type: 'error', text: initialError } : null);

  // Filter daftar tim
  const [roleFilter, setRoleFilter] = useState<'all' | CanonicalStoreRole>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Form tambah anggota
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<CanonicalStoreRole>('kasir');
  const [notes, setNotes] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    email: string;
    roleLabel: string;
    password: string;
  } | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  // Edit profil nama tampil & catatan anggota (memakai PATCH /api/team/[id])
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editNotes, setEditNotes] = useState('');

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

  async function handleCopyInviteGuide() {
    const origin =
      typeof window !== 'undefined' && window.location.origin ? window.location.origin : '';
    const registerUrl = origin ? `${origin}/register` : '/register';
    const guideText = [
      `Halo! Silakan buat akun staf untuk *${storeName}* di PoshCash:`,
      `1. Buka halaman daftar: ${registerUrl}`,
      `2. Isi *Nama Lengkap*, *Email*, dan *Kata Sandi* pribadi Anda lalu klik Buat Akun.`,
      `3. Setelah akun jadi, *JANGAN buat toko baru* — cukup kirimkan alamat email yang didaftarkan ke Owner agar ditautkan ke ${storeName}.`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(guideText);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2500);
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menyalin panduan pendaftaran ke clipboard.' });
    }
  }

  async function handleCopyCreatedCredentials() {
    if (!createdCredentials) return;
    const origin =
      typeof window !== 'undefined' && window.location.origin ? window.location.origin : '';
    const loginUrl = origin ? `${origin}/login` : '/login';
    const text = [
      `Akun PoshCash untuk *${storeName}* (${createdCredentials.roleLabel}):`,
      `Nama: ${createdCredentials.name}`,
      `Login: ${loginUrl}`,
      `Email: ${createdCredentials.email}`,
      `Kata Sandi Awal: ${createdCredentials.password}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCredentials(true);
      setTimeout(() => setCopiedCredentials(false), 2500);
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menyalin detail akun ke clipboard.' });
    }
  }

  function openEditMember(member: TeamMemberItem) {
    setEditingMemberId(member.id);
    setEditDisplayName(
      formatStaffName(member.display_name || member.email, ROLE_META[member.role].label)
    );
    setEditNotes(member.notes ?? '');
  }

  async function handleSaveMemberProfile(member: TeamMemberItem) {
    const cleanName = editDisplayName.trim();
    if (!cleanName) {
      setFeedback({ type: 'error', text: 'Nama tampil anggota tidak boleh kosong.' });
      return;
    }
    await handleUpdateMember(member, {
      display_name: cleanName,
      notes: editNotes.trim(),
    });
    setEditingMemberId(null);
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setCreatedCredentials(null);

    const cleanEmail = email.trim().toLowerCase();
    const submittedPassword = canCreateDirectAccount && password.trim() ? password.trim() : null;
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
          password: submittedPassword,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        member?: TeamMemberItem;
        createdNewAuthUser?: boolean;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.member) {
        setFeedback({
          type: 'error',
          text: json.error || 'Gagal menambahkan anggota tim.',
          showInviteHelper: json.code === 'USER_NOT_FOUND',
        });
        return;
      }

      const memberLabel = formatStaffName(
        json.member.display_name || json.member.email,
        ROLE_META[json.member.role].label
      );

      setMembers((prev) => [...prev, json.member!]);
      if (json.createdNewAuthUser && submittedPassword) {
        setCreatedCredentials({
          name: memberLabel,
          email: json.member.email,
          roleLabel: ROLE_META[json.member.role].label,
          password: submittedPassword,
        });
      }
      setEmail('');
      setDisplayName('');
      setNotes('');
      setPassword('');
      setRole('kasir');

      setFeedback({
        type: 'success',
        text: json.createdNewAuthUser
          ? `Akun baru "${memberLabel}" berhasil dibuat & ditautkan sebagai ${ROLE_META[json.member.role].label}.`
          : `Akun "${memberLabel}" berhasil ditautkan ke ${storeName} sebagai ${ROLE_META[json.member.role].label}.`,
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
    patch: {
      role?: CanonicalStoreRole;
      is_active?: boolean;
      display_name?: string;
      notes?: string;
    }
  ) {
    setFeedback(null);
    const currentLabel = formatStaffName(
      member.display_name || member.email,
      ROLE_META[member.role].label
    );

    if (patch.is_active === false) {
      const confirmed = window.confirm(
        `Nonaktifkan akses akun "${currentLabel}"? Akun ini tidak akan bisa mengakses data toko sampai diaktifkan kembali.`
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

      const updatedLabel = formatStaffName(
        json.member.display_name || json.member.email,
        ROLE_META[json.member.role].label
      );

      if (patch.display_name !== undefined || patch.notes !== undefined) {
        setFeedback({
          type: 'success',
          text: `Nama tampil & profil "${updatedLabel}" berhasil diperbarui.`,
        });
        if (member.user_id === currentUserId) {
          router.refresh();
        }
      } else if (patch.role) {
        setFeedback({
          type: 'success',
          text: `Peran "${updatedLabel}" diubah menjadi ${ROLE_META[json.member.role].label}.`,
        });
      } else if (patch.is_active !== undefined) {
        setFeedback({
          type: 'success',
          text: patch.is_active
            ? `Akses "${updatedLabel}" telah diaktifkan kembali.`
            : `Akses "${updatedLabel}" telah dinonaktifkan.`,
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
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm animate-posh-in ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {feedback.showInviteHelper && (
              <button
                type="button"
                onClick={handleCopyInviteGuide}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedInvite ? 'Panduan Tersalin' : 'Salin Panduan Daftar'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Ringkasan Kredensial Akun Baru (jika mode buat akun langsung aktif) */}
      {createdCredentials && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/75 p-4 text-xs text-emerald-950 space-y-2.5 animate-posh-in">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-emerald-900">
              <KeyRound className="h-4 w-4 text-emerald-700" />
              <span>Kredensial Akun Baru Siap Dibagikan ({createdCredentials.roleLabel})</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCreatedCredentials}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                {copiedCredentials ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCredentials ? 'Tersalin!' : 'Salin Detail Login'}
              </button>
              <button
                type="button"
                onClick={() => setCreatedCredentials(null)}
                className="text-[11px] font-semibold text-emerald-800 underline"
              >
                Tutup
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-white/90 border border-emerald-200/70 p-3">
            <div>
              <p className="text-[10px] text-slate-500">Nama Petugas</p>
              <p className="font-semibold text-slate-900">{createdCredentials.name}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-500">Email Login</p>
              <p className="font-mono text-slate-900">{createdCredentials.email}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-500">Kata Sandi Awal</p>
              <p className="font-mono font-bold text-slate-900">{createdCredentials.password}</p>
            </div>
          </div>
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
                {roleScopeBullets[r].map((point) => (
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-3 text-xs text-slate-700">
              <div className="flex items-start gap-2.5">
                <Info className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                <p className="leading-relaxed">
                  <strong>Alur 2 langkah menautkan Kasir / Produksi:</strong> (1) Minta staf
                  mendaftar akun di <strong>/register</strong> memakai nama lengkap, email, &amp;
                  kata sandi pribadi (<strong>jangan buat toko baru</strong>). (2) Masukkan email
                  tersebut di form ini, pilih perannya, lalu klik{' '}
                  <strong>Tautkan Anggota ke Toko</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyInviteGuide}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 shrink-0"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Panduan Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Salin Panduan Daftar Tim
                  </>
                )}
              </button>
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
            <div className="max-w-md space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="member-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Kata Sandi Awal (Opsional — untuk buat akun baru langsung)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateInitialPassword());
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  <KeyRound className="h-3 w-3" />
                  Acak Sandi
                </button>
              </div>
              <div className="relative">
                <input
                  id="member-password"
                  type={showPassword ? 'text' : 'password'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Kosongkan jika email sudah terdaftar"
                  className={`${inputClass} pr-10`}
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
                    const isEditing = editingMemberId === member.id;
                    const cleanMemberName = formatStaffName(
                      member.display_name || member.email,
                      ROLE_META[member.role].label
                    );

                    return (
                      <tr
                        key={member.id}
                        className={
                          member.is_active ? 'hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-75'
                        }
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-start gap-3">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${
                                ROLE_META[member.role].badgeClass
                              }`}
                            >
                              {getInitials(cleanMemberName)}
                            </span>
                            <div className="min-w-0 flex-1">
                              {isEditing ? (
                                <div className="space-y-2 max-w-xs">
                                  <input
                                    type="text"
                                    value={editDisplayName}
                                    onChange={(e) => setEditDisplayName(e.target.value)}
                                    placeholder="Nama tampil petugas"
                                    className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                                  />
                                  <input
                                    type="text"
                                    value={editNotes}
                                    onChange={(e) => setEditNotes(e.target.value)}
                                    placeholder="Catatan shift / bagian (opsional)"
                                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-emerald-500 focus:outline-none"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleSaveMemberProfile(member)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                      {busy ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Check className="h-3 w-3" />
                                      )}
                                      Simpan
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => setEditingMemberId(null)}
                                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-center gap-2">
                                    <p className="font-semibold text-slate-900 truncate">
                                      {cleanMemberName}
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
                                </>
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
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {!isEditing && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openEditMember(member)}
                                title="Ubah nama tampil & catatan petugas"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <Pencil className="h-3 w-3" />
                                Nama
                              </button>
                            )}
                            {isLastActiveOwner ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 pl-1">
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
                          </div>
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
                const isEditing = editingMemberId === member.id;
                const cleanMemberName = formatStaffName(
                  member.display_name || member.email,
                  ROLE_META[member.role].label
                );

                return (
                  <div
                    key={member.id}
                    className={`p-4 space-y-3 ${member.is_active ? '' : 'bg-slate-50/70 opacity-80'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold ${
                            ROLE_META[member.role].badgeClass
                          }`}
                        >
                          {getInitials(cleanMemberName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="space-y-2">
                              <input
                                type="text"
                                value={editDisplayName}
                                onChange={(e) => setEditDisplayName(e.target.value)}
                                placeholder="Nama tampil petugas"
                                className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                              />
                              <input
                                type="text"
                                value={editNotes}
                                onChange={(e) => setEditNotes(e.target.value)}
                                placeholder="Catatan shift / bagian (opsional)"
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-emerald-500 focus:outline-none"
                              />
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSaveMemberProfile(member)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  Simpan
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setEditingMemberId(null)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600"
                                >
                                  Batal
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5">
                                <p className="font-bold text-slate-900 truncate">
                                  {cleanMemberName}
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
                            </>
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

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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

                      <div className="flex items-center gap-1.5">
                        {!isEditing && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEditMember(member)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Nama
                          </button>
                        )}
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
