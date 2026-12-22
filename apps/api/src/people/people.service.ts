import type { ConsentCapacity, DuplicateMatch, Page, PersonListItem } from '@family/shared';
import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Actor, canManagePeople, hasRole } from '../common/actor.js';
import { normaliseEmail, normalisePhone } from '../common/contacts.js';
import { CryptoService } from '../common/crypto.service.js';
import { birthRange, formatDate, formatOptional, parseDate, today } from '../common/dates.js';
import { nextNumber, PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import { LinksService } from '../family/links.service.js';
import { nameOverlap } from '../family/names.js';
import { FilesService } from '../files/files.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ChargesService } from '../money/charges.service.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import type {
  ConsentDto,
  DeathDto,
  ParentDto,
  PeopleQuery,
  PersonFieldsDto,
  RegisterPersonDto,
  UpdatePersonDto,
} from './people.dto.js';

const PAGE_SIZE = 30;
const CONSENT_PURPOSE = 'Keeping family, membership and welfare records';

@Injectable()
export class PeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly links: LinksService,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly files: FilesService,
    private readonly charges: ChargesService,
  ) {}

  async list(actor: Actor, query: PeopleQuery): Promise<Page<PersonListItem>> {
    const family = await this.family.snapshot();
    const clerk = canManagePeople(actor);
    if (query.show && !clerk) throw new ForbiddenException('Your role does not allow this list');
    const words = query.search?.toLowerCase().split(/\s+/) ?? [];
    const consented =
      query.show === 'NO_CONSENT'
        ? new Set(
            (await this.prisma.consent.findMany({ where: { withdrawnOn: null }, select: { personId: true } })).map(
              (consent) => consent.personId,
            ),
          )
        : null;

    const matches = family.people.filter((person) => {
      const position = family.position(person.id);
      if ((person.archivedAt !== null) !== (query.show === 'ARCHIVED')) return false;
      if (query.show === 'UNCONNECTED' && position.placement !== 'UNCONNECTED') return false;
      if (consented && (person.isDeceased || consented.has(person.id))) return false;
      if (query.branch && !position.branchIds.includes(query.branch)) return false;
      if (query.generation && position.generation !== query.generation) return false;
      if (query.life && person.isDeceased !== (query.life === 'DECEASED')) return false;
      if (query.membership && (person.membership?.status ?? 'NON_MEMBER') !== query.membership) return false;
      if (words.length > 0) {
        const text = [person.fullName, person.otherNames, person.refNo, person.membership?.memberNo]
          .join(' ')
          .toLowerCase();
        if (!words.every((word) => text.includes(word))) return false;
      }
      return true;
    });
    matches.sort((a, b) => a.fullName.localeCompare(b.fullName));
    const start = (query.page - 1) * PAGE_SIZE;
    return {
      total: matches.length,
      page: query.page,
      pageSize: PAGE_SIZE,
      items: matches.slice(start, start + PAGE_SIZE).map((person) => ({
        ...family.brief(actor, person.id),
        parentNames: family.parentNames(person.id),
        branchNames: family.position(person.id).branchIds.map((id) => family.get(id).fullName),
      })),
    };
  }

  // Registration ------------------------------------------------------------

  async register(actor: Actor, dto: RegisterPersonDto): Promise<{ id: string; memberNo: string | null }> {
    if (!dto.duplicatesChecked) {
      const family = await this.family.snapshot();
      const matches = await this.findDuplicates(actor, family, dto, dto.parents.map((parent) => parent.personId));
      if (matches.length > 0) {
        throw new ConflictException({ message: 'This person may already be recorded', duplicates: matches });
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const registered = await this.registerIn(tx, actor, dto);
      if (registered.memberNo) await this.charges.bringUpToDate(tx);
      return registered;
    });
  }

  async registerIn(tx: Tx, actor: Actor, dto: RegisterPersonDto): Promise<{ id: string; memberNo: string | null }> {
    if (!dto.isFounder && dto.parents.length === 0 && !dto.spouse && !dto.parentUnknownNote) {
      throw new BadRequestException(
        'Choose a father, a mother or a spouse. If the parents are not known, write a short note to say why',
      );
    }
    const { id } = await this.createIn(tx, actor, dto);
    if (dto.spouse) await this.links.addMarriage(tx, actor, id, dto.spouse.personId, dto.spouse);
    if (dto.consent) await this.addConsentIn(tx, actor, id, dto.consent);
    const memberNo = dto.registerAsMember
      ? await this.memberships.registerIn(tx, actor, id, dto.registeredOn ?? null)
      : null;
    return { id, memberNo };
  }

  /** Saves the person, a death if there is one, and the links to their parents. */
  async createIn(tx: Tx, actor: Actor, dto: RegisterPersonDto): Promise<{ id: string }> {
    if (new Set(dto.parents.map((parent) => parent.personId)).size !== dto.parents.length) {
      throw new BadRequestException('The same person is chosen twice as a parent');
    }
    if (dto.isFounder && dto.parents.length > 0) {
      throw new BadRequestException('A founder is the start of the tree, so cannot have parents recorded');
    }
    const refNo = `P-${String(await nextNumber(tx, 'person_ref')).padStart(5, '0')}`;
    const person = await tx.person.create({
      data: {
        refNo,
        ...this.columns(dto),
        isFounder: dto.isFounder,
        parentUnknownNote: dto.parentUnknownNote ?? null,
      },
    });
    await this.saveLists(tx, person.id, dto);
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'person',
      entityId: person.id,
      summary: `Registered ${person.fullName} (${refNo})`,
      new: { refNo, isFounder: dto.isFounder, parentUnknownNote: dto.parentUnknownNote, ...auditFields(dto) },
    });

    if (dto.death) await this.recordDeathIn(tx, actor, person.id, dto.death);
    for (const parent of dto.parents) await this.links.addParent(tx, actor, person.id, parent.personId, parent.kind);
    return { id: person.id };
  }

  async duplicates(actor: Actor, dto: Parameters<PeopleService['findDuplicates']>[2]): Promise<DuplicateMatch[]> {
    return this.findDuplicates(actor, await this.family.snapshot(), dto, []);
  }

  /**
   * People with much the same name who were born at about the same time, share
   * a parent or have the same ID number. A shared name alone is not enough,
   * because children are often named after their grandparents.
   */
  async findDuplicates(
    actor: Actor,
    family: FamilySnapshot,
    dto: Pick<PersonFieldsDto, 'fullName'> & Partial<Pick<PersonFieldsDto, 'birthDate' | 'birthPrecision' | 'idNumber'>>,
    parentIds: string[],
  ): Promise<DuplicateMatch[]> {
    const sameIdNumber = dto.idNumber
      ? new Set(
          (
            await this.prisma.person.findMany({
              where: { idNumberHash: this.crypto.blindIndex(dto.idNumber) },
              select: { id: true },
            })
          ).map((person) => person.id),
        )
      : new Set<string>();
    const born = dto.birthDate
      ? birthRange({ birthDate: parseDate(dto.birthDate), birthPrecision: dto.birthPrecision ?? 'EXACT' })
      : null;

    const matches: (DuplicateMatch & { score: number })[] = [];
    for (const person of family.people) {
      const reasons: string[] = [];
      const { share, matched } = nameOverlap(dto.fullName, person.fullName);
      const sharedParents = family.parentsOf(person.id).filter((link) => parentIds.includes(link.parentId));
      const theirs = birthRange(person);
      const closeBirth =
        born && theirs
          ? Math.max(born.earliest.getTime() - theirs.latest.getTime(), theirs.earliest.getTime() - born.latest.getTime()) <=
            366 * 86_400_000
          : null;

      if (sameIdNumber.has(person.id)) reasons.push('Same ID number');
      const strongName = share === 1 && matched >= 2;
      const likelyName = strongName || (share >= 0.66 && matched >= 2) || (sharedParents.length > 0 && matched >= 1);
      if (likelyName && closeBirth !== false && (strongName || closeBirth || sharedParents.length > 0)) {
        // Brothers and sisters share a surname and a parent, so ask for more than that.
        const onlySurname = matched === 1 && !strongName;
        if (!onlySurname || (closeBirth && firstWordMatches(dto.fullName, person.fullName))) {
          reasons.push(strongName ? 'Same name' : 'Similar name');
          if (closeBirth) reasons.push('Born at about the same time');
          if (sharedParents.length > 0) reasons.push('Same parent');
        }
      }
      if (reasons.length > 0) {
        matches.push({
          person: family.brief(actor, person.id),
          parentNames: family.parentNames(person.id),
          reasons,
          score: reasons.length + share,
        });
      }
    }
    return matches
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(({ score: _, ...match }) => match);
  }

  // Changes -----------------------------------------------------------------

  async update(actor: Actor, id: string, dto: UpdatePersonDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.person.findUniqueOrThrow({
        where: { id },
        include: { skills: { include: { skill: true } }, nextOfKin: true, childLinks: true, parentLinks: true },
      });
      if (dto.gender !== before.gender && before.childLinks.some((link) => link.kind === 'BIOLOGICAL')) {
        const clash = await tx.parentChild.count({
          where: {
            kind: 'BIOLOGICAL',
            childId: { in: before.childLinks.map((link) => link.childId) },
            parentId: { not: id },
            parent: { gender: dto.gender },
          },
        });
        if (clash > 0) throw new ConflictException('A child already has another biological parent of that gender');
      }
      const columns = this.columns(dto);
      if (dto.isFounder && before.parentLinks.length > 0) {
        throw new ConflictException('A founder is the start of the tree, so cannot have parents recorded');
      }
      await tx.person.update({
        where: { id },
        data: { ...columns, isFounder: dto.isFounder, parentUnknownNote: dto.parentUnknownNote ?? null },
      });
      await tx.nextOfKin.deleteMany({ where: { personId: id } });
      await tx.personSkill.deleteMany({ where: { personId: id } });
      await this.saveLists(tx, id, dto);

      const datesChanged =
        formatOptional(before.birthDate) !== dto.birthDate ||
        before.birthPrecision !== dto.birthPrecision ||
        before.gender !== dto.gender;
      if (datesChanged) await this.links.recheck(tx, id);

      await this.audit.recordChange(tx, actor, {
        action: 'UPDATE',
        entity: 'person',
        entityId: id,
        summary: `Changed the details of ${columns.fullName}`,
        old: {
          isFounder: before.isFounder,
          parentUnknownNote: before.parentUnknownNote,
          ...auditFields({
            ...before,
            birthDate: formatOptional(before.birthDate) ?? '',
            idNumber: before.idNumberHash,
            skills: before.skills.map((entry) => entry.skill.name),
          }),
        },
        new: {
          isFounder: dto.isFounder,
          parentUnknownNote: dto.parentUnknownNote,
          ...auditFields({ ...dto, phone: columns.phone, email: columns.email, idNumber: columns.idNumberHash }),
          ...(before.idNumberHash && columns.idNumberHash && before.idNumberHash !== columns.idNumberHash
            ? { idNumber: 'changed' }
            : {}),
        },
      });
    });
  }

  async addParent(actor: Actor, childId: string, dto: ParentDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const child = await tx.person.findUniqueOrThrow({ where: { id: childId } });
      if (child.isFounder) throw new ConflictException('A founder is the start of the tree, so cannot have parents recorded');
      await this.links.addParent(tx, actor, childId, dto.personId, dto.kind);
    });
  }

  async removeParent(actor: Actor, childId: string, linkId: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const link = await tx.parentChild.findFirstOrThrow({
        where: { id: linkId, childId },
        include: { parent: true, child: true },
      });
      await tx.parentChild.delete({ where: { id: linkId } });
      await this.links.closeFlags(tx, childId, link.parentId, 'The parent was removed');
      const remaining = await tx.parentChild.count({ where: { childId } });
      if (remaining === 0 && !link.child.parentUnknownNote) {
        await tx.person.update({ where: { id: childId }, data: { parentUnknownNote: reason } });
      }
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'parent_child',
        entityId: childId,
        summary: `Removed ${link.parent.fullName} as a parent of ${link.child.fullName}`,
        old: { parent: link.parent.refNo, child: link.child.refNo, kind: link.kind },
        new: { reason },
      });
    });
  }

  // Deaths ------------------------------------------------------------------

  /** Also ends the membership, closes the login and marks open marriages as widowed. */
  async recordDeath(actor: Actor, id: string, dto: DeathDto): Promise<void> {
    await this.prisma.$transaction((tx) => this.recordDeathIn(tx, actor, id, dto));
  }

  private async recordDeathIn(tx: Tx, actor: Actor, id: string, dto: DeathDto): Promise<void> {
    const person = await tx.person.findUniqueOrThrow({ where: { id }, include: { membership: true, user: true } });
    const deathDate = dto.deathDate ? parseDate(dto.deathDate) : null;
    const born = birthRange(person);
    if (deathDate && born && deathDate < born.earliest) {
      throw new BadRequestException('The date of death cannot be before the date of birth');
    }
    const data = { deathDate, burialPlace: dto.burialPlace ?? null, tribute: dto.tribute ?? null };
    await tx.person.update({ where: { id }, data: { isDeceased: true, ...data } });
    await this.audit.recordChange(tx, actor, {
      action: 'UPDATE',
      entity: 'person',
      entityId: id,
      summary: person.isDeceased
        ? `Changed the record of ${person.fullName}'s death`
        : `Recorded the death of ${person.fullName}`,
      old: {
        isDeceased: person.isDeceased,
        deathDate: formatOptional(person.deathDate),
        burialPlace: person.burialPlace,
        tribute: person.tribute,
      },
      new: { isDeceased: true, ...data, deathDate: formatOptional(deathDate) },
    });
    if (person.isDeceased) return;

    const marriages = await tx.marriage.findMany({
      where: { status: { in: ['MARRIED', 'SEPARATED'] }, OR: [{ partnerAId: id }, { partnerBId: id }] },
    });
    for (const marriage of marriages) {
      if (deathDate && marriage.startDate && deathDate < marriage.startDate) {
        throw new BadRequestException('The date of death is before the start of a marriage. Check both dates');
      }
      await tx.marriage.update({ where: { id: marriage.id }, data: { status: 'WIDOWED', endDate: deathDate } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'marriage',
        entityId: marriage.id,
        summary: `Marked a marriage of ${person.fullName} as widowed`,
        old: { status: marriage.status },
        new: { status: 'WIDOWED', endDate: formatOptional(deathDate) },
      });
    }
    if (person.membership && person.membership.status !== 'ENDED') {
      // The death may be entered late, after other changes to the membership.
      const last = await tx.membershipEvent.findFirstOrThrow({
        where: { membershipId: person.membership.id },
        orderBy: { effectiveOn: 'desc' },
      });
      const on = deathDate && deathDate > last.effectiveOn ? deathDate : last.effectiveOn;
      await this.memberships.changeIn(tx, actor, id, 'ENDED', deathDate ? on : today(), 'Deceased');
    }
    if (person.user && !person.user.disabledAt) {
      await tx.user.update({ where: { id: person.user.id }, data: { disabledAt: new Date() } });
      await tx.session.deleteMany({ where: { userId: person.user.id } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'user',
        entityId: person.user.id,
        summary: `Turned off the account of ${person.user.displayName}`,
      });
    }
  }

  /** For a death recorded by mistake. The membership and login stay off until someone turns them on. */
  async undoDeath(actor: Actor, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.findUniqueOrThrow({ where: { id } });
      if (!person.isDeceased) throw new ConflictException('This person is not recorded as deceased');
      const marriages = await tx.marriage.findMany({
        where: { status: 'WIDOWED', OR: [{ partnerAId: id }, { partnerBId: id }] },
        include: { partnerA: true, partnerB: true },
      });
      for (const marriage of marriages) {
        const other = marriage.partnerAId === id ? marriage.partnerB : marriage.partnerA;
        if (other.isDeceased) continue;
        await tx.marriage.update({ where: { id: marriage.id }, data: { status: 'MARRIED', endDate: null } });
      }
      await tx.person.update({
        where: { id },
        data: { isDeceased: false, deathDate: null, burialPlace: null, tribute: null },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'person',
        entityId: id,
        summary: `Corrected the record: ${person.fullName} is living`,
        old: { isDeceased: true, deathDate: formatOptional(person.deathDate), burialPlace: person.burialPlace, tribute: person.tribute },
        new: { isDeceased: false, reason },
      });
    });
  }

  // Archiving ---------------------------------------------------------------

  async archive(actor: Actor, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.findUniqueOrThrow({ where: { id }, include: { membership: true } });
      if (person.membership && person.membership.status !== 'ENDED') {
        throw new ConflictException('End this membership before archiving the record');
      }
      await tx.person.update({ where: { id }, data: { archivedAt: new Date(), archiveReason: reason } });
      await this.audit.record(tx, actor, {
        action: 'ARCHIVE',
        entity: 'person',
        entityId: id,
        summary: `Archived ${person.fullName}`,
        new: { reason },
      });
    });
  }

  async restore(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.update({ where: { id }, data: { archivedAt: null, archiveReason: null } });
      await this.audit.record(tx, actor, {
        action: 'RESTORE',
        entity: 'person',
        entityId: id,
        summary: `Brought back ${person.fullName} from the archive`,
      });
    });
  }

  /** Only for someone entered by mistake who is not linked to anyone or anything. */
  async remove(actor: Actor, id: string, reason: string): Promise<void> {
    if (!hasRole(actor, 'ADMIN')) throw new ForbiddenException('Only an administrator can delete a record');
    const storageKey = await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.findUniqueOrThrow({
        where: { id },
        include: {
          membership: true,
          user: true,
          photo: true,
          _count: { select: { parentLinks: true, childLinks: true, marriagesA: true, marriagesB: true, consentsGiven: true } },
        },
      });
      const linked = Object.values(person._count).some((count) => count > 0) || person.membership || person.user;
      if (linked) {
        throw new ConflictException('This person is linked to other records, so cannot be deleted. Archive them instead');
      }
      await tx.consent.deleteMany({ where: { personId: id } });
      await tx.person.delete({ where: { id } });
      if (person.photo) await tx.storedFile.delete({ where: { id: person.photo.id } });
      await this.audit.record(tx, actor, {
        action: 'DELETE',
        entity: 'person',
        entityId: id,
        summary: `Deleted ${person.fullName} (${person.refNo})`,
        old: { refNo: person.refNo, fullName: person.fullName, birthDate: formatOptional(person.birthDate) },
        new: { reason },
      });
      return person.photo?.storageKey ?? null;
    });
    if (storageKey) await this.files.remove(storageKey);
  }

  // Consent -----------------------------------------------------------------

  async addConsent(actor: Actor, personId: string, dto: ConsentDto): Promise<void> {
    await this.prisma.$transaction((tx) => this.addConsentIn(tx, actor, personId, dto));
  }

  async addConsentIn(tx: Tx, actor: Actor, personId: string, dto: ConsentDto, loaded?: FamilySnapshot) {
    const family = loaded ?? (await this.family.snapshot(tx));
    const person = family.get(personId);
    if (person.isDeceased) throw new ConflictException('Consent is not needed for someone who has died');
    const givenById = dto.givenById ?? personId;
    let capacity: ConsentCapacity = 'SELF';
    if (family.isMinor(person)) {
      const link = family.parentsOf(personId).find((parent) => parent.parentId === givenById);
      if (!link || link.kind === 'STEP') {
        throw new BadRequestException(`${person.fullName} is under 18, so a parent or guardian must give consent`);
      }
      if (family.get(givenById).isDeceased) {
        throw new BadRequestException(`${family.get(givenById).fullName} is recorded as deceased`);
      }
      capacity = link.kind === 'GUARDIAN' ? 'GUARDIAN' : 'PARENT';
    } else if (givenById !== personId) {
      throw new BadRequestException(`${person.fullName} is an adult, so must give their own consent`);
    }
    const consent = await tx.consent.create({
      data: {
        personId,
        givenById,
        capacity,
        method: dto.method,
        purpose: CONSENT_PURPOSE,
        givenOn: parseDate(dto.givenOn),
      },
    });
    await this.audit.record(tx, actor, {
      action: 'CREATE',
      entity: 'consent',
      entityId: personId,
      summary: `Recorded consent for ${person.fullName}`,
      new: { givenBy: family.get(givenById).fullName, capacity, method: consent.method, givenOn: dto.givenOn },
    });
  }

  async withdrawConsent(actor: Actor, personId: string, consentId: string, withdrawnOn: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const consent = await tx.consent.findFirstOrThrow({
        where: { id: consentId, personId },
        include: { person: { include: { membership: true } } },
      });
      if (consent.withdrawnOn) throw new ConflictException('This consent has already been withdrawn');
      if (parseDate(withdrawnOn) < consent.givenOn) {
        throw new BadRequestException(`Consent was given on ${formatDate(consent.givenOn)}, after that date`);
      }
      await tx.consent.update({ where: { id: consentId }, data: { withdrawnOn: parseDate(withdrawnOn) } });
      const remaining = await tx.consent.count({ where: { personId, withdrawnOn: null } });
      const { membership, fullName } = consent.person;
      if (remaining === 0 && membership && membership.status !== 'ENDED') {
        await this.links.flag(
          tx,
          'MEMBERSHIP_REVIEW',
          personId,
          null,
          `${fullName} is a member but consent has been withdrawn. Decide what should happen to the record.`,
        );
      }
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'consent',
        entityId: personId,
        summary: `Recorded that consent for ${fullName} was withdrawn`,
        new: { withdrawnOn },
      });
    });
  }

  // Photos ------------------------------------------------------------------

  async setPhoto(actor: Actor, id: string, upload: Buffer | null): Promise<void> {
    const oldKey = await this.prisma.$transaction(async (tx) => {
      const person = await tx.person.findUniqueOrThrow({ where: { id }, include: { photo: true } });
      const photoFileId = upload ? await this.files.savePhoto(tx, actor, upload) : null;
      await tx.person.update({ where: { id }, data: { photoFileId } });
      if (person.photo) await tx.storedFile.delete({ where: { id: person.photo.id } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'person',
        entityId: id,
        summary: `${upload ? 'Changed' : 'Removed'} the photo of ${person.fullName}`,
      });
      return person.photo?.storageKey ?? null;
    });
    if (oldKey) await this.files.remove(oldKey);
  }

  // Helpers -----------------------------------------------------------------

  private columns(dto: PersonFieldsDto) {
    const phone = dto.phone ? normalisePhone(dto.phone) : null;
    if (dto.phone && !phone) throw new BadRequestException('Enter a real phone number, such as 0712 345 678');
    return {
      fullName: dto.fullName,
      otherNames: dto.otherNames ?? null,
      gender: dto.gender,
      birthDate: parseDate(dto.birthDate),
      birthPrecision: dto.birthPrecision,
      phone,
      email: dto.email ? normaliseEmail(dto.email) : null,
      idNumberEncrypted: dto.idNumber ? this.crypto.encrypt(dto.idNumber) : null,
      idNumberHash: dto.idNumber ? this.crypto.blindIndex(dto.idNumber) : null,
      residence: dto.residence ?? null,
      occupation: dto.occupation ?? null,
    };
  }

  private async saveLists(tx: Tx, personId: string, dto: PersonFieldsDto) {
    if (dto.nextOfKin?.length) {
      await tx.nextOfKin.createMany({
        data: dto.nextOfKin.map(({ name, relation, phone }) => ({ personId, name, relation, phone })),
      });
    }
    const names = new Map((dto.skills ?? []).map((name) => [name.trim().toLowerCase(), name.trim()]));
    names.delete('');
    for (const name of names.values()) {
      const existing = await tx.skill.findFirst({ where: { name: { equals: name, mode: Prisma.QueryMode.insensitive } } });
      const skill = existing ?? (await tx.skill.create({ data: { name } }));
      await tx.personSkill.create({ data: { personId, skillId: skill.id } });
    }
  }
}

function firstWordMatches(a: string, b: string): boolean {
  return nameOverlap(a.split(' ')[0]!, b.split(' ')[0]!).matched === 1;
}

/** ID numbers are never written to the log, only whether they changed. */
function auditFields(person: {
  fullName: string;
  otherNames?: string | null;
  gender: string;
  birthDate: string;
  birthPrecision: string;
  phone?: string | null;
  email?: string | null;
  idNumber?: string | null;
  residence?: string | null;
  occupation?: string | null;
  skills?: string[];
  nextOfKin?: { name: string; relation?: string | null; phone?: string | null }[];
}) {
  return {
    fullName: person.fullName,
    otherNames: person.otherNames,
    gender: person.gender,
    birthDate: person.birthDate,
    birthPrecision: person.birthPrecision,
    phone: person.phone,
    email: person.email,
    idNumber: person.idNumber ? 'recorded' : null,
    residence: person.residence,
    occupation: person.occupation,
    skills: [...(person.skills ?? [])].sort(),
    nextOfKin: (person.nextOfKin ?? []).map(({ name, relation, phone }) => ({
      name,
      relation: relation ?? null,
      phone: phone ?? null,
    })),
  };
}
