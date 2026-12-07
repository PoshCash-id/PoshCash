import { getAdminWhatsAppNumber } from './subscription';

export type BusinessType = 'fnb' | 'retail' | 'manufacturing' | 'general';

export const BUSINESS_TYPE_VALUES: BusinessType[] = [
  'fnb',
  'retail',
  'manufacturing',
  'general',
];

export interface BusinessProfileTerms {
  catalogNav: string;
  catalogShort: string;
  catalogTitle: string;
  catalogDesc: string;
  itemSingular: string;
  addItemLabel: string;
  searchPlaceholder: string;
  materialsNav: string;
  materialsShort: string;
  materialsTitle: string;
  materialsDescOwner: string;
  materialsDescProduksi: string;
  materialsTabLabel: string;
  bomTabLabel: string;
  bomCountUnit: string;
  addMaterialLabel: string;
  buyMaterialLabel: string;
  posNav: string;
  posShort: string;
  posAction: string;
  persediaanGroupLabel: string;
  ownerWorkspaceHint: string;
  procurementUnits: string[];
  defaultRequesterUnit: string;
  defaultTargetUnit: string;
  receiptSampleItem1: string;
  receiptSampleItem2: string;
}

export interface BusinessProfileConfig {
  id: BusinessType;
  label: string;
  shortLabel: string;
  description: string;
  taglinePlaceholder: string;
  storeNamePlaceholder: string;
  highlights: string[];
  showRecipesAndMaterials: boolean;
  showOnlineOrders: boolean;
  terms: BusinessProfileTerms;
}

export const BUSINESS_PROFILES: Record<BusinessType, BusinessProfileConfig> = {
  fnb: {
    id: 'fnb',
    label: 'F&B / Kuliner',
    shortLabel: 'F&B',
    description:
      'Kedai kopi, restoran, katering, bakery, dan usaha kuliner dengan resep (BOM), bahan baku, serta order online.',
    taglinePlaceholder: 'Contoh: Kopi Rumahan & Kue Fresh',
    storeNamePlaceholder: 'Contoh: Kopi Nusantara & Bakery',
    highlights: [
      'Bahan Baku & Resep (BOM) + HPP otomatis',
      'Order Online (GoFood / GrabFood / ShopeeFood)',
      'Kasir POS, Open Bill & Struk Thermal 80mm',
    ],
    showRecipesAndMaterials: true,
    showOnlineOrders: true,
    terms: {
      catalogNav: 'Produk & Stok',
      catalogShort: 'Produk',
      catalogTitle: 'Produk & Stok',
      catalogDesc: 'Kelola katalog menu/produk, HPP (modal), margin, dan restock harian toko Anda.',
      itemSingular: 'Produk',
      addItemLabel: 'Tambah Produk',
      searchPlaceholder: 'Cari nama menu, produk, atau SKU...',
      materialsNav: 'Bahan Baku & Resep',
      materialsShort: 'Produksi',
      materialsTitle: 'Bahan Baku, Resep & Produksi',
      materialsDescOwner:
        'Kelola bahan mentah, konversi satuan, susun resep menu (BOM) dengan HPP otomatis, dan produksi stok barang jadi.',
      materialsDescProduksi:
        'Pantau stok bahan mentah, susun takaran resep (BOM), dan proses produksi menu jadi ke stok.',
      materialsTabLabel: 'Daftar Bahan Baku',
      bomTabLabel: 'Resep & HPP Menu',
      bomCountUnit: 'menu',
      addMaterialLabel: 'Tambah Bahan Baku',
      buyMaterialLabel: 'Beli Bahan Baku',
      posNav: 'Kasir (POS)',
      posShort: 'Kasir',
      posAction: 'Buka Kasir',
      persediaanGroupLabel: 'Stok & Produksi',
      ownerWorkspaceHint: 'Ringkasan bisnis F&B, keuangan & kontrol toko',
      procurementUnits: [
        'Gudang Utama',
        'Unit Produksi / Dapur',
        'Bar / Area Kasir',
        'Gudang Bahan Baku',
        'Outlet / Cabang',
      ],
      defaultRequesterUnit: 'Unit Produksi / Dapur',
      defaultTargetUnit: 'Unit Produksi / Dapur',
      receiptSampleItem1: 'Es Kopi Susu Gula Aren (x1)',
      receiptSampleItem2: 'Croissant Butter (x1)',
    },
  },
  retail: {
    id: 'retail',
    label: 'Ritel / Toko',
    shortLabel: 'Ritel',
    description:
      'Minimarket, toko kelontong, butik, toko elektronik, apotek, dan usaha dagang tanpa resep/dapur.',
    taglinePlaceholder: 'Contoh: Toko Perlengkapan & Kebutuhan Harian',
    storeNamePlaceholder: 'Contoh: Toko Maju Jaya',
    highlights: [
      'Fokus katalog Barang & Stok tanpa menu Resep F&B',
      'Pembelian supplier, kartu stok, & opname cepat',
      'Kasir POS, piutang, hutang A/P, & laporan keuangan',
    ],
    showRecipesAndMaterials: false,
    showOnlineOrders: false,
    terms: {
      catalogNav: 'Barang & Stok',
      catalogShort: 'Barang',
      catalogTitle: 'Barang & Stok',
      catalogDesc:
        'Kelola katalog barang dagangan, harga beli/jual, margin, kartu stok, dan restock harian toko Anda.',
      itemSingular: 'Barang',
      addItemLabel: 'Tambah Barang',
      searchPlaceholder: 'Cari nama barang, barcode, atau SKU...',
      materialsNav: 'Bahan & Komposisi',
      materialsShort: 'Bahan',
      materialsTitle: 'Bahan & Komposisi',
      materialsDescOwner:
        'Profil usaha Ritel / Toko umumnya cukup menggunakan menu Barang & Stok.',
      materialsDescProduksi:
        'Profil usaha saat ini adalah Ritel / Toko. Gunakan Kartu Stok atau Pengadaan & Distribusi.',
      materialsTabLabel: 'Daftar Bahan',
      bomTabLabel: 'Komposisi / Paket',
      bomCountUnit: 'item',
      addMaterialLabel: 'Tambah Bahan',
      buyMaterialLabel: 'Beli Stok',
      posNav: 'Kasir (POS)',
      posShort: 'Kasir',
      posAction: 'Buka Kasir',
      persediaanGroupLabel: 'Barang & Pengadaan',
      ownerWorkspaceHint: 'Ringkasan toko ritel, stok barang & keuangan',
      procurementUnits: [
        'Gudang Utama',
        'Area Toko / Etalase',
        'Gudang Belakang',
        'Area Kasir',
        'Cabang / Outlet',
      ],
      defaultRequesterUnit: 'Area Toko / Etalase',
      defaultTargetUnit: 'Area Toko / Etalase',
      receiptSampleItem1: 'Produk Retail A (x1)',
      receiptSampleItem2: 'Produk Retail B (x1)',
    },
  },
  manufacturing: {
    id: 'manufacturing',
    label: 'Manufaktur / Produksi',
    shortLabel: 'Manufaktur',
    description:
      'Konveksi, pabrik skala UMKM, workshop, perakitan, dan usaha pengolahan material menjadi produk jadi.',
    taglinePlaceholder: 'Contoh: Produksi & Pengolahan Barang Jadi',
    storeNamePlaceholder: 'Contoh: CV Karya Mandiri Produksi',
    highlights: [
      'Material & Komposisi Produksi (BOM) + HPP otomatis',
      'Alur Pengadaan Hulu (PR → PO → GRN → Distribusi)',
      'Kontrol gudang bahan, produk jadi, A/P & laporan PSAK 118',
    ],
    showRecipesAndMaterials: true,
    showOnlineOrders: false,
    terms: {
      catalogNav: 'Produk Jadi & Stok',
      catalogShort: 'Produk Jadi',
      catalogTitle: 'Produk Jadi & Stok',
      catalogDesc:
        'Kelola katalog produk jadi, HPP produksi (BOM), margin, dan pengendalian stok gudang.',
      itemSingular: 'Produk Jadi',
      addItemLabel: 'Tambah Produk Jadi',
      searchPlaceholder: 'Cari nama produk jadi atau kode SKU...',
      materialsNav: 'Material & BOM Produksi',
      materialsShort: 'Produksi',
      materialsTitle: 'Material, Komposisi (BOM) & Produksi',
      materialsDescOwner:
        'Kelola stok material baku, konversi satuan, susun komposisi BOM dengan HPP otomatis, dan catat hasil produksi ke stok produk jadi.',
      materialsDescProduksi:
        'Pantau stok material, susun komposisi BOM produksi, dan proses pencatatan barang jadi ke gudang.',
      materialsTabLabel: 'Daftar Material',
      bomTabLabel: 'Komposisi BOM & HPP',
      bomCountUnit: 'produk',
      addMaterialLabel: 'Tambah Material',
      buyMaterialLabel: 'Beli Material',
      posNav: 'Penjualan (POS)',
      posShort: 'Jual',
      posAction: 'Catat Penjualan',
      persediaanGroupLabel: 'Material & Produksi',
      ownerWorkspaceHint: 'Ringkasan produksi, material/BOM & keuangan',
      procurementUnits: [
        'Gudang Bahan Baku',
        'Lini Produksi / Workshop',
        'Gudang Barang Jadi',
        'Area Quality Control',
        'Gudang Distribusi',
      ],
      defaultRequesterUnit: 'Lini Produksi / Workshop',
      defaultTargetUnit: 'Lini Produksi / Workshop',
      receiptSampleItem1: 'Produk Jadi Batch #01 (x1)',
      receiptSampleItem2: 'Komponen Standar (x1)',
    },
  },
  general: {
    id: 'general',
    label: 'Umum / Jasa',
    shortLabel: 'Umum',
    description:
      'Usaha jasa, klinik/layanan, bengkel, distributor, atau bisnis umum dengan tampilan ringkas dan netral.',
    taglinePlaceholder: 'Contoh: Solusi Layanan & Penjualan Terpadu',
    storeNamePlaceholder: 'Contoh: Usaha Sejahtera Bersama',
    highlights: [
      'Istilah netral (Katalog Barang / Jasa) tanpa menu F&B',
      'Transaksi kasir, piutang (A/R), kwitansi & hutang (A/P)',
      'Pengadaan, distribusi, & laporan keuangan PSAK 118',
    ],
    showRecipesAndMaterials: false,
    showOnlineOrders: false,
    terms: {
      catalogNav: 'Katalog & Stok',
      catalogShort: 'Katalog',
      catalogTitle: 'Katalog Barang / Jasa',
      catalogDesc:
        'Kelola daftar barang atau layanan, harga modal, margin, dan ketersediaan stok usaha Anda.',
      itemSingular: 'Item',
      addItemLabel: 'Tambah Item',
      searchPlaceholder: 'Cari nama barang, layanan, atau kode...',
      materialsNav: 'Bahan & Komposisi',
      materialsShort: 'Bahan',
      materialsTitle: 'Bahan & Komposisi',
      materialsDescOwner:
        'Profil usaha Umum tidak menampilkan modul Resep/Bahan secara bawaan.',
      materialsDescProduksi:
        'Profil usaha saat ini adalah Umum. Gunakan Pengadaan & Distribusi atau Kartu Stok.',
      materialsTabLabel: 'Daftar Bahan',
      bomTabLabel: 'Komposisi & HPP',
      bomCountUnit: 'item',
      addMaterialLabel: 'Tambah Bahan',
      buyMaterialLabel: 'Pembelian Supplier',
      posNav: 'Kasir / Transaksi',
      posShort: 'Kasir',
      posAction: 'Buka Kasir',
      persediaanGroupLabel: 'Katalog & Pengadaan',
      ownerWorkspaceHint: 'Ringkasan usaha, transaksi & laporan keuangan',
      procurementUnits: [
        'Gudang Utama',
        'Unit Operasional',
        'Ruang Penyimpanan',
        'Area Layanan',
        'Kantor / Cabang',
      ],
      defaultRequesterUnit: 'Unit Operasional',
      defaultTargetUnit: 'Unit Operasional',
      receiptSampleItem1: 'Layanan / Item Standar A (x1)',
      receiptSampleItem2: 'Layanan / Item Standar B (x1)',
    },
  },
};

export function normalizeBusinessType(value: string | null | undefined): BusinessType {
  const clean = (value ?? '').toLowerCase().trim();
  if (clean === 'retail' || clean === 'manufacturing' || clean === 'general' || clean === 'fnb') {
    return clean;
  }
  return 'fnb';
}

export function getBusinessProfile(value: string | null | undefined): BusinessProfileConfig {
  return BUSINESS_PROFILES[normalizeBusinessType(value)];
}

export function getBusinessTypeCookieName(storeId: string): string {
  const safeId = storeId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `poshcash_bt_${safeId}`;
}

export const CUSTOMIZATION_NEED_OPTIONS = [
  'Alur Kerja / SOP Khusus',
  'Penyesuaian Istilah & Label Menu',
  'Format Laporan Keuangan / Excel Khusus',
  'Format Cetak Struk / Kwitansi / Dokumen A4',
  'Pengaturan Hak Akses Peran / Multi-Unit',
  'Integrasi Perangkat / Sistem Lain',
];

export const TARGET_BUSINESS_OPTIONS = [
  'F&B / Kuliner',
  'Ritel / Toko',
  'Manufaktur / Produksi',
  'Umum / Jasa',
  'Klinik / Layanan Kesehatan',
  'Apotek / Farmasi',
  'Bengkel / Otomotif',
  'Distributor / Grosir',
  'Bidang Usaha Lainnya',
];

export function buildBusinessCustomizationWhatsAppMessage(params: {
  storeName: string;
  storeId: string;
  userEmail?: string;
  currentBusinessLabel: string;
  targetBusiness: string;
  needs: string[];
  notes: string;
  contactPhone?: string;
}): string {
  const lines = [
    'Halo Tim PoshCash (AlTech05), saya ingin mengajukan Request Penyesuaian Bidang Usaha:',
    '',
    `Nama Toko/Usaha: ${params.storeName}`,
    `ID Toko: ${params.storeId}`,
  ];
  if (params.userEmail) {
    lines.push(`Email Akun: ${params.userEmail}`);
  }
  if (params.contactPhone?.trim()) {
    lines.push(`No. Kontak / WA: ${params.contactPhone.trim()}`);
  }
  lines.push(`Profil Aktif Saat Ini: ${params.currentBusinessLabel}`);
  lines.push(`Bidang Usaha Dituju: ${params.targetBusiness}`);
  if (params.needs.length > 0) {
    lines.push(`Kebutuhan Penyesuaian: ${params.needs.join(', ')}`);
  }
  if (params.notes.trim()) {
    lines.push('', 'Detail / Catatan Tambahan:', params.notes.trim());
  }
  lines.push('', 'Mohon bantuannya untuk diskusi penyesuaian. Terima kasih.');
  return lines.join('\n');
}

export function buildBusinessCustomizationWhatsAppUrl(params: {
  storeName: string;
  storeId: string;
  userEmail?: string;
  currentBusinessLabel: string;
  targetBusiness: string;
  needs: string[];
  notes: string;
  contactPhone?: string;
}): string {
  const phone = getAdminWhatsAppNumber();
  const message = buildBusinessCustomizationWhatsAppMessage(params);
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
