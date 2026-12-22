import type { MarriageStatus, ParentKind } from '@family/shared';
import { describe, expect, it } from 'vitest';
import { KinshipFinder } from '../src/family/kinship.js';

const people = new Map(
  (
    [
      ['gran', 'F'], ['gramp', 'M'], ['wife2', 'F'],
      ['dad', 'M'], ['mum', 'F'], ['aunt', 'F'], ['uncle', 'M'], ['halfUncle', 'M'],
      ['me', 'M'], ['sis', 'F'], ['cousin', 'F'], ['cousinKid', 'M'], ['myWife', 'F'], ['step', 'M'],
      ['stranger', 'F'],
    ] as const
  ).map(([id, gender]) => [id, { id, fullName: id, gender: gender === 'M' ? ('MALE' as const) : ('FEMALE' as const) }]),
);
const link = (parentId: string, childId: string, kind: ParentKind = 'BIOLOGICAL') => ({ parentId, childId, kind });
const wed = (partnerAId: string, partnerBId: string, status: MarriageStatus = 'MARRIED') => ({ partnerAId, partnerBId, status });

const finder = new KinshipFinder(
  people,
  [
    ...['dad', 'aunt'].flatMap((id) => [link('gramp', id), link('gran', id)]),
    link('gramp', 'halfUncle'), link('wife2', 'halfUncle'),
    link('dad', 'me'), link('mum', 'me'), link('dad', 'sis'), link('mum', 'sis'),
    link('aunt', 'cousin'), link('uncle', 'cousin'), link('cousin', 'cousinKid'),
    link('myWife', 'step'), link('me', 'step', 'STEP'),
  ],
  [wed('gramp', 'gran'), wed('gramp', 'wife2'), wed('dad', 'mum'), wed('aunt', 'uncle', 'DIVORCED'), wed('me', 'myWife')],
);

describe('how two people are related', () => {
  it.each([
    ['dad', 'me', "dad is me's father."],
    ['me', 'gran', "me is gran's grandson."],
    ['gran', 'cousinKid', "gran is cousinKid's great-grandmother."],
    ['sis', 'me', "sis is me's sister."],
    ['halfUncle', 'dad', "halfUncle is dad's half-brother."],
    ['aunt', 'me', "aunt is me's aunt."],
    ['me', 'aunt', "me is aunt's nephew."],
    ['cousin', 'me', "cousin is me's first cousin."],
    ['cousinKid', 'me', "cousinKid is me's first cousin once removed."],
    ['myWife', 'me', "myWife is me's wife."],
    ['uncle', 'aunt', "uncle is aunt's former husband."],
    ['me', 'step', "me is step's stepfather."],
    ['step', 'me', "step is me's stepson."],
    ['myWife', 'sis', "myWife is married to sis's brother, me."],
    ['sis', 'myWife', "sis is the sister of myWife's husband, me."],
  ])('%s and %s', (a, b, sentence) => {
    expect(finder.relate(a, b).sentence).toBe(sentence);
  });

  it('gives the chain of people between them', () => {
    expect(finder.relate('me', 'cousin').path.map((step) => step.step)).toHaveLength(5);
  });

  it('says nothing when no link is recorded', () => {
    expect(finder.relate('me', 'stranger')).toEqual({ sentence: null, path: [] });
  });
});
