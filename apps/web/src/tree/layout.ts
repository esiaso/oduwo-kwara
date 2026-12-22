import type { ParentKind, TreeData, TreeNode } from '@family/shared';

export const CARD = { width: 176, height: 84 };
const GAP = { partner: 14, sibling: 18, family: 34, level: 76 };
/** An A3 sheet on which names are still readable: about 15 cards side by side. */
export const SHEET = { width: 3000, height: 2120 };
const ROW = CARD.height + GAP.level;

/** A person and their partners, drawn side by side, with the children beneath. */
interface Unit {
  hostId: string;
  /** Partners drawn beside the host. `elsewhere` marks one who has their own place in the tree. */
  partners: { id: string; elsewhere: boolean; ended: boolean }[];
  children: { unit: Unit; partnerIndex: number | null; kind: ParentKind }[];
}

export interface PlacedCard {
  key: string;
  person: TreeNode;
  x: number;
  y: number;
  /** This person's own place is somewhere else in the tree. */
  elsewhere: boolean;
  /** Set on cards that can open or close the people below them. */
  toggle: { open: boolean; count: number } | null;
}

export interface PlacedLine {
  points: [number, number][];
  /** Not a birth or adoption link, or a marriage that has ended */
  dashed: boolean;
  marriage: boolean;
}

export interface TreeLayout {
  cards: PlacedCard[];
  lines: PlacedLine[];
  width: number;
  height: number;
}

export interface TreePart {
  /** The person at the top, or null for the whole family */
  rootId: string | null;
  layout: TreeLayout;
}

export interface TreePage {
  rootIds: (string | null)[];
  layout: TreeLayout;
}

/** The family arranged into households, ready to draw. Build it once per download of the tree. */
export class FamilyForest {
  readonly people: Map<string, TreeNode>;
  readonly roots: Unit[];
  /** Everyone's own unit, and the unit above it */
  private readonly parentUnit = new Map<Unit, Unit>();
  private readonly unitOf = new Map<string, Unit>();
  private readonly sizes = new Map<Unit, number>();

  constructor(private readonly data: TreeData) {
    this.people = new Map(data.people.map((person) => [person.id, person]));
    const order = new Map(data.people.map((person, index) => [person.id, index]));
    const isDescent = (id: string) => ['FOUNDER', 'DESCENDANT'].includes(this.people.get(id)!.placement);
    const generation = (id: string) => this.people.get(id)!.generation ?? 99;
    const connected = (id: string) => this.people.get(id)!.placement !== 'UNCONNECTED';

    // Decide who hosts each marriage: the partner born into the family. When
    // both were, the couple is drawn at one place and a marker shows at the other.
    const attached = new Map<string, string>();
    const partnersOf = new Map<string, Unit['partners']>();
    const hostOf = new Map<string, string>();
    for (const marriage of data.marriages) {
      if (!connected(marriage.a) || !connected(marriage.b)) continue;
      const [host, partner] = this.chooseHost(marriage.a, marriage.b, isDescent, generation, order);
      const bothFounders = this.people.get(partner)!.placement === 'FOUNDER';
      const attachable = !attached.has(partner) && !partnersOf.has(partner) && (!isDescent(partner) || bothFounders);
      if (attached.has(host)) continue;
      if (attachable) attached.set(partner, host);
      const partners = partnersOf.get(host) ?? [];
      if (!partners.some((entry) => entry.id === partner)) {
        partners.push({ id: partner, elsewhere: !attachable, ended: marriage.status === 'DIVORCED' });
      }
      partnersOf.set(host, partners);
      hostOf.set(pairKey(marriage.a, marriage.b), host);
    }

    const unit = (id: string): Unit => {
      let existing = this.unitOf.get(id);
      if (!existing) {
        existing = { hostId: id, partners: partnersOf.get(id) ?? [], children: [] };
        this.unitOf.set(id, existing);
      }
      return existing;
    };

    // Hang each child under one unit.
    const linksByChild = new Map<string, TreeData['parentLinks']>();
    for (const link of data.parentLinks) {
      linksByChild.set(link.childId, [...(linksByChild.get(link.childId) ?? []), link]);
    }
    const rank: Record<ParentKind, number> = { BIOLOGICAL: 0, ADOPTIVE: 1, GUARDIAN: 2, STEP: 3 };
    for (const [childId, links] of linksByChild) {
      if (attached.has(childId) || !connected(childId)) continue;
      const usable = links
        .filter((link) => connected(link.parentId))
        .sort(
          (x, y) =>
            Number(isDescent(y.parentId)) - Number(isDescent(x.parentId)) ||
            rank[x.kind] - rank[y.kind] ||
            generation(x.parentId) - generation(y.parentId),
        );
      const main = usable[0];
      if (!main) continue;
      const other = usable.find((link) => link !== main && hostOf.has(pairKey(link.parentId, main.parentId)));
      const hostId = (other && hostOf.get(pairKey(other.parentId, main.parentId))) ?? attached.get(main.parentId) ?? main.parentId;
      const parent = unit(hostId);
      const partnerId = [main.parentId, other?.parentId].find((id) => id && id !== hostId);
      const partnerIndex = partnerId ? parent.partners.findIndex((entry) => entry.id === partnerId) : -1;
      const child = unit(childId);
      parent.children.push({ unit: child, partnerIndex: partnerIndex === -1 ? null : partnerIndex, kind: main.kind });
      this.parentUnit.set(child, parent);
    }
    for (const entry of this.unitOf.values()) {
      entry.children.sort(
        (x, y) => (x.partnerIndex ?? -1) - (y.partnerIndex ?? -1) || order.get(x.unit.hostId)! - order.get(y.unit.hostId)!,
      );
    }

    this.roots = data.people
      .filter((person) => connected(person.id) && !attached.has(person.id))
      .map((person) => unit(person.id))
      .filter((entry) => !this.parentUnit.has(entry));
    for (const [partner, host] of attached) this.unitOf.set(partner, unit(host));
  }

  /** The people whose households are closed when the page opens, so a large family stays readable. */
  initiallyClosed(): Set<string> {
    if (this.people.size <= 150) return new Set();
    const closed = new Set<string>();
    const visit = (unit: Unit, depth: number) => {
      if (unit.children.length > 0 && depth >= 1) closed.add(unit.hostId);
      for (const child of unit.children) visit(child.unit, depth + 1);
    };
    for (const root of this.roots) visit(root, 0);
    return closed;
  }

  hostIdsWithChildren(): string[] {
    return [...new Set(this.unitOf.values())].filter((unit) => unit.children.length > 0).map((unit) => unit.hostId);
  }

  /** The households that must be open for this person to be visible. */
  hostsAbove(id: string): string[] {
    const hosts: string[] = [];
    let unit = this.unitOf.get(id);
    for (let above = unit && this.parentUnit.get(unit); above; above = this.parentUnit.get(above)) {
      if (hosts.includes(above.hostId)) break;
      hosts.push(above.hostId);
    }
    return hosts;
  }

  /** The whole family, or one person's descendants. */
  layoutDown(closed: Set<string>, rootId?: string): TreeLayout {
    const rootUnit = rootId ? this.unitOf.get(rootId) : undefined;
    const roots = rootUnit ? [rootUnit] : this.roots;
    const blocks = roots.map((root) => this.block(root, closed));
    return this.draw(pack(blocks, GAP.family).items, closed);
  }

  /**
   * The same drawing, split so that no part is too wide to print. A part that would
   * be too wide shows only its first two levels, and each household becomes its own part.
   */
  partsDown(closed: Set<string>, rootId?: string): TreePart[] {
    const whole = this.layoutDown(closed, rootId);
    if (whole.width <= SHEET.width) return [{ rootId: rootId ?? null, layout: whole }];
    const rootUnit = rootId ? this.unitOf.get(rootId) : undefined;
    const roots = rootUnit ? [rootUnit] : this.roots;
    const households = roots
      .filter((root) => !closed.has(root.hostId))
      .flatMap((root) => root.children.map((child) => child.unit))
      .filter((unit) => unit.children.length > 0 && !closed.has(unit.hostId));
    const top = this.layoutDown(new Set([...closed, ...households.map((unit) => unit.hostId)]), rootId);
    return [{ rootId: rootId ?? null, layout: top }, ...households.flatMap((unit) => this.partsDown(closed, unit.hostId))];
  }

  /** Parents above children, going back from one person. */
  layoutUp(id: string): TreeLayout {
    const cards: PlacedCard[] = [];
    const lines: PlacedLine[] = [];
    const seen = new Set<string>();
    interface Up {
      id: string;
      repeat: boolean;
      parents: { node: Up; kind: ParentKind }[];
    }
    const build = (personId: string): Up => {
      const repeat = seen.has(personId);
      seen.add(personId);
      const links = repeat ? [] : this.data.parentLinks.filter((link) => link.childId === personId);
      return {
        id: personId,
        repeat,
        // Father on the left, so every couple reads the same way.
        parents: links
          .sort((a, b) => Number(this.people.get(a.parentId)!.gender === 'FEMALE') - Number(this.people.get(b.parentId)!.gender === 'FEMALE'))
          .map((link) => ({ node: build(link.parentId), kind: link.kind })),
      };
    };
    const place = (node: Up): Block<Up> => {
      const above = pack(node.parents.map((parent) => place(parent.node)), GAP.sibling);
      return stack({ item: node, width: CARD.width }, above);
    };
    const block = place(build(id));
    const depth = Math.max(...block.items.map((item) => item.depth));
    const positions = new Map(block.items.map((item) => [item.item, { x: item.x, y: (depth - item.depth) * ROW }]));
    let count = 0;
    for (const [node, { x, y }] of positions) {
      cards.push({ key: `${node.id}-${count++}`, person: this.people.get(node.id)!, x, y, elsewhere: node.repeat, toggle: null });
      for (const parent of node.parents) {
        const from = positions.get(parent.node)!;
        const middle = y - GAP.level / 2;
        lines.push({
          points: [
            [from.x + CARD.width / 2, from.y + CARD.height],
            [from.x + CARD.width / 2, middle],
            [x + CARD.width / 2, middle],
            [x + CARD.width / 2, y],
          ],
          dashed: parent.kind === 'GUARDIAN' || parent.kind === 'STEP',
          marriage: false,
        });
      }
    }
    return finish(cards, lines);
  }

  private chooseHost(
    a: string,
    b: string,
    isDescent: (id: string) => boolean,
    generation: (id: string) => number,
    order: Map<string, number>,
  ): [string, string] {
    if (isDescent(a) !== isDescent(b)) return isDescent(a) ? [a, b] : [b, a];
    const nearer = generation(a) - generation(b) || order.get(a)! - order.get(b)!;
    return nearer <= 0 ? [a, b] : [b, a];
  }

  private block(unit: Unit, closed: Set<string>): Block<Unit> {
    const width = CARD.width + unit.partners.length * (CARD.width + GAP.partner);
    const children = closed.has(unit.hostId) ? [] : unit.children.map((child) => this.block(child.unit, closed));
    return stack({ item: unit, width }, pack(children, GAP.sibling));
  }

  private draw(items: Placed<Unit>[], closed: Set<string>): TreeLayout {
    const cards: PlacedCard[] = [];
    const lines: PlacedLine[] = [];
    const at = new Map(items.map((item) => [item.item, item]));
    for (const { item: unit, x, depth } of items) {
      const y = depth * ROW;
      const open = !closed.has(unit.hostId);
      cards.push({
        key: unit.hostId,
        person: this.people.get(unit.hostId)!,
        x,
        y,
        elsewhere: false,
        toggle: unit.children.length > 0 ? { open, count: this.sizeBelow(unit) } : null,
      });
      unit.partners.forEach((partner, index) => {
        const left = x + (index + 1) * (CARD.width + GAP.partner);
        cards.push({
          key: `${partner.id}@${unit.hostId}`,
          person: this.people.get(partner.id)!,
          x: left,
          y,
          elsewhere: partner.elsewhere,
          toggle: null,
        });
        lines.push({
          points: [
            [left - GAP.partner, y + CARD.height / 2],
            [left, y + CARD.height / 2],
          ],
          dashed: partner.ended,
          marriage: true,
        });
      });
      if (!open) continue;
      for (const child of unit.children) {
        const below = at.get(child.unit)!;
        // With several wives or husbands, the line starts from the child's own mother or father.
        const single = unit.partners.length === 1;
        const start =
          child.partnerIndex === null
            ? x + CARD.width / 2 - 18
            : single
              ? x + CARD.width + GAP.partner / 2
              : x + (child.partnerIndex + 1) * (CARD.width + GAP.partner) + CARD.width / 2;
        const top = child.partnerIndex !== null && single ? y + CARD.height / 2 : y + CARD.height;
        const bus = y + CARD.height + GAP.level / 2 + ((child.partnerIndex ?? -1) + 1) * 7 - 4;
        lines.push({
          points: [
            [start, top],
            [start, bus],
            [below.x + CARD.width / 2, bus],
            [below.x + CARD.width / 2, below.depth * ROW],
          ],
          dashed: child.kind === 'GUARDIAN' || child.kind === 'STEP',
          marriage: false,
        });
      }
    }
    return finish(cards, lines);
  }

  private sizeBelow(unit: Unit): number {
    const known = this.sizes.get(unit);
    if (known !== undefined) return known;
    const size = unit.children.reduce(
      (sum, child) =>
        sum + 1 + child.unit.partners.filter((partner) => !partner.elsewhere).length + this.sizeBelow(child.unit),
      0,
    );
    this.sizes.set(unit, size);
    return size;
  }
}

// Packing ---------------------------------------------------------------------
// Each block knows its left and right edge at every level, so that neighbours
// can slide together without overlapping.

interface Placed<T> {
  item: T;
  x: number;
  depth: number;
}

interface Block<T> {
  items: Placed<T>[];
  left: number[];
  right: number[];
  /** Middle of the top row */
  centre: number;
}

/** Puts blocks next to each other, as close as their edges allow. */
function pack<T>(blocks: Block<T>[], gap: number): { items: Placed<T>[]; left: number[]; right: number[]; centres: number[] } {
  const result = { items: [] as Placed<T>[], left: [] as number[], right: [] as number[], centres: [] as number[] };
  for (const block of blocks) {
    let shift = 0;
    if (result.right.length > 0) {
      shift = -Infinity;
      for (let depth = 0; depth < Math.min(result.right.length, block.left.length); depth += 1) {
        shift = Math.max(shift, result.right[depth]! + gap - block.left[depth]!);
      }
    }
    for (const item of block.items) {
      item.x += shift;
      result.items.push(item);
    }
    block.left.forEach((edge, depth) => {
      result.left[depth] = Math.min(result.left[depth] ?? Infinity, edge + shift);
      result.right[depth] = Math.max(result.right[depth] ?? -Infinity, block.right[depth]! + shift);
    });
    result.centres.push(block.centre + shift);
  }
  return result;
}

/** Centres one item above a packed row. */
function stack<T>(top: { item: T; width: number }, row: ReturnType<typeof pack<T>>): Block<T> {
  const middle = row.centres.length > 0 ? (row.centres[0]! + row.centres.at(-1)!) / 2 : top.width / 2;
  const x = middle - top.width / 2;
  for (const item of row.items) item.depth += 1;
  return {
    items: [{ item: top.item, x, depth: 0 }, ...row.items],
    left: [x, ...row.left],
    right: [x + top.width, ...row.right],
    // Children line up under the host's card, which is always first.
    centre: x + CARD.width / 2,
  };
}

function finish(cards: PlacedCard[], lines: PlacedLine[]): TreeLayout {
  const margin = 40;
  const left = Math.min(...cards.map((card) => card.x), 0) - margin;
  for (const card of cards) {
    card.x -= left;
    card.y += margin;
  }
  for (const line of lines) line.points = line.points.map(([x, y]) => [x - left, y + margin]);
  return {
    cards,
    lines,
    width: Math.max(...cards.map((card) => card.x + CARD.width), 0) + margin,
    height: Math.max(...cards.map((card) => card.y + CARD.height), 0) + margin,
  };
}

/** Fills each sheet with as many parts as fit, in rows, keeping their order. */
export function arrangeOnSheets(parts: TreePart[]): TreePage[] {
  const pages: TreePage[] = [];
  let [x, y, rowHeight] = [0, 0, 0];
  for (const { rootId, layout } of parts) {
    if (x > 0 && x + layout.width > SHEET.width) [x, y, rowHeight] = [0, y + rowHeight, 0];
    let page = pages.at(-1);
    if (!page || y + layout.height > SHEET.height) {
      page = { rootIds: [], layout: { cards: [], lines: [], width: 0, height: 0 } };
      pages.push(page);
      [x, y, rowHeight] = [0, 0, 0];
    }
    const sheet = page.layout;
    page.rootIds.push(rootId);
    for (const card of layout.cards) sheet.cards.push({ ...card, x: card.x + x, y: card.y + y });
    for (const line of layout.lines) {
      sheet.lines.push({ ...line, points: line.points.map(([left, top]) => [left + x, top + y]) });
    }
    sheet.width = Math.max(sheet.width, x + layout.width);
    sheet.height = Math.max(sheet.height, y + layout.height);
    x += layout.width;
    rowHeight = Math.max(rowHeight, layout.height);
  }
  return pages;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}
