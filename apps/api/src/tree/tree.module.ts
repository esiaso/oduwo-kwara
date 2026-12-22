import type { RelationshipResult, TreeData } from '@family/shared';
import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import type { Actor } from '../common/actor.js';
import { CurrentActor } from '../common/decorators.js';
import { FamilyService } from '../family/family.service.js';

export class RelationshipQuery {
  @IsUUID(undefined, { message: 'Choose the first person' }) a: string;
  @IsUUID(undefined, { message: 'Choose the second person' }) b: string;
}

@ApiTags('tree')
@Controller('tree')
export class TreeController {
  constructor(private readonly family: FamilyService) {}

  @Get()
  async tree(@CurrentActor() actor: Actor): Promise<TreeData> {
    const family = await this.family.snapshot();
    // An archived person stays only where they hold the tree together.
    const visible = new Set(
      family.people
        .filter((person) => !person.archivedAt || family.childrenOf(person.id).length > 0)
        .map((person) => person.id),
    );
    const branchIds = new Set(family.people.flatMap((person) => family.position(person.id).branchIds.slice(0, 1)));
    return {
      people: [...visible].map((id) => ({ ...family.brief(actor, id), branchIds: family.position(id).branchIds })),
      parentLinks: family.links
        .filter((link) => visible.has(link.parentId) && visible.has(link.childId))
        .map(({ parentId, childId, kind }) => ({ parentId, childId, kind })),
      marriages: family.marriages
        .filter((marriage) => visible.has(marriage.partnerAId) && visible.has(marriage.partnerBId))
        .map(({ id, partnerAId, partnerBId, status }) => ({ id, a: partnerAId, b: partnerBId, status })),
      branches: family.people
        .filter((person) => branchIds.has(person.id))
        .map((person) => ({ id: person.id, name: person.fullName })),
      selfId: actor.personId,
    };
  }

  @Get('relationship')
  async relationship(@CurrentActor() actor: Actor, @Query() query: RelationshipQuery): Promise<RelationshipResult> {
    const family = await this.family.snapshot();
    const a = family.brief(actor, query.a);
    const b = family.brief(actor, query.b);
    const { sentence, path } = family.kinship.relate(a.id, b.id);
    return { a, b, sentence, path: path.map(({ id, step }) => ({ person: family.brief(actor, id), step })) };
  }
}

@Module({ controllers: [TreeController] })
export class TreeModule {}
