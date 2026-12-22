import { initials, photoUrl } from '@/components/person';
import { generationLabel, memberLabel, showDate, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { arrangeOnSheets, CARD, type PlacedCard, SHEET, type TreeLayout, type TreePart } from './layout';

const TITLE_SPACE = 70;
/** Phones cannot draw pictures much larger than this. */
const MAX_SIDE = 12_000;

/** Draws the tree as it is currently opened onto a canvas. */
async function drawTree(layout: TreeLayout, title: string, pageOf?: Map<string, number>): Promise<HTMLCanvasElement> {
  const height = layout.height + TITLE_SPACE;
  // Browsers cannot draw pictures beyond a certain size, so very large trees are drawn smaller.
  const scale = Math.min(1.5, MAX_SIDE / layout.width, MAX_SIDE / height, Math.sqrt(60_000_000 / (layout.width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(layout.width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, layout.width, height);
  ctx.fillStyle = '#1b2420';
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.fillText(title, 40, 42);
  ctx.fillStyle = '#56635c';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(showDate(todayIso()), 40, 64);
  ctx.translate(0, TITLE_SPACE);

  for (const line of layout.lines) {
    ctx.beginPath();
    line.points.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.setLineDash(line.dashed ? [6, 5] : []);
    ctx.strokeStyle = '#7b8a81';
    ctx.lineWidth = line.marriage ? 3 : 1.5;
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const photos = await loadPhotos(layout.cards);
  for (const card of layout.cards) {
    drawCard(ctx, card, photos.get(card.person.photoFileId ?? ''), pageOf?.get(card.key));
  }
  return canvas;
}

function drawCard(ctx: CanvasRenderingContext2D, card: PlacedCard, photo: HTMLImageElement | undefined, page: number | undefined) {
  const { person, x, y } = card;
  ctx.beginPath();
  ctx.roundRect(x, y, CARD.width, CARD.height, 10);
  ctx.fillStyle = person.isDeceased ? '#eceeec' : '#ffffff';
  ctx.fill();
  ctx.setLineDash(person.memberNo ? [] : [5, 4]);
  ctx.strokeStyle = person.memberNo ? '#1d5c43' : '#7b8a81';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.save();
  ctx.beginPath();
  ctx.arc(x + 26, y + 28, 18, 0, Math.PI * 2);
  ctx.fillStyle = person.isDeceased ? '#d3d8d4' : '#e4efe8';
  ctx.fill();
  if (photo) {
    ctx.clip();
    ctx.drawImage(photo, x + 8, y + 10, 36, 36);
  } else {
    ctx.fillStyle = '#14442f';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials(person.fullName), x + 26, y + 33);
  }
  ctx.restore();

  ctx.fillStyle = '#1b2420';
  ctx.font = '600 13px system-ui, sans-serif';
  wrap(ctx, person.fullName, CARD.width - 60, 2).forEach((text, index) => ctx.fillText(text, x + 52, y + 24 + index * 16));
  ctx.fillStyle = '#56635c';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(`${generationLabel(person)} · ${memberLabel(person)}`, x + 10, y + 62);
  const below = card.toggle && !card.toggle.open;
  const extra = [
    person.isDeceased && t('Deceased'),
    card.elsewhere && t('Also shown elsewhere'),
    below && (page ? t('{n} below, on page {page}', { n: card.toggle!.count, page }) : t('{n} below', { n: card.toggle!.count })),
  ].filter(Boolean).join(' · ');
  if (extra) ctx.fillText(extra, x + 10, y + 76);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (ctx.measureText(longer).width <= width || lines.at(-1) === '') lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  if (lines.length > maxLines) lines[maxLines - 1] += '…';
  return lines.slice(0, maxLines);
}

async function loadPhotos(cards: PlacedCard[]): Promise<Map<string, HTMLImageElement>> {
  const ids = [...new Set(cards.map((card) => card.person.photoFileId).filter((id) => id !== null))];
  const loaded = await Promise.all(
    ids.map(async (id) => {
      const image = new Image();
      image.src = photoUrl(id);
      return image.decode().then(
        () => [id, image] as const,
        () => null,
      );
    }),
  );
  return new Map(loaded.filter((entry) => entry !== null));
}

export async function savePicture(layout: TreeLayout, title: string) {
  if (layout.width > MAX_SIDE * 2) {
    throw new Error(t('This is too wide for one picture. Save it as a PDF instead, or close some branches.'));
  }
  const canvas = await drawTree(layout, title);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(t('The picture is too large for this device. Close some branches and try again.'));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'family-tree.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Each page is sized to fit its part of the tree. At home, choose "fit to page" when printing. */
export async function savePdf(parts: TreePart[], title: string) {
  const { jsPDF } = await import('jspdf');
  const pages = arrangeOnSheets(parts);
  const pageOf = new Map(pages.flatMap((page, index) => page.rootIds.map((id) => [id ?? '', index + 1] as const)));
  let pdf: InstanceType<typeof jsPDF> | null = null;
  for (const [index, { layout }] of pages.entries()) {
    const heading = pages.length > 1 ? `${title} · ${t('Page {page} of {pages}', { page: index + 1, pages: pages.length })}` : title;
    const canvas = await drawTree(layout, heading, pageOf);
    // A3 on the longer side, or larger when the names would otherwise be too small to read.
    const longSide = Math.min(5000, Math.max(420, (Math.max(layout.width, layout.height) * 420) / SHEET.width));
    const ratio = longSide / Math.max(canvas.width, canvas.height);
    const size: [number, number] = [canvas.width * ratio, canvas.height * ratio];
    const orientation = size[0] >= size[1] ? 'landscape' : 'portrait';
    if (pdf) pdf.addPage(size, orientation);
    else pdf = new jsPDF({ unit: 'mm', format: size, orientation, compress: true });
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, size[0], size[1]);
    // Phones run out of memory if every page's drawing is kept.
    canvas.width = 0;
  }
  pdf?.save('family-tree.pdf');
}
