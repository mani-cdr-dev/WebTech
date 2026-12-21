import Papa from 'papaparse';
import readXlsxFile from 'read-excel-file/browser';

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export const HEADER_ALIASES = {
  rollNo: [
    'roll_no', 'roll no', 'rollno', 'roll number', 'roll',
    'id', 'id no', 'id number', 'student id', 'reg no',
    'registration number', 'admission no'
  ],
  name: ['name', 'student name', 'full name', 'candidate name'],
  email: [
    'email', 'e-mail', 'email id', 'mail', 'mail id',
    'institute email', 'college email', 'google email'
  ],
  class: ['class', 'section', 'branch section', 'batch', 'group']
};

export function normalizeHeader(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function autoMapHeaders(headers = []) {
  const mapping = { rollNo: null, name: null, email: null, class: null };
  for (const h of headers) {
    const norm = normalizeHeader(h);
    if (!norm) continue;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (mapping[field] !== null) continue;
      if (aliases.some((alias) => normalizeHeader(alias) === norm)) {
        mapping[field] = h;
      }
    }
  }
  return mapping;
}

export function collapseSpaces(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

export function normalizeEmail(str) {
  return String(str || '').trim().toLowerCase();
}

export function isValidEmailFormat(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function detectDelimiter(text) {
  const firstLine = String(text || '').split(/\r?\n/)[0] || '';
  const counts = {
    ',': (firstLine.match(/,/g) || []).length,
    ';': (firstLine.match(/;/g) || []).length,
    '\t': (firstLine.match(/\t/g) || []).length
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';
}

export function parseCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(clean);
  const parsed = Papa.parse(clean, {
    header: true,
    delimiter,
    skipEmptyLines: 'greedy'
  });
  return {
    headers: parsed.meta?.fields || [],
    rows: parsed.data || [],
    errors: parsed.errors || []
  };
}

export async function parseRosterFile(file) {
  if (!file) throw new Error('No file selected.');
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('File exceeds the 5 MB limit.');
  }
  const lower = String(file.name || '').toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const rawSheets = await readXlsxFile(file);
    const sheets = [];
    let totalRows = 0;
    for (const s of rawSheets) {
      const sheetName = s.sheet || 'Sheet1';
      const matrix = s.data || [];
      if (!matrix.length) continue;
      const headers = matrix[0].map((c) => String(c ?? '').trim());
      const rows = matrix.slice(1)
        .filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''))
        .map((r) => {
          const obj = {};
          headers.forEach((h, i) => {
            obj[h] = r[i] ?? '';
          });
          return obj;
        });
      totalRows += rows.length;
      if (totalRows > MAX_IMPORT_ROWS) {
        throw new Error(`Import exceeds the ${MAX_IMPORT_ROWS} row limit.`);
      }
      sheets.push({ sheetName, headers, rows });
    }
    return { kind: 'xlsx', filename: file.name, sheets };
  }

  const text = await file.text();
  const csv = parseCsvText(text);
  if (csv.rows.length > MAX_IMPORT_ROWS) {
    throw new Error(`Import exceeds the ${MAX_IMPORT_ROWS} row limit.`);
  }
  return {
    kind: 'csv',
    filename: file.name,
    sheets: [{ sheetName: 'CSV', headers: csv.headers, rows: csv.rows }]
  };
}

export function isRepeatedHeaderRow(row, mapping) {
  const rVal = normalizeHeader(row[mapping.rollNo]);
  const nVal = normalizeHeader(row[mapping.name]);
  const eVal = normalizeHeader(row[mapping.email]);
  return (
    HEADER_ALIASES.rollNo.some((a) => normalizeHeader(a) === rVal) &&
    HEADER_ALIASES.name.some((a) => normalizeHeader(a) === nVal) &&
    HEADER_ALIASES.email.some((a) => normalizeHeader(a) === eVal)
  );
}

/**
 * Evaluates normalized roster rows against existing students and domain rules.
 * Statuses: 'New' | 'Update' | 'Move' | 'Duplicate in file' | 'Conflict' | 'Invalid email' | 'Wrong domain' | 'Missing field'
 */
export function evaluateImportRows(rawRows, {
  mapping,
  targetClassId,
  existingStudents = [],
  classesByName = {},
  allowedDomain = 'rguktn.ac.in',
  domainExceptions = []
} = {}) {
  const seenEmails = new Set();
  const seenRollsInClass = new Set();
  const exceptionsSet = new Set((domainExceptions || []).map((e) => normalizeEmail(e)));

  const existingByEmail = new Map();
  const existingByClassRoll = new Map();
  for (const s of existingStudents) {
    if (s.email) existingByEmail.set(normalizeEmail(s.email), s);
    existingByClassRoll.set(`${s.classId}:${String(s.rollNo || '').toUpperCase().trim()}`, s);
  }

  const results = [];
  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    const values = Object.values(raw || {});
    if (values.every((v) => String(v ?? '').trim() === '')) continue;
    if (isRepeatedHeaderRow(raw, mapping)) continue;

    const rollNo = collapseSpaces(raw[mapping.rollNo]).toUpperCase();
    const name = collapseSpaces(raw[mapping.name]);
    const email = normalizeEmail(raw[mapping.email]);
    const classCell = mapping.class ? collapseSpaces(raw[mapping.class]) : '';
    const resolvedClassId = (classCell && classesByName[classCell.toLowerCase()]) || targetClassId || raw.__sheetClassId || null;

    let status = 'New';
    let note = '';
    let existingStudentId = null;

    if (!rollNo || !name || !email) {
      status = 'Missing field';
      note = 'Roll number, name, and email are required.';
    } else if (!isValidEmailFormat(email)) {
      status = 'Invalid email';
      note = 'Email format is invalid.';
    } else {
      const domain = email.split('@')[1] || '';
      const domainOk = !allowedDomain || domain === allowedDomain.toLowerCase() || exceptionsSet.has(email);
      if (!domainOk) {
        status = 'Wrong domain';
        note = `Expected @${allowedDomain}`;
      } else if (seenEmails.has(email) || seenRollsInClass.has(`${resolvedClassId}:${rollNo}`)) {
        status = 'Duplicate in file';
        note = 'Duplicate email or roll number in file.';
      } else {
        const byEmail = existingByEmail.get(email);
        const byRoll = existingByClassRoll.get(`${resolvedClassId}:${rollNo}`);

        if (byRoll && normalizeEmail(byRoll.email) !== email) {
          status = 'Conflict';
          note = `Roll ${rollNo} already belongs to ${byRoll.email}`;
          existingStudentId = byRoll.id;
        } else if (byEmail) {
          existingStudentId = byEmail.id;
          if (byEmail.classId && resolvedClassId && byEmail.classId !== resolvedClassId) {
            status = 'Move';
            note = 'Exists in another class; confirm to move.';
          } else {
            status = 'Update';
            note = 'Matches existing student; will update details.';
          }
        }
      }
    }

    if (email) seenEmails.add(email);
    if (rollNo && resolvedClassId) seenRollsInClass.add(`${resolvedClassId}:${rollNo}`);

    results.push({
      rowIndex: i + 1,
      rollNo,
      name,
      email,
      classLabel: classCell,
      classId: resolvedClassId,
      status,
      note,
      existingStudentId,
      included: ['New', 'Update', 'Move'].includes(status)
    });
  }

  return results;
}

/**
 * Generates a test/demo roster CSV containing 60 valid rows plus rows covering every bad status.
 */
export function generateSampleImportCsv(allowedDomain = 'rguktn.ac.in') {
  const rows = [['roll_no', 'name', 'email']];
  for (let i = 1; i <= 60; i++) {
    const id = `N24${String(i).padStart(4, '0')}`;
    rows.push([id, `Student ${i}`, `${id.toLowerCase()}@${allowedDomain}`]);
  }
  // Bad rows covering every status
  rows.push(['N240001', 'Duplicate Roll', `dup_roll@${allowedDomain}`]);
  rows.push(['N249001', 'Duplicate Email', `n240002@${allowedDomain}`]);
  rows.push(['N249002', 'Bad Email User', 'not-an-email']);
  rows.push(['N249003', 'Wrong Domain User', 'outsider@gmail.com']);
  rows.push(['', 'Missing Roll User', `missingroll@${allowedDomain}`]);
  return Papa.unparse(rows);
}
