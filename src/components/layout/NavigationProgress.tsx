'use client';

import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

interface NavigationProgressContextValue {
  /** Path tujuan yang baru saja diklik user (sebelum halaman baru selesai dimuat). */
  pendingHref: string | null;
  /** True saat perpindahan halaman sedang berlangsung. */
  isNavigating: boolean;
  /** Memicu progress bar dan state aktif instan secara manual bila dibutuhkan. */
  startNavigation: (href: string) => void;
}

const NavigationProgressContext = createContext<NavigationProgressContextValue>({
  pendingHref: null,
  isNavigating: false,
  startNavigation: () => {},
});

export function useNavigationProgress() {
  return useContext(NavigationProgressContext);
}

function normalizePathname(href: string): string {
  try {
    const parsed = new URL(href, 'http://localhost');
    const clean = parsed.pathname.replace(/\/+$/, '');
    return clean || '/';
  } catch {
    const withoutQuery = href.split(/[?#]/)[0] ?? '/';
    const clean = withoutQuery.replace(/\/+$/, '');
    return clean || '/';
  }
}

/**
 * Watcher kecil di dalam <Suspense> untuk mendeteksi perubahan pathname & searchParams
 * tanpa memaksa halaman static/SSR keluar dari optimasi Next.js.
 */
function RouteCompleteWatcher({ onRouteChange }: { onRouteChange: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    onRouteChange();
  }, [pathname, searchKey, onRouteChange]);

  return null;
}

export function NavigationProgressProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  const trickleTimerRef = useRef<number | null>(null);
  const rampTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const isNavigatingRef = useRef(false);
  const pendingHrefRef = useRef<string | null>(null);

  const clearAllTimers = useCallback(() => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (rampTimerRef.current !== null) {
      window.clearTimeout(rampTimerRef.current);
      rampTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const finishNavigation = useCallback(() => {
    if (!isNavigatingRef.current) {
      setPendingHref(null);
      return;
    }
    isNavigatingRef.current = false;
    pendingHrefRef.current = null;
    clearAllTimers();
    setPendingHref(null);
    setProgress(100);

    finishTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      resetTimerRef.current = window.setTimeout(() => {
        setProgress(0);
      }, 220);
    }, 180);
  }, [clearAllTimers]);

  const startNavigation = useCallback(
    (href: string) => {
      if (typeof window === 'undefined') return;

      let targetUrl: URL;
      try {
        targetUrl = new URL(href, window.location.origin);
      } catch {
        return;
      }

      if (targetUrl.origin !== window.location.origin) return;

      const targetPath = normalizePathname(targetUrl.pathname);
      const currentPath = normalizePathname(window.location.pathname);

      // Abaikan klik pada URL yang sama persis atau duplikat pemicu untuk tujuan yang sama
      if (targetPath === currentPath && targetUrl.search === window.location.search) {
        return;
      }
      if (isNavigatingRef.current && pendingHrefRef.current === targetPath) {
        return;
      }

      clearAllTimers();
      isNavigatingRef.current = true;
      pendingHrefRef.current = targetPath;
      setPendingHref(targetPath);
      setVisible(true);
      setProgress(18);

      // Lonjakan awal singkat agar terasa responsif seketika
      rampTimerRef.current = window.setTimeout(() => {
        setProgress((prev) => (prev < 42 ? 42 : prev));
      }, 50);

      // Trickle halus mendekati 88% selama menunggu response server
      trickleTimerRef.current = window.setInterval(() => {
        setProgress((prev) => {
          if (prev >= 88) return prev;
          const remaining = 88 - prev;
          return Math.min(88, prev + Math.max(1.5, remaining * 0.16));
        });
      }, 200);

      // Pengaman jika navigasi dibatalkan atau gagal di jaringan
      safetyTimerRef.current = window.setTimeout(() => {
        finishNavigation();
      }, 12000);
    },
    [clearAllTimers, finishNavigation]
  );

  // Selesaikan otomatis bila pathname berubah (pengaman tambahan di luar Suspense)
  useEffect(() => {
    finishNavigation();
  }, [pathname, finishNavigation]);

  // Intersep klik pada seluruh internal <Link> / <a> agar progress bar konsisten di semua halaman
  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;

      const rawHref = anchor.getAttribute('href');
      if (!rawHref) return;
      if (
        rawHref.startsWith('#') ||
        rawHref.startsWith('mailto:') ||
        rawHref.startsWith('tel:') ||
        rawHref.startsWith('javascript:') ||
        anchor.hasAttribute('download')
      ) {
        return;
      }

      const linkTarget = anchor.getAttribute('target');
      if (linkTarget && linkTarget !== '_self') return;

      startNavigation(anchor.href);
    }

    document.addEventListener('click', handleDocumentClick, true);
    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
    };
  }, [startNavigation]);

  // Bersihkan timer saat unmount
  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  return (
    <NavigationProgressContext.Provider
      value={{
        pendingHref,
        isNavigating: pendingHref !== null,
        startNavigation,
      }}
    >
      <Suspense fallback={null}>
        <RouteCompleteWatcher onRouteChange={finishNavigation} />
      </Suspense>

      {/* Progress bar tipis di bagian paling atas layar */}
      <div
        aria-hidden="true"
        className={`fixed inset-x-0 top-0 z-[70] h-[3px] pointer-events-none transition-opacity duration-200 print:hidden ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className="h-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-500 shadow-[0_0_8px_rgba(16,185,129,0.55)] transition-[width] duration-200 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>

      {children}
    </NavigationProgressContext.Provider>
  );
}
