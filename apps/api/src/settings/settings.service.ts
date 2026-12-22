import {
  SETTING_DEFINITIONS,
  type SettingDefinition,
  type SettingKey,
  type SettingValue,
  type SettingValues,
  type SettingView,
} from '@family/shared';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { Actor } from '../common/actor.js';
import { formatDate, isRealDate, parseDate, today } from '../common/dates.js';
import { PrismaService, type Tx } from '../common/prisma.service.js';
import type { UpdateSettingDto } from './settings.dto.js';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Every setting as it stood on a date. */
  async values(on: Date = today(), db: Tx = this.prisma): Promise<SettingValues> {
    const rows = await db.policySetting.findMany({
      where: { effectiveFrom: { lte: on } },
      orderBy: { effectiveFrom: 'asc' },
    });
    const values = Object.fromEntries(SETTING_DEFINITIONS.map((d) => [d.key, d.default])) as SettingValues;
    for (const row of rows) values[row.key as SettingKey] = row.value as SettingValue;
    return values;
  }

  async list(): Promise<SettingView[]> {
    const rows = await this.prisma.policySetting.findMany({ orderBy: { effectiveFrom: 'asc' } });
    const now = today();
    return SETTING_DEFINITIONS.map((definition) => {
      const own = rows.filter((row) => row.key === definition.key);
      const current = own.filter((row) => row.effectiveFrom <= now).at(-1);
      return {
        definition,
        value: (current?.value as SettingValue | undefined) ?? definition.default,
        effectiveFrom: current ? formatDate(current.effectiveFrom) : null,
        upcoming: own
          .filter((row) => row.effectiveFrom > now)
          .map((row) => ({ value: row.value as SettingValue, effectiveFrom: formatDate(row.effectiveFrom) })),
      };
    });
  }

  async update(actor: Actor, key: string, dto: UpdateSettingDto): Promise<void> {
    const definition: SettingDefinition | undefined = SETTING_DEFINITIONS.find((d) => d.key === key);
    if (!definition) throw new BadRequestException('There is no such setting');
    const value = checkValue(definition, dto.value);
    const effectiveFrom = dto.effectiveFrom ? parseDate(dto.effectiveFrom) : today();
    if (effectiveFrom < today()) {
      throw new BadRequestException('A setting cannot be changed for a date in the past');
    }
    await this.prisma.$transaction(async (tx) => {
      if (key === 'finance.yearStart') {
        if (effectiveFrom > today()) throw new BadRequestException('This change has to start today');
        if ((await tx.contributionRule.count()) > 0) {
          throw new ConflictException('The financial year cannot change once contributions have been opened for a year');
        }
      }
      const before = (await this.values(effectiveFrom, tx))[key as SettingKey];
      await tx.policySetting.upsert({
        where: { key_effectiveFrom: { key, effectiveFrom } },
        create: { key, effectiveFrom, value, setById: actor.userId },
        update: { value, setById: actor.userId },
      });
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'setting',
        entityId: key,
        summary: `Changed "${definition.label}" from ${formatDate(effectiveFrom)}`,
        old: { value: before },
        new: { value, effectiveFrom: formatDate(effectiveFrom) },
      });
    });
  }
}

function checkValue(definition: SettingDefinition, value: unknown): SettingValue {
  const fail = (reason: string) => new BadRequestException(`${definition.label}: ${reason}`);
  switch (definition.type) {
    case 'text': {
      if (typeof value !== 'string' || !value.trim() || value.length > 100) {
        throw fail('enter up to 100 characters');
      }
      if (definition.key === 'membership.numberPrefix' && !/^[A-Za-z]{1,6}$/.test(value.trim())) {
        throw fail('use 1 to 6 letters');
      }
      return value.trim();
    }
    case 'integer':
    case 'money': {
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw fail('enter a number');
      if (definition.min !== undefined && value < definition.min) throw fail(`enter ${definition.min} or more`);
      if (definition.max !== undefined && value > definition.max) throw fail(`enter ${definition.max} or less`);
      return value;
    }
    case 'date-in-year':
      if (typeof value !== 'string' || !isRealDate(`2001-${value}`)) throw fail('enter a day and month');
      return value;
    case 'choice':
      if (!definition.choices?.some((choice) => choice.value === value)) throw fail('choose one of the options');
      return value as string;
  }
}
