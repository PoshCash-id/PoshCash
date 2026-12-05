import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type { ApApprovalStep, ApBill, ApPayment } from '@/types/enterprise';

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
      { data: bills, error: billErr },
      { data: payments, error: payErr },
      { data: receipts },
    ] = await Promise.all([
      supabase
        .from('ap_bills')
        .select('*')
        .eq('store_id', storeId)
        .order('ap_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('ap_payments')
        .select('*')
        .eq('store_id', storeId)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('procurement_receipts')
        .select('*')
        .eq('store_id', storeId)
        .order('receipt_date', { ascending: false }),
    ]);

    if (isTableMissing(billErr) || isTableMissing(payErr)) {
      return NextResponse.json({
        storageMode: 'local_fallback',
        bills: [],
        payments: [],
        receipts: [],
      });
    }

    if (billErr || payErr) {
      return NextResponse.json(
        { error: billErr?.message || payErr?.message || 'Gagal memuat data hutang A/P.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      storageMode: 'supabase',
      bills: (bills ?? []) as ApBill[],
      payments: (payments ?? []) as ApPayment[],
      receipts: receipts ?? [],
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
      action?: 'create_bill' | 'void_bill' | 'create_payment' | 'approve_payment' | 'void_payment';
      bill?: ApBill;
      payment?: ApPayment;
      bill_id?: string;
      payment_id?: string;
      reason?: string;
    };

    const storeId = (body.store_id ?? '').trim();
    const auth = await requireApiRole(supabase, storeId, ['owner']);
    if (!auth.ok) return auth.response;

    if (body.action === 'create_bill' && body.bill) {
      const b = body.bill;
      const { data, error } = await supabase
        .from('ap_bills')
        .insert({
          store_id: storeId,
          ap_number: b.ap_number,
          ap_date: b.ap_date,
          due_date: b.due_date,
          supplier_id: b.supplier_id || null,
          supplier_name: b.supplier_name,
          invoice_number: b.invoice_number,
          tax_invoice_number: b.tax_invoice_number || null,
          tax_invoice_date: b.tax_invoice_date || null,
          grn_reference: b.grn_reference || null,
          po_reference: b.po_reference || null,
          purchase_id: b.purchase_id || null,
          document_checklist: b.document_checklist ?? [],
          notes: b.notes || null,
          items: b.items ?? [],
          subtotal: b.subtotal,
          discount_amount: b.discount_amount,
          discount_account_id:
            b.discount_account_id && /^[0-9a-f-]{36}$/i.test(b.discount_account_id)
              ? b.discount_account_id
              : null,
          discount_account_label: b.discount_account_label || null,
          return_amount: b.return_amount,
          down_payment_amount: b.down_payment_amount,
          installment_deduction: b.installment_deduction,
          ppn_rate: b.ppn_rate,
          ppn_amount: b.ppn_amount,
          pph_rate: b.pph_rate,
          pph_amount: b.pph_amount,
          stamp_duty: b.stamp_duty,
          extra_cost: b.extra_cost,
          total_ap_amount: b.total_ap_amount,
          paid_amount: 0,
          remaining_amount: b.total_ap_amount,
          status: 'open',
          created_by: auth.userId,
          created_by_email: auth.userEmail || b.created_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', bill: b });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      // Sinkronkan status GRN jika berasal dari Penerimaan Barang (GRN)
      if (b.grn_reference) {
        await supabase
          .from('procurement_receipts')
          .update({ status: 'billed_ap', ap_bill_number: b.ap_number })
          .eq('store_id', storeId)
          .eq('grn_number', b.grn_reference);
      }

      return NextResponse.json({ storageMode: 'supabase', bill: data });
    }

    if (body.action === 'void_bill' && body.bill_id) {
      const { error } = await supabase
        .from('ap_bills')
        .update({ status: 'voided', remaining_amount: 0 })
        .eq('id', body.bill_id)
        .eq('store_id', storeId);

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ storageMode: 'supabase', ok: true });
    }

    if (body.action === 'create_payment' && body.payment) {
      const p = body.payment;
      const { data, error } = await supabase
        .from('ap_payments')
        .insert({
          store_id: storeId,
          payment_number: p.payment_number,
          payment_date: p.payment_date,
          supplier_id: p.supplier_id || null,
          supplier_name: p.supplier_name,
          account_id:
            p.account_id && /^[0-9a-f-]{36}$/i.test(p.account_id) ? p.account_id : null,
          account_label: p.account_label,
          payment_type: p.payment_type,
          giro_or_transfer_no: p.giro_or_transfer_no || null,
          giro_or_transfer_date: p.giro_or_transfer_date || null,
          target_bank_name: p.target_bank_name || null,
          target_account_number: p.target_account_number || null,
          target_account_holder: p.target_account_holder || null,
          total_billed_selected: p.total_billed_selected,
          total_deduction: p.total_deduction,
          total_paid: p.total_paid,
          notes: p.notes || null,
          allocations: p.allocations ?? [],
          approval_status: p.approval_status,
          approval_history: p.approval_history ?? [],
          created_by: auth.userId,
          created_by_email: auth.userEmail || p.created_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', payment: p });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      // Kurangi sisa hutang pada setiap AP bill jika status sudah 'paid'
      if (p.approval_status === 'paid') {
        for (const alloc of p.allocations ?? []) {
          const { data: billRow } = await supabase
            .from('ap_bills')
            .select('total_ap_amount, paid_amount')
            .eq('id', alloc.ap_bill_id)
            .eq('store_id', storeId)
            .single();
          if (billRow) {
            const total = Number(billRow.total_ap_amount || 0);
            const settled = Number(alloc.paid_amount || 0) + Number(alloc.deduction_amount || 0);
            const nextPaid = Math.min(total, Number(billRow.paid_amount || 0) + settled);
            const nextRemaining = Math.max(0, total - nextPaid);
            const nextStatus = nextRemaining <= 0.01 ? 'paid' : nextPaid > 0 ? 'partial' : 'open';
            await supabase
              .from('ap_bills')
              .update({
                paid_amount: nextPaid,
                remaining_amount: nextRemaining,
                status: nextStatus,
              })
              .eq('id', alloc.ap_bill_id)
              .eq('store_id', storeId);
          }
        }
      }

      return NextResponse.json({ storageMode: 'supabase', payment: data });
    }

    if (body.action === 'approve_payment' && body.payment_id) {
      const { data: payRow, error: fetchErr } = await supabase
        .from('ap_payments')
        .select('*')
        .eq('id', body.payment_id)
        .eq('store_id', storeId)
        .single();

      if (isTableMissing(fetchErr)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (fetchErr || !payRow) {
        return NextResponse.json({ error: 'Pembayaran hutang tidak ditemukan.' }, { status: 404 });
      }

      const history: ApApprovalStep[] = Array.isArray(payRow.approval_history)
        ? (payRow.approval_history as ApApprovalStep[])
        : [];
      const nextHistory: ApApprovalStep[] = [
        ...history,
        {
          step: 'Disetujui & Dibayar ke Supplier',
          actor: auth.userEmail || 'Owner',
          status: 'done',
          timestamp: new Date().toISOString(),
          note: 'Otorisasi pembayaran selesai',
        },
      ];

      const { error: updErr } = await supabase
        .from('ap_payments')
        .update({ approval_status: 'paid', approval_history: nextHistory })
        .eq('id', body.payment_id)
        .eq('store_id', storeId);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 });
      }

      if (payRow.approval_status !== 'paid') {
        const allocations = Array.isArray(payRow.allocations)
          ? (payRow.allocations as ApPayment['allocations'])
          : [];
        for (const alloc of allocations) {
          const { data: billRow } = await supabase
            .from('ap_bills')
            .select('total_ap_amount, paid_amount')
            .eq('id', alloc.ap_bill_id)
            .eq('store_id', storeId)
            .single();
          if (billRow) {
            const total = Number(billRow.total_ap_amount || 0);
            const settled = Number(alloc.paid_amount || 0) + Number(alloc.deduction_amount || 0);
            const nextPaid = Math.min(total, Number(billRow.paid_amount || 0) + settled);
            const nextRemaining = Math.max(0, total - nextPaid);
            const nextStatus = nextRemaining <= 0.01 ? 'paid' : nextPaid > 0 ? 'partial' : 'open';
            await supabase
              .from('ap_bills')
              .update({
                paid_amount: nextPaid,
                remaining_amount: nextRemaining,
                status: nextStatus,
              })
              .eq('id', alloc.ap_bill_id)
              .eq('store_id', storeId);
          }
        }
      }

      return NextResponse.json({ storageMode: 'supabase', ok: true, approval_history: nextHistory });
    }

    if (body.action === 'void_payment' && body.payment_id) {
      const { data: payRow, error: fetchErr } = await supabase
        .from('ap_payments')
        .select('*')
        .eq('id', body.payment_id)
        .eq('store_id', storeId)
        .single();

      if (isTableMissing(fetchErr)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (fetchErr || !payRow) {
        return NextResponse.json({ error: 'Pembayaran hutang tidak ditemukan.' }, { status: 404 });
      }

      const history: ApApprovalStep[] = Array.isArray(payRow.approval_history)
        ? (payRow.approval_history as ApApprovalStep[])
        : [];
      const nextHistory: ApApprovalStep[] = [
        ...history,
        {
          step: 'Pembayaran Dibatalkan (Void)',
          actor: auth.userEmail || 'Owner',
          status: 'voided',
          timestamp: new Date().toISOString(),
          note: body.reason || 'Dibatalkan oleh pengguna',
        },
      ];

      await supabase
        .from('ap_payments')
        .update({ approval_status: 'voided', approval_history: nextHistory })
        .eq('id', body.payment_id)
        .eq('store_id', storeId);

      if (payRow.approval_status === 'paid') {
        const allocations = Array.isArray(payRow.allocations)
          ? (payRow.allocations as ApPayment['allocations'])
          : [];
        for (const alloc of allocations) {
          const { data: billRow } = await supabase
            .from('ap_bills')
            .select('total_ap_amount, paid_amount')
            .eq('id', alloc.ap_bill_id)
            .eq('store_id', storeId)
            .single();
          if (billRow) {
            const total = Number(billRow.total_ap_amount || 0);
            const reverted = Number(alloc.paid_amount || 0) + Number(alloc.deduction_amount || 0);
            const nextPaid = Math.max(0, Number(billRow.paid_amount || 0) - reverted);
            const nextRemaining = Math.max(0, total - nextPaid);
            const nextStatus = nextRemaining <= 0.01 ? 'paid' : nextPaid > 0 ? 'partial' : 'open';
            await supabase
              .from('ap_bills')
              .update({
                paid_amount: nextPaid,
                remaining_amount: nextRemaining,
                status: nextStatus,
              })
              .eq('id', alloc.ap_bill_id)
              .eq('store_id', storeId);
          }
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
