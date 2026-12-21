import Papa from 'papaparse';
import writeXlsxFile from 'write-excel-file/browser';

/**
 * Escapes cells beginning with =, +, -, @, tab, or CR to prevent spreadsheet formula injection.
 */
export function escapeSpreadsheetCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function sanitizeRowsForExport(headers, rows) {
  return rows.map((row) =>
    headers.map((h) => {
      const v = typeof h.accessor === 'function' ? h.accessor(row) : row[h.key];
      if (typeof v === 'number' || typeof v === 'boolean') return v;
      return escapeSpreadsheetCell(v);
    })
  );
}

export function buildCsvString(headers, rows) {
  const headerLabels = headers.map((h) => escapeSpreadsheetCell(h.label || h.key));
  const dataRows = sanitizeRowsForExport(headers, rows);
  return Papa.unparse({ fields: headerLabels, data: dataRows });
}

export function downloadCsv(filename, headers, rows) {
  const csv = buildCsvString(headers, rows);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadXlsx(filename, headers, rows, sheetName = 'Report') {
  const columns = headers.map((h) => ({
    column: escapeSpreadsheetCell(h.label || h.key),
    type: h.type === 'number' ? Number : String,
    value: (row) => {
      const v = typeof h.accessor === 'function' ? h.accessor(row) : row[h.key];
      if (h.type === 'number') {
        const num = Number(v);
        return Number.isFinite(num) ? num : 0;
      }
      return escapeSpreadsheetCell(v);
    }
  }));

  await writeXlsxFile(rows, {
    columns,
    sheet: sheetName.slice(0, 31),
    fileName: filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  });
}

export function buildTsvForGoogleSheets(headers, rows) {
  const headerLine = headers.map((h) => escapeSpreadsheetCell(h.label || h.key)).join('\t');
  const lines = sanitizeRowsForExport(headers, rows).map((cells) =>
    cells.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')
  );
  return [headerLine, ...lines].join('\n');
}

export async function copyForGoogleSheets(headers, rows) {
  const tsv = buildTsvForGoogleSheets(headers, rows);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(tsv);
  }
  return tsv;
}
