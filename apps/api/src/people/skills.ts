import type { Tx } from '../common/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

/** Replaces a person's skills. "nursing" and "Nursing" are the same skill. */
export async function saveSkills(tx: Tx, personId: string, skills: string[]): Promise<void> {
  await tx.personSkill.deleteMany({ where: { personId } });
  const names = new Map(skills.map((name) => [name.trim().toLowerCase(), name.trim()]));
  names.delete('');
  for (const name of names.values()) {
    const existing = await tx.skill.findFirst({ where: { name: { equals: name, mode: Prisma.QueryMode.insensitive } } });
    const skill = existing ?? (await tx.skill.create({ data: { name } }));
    await tx.personSkill.create({ data: { personId, skillId: skill.id } });
  }
}
