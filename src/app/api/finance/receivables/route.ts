import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { ArInvoice, ArPayment } from '@/types/enterprise';

function isTableMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /does not exist|schema cache/i.test(err.message ?? '')
  );
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { searchParams } = new URL(request.url);
    const storeId = (searchParams.get('store_id') ?? '').trim();

    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    const [
      { data: invoices, error: invErr },
      { data: payments, error: payErr },
    ] = await Promise.all([
      supabase
        .from('ar_invoices')
        .select('*')
        .eq('store_id', storeId)
        .order('invoice_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('ar_payments')
        .select('*')
        .eq('store_id', storeId)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    if (isTableMissing(invErr) || isTableMissing(payErr)) {
      return NextResponse.json({
        storageMode: 'local_fallback',
        invoices: [],
        payments: [],
      });
    }

    if (invErr || payErr) {
      return NextResponse.json(
        { error: invErr?.message || payErr?.message || 'Gagal memuat data piutang.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      storageMode: 'supabase',
      invoices: (invoices ?? []) as ArInvoice[],
      payments: (payments ?? []) as ArPayment[],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const body = (await request.json().catch(() => ({}))) as {
      store_id?: string;
      action?: 'create_invoice' | 'void_invoice' | 'receive_payment' | 'void_payment';
      invoice?: ArInvoice;
      payment?: ArPayment;
      invoice_id?: string;
      payment_id?: string;
      reason?: string;
    };

    const storeId = (body.store_id ?? '').trim();
    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (body.action === 'create_invoice' && body.invoice) {
      const inv = body.invoice;
      const { data, error } = await supabase
        .from('ar_invoices')
        .insert({
          store_id: storeId,
          invoice_number: inv.invoice_number,
          invoice_date: inv.invoice_date,
          due_date: inv.due_date,
          party_name: inv.party_name,
          party_type: inv.party_type,
          party_contact: inv.party_contact ?? null,
          document_checklist: inv.document_checklist ?? [],
          notes: inv.notes ?? null,
          items: inv.items ?? [],
          subtotal: inv.subtotal,
          discount_amount: inv.discount_amount,
          tax_rate: inv.tax_rate,
          tax_amount: inv.tax_amount,
          total_amount: inv.total_amount,
          paid_amount: inv.paid_amount,
          remaining_amount: inv.remaining_amount,
          status: inv.status,
          created_by: auth.userId,
          created_by_email: auth.userEmail || inv.created_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', invoice: inv });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ storageMode: 'supabase', invoice: data });
    }

    if (body.action === 'void_invoice' && body.invoice_id) {
      const { error } = await supabase
        .from('ar_invoices')
        .update({ status: 'voided', remaining_amount: 0 })
        .eq('id', body.invoice_id)
        .eq('store_id', storeId);

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ storageMode: 'supabase', ok: true });
    }

    if (body.action === 'receive_payment' && body.payment) {
      const pay = body.payment;
      const { data, error } = await supabase
        .from('ar_payments')
        .insert({
          store_id: storeId,
          receipt_number: pay.receipt_number,
          payment_date: pay.payment_date,
          party_name: pay.party_name,
          account_id:
            pay.account_id && /^[0-9a-f-]{36}$/i.test(pay.account_id) ? pay.account_id : null,
          account_label: pay.account_label,
          payment_method: pay.payment_method,
          reference_no: pay.reference_no ?? null,
          notes: pay.notes ?? null,
          total_received: pay.total_received,
          total_discount: pay.total_discount,
          allocations: pay.allocations ?? [],
          status: 'posted',
          created_by: auth.userId,
          created_by_email: auth.userEmail || pay.created_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', payment: pay });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      // Perbarui status & sisa tagihan pada setiap invoice teralokasi
      for (const alloc of pay.allocations ?? []) {
        const { data: invRow } = await supabase
          .from('ar_invoices')
          .select('total_amount, paid_amount')
          .eq('id', alloc.invoice_id)
          .eq('store_id', storeId)
          .single();

        if (invRow) {
          const total = Number(invRow.total_amount || 0);
          const nextPaid = Math.min(
            total,
            Number(invRow.paid_amount || 0) +
              Number(alloc.received_amount || 0) +
              Number(alloc.discount_amount || 0)
          );
          const nextRemaining = Math.max(0, total - nextPaid);
          const nextStatus = nextRemaining <= 0.01 ? 'paid' : nextPaid > 0 ? 'partial' : 'open';
          await supabase
            .from('ar_invoices')
            .update({
              paid_amount: nextPaid,
              remaining_amount: nextRemaining,
              status: nextStatus,
            })
            .eq('id', alloc.invoice_id)
            .eq('store_id', storeId);
        }
      }

      return NextResponse.json({ storageMode: 'supabase', payment: data });
    }

    if (body.action === 'void_payment' && body.payment_id) {
      const { data: payRow, error: fetchErr } = await supabase
        .from('ar_payments')
        .select('*')
        .eq('id', body.payment_id)
        .eq('store_id', storeId)
        .single();

      if (isTableMissing(fetchErr)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (fetchErr || !payRow) {
        return NextResponse.json(
          { error: fetchErr?.message || 'Pembayaran piutang tidak ditemukan.' },
          { status: 404 }
        );
      }

      const { error: updErr } = await supabase
        .from('ar_payments')
        .update({
          status: 'voided',
          void_reason: body.reason || 'Dibatalkan oleh pengguna',
        })
        .eq('id', body.payment_id)
        .eq('store_id', storeId);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 });
      }

      // Kembalikan sisa piutang ke invoice terkait
      const allocations = Array.isArray(payRow.allocations)
        ? (payRow.allocations as ArPayment['allocations'])
        : [];
      for (const alloc of allocations) {
        const { data: invRow } = await supabase
          .from('ar_invoices')
          .select('total_amount, paid_amount')
          .eq('id', alloc.invoice_id)
          .eq('store_id', storeId)
          .single();
        if (invRow) {
          const total = Number(invRow.total_amount || 0);
          const reverted =
            Number(alloc.received_amount || 0) + Number(alloc.discount_amount || 0);
          const nextPaid = Math.max(0, Number(invRow.paid_amount || 0) - reverted);
          const nextRemaining = Math.max(0, total - nextPaid);
          const nextStatus = nextRemaining <= 0.01 ? 'paid' : nextPaid > 0 ? 'partial' : 'open';
          await supabase
            .from('ar_invoices')
            .update({
              paid_amount: nextPaid,
              remaining_amount: nextRemaining,
              status: nextStatus,
            })
            .eq('id', alloc.invoice_id)
            .eq('store_id', storeId);
        }
      }

      return NextResponse.json({ storageMode: 'supabase', ok: true });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
