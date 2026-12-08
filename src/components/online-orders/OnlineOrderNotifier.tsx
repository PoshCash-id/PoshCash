'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BellRing, Volume2, VolumeX, Play, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  isAudioUnlocked,
  playOnlineOrderChime,
  unlockOrderAudio,
} from '@/lib/online-order-sound';
import type { CanonicalStoreRole } from '@/types/database';

interface OnlineOrderNotifierProps {
  storeId: string;
  role: CanonicalStoreRole;
  onIncomingCountChange?: (count: number) => void;
}

const CHIME_INTERVAL_MS = 15000;
const FALLBACK_POLL_MS = 45000;

function getMuteStorageKey(storeId: string): string {
  return `poshcash:v1:${storeId}:online_order_muted`;
}

export const ONLINE_ORDERS_SYNC_EVENT = 'warsita:online-orders-updated';

export function emitOnlineOrdersSync() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ONLINE_ORDERS_SYNC_EVENT));
  }
}

export function OnlineOrderNotifier({
  storeId,
  role,
  onIncomingCountChange,
}: OnlineOrderNotifierProps) {
  const isEligible = role === 'owner' || role === 'kasir';

  const [incomingCount, setIncomingCount] = useState(0);
  const [audioReady, setAudioReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [latestBanner, setLatestBanner] = useState<string | null>(null);
  const [migrationMissing, setMigrationMissing] = useState(false);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const audioReadyRef = useRef(audioReady);
  audioReadyRef.current = audioReady;

  // Muat preferensi mute terisolasi per store_id dari localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem(getMuteStorageKey(storeId));
    setMuted(saved === '1');
    setAudioReady(isAudioUnlocked());
  }, [storeId]);

  const syncIncomingCount = useCallback(async () => {
    if (!isEligible) return;
    try {
      const res = await fetch(
        `/api/online-orders?store_id=${encodeURIComponent(storeId)}&count_only=1`,
        { credentials: 'same-origin' }
      );
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        incomingCount?: number;
        migrationMissing?: boolean;
      };
      if (json.migrationMissing) {
        setMigrationMissing(true);
        return;
      }
      setMigrationMissing(false);
      const nextCount = Number(json.incomingCount ?? 0);
      setIncomingCount(nextCount);
      onIncomingCountChange?.(nextCount);
      if (nextCount === 0) {
        setLatestBanner(null);
      }
    } catch {
      // Abaikan error jaringan sementara; akan dicoba lagi saat tab aktif / interval
    }
  }, [isEligible, storeId, onIncomingCountChange]);

  // Unlock AudioContext otomatis pada klik pertama user di halaman
  useEffect(() => {
    if (!isEligible) return;
    function handleFirstGesture() {
      if (audioReadyRef.current) return;
      void unlockOrderAudio().then((ok) => {
        if (ok) setAudioReady(true);
      });
    }
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    return () => window.removeEventListener('pointerdown', handleFirstGesture);
  }, [isEligible]);

  // Sync awal + Supabase Realtime + visibilitychange + custom sync event + fallback polling
  useEffect(() => {
    if (!isEligible) return;

    void syncIncomingCount();

    const supabase = createClient();
    const channel = supabase
      .channel(`online-orders-${storeId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'online_orders',
          filter: `store_id=eq.${storeId}`,
        },
        (payload) => {
          void syncIncomingCount();

          if (payload.eventType === 'INSERT') {
            const rec = payload.new as {
              status?: string;
              channel?: string;
              external_order_id?: string;
              customer_name?: string | null;
            };
            if (rec?.status === 'incoming') {
              const ch = (rec.channel ?? 'ONLINE').toUpperCase();
              const label = rec.customer_name
                ? `${ch} #${rec.external_order_id ?? ''} (${rec.customer_name})`
                : `${ch} #${rec.external_order_id ?? ''}`;
              setLatestBanner(`Order masuk baru: ${label}`);
              if (!mutedRef.current) {
                void playOnlineOrderChime().then((played) => {
                  if (played) setAudioReady(true);
                });
              }
            }
          }
        }
      )
      .subscribe();

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void syncIncomingCount();
      }
    }

    function handleCustomSync() {
      void syncIncomingCount();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener(ONLINE_ORDERS_SYNC_EVENT, handleCustomSync);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncIncomingCount();
      }
    }, FALLBACK_POLL_MS);

    return () => {
      void supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener(ONLINE_ORDERS_SYNC_EVENT, handleCustomSync);
      window.clearInterval(pollTimer);
    };
  }, [isEligible, storeId, syncIncomingCount]);

  // Bunyi berkala tiap ~15 detik selama masih ada order status 'incoming' & tidak di-mute
  useEffect(() => {
    if (!isEligible || incomingCount <= 0 || muted) return;

    const chimeTimer = window.setInterval(() => {
      if (mutedRef.current) return;
      void playOnlineOrderChime().then((played) => {
        if (played) setAudioReady(true);
      });
    }, CHIME_INTERVAL_MS);

    return () => window.clearInterval(chimeTimer);
  }, [isEligible, incomingCount, muted]);

  if (!isEligible || migrationMissing) return null;

  async function handleEnableOrTestSound() {
    const unlocked = await unlockOrderAudio();
    setAudioReady(unlocked);
    if (muted) {
      setMuted(false);
      window.localStorage.setItem(getMuteStorageKey(storeId), '0');
    }
    await playOnlineOrderChime();
  }

  function handleToggleMute() {
    setMuted((prev) => {
      const next = !prev;
      window.localStorage.setItem(getMuteStorageKey(storeId), next ? '1' : '0');
      return next;
    });
  }

  return (
    <div className="mb-4 space-y-2.5 print:hidden">
      {/* Bar Kontrol Suara Notifikasi Ringkas */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2 text-xs shadow-xs">
        <div className="flex items-center gap-2 text-slate-700">
          <BellRing
            className={`h-4 w-4 shrink-0 ${
              incomingCount > 0 ? 'text-amber-600 animate-bounce' : 'text-emerald-600'
            }`}
          />
          <span className="font-semibold">Notifikasi Order Online:</span>
          {muted ? (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
              Dibisukan
            </span>
          ) : audioReady ? (
            <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              Suara Aktif (Bel tiap 15 dtk bila ada order)
            </span>
          ) : (
            <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              Klik &quot;Aktifkan Suara&quot; agar bel otomatis berbunyi
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleEnableOrTestSound}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <Play className="h-3 w-3" />
            {audioReady ? 'Tes Suara' : 'Aktifkan Suara'}
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              muted
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {muted ? 'Bunyikan' : 'Bisukan'}
          </button>
        </div>
      </div>

      {/* Banner Mencolok Saat Ada Order Online Baru Masuk */}
      {incomingCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-amber-950 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white font-extrabold text-sm tabular-nums">
              {incomingCount}
            </span>
            <div>
              <p className="text-sm font-bold">
                {incomingCount} Order Online Baru Menunggu Konfirmasi!
              </p>
              <p className="text-xs text-amber-800">
                {latestBanner || 'Segera buka antrean Order Online untuk menerima atau menolak pesanan.'}
              </p>
            </div>
          </div>

          <Link
            href="/online-orders"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 shrink-0"
          >
            Buka Order Online
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
