import type {
  ApBill,
  ApPayment,
  ArInvoice,
  ArPayment,
  BusinessCustomizationRequest,
  ProcurementOrder,
  ProcurementReceipt,
  ProcurementRequest,
  StockDistribution,
} from './enterprise';
import type { BusinessType } from '@/lib/business-profile';

export type CanonicalStoreRole = 'owner' | 'kasir' | 'produksi';
export type StoreRole = CanonicalStoreRole | 'admin' | 'cashier';
export type PaymentMethod = 'cash' | 'qris' | 'transfer';
export type StockChangeType = 'initial' | 'sale' | 'restock' | 'adjustment';
export type TransactionStatus = 'completed' | 'voided';
export type StockAdjustmentMode = 'add' | 'subtract' | 'set_physical';
export type StockCardActivityType = 'sale' | 'void' | 'restock' | 'opname' | 'initial';
export type PurchasePaymentType = 'cash_full' | 'installment';
export type PurchasePaymentStatus = 'paid' | 'partial' | 'unpaid';
export type PurchaseStatus = 'completed' | 'voided';
export type PurchaseItemType = 'product' | 'ingredient';
export type IngredientLogReferenceType =
  | 'initial'
  | 'purchase'
  | 'opname'
  | 'void_purchase'
  | 'recipe_usage'
  | 'adjustment';

export type StorePlanType = 'trial' | 'monthly' | 'yearly' | 'per_tx';
export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'suspended';

export type Store = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  default_tax_rate: number;
  tax_inclusive?: boolean;
  service_charge_rate?: number;
  receipt_footer: string | null;
  tagline?: string | null;
  tax_id?: string | null;
  business_type?: BusinessType;
  webhook_secret?: string | null;
  plan_type?: StorePlanType;
  subscription_status?: SubscriptionStatus;
  trial_ends_at?: string;
  subscription_ends_at?: string | null;
  per_tx_fee?: number;
  charge_fee_to_customer?: boolean;
  created_at: string;
  updated_at: string;
};

export type StoreBillingSummary = {
  store_id: string;
  plan_type: StorePlanType;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string | null;
  subscription_ends_at: string | null;
  per_tx_fee: number;
  charge_fee_to_customer: boolean;
  period_from: string;
  period_to: string;
  completed_tx_count: number;
  estimated_bill_amount: number;
  customer_charged_fee_total: number;
  merchant_absorbed_fee_total: number;
};

export type StoreMember = {
  id: string;
  store_id: string;
  user_id: string;
  role: StoreRole;
  is_active: boolean;
  display_name: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type TeamMemberItem = {
  id: string;
  store_id: string;
  user_id: string;
  role: CanonicalStoreRole;
  is_active: boolean;
  display_name: string;
  email: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  last_sign_in_at: string | null;
};

export type Category = {
  id: string;
  store_id: string;
  name: string;
  created_at: string;
};

export type Product = {
  id: string;
  store_id: string;
  name: string;
  sku: string | null;
  category: string;
  category_id: string | null;
  unit: string;
  selling_price: number;
  cost_price: number;
  stock: number;
  min_stock: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type Transaction = {
  id: string;
  store_id: string;
  cashier_id: string;
  receipt_number: string;
  subtotal: number;
  discount_amount: number;
  service_charge_rate?: number;
  service_charge_amount?: number;
  tax_rate: number;
  tax_inclusive?: boolean;
  tax_amount: number;
  app_fee_amount?: number;
  total_amount: number;
  payment_method: PaymentMethod;
  amount_paid: number;
  change_amount: number;
  status: TransactionStatus;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  customer_name?: string | null;
  table_number?: string | null;
  shift_id?: string | null;
  open_bill_id?: string | null;
  order_channel?: string;
  external_order_id?: string | null;
  platform_commission?: number;
  notes: string | null;
  created_at: string;
};

export type TransactionItem = {
  id: string;
  transaction_id: string;
  product_id: string;
  product_name_snapshot: string;
  variant_summary?: string | null;
  quantity: number;
  price_adjustment?: number;
  unit_price: number;
  unit_cost: number;
  line_subtotal: number;
  line_cogs: number;
  created_at: string;
};

export type StockLog = {
  id: string;
  store_id: string;
  product_id: string;
  transaction_id: string | null;
  change_type: StockChangeType;
  quantity_change: number;
  stock_before: number;
  stock_after: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type Expense = {
  id: string;
  store_id: string;
  expense_date: string;
  category: string;
  amount: number;
  description: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type ExpenseCategoryBreakdown = {
  category: string;
  total: number;
  count: number;
};

export type FinanceAccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export type FinanceAccount = {
  id: string;
  store_id: string;
  code: string;
  name: string;
  account_type: FinanceAccountType;
  normal_balance: 'debit' | 'credit';
  parent_id?: string | null;
  is_postable?: boolean;
  is_pl_account?: boolean;
  is_system: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ManualJournal = {
  id: string;
  store_id: string;
  journal_number: string;
  journal_date: string;
  description: string;
  reference: string | null;
  total_debit: number;
  total_credit: number;
  status: 'posted' | 'voided';
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type ManualJournalLine = {
  id: string;
  store_id: string;
  journal_id: string;
  account_id: string;
  description: string | null;
  debit: number;
  credit: number;
  created_at: string;
};

export type ManualJournalLineInput = {
  account_id: string;
  description?: string | null;
  debit: number;
  credit: number;
};

export type GeneralLedgerEntry = {
  entry_date: string;
  ref_no: string;
  source: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
};

export type GeneralLedgerReport = {
  account: FinanceAccount;
  from_date: string;
  to_date: string;
  opening_balance: number;
  total_debit: number;
  total_credit: number;
  closing_balance: number;
  entries: GeneralLedgerEntry[];
};

export type BalanceSheetLine = {
  code: string;
  name: string;
  amount: number;
};

export type BalanceSheetReport = {
  as_of_date: string;
  assets: BalanceSheetLine[];
  liabilities: BalanceSheetLine[];
  equity: BalanceSheetLine[];
  total_assets: number;
  total_liabilities: number;
  total_equity: number;
  total_liabilities_and_equity: number;
  difference: number;
  is_balanced: boolean;
};

export type CashFlowLine = {
  label: string;
  amount: number;
};

export type CashFlowReport = {
  from_date: string;
  to_date: string;
  inflows: CashFlowLine[];
  outflows: CashFlowLine[];
  total_cash_in: number;
  total_cash_out: number;
  net_cash_flow: number;
};

export type FinanceSummary = {
  completed_transactions: number;
  net_sales: number;
  total_tax: number;
  total_discount: number;
  total_cogs: number;
  gross_profit: number;
  total_expenses: number;
  expense_count: number;
  net_profit: number;
  expenses_by_category: ExpenseCategoryBreakdown[];
};

export type StockAdjustment = {
  id: string;
  store_id: string;
  product_id: string;
  adjustment_mode: StockAdjustmentMode;
  reason: string;
  stock_before: number;
  quantity_change: number;
  stock_after: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type StockCardRow = {
  id: string;
  created_at: string;
  activity_type: StockCardActivityType;
  change_type: StockChangeType;
  transaction_id: string | null;
  receipt_number: string | null;
  stock_before: number;
  quantity_change: number;
  stock_after: number;
  notes: string | null;
};

export type StockCardSummary = {
  opening_stock: number;
  total_in: number;
  total_out: number;
  closing_stock: number;
  current_stock: number;
  total_mutations: number;
};

export type StockCardResult = {
  product: Product;
  summary: StockCardSummary;
  rows: StockCardRow[];
};

export type RecordStockOpnameResult = {
  product: Product;
  adjustment: StockAdjustment;
};

export type Supplier = {
  id: string;
  store_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type Purchase = {
  id: string;
  store_id: string;
  supplier_id: string;
  invoice_number: string;
  purchase_date: string;
  payment_type: PurchasePaymentType;
  payment_status: PurchasePaymentStatus;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  notes: string | null;
  status: PurchaseStatus;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PurchaseItem = {
  id: string;
  purchase_id: string;
  item_type: PurchaseItemType;
  product_id: string | null;
  ingredient_id: string | null;
  product_name_snapshot: string;
  quantity: number;
  unit_cost: number;
  subtotal: number;
  purchase_unit_snapshot: string | null;
  base_unit_snapshot: string | null;
  conversion_factor_snapshot: number | null;
  qty_in_base_unit: number | null;
  created_at: string;
};

export type PurchasePayment = {
  id: string;
  store_id: string;
  purchase_id: string;
  amount: number;
  payment_date: string;
  payment_method: PaymentMethod;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type PurchaseItemInput = {
  product_id?: string | null;
  ingredient_id?: string | null;
  quantity: number;
  unit_cost: number;
};

export type Ingredient = {
  id: string;
  store_id: string;
  name: string;
  category: string;
  base_unit: string;
  purchase_unit: string;
  conversion_factor: number;
  current_stock: number;
  unit_cost: number;
  min_stock: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type IngredientStockLog = {
  id: string;
  store_id: string;
  ingredient_id: string;
  change_qty: number;
  balance_after: number;
  unit_cost: number;
  reference_type: IngredientLogReferenceType;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type ProductRecipe = {
  id: string;
  store_id: string;
  product_id: string;
  ingredient_id: string;
  qty_per_unit: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type RecipeItemInput = {
  ingredient_id: string;
  qty_per_unit: number;
  notes?: string | null;
};

export type SaveProductRecipeResult = {
  product_id: string;
  calculated_hpp: number;
  recipe_count: number;
};

export type ProduceFromRecipeResult = {
  product_id: string;
  product_name: string;
  unit: string;
  produced_qty: number;
  new_stock: number;
  recipe_hpp: number;
  consumed_ingredients: {
    ingredient_id: string;
    ingredient_name: string;
    base_unit: string;
    consumed_qty: number;
    balance_after: number;
  }[];
};

export type CreatePurchaseResult = {
  purchase: Purchase;
  supplier_name: string;
  initial_payment: PurchasePayment | null;
};

export type RecordPurchasePaymentResult = {
  purchase: Purchase;
  payment: PurchasePayment;
};

export type ProductOptionType = 'variant' | 'modifier';

export type ProductOption = {
  id: string;
  store_id: string;
  product_id: string;
  group_name: string;
  name: string;
  option_type: ProductOptionType;
  price_delta: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type OpenBillItem = {
  product_id: string;
  quantity: number;
  option_ids?: string[];
  variant_summary?: string | null;
  product_name?: string;
  unit_price?: number;
};

export type OpenBill = {
  id: string;
  store_id: string;
  bill_number: string;
  customer_name: string | null;
  table_number: string | null;
  notes: string | null;
  items: OpenBillItem[];
  discount_amount: number;
  status: 'open' | 'paid' | 'cancelled';
  transaction_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CashierShift = {
  id: string;
  store_id: string;
  cashier_id: string;
  cashier_name: string | null;
  status: 'open' | 'closed';
  opening_cash: number;
  cash_sales_total: number;
  non_cash_sales_total: number;
  cash_in_total: number;
  cash_out_total: number;
  expected_cash: number;
  actual_cash: number | null;
  variance: number | null;
  notes: string | null;
  opened_at: string;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CashierShiftMovement = {
  id: string;
  store_id: string;
  shift_id: string;
  movement_type: 'cash_in' | 'cash_out';
  amount: number;
  reason: string;
  created_by: string | null;
  created_at: string;
};

export type ShiftLiveSummary = {
  shift_id: string;
  status: 'open' | 'closed';
  opening_cash: number;
  transaction_count: number;
  cash_sales_total: number;
  non_cash_sales_total: number;
  cash_in_total: number;
  cash_out_total: number;
  expected_cash: number;
  actual_cash: number | null;
  variance: number | null;
};

export type OnlineOrderChannel =
  | 'gofood'
  | 'grabfood'
  | 'shopeefood'
  | 'online_web'
  | 'other';

export type OnlineOrderStatus = 'incoming' | 'accepted' | 'completed' | 'rejected';

export type OnlineOrderItem = {
  product_id: string | null;
  external_sku?: string | null;
  product_name: string;
  variant_summary?: string | null;
  quantity: number;
  unit_price: number;
};

export type OnlineOrder = {
  id: string;
  store_id: string;
  channel: OnlineOrderChannel;
  external_order_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  delivery_address: string | null;
  notes: string | null;
  items: OnlineOrderItem[];
  subtotal: number;
  discount_amount: number;
  delivery_fee: number;
  platform_commission: number;
  total_amount: number;
  status: OnlineOrderStatus;
  rejection_reason: string | null;
  transaction_id: string | null;
  source_type: 'webhook' | 'manual' | 'simulator';
  raw_payload: Record<string, unknown> | null;
  processed_by: string | null;
  processed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type OnlineOrderReceiptItem = {
  product_id: string;
  product_name: string;
  variant_summary?: string | null;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  line_subtotal: number;
  line_cogs: number;
};

export type OnlineOrderSaleReceipt = {
  transaction_id: string;
  store_id: string;
  receipt_number: string;
  order_channel: OnlineOrderChannel;
  external_order_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  delivery_address: string | null;
  subtotal: number;
  discount_amount: number;
  delivery_fee: number;
  platform_commission: number;
  total_amount: number;
  notes: string | null;
  created_at: string;
  items: OnlineOrderReceiptItem[];
};

export type ConfirmOnlineOrderResult = {
  order: OnlineOrder;
  receipt: OnlineOrderSaleReceipt;
};

export type IngestWebhookResult = {
  duplicated: boolean;
  order: OnlineOrder;
};

export type CheckoutItemInput = {
  product_id: string;
  quantity: number;
  option_ids?: string[];
};

export type CheckoutReceiptItem = {
  product_id: string;
  product_name: string;
  variant_summary?: string | null;
  quantity: number;
  price_adjustment?: number;
  unit_price: number;
  unit_cost: number;
  line_subtotal: number;
  line_cogs: number;
};

export type CheckoutReceiptResult = {
  transaction_id: string;
  store_id: string;
  receipt_number: string;
  status: TransactionStatus;
  subtotal: number;
  discount_amount: number;
  service_charge_rate?: number;
  service_charge_amount?: number;
  tax_rate: number;
  tax_inclusive?: boolean;
  tax_amount: number;
  app_fee_amount?: number;
  total_amount: number;
  payment_method: PaymentMethod;
  amount_paid: number;
  change_amount: number;
  customer_name?: string | null;
  table_number?: string | null;
  shift_id?: string | null;
  open_bill_id?: string | null;
  order_channel?: string;
  external_order_id?: string | null;
  platform_commission?: number;
  notes: string | null;
  created_at: string;
  items: CheckoutReceiptItem[];
};

export type Database = {
  public: {
    Tables: {
      stores: {
        Row: Store;
        Insert: {
          id?: string;
          name: string;
          address?: string | null;
          phone?: string | null;
          default_tax_rate?: number;
          receipt_footer?: string | null;
        };
        Update: {
          name?: string;
          address?: string | null;
          phone?: string | null;
          default_tax_rate?: number;
          tax_inclusive?: boolean;
          service_charge_rate?: number;
          receipt_footer?: string | null;
          tagline?: string | null;
          tax_id?: string | null;
          business_type?: BusinessType;
          charge_fee_to_customer?: boolean;
        };
        Relationships: [];
      };
      store_members: {
        Row: StoreMember;
        Insert: {
          id?: string;
          store_id: string;
          user_id: string;
          role?: StoreRole;
          is_active?: boolean;
          display_name?: string | null;
          email?: string | null;
          notes?: string | null;
        };
        Update: {
          role?: StoreRole;
          is_active?: boolean;
          display_name?: string | null;
          email?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      categories: {
        Row: Category;
        Insert: {
          id?: string;
          store_id: string;
          name: string;
        };
        Update: {
          name?: string;
        };
        Relationships: [];
      };
      products: {
        Row: Product;
        Insert: {
          id?: string;
          store_id: string;
          name: string;
          sku?: string | null;
          category?: string;
          category_id?: string | null;
          unit?: string;
          selling_price: number;
          cost_price?: number;
          stock?: number;
          min_stock?: number;
          is_active?: boolean;
        };
        Update: {
          name?: string;
          sku?: string | null;
          category?: string;
          category_id?: string | null;
          unit?: string;
          selling_price?: number;
          cost_price?: number;
          stock?: number;
          min_stock?: number;
          is_active?: boolean;
        };
        Relationships: [];
      };
      transactions: {
        Row: Transaction;
        Insert: {
          id?: string;
          store_id: string;
          cashier_id: string;
          receipt_number: string;
          subtotal: number;
          discount_amount?: number;
          tax_rate?: number;
          tax_amount?: number;
          total_amount: number;
          payment_method: PaymentMethod;
          amount_paid: number;
          change_amount?: number;
          status?: TransactionStatus;
          notes?: string | null;
        };
        Update: {
          status?: TransactionStatus;
          void_reason?: string | null;
          voided_by?: string | null;
          voided_at?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      transaction_items: {
        Row: TransactionItem;
        Insert: {
          id?: string;
          transaction_id: string;
          product_id: string;
          product_name_snapshot: string;
          quantity: number;
          unit_price: number;
          unit_cost: number;
          line_subtotal: number;
          line_cogs: number;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      stock_logs: {
        Row: StockLog;
        Insert: {
          id?: string;
          store_id: string;
          product_id: string;
          transaction_id?: string | null;
          change_type: StockChangeType;
          quantity_change: number;
          stock_before: number;
          stock_after: number;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      expenses: {
        Row: Expense;
        Insert: {
          id?: string;
          store_id: string;
          expense_date: string;
          category: string;
          amount: number;
          description?: string | null;
          created_by?: string | null;
        };
        Update: {
          expense_date?: string;
          category?: string;
          amount?: number;
          description?: string | null;
        };
        Relationships: [];
      };
      stock_adjustments: {
        Row: StockAdjustment;
        Insert: {
          id?: string;
          store_id: string;
          product_id: string;
          adjustment_mode: StockAdjustmentMode;
          reason: string;
          stock_before: number;
          quantity_change: number;
          stock_after: number;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      suppliers: {
        Row: Supplier;
        Insert: {
          id?: string;
          store_id: string;
          name: string;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          is_active?: boolean;
        };
        Update: {
          name?: string;
          phone?: string | null;
          address?: string | null;
          notes?: string | null;
          is_active?: boolean;
        };
        Relationships: [];
      };
      purchases: {
        Row: Purchase;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      purchase_items: {
        Row: PurchaseItem;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      purchase_payments: {
        Row: PurchasePayment;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      ingredients: {
        Row: Ingredient;
        Insert: {
          id?: string;
          store_id: string;
          name: string;
          category?: string;
          base_unit?: string;
          purchase_unit?: string;
          conversion_factor?: number;
          current_stock?: number;
          unit_cost?: number;
          min_stock?: number;
          is_active?: boolean;
        };
        Update: {
          name?: string;
          category?: string;
          base_unit?: string;
          purchase_unit?: string;
          conversion_factor?: number;
          current_stock?: number;
          unit_cost?: number;
          min_stock?: number;
          is_active?: boolean;
        };
        Relationships: [];
      };
      ingredient_stock_logs: {
        Row: IngredientStockLog;
        Insert: {
          id?: string;
          store_id: string;
          ingredient_id: string;
          change_qty: number;
          balance_after: number;
          unit_cost?: number;
          reference_type: IngredientLogReferenceType;
          reference_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      product_recipes: {
        Row: ProductRecipe;
        Insert: {
          id?: string;
          store_id: string;
          product_id: string;
          ingredient_id: string;
          qty_per_unit: number;
          notes?: string | null;
        };
        Update: {
          qty_per_unit?: number;
          notes?: string | null;
        };
        Relationships: [];
      };
      product_options: {
        Row: ProductOption;
        Insert: {
          id?: string;
          store_id: string;
          product_id: string;
          group_name?: string;
          name: string;
          option_type?: ProductOptionType;
          price_delta?: number;
          is_active?: boolean;
          sort_order?: number;
        };
        Update: {
          group_name?: string;
          name?: string;
          option_type?: ProductOptionType;
          price_delta?: number;
          is_active?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      open_bills: {
        Row: OpenBill;
        Insert: {
          id?: string;
          store_id: string;
          bill_number: string;
          customer_name?: string | null;
          table_number?: string | null;
          notes?: string | null;
          items?: OpenBillItem[];
          discount_amount?: number;
          status?: 'open' | 'paid' | 'cancelled';
          transaction_id?: string | null;
          created_by?: string | null;
        };
        Update: {
          customer_name?: string | null;
          table_number?: string | null;
          notes?: string | null;
          items?: OpenBillItem[];
          discount_amount?: number;
          status?: 'open' | 'paid' | 'cancelled';
          transaction_id?: string | null;
        };
        Relationships: [];
      };
      cashier_shifts: {
        Row: CashierShift;
        Insert: {
          id?: string;
          store_id: string;
          cashier_id: string;
          cashier_name?: string | null;
          status?: 'open' | 'closed';
          opening_cash?: number;
          notes?: string | null;
        };
        Update: {
          status?: 'open' | 'closed';
          actual_cash?: number | null;
          variance?: number | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      cashier_shift_movements: {
        Row: CashierShiftMovement;
        Insert: {
          id?: string;
          store_id: string;
          shift_id: string;
          movement_type: 'cash_in' | 'cash_out';
          amount: number;
          reason: string;
          created_by?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      finance_accounts: {
        Row: FinanceAccount;
        Insert: {
          id?: string;
          store_id: string;
          code: string;
          name: string;
          account_type: FinanceAccountType;
          normal_balance: 'debit' | 'credit';
          parent_id?: string | null;
          is_postable?: boolean;
          is_pl_account?: boolean;
          is_system?: boolean;
          is_active?: boolean;
        };
        Update: {
          name?: string;
          parent_id?: string | null;
          is_postable?: boolean;
          is_pl_account?: boolean;
          is_active?: boolean;
        };
        Relationships: [];
      };
      manual_journals: {
        Row: ManualJournal;
        Insert: {
          id?: string;
          store_id: string;
          journal_number: string;
          journal_date: string;
          description: string;
          reference?: string | null;
          total_debit: number;
          total_credit: number;
          status?: 'posted' | 'voided';
          created_by?: string | null;
        };
        Update: {
          status?: 'posted' | 'voided';
        };
        Relationships: [];
      };
      manual_journal_lines: {
        Row: ManualJournalLine;
        Insert: {
          id?: string;
          store_id: string;
          journal_id: string;
          account_id: string;
          description?: string | null;
          debit?: number;
          credit?: number;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      online_orders: {
        Row: OnlineOrder;
        Insert: {
          id?: string;
          store_id: string;
          channel: OnlineOrderChannel;
          external_order_id: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          driver_name?: string | null;
          driver_phone?: string | null;
          delivery_address?: string | null;
          notes?: string | null;
          items?: OnlineOrderItem[];
          subtotal?: number;
          discount_amount?: number;
          delivery_fee?: number;
          platform_commission?: number;
          total_amount?: number;
          status?: OnlineOrderStatus;
          rejection_reason?: string | null;
          transaction_id?: string | null;
          source_type?: 'webhook' | 'manual' | 'simulator';
        };
        Update: {
          items?: OnlineOrderItem[];
          status?: OnlineOrderStatus;
          rejection_reason?: string | null;
          transaction_id?: string | null;
        };
        Relationships: [];
      };
      ar_invoices: {
        Row: ArInvoice;
        Insert: Partial<ArInvoice> & {
          store_id: string;
          invoice_number: string;
          invoice_date: string;
          due_date: string;
          party_name: string;
          created_by?: string | null;
        };
        Update: Partial<ArInvoice>;
        Relationships: [];
      };
      ar_payments: {
        Row: ArPayment;
        Insert: Partial<ArPayment> & {
          store_id: string;
          receipt_number: string;
          payment_date: string;
          party_name: string;
          created_by?: string | null;
        };
        Update: Partial<ArPayment>;
        Relationships: [];
      };
      ap_bills: {
        Row: ApBill;
        Insert: Partial<ApBill> & {
          store_id: string;
          ap_number: string;
          ap_date: string;
          due_date: string;
          supplier_name: string;
          invoice_number: string;
          created_by?: string | null;
        };
        Update: Partial<ApBill>;
        Relationships: [];
      };
      ap_payments: {
        Row: ApPayment;
        Insert: Partial<ApPayment> & {
          store_id: string;
          payment_number: string;
          payment_date: string;
          supplier_name: string;
          created_by?: string | null;
        };
        Update: Partial<ApPayment>;
        Relationships: [];
      };
      procurement_requests: {
        Row: ProcurementRequest;
        Insert: Partial<ProcurementRequest> & {
          store_id: string;
          pr_number: string;
          pr_date: string;
          requester_unit: string;
          created_by?: string | null;
        };
        Update: Partial<ProcurementRequest>;
        Relationships: [];
      };
      procurement_orders: {
        Row: ProcurementOrder;
        Insert: Partial<ProcurementOrder> & {
          store_id: string;
          po_number: string;
          po_date: string;
          supplier_name: string;
          created_by?: string | null;
        };
        Update: Partial<ProcurementOrder>;
        Relationships: [];
      };
      procurement_receipts: {
        Row: ProcurementReceipt;
        Insert: Partial<ProcurementReceipt> & {
          store_id: string;
          grn_number: string;
          receipt_date: string;
          supplier_name: string;
          received_by?: string | null;
        };
        Update: Partial<ProcurementReceipt>;
        Relationships: [];
      };
      stock_distributions: {
        Row: StockDistribution;
        Insert: Partial<StockDistribution> & {
          store_id: string;
          dist_number: string;
          dist_date: string;
          from_location: string;
          to_location: string;
          sent_by?: string | null;
        };
        Update: Partial<StockDistribution>;
        Relationships: [];
      };
      business_customization_requests: {
        Row: BusinessCustomizationRequest;
        Insert: Partial<BusinessCustomizationRequest> & {
          store_id: string;
          target_business_type: string;
          created_by?: string | null;
        };
        Update: Partial<BusinessCustomizationRequest>;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      create_store_with_owner: {
        Args: {
          p_name: string;
          p_address?: string | null;
          p_phone?: string | null;
          p_default_tax_rate?: number;
          p_receipt_footer?: string | null;
        };
        Returns: Store;
      };
      process_checkout: {
        Args: {
          p_store_id: string;
          p_items: CheckoutItemInput[];
          p_payment_method: PaymentMethod;
          p_amount_paid?: number | null;
          p_discount_amount?: number;
          p_notes?: string | null;
          p_customer_name?: string | null;
          p_table_number?: string | null;
          p_open_bill_id?: string | null;
        };
        Returns: CheckoutReceiptResult;
      };
      adjust_product_stock: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_change_type: StockChangeType;
          p_quantity_change: number;
          p_notes?: string | null;
        };
        Returns: Product;
      };
      void_transaction: {
        Args: {
          p_store_id: string;
          p_transaction_id: string;
          p_void_reason: string;
        };
        Returns: Transaction;
      };
      get_finance_summary: {
        Args: {
          p_store_id: string;
          p_from_date: string;
          p_to_date: string;
        };
        Returns: FinanceSummary;
      };
      record_stock_opname: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_mode: StockAdjustmentMode;
          p_value: number;
          p_reason: string;
          p_notes?: string | null;
        };
        Returns: RecordStockOpnameResult;
      };
      get_stock_card: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_from_date: string;
          p_to_date: string;
          p_mutation_type?: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: StockCardResult;
      };
      create_purchase: {
        Args: {
          p_store_id: string;
          p_supplier_id: string;
          p_purchase_date: string;
          p_payment_type: PurchasePaymentType;
          p_initial_paid_amount?: number;
          p_payment_method?: PaymentMethod;
          p_items?: PurchaseItemInput[];
          p_invoice_number?: string | null;
          p_notes?: string | null;
        };
        Returns: CreatePurchaseResult;
      };
      record_purchase_payment: {
        Args: {
          p_store_id: string;
          p_purchase_id: string;
          p_amount: number;
          p_payment_date?: string | null;
          p_payment_method?: PaymentMethod;
          p_notes?: string | null;
        };
        Returns: RecordPurchasePaymentResult;
      };
      void_purchase: {
        Args: {
          p_store_id: string;
          p_purchase_id: string;
          p_void_reason: string;
        };
        Returns: Purchase;
      };
      save_product_recipe: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_items: RecipeItemInput[];
        };
        Returns: SaveProductRecipeResult;
      };
      produce_product_from_recipe: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_qty: number;
          p_notes?: string | null;
        };
        Returns: ProduceFromRecipeResult;
      };
      sync_recipe_hpp_for_store: {
        Args: {
          p_store_id: string;
        };
        Returns: number;
      };
      update_store_settings: {
        Args: {
          p_store_id: string;
          p_name: string;
          p_address?: string | null;
          p_phone?: string | null;
          p_receipt_footer?: string | null;
          p_tagline?: string | null;
          p_tax_id?: string | null;
          p_default_tax_rate?: number | null;
          p_tax_inclusive?: boolean | null;
          p_service_charge_rate?: number | null;
          p_charge_fee_to_customer?: boolean | null;
        };
        Returns: Store;
      };
      open_cashier_shift: {
        Args: {
          p_store_id: string;
          p_opening_cash?: number;
          p_notes?: string | null;
        };
        Returns: CashierShift;
      };
      add_shift_cash_movement: {
        Args: {
          p_store_id: string;
          p_shift_id: string;
          p_movement_type: 'cash_in' | 'cash_out';
          p_amount: number;
          p_reason: string;
        };
        Returns: CashierShiftMovement;
      };
      get_shift_live_summary: {
        Args: {
          p_store_id: string;
          p_shift_id: string;
        };
        Returns: ShiftLiveSummary;
      };
      close_cashier_shift: {
        Args: {
          p_store_id: string;
          p_shift_id: string;
          p_actual_cash: number;
          p_notes?: string | null;
        };
        Returns: CashierShift;
      };
      list_store_team_members: {
        Args: { p_store_id: string };
        Returns: TeamMemberItem[];
      };
      add_store_team_member_by_email: {
        Args: {
          p_store_id: string;
          p_email: string;
          p_role: string;
          p_display_name?: string | null;
          p_notes?: string | null;
        };
        Returns: TeamMemberItem;
      };
      update_store_team_member: {
        Args: {
          p_store_id: string;
          p_member_id: string;
          p_role?: string | null;
          p_is_active?: boolean | null;
          p_display_name?: string | null;
          p_notes?: string | null;
        };
        Returns: TeamMemberItem;
      };
      seed_default_finance_accounts: {
        Args: { p_store_id: string };
        Returns: number;
      };
      update_finance_account: {
        Args: {
          p_store_id: string;
          p_account_id: string;
          p_name?: string | null;
          p_is_postable?: boolean | null;
          p_is_active?: boolean | null;
          p_parent_id?: string | null;
          p_clear_parent?: boolean;
        };
        Returns: FinanceAccount;
      };
      create_manual_journal: {
        Args: {
          p_store_id: string;
          p_journal_date: string;
          p_description: string;
          p_reference?: string | null;
          p_lines: ManualJournalLineInput[];
        };
        Returns: ManualJournal;
      };
      void_manual_journal: {
        Args: {
          p_store_id: string;
          p_journal_id: string;
        };
        Returns: ManualJournal;
      };
      get_general_ledger: {
        Args: {
          p_store_id: string;
          p_account_id: string;
          p_from_date: string;
          p_to_date: string;
        };
        Returns: GeneralLedgerReport;
      };
      get_balance_sheet: {
        Args: {
          p_store_id: string;
          p_as_of_date: string;
        };
        Returns: BalanceSheetReport;
      };
      get_cash_flow_report: {
        Args: {
          p_store_id: string;
          p_from_date: string;
          p_to_date: string;
        };
        Returns: CashFlowReport;
      };
      regenerate_store_webhook_secret: {
        Args: { p_store_id: string };
        Returns: string;
      };
      ingest_online_order_via_webhook: {
        Args: {
          p_store_id: string;
          p_secret: string;
          p_channel: string;
          p_external_order_id: string;
          p_items: OnlineOrderItem[];
          p_customer_name?: string | null;
          p_customer_phone?: string | null;
          p_driver_name?: string | null;
          p_driver_phone?: string | null;
          p_delivery_address?: string | null;
          p_notes?: string | null;
          p_discount_amount?: number;
          p_delivery_fee?: number;
          p_platform_commission?: number;
          p_raw_payload?: Record<string, unknown> | null;
        };
        Returns: IngestWebhookResult;
      };
      create_online_order_internal: {
        Args: {
          p_store_id: string;
          p_channel: string;
          p_external_order_id: string;
          p_items: OnlineOrderItem[];
          p_source_type?: 'manual' | 'simulator';
          p_customer_name?: string | null;
          p_customer_phone?: string | null;
          p_driver_name?: string | null;
          p_driver_phone?: string | null;
          p_delivery_address?: string | null;
          p_notes?: string | null;
          p_discount_amount?: number;
          p_delivery_fee?: number;
          p_platform_commission?: number;
        };
        Returns: OnlineOrder;
      };
      confirm_online_order_sale: {
        Args: {
          p_store_id: string;
          p_order_id: string;
          p_mapped_items?: OnlineOrderItem[] | null;
          p_notes?: string | null;
        };
        Returns: ConfirmOnlineOrderResult;
      };
      reject_online_order: {
        Args: {
          p_store_id: string;
          p_order_id: string;
          p_reason?: string | null;
        };
        Returns: OnlineOrder;
      };
      get_user_store_role: {
        Args: { p_store_id: string };
        Returns: StoreRole | null;
      };
      is_store_member: {
        Args: { p_store_id: string };
        Returns: boolean;
      };
      is_store_subscription_active: {
        Args: { p_store_id: string };
        Returns: boolean;
      };
      get_store_billing_summary: {
        Args: {
          p_store_id: string;
          p_from_date?: string | null;
          p_to_date?: string | null;
        };
        Returns: StoreBillingSummary;
      };
    };
    Enums: {
      store_role: StoreRole;
      payment_method: PaymentMethod;
      stock_change_type: StockChangeType;
      transaction_status: TransactionStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
