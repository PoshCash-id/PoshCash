import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'POS UMKM — Sistem Kasir, Stok & Keuangan',
  description: 'Aplikasi web Point of Sale (POS) multi-tenant untuk UMKM kuliner dan retail.',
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
