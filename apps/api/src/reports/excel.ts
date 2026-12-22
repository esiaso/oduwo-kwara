import type { ReportCell, ReportTable, ReportView } from '@family/shared';
import writeXlsxFile, { type CellObject, type Row, type Sheet } from 'write-excel-file/node';
import { parseDate, today } from '../common/dates.js';

const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const FORMATS = { money: '#,##0.00', date: 'd mmm yyyy' };

/** One sheet for each table. Amounts and dates are real numbers and dates, so they can be added up and sorted. */
export async function reportToExcel(report: ReportView, familyName: string): Promise<Buffer> {
  const names = new Set<string>();
  const sheets = report.tables.map((table): Sheet<never> => {
    const { columns } = table;
    const heading: Row[] = [
      [{ value: `${familyName}: ${report.title}`, fontWeight: 'bold', fontSize: 14 }],
      [`${report.scope}. Made on ${dates.format(today())}.`],
      ...report.notes.map((note): Row => [note]),
      ...(table.title ? [[{ value: table.title, fontWeight: 'bold' as const }]] : []),
      [],
      columns.map((column) => ({
        value: column.type === 'money' ? `${column.label} (KES)` : column.label,
        fontWeight: 'bold' as const,
        backgroundColor: '#E4EFE8',
        wrap: true,
        align: column.type === 'text' || column.type === 'date' ? ('left' as const) : ('right' as const),
      })),
    ];
    const data = [
      ...heading,
      ...table.rows.map((row) => row.map((value, index) => cell(value, columns[index]!.type))),
      ...(table.total ? [table.total.map((value, index) => bold(cell(value, columns[index]!.type)))] : []),
    ];
    return {
      data,
      sheet: sheetName(table.title ?? report.title, names),
      stickyRowsCount: heading.length,
      columns: columns.map((column, index) => ({ width: widthOf(table, index, column.label) })),
    };
  });
  if (sheets.length === 0) sheets.push({ data: [[`${report.title}: nothing to show`]], sheet: 'Report' });
  return writeXlsxFile(sheets).toBuffer();
}

function cell(value: ReportCell, type: ReportTable['columns'][number]['type']): CellObject | null {
  if (value === null) return null;
  if (type === 'money' && typeof value === 'number') return { value: value / 100, type: Number, format: FORMATS.money };
  if (type === 'date' && typeof value === 'string') return { value: parseDate(value), type: Date, format: FORMATS.date };
  // Marked as text, so that nothing typed by a person can run as a formula.
  return typeof value === 'number' ? { value, type: Number } : { value, type: String };
}

function bold(entry: CellObject | null): CellObject | null {
  return entry && { ...entry, fontWeight: 'bold' };
}

function widthOf(table: ReportTable, index: number, label: string): number {
  const longest = Math.max(label.length, ...table.rows.map((row) => String(row[index] ?? '').length));
  return Math.min(45, Math.max(10, longest + 3));
}

/** Excel allows 31 characters, no repeats, and none of these: \ / ? * [ ] : */
function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28).trim();
  let name = base;
  for (let copy = 2; used.has(name.toLowerCase()); copy += 1) name = `${base} ${copy}`;
  used.add(name.toLowerCase());
  return name;
}
