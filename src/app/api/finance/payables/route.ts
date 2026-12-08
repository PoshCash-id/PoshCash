import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import {
  isValidUuid,
  postApBillJournal,
  postApPaymentJournal,
  postApPurchaseReversalJournal,
  voidAutoJournalsByReference,
} from '@/lib/finance-auto-journal';
import type {
  ApApprovalStep,
  ApBill,
  ApPayment,
  ProcurementItem,
} from '@/types/enterprise';

function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

async function applyApPaymentEffects(
  supabase: SupabaseClient,
  storeId: string,
  payment: ApPayment
): Promise<{ warnings: string[]; syncedPurchaseCount: number }> {
  const warnings: string[] = [];
  let syncedPurchaseCount = 0;
  let journalCashPaid = 0;
  let journalDeduction = 0;

  const allocations = Array.isArray(payment.allocations) ? payment.allocations : [];
  for (const alloc of allocations) {
    const { data: billRow } = await supabase
      .from('ap_bills')
      .select('id, total_ap_amount, paid_amount, purchase_id, status')
      .eq('id', alloc.ap_bill_id)
      .eq('store_id', storeId)
      .single();

    if (!billRow || billRow.status === 'voided') continue;

    const allocPaid = round2(Math.max(0, Number(alloc.paid_amount || 0)));
    const allocDed = round2(Math.max(0, Number(alloc.deduction_amount || 0)));
    const total = Number(billRow.total_ap_amount || 0);
    const settled = allocPaid + allocDed;
    const nextPaid = Math.min(total, Number(billRow.paid_amount || 0) + settled);
    const nextRemaining = Math.max(0, round2(total - nextPaid));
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

    if (billRow.purchase_id) {
      // Sinkronkan pelunasan ke tabel purchases via RPC atomik record_purchase_payment
      const { data: purchaseRow } = await supabase
        .from('purchases')
        .select('id, remaining_amount, status, invoice_number')
        .eq('id', billRow.purchase_id)
        .eq('store_id', storeId)
        .single();

      let syncedCash = 0;
      if (purchaseRow && purchaseRow.status === 'completed') {
        const purchaseRem = round2(Math.max(0, Number(purchaseRow.remaining_amount || 0)));
        const cashToSync = round2(Math.min(allocPaid, purchaseRem));
        if (cashToSync > 0) {
          const { error: rpcErr } = await supabase.rpc('record_purchase_payment', {
            p_store_id: storeId,
            p_purchase_id: billRow.purchase_id,
            p_amount: cashToSync,
            p_payment_date: payment.payment_date,
            p_payment_method: payment.payment_type === 'cash' ? 'cash' : 'transfer',
            p_notes: `Pembayaran Hutang A/P ${payment.payment_number}`,
          });
          if (rpcErr) {
            warnings.push(
              `Sinkron cicilan ke Pembelian ${purchaseRow.invoice_number} gagal: ${rpcErr.message}`
            );
          } else {
            syncedCash = cashToSync;
            syncedPurchaseCount += 1;
          }
        }
      }

      const leftoverCash = round2(Math.max(0, allocPaid - syncedCash));
      journalCashPaid = round2(journalCashPaid + leftoverCash);
      journalDeduction = round2(journalDeduction + allocDed);
    } else {
      journalCashPaid = round2(journalCashPaid + allocPaid);
      journalDeduction = round2(journalDeduction + allocDed);
    }
  }

  if (journalCashPaid + journalDeduction > 0) {
    const jRes = await postApPaymentJournal(supabase, storeId, {
      paymentNumber: payment.payment_number,
      paymentDate: payment.payment_date,
      supplierName: payment.supplier_name,
      accountId: payment.account_id,
      paymentType: payment.payment_type,
      cashPaid: journalCashPaid,
      deductionAmount: journalDeduction,
    });
    if (!jRes.ok && jRes.error) {
      warnings.push(`Jurnal otomatis pembayaran A/P gagal diposting: ${jRes.error}`);
    }
  }

  return { warnings, syncedPurchaseCount };
}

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
          created_by_email: auth.displayName || b.created_by_email || 'Owner',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', bill: b });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      const savedBill = data as ApBill;
      let catalogGrnSubtotal = 0;

      // Sinkronkan status GRN & hitung porsi item katalog jika berasal dari Penerimaan Barang (GRN)
      if (savedBill.grn_reference) {
        const { data: grnRow } = await supabase
          .from('procurement_receipts')
          .select('id, items, status')
          .eq('store_id', storeId)
          .eq('grn_number', savedBill.grn_reference)
          .maybeSingle();

        if (grnRow && Array.isArray(grnRow.items)) {
          for (const item of grnRow.items as ProcurementItem[]) {
            if (isValidUuid(item.ref_id) && (item.item_type === 'product' || item.item_type === 'ingredient')) {
              const qty = Number(item.qty_received ?? item.qty_ordered ?? item.qty_requested ?? 0);
              const price = Number(item.unit_price ?? 0);
              if (qty > 0 && price > 0) {
                catalogGrnSubtotal += qty * price;
              }
            }
          }
        }

        await supabase
          .from('procurement_receipts')
          .update({ status: 'billed_ap', ap_bill_number: savedBill.ap_number })
          .eq('store_id', storeId)
          .eq('grn_number', savedBill.grn_reference)
          .neq('status', 'voided');
      }

      // Posting jurnal otomatis untuk tagihan A/P non-purchases (purchases sudah tercatat otomatis di 2101)
      let journalWarning: string | null = null;
      if (!savedBill.purchase_id) {
        const jRes = await postApBillJournal(supabase, storeId, savedBill, catalogGrnSubtotal);
        if (!jRes.ok && jRes.error) {
          journalWarning = `Tagihan A/P tersimpan, namun jurnal otomatis gagal dicatat: ${jRes.error}`;
        }
      }

      return NextResponse.json({
        storageMode: 'supabase',
        bill: savedBill,
        warning: journalWarning,
      });
    }

    if (body.action === 'void_bill' && body.bill_id) {
      const { data: billRow, error: fetchErr } = await supabase
        .from('ap_bills')
        .select('id, ap_number, status, paid_amount, grn_reference, purchase_id')
        .eq('id', body.bill_id)
        .eq('store_id', storeId)
        .single();

      if (isTableMissing(fetchErr)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (fetchErr || !billRow) {
        return NextResponse.json({ error: 'Tagihan hutang A/P tidak ditemukan.' }, { status: 404 });
      }

      if (billRow.status === 'voided') {
        return NextResponse.json(
          { error: 'Tagihan hutang A/P ini sudah dibatalkan (void) sebelumnya.' },
          { status: 409 }
        );
      }

      if (Number(billRow.paid_amount || 0) > 0.009) {
        return NextResponse.json(
          {
            error:
              'Tagihan hutang A/P yang sudah memiliki pembayaran (paid_amount > 0) tidak dapat dibatalkan sebelum pembayarannya di-void terlebih dahulu.',
          },
          { status: 409 }
        );
      }

      const { data: updatedBill, error } = await supabase
        .from('ap_bills')
        .update({ status: 'voided', remaining_amount: 0 })
        .eq('id', body.bill_id)
        .eq('store_id', storeId)
        .neq('status', 'voided')
        .select('id')
        .maybeSingle();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      if (!updatedBill) {
        return NextResponse.json(
          { error: 'Status tagihan hutang A/P sudah berubah atau sudah dibatalkan.' },
          { status: 409 }
        );
      }

      // Pulihkan status GRN terkait menjadi 'received' agar dapat ditagihkan ulang
      let grnRestored = false;
      if (billRow.grn_reference) {
        const { error: grnRestoreErr } = await supabase
          .from('procurement_receipts')
          .update({ status: 'received', ap_bill_number: null })
          .eq('store_id', storeId)
          .eq('grn_number', billRow.grn_reference)
          .eq('status', 'billed_ap');
        if (!grnRestoreErr) grnRestored = true;
      }

      let warning: string | null = null;
      if (!billRow.purchase_id) {
        const voidJournalRes = await voidAutoJournalsByReference(
          supabase,
          storeId,
          `AP-BILL:${billRow.ap_number}`
        );
        if (voidJournalRes.errors.length > 0) {
          warning = `Tagihan di-void, catatan jurnal: ${voidJournalRes.errors[0]}`;
        }
      }

      return NextResponse.json({
        storageMode: 'supabase',
        ok: true,
        grn_restored: grnRestored,
        grn_reference: billRow.grn_reference ?? null,
        warning,
      });
    }

    if (body.action === 'create_payment' && body.payment) {
      const p = body.payment;
      const allocations = Array.isArray(p.allocations) ? p.allocations : [];
      if (allocations.length === 0) {
        return NextResponse.json(
          { error: 'Minimal harus ada 1 alokasi tagihan hutang A/P.' },
          { status: 400 }
        );
      }

      // Validasi target tagihan aktif (bukan voided)
      for (const alloc of allocations) {
        const { data: billCheck, error: checkErr } = await supabase
          .from('ap_bills')
          .select('id, ap_number, status')
          .eq('id', alloc.ap_bill_id)
          .eq('store_id', storeId)
          .single();

        if (isTableMissing(checkErr)) {
          return NextResponse.json({ storageMode: 'local_fallback', payment: p });
        }
        if (checkErr || !billCheck) {
          return NextResponse.json(
            { error: `Tagihan hutang ${alloc.ap_number} tidak ditemukan.` },
            { status: 404 }
          );
        }
        if (billCheck.status === 'voided') {
          return NextResponse.json(
            { error: `Tagihan hutang ${billCheck.ap_number} sudah dibatalkan (void).` },
            { status: 409 }
          );
        }
      }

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
          allocations,
          approval_status: p.approval_status,
          approval_history: p.approval_history ?? [],
          created_by: auth.userId,
          created_by_email: auth.displayName || p.created_by_email || 'Owner',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', payment: p });
      }
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      const savedPayment = data as ApPayment;
      let warnings: string[] = [];
      let syncedPurchaseCount = 0;

      // Kurangi sisa hutang, sinkronkan purchases, & posting jurnal bila status langsung 'paid'
      if (savedPayment.approval_status === 'paid') {
        const eff = await applyApPaymentEffects(supabase, storeId, savedPayment);
        warnings = eff.warnings;
        syncedPurchaseCount = eff.syncedPurchaseCount;
      }

      return NextResponse.json({
        storageMode: 'supabase',
        payment: savedPayment,
        synced_purchase_count: syncedPurchaseCount,
        warning: warnings.length > 0 ? warnings.join(' ') : null,
      });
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

      if (payRow.approval_status === 'voided') {
        return NextResponse.json(
          { error: 'Pembayaran hutang yang sudah dibatalkan (void) tidak dapat disetujui ulang.' },
          { status: 409 }
        );
      }
      if (payRow.approval_status === 'paid') {
        return NextResponse.json(
          { error: 'Pembayaran hutang ini sudah berstatus dibayar (paid).' },
          { status: 409 }
        );
      }

      const history: ApApprovalStep[] = Array.isArray(payRow.approval_history)
        ? (payRow.approval_history as ApApprovalStep[])
        : [];
      const nextHistory: ApApprovalStep[] = [
        ...history,
        {
          step: 'Disetujui & Dibayar ke Supplier',
          actor: auth.displayName || 'Owner',
          status: 'done',
          timestamp: new Date().toISOString(),
          note: 'Otorisasi pembayaran selesai',
        },
      ];

      // Conditional update mencegah double-approve / race condition dari status voided atau paid
      const { data: updatedPay, error: updErr } = await supabase
        .from('ap_payments')
        .update({ approval_status: 'paid', approval_history: nextHistory })
        .eq('id', body.payment_id)
        .eq('store_id', storeId)
        .in('approval_status', ['pending', 'approved'])
        .select('*')
        .maybeSingle();

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 400 });
      }
      if (!updatedPay) {
        return NextResponse.json(
          { error: 'Status pembayaran hutang telah berubah (sudah dibayar atau dibatalkan).' },
          { status: 409 }
        );
      }

      const eff = await applyApPaymentEffects(supabase, storeId, updatedPay as ApPayment);

      return NextResponse.json({
        storageMode: 'supabase',
        ok: true,
        approval_history: nextHistory,
        synced_purchase_count: eff.syncedPurchaseCount,
        warning: eff.warnings.length > 0 ? eff.warnings.join(' ') : null,
      });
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

      if (payRow.approval_status === 'voided') {
        return NextResponse.json(
          { error: 'Pembayaran hutang ini sudah dibatalkan (void) sebelumnya.' },
          { status: 409 }
        );
      }

      const history: ApApprovalStep[] = Array.isArray(payRow.approval_history)
        ? (payRow.approval_history as ApApprovalStep[])
        : [];
      const nextHistory: ApApprovalStep[] = [
        ...history,
        {
          step: 'Pembayaran Dibatalkan (Void)',
          actor: auth.displayName || 'Owner',
          status: 'voided',
          timestamp: new Date().toISOString(),
          note: body.reason || 'Dibatalkan oleh pengguna',
        },
      ];

      // Conditional update mencegah double-void / double-reversal
      const { data: updatedVoidPay, error: voidErr } = await supabase
        .from('ap_payments')
        .update({ approval_status: 'voided', approval_history: nextHistory })
        .eq('id', body.payment_id)
        .eq('store_id', storeId)
        .neq('approval_status', 'voided')
        .select('id')
        .maybeSingle();

      if (voidErr) {
        return NextResponse.json({ error: voidErr.message }, { status: 400 });
      }
      if (!updatedVoidPay) {
        return NextResponse.json(
          { error: 'Pembayaran hutang ini sudah dibatalkan (void) sebelumnya.' },
          { status: 409 }
        );
      }

      const warnings: string[] = [];

      if (payRow.approval_status === 'paid') {
        const allocations = Array.isArray(payRow.allocations)
          ? (payRow.allocations as ApPayment['allocations'])
          : [];
        for (const alloc of allocations) {
          const { data: billRow } = await supabase
            .from('ap_bills')
            .select('total_ap_amount, paid_amount, status')
            .eq('id', alloc.ap_bill_id)
            .eq('store_id', storeId)
            .single();
          if (billRow && billRow.status !== 'voided') {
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

        // Batalkan jurnal pembayaran A/P otomatis (jika ada)
        const voidJournalRes = await voidAutoJournalsByReference(
          supabase,
          storeId,
          `AP-PAY:${payRow.payment_number}`
        );
        if (voidJournalRes.errors.length > 0) {
          warnings.push(`Catatan jurnal void: ${voidJournalRes.errors[0]}`);
        }

        // Jika pembayaran ini sebelumnya sempat disinkronkan ke purchase_payments (immutable),
        // catat jurnal pembalik seimbang agar Kas/Bank, Hutang 2101, Neraca & Arus Kas tetap sinkron.
        const { data: syncedPurchasePayments } = await supabase
          .from('purchase_payments')
          .select('amount')
          .eq('store_id', storeId)
          .ilike('notes', `%${payRow.payment_number}%`);

        const syncedCashTotal = round2(
          (syncedPurchasePayments ?? []).reduce((s, r) => s + Number(r.amount || 0), 0)
        );
        if (syncedCashTotal > 0) {
          const revRes = await postApPurchaseReversalJournal(supabase, storeId, {
            paymentNumber: String(payRow.payment_number),
            paymentDate: String(payRow.payment_date),
            supplierName: String(payRow.supplier_name),
            accountId: payRow.account_id ? String(payRow.account_id) : null,
            paymentType: String(payRow.payment_type || 'transfer'),
            cashAmount: syncedCashTotal,
          });
          if (!revRes.ok && revRes.error) {
            warnings.push(`Jurnal koreksi pembalik cicilan pembelian gagal: ${revRes.error}`);
          } else {
            warnings.push(
              'Saldo Kas/Bank & Hutang di Neraca/Buku Besar telah dibalik otomatis via Jurnal Koreksi (riwayat cicilan pada modul Pembelian bersifat immutable).'
            );
          }
        }
      }

      return NextResponse.json({
        storageMode: 'supabase',
        ok: true,
        warning: warnings.length > 0 ? warnings.join(' ') : null,
      });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
