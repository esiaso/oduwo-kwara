import type { ContactView } from '@family/shared';
import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../common/prisma.service.js';

/** An auditor only looks, so never looks after anyone. */
const CAN_BE_CONTACT = { disabledAt: null, passwordHash: { not: null }, roles: { none: { role: 'AUDITOR' as const } } };

@Injectable()
export class ContactsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<ContactView[]> {
    const users = await this.prisma.user.findMany({ where: CAN_BE_CONTACT, orderBy: { displayName: 'asc' } });
    return users.map(contactView);
  }

  /** Someone who can sign in to see what they are asked to do, and who is not the member concerned. */
  async require(tx: Tx, userId: string, personId: string): Promise<void> {
    const user = await tx.user.findFirst({ where: { id: userId, ...CAN_BE_CONTACT } });
    if (!user) throw new ConflictException('Choose someone who has a working login');
    if (user.personId === personId) throw new ConflictException('Choose someone other than the member who needs help');
  }
}

export function contactView(user: { id: string; displayName: string }): ContactView {
  return { id: user.id, name: user.displayName };
}
