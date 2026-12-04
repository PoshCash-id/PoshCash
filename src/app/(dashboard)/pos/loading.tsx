export default function PosLoading() {
  return (
    <div
      className="space-y-4 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Memuat layar Kasir (POS)..."
    >
      {/* Top Status & Quick Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="h-7 w-40 rounded-lg bg-slate-200/80" />
          <div className="h-3.5 w-56 rounded bg-slate-200/60" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-32 rounded-xl bg-slate-200/70" />
          <div className="h-9 w-32 rounded-xl bg-emerald-100/80" />
        </div>
      </div>

      {/* POS Split Layout Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Search, Categories & Product Grid */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="h-10 w-full rounded-xl bg-slate-100" />
            <div className="flex items-center gap-2 overflow-hidden">
              {[0, 1, 2, 3, 4].map((pill) => (
                <div key={pill} className="h-8 w-20 shrink-0 rounded-full bg-slate-100" />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((card) => (
              <div
                key={card}
                className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="h-4 w-16 rounded bg-slate-100" />
                  <div className="h-5 w-12 rounded-md bg-emerald-50" />
                </div>
                <div className="h-4 w-3/4 rounded bg-slate-200/80" />
                <div className="h-5 w-1/2 rounded bg-slate-200/90" />
              </div>
            ))}
          </div>
        </div>

        {/* Right: Cart Panel Skeleton */}
        <div className="lg:col-span-5 xl:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="h-5 w-28 rounded bg-slate-200/80" />
            <div className="h-5 w-16 rounded-full bg-slate-100" />
          </div>
          <div className="space-y-3 py-6">
            <div className="h-12 w-full rounded-xl bg-slate-100" />
            <div className="h-12 w-full rounded-xl bg-slate-100" />
          </div>
          <div className="border-t border-slate-100 pt-4 space-y-2.5">
            <div className="flex justify-between">
              <div className="h-4 w-20 rounded bg-slate-100" />
              <div className="h-4 w-24 rounded bg-slate-200/80" />
            </div>
            <div className="flex justify-between">
              <div className="h-5 w-16 rounded bg-slate-200/80" />
              <div className="h-6 w-28 rounded bg-slate-200/90" />
            </div>
            <div className="h-11 w-full rounded-xl bg-emerald-100/90 mt-2" />
          </div>
        </div>
      </div>
    </div>
  );
}
