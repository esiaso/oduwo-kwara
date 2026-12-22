'use client';

import type { TreeNode } from '@family/shared';
import { useState } from 'react';
import { PersonRow } from '@/components/person';
import { t } from '@/lib/text';
import type { FamilyForest } from './layout';

type Unit = FamilyForest['roots'][number];

/** The tree as a simple list that opens one family at a time, for small screens. */
export function TreeList({ forest, matches }: { forest: FamilyForest; matches: ((person: TreeNode) => boolean) | null }) {
  if (matches) {
    const found = [...forest.people.values()].filter(matches).sort((a, b) => a.fullName.localeCompare(b.fullName));
    return (
      <div className="px-4 pb-28 md:pb-6">
        <p className="py-3 text-soft">{found.length === 1 ? t('1 person') : t('{n} people', { n: found.length })}</p>
        <ul className="divide-y divide-line rounded-xl border border-line bg-card px-4">
          {found.map((person) => (
            <li key={person.id}>
              <PersonRow person={person} />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <ul className="space-y-3 px-3 pt-3 pb-28 md:pb-6">
      {forest.roots.map((root) => (
        <Family key={root.hostId} unit={root} forest={forest} startOpen />
      ))}
    </ul>
  );
}

function Family({ unit, forest, startOpen = false }: { unit: Unit; forest: FamilyForest; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const host = forest.people.get(unit.hostId)!;
  const count = unit.children.length;
  return (
    <li className="rounded-xl border border-line bg-card">
      <div className="px-3">
        <PersonRow person={host} />
        {unit.partners.map((partner) => (
          <div key={partner.id} className="ml-5 border-l-2 border-line pl-3">
            <PersonRow
              person={forest.people.get(partner.id)!}
              detail={partner.ended ? t('Was married to {name}', { name: host.fullName }) : t('Married to {name}', { name: host.fullName })}
            />
          </div>
        ))}
      </div>
      {count > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-12 w-full items-center gap-2 border-t border-line px-4 font-semibold text-brand"
          >
            <span aria-hidden>{open ? '−' : '+'}</span>
            {open ? t('Hide children') : count === 1 ? t('Show 1 child') : t('Show {n} children', { n: count })}
          </button>
          {open && (
            <ul className="space-y-2 border-t border-line bg-page p-2">
              {unit.children.map((child) => (
                <Family key={child.unit.hostId} unit={child.unit} forest={forest} />
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}
