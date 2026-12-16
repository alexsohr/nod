import type { Artifact } from '../../shared/contracts';
import { api } from './api';
import { csvDelimiter } from './convert';

const plainNumber = /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/;

export function cellKey(sheet: number, row: number, col: number) {
  return `${sheet}:${row}:${col}`;
}

export function parseCellKey(key: string): [number, number, number] {
  const [sheet, row, col] = key.split(':').map(Number);
  return [sheet, row, col];
}

export function isEditableSheet(kind: string, name: string, mimeType: string) {
  if (kind === 'csv') return true;
  if (kind === 'spreadsheet')
    return /\.xlsx$/i.test(name) || mimeType.toLowerCase().includes('spreadsheetml.sheet');
  return false;
}

export function parseAllCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 2;
      } else if (char === '"') {
        quoted = false;
        index += 1;
      } else {
        cell += char;
        index += 1;
      }
      continue;
    }
    if (char === '"' && !cell) {
      quoted = true;
      index += 1;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
      index += 1;
    } else if (char === '\r' || char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      index += char === '\r' && text[index + 1] === '\n' ? 2 : 1;
    } else {
      cell += char;
      index += 1;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function serializeCsv(rows: string[][], delimiter: string, bom = false): Uint8Array {
  const escape = (value: string) =>
    value.includes(delimiter) || value.includes('"') || value.includes('\n') || value.includes('\r')
      ? `"${value.replaceAll('"', '""')}"`
      : value;
  const content = rows.map((row) => row.map(escape).join(delimiter)).join('\n');
  return new TextEncoder().encode((bom ? '\uFEFF' : '') + content);
}

export function applyCsvEdits(
  text: string,
  name: string,
  mimeType: string,
  edits: ReadonlyMap<string, string>,
  addedRows = 0,
  addedCols = 0,
  preserveBom?: boolean,
): Uint8Array {
  const bom = preserveBom ?? text.startsWith('\uFEFF');
  const body = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const delimiter = csvDelimiter(body, name, mimeType);
  const rows = parseAllCsvRows(body, delimiter);
  const baseWidth = Math.max(0, ...rows.map((row) => row.length));
  const targetWidth = baseWidth + addedCols;
  for (let i = 0; i < addedRows; i += 1) rows.push(Array(targetWidth).fill(''));
  if (addedCols > 0) {
    for (const row of rows) while (row.length < targetWidth) row.push('');
  }
  for (const [key, value] of edits) {
    const [sheet, r, c] = parseCellKey(key);
    if (sheet !== 0 || r < 0 || c < 0) continue;
    while (rows.length <= r) rows.push(Array(targetWidth).fill(''));
    while (rows[r].length <= c) rows[r].push('');
    rows[r][c] = value;
  }
  return serializeCsv(rows, delimiter, bom);
}

export async function applyWorkbookEdits(
  buffer: ArrayBuffer,
  edits: ReadonlyMap<string, string>,
  addedRows: ReadonlyMap<number, number> = new Map(),
  addedCols: ReadonlyMap<number, number> = new Map(),
): Promise<Uint8Array> {
  const { read, utils, write } = await import('@e965/xlsx');
  const workbook = read(buffer, {
    type: 'array',
    cellStyles: true,
    cellFormula: true,
    cellNF: true,
  });
  const touched = new Set<number>([...addedRows.keys(), ...addedCols.keys()]);
  for (const key of edits.keys()) touched.add(parseCellKey(key)[0]);
  for (const sheetIndex of touched) {
    const sheetName = workbook.SheetNames[sheetIndex];
    if (!sheetName) continue;
    const sheet = workbook.Sheets[sheetName];
    const range = sheet['!ref']
      ? utils.decode_range(sheet['!ref'])
      : { s: { r: 0, c: 0 }, e: { r: -1, c: -1 } };
    const extraRows = addedRows.get(sheetIndex) ?? 0;
    const extraCols = addedCols.get(sheetIndex) ?? 0;
    if (extraRows > 0) {
      range.e.r = Math.max(0, range.e.r + extraRows);
      if (range.e.c < 0) range.e.c = 0;
    }
    if (extraCols > 0) {
      range.e.c = Math.max(0, range.e.c + extraCols);
      if (range.e.r < 0) range.e.r = 0;
    }
    for (const [key, value] of edits) {
      const [index, r, c] = parseCellKey(key);
      if (index !== sheetIndex || r < 0 || c < 0) continue;
      if (range.e.r < 0 || range.e.c < 0) {
        range.s = { r, c };
        range.e = { r, c };
      } else {
        if (r < range.s.r) range.s.r = r;
        if (c < range.s.c) range.s.c = c;
        if (r > range.e.r) range.e.r = r;
        if (c > range.e.c) range.e.c = c;
      }
      const address = utils.encode_cell({ r, c });
      const previous = sheet[address];
      if (value === '') {
        delete sheet[address];
        continue;
      }
      const kept: Record<string, unknown> = {};
      if (previous?.s !== undefined) kept.s = previous.s;
      if (previous?.z !== undefined) kept.z = previous.z;
      if (plainNumber.test(value)) {
        sheet[address] = { ...kept, t: 'n', v: Number(value) };
      } else if (value.startsWith('=') && value.length > 1) {
        sheet[address] = { ...kept, t: 'n', f: value.slice(1) };
      } else {
        sheet[address] = { ...kept, t: 's', v: value };
      }
    }
    if (range.e.r >= 0 && range.e.c >= 0) sheet['!ref'] = utils.encode_range(range);
  }
  return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }));
}

export async function saveEditedArtifact(
  id: string,
  name: string,
  mimeType: string,
  bytes: Uint8Array,
): Promise<Artifact> {
  const form = new FormData();
  form.append(
    'file',
    new File([new Uint8Array(bytes)], name, { type: mimeType || 'application/octet-stream' }),
  );
  return api<Artifact>(`/api/artifacts/${id}`, { method: 'PUT', body: form });
}
