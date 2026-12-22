import type { ParentKind, Placement } from '@family/shared';

export interface LinkLike {
  parentId: string;
  childId: string;
  kind: ParentKind;
}

export interface MarriageLike {
  partnerAId: string;
  partnerBId: string;
}

export interface Position {
  placement: Placement;
  generation: number | null;
  /** The Generation 2 people whose branches this person belongs to. The first is the main one. */
  branchIds: string[];
}

export const isDescentKind = (kind: ParentKind) => kind === 'BIOLOGICAL' || kind === 'ADOPTIVE';

/**
 * Works out where everyone sits in the family.
 *
 * Descent runs from the founders through biological and adoptive links. When
 * both parents descend from the founders, the child takes the generation of
 * the one closest to them and belongs to both branches. Spouses share their
 * partner's generation, and step-children and wards sit one below the adult
 * they are linked to, in both cases without counting as descendants.
 */
export function placeEveryone(
  people: { id: string; isFounder: boolean }[],
  links: LinkLike[],
  marriages: MarriageLike[],
): Map<string, Position> {
  const positions = new Map<string, Position>();
  const childLinks = groupBy(links, (link) => link.parentId);
  const parentLinks = groupBy(links, (link) => link.childId);
  const spouses = new Map<string, string[]>();
  for (const { partnerAId, partnerBId } of marriages) {
    push(spouses, partnerAId, partnerBId);
    push(spouses, partnerBId, partnerAId);
  }

  // Generation by generation, so the shortest line from a founder is found first.
  let current = people.filter((person) => person.isFounder).map((person) => person.id);
  for (const id of current) positions.set(id, { placement: 'FOUNDER', generation: 1, branchIds: [] });
  for (let generation = 2; current.length > 0; generation += 1) {
    const next: string[] = [];
    for (const parentId of current) {
      for (const link of childLinks.get(parentId) ?? []) {
        if (!isDescentKind(link.kind) || positions.has(link.childId)) continue;
        positions.set(link.childId, { placement: 'DESCENDANT', generation, branchIds: [] });
        next.push(link.childId);
      }
    }
    current = next;
  }

  // Branches need every parent's position, so they follow in order of generation.
  const descendants = [...positions.entries()]
    .filter(([, position]) => position.placement === 'DESCENDANT')
    .sort(([, a], [, b]) => a.generation! - b.generation!);
  const branchesOf = (id: string, seen: Set<string>): string[] => {
    const position = positions.get(id);
    if (position?.placement !== 'DESCENDANT' || seen.has(id)) return [];
    if (position.branchIds.length > 0) return position.branchIds;
    seen.add(id);
    const parents = (parentLinks.get(id) ?? [])
      .filter((link) => isDescentKind(link.kind))
      .map((link) => ({ id: link.parentId, position: positions.get(link.parentId) }))
      .filter((parent) => parent.position !== undefined)
      .sort((a, b) => a.position!.generation! - b.position!.generation!);
    const inherited = parents.flatMap((parent) => branchesOf(parent.id, seen));
    // A child of a founder starts a branch.
    const own = parents.some((parent) => parent.position!.placement === 'FOUNDER') ? [id] : [];
    return [...new Set([...own, ...inherited])];
  };
  for (const [id, position] of descendants) position.branchIds = branchesOf(id, new Set());

  // Everyone else takes their place from someone already placed.
  let frontier = [...positions.keys()];
  while (frontier.length > 0) {
    const next: string[] = [];
    const place = (id: string, position: Position) => {
      if (positions.has(id)) return;
      positions.set(id, position);
      next.push(id);
    };
    for (const id of frontier) {
      const { generation, branchIds } = positions.get(id)!;
      for (const spouseId of spouses.get(id) ?? []) {
        place(spouseId, { placement: 'SPOUSE', generation, branchIds });
      }
    }
    for (const id of frontier) {
      const { generation, branchIds } = positions.get(id)!;
      for (const link of childLinks.get(id) ?? []) {
        place(link.childId, {
          placement: link.kind === 'GUARDIAN' ? 'WARD' : 'STEP',
          generation: generation! + 1,
          branchIds,
        });
      }
    }
    frontier = next;
  }

  for (const { id } of people) {
    if (!positions.has(id)) positions.set(id, { placement: 'UNCONNECTED', generation: null, branchIds: [] });
  }
  return positions;
}

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) push(groups, key(item), item);
  return groups;
}

function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
