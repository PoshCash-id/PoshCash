import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type {
  ProcurementOrder,
  ProcurementReceipt,
  ProcurementRequest,
  StockDistribution,
} from '@/types/enterprise';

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

    const auth = await requireApiRole(supabase, storeId, ['owner', 'produksi']);
    if (!auth.ok) return auth.response;

    const isOwner = auth.role === 'owner';

    const [
      { data: requests, error: prErr },
      { data: distributions, error: distErr },
      poRes,
      grnRes,
    ] = await Promise.all([
      supabase
        .from('procurement_requests')
        .select('*')
        .eq('store_id', storeId)
        .order('pr_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('stock_distributions')
        .select('*')
        .eq('store_id', storeId)
        .order('dist_date', { ascending: false })
        .order('created_at', { ascending: false }),
      isOwner
        ? supabase
            .from('procurement_orders')
            .select('*')
            .eq('store_id', storeId)
            .order('po_date', { ascending: false })
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      isOwner
        ? supabase
            .from('procurement_receipts')
            .select('*')
            .eq('store_id', storeId)
            .order('receipt_date', { ascending: false })
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (
      isTableMissing(prErr) ||
      isTableMissing(distErr) ||
      isTableMissing(poRes.error) ||
      isTableMissing(grnRes.error)
    ) {
      return NextResponse.json({
        storageMode: 'local_fallback',
        requests: [],
        orders: [],
        receipts: [],
        distributions: [],
      });
    }

    return NextResponse.json({
      storageMode: 'supabase',
      requests: (requests ?? []) as ProcurementRequest[],
      orders: (poRes.data ?? []) as ProcurementOrder[],
      receipts: (grnRes.data ?? []) as ProcurementReceipt[],
      distributions: (distributions ?? []) as StockDistribution[],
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
      action?:
        | 'create_pr'
        | 'update_pr_status'
        | 'create_po'
        | 'create_grn'
        | 'create_distribution'
        | 'verify_distribution';
      pr?: ProcurementRequest;
      pr_id?: string;
      status?: string;
      po?: ProcurementOrder;
      grn?: ProcurementReceipt;
      distribution?: StockDistribution;
      dist_id?: string;
    };

    const storeId = (body.store_id ?? '').trim();
    const ownerOnlyActions = new Set(['update_pr_status', 'create_po', 'create_grn']);
    const allowedRoles: ('owner' | 'produksi')[] = ownerOnlyActions.has(body.action ?? '')
      ? ['owner']
      : ['owner', 'produksi'];

    const auth = await requireApiRole(supabase, storeId, allowedRoles);
    if (!auth.ok) return auth.response;

    if (body.action === 'create_pr' && body.pr) {
      const pr = body.pr;
      const { data, error } = await supabase
        .from('procurement_requests')
        .insert({
          store_id: storeId,
          pr_number: pr.pr_number,
          pr_date: pr.pr_date,
          needed_date: pr.needed_date || null,
          requester_unit: pr.requester_unit,
          priority: pr.priority,
          notes: pr.notes || null,
          items: pr.items ?? [],
          estimated_total: pr.estimated_total,
          status: pr.status,
          created_by: auth.userId,
          created_by_email: auth.userEmail || pr.created_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', pr });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ storageMode: 'supabase', pr: data });
    }

    if (body.action === 'update_pr_status' && body.pr_id && body.status) {
      const nextStatus = body.status as ProcurementRequest['status'];
      const patch: Partial<ProcurementRequest> = { status: nextStatus };
      if (nextStatus === 'approved') {
        patch.approved_by = auth.userEmail || 'Owner';
        patch.approved_at = new Date().toISOString();
      }
      const { error } = await supabase
        .from('procurement_requests')
        .update(patch)
        .eq('id', body.pr_id)
        .eq('store_id', storeId);

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ storageMode: 'supabase', ok: true });
    }

    if (body.action === 'create_po' && body.po) {
      const po = body.po;
      const { data, error } = await supabase
        .from('procurement_orders')
        .insert({
          store_id: storeId,
          po_number: po.po_number,
          po_date: po.po_date,
          expected_date: po.expected_date || null,
          pr_id: po.pr_id || null,
          pr_number: po.pr_number || null,
          supplier_id: po.supplier_id || null,
          supplier_name: po.supplier_name,
          payment_terms: po.payment_terms,
          notes: po.notes || null,
          items: po.items ?? [],
          subtotal: po.subtotal,
          tax_rate: po.tax_rate,
          tax_amount: po.tax_amount,
          total_amount: po.total_amount,
          status: po.status,
          created_by: auth.userId,
          created_by_email: auth.userEmail || po.created_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', po });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });

      if (po.pr_id) {
        await supabase
          .from('procurement_requests')
          .update({ status: 'converted_po', po_number: po.po_number })
          .eq('id', po.pr_id)
          .eq('store_id', storeId);
      }

      return NextResponse.json({ storageMode: 'supabase', po: data });
    }

    if (body.action === 'create_grn' && body.grn) {
      const grn = body.grn;
      const { data, error } = await supabase
        .from('procurement_receipts')
        .insert({
          store_id: storeId,
          grn_number: grn.grn_number,
          receipt_date: grn.receipt_date,
          po_id: grn.po_id || null,
          po_number: grn.po_number || null,
          supplier_id: grn.supplier_id || null,
          supplier_name: grn.supplier_name,
          delivery_note_no: grn.delivery_note_no || null,
          supplier_invoice_no: grn.supplier_invoice_no || null,
          warehouse_name: grn.warehouse_name,
          notes: grn.notes || null,
          items: grn.items ?? [],
          total_amount: grn.total_amount,
          status: 'received',
          received_by: auth.userId,
          received_by_email: auth.userEmail || grn.received_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', grn });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });

      if (grn.po_id) {
        await supabase
          .from('procurement_orders')
          .update({ status: 'received' })
          .eq('id', grn.po_id)
          .eq('store_id', storeId);
      }

      return NextResponse.json({ storageMode: 'supabase', grn: data });
    }

    if (body.action === 'create_distribution' && body.distribution) {
      const dist = body.distribution;
      const { data, error } = await supabase
        .from('stock_distributions')
        .insert({
          store_id: storeId,
          dist_number: dist.dist_number,
          dist_date: dist.dist_date,
          from_location: dist.from_location,
          to_location: dist.to_location,
          grn_reference: dist.grn_reference || null,
          pr_reference: dist.pr_reference || null,
          notes: dist.notes || null,
          items: dist.items ?? [],
          total_amount: dist.total_amount,
          status: dist.status,
          sent_by: auth.userId,
          sent_by_email: auth.userEmail || dist.sent_by_email || '',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', distribution: dist });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ storageMode: 'supabase', distribution: data });
    }

    if (body.action === 'verify_distribution' && body.dist_id) {
      const { error } = await supabase
        .from('stock_distributions')
        .update({
          status: 'verified',
          verified_by_email: auth.userEmail || 'Petugas',
          verified_at: new Date().toISOString(),
        })
        .eq('id', body.dist_id)
        .eq('store_id', storeId);

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ storageMode: 'supabase', ok: true });
    }

    return NextResponse.json({ error: 'Aksi pengadaan tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
