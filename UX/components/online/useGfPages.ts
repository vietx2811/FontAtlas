import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { GfFamilyDto, GfSearchDto } from '../../api/onlineTypes';
import { CmdError } from '../../api';

export const PAGE = 120;
export type GfBase = Omit<GfSearchDto, 'offset' | 'limit'>;

/** Nạp danh mục Google Fonts theo trang khi cuộn; đổi bộ lọc hoặc `rev` thì bỏ cache và nạp lại. */
export function useGfPages(api: Api, base: GfBase, rev: number) {
  const key = JSON.stringify(base) + `#${rev}`;
  const cache = useRef<{ key: string; pages: Map<number, GfFamilyDto[]>; inflight: Set<number> }>({ key, pages: new Map(), inflight: new Set() });
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, bump] = useState(0);
  const [attempt, setAttempt] = useState(0);

  if (cache.current.key !== key) cache.current = { key, pages: new Map(), inflight: new Set() };

  const load = useCallback((page: number) => {
    const c = cache.current;
    if (c.pages.has(page) || c.inflight.has(page)) return;
    c.inflight.add(page);
    api.gfCatalogSearch({ ...base, offset: page * PAGE, limit: PAGE }).then(r => {
      if (cache.current !== c) return;
      c.pages.set(page, r.items); c.inflight.delete(page);
      setTotal(r.total); setError(null); bump(n => n + 1);
    }, e => {
      if (cache.current !== c) return;
      c.inflight.delete(page);
      setError(e instanceof CmdError ? e.code : 'internal');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);

  useEffect(() => { setTotal(null); setError(null); load(0); }, [key, attempt, load]);

  return {
    total, error,
    retry: () => { cache.current.inflight.clear(); setAttempt(a => a + 1); },
    row: (i: number): GfFamilyDto | undefined => cache.current.pages.get(Math.floor(i / PAGE))?.[i % PAGE],
    need: (first: number, last: number) => { for (let p = Math.floor(first / PAGE); p <= Math.floor(last / PAGE); p++) load(p); },
  };
}
