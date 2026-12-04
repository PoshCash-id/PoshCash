import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PoshCash — Sistem Kasir, Stok & Keuangan',
  description:
    'PoshCash — Aplikasi web Point of Sale (POS), stok, dan keuangan multi-tenant untuk UMKM kuliner dan retail.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="antialiased">{children}</body>
    </html>
  );
}
