import { ADULT_AGE, type PersonBrief } from '@family/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { type Actor, canManagePeople } from '../common/actor.js';
import { ageOf } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { KinshipFinder } from './kinship.js';
import { groupBy, placeEveryone, type Position } from './placement.js';

const personSelect = {
  id: true,
  refNo: true,
  fullName: true,
  otherNames: true,
  gender: true,
  birthDate: true,
  birthPrecision: true,
  isFounder: true,
  isDeceased: true,
  deathDate: true,
  archivedAt: true,
  photoFileId: true,
  membership: { select: { memberNo: true, status: true } },
} satisfies Prisma.PersonSelect;

export type FamilyPerson = Prisma.PersonGetPayload<{ select: typeof personSelect }>;

/** The whole family as it stands now, with everyone's place worked out. */
export class FamilySnapshot {
  readonly byId: Map<string, FamilyPerson>;
  private readonly positions: Map<string, Position>;
  private readonly parentLinks;
  private readonly childLinks;
  private finder?: KinshipFinder;

  constructor(
    readonly people: FamilyPerson[],
    readonly links: Awaited<ReturnType<typeof loadLinks>>,
    readonly marriages: Awaited<ReturnType<typeof loadMarriages>>,
  ) {
    this.byId = new Map(people.map((person) => [person.id, person]));
    this.positions = placeEveryone(people, links, marriages);
    this.parentLinks = groupBy(links, (link) => link.childId);
    this.childLinks = groupBy(links, (link) => link.parentId);
  }

  get(id: string): FamilyPerson {
    const person = this.byId.get(id);
    if (!person) throw new NotFoundException('That person is not in the family tree');
    return person;
  }

  position(id: string): Position {
    return this.positions.get(id)!;
  }

  parentsOf(id: string) {
    return this.parentLinks.get(id) ?? [];
  }

  childrenOf(id: string) {
    return this.childLinks.get(id) ?? [];
  }

  marriagesOf(id: string) {
    return this.marriages.filter((marriage) => marriage.partnerAId === id || marriage.partnerBId === id);
  }

  /** Themselves, any child of theirs, or a husband or wife they are not divorced from. */
  isSelfChildOrSpouse(viewerId: string, id: string): boolean {
    return (
      viewerId === id ||
      this.parentsOf(id).some((link) => link.parentId === viewerId) ||
      this.marriagesOf(id).some(
        (marriage) => marriage.status !== 'DIVORCED' && [marriage.partnerAId, marriage.partnerBId].includes(viewerId),
      )
    );
  }

  parentNames(id: string): string[] {
    return this.parentsOf(id).map((link) => this.get(link.parentId).fullName);
  }

  get kinship(): KinshipFinder {
    this.finder ??= new KinshipFinder(this.byId, this.links, this.marriages);
    return this.finder;
  }

  isMinor(person: FamilyPerson): boolean {
    const age = ageOf(person);
    return age !== null && age < ADULT_AGE;
  }

  /** Clerks and administrators see everything. Others see their own record and their minor children's. */
  hasFullAccess(actor: Actor, id: string): boolean {
    return canManagePeople(actor) || this.isOwnOrMinorChild(actor, id);
  }

  isOwnOrMinorChild(actor: Actor, id: string): boolean {
    if (!actor.personId) return false;
    if (actor.personId === id) return true;
    const person = this.get(id);
    return (
      this.isMinor(person) &&
      this.parentsOf(id).some((link) => link.parentId === actor.personId && link.kind !== 'STEP')
    );
  }

  /** Someone may apply for support for themselves and for their children of any age, but not for a stepchild. */
  isOwnOrChild(actor: Actor, id: string): boolean {
    return (
      actor.personId !== null &&
      (actor.personId === id ||
        this.parentsOf(id).some((link) => link.parentId === actor.personId && link.kind !== 'STEP'))
    );
  }

  /** What this viewer may see on a card. Children's photos and birth years stay hidden. */
  brief(actor: Actor, id: string): PersonBrief {
    const person = this.get(id);
    const { generation, placement } = this.position(id);
    const isMinor = this.isMinor(person);
    const full = this.hasFullAccess(actor, id);
    return {
      id,
      refNo: person.refNo,
      fullName: person.fullName,
      gender: person.gender,
      generation,
      placement,
      isDeceased: person.isDeceased,
      isArchived: person.archivedAt !== null,
      isMinor,
      memberNo: person.membership?.memberNo ?? null,
      membershipStatus: person.membership?.status ?? null,
      photoFileId: full || !isMinor ? person.photoFileId : null,
      birthYear: full || (person.isDeceased && !isMinor) ? (person.birthDate?.getUTCFullYear() ?? null) : null,
    };
  }
}

const loadLinks = (db: Tx) =>
  db.parentChild.findMany({ select: { id: true, parentId: true, childId: true, kind: true }, orderBy: { id: 'asc' } });

const loadMarriages = (db: Tx) =>
  db.marriage.findMany({
    select: {
      id: true,
      partnerAId: true,
      partnerBId: true,
      status: true,
      type: true,
      startDate: true,
      endDate: true,
    },
    orderBy: [{ startDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
  });

@Injectable()
export class FamilyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a transaction, pass it so that unsaved changes are included. */
  async snapshot(db: Tx = this.prisma): Promise<FamilySnapshot> {
    const people = await db.person.findMany({ select: personSelect, orderBy: [{ birthDate: 'asc' }, { id: 'asc' }] });
    const links = await loadLinks(db);
    const marriages = await loadMarriages(db);
    return new FamilySnapshot(people, links, marriages);
  }
}
