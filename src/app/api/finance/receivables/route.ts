import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import {
  postArInvoiceJournal,
  postArPaymentJournal,
  voidAutoJournalsByReference,
} from '@/lib/finance-auto-journal';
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
          paid_amount: 0,
          remaining_amount: inv.total_amount,
          status: inv.status === 'draft' ? 'draft' : 'open',
          created_by: auth.userId,
          created_by_email: auth.displayName || inv.created_by_email || 'Owner',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', invoice: inv });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      const savedInvoice = data as ArInvoice;
      let journalWarning: string | null = null;
      if (savedInvoice.status !== 'draft' && savedInvoice.status !== 'voided') {
        const jRes = await postArInvoiceJournal(supabase, storeId, savedInvoice);
        if (!jRes.ok && jRes.error) {
          journalWarning = `Tagihan tersimpan, namun jurnal otomatis A/R gagal dicatat: ${jRes.error}`;
        }
      }

      return NextResponse.json({
        storageMode: 'supabase',
        invoice: savedInvoice,
        warning: journalWarning,
      });
    }

    if (body.action === 'void_invoice' && body.invoice_id) {
      const { data: invRow, error: fetchErr } = await supabase
        .from('ar_invoices')
        .select('id, invoice_number, status, paid_amount')
        .eq('id', body.invoice_id)
        .eq('store_id', storeId)
        .single();

      if (isTableMissing(fetchErr)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (fetchErr || !invRow) {
        return NextResponse.json(
          { error: fetchErr?.message || 'Tagihan piutang tidak ditemukan.' },
          { status: 404 }
        );
      }

      if (invRow.status === 'voided') {
        return NextResponse.json(
          { error: 'Tagihan piutang ini sudah dibatalkan (void) sebelumnya.' },
          { status: 409 }
        );
      }

      if (Number(invRow.paid_amount || 0) > 0.009) {
        return NextResponse.json(
          {
            error:
              'Tagihan piutang yang sudah memiliki pembayaran (paid_amount > 0) tidak dapat dibatalkan sebelum pembayarannya di-void terlebih dahulu.',
          },
          { status: 409 }
        );
      }

      const { data: updatedInv, error } = await supabase
        .from('ar_invoices')
        .update({ status: 'voided', remaining_amount: 0 })
        .eq('id', body.invoice_id)
        .eq('store_id', storeId)
        .neq('status', 'voided')
        .select('id')
        .maybeSingle();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      if (!updatedInv) {
        return NextResponse.json(
          { error: 'Status tagihan piutang sudah berubah atau sudah dibatalkan.' },
          { status: 409 }
        );
      }

      const voidJournalRes = await voidAutoJournalsByReference(
        supabase,
        storeId,
        `AR-INV:${invRow.invoice_number}`
      );

      return NextResponse.json({
        storageMode: 'supabase',
        ok: true,
        warning:
          voidJournalRes.errors.length > 0
            ? `Tagihan di-void, catatan jurnal: ${voidJournalRes.errors[0]}`
            : null,
      });
    }

    if (body.action === 'receive_payment' && body.payment) {
      const pay = body.payment;
      const allocations = Array.isArray(pay.allocations) ? pay.allocations : [];
      if (allocations.length === 0) {
        return NextResponse.json(
          { error: 'Minimal harus ada 1 alokasi tagihan piutang.' },
          { status: 400 }
        );
      }

      // Validasi semua tagihan target masih aktif (bukan voided) sebelum insert
      for (const alloc of allocations) {
        const { data: invCheck, error: invCheckErr } = await supabase
          .from('ar_invoices')
          .select('id, invoice_number, status')
          .eq('id', alloc.invoice_id)
          .eq('store_id', storeId)
          .single();

        if (isTableMissing(invCheckErr)) {
          return NextResponse.json({ storageMode: 'local_fallback', payment: pay });
        }
        if (invCheckErr || !invCheck) {
          return NextResponse.json(
            { error: `Tagihan piutang ${alloc.invoice_number} tidak ditemukan.` },
            { status: 404 }
          );
        }
        if (invCheck.status === 'voided') {
          return NextResponse.json(
            { error: `Tagihan ${invCheck.invoice_number} sudah dibatalkan (void).` },
            { status: 409 }
          );
        }
      }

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
          allocations,
          status: 'posted',
          created_by: auth.userId,
          created_by_email: auth.displayName || pay.created_by_email || 'Owner',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', payment: pay });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      const savedPayment = data as ArPayment;

      // Perbarui status & sisa tagihan pada setiap invoice teralokasi
      for (const alloc of allocations) {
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

      // Posting jurnal otomatis: Dr Kas/Bank (+ Dr Diskon), Cr 1103 Piutang Usaha
      const jRes = await postArPaymentJournal(supabase, storeId, savedPayment);

      return NextResponse.json({
        storageMode: 'supabase',
        payment: savedPayment,
        warning:
          !jRes.ok && jRes.error
            ? `Pembayaran piutang dicatat, namun jurnal otomatis gagal diposting: ${jRes.error}`
            : null,
      });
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

      if (payRow.status === 'voided') {
        return NextResponse.json(
          { error: 'Pembayaran piutang ini sudah dibatalkan (void) sebelumnya.' },
          { status: 409 }
        );
      }

      // Conditional update mencegah double-reversal pada klik ganda / race condition
      const { data: updatedPay, error: updErr } = await supabase
        .from('ar_payments')
        .update({
          status: 'voided',
          void_reason: body.reason || 'Dibatalkan oleh pengguna',
        })
        .eq('id', body.payment_id)
        .eq('store_id', storeId)
        .eq('status', 'posted')
        .select('id')
        .maybeSingle();

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 });
      }
      if (!updatedPay) {
        return NextResponse.json(
          { error: 'Pembayaran piutang sudah dibatalkan sebelumnya.' },
          { status: 409 }
        );
      }

      // Kembalikan sisa piutang ke invoice terkait
      const allocations = Array.isArray(payRow.allocations)
        ? (payRow.allocations as ArPayment['allocations'])
        : [];
      for (const alloc of allocations) {
        const { data: invRow } = await supabase
          .from('ar_invoices')
          .select('total_amount, paid_amount, status')
          .eq('id', alloc.invoice_id)
          .eq('store_id', storeId)
          .single();
        if (invRow && invRow.status !== 'voided') {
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

      const voidJournalRes = await voidAutoJournalsByReference(
        supabase,
        storeId,
        `AR-PAY:${payRow.receipt_number}`
      );

      return NextResponse.json({
        storageMode: 'supabase',
        ok: true,
        warning:
          voidJournalRes.errors.length > 0
            ? `Pembayaran di-void, catatan jurnal: ${voidJournalRes.errors[0]}`
            : null,
      });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
