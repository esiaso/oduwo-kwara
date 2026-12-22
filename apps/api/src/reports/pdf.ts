import type { ReportCell, ReportTable, ReportView } from '@family/shared';
import PDFDocument from 'pdfkit';
import { formatDate, parseDate, today } from '../common/dates.js';

const MARGIN = 36;
const PADDING = 4;
const INK = '#1b2420';
const SOFT = '#56635c';
const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const amounts = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Doc = InstanceType<typeof PDFDocument>;
type Column = ReportTable['columns'][number];

/** An A4 page, on its side when a table has many columns. Headings are repeated on every page. */
export function reportToPdf(report: ReportView, familyName: string): Promise<Buffer> {
  const isWide = report.tables.some((table) => table.columns.length > 6);
  const doc = new PDFDocument({
    size: 'A4',
    layout: isWide ? 'landscape' : 'portrait',
    margin: MARGIN,
    bufferPages: true,
    info: { Title: report.title, Author: familyName },
  });
  const parts: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
  });

  doc.font('Helvetica').fontSize(10).fillColor(SOFT).text(familyName);
  doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(report.title);
  doc.font('Helvetica').fontSize(10).fillColor(SOFT).text(`${report.scope}. Made on ${dates.format(today())}.`);
  for (const note of report.notes) doc.text(note);
  if (report.tables.every((table) => table.rows.length === 0)) doc.moveDown().fillColor(INK).text('There is nothing to show.');
  for (const table of report.tables) if (table.rows.length > 0) drawTable(doc, table);

  const pages = doc.bufferedPageRange().count;
  for (let page = 0; page < pages; page += 1) {
    doc.switchToPage(page);
    // Writing inside the margin would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(SOFT)
      .text(`${report.title}, ${report.scope}. Page ${page + 1} of ${pages}`, MARGIN, doc.page.height - 24, { lineBreak: false });
  }
  doc.end();
  return finished;
}

function drawTable(doc: Doc, table: ReportTable) {
  const size = table.columns.length > 8 ? 7.5 : 9;
  const widths = columnWidths(doc, table, size);
  const bottom = () => doc.page.height - MARGIN;
  doc.moveDown();

  const heightOf = (cells: string[], font: string) => {
    doc.font(font).fontSize(size);
    return Math.max(...cells.map((value, index) => doc.heightOfString(value || ' ', { width: widths[index]! - PADDING * 2 }))) + PADDING * 2;
  };
  const drawRow = (cells: string[], y: number, height: number, font: string, fill?: string) => {
    let x = MARGIN;
    if (fill) doc.rect(MARGIN, y, widths.reduce((sum, width) => sum + width, 0), height).fill(fill);
    doc.font(font).fontSize(size).fillColor(INK);
    cells.forEach((value, index) => {
      doc.text(value, x + PADDING, y + PADDING, { width: widths[index]! - PADDING * 2, align: isNumber(table.columns[index]!) ? 'right' : 'left' });
      x += widths[index]!;
    });
    doc.moveTo(MARGIN, y + height).lineTo(x, y + height).lineWidth(0.5).strokeColor('#d5ddd8').stroke();
  };
  const labels = table.columns.map((column) => (column.type === 'money' ? `${column.label} (KES)` : column.label));
  const headingHeight = heightOf(labels, 'Helvetica-Bold');

  if (doc.y + headingHeight * 3 + 20 > bottom()) doc.addPage();
  if (table.title) doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(table.title, MARGIN).moveDown(0.3);
  let y = doc.y;
  const drawHeading = () => {
    drawRow(labels, y, headingHeight, 'Helvetica-Bold', '#e4efe8');
    y += headingHeight;
  };
  drawHeading();
  const rows = [
    ...table.rows.map((row) => ({ row, font: 'Helvetica' })),
    ...(table.total ? [{ row: table.total, font: 'Helvetica-Bold' }] : []),
  ];
  for (const { row, font } of rows) {
    const cells = row.map((value, index) => show(value, table.columns[index]!));
    const height = heightOf(cells, font);
    if (y + height > bottom()) {
      doc.addPage();
      y = MARGIN;
      drawHeading();
    }
    drawRow(cells, y, height, font);
    y += height;
  }
  doc.x = MARGIN;
  doc.y = y;
}

/** Numbers get the room they need, so that an amount is never split. Text shares the rest. */
function columnWidths(doc: Doc, table: ReportTable, size: number): number[] {
  const room = doc.page.width - MARGIN * 2;
  const wanted = table.columns.map((column, index) => {
    const all = [...table.rows, ...(table.total ? [table.total] : [])];
    doc.font('Helvetica-Bold').fontSize(size);
    const widest = Math.max(0, ...all.map((row) => doc.widthOfString(show(row[index] ?? null, column))));
    // A heading may wrap between words, but never inside one.
    const heading = Math.max(...`${column.label}${column.type === 'money' ? ' (KES)' : ''}`.split(' ').map((word) => doc.widthOfString(word)));
    return Math.max(widest, heading) + PADDING * 2 + 2;
  });
  const total = wanted.reduce((sum, width) => sum + width, 0);
  if (total <= room) return wanted.map((width) => width + (room - total) / wanted.length);
  const isText = (index: number) => table.columns[index]!.type === 'text';
  const fixed = wanted.reduce((sum, width, index) => sum + (isText(index) ? 0 : width), 0);
  const flexible = total - fixed;
  return wanted.map((width, index) => (isText(index) ? Math.max(30, (width * (room - fixed)) / flexible) : width));
}

const isNumber = (column: Column) => column.type === 'money' || column.type === 'number';

function show(value: ReportCell, column: Column): string {
  if (value === null) return '';
  if (column.type === 'money' && typeof value === 'number') return amounts.format(value / 100);
  if (column.type === 'date' && typeof value === 'string') return dates.format(parseDate(value));
  return String(value);
}

export function fileName(report: ReportView, extension: string): string {
  return `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${formatDate(today())}.${extension}`;
}
