export default function IngredientsLoading() {
  return (
    <div
      className="space-y-5 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Memuat Bahan Baku dan Produksi..."
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-64 rounded-lg bg-slate-200/80" />
          <div className="h-4 w-80 max-w-full rounded-md bg-slate-200/60" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-10 w-36 rounded-xl bg-slate-200/70" />
          <div className="h-10 w-40 rounded-xl bg-emerald-100/80" />
        </div>
      </div>

      {/* Tab Switcher Skeleton */}
      <div className="h-11 w-80 max-w-full rounded-2xl bg-white border border-slate-200/90" />

      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white border border-slate-200/90 p-4 space-y-2.5"
          >
            <div className="h-3.5 w-28 rounded bg-slate-200/80" />
            <div className="h-7 w-32 rounded bg-slate-200/90" />
            <div className="h-3 w-24 rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Table Skeleton */}
      <div className="rounded-2xl bg-white border border-slate-200/90 overflow-hidden divide-y divide-slate-100">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="space-y-1.5 flex-1">
              <div className="h-4 w-44 rounded bg-slate-200/80" />
              <div className="h-3 w-32 rounded bg-slate-100" />
            </div>
            <div className="hidden sm:block h-5 w-28 rounded bg-slate-100" />
            <div className="h-6 w-24 rounded-full bg-slate-200/70" />
          </div>
        ))}
      </div>
    </div>
  );
}
