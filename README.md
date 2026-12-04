# POS Web App (UMKM Kuliner & Retail)

Aplikasi web Point of Sale (POS) full-stack multi-tenant berbasis **Next.js (App Router, TypeScript, Tailwind CSS)** dan **Supabase (PostgreSQL + Auth + RLS)** dengan format mata uang Rupiah (Rp).

## Urutan Migrasi SQL (Supabase SQL Editor)

Jalankan file SQL di folder `supabase/migrations/` secara berurutan pada Supabase Dashboard → **SQL Editor**:

1. `001_initial_schema.sql` — Membuat enum, tabel inti (`stores`, `store_members`, `products`, `transactions`, `transaction_items`, `stock_logs`), index, dan trigger `updated_at`.
2. `002_rls_policies.sql` — Mengaktifkan Row Level Security (RLS) multi-tenant & RBAC (`owner`, `admin`, `cashier`).
3. `003_rpc_functions.sql` — Membuat fungsi RPC `create_store_with_owner` dan `process_checkout` yang berjalan atomik di sisi server.

## Setup Lokal

1. Salin `.env.local.example` menjadi `.env.local` dan isi `NEXT_PUBLIC_SUPABASE_URL` serta `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. Jalankan:
   ```bash
   npm install
   npm run dev
   ```
