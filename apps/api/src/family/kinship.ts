import type { Gender, MarriageStatus, ParentKind } from '@family/shared';
import { groupBy, isDescentKind, type LinkLike } from './placement.js';

export interface KinPerson {
  id: string;
  fullName: string;
  gender: Gender;
}

interface KinMarriage {
  partnerAId: string;
  partnerBId: string;
  status: MarriageStatus;
}

export interface Kinship {
  sentence: string | null;
  path: { id: string; step: string | null }[];
}

/** Puts the relationship between two people into words. */
export class KinshipFinder {
  private readonly parentsOf: Map<string, LinkLike[]>;
  private readonly childrenOf: Map<string, LinkLike[]>;
  private readonly spousesOf = new Map<string, { id: string; status: MarriageStatus }[]>();

  constructor(
    private readonly people: Map<string, KinPerson>,
    links: LinkLike[],
    marriages: KinMarriage[],
  ) {
    this.parentsOf = groupBy(links, (link) => link.childId);
    this.childrenOf = groupBy(links, (link) => link.parentId);
    // Current marriages first, so that they win over earlier ones.
    const ordered = [...marriages].sort((a, b) => Number(a.status === 'DIVORCED') - Number(b.status === 'DIVORCED'));
    for (const { partnerAId, partnerBId, status } of ordered) {
      this.addSpouse(partnerAId, partnerBId, status);
      this.addSpouse(partnerBId, partnerAId, status);
    }
  }

  relate(aId: string, bId: string): Kinship {
    const a = this.people.get(aId)!;
    const b = this.people.get(bId)!;
    if (aId === bId) return { sentence: 'These are the same person.', path: [{ id: aId, step: null }] };
    return { sentence: this.sentence(a, b), path: this.path(aId, bId) };
  }

  /** How close by blood: for example 'sister', or null if no shared ancestor is recorded. */
  bloodTerm(aId: string, bId: string): string | null {
    const ancestorsA = this.ancestors(aId);
    const ancestorsB = this.ancestors(bId);
    let best: { up: number; down: number } | null = null;
    let shared = 0;
    for (const [id, up] of ancestorsA) {
      const down = ancestorsB.get(id);
      if (down === undefined) continue;
      if (!best || up + down < best.up + best.down) {
        best = { up, down };
        shared = 1;
      } else if (up === best.up && down === best.down) {
        shared += 1;
      }
    }
    if (!best) return null;
    const gender = this.people.get(aId)!.gender;
    const half =
      best.up === 1 && best.down === 1 && shared === 1 && this.descentParents(aId) === 2 && this.descentParents(bId) === 2;
    return `${half ? 'half-' : ''}${bloodWord(best.up, best.down, gender)}`;
  }

  private sentence(a: KinPerson, b: KinPerson): string | null {
    const says = (term: string) => `${a.fullName} is ${possessive(b.fullName)} ${term}.`;

    const marriage = this.spousesOf.get(a.id)?.find((spouse) => spouse.id === b.id);
    const blood = this.bloodTerm(a.id, b.id);
    if (marriage) {
      const term = `${marriage.status === 'DIVORCED' ? 'former ' : ''}${spouseWord(a.gender)}`;
      return blood ? `${says(term).slice(0, -1)}, and also their ${blood}.` : says(term);
    }
    if (blood) return says(blood);

    const raised = this.parentsOf.get(b.id)?.find((link) => link.parentId === a.id);
    if (raised) return says(parentWord(raised.kind, a.gender));
    const raisedBy = this.parentsOf.get(a.id)?.find((link) => link.parentId === b.id);
    if (raisedBy) return says(childWord(raisedBy.kind, a.gender));

    for (const spouse of this.spousesOf.get(a.id) ?? []) {
      const term = this.bloodTerm(spouse.id, b.id);
      if (term) {
        const was = spouse.status === 'DIVORCED' ? 'was married to' : 'is married to';
        return `${a.fullName} ${was} ${possessive(b.fullName)} ${term}, ${this.name(spouse.id)}.`;
      }
    }
    for (const spouse of this.spousesOf.get(b.id) ?? []) {
      const term = this.bloodTerm(a.id, spouse.id);
      if (term) {
        const former = spouse.status === 'DIVORCED' ? 'former ' : '';
        const word = `${former}${spouseWord(this.people.get(spouse.id)!.gender)}`;
        return `${a.fullName} is the ${term} of ${possessive(b.fullName)} ${word}, ${this.name(spouse.id)}.`;
      }
    }
    for (const mine of this.spousesOf.get(a.id) ?? []) {
      for (const theirs of this.spousesOf.get(b.id) ?? []) {
        const term = this.bloodTerm(mine.id, theirs.id);
        if (term) {
          return `${a.fullName} and ${b.fullName} are related by marriage: ${this.name(mine.id)} is ${possessive(this.name(theirs.id))} ${term}.`;
        }
      }
    }
    return this.path(a.id, b.id).length > 0
      ? `${a.fullName} and ${b.fullName} are connected through marriage or guardianship.`
      : null;
  }

  /** The shortest chain of people from a to b. Empty if there is none. */
  private path(aId: string, bId: string): Kinship['path'] {
    const cameFrom = new Map<string, { from: string; step: string }>();
    const queue = [aId];
    for (let next = queue.shift(); next !== undefined && next !== bId; next = queue.shift()) {
      const from = next;
      const visit = (id: string, step: string) => {
        if (id === aId || cameFrom.has(id)) return;
        cameFrom.set(id, { from, step });
        queue.push(id);
      };
      const gender = (id: string) => this.people.get(id)!.gender;
      for (const link of this.parentsOf.get(from) ?? []) visit(link.parentId, parentWord(link.kind, gender(link.parentId)));
      for (const link of this.childrenOf.get(from) ?? []) visit(link.childId, childWord(link.kind, gender(link.childId)));
      for (const spouse of this.spousesOf.get(from) ?? []) {
        visit(spouse.id, `${spouse.status === 'DIVORCED' ? 'former ' : ''}${spouseWord(gender(spouse.id))}`);
      }
    }
    if (!cameFrom.has(bId)) return [];
    const path: Kinship['path'] = [];
    for (let id = bId; id !== aId; id = cameFrom.get(id)!.from) path.unshift({ id, step: cameFrom.get(id)!.step });
    return [{ id: aId, step: null }, ...path];
  }

  /** Every ancestor, and the person themselves, with the number of generations up. */
  private ancestors(id: string): Map<string, number> {
    const found = new Map([[id, 0]]);
    let current = [id];
    for (let distance = 1; current.length > 0; distance += 1) {
      const next: string[] = [];
      for (const childId of current) {
        for (const link of this.parentsOf.get(childId) ?? []) {
          if (!isDescentKind(link.kind) || found.has(link.parentId)) continue;
          found.set(link.parentId, distance);
          next.push(link.parentId);
        }
      }
      current = next;
    }
    return found;
  }

  private descentParents(id: string): number {
    return (this.parentsOf.get(id) ?? []).filter((link) => isDescentKind(link.kind)).length;
  }

  private addSpouse(id: string, spouseId: string, status: MarriageStatus) {
    this.spousesOf.set(id, [...(this.spousesOf.get(id) ?? []), { id: spouseId, status }]);
  }

  private name(id: string): string {
    return this.people.get(id)!.fullName;
  }
}

export function parentWord(kind: ParentKind, gender: Gender): string {
  const word = gender === 'MALE' ? 'father' : 'mother';
  if (kind === 'GUARDIAN') return 'guardian';
  if (kind === 'STEP') return `step${word}`;
  return kind === 'ADOPTIVE' ? `adoptive ${word}` : word;
}

export function childWord(kind: ParentKind, gender: Gender): string {
  const word = gender === 'MALE' ? 'son' : 'daughter';
  if (kind === 'GUARDIAN') return 'ward';
  if (kind === 'STEP') return `step${word}`;
  return kind === 'ADOPTIVE' ? `adopted ${word}` : word;
}

const spouseWord = (gender: Gender) => (gender === 'MALE' ? 'husband' : 'wife');
const possessive = (name: string) => `${name}'s`;

/** `up` is a's distance from the shared ancestor and `down` is b's. */
function bloodWord(up: number, down: number, gender: Gender): string {
  const pick = (male: string, female: string) => (gender === 'MALE' ? male : female);
  const greats = (count: number) => 'great-'.repeat(Math.max(0, count));
  if (up === 0) {
    return down === 1 ? pick('father', 'mother') : `${greats(down - 2)}${pick('grandfather', 'grandmother')}`;
  }
  if (down === 0) return up === 1 ? pick('son', 'daughter') : `${greats(up - 2)}${pick('grandson', 'granddaughter')}`;
  if (up === 1 && down === 1) return pick('brother', 'sister');
  if (up === 1) return `${greats(down - 2)}${pick('uncle', 'aunt')}`;
  if (down === 1) return `${greats(up - 2)}${pick('nephew', 'niece')}`;

  const degree = Math.min(up, down) - 1;
  const removed = Math.abs(up - down);
  const ordinal = ['', 'first', 'second', 'third', 'fourth'][degree] ?? `${degree}th`;
  const suffix = removed === 0 ? '' : removed === 1 ? ' once removed' : removed === 2 ? ' twice removed' : ` ${removed} times removed`;
  return `${ordinal} cousin${suffix}`;
}
