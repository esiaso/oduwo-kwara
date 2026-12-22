import type { ParentKind } from '@family/shared';
import { describe, expect, it } from 'vitest';
import { placeEveryone } from '../src/family/placement.js';

function place(people: string[], founders: string[], links: [string, string, ParentKind?][], marriages: [string, string][] = []) {
  return placeEveryone(
    people.map((id) => ({ id, isFounder: founders.includes(id) })),
    links.map(([parentId, childId, kind = 'BIOLOGICAL']) => ({ parentId, childId, kind })),
    marriages.map(([partnerAId, partnerBId]) => ({ partnerAId, partnerBId })),
  );
}

describe('placing people in the tree', () => {
  it('counts generations from the founder and starts a branch at each of their children', () => {
    const at = place(['f', 'a', 'b', 'a1', 'a2'], ['f'], [['f', 'a'], ['f', 'b'], ['a', 'a1'], ['a1', 'a2']]);
    expect(at.get('f')).toEqual({ placement: 'FOUNDER', generation: 1, branchIds: [] });
    expect(at.get('a')).toEqual({ placement: 'DESCENDANT', generation: 2, branchIds: ['a'] });
    expect(at.get('a2')).toEqual({ placement: 'DESCENDANT', generation: 4, branchIds: ['a'] });
    expect(at.get('b')!.branchIds).toEqual(['b']);
  });

  it('treats descent through a daughter exactly like descent through a son', () => {
    const at = place(
      ['f', 'son', 'daughter', 'wife', 'husband', 'x', 'y'],
      ['f'],
      [['f', 'son'], ['f', 'daughter'], ['son', 'x'], ['wife', 'x'], ['daughter', 'y'], ['husband', 'y']],
      [['son', 'wife'], ['daughter', 'husband']],
    );
    expect(at.get('x')).toEqual({ placement: 'DESCENDANT', generation: 3, branchIds: ['son'] });
    expect(at.get('y')).toEqual({ placement: 'DESCENDANT', generation: 3, branchIds: ['daughter'] });
    expect(at.get('husband')).toEqual({ placement: 'SPOUSE', generation: 2, branchIds: ['daughter'] });
  });

  it('uses the parent closest to the founders when relatives marry, and keeps both branches', () => {
    const at = place(
      ['f', 'a', 'b', 'a1', 'b1', 'b2', 'child'],
      ['f'],
      [['f', 'a'], ['f', 'b'], ['a', 'a1'], ['b', 'b1'], ['b1', 'b2'], ['a1', 'child'], ['b2', 'child']],
      [['a1', 'b2']],
    );
    expect(at.get('child')).toEqual({ placement: 'DESCENDANT', generation: 4, branchIds: ['a', 'b'] });
  });

  it('counts adopted children as descendants, but not step-children and wards', () => {
    const at = place(
      ['f', 'a', 'wife', 'adopted', 'step', 'ward'],
      ['f'],
      [['f', 'a'], ['a', 'adopted', 'ADOPTIVE'], ['wife', 'step'], ['a', 'step', 'STEP'], ['a', 'ward', 'GUARDIAN']],
      [['a', 'wife']],
    );
    expect(at.get('adopted')!.placement).toBe('DESCENDANT');
    expect(at.get('step')).toEqual({ placement: 'STEP', generation: 3, branchIds: ['a'] });
    expect(at.get('ward')).toEqual({ placement: 'WARD', generation: 3, branchIds: ['a'] });
  });

  it('allows a sixth generation and leaves unlinked people unplaced', () => {
    const at = place(['1', '2', '3', '4', '5', '6', 'alone'], ['1'], [['1', '2'], ['2', '3'], ['3', '4'], ['4', '5'], ['5', '6']]);
    expect(at.get('6')!.generation).toBe(6);
    expect(at.get('alone')).toEqual({ placement: 'UNCONNECTED', generation: null, branchIds: [] });
  });
});
