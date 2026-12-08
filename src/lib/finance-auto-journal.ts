import type { SupabaseClient } from '@supabase/supabase-js';
import type { BalanceSheetLine, BalanceSheetReport, ManualJournalLineInput } from '@/types/database';
import type { ApBill, ArInvoice, ArPayment } from '@/types/enterprise';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export interface FinanceAccountLite {
  id: string;
  code: string;
  name: string;
  account_type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  is_postable: boolean;
  is_active: boolean;
}

export interface StoreFinanceAccountLookup {
  byCode: Map<string, FinanceAccountLite>;
  byId: Map<string, FinanceAccountLite>;
}

/**
 * Memastikan COA standar (termasuk 1103 Piutang Usaha) tersedia di finance_accounts toko
 * tanpa mengubah kontrak RPC seed_default_finance_accounts.
 */
export async function ensureStandardFinanceAccounts(
  supabase: SupabaseClient,
  storeId: string
): Promise<StoreFinanceAccountLookup> {
  const fetchAccounts = async () => {
    const { data, error } = await supabase
      .from('finance_accounts')
      .select('id, code, name, account_type, is_postable, is_active')
      .eq('store_id', storeId);
    return { data: (data ?? []) as FinanceAccountLite[], error };
  };

  let { data: rows, error } = await fetchAccounts();
  if (error) {
    return { byCode: new Map(), byId: new Map() };
  }

  if (rows.length === 0 || !rows.some((r) => r.code === '1000') || !rows.some((r) => r.code === '2101')) {
    const { error: seedErr } = await supabase.rpc('seed_default_finance_accounts', {
      p_store_id: storeId,
    });
    if (!seedErr) {
      const refreshed = await fetchAccounts();
      if (!refreshed.error) rows = refreshed.data;
    }
  }

  // Pastikan akun 1103 (Piutang Usaha) tersedia untuk pencatatan otomatis A/R
  const existingAr = rows.find((r) => r.code === '1103');
  if (!existingAr) {
    const assetParent = rows.find((r) => r.code === '1000');
    const { data: insertedAr, error: insErr } = await supabase
      .from('finance_accounts')
      .insert({
        store_id: storeId,
        code: '1103',
        name: 'Piutang Usaha',
        account_type: 'asset',
        normal_balance: 'debit',
        parent_id: assetParent?.id ?? null,
        is_postable: true,
        is_pl_account: false,
        is_system: false,
        is_active: true,
      })
      .select('id, code, name, account_type, is_postable, is_active')
      .single();

    if (!insErr && insertedAr) {
      rows = [...rows, insertedAr as FinanceAccountLite];
    } else {
      // Mungkin baru dibuat oleh request paralel; refresh sekali
      const refreshed = await fetchAccounts();
      if (!refreshed.error) rows = refreshed.data;
    }
  }

  const byCode = new Map<string, FinanceAccountLite>();
  const byId = new Map<string, FinanceAccountLite>();
  for (const acc of rows) {
    byCode.set(acc.code, acc);
    byId.set(acc.id, acc);
  }
  return { byCode, byId };
}

function getPostableAccount(
  lookup: StoreFinanceAccountLookup,
  code: string
): FinanceAccountLite | null {
  const acc = lookup.byCode.get(code);
  if (!acc || !acc.is_active || acc.is_postable === false) return null;
  return acc;
}

export function resolveCashBankAccount(
  lookup: StoreFinanceAccountLookup,
  preferredAccountId: string | null | undefined,
  paymentMethod: string
): FinanceAccountLite | null {
  if (isValidUuid(preferredAccountId)) {
    const exact = lookup.byId.get(preferredAccountId.trim());
    if (exact && exact.is_active && exact.is_postable !== false) {
      return exact;
    }
  }
  if (preferredAccountId === '1101' || paymentMethod === 'cash') {
    return getPostableAccount(lookup, '1101') ?? getPostableAccount(lookup, '1102');
  }
  return getPostableAccount(lookup, '1102') ?? getPostableAccount(lookup, '1101');
}

export async function postBalancedAutoJournal(
  supabase: SupabaseClient,
  params: {
    storeId: string;
    journalDate: string;
    description: string;
    reference: string;
    lines: ManualJournalLineInput[];
  }
): Promise<{ ok: boolean; journalId?: string; skipped?: boolean; error?: string }> {
  try {
    const cleanLines: ManualJournalLineInput[] = [];
    for (const l of params.lines) {
      const debit = round2(Math.max(0, Number(l.debit) || 0));
      const credit = round2(Math.max(0, Number(l.credit) || 0));
      if (!isValidUuid(l.account_id)) continue;
      if (debit > 0 && credit === 0) {
        cleanLines.push({
          account_id: l.account_id,
          description: l.description ?? null,
          debit,
          credit: 0,
        });
      } else if (credit > 0 && debit === 0) {
        cleanLines.push({
          account_id: l.account_id,
          description: l.description ?? null,
          debit: 0,
          credit,
        });
      }
    }

    if (cleanLines.length < 2) {
      return { ok: false, error: 'Baris jurnal otomatis kurang dari 2 sisi seimbang.' };
    }

    let totalDebit = round2(cleanLines.reduce((s, l) => s + l.debit, 0));
    let totalCredit = round2(cleanLines.reduce((s, l) => s + l.credit, 0));
    const diff = round2(totalDebit - totalCredit);

    if (Math.abs(diff) > 0.05) {
      return {
        ok: false,
        error: `Jurnal otomatis tidak seimbang (Debit ${totalDebit} vs Kredit ${totalCredit}).`,
      };
    }

    if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.05) {
      // Koreksi selisih pembulatan <= 5 sen agar lolos constraint exact balance
      const targetLine =
        diff > 0
          ? cleanLines.find((l) => l.credit > 0)
          : cleanLines.find((l) => l.debit > 0);
      if (targetLine) {
        if (diff > 0) {
          targetLine.credit = round2(targetLine.credit + diff);
        } else {
          targetLine.debit = round2(targetLine.debit + Math.abs(diff));
        }
        totalDebit = round2(cleanLines.reduce((s, l) => s + l.debit, 0));
        totalCredit = round2(cleanLines.reduce((s, l) => s + l.credit, 0));
      }
    }

    if (totalDebit <= 0 || totalDebit !== totalCredit) {
      return { ok: false, error: 'Nominal jurnal otomatis tidak valid atau tidak seimbang.' };
    }

    // Idempotency: jangan buat jurnal ganda bila reference aktif sudah ada
    const { data: existing } = await supabase
      .from('manual_journals')
      .select('id')
      .eq('store_id', params.storeId)
      .eq('reference', params.reference)
      .eq('status', 'posted')
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      return { ok: true, journalId: String(existing.id), skipped: true };
    }

    const { data, error } = await supabase.rpc('create_manual_journal', {
      p_store_id: params.storeId,
      p_journal_date: params.journalDate,
      p_description: params.description,
      p_reference: params.reference,
      p_lines: cleanLines,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    const journalObj = data as { id?: string } | null;
    return { ok: true, journalId: journalObj?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal membuat jurnal otomatis.',
    };
  }
}

export async function voidAutoJournalsByReference(
  supabase: SupabaseClient,
  storeId: string,
  reference: string
): Promise<{ voidedCount: number; errors: string[] }> {
  const errors: string[] = [];
  let voidedCount = 0;
  try {
    const { data: journals, error: findErr } = await supabase
      .from('manual_journals')
      .select('id')
      .eq('store_id', storeId)
      .eq('reference', reference)
      .eq('status', 'posted');

    if (findErr || !journals || journals.length === 0) {
      return { voidedCount: 0, errors };
    }

    for (const j of journals) {
      const { error: voidErr } = await supabase.rpc('void_manual_journal', {
        p_store_id: storeId,
        p_journal_id: j.id,
      });
      if (voidErr) {
        errors.push(voidErr.message);
      } else {
        voidedCount += 1;
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Gagal membatalkan jurnal otomatis.');
  }
  return { voidedCount, errors };
}

/**
 * Posting jurnal otomatis saat Tagihan Piutang (A/R) diterbitkan:
 *   Dr 1103 Piutang Usaha = total_amount
 *   Cr 4101 Pendapatan Penjualan = total_amount - tax_amount
 *   Cr 2102 Hutang Pajak (jika tax_amount > 0)
 */
export async function postArInvoiceJournal(
  supabase: SupabaseClient,
  storeId: string,
  invoice: ArInvoice
): Promise<{ ok: boolean; error?: string }> {
  const total = round2(invoice.total_amount);
  if (total <= 0) return { ok: true };

  const lookup = await ensureStandardFinanceAccounts(supabase, storeId);
  const arAcc = getPostableAccount(lookup, '1103');
  const revAcc = getPostableAccount(lookup, '4101') ?? getPostableAccount(lookup, '4201');
  const taxAcc = getPostableAccount(lookup, '2102');

  if (!arAcc || !revAcc) {
    return { ok: false, error: 'Akun COA 1103 (Piutang Usaha) atau 4101 (Pendapatan) belum siap.' };
  }

  const taxAmt = round2(Math.max(0, invoice.tax_amount));
  const netRev = round2(total - taxAmt);
  const lines: ManualJournalLineInput[] = [
    {
      account_id: arAcc.id,
      description: `Piutang Usaha ${invoice.invoice_number} — ${invoice.party_name}`,
      debit: total,
      credit: 0,
    },
  ];

  if (taxAmt > 0 && taxAcc && netRev > 0) {
    lines.push({
      account_id: revAcc.id,
      description: `Pendapatan Tagihan Piutang ${invoice.invoice_number}`,
      debit: 0,
      credit: netRev,
    });
    lines.push({
      account_id: taxAcc.id,
      description: `PPN / Pajak Keluaran ${invoice.invoice_number}`,
      debit: 0,
      credit: taxAmt,
    });
  } else {
    lines.push({
      account_id: revAcc.id,
      description: `Pendapatan Tagihan Piutang ${invoice.invoice_number}`,
      debit: 0,
      credit: total,
    });
  }

  return postBalancedAutoJournal(supabase, {
    storeId,
    journalDate: invoice.invoice_date,
    description: `Tagihan Piutang (A/R) ${invoice.invoice_number} — ${invoice.party_name}`,
    reference: `AR-INV:${invoice.invoice_number}`,
    lines,
  });
}

/**
 * Posting jurnal otomatis saat Pelunasan Piutang (A/R) diterima:
 *   Dr 1101/1102 (atau akun Kas/Bank terpilih) = total_received
 *   Dr 5202 Beban Lain-lain / Diskon Pelunasan = total_discount (jika > 0)
 *   Cr 1103 Piutang Usaha = total_received + total_discount
 */
export async function postArPaymentJournal(
  supabase: SupabaseClient,
  storeId: string,
  payment: ArPayment
): Promise<{ ok: boolean; error?: string }> {
  const received = round2(Math.max(0, payment.total_received));
  const discount = round2(Math.max(0, payment.total_discount));
  const settled = round2(received + discount);
  if (settled <= 0) return { ok: true };

  const lookup = await ensureStandardFinanceAccounts(supabase, storeId);
  const arAcc = getPostableAccount(lookup, '1103');
  const cashAcc = resolveCashBankAccount(lookup, payment.account_id, payment.payment_method);
  const discExpAcc = getPostableAccount(lookup, '5202') ?? getPostableAccount(lookup, '5201');

  if (!arAcc || (received > 0 && !cashAcc)) {
    return { ok: false, error: 'Akun COA Kas/Bank atau 1103 (Piutang Usaha) tidak tersedia.' };
  }

  const lines: ManualJournalLineInput[] = [];
  if (received > 0 && cashAcc) {
    lines.push({
      account_id: cashAcc.id,
      description: `Penerimaan Piutang ${payment.receipt_number} — ${payment.party_name}`,
      debit: received,
      credit: 0,
    });
  }
  if (discount > 0 && discExpAcc) {
    lines.push({
      account_id: discExpAcc.id,
      description: `Potongan / Diskon Pelunasan Piutang ${payment.receipt_number}`,
      debit: discount,
      credit: 0,
    });
  }

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  if (totalDebit <= 0) return { ok: true };

  lines.push({
    account_id: arAcc.id,
    description: `Pelunasan Piutang ${payment.receipt_number} — ${payment.party_name}`,
    debit: 0,
    credit: totalDebit,
  });

  return postBalancedAutoJournal(supabase, {
    storeId,
    journalDate: payment.payment_date,
    description: `Penerimaan Pembayaran Piutang (A/R) ${payment.receipt_number} — ${payment.party_name}`,
    reference: `AR-PAY:${payment.receipt_number}`,
    lines,
  });
}

/**
 * Posting jurnal otomatis saat Tagihan Hutang A/P (non-purchases) dicatat:
 * - Untuk tagihan dari GRN berkatalog, porsi barang katalog didebit ke 1201 (Persediaan)
 *   agar selaras dengan kenaikan stok GRN tanpa menggandakan nilai persediaan di Neraca.
 * - Untuk porsi non-katalog / biaya / tagihan langsung, didebit ke 5201 (Beban Operasional).
 * - PPN Masukan didebit ke 2102, PPh Potong dikredit ke 2102, dan Hutang dikredit ke 2101.
 */
export async function postApBillJournal(
  supabase: SupabaseClient,
  storeId: string,
  bill: ApBill,
  catalogGrnSubtotal = 0
): Promise<{ ok: boolean; error?: string }> {
  const totalAp = round2(bill.total_ap_amount);
  if (totalAp <= 0) return { ok: true };

  const lookup = await ensureStandardFinanceAccounts(supabase, storeId);
  const apAcc = getPostableAccount(lookup, '2101');
  const invAcc = getPostableAccount(lookup, '1201');
  const expAcc = getPostableAccount(lookup, '5201') ?? getPostableAccount(lookup, '5202');
  const taxAcc = getPostableAccount(lookup, '2102');

  if (!apAcc || !expAcc) {
    return { ok: false, error: 'Akun COA 2101 (Hutang Supplier) atau 5201 (Beban) belum siap.' };
  }

  const ppnAmt = taxAcc ? round2(Math.max(0, bill.ppn_amount)) : 0;
  const pphAmt = taxAcc ? round2(Math.max(0, bill.pph_amount)) : 0;
  const discAmt = round2(Math.max(0, bill.discount_amount));
  const catalogVal = invAcc ? round2(Math.max(0, catalogGrnSubtotal)) : 0;

  let discountAcc: FinanceAccountLite | null = null;
  if (discAmt > 0 && catalogVal > 0) {
    if (isValidUuid(bill.discount_account_id)) {
      const picked = lookup.byId.get(bill.discount_account_id.trim());
      if (picked && picked.is_active && picked.is_postable !== false) {
        discountAcc = picked;
      }
    }
    if (!discountAcc) {
      discountAcc = getPostableAccount(lookup, '4201');
    }
  }

  const recognizedDiscount = discountAcc && catalogVal > 0 ? discAmt : 0;
  const baseDebitNeeded = round2(totalAp - ppnAmt + pphAmt + recognizedDiscount);

  const lines: ManualJournalLineInput[] = [];

  if (baseDebitNeeded > 0) {
    const invDebit = invAcc && catalogVal > 0 ? round2(Math.min(baseDebitNeeded, catalogVal)) : 0;
    const expDebit = round2(baseDebitNeeded - invDebit);

    if (invDebit > 0 && invAcc) {
      lines.push({
        account_id: invAcc.id,
        description: `Persediaan Pembelian GRN ${bill.grn_reference ?? bill.ap_number} — ${bill.supplier_name}`,
        debit: invDebit,
        credit: 0,
      });
    }
    if (expDebit > 0) {
      lines.push({
        account_id: expAcc.id,
        description: `Pembelian / Beban Tagihan A/P ${bill.ap_number} (${bill.invoice_number})`,
        debit: expDebit,
        credit: 0,
      });
    }
    if (ppnAmt > 0 && taxAcc) {
      lines.push({
        account_id: taxAcc.id,
        description: `PPN Masukan ${bill.ap_number} (${bill.invoice_number})`,
        debit: ppnAmt,
        credit: 0,
      });
    }

    lines.push({
      account_id: apAcc.id,
      description: `Hutang Supplier ${bill.ap_number} — ${bill.supplier_name}`,
      debit: 0,
      credit: totalAp,
    });
    if (pphAmt > 0 && taxAcc) {
      lines.push({
        account_id: taxAcc.id,
        description: `PPh Potong ${bill.ap_number} (${bill.invoice_number})`,
        debit: 0,
        credit: pphAmt,
      });
    }
    if (recognizedDiscount > 0 && discountAcc) {
      lines.push({
        account_id: discountAcc.id,
        description: `Potongan Pembelian ${bill.ap_number} — ${bill.supplier_name}`,
        debit: 0,
        credit: recognizedDiscount,
      });
    }
  } else {
    // Fallback aman bila potongan DP/cicilan melampaui DPP
    const targetDebitAcc = invAcc && catalogVal > 0 ? invAcc : expAcc;
    lines.push({
      account_id: targetDebitAcc.id,
      description: `Tagihan Hutang A/P ${bill.ap_number} — ${bill.supplier_name}`,
      debit: totalAp,
      credit: 0,
    });
    lines.push({
      account_id: apAcc.id,
      description: `Hutang Supplier ${bill.ap_number} — ${bill.supplier_name}`,
      debit: 0,
      credit: totalAp,
    });
  }

  return postBalancedAutoJournal(supabase, {
    storeId,
    journalDate: bill.ap_date,
    description: `Pengakuan Hutang (A/P) ${bill.ap_number} — ${bill.supplier_name} (Inv ${bill.invoice_number})`,
    reference: `AP-BILL:${bill.ap_number}`,
    lines,
  });
}

/**
 * Posting jurnal otomatis saat Pembayaran Hutang (A/P) non-purchases dieksekusi:
 *   Dr 2101 Hutang Supplier = cashPaid + deductionAmount
 *   Cr 1101/1102 (atau akun Kas/Bank terpilih) = cashPaid
 *   Cr 4201 Potongan Pembelian / Pendapatan Lain-lain = deductionAmount (jika > 0)
 */
export async function postApPaymentJournal(
  supabase: SupabaseClient,
  storeId: string,
  params: {
    paymentNumber: string;
    paymentDate: string;
    supplierName: string;
    accountId: string | null | undefined;
    paymentType: string;
    cashPaid: number;
    deductionAmount: number;
    referenceSuffix?: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const cashPaid = round2(Math.max(0, params.cashPaid));
  const deduction = round2(Math.max(0, params.deductionAmount));
  const settled = round2(cashPaid + deduction);
  if (settled <= 0) return { ok: true };

  const lookup = await ensureStandardFinanceAccounts(supabase, storeId);
  const apAcc = getPostableAccount(lookup, '2101');
  const cashAcc = resolveCashBankAccount(lookup, params.accountId, params.paymentType);
  const discRevAcc = getPostableAccount(lookup, '4201') ?? getPostableAccount(lookup, '4101');

  if (!apAcc || (cashPaid > 0 && !cashAcc)) {
    return { ok: false, error: 'Akun COA 2101 (Hutang Supplier) atau Kas/Bank tidak tersedia.' };
  }

  const lines: ManualJournalLineInput[] = [];
  if (cashPaid > 0 && cashAcc) {
    lines.push({
      account_id: cashAcc.id,
      description: `Pembayaran Hutang ${params.paymentNumber} — ${params.supplierName}`,
      debit: 0,
      credit: cashPaid,
    });
  }
  if (deduction > 0 && discRevAcc) {
    lines.push({
      account_id: discRevAcc.id,
      description: `Potongan / Diskon Pembayaran Hutang ${params.paymentNumber}`,
      debit: 0,
      credit: deduction,
    });
  }

  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  if (totalCredit <= 0) return { ok: true };

  lines.unshift({
    account_id: apAcc.id,
    description: `Pelunasan Hutang Supplier ${params.paymentNumber} — ${params.supplierName}`,
    debit: totalCredit,
    credit: 0,
  });

  return postBalancedAutoJournal(supabase, {
    storeId,
    journalDate: params.paymentDate,
    description: `Pembayaran Hutang (A/P) ${params.paymentNumber} — ${params.supplierName}`,
    reference: `AP-PAY:${params.paymentNumber}${params.referenceSuffix ?? ''}`,
    lines,
  });
}

/**
 * Jurnal pembalik (kompensasi) apabila pembayaran A/P yang sebelumnya sudah disinkronkan
 * ke tabel purchases via record_purchase_payment dibatalkan (void).
 */
export async function postApPurchaseReversalJournal(
  supabase: SupabaseClient,
  storeId: string,
  params: {
    paymentNumber: string;
    paymentDate: string;
    supplierName: string;
    accountId: string | null | undefined;
    paymentType: string;
    cashAmount: number;
  }
): Promise<{ ok: boolean; error?: string }> {
  const amount = round2(Math.max(0, params.cashAmount));
  if (amount <= 0) return { ok: true };

  const lookup = await ensureStandardFinanceAccounts(supabase, storeId);
  const apAcc = getPostableAccount(lookup, '2101');
  const cashAcc = resolveCashBankAccount(lookup, params.accountId, params.paymentType);

  if (!apAcc || !cashAcc) {
    return { ok: false, error: 'Akun COA 2101 atau Kas/Bank tidak tersedia untuk jurnal koreksi.' };
  }

  return postBalancedAutoJournal(supabase, {
    storeId,
    journalDate: params.paymentDate,
    description: `Koreksi Void Pembayaran A/P ${params.paymentNumber} — ${params.supplierName}`,
    reference: `AP-PAY-VOID:${params.paymentNumber}`,
    lines: [
      {
        account_id: cashAcc.id,
        description: `Pembalikan Kas/Bank Void ${params.paymentNumber}`,
        debit: amount,
        credit: 0,
      },
      {
        account_id: apAcc.id,
        description: `Pemulihan Saldo Hutang Void ${params.paymentNumber}`,
        debit: 0,
        credit: amount,
      },
    ],
  });
}

/**
 * Memperkaya hasil RPC get_balance_sheet tanpa mengubah kontrak/tanda tangan RPC:
 * 1. Memisahkan saldo akun 1103 (Piutang Usaha) dari baris 1301 (Aset Lain/Peralatan)
 *    menjadi baris tersendiri '1103' pada bagian Aset.
 * 2. Menambahkan mutasi jurnal posted pada akun 2101 (Hutang Supplier / A/P non-purchases)
 *    yang diabaikan oleh query agregasi manual di RPC lama agar Neraca akurat & seimbang.
 */
export async function enrichBalanceSheetReport(
  supabase: SupabaseClient,
  storeId: string,
  asOfDate: string,
  report: BalanceSheetReport | null
): Promise<BalanceSheetReport | null> {
  if (!report) return null;

  try {
    const [{ data: targetAccounts, error: accErr }, { data: journals, error: jErr }] =
      await Promise.all([
        supabase
          .from('finance_accounts')
          .select('id, code, name')
          .eq('store_id', storeId)
          .in('code', ['1103', '2101']),
        supabase
          .from('manual_journals')
          .select('id')
          .eq('store_id', storeId)
          .eq('status', 'posted')
          .lte('journal_date', asOfDate),
      ]);

    if (accErr || jErr || !targetAccounts || targetAccounts.length === 0) {
      return report;
    }

    const acc1103 = targetAccounts.find((a) => a.code === '1103');
    const acc2101 = targetAccounts.find((a) => a.code === '2101');
    const targetIds = targetAccounts.map((a) => a.id as string);

    let ar1103Balance = 0;
    let manualAp2101Balance = 0;

    if (journals && journals.length > 0) {
      const journalIds = journals.map((j) => j.id as string);
      const { data: lines, error: lErr } = await supabase
        .from('manual_journal_lines')
        .select('account_id, debit, credit')
        .eq('store_id', storeId)
        .in('journal_id', journalIds)
        .in('account_id', targetIds);

      if (!lErr && lines) {
        for (const line of lines) {
          const debit = Number(line.debit ?? 0);
          const credit = Number(line.credit ?? 0);
          if (acc1103 && line.account_id === acc1103.id) {
            ar1103Balance += debit - credit;
          } else if (acc2101 && line.account_id === acc2101.id) {
            manualAp2101Balance += credit - debit;
          }
        }
      }
    }

    ar1103Balance = round2(ar1103Balance);
    manualAp2101Balance = round2(manualAp2101Balance);

    // 1. Pisahkan 1103 (Piutang Usaha) dari baris 1301 pada Aset (total_assets tidak berubah)
    const nextAssets: BalanceSheetLine[] = (report.assets ?? []).map((line) => {
      if (line.code === '1301' && Math.abs(ar1103Balance) >= 0.01) {
        return {
          ...line,
          amount: round2(Number(line.amount || 0) - ar1103Balance),
        };
      }
      return { ...line, amount: round2(Number(line.amount || 0)) };
    });

    if ((acc1103 || Math.abs(ar1103Balance) >= 0.01) && !nextAssets.some((a) => a.code === '1103')) {
      nextAssets.push({
        code: '1103',
        name: acc1103?.name || 'Piutang Usaha',
        amount: ar1103Balance,
      });
      nextAssets.sort((a, b) => a.code.localeCompare(b.code));
    }

    // 2. Tambahkan saldo jurnal 2101 ke baris 2101 Liabilitas dan hitung ulang total/selisih
    const nextLiabilities: BalanceSheetLine[] = (report.liabilities ?? []).map((line) => {
      if (line.code === '2101' && Math.abs(manualAp2101Balance) >= 0.01) {
        return {
          ...line,
          amount: round2(Number(line.amount || 0) + manualAp2101Balance),
        };
      }
      return { ...line, amount: round2(Number(line.amount || 0)) };
    });

    const totalAssets = round2(Number(report.total_assets || 0));
    const totalLiabilities = round2(Number(report.total_liabilities || 0) + manualAp2101Balance);
    const totalEquity = round2(Number(report.total_equity || 0));
    const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    const difference = round2(totalAssets - totalLiabilitiesAndEquity);

    return {
      ...report,
      assets: nextAssets,
      liabilities: nextLiabilities,
      total_assets: totalAssets,
      total_liabilities: totalLiabilities,
      total_equity: totalEquity,
      total_liabilities_and_equity: totalLiabilitiesAndEquity,
      difference,
      is_balanced: Math.abs(difference) < 1,
    };
  } catch {
    return report;
  }
}
