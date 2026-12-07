'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  X,
  SlidersHorizontal,
  MessageCircle,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Loader2,
  Clock,
  Send,
} from 'lucide-react';
import {
  CUSTOMIZATION_NEED_OPTIONS,
  TARGET_BUSINESS_OPTIONS,
  buildBusinessCustomizationWhatsAppMessage,
  buildBusinessCustomizationWhatsAppUrl,
  getBusinessProfile,
  type BusinessType,
} from '@/lib/business-profile';
import { readStoreCollection, writeStoreCollection } from '@/lib/enterprise-storage';
import { formatDateTimeWIB } from '@/lib/format';
import type { BusinessCustomizationRequest } from '@/types/enterprise';

interface BusinessCustomizationModalProps {
  open: boolean;
  storeId: string;
  storeName: string;
  userEmail: string;
  currentBusinessType: BusinessType;
  onClose: () => void;
}

const LOCAL_STORAGE_KEY = 'business_customization_requests';

export function BusinessCustomizationModal({
  open,
  storeId,
  storeName,
  userEmail,
  currentBusinessType,
  onClose,
}: BusinessCustomizationModalProps) {
  const currentProfile = getBusinessProfile(currentBusinessType);

  const [targetOption, setTargetOption] = useState<string>(currentProfile.label);
  const [customBusinessName, setCustomBusinessName] = useState('');
  const [selectedNeeds, setSelectedNeeds] = useState<string[]>([
    'Penyesuaian Istilah & Label Menu',
  ]);
  const [notes, setNotes] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const [history, setHistory] = useState<BusinessCustomizationRequest[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState<{
    record: BusinessCustomizationRequest;
    whatsappUrl: string;
    whatsappMessage: string;
    storageMode: 'supabase' | 'local_fallback';
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTargetOption(currentProfile.label);
    setSubmittedRecord(null);
    setError(null);

    let cancelled = false;
    async function loadHistory() {
      const localItems = readStoreCollection<BusinessCustomizationRequest>(
        storeId,
        LOCAL_STORAGE_KEY,
        []
      );
      if (!cancelled) setHistory(localItems);

      try {
        const res = await fetch(
          `/api/store/customization-request?store_id=${encodeURIComponent(storeId)}`,
          { credentials: 'same-origin' }
        );
        const json = (await res.json().catch(() => ({}))) as {
          storageMode?: 'supabase' | 'local_fallback';
          requests?: BusinessCustomizationRequest[];
        };
        if (!cancelled && res.ok && json.storageMode === 'supabase' && json.requests) {
          setHistory(json.requests);
        }
      } catch {
        // Tetap gunakan data lokal jika offline
      }
    }
    void loadHistory();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, storeId, currentProfile.label, onClose]);

  const effectiveTargetBusiness = useMemo(() => {
    if (targetOption === 'Bidang Usaha Lainnya') {
      return customBusinessName.trim() || 'Bidang Usaha Khusus';
    }
    return targetOption;
  }, [targetOption, customBusinessName]);

  if (!open) return null;

  function toggleNeed(need: string) {
    setSelectedNeeds((prev) =>
      prev.includes(need) ? prev.filter((item) => item !== need) : [...prev, need]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (targetOption === 'Bidang Usaha Lainnya' && !customBusinessName.trim()) {
      setError('Mohon tuliskan nama bidang usaha Anda.');
      return;
    }

    if (selectedNeeds.length === 0 && !notes.trim()) {
      setError('Pilih minimal satu kebutuhan penyesuaian atau isi catatan tambahan.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/store/customization-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: storeId,
          current_business_type: currentBusinessType,
          target_business_type: effectiveTargetBusiness,
          requested_needs: selectedNeeds,
          notes: notes.trim() || null,
          contact_phone: contactPhone.trim() || null,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        storageMode?: 'supabase' | 'local_fallback';
        request?: BusinessCustomizationRequest;
        error?: string;
      };

      const record: BusinessCustomizationRequest = json.request ?? {
        id: `req-${Date.now()}`,
        store_id: storeId,
        current_business_type: currentBusinessType,
        target_business_type: effectiveTargetBusiness,
        requested_needs: selectedNeeds,
        notes: notes.trim() || null,
        contact_phone: contactPhone.trim() || null,
        status: 'submitted',
        created_by_email: userEmail,
        created_at: new Date().toISOString(),
      };

      if (!res.ok && json.error) {
        setError(json.error);
        return;
      }

      const mode = json.storageMode ?? 'local_fallback';
      const nextHistory = [record, ...history.filter((h) => h.id !== record.id)].slice(0, 20);
      setHistory(nextHistory);
      if (mode === 'local_fallback') {
        writeStoreCollection(storeId, LOCAL_STORAGE_KEY, nextHistory);
      }

      const waParams = {
        storeName,
        storeId,
        userEmail,
        currentBusinessLabel: currentProfile.label,
        targetBusiness: effectiveTargetBusiness,
        needs: selectedNeeds,
        notes: notes.trim(),
        contactPhone: contactPhone.trim() || undefined,
      };
      const whatsappUrl = buildBusinessCustomizationWhatsAppUrl(waParams);
      const whatsappMessage = buildBusinessCustomizationWhatsAppMessage(waParams);

      setSubmittedRecord({
        record,
        whatsappUrl,
        whatsappMessage,
        storageMode: mode,
      });
    } catch {
      // Tetap susun pesan WhatsApp agar pengguna tidak terblokir gangguan jaringan
      const waParams = {
        storeName,
        storeId,
        userEmail,
        currentBusinessLabel: currentProfile.label,
        targetBusiness: effectiveTargetBusiness,
        needs: selectedNeeds,
        notes: notes.trim(),
        contactPhone: contactPhone.trim() || undefined,
      };
      const record: BusinessCustomizationRequest = {
        id: `req-${Date.now()}`,
        store_id: storeId,
        current_business_type: currentBusinessType,
        target_business_type: effectiveTargetBusiness,
        requested_needs: selectedNeeds,
        notes: notes.trim() || null,
        contact_phone: contactPhone.trim() || null,
        status: 'submitted',
        created_by_email: userEmail,
        created_at: new Date().toISOString(),
      };
      const nextHistory = [record, ...history].slice(0, 20);
      setHistory(nextHistory);
      writeStoreCollection(storeId, LOCAL_STORAGE_KEY, nextHistory);

      setSubmittedRecord({
        record,
        whatsappUrl: buildBusinessCustomizationWhatsAppUrl(waParams),
        whatsappMessage: buildBusinessCustomizationWhatsAppMessage(waParams),
        storageMode: 'local_fallback',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyMessage(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch {
      // Abaikan jika clipboard dibatasi browser
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4 overflow-y-auto print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="business-customization-modal-title"
    >
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-posh-in my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="business-customization-modal-title"
                className="text-base font-bold text-slate-900"
              >
                Request Penyesuaian Bidang Usaha
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sampaikan kebutuhan alur, istilah, atau format laporan khusus agar tim PoshCash
                dapat menyesuaikan sistem untuk usaha Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup modal request penyesuaian"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 max-h-[78vh] overflow-y-auto thin-scrollbar space-y-4">
          {/* Info Toko & Toggle Riwayat */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs">
            <div className="min-w-0">
              <span className="text-slate-500">Toko: </span>
              <strong className="text-slate-800">{storeName}</strong>
              <span className="mx-1.5 text-slate-300">&bull;</span>
              <span className="text-slate-500">Profil saat ini: </span>
              <span className="font-semibold text-emerald-700">{currentProfile.label}</span>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-emerald-700"
              >
                <Clock className="h-3 w-3" />
                {showHistory ? 'Kembali ke Form' : `Riwayat (${history.length})`}
              </button>
            )}
          </div>

          {showHistory ? (
            <div className="space-y-2.5">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200/90 bg-white p-3.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{item.target_business_type}</span>
                    <span className="text-[11px] text-slate-500">
                      {formatDateTimeWIB(item.created_at)}
                    </span>
                  </div>
                  {item.requested_needs.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.requested_needs.map((need) => (
                        <span
                          key={need}
                          className="rounded-md bg-emerald-50 border border-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800"
                        >
                          {need}
                        </span>
                      ))}
                    </div>
                  )}
                  {item.notes && <p className="text-slate-600 leading-relaxed">{item.notes}</p>}
                </div>
              ))}
            </div>
          ) : submittedRecord ? (
            /* Konfirmasi & Tombol WhatsApp Admin */
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-emerald-900">
                      Request Penyesuaian Siap Dikirim
                    </p>
                    <p className="text-xs text-emerald-800/90 mt-0.5 leading-relaxed">
                      Ringkasan kebutuhan Anda telah dicatat. Klik tombol di bawah untuk langsung
                      mengirimkan detail ini ke WhatsApp Admin PoshCash.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Pratinjau Pesan WhatsApp
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyMessage(submittedRecord.whatsappMessage)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedMsg ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-slate-500" />
                        Salin Pesan
                      </>
                    )}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed max-h-48 overflow-y-auto thin-scrollbar">
                  {submittedRecord.whatsappMessage}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedRecord(null);
                    setNotes('');
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Buat Request Lain
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Tutup
                  </button>
                  <a
                    href={submittedRecord.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Kirim via WhatsApp Admin
                  </a>
                </div>
              </div>
            </div>
          ) : (
            /* Form Input Ringkas */
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="custom-target-biz"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Bidang Usaha <span className="text-red-500">*</span>
                  </label>
                  <select
                    id="custom-target-biz"
                    value={targetOption}
                    onChange={(e) => setTargetOption(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  >
                    {TARGET_BUSINESS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="custom-contact-phone"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    No. WhatsApp / PIC{' '}
                    <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    id="custom-contact-phone"
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="Contoh: 0812-3456-7890"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              </div>

              {targetOption === 'Bidang Usaha Lainnya' && (
                <div>
                  <label
                    htmlFor="custom-biz-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Sebutkan Bidang Usaha Anda <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="custom-biz-name"
                    type="text"
                    required
                    value={customBusinessName}
                    onChange={(e) => setCustomBusinessName(e.target.value)}
                    placeholder="Contoh: Laundry, Salon, Klinik Kecantikan, Toko Bangunan..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                  />
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Kebutuhan Alur / Istilah / Laporan Khusus
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {CUSTOMIZATION_NEED_OPTIONS.map((need) => {
                    const active = selectedNeeds.includes(need);
                    return (
                      <button
                        key={need}
                        type="button"
                        onClick={() => toggleNeed(need)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {need}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Catatan Tambahan / Contoh Kebutuhan
                </label>
                <textarea
                  id="custom-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Jelaskan singkat istilah yang diinginkan, alur khusus (mis. multi-gudang, komisi, cetak surat jalan), atau format Excel/laporan tertentu..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-400">
                  PoshCash &middot; by AlTech05
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Siapkan &amp; Kirim ke WA Admin
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
