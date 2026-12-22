import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { type Prisma, PrismaClient } from '../generated/prisma/client.js';
import { ENV, type Env } from './env.js';

/** A client inside a transaction. Services that change data take one of these. */
export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({
      adapter: new PrismaPg({ connectionString: env.databaseUrl }),
      transactionOptions: { timeout: 60_000, maxWait: 10_000 },
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

export type CounterName =
  | 'person_ref'
  | 'member_no'
  | 'receipt_no'
  | 'expense_no'
  | 'transfer_no'
  | 'reversal_no'
  | 'bursary_no'
  | 'disbursement_no'
  | 'case_no';

/** The next number in a series. Two people asking at once wait for each other. */
export async function nextNumber(tx: Tx, name: CounterName): Promise<number> {
  const { value } = await tx.counter.update({ where: { name }, data: { value: { increment: 1 } } });
  return value;
}
