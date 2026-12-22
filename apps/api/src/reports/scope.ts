import type { FamilySnapshot } from '../family/family.service.js';
import type { ReportQuery } from './reports.dto.js';

/** Whether someone belongs to the branch and generation that were asked for. */
export function inScope(family: FamilySnapshot, personId: string, query: Pick<ReportQuery, 'branch' | 'generation'>): boolean {
  const { branchIds, generation } = family.position(personId);
  return (!query.branch || branchIds.includes(query.branch)) && (!query.generation || generation === query.generation);
}
