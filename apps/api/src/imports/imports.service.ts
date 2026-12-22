import type { ImportBatchView } from '@family/shared';
import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { formatDate, today } from '../common/dates.js';
import { databaseRuleMessage } from '../common/errors.filter.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import { FamilyService, type FamilySnapshot } from '../family/family.service.js';
import { LinksService } from '../family/links.service.js';
import { nameOverlap } from '../family/names.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import type { RegisterPersonDto } from '../people/people.dto.js';
import { ChargesService } from '../money/charges.service.js';
import { PeopleService } from '../people/people.service.js';
import { type ParsedRow, parseRow, type RawRow } from './columns.js';
import { readRows, toCsv } from './spreadsheet.js';

interface RowReport {
  rowNo: number;
  raw: RawRow;
  errors: string[];
  warnings: string[];
}

/** A thousand people take about half a minute, or longer on a small server. */
const LONG_TRANSACTION = { timeout: 240_000 };

/** Undoes a trial run once it has finished. */
class TrialFinished extends Error {}

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly people: PeopleService,
    private readonly links: LinksService,
    private readonly memberships: MembershipsService,
    private readonly family: FamilyService,
    private readonly audit: AuditService,
    private readonly charges: ChargesService,
  ) {}

  /** Tries the whole import for real, then undoes it, so the preview finds every problem. */
  async preview(actor: Actor, fileName: string, content: Buffer): Promise<ImportBatchView> {
    const rows = await readRows(fileName, content);
    const reports = rows.map(({ rowNo, raw }): RowReport => ({ rowNo, raw, errors: [], warnings: [] }));
    await this.prisma
      .$transaction(async (tx) => {
        await this.run(tx, actor, reports);
        throw new TrialFinished();
      }, LONG_TRANSACTION)
      .catch((error: unknown) => {
        if (!(error instanceof TrialFinished)) throw error;
      });
    const batch = await this.prisma.$transaction(async (tx) => {
      const created = await tx.importBatch.create({
        data: {
          fileName: fileName.slice(0, 200),
          uploadedById: actor.userId,
          rows: {
            create: reports.map(({ rowNo, raw, errors, warnings }) => ({ rowNo, data: { ...raw }, errors, warnings })),
          },
        },
      });
      await this.audit.record(tx, actor, {
        action: 'CREATE',
        entity: 'import',
        entityId: created.id,
        summary: `Uploaded ${fileName} with ${reports.length} people for checking`,
      });
      return created;
    });
    return this.view(batch.id);
  }

  async commit(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM import_batches WHERE id = ${id}::uuid FOR UPDATE`;
      const batch = await tx.importBatch.findUniqueOrThrow({
        where: { id },
        include: { rows: { orderBy: { rowNo: 'asc' } } },
      });
      if (batch.status !== 'PREVIEW') throw new ConflictException('This file has already been dealt with');
      const reports = batch.rows.map(
        (row): RowReport => ({ rowNo: row.rowNo, raw: row.data as unknown as RawRow, errors: [], warnings: [] }),
      );
      await this.run(tx, actor, reports);
      const failed = reports.filter((report) => report.errors.length > 0);
      if (failed.length > 0) {
        // Leaving the transaction undoes everything, so nobody is half imported.
        throw new ConflictException(
          `Nothing was imported. ${failed.length === 1 ? '1 row has' : `${failed.length} rows have`} a problem, starting with row ${failed[0]!.rowNo}: ${failed[0]!.errors[0]}`,
        );
      }
      await this.charges.bringUpToDate(tx);
      await tx.importBatch.update({ where: { id }, data: { status: 'COMMITTED', committedAt: new Date() } });
      await this.audit.record(tx, actor, {
        action: 'IMPORT',
        entity: 'import',
        entityId: id,
        summary: `Imported ${reports.length} people from ${batch.fileName}`,
      });
    }, LONG_TRANSACTION);
  }

  async cancel(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.importBatch.updateMany({ where: { id, status: 'PREVIEW' }, data: { status: 'CANCELLED' } });
      if (count === 0) throw new ConflictException('This file has already been dealt with');
      // The rows hold personal details that were never accepted.
      await tx.importRow.deleteMany({ where: { batchId: id } });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'import',
        entityId: id,
        summary: 'Cancelled an import before it was saved',
      });
    });
  }

  async view(id: string): Promise<ImportBatchView> {
    const batch = await this.prisma.importBatch.findUniqueOrThrow({
      where: { id },
      include: { uploadedBy: true, rows: { orderBy: { rowNo: 'asc' } } },
    });
    const rows = batch.rows.map((row) => ({
      rowNo: row.rowNo,
      data: row.data as Record<string, string>,
      fullName: (row.data as unknown as RawRow).full_name,
      errors: row.errors as string[],
      warnings: row.warnings as string[],
    }));
    return {
      id: batch.id,
      fileName: batch.fileName,
      status: batch.status,
      createdAt: batch.createdAt.toISOString(),
      uploadedBy: batch.uploadedBy.displayName,
      rowCount: rows.length,
      errorCount: rows.filter((row) => row.errors.length > 0).length,
      warningCount: rows.filter((row) => row.warnings.length > 0).length,
      rows,
    };
  }

  async errorReport(id: string): Promise<string> {
    const { rows } = await this.view(id);
    const lines = rows.flatMap((row) => [
      ...row.errors.map((message) => [row.rowNo, row.fullName, 'Must fix', message]),
      ...row.warnings.map((message) => [row.rowNo, row.fullName, 'Please check', message]),
    ]);
    return toCsv([['Row', 'Name', 'Kind', 'Problem'], ...lines]);
  }

  // The import itself -------------------------------------------------------

  /** Adds problems to each report. Used by both the preview and the real import. */
  private async run(tx: Tx, actor: Actor, reports: RowReport[]) {
    const existing = await this.family.snapshot(tx);
    const byRefNo = new Map(existing.people.map((person) => [person.refNo, person.id]));
    const rows = new Map<string, { row: ParsedRow; report: RowReport }>();
    for (const report of reports) {
      const { row, errors } = parseRow(report.rowNo, report.raw);
      report.errors.push(...errors);
      if (rows.has(row.ref) || byRefNo.has(row.ref)) {
        report.errors.push(`ref "${row.ref}" is used more than once`);
        row.ref = `row ${row.rowNo}`;
      }
      rows.set(row.ref, { row, report });
    }
    this.findLikelyDuplicates([...rows.values()], existing);

    const created = new Map<string, string>();
    const find = (ref: string) => created.get(ref) ?? byRefNo.get(ref);
    const attempt = async (report: RowReport, work: () => Promise<unknown>) => {
      await tx.$executeRaw`SAVEPOINT import_row`;
      try {
        await work();
        await tx.$executeRaw`RELEASE SAVEPOINT import_row`;
      } catch (error) {
        const message = databaseRuleMessage(error) ?? (error instanceof HttpException ? error.message : null);
        if (!message) throw error;
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT import_row`;
        report.errors.push(message);
      }
    };

    // People first, parents before children.
    let waiting = [...rows.values()].filter(({ report }) => report.errors.length === 0);
    while (waiting.length > 0) {
      const ready = waiting.filter(({ row }) => [row.father, row.mother].every((ref) => !ref || find(ref)));
      if (ready.length === 0) break;
      for (const { row, report } of ready) {
        await attempt(report, async () => {
          const { id } = await this.people.createIn(tx, actor, toRegistration(row, find));
          created.set(row.ref, id);
        });
      }
      waiting = waiting.filter((entry) => !ready.includes(entry));
    }
    for (const { row, report } of waiting) {
      for (const ref of [row.father, row.mother]) {
        if (!ref || find(ref)) continue;
        report.errors.push(
          rows.has(ref) ? `The row for parent "${ref}" has a problem` : `No one has the ref or ID "${ref}"`,
        );
      }
    }

    // Then marriages, when both people exist.
    const beforeMarriages = await this.family.snapshot(tx);
    const married = new Set<string>();
    for (const { row, report } of rows.values()) {
      const id = created.get(row.ref);
      if (!id || !row.spouse) continue;
      const spouseId = find(row.spouse);
      if (!spouseId) {
        report.errors.push(
          rows.has(row.spouse) ? `The row for spouse "${row.spouse}" has a problem` : `No one has the ref or ID "${row.spouse}"`,
        );
        continue;
      }
      // Both rows may name each other. That is still one marriage.
      const key = [id, spouseId].sort().join();
      if (married.has(key)) continue;
      await attempt(report, async () => {
        const deaths = await tx.person.count({ where: { id: { in: [id, spouseId] }, isDeceased: true } });
        const marriage = {
          type: row.marriageType,
          status: deaths > 0 ? ('WIDOWED' as const) : ('MARRIED' as const),
          startDate: row.marriageDate,
        };
        await this.links.addMarriage(tx, actor, id, spouseId, marriage, beforeMarriages);
        married.add(key);
      });
    }

    // Consent and membership last, because they depend on a person's place in the tree.
    const family = await this.family.snapshot(tx);
    for (const { row, report } of rows.values()) {
      const id = created.get(row.ref);
      if (!id) continue;
      if (!row.isFounder && !row.father && !row.mother && !row.spouse && !row.parentUnknownNote) {
        report.errors.push('Give a father, mother or spouse, mark as founder, or fill in parent_unknown_note');
        continue;
      }
      if (row.consentDate) {
        await attempt(report, async () => {
          const consent = { method: 'SIGNED_FORM' as const, givenOn: row.consentDate!, givenById: consentGiver(family, id) };
          await this.people.addConsentIn(tx, actor, id, consent, family);
        });
      } else if (!row.deceased) {
        report.warnings.push('No consent_date, so consent will be listed as missing');
      }
      if (row.member && report.errors.length === 0) {
        await attempt(report, () => this.memberships.registerIn(tx, actor, id, row.registeredOn ?? formatDate(today()), family));
      }
    }

    const flags = await tx.reviewFlag.findMany({
      where: { personId: { in: [...created.values()] }, resolvedAt: null },
    });
    const refs = new Map([...created].map(([ref, id]) => [id, ref]));
    for (const flag of flags) rows.get(refs.get(flag.personId)!)?.report.warnings.push(flag.detail);
  }

  private findLikelyDuplicates(entries: { row: ParsedRow; report: RowReport }[], existing: FamilySnapshot) {
    const known = existing.people.map((person) => ({
      name: person.fullName,
      year: person.birthDate?.getUTCFullYear() ?? null,
      label: `${person.fullName} (${person.refNo})`,
    }));
    for (const { row, report } of entries) {
      const year = Number(row.birthDate.slice(0, 4));
      const match = known.find((other) => {
        const { share, matched } = nameOverlap(row.fullName, other.name);
        return share === 1 && matched >= 2 && other.year !== null && Math.abs(other.year - year) <= 2;
      });
      if (match) report.warnings.push(`This may be the same person as ${match.label}`);
      known.push({ name: row.fullName, year, label: `${row.fullName} in row ${row.rowNo}` });
    }
  }
}

/** For a child, the first living parent or guardian on record. */
function consentGiver(family: FamilySnapshot, id: string): string | null {
  if (!family.isMinor(family.get(id))) return null;
  const parent = family.parentsOf(id).find((link) => link.kind !== 'STEP' && !family.get(link.parentId).isDeceased);
  return parent?.parentId ?? null;
}

function toRegistration(row: ParsedRow, find: (ref: string) => string | undefined): RegisterPersonDto {
  return {
    fullName: row.fullName,
    otherNames: row.otherNames,
    gender: row.gender,
    birthDate: row.birthDate,
    birthPrecision: row.birthPrecision,
    phone: row.phone,
    email: row.email,
    idNumber: row.idNumber,
    residence: row.residence,
    occupation: row.occupation,
    isFounder: row.isFounder,
    parentUnknownNote: row.parentUnknownNote,
    parents: [row.father, row.mother]
      .filter((ref) => ref !== null)
      .map((ref) => ({ personId: find(ref)!, kind: 'BIOLOGICAL' })),
    death: row.deceased ? { deathDate: row.deathDate, burialPlace: row.burialPlace } : null,
    registerAsMember: false,
    duplicatesChecked: true,
  };
}
