import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireApiRole } from '@/lib/api-auth';
import type {
  PoStatus,
  ProcurementItem,
  ProcurementOrder,
  ProcurementReceipt,
  ProcurementRequest,
  StockDistribution,
} from '@/types/enterprise';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function getProcurementItemKey(item: ProcurementItem): string {
  if (isUuid(item.ref_id)) {
    return `${item.item_type}:${item.ref_id.trim().toLowerCase()}`;
  }
  return `name:${String(item.name ?? '').trim().toLowerCase()}`;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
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
          created_by_email: auth.displayName || pr.created_by_email || 'Petugas',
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
        patch.approved_by = auth.displayName || 'Owner';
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
          created_by_email: auth.displayName || po.created_by_email || 'Petugas',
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
      const grnItems = Array.isArray(grn.items) ? grn.items : [];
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
          items: grnItems,
          total_amount: grn.total_amount,
          status: 'received',
          received_by: auth.userId,
          received_by_email: auth.displayName || grn.received_by_email || 'Petugas',
        })
        .select('*')
        .single();

      if (isTableMissing(error)) {
        return NextResponse.json({ storageMode: 'local_fallback', grn });
      }
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });

      const savedGrn = data as ProcurementReceipt;
      const logNotePrefix = `Penerimaan GRN ${savedGrn.grn_number}${
        savedGrn.po_number ? ` (PO ${savedGrn.po_number})` : ''
      } — Supplier: ${savedGrn.supplier_name}`;

      // 1. Sinkronisasi otomatis stok fisik, HPP/harga beli (WAC), & kartu stok untuk item ber-ref_id katalog
      let syncedProducts = 0;
      let syncedIngredients = 0;
      let skippedCustom = 0;
      const warnings: string[] = [];

      for (const item of grnItems) {
        const qtyReceived = Number(item.qty_received ?? 0);
        if (qtyReceived <= 0) continue;

        if (!isUuid(item.ref_id)) {
          skippedCustom += 1;
          continue;
        }

        const refId = item.ref_id.trim();
        const incomingPrice = Math.max(0, Number(item.unit_price ?? 0));

        if (item.item_type === 'product') {
          const qtyAdded = Math.round(qtyReceived);
          if (qtyAdded <= 0) continue;

          const { data: prodRow, error: prodErr } = await supabase
            .from('products')
            .select('id, name, stock, cost_price')
            .eq('id', refId)
            .eq('store_id', storeId)
            .single();

          if (prodErr || !prodRow) {
            warnings.push(`Produk "${item.name}" tidak ditemukan di katalog toko.`);
            continue;
          }

          const stockBefore = Math.max(0, Number(prodRow.stock ?? 0));
          const stockAfter = stockBefore + qtyAdded;
          const oldCost = Math.max(0, Number(prodRow.cost_price ?? 0));
          let nextCostPrice = oldCost;

          if (incomingPrice > 0) {
            if (stockBefore > 0 && oldCost > 0) {
              nextCostPrice = roundTo(
                (stockBefore * oldCost + qtyAdded * incomingPrice) / stockAfter,
                2
              );
            } else {
              nextCostPrice = roundTo(incomingPrice, 2);
            }
          }

          const { error: updProdErr } = await supabase
            .from('products')
            .update({
              stock: stockAfter,
              cost_price: nextCostPrice,
            })
            .eq('id', prodRow.id)
            .eq('store_id', storeId);

          if (updProdErr) {
            warnings.push(`Gagal update stok produk "${prodRow.name}": ${updProdErr.message}`);
            continue;
          }

          const { error: logErr } = await supabase.from('stock_logs').insert({
            store_id: storeId,
            product_id: prodRow.id,
            transaction_id: null,
            change_type: 'restock',
            quantity_change: qtyAdded,
            stock_before: stockBefore,
            stock_after: stockAfter,
            notes: logNotePrefix,
            created_by: auth.userId,
          });

          if (logErr) {
            warnings.push(`Stok "${prodRow.name}" bertambah, namun gagal mencatat kartu stok: ${logErr.message}`);
          }
          syncedProducts += 1;
        } else if (item.item_type === 'ingredient') {
          const { data: ingRow, error: ingErr } = await supabase
            .from('ingredients')
            .select('id, name, current_stock, unit_cost, base_unit, purchase_unit, conversion_factor')
            .eq('id', refId)
            .eq('store_id', storeId)
            .single();

          if (ingErr || !ingRow) {
            warnings.push(`Bahan baku "${item.name}" tidak ditemukan di katalog toko.`);
            continue;
          }

          const itemUnitNorm = String(item.unit ?? '').trim().toLowerCase();
          const purchaseUnitNorm = String(ingRow.purchase_unit ?? '').trim().toLowerCase();
          const baseUnitNorm = String(ingRow.base_unit ?? '').trim().toLowerCase();
          const conversionFactor = Number(ingRow.conversion_factor ?? 1);
          const usesPurchaseUnit =
            Boolean(itemUnitNorm) &&
            itemUnitNorm === purchaseUnitNorm &&
            purchaseUnitNorm !== baseUnitNorm &&
            conversionFactor > 0;

          const qtyInBase = roundTo(
            usesPurchaseUnit ? qtyReceived * conversionFactor : qtyReceived,
            3
          );
          if (qtyInBase <= 0) continue;

          const stockBefore = Math.max(0, Number(ingRow.current_stock ?? 0));
          const stockAfter = roundTo(stockBefore + qtyInBase, 3);
          const oldCost = Math.max(0, Number(ingRow.unit_cost ?? 0));
          const lineCost = qtyReceived * incomingPrice;
          const costPerBase = qtyInBase > 0 ? lineCost / qtyInBase : oldCost;
          let nextUnitCost = oldCost;

          if (incomingPrice > 0) {
            if (stockBefore > 0 && oldCost > 0) {
              nextUnitCost = roundTo(
                (stockBefore * oldCost + lineCost) / stockAfter,
                4
              );
            } else {
              nextUnitCost = roundTo(costPerBase, 4);
            }
          }

          const { error: updIngErr } = await supabase
            .from('ingredients')
            .update({
              current_stock: stockAfter,
              unit_cost: nextUnitCost,
            })
            .eq('id', ingRow.id)
            .eq('store_id', storeId);

          if (updIngErr) {
            warnings.push(`Gagal update stok bahan "${ingRow.name}": ${updIngErr.message}`);
            continue;
          }

          const { error: ingLogErr } = await supabase.from('ingredient_stock_logs').insert({
            store_id: storeId,
            ingredient_id: ingRow.id,
            change_qty: qtyInBase,
            balance_after: stockAfter,
            unit_cost: incomingPrice > 0 ? roundTo(costPerBase, 4) : oldCost,
            reference_type: 'purchase',
            reference_id: savedGrn.id,
            notes: logNotePrefix,
            created_by: auth.userId,
          });

          if (ingLogErr) {
            warnings.push(
              `Stok bahan "${ingRow.name}" bertambah, namun gagal mencatat log bahan baku: ${ingLogErr.message}`
            );
          }
          syncedIngredients += 1;
        } else {
          skippedCustom += 1;
        }
      }

      // 2. Hitung status PO secara akurat ('partial_received' vs 'received') berdasarkan akumulasi seluruh GRN aktif
      let resolvedPoStatus: PoStatus | null = null;
      if (grn.po_id) {
        const [{ data: poRow }, { data: allPoReceipts }] = await Promise.all([
          supabase
            .from('procurement_orders')
            .select('id, items, status')
            .eq('id', grn.po_id)
            .eq('store_id', storeId)
            .single(),
          supabase
            .from('procurement_receipts')
            .select('items, status')
            .eq('po_id', grn.po_id)
            .eq('store_id', storeId)
            .neq('status', 'voided'),
        ]);

        if (poRow) {
          const orderedByKey = new Map<string, number>();
          const poItems = Array.isArray(poRow.items) ? (poRow.items as ProcurementItem[]) : [];
          for (const poItem of poItems) {
            const qtyOrdered = Number(poItem.qty_ordered ?? poItem.qty_requested ?? 0);
            if (qtyOrdered <= 0) continue;
            const key = getProcurementItemKey(poItem);
            orderedByKey.set(key, (orderedByKey.get(key) ?? 0) + qtyOrdered);
          }

          const receivedByKey = new Map<string, number>();
          let totalReceivedAcrossReceipts = 0;
          for (const r of allPoReceipts ?? []) {
            const rItems = Array.isArray(r.items) ? (r.items as ProcurementItem[]) : [];
            for (const rItem of rItems) {
              const qtyRec = Number(rItem.qty_received ?? 0);
              if (qtyRec <= 0) continue;
              totalReceivedAcrossReceipts += qtyRec;
              const key = getProcurementItemKey(rItem);
              receivedByKey.set(key, (receivedByKey.get(key) ?? 0) + qtyRec);
            }
          }

          let allFullyReceived = orderedByKey.size > 0;
          for (const [key, orderedQty] of orderedByKey.entries()) {
            const recQty = receivedByKey.get(key) ?? 0;
            if (recQty + 0.0001 < orderedQty) {
              allFullyReceived = false;
              break;
            }
          }

          resolvedPoStatus = allFullyReceived
            ? 'received'
            : totalReceivedAcrossReceipts > 0
              ? 'partial_received'
              : (poRow.status as PoStatus);

          await supabase
            .from('procurement_orders')
            .update({ status: resolvedPoStatus })
            .eq('id', grn.po_id)
            .eq('store_id', storeId);
        }
      }

      return NextResponse.json({
        storageMode: 'supabase',
        grn: savedGrn,
        po_status: resolvedPoStatus,
        stock_sync: {
          synced_products: syncedProducts,
          synced_ingredients: syncedIngredients,
          skipped_custom: skippedCustom,
          warnings,
        },
      });
    }

    if (body.action === 'create_distribution' && body.distribution) {
      // Distribusi mencatat perpindahan/serah-terima internal antar gudang/unit
      // tanpa menggandakan penambahan stok yang sudah masuk saat GRN.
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
          sent_by_email: auth.displayName || dist.sent_by_email || 'Petugas',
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
      const { data: distRow, error: fetchErr } = await supabase
        .from('stock_distributions')
        .select('id, status')
        .eq('id', body.dist_id)
        .eq('store_id', storeId)
        .single();

      if (isTableMissing(fetchErr)) {
        return NextResponse.json({ storageMode: 'local_fallback' });
      }
      if (fetchErr || !distRow) {
        return NextResponse.json({ error: 'Dokumen distribusi tidak ditemukan.' }, { status: 404 });
      }
      if (distRow.status === 'verified') {
        return NextResponse.json(
          { error: 'Distribusi barang ini sudah diverifikasi sebelumnya.' },
          { status: 409 }
        );
      }
      if (distRow.status === 'cancelled') {
        return NextResponse.json(
          { error: 'Distribusi barang yang dibatalkan tidak dapat diverifikasi.' },
          { status: 409 }
        );
      }

      const { data: updatedDist, error } = await supabase
        .from('stock_distributions')
        .update({
          status: 'verified',
          verified_by_email: auth.displayName || 'Petugas',
          verified_at: new Date().toISOString(),
        })
        .eq('id', body.dist_id)
        .eq('store_id', storeId)
        .eq('status', 'pending_verify')
        .select('id')
        .maybeSingle();

      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      if (!updatedDist) {
        return NextResponse.json(
          { error: 'Status distribusi berubah atau sudah diverifikasi.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ storageMode: 'supabase', ok: true });
    }

    return NextResponse.json({ error: 'Aksi pengadaan tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
