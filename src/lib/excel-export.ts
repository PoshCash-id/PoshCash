import ExcelJS from 'exceljs';

export interface ExcelColumnSpec {
  header: string;
  key: string;
  width?: number;
  align?: 'left' | 'center' | 'right';
  numFmt?: string;
}

export interface ExcelSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  meta?: { label: string; value: string }[];
  columns: ExcelColumnSpec[];
  rows: Record<string, string | number | null | undefined>[];
  summaryRows?: {
    values: Record<string, string | number | null | undefined>;
    accent?: 'subtotal' | 'total';
  }[];
}

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFD1FAE5' },
};

const SUBTOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFECFDF5' },
};

export async function buildStandardExcelWorkbook(params: {
  creator: string;
  sheets: ExcelSheetSpec[];
}): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = params.creator || 'PoshCash · by AlTech05';
  workbook.created = new Date();

  for (const spec of params.sheets) {
    const safeSheetName = spec.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Rekap';
    const sheet = workbook.addWorksheet(safeSheetName, {
      views: [{ state: 'normal', showGridLines: true }],
      pageSetup: {
        paperSize: 9, // A4
        orientation: spec.columns.length > 6 ? 'landscape' : 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });

    const colCount = Math.max(1, spec.columns.length);
    sheet.columns = spec.columns.map((c) => ({
      key: c.key,
      width: c.width ?? 20,
    }));

    if (spec.title) {
      const titleRow = sheet.addRow([spec.title]);
      if (colCount > 1) {
        sheet.mergeCells(titleRow.number, 1, titleRow.number, colCount);
      }
      titleRow.height = 26;
      const cell = titleRow.getCell(1);
      cell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }

    if (spec.subtitle) {
      const subRow = sheet.addRow([spec.subtitle]);
      if (colCount > 1) {
        sheet.mergeCells(subRow.number, 1, subRow.number, colCount);
      }
      subRow.getCell(1).font = { name: 'Calibri', size: 10.5, color: { argb: 'FF475569' } };
    }

    if (spec.meta && spec.meta.length > 0) {
      for (const item of spec.meta) {
        const metaRow = sheet.addRow([item.label, item.value]);
        metaRow.getCell(1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
        metaRow.getCell(2).font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      }
    }

    sheet.addRow([]);

    // Table Header
    const headerRow = sheet.addRow(spec.columns.map((c) => c.header));
    headerRow.height = 24;
    spec.columns.forEach((col, index) => {
      const cell = headerRow.getCell(index + 1);
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF065F46' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_THIN;
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align ?? 'left',
        wrapText: true,
      };
    });

    // Data Rows
    if (spec.rows.length === 0) {
      const emptyRow = sheet.addRow(['Tidak ada data untuk periode / filter ini']);
      if (colCount > 1) {
        sheet.mergeCells(emptyRow.number, 1, emptyRow.number, colCount);
      }
      emptyRow.height = 22;
      for (let c = 1; c <= colCount; c++) {
        const cell = emptyRow.getCell(c);
        cell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
        cell.border = BORDER_THIN;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    } else {
      for (const rowObj of spec.rows) {
        const row = sheet.addRow(spec.columns.map((col) => rowObj[col.key] ?? ''));
        row.height = 20;
        spec.columns.forEach((col, index) => {
          const cell = row.getCell(index + 1);
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
          cell.border = BORDER_THIN;
          cell.alignment = {
            vertical: 'middle',
            horizontal: col.align ?? 'left',
          };
          if (col.numFmt && typeof rowObj[col.key] === 'number') {
            cell.numFmt = col.numFmt;
          }
        });
      }
    }

    // Summary Rows
    if (spec.summaryRows && spec.summaryRows.length > 0) {
      for (const sumSpec of spec.summaryRows) {
        const row = sheet.addRow(spec.columns.map((col) => sumSpec.values[col.key] ?? ''));
        row.height = 22;
        const fill = sumSpec.accent === 'total' ? TOTAL_FILL : SUBTOTAL_FILL;
        spec.columns.forEach((col, index) => {
          const cell = row.getCell(index + 1);
          cell.font = {
            name: 'Calibri',
            size: 10.5,
            bold: true,
            color: { argb: sumSpec.accent === 'total' ? 'FF065F46' : 'FF0F172A' },
          };
          cell.fill = fill;
          cell.border = BORDER_THIN;
          cell.alignment = {
            vertical: 'middle',
            horizontal: col.align ?? 'left',
          };
          if (col.numFmt && typeof sumSpec.values[col.key] === 'number') {
            cell.numFmt = col.numFmt;
          }
        });
      }
    }
  }

  return workbook.xlsx.writeBuffer();
}
