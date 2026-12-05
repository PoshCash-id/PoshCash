export default function SettingsLoading() {
  return (
    <div
      className="space-y-6 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="Memuat Pengaturan Toko..."
    >
      <div className="space-y-2">
        <div className="h-7 w-64 rounded-lg bg-slate-200/80" />
        <div className="h-4 w-96 max-w-full rounded-md bg-slate-200/60" />
      </div>

      {/* Subscription Summary Card Skeleton */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-100/80 shrink-0" />
          <div className="space-y-2">
            <div className="h-4 w-44 rounded bg-slate-200/80" />
            <div className="h-3 w-64 max-w-full rounded bg-slate-100" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-28 rounded-xl bg-slate-100" />
          <div className="h-9 w-36 rounded-xl bg-emerald-100/80" />
        </div>
      </div>

      {/* Form + Live Preview Split Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/90 p-5 space-y-4">
          <div className="h-5 w-48 rounded bg-slate-200/80" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="h-10 rounded-xl bg-slate-100" />
            <div className="h-10 rounded-xl bg-slate-100" />
          </div>
          <div className="h-16 rounded-xl bg-slate-100" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="h-10 rounded-xl bg-slate-100" />
            <div className="h-10 rounded-xl bg-slate-100" />
          </div>
          <div className="h-16 rounded-xl bg-slate-100" />
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-32 rounded bg-slate-200/80" />
            <div className="h-7 w-36 rounded-lg bg-slate-100" />
          </div>
          <div className="h-72 rounded-xl bg-slate-100/80" />
        </div>
      </div>
    </div>
  );
}
