'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  X,
  Clock,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
  Unlock,
} from 'lucide-react';
import { formatDateTimeWIB, formatRupiah } from '@/lib/format';
import { formatStaffName } from '@/lib/staff-name';
import type {
  CashierShift,
  CashierShiftMovement,
  ShiftLiveSummary,
} from '@/types/database';

interface ShiftModalProps {
  storeId: string;
  onClose: () => void;
  onShiftChanged: (activeShift: CashierShift | null) => void;
}

export function ShiftModal({ storeId, onClose, onShiftChanged }: ShiftModalProps) {
  const [loading, setLoading] = useState(true);
  const [activeShift, setActiveShift] = useState<CashierShift | null>(null);
  const [summary, setSummary] = useState<ShiftLiveSummary | null>(null);
  const [movements, setMovements] = useState<CashierShiftMovement[]>([]);
  const [shifts, setShifts] = useState<CashierShift[]>([]);
  const [role, setRole] = useState<string>('kasir');

  // Open shift form
  const [openingCash, setOpeningCash] = useState('0');
  const [openNotes, setOpenNotes] = useState('');
  const [opening, setOpening] = useState(false);

  // Cash movement form
  const [movType, setMovType] = useState<'cash_in' | 'cash_out'>('cash_out');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');
  const [addingMov, setAddingMov] = useState(false);

  // Close shift form
  const [actualCash, setActualCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [closing, setClosing] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  async function fetchShiftData() {
    setLoading(true);
    try {
      const res = await fetch(`/api/shifts?store_id=${encodeURIComponent(storeId)}`, {
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => ({}))) as {
        activeShift?: CashierShift | null;
        activeSummary?: ShiftLiveSummary | null;
        activeMovements?: CashierShiftMovement[];
        shifts?: CashierShift[];
        role?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal memuat data shift.' });
        return;
      }
      const current = json.activeShift ?? null;
      setActiveShift(current);
      setSummary(json.activeSummary ?? null);
      setMovements(json.activeMovements ?? []);
      setShifts(json.shifts ?? []);
      setRole(json.role ?? 'kasir');
      onShiftChanged(current);
    } catch {
      setFeedback({ type: 'error', text: 'Gangguan jaringan saat memuat shift.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchShiftData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  async function handleOpenShift(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setOpening(true);
    try {
      const res = await fetch('/api/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          opening_cash: Math.max(0, Number(openingCash) || 0),
          notes: openNotes.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal membuka shift.' });
        return;
      }
      setOpeningCash('0');
      setOpenNotes('');
      setFeedback({ type: 'success', text: 'Shift kasir berhasil dibuka.' });
      await fetchShiftData();
    } finally {
      setOpening(false);
    }
  }

  async function handleAddMovement(e: FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    setFeedback(null);
    setAddingMov(true);
    try {
      const res = await fetch(`/api/shifts/${activeShift.id}/movements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          movement_type: movType,
          amount: Number(movAmount) || 0,
          reason: movReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal mencatat kas laci.' });
        return;
      }
      setMovAmount('');
      setMovReason('');
      setFeedback({
        type: 'success',
        text: movType === 'cash_in' ? 'Kas masuk laci berhasil dicatat.' : 'Kas keluar laci berhasil dicatat.',
      });
      await fetchShiftData();
    } finally {
      setAddingMov(false);
    }
  }

  async function handleCloseShift(e: FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    if (actualCash.trim() === '') {
      setFeedback({ type: 'error', text: 'Masukkan jumlah uang tunai aktual hasil hitung laci.' });
      return;
    }
    setFeedback(null);
    setClosing(true);
    try {
      const res = await fetch(`/api/shifts/${activeShift.id}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          actual_cash: Number(actualCash),
          notes: closeNotes.trim() || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setFeedback({ type: 'error', text: json.error || 'Gagal menutup shift.' });
        return;
      }
      setActualCash('');
      setCloseNotes('');
      setFeedback({ type: 'success', text: 'Shift kasir berhasil ditutup & direkap.' });
      await fetchShiftData();
    } finally {
      setClosing(false);
    }
  }

  const expectedCash = Number(summary?.expected_cash ?? activeShift?.opening_cash ?? 0);
  const parsedActual = actualCash.trim() === '' ? null : Number(actualCash);
  const liveVariance = parsedActual !== null && Number.isFinite(parsedActual) ? parsedActual - expectedCash : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Shift Kasir &amp; Rekap Laci Tunai
              </h2>
              <p className="text-xs text-slate-500">
                {role === 'owner'
                  ? 'Kelola shift Anda & pantau seluruh rekap shift kasir toko.'
                  : 'Catat modal awal, kas laci, dan tutup shift harian Anda.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {feedback && (
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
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
                className="font-semibold underline"
              >
                Tutup
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
              Memuat data shift...
            </div>
          ) : !activeShift ? (
            /* Form Buka Shift */
            <form
              onSubmit={handleOpenShift}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-emerald-800">
                <Unlock className="h-4 w-4" />
                <h3 className="text-sm font-bold">Buka Shift Kasir Baru</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Modal Awal Laci Tunai (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    required
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Shift (Opsional)
                  </label>
                  <input
                    type="text"
                    value={openNotes}
                    onChange={(e) => setOpenNotes(e.target.value)}
                    placeholder="Contoh: Shift Pagi"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={opening}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {opening && <Loader2 className="h-4 w-4 animate-spin" />}
                  Buka Shift Sekarang
                </button>
              </div>
            </form>
          ) : (
            /* Panel Shift Aktif */
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                      Shift Aktif
                    </span>
                    <p className="text-xs text-slate-600 mt-1">
                      Dibuka: <strong>{formatDateTimeWIB(activeShift.opened_at)}</strong> &bull;{' '}
                      {summary?.transaction_count ?? 0} transaksi selesai
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">Ekspektasi Kas Tunai di Laci</p>
                    <p className="text-lg font-bold text-emerald-700 tabular-nums">
                      {formatRupiah(expectedCash)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Modal Awal</p>
                    <p className="font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatRupiah(summary?.opening_cash ?? activeShift.opening_cash)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Penjualan Tunai</p>
                    <p className="font-bold text-emerald-700 tabular-nums mt-0.5">
                      +{formatRupiah(summary?.cash_sales_total ?? 0)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Non-Tunai</p>
                    <p className="font-bold text-blue-700 tabular-nums mt-0.5">
                      {formatRupiah(summary?.non_cash_sales_total ?? 0)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Kas Masuk</p>
                    <p className="font-bold text-emerald-700 tabular-nums mt-0.5">
                      +{formatRupiah(summary?.cash_in_total ?? 0)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Kas Keluar</p>
                    <p className="font-bold text-red-600 tabular-nums mt-0.5">
                      -{formatRupiah(summary?.cash_out_total ?? 0)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Catat Kas Masuk / Keluar Laci */}
              <form
                onSubmit={handleAddMovement}
                className="rounded-2xl border border-slate-200 p-4 space-y-3"
              >
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Catat Kas Masuk / Keluar Laci
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-3">
                    <select
                      value={movType}
                      onChange={(e) => setMovType(e.target.value as 'cash_in' | 'cash_out')}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800"
                    >
                      <option value="cash_out">Kas Keluar (-)</option>
                      <option value="cash_in">Kas Masuk (+)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="number"
                      min="1"
                      required
                      value={movAmount}
                      onChange={(e) => setMovAmount(e.target.value)}
                      placeholder="Nominal (Rp)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      required
                      value={movReason}
                      onChange={(e) => setMovReason(e.target.value)}
                      placeholder="Misal: Beli es batu / tambah uang receh"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={addingMov}
                      className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {addingMov ? '...' : 'Catat'}
                    </button>
                  </div>
                </div>

                {movements.length > 0 && (
                  <div className="pt-2 space-y-1.5 border-t border-slate-100">
                    {movements.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between text-xs text-slate-700"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {m.movement_type === 'cash_in' ? (
                            <ArrowDownCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <ArrowUpCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                          )}
                          <span className="truncate">{m.reason}</span>
                        </div>
                        <span
                          className={`font-semibold tabular-nums shrink-0 ${
                            m.movement_type === 'cash_in' ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {m.movement_type === 'cash_in' ? '+' : '-'}
                          {formatRupiah(m.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              {/* Form Tutup Shift */}
              <form
                onSubmit={handleCloseShift}
                className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-amber-900">
                  <Lock className="h-4 w-4" />
                  <h3 className="text-sm font-bold">Tutup Shift &amp; Hitung Uang Aktual</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Uang Tunai Aktual di Laci (Rp) <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={actualCash}
                      onChange={(e) => setActualCash(e.target.value)}
                      placeholder="Masukkan total uang fisik"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Penutupan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={closeNotes}
                      onChange={(e) => setCloseNotes(e.target.value)}
                      placeholder="Keterangan selisih / serah terima"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                </div>

                {liveVariance !== null && (
                  <div
                    className={`rounded-xl border px-3.5 py-2 text-xs font-semibold flex items-center justify-between tabular-nums ${
                      liveVariance === 0
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : liveVariance > 0
                        ? 'border-blue-200 bg-blue-50 text-blue-800'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    <span>
                      Selisih Kas (Aktual - Ekspektasi):{' '}
                      {liveVariance === 0 ? 'Pas (Rp0)' : liveVariance > 0 ? 'Lebih' : 'Kurang'}
                    </span>
                    <span>
                      {liveVariance > 0 ? '+' : ''}
                      {formatRupiah(liveVariance)}
                    </span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={closing}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                  >
                    {closing && <Loader2 className="h-4 w-4 animate-spin" />}
                    Tutup Shift &amp; Simpan Rekap
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Riwayat Shift */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Riwayat Shift Kasir ({shifts.length})
            </h3>
            {shifts.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada riwayat shift tercatat.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2 font-semibold">Kasir &amp; Waktu</th>
                      <th className="px-3 py-2 font-semibold text-right">Modal</th>
                      <th className="px-3 py-2 font-semibold text-right">Ekspektasi</th>
                      <th className="px-3 py-2 font-semibold text-right">Aktual</th>
                      <th className="px-3 py-2 font-semibold text-right">Selisih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shifts.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-slate-900">
                            {formatStaffName(s.cashier_name, 'Kasir')}{' '}
                            <span
                              className={`ml-1 rounded px-1.5 py-0.5 text-[10px] ${
                                s.status === 'open'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {s.status === 'open' ? 'Aktif' : 'Ditutup'}
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatDateTimeWIB(s.opened_at)}
                            {s.closed_at ? ` — ${formatDateTimeWIB(s.closed_at)}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(s.opening_cash)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(s.expected_cash)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {s.actual_cash !== null ? formatRupiah(s.actual_cash) : '-'}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                            s.variance === null
                              ? 'text-slate-400'
                              : Number(s.variance) === 0
                              ? 'text-emerald-700'
                              : Number(s.variance) > 0
                              ? 'text-blue-700'
                              : 'text-red-600'
                          }`}
                        >
                          {s.variance !== null
                            ? `${Number(s.variance) > 0 ? '+' : ''}${formatRupiah(s.variance)}`
                            : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
