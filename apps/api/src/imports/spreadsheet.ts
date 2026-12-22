import { BadRequestException } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';
import { formatDate } from '../common/dates.js';
import { COLUMN_NAMES, type Column, COLUMNS, type RawRow } from './columns.js';

export const MAX_ROWS = 1000;

/** Reads the first sheet of an Excel file, or a CSV file, into rows of text. */
export async function readRows(fileName: string, content: Buffer): Promise<{ rowNo: number; raw: RawRow }[]> {
  let cells: unknown[][];
  try {
    cells = /\.xlsx$/i.test(fileName)
      ? await readSheet(content)
      : parse(content, { bom: true, relax_column_count: true, skip_empty_lines: false });
  } catch {
    throw new BadRequestException('That file could not be read. Save it as .xlsx or .csv and try again');
  }
  const [header, ...body] = cells;
  const names = (header ?? []).map((cell) => toText(cell).toLowerCase().replace(/\s+/g, '_'));
  const missing = (['full_name', 'gender', 'birth_date'] as const).filter((name) => !names.includes(name));
  if (missing.length > 0) {
    throw new BadRequestException(`The first row must hold the column names. Missing: ${missing.join(', ')}`);
  }
  const rows = body
    .map((row, index) => ({
      // Matches the row number shown in the spreadsheet.
      rowNo: index + 2,
      raw: Object.fromEntries(
        COLUMN_NAMES.map((name) => [name, names.includes(name) ? toText(row[names.indexOf(name)]) : '']),
      ) as RawRow,
    }))
    .filter(({ raw }) => Object.values(raw).some((value) => value !== ''));
  if (rows.length === 0) throw new BadRequestException('There are no people in that file');
  if (rows.length > MAX_ROWS) throw new BadRequestException(`Import up to ${MAX_ROWS} people at a time`);
  return rows;
}

export function templateCsv(): string {
  return toCsv([COLUMN_NAMES, COLUMN_NAMES.map((name: Column) => COLUMNS[name])]);
}

export function toCsv(rows: readonly (readonly (string | number)[])[]): string {
  const cell = (value: string | number) => {
    // A leading = + - or @ would run as a formula when the file is opened.
    const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value);
  return String(value).trim();
}
