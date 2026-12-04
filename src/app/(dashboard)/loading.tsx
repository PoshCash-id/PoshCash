export default function DashboardLoading() {
  return (
    <div
      className="space-y-6 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Memuat halaman..."
    >
      {/* Header & Action Buttons Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-52 rounded-lg bg-slate-200/80" />
          <div className="h-4 w-72 max-w-full rounded-md bg-slate-200/60" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-10 w-32 rounded-xl bg-slate-200/70" />
          <div className="h-10 w-36 rounded-xl bg-emerald-100/80" />
        </div>
      </div>

      {/* KPI Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded bg-slate-200/80" />
              <div className="h-4 w-4 rounded bg-slate-200/70" />
            </div>
            <div className="h-7 w-32 rounded-md bg-slate-200/90" />
            <div className="h-3 w-28 rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Filter & Table Card Skeleton */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="h-9 w-64 max-w-full rounded-xl bg-slate-100" />
          <div className="flex items-center gap-2">
            <div className="h-9 w-28 rounded-xl bg-slate-100" />
            <div className="h-9 w-24 rounded-xl bg-slate-100" />
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="h-9 w-9 shrink-0 rounded-xl bg-slate-100" />
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="h-4 w-44 max-w-[70%] rounded bg-slate-200/80" />
                  <div className="h-3 w-28 max-w-[50%] rounded bg-slate-100" />
                </div>
              </div>
              <div className="hidden sm:block h-4 w-24 rounded bg-slate-100" />
              <div className="h-6 w-20 rounded-lg bg-slate-200/70" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
