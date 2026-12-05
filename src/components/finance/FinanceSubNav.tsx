'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  TrendingUp,
  FileSpreadsheet,
  BookOpen,
  Scale,
  ArrowLeftRight,
  ListTree,
  Loader2,
  ReceiptText,
  CreditCard,
} from 'lucide-react';
import { useNavigationProgress } from '@/components/layout/NavigationProgress';

export const FINANCE_SUBMENU = [
  { href: '/finance', label: 'Laba Rugi', icon: TrendingUp },
  { href: '/finance/balance-sheet', label: 'Neraca', icon: Scale },
  { href: '/finance/receivables', label: 'Piutang (A/R)', icon: ReceiptText },
  { href: '/finance/payables', label: 'Hutang (A/P)', icon: CreditCard },
  { href: '/finance/accounts', label: 'Daftar Akun (COA)', icon: ListTree },
  { href: '/finance/journals', label: 'Jurnal Manual', icon: FileSpreadsheet },
  { href: '/finance/ledger', label: 'Buku Besar', icon: BookOpen },
  { href: '/finance/cash-flow', label: 'Arus Kas', icon: ArrowLeftRight },
];

export function FinanceSubNav() {
  const pathname = usePathname();
  const { pendingHref, startNavigation } = useNavigationProgress();
  const activePath = pendingHref ?? pathname;

  return (
    <div className="print:hidden overflow-x-auto no-scrollbar pb-1">
      <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200/90 bg-white p-1 shadow-2xs min-w-max">
        {FINANCE_SUBMENU.map((item) => {
          const Icon = item.icon;
          const active = activePath === item.href;
          const isPending = pendingHref === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => startNavigation(item.href)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
              }`}
            >
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Icon className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
