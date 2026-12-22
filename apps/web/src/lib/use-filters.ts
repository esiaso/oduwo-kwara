'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { query } from './api';

/** Keeps a list's filters in the address, so that going back returns to the same list. */
export function useFilters<K extends string>(path: string, keys: readonly K[]) {
  const router = useRouter();
  const params = useSearchParams();
  const values = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? ''])) as Record<K, string>;
  const saved = params.get('search') ?? '';
  const [search, setSearch] = useState(saved);

  /** Any change goes back to the first page, unless it is a change of page. */
  const change = (next: Partial<Record<K | 'page', string>>) =>
    router.replace(`${path}${query({ ...values, ...next })}`, { scroll: 'page' in next });

  useEffect(() => {
    if (search === saved) return;
    const timer = setTimeout(() => change({ search } as Partial<Record<K | 'page', string>>), 350);
    return () => clearTimeout(timer);
  });

  return { values, page: Number(params.get('page') || 1), change, search, setSearch };
}
