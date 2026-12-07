import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Api, FilterFacetsDto } from '../../api';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { useScanStore } from '../../store/scan';
import { HISTOGRAM_DEBOUNCE_MS } from './useAxisHistograms';

/** Số đếm OpenType / color / format theo bộ lọc hiện tại; null khi chưa về hoặc backend lỗi. */
export function useFilterFacets(api: Api): FilterFacetsDto | null {
  const ui = useUiStore(useShallow(s => ({ view: s.view, query: s.query, viOnly: s.viOnly, filters: s.filters })));
  const query = useMemo(() => toMetadataQuery(ui), [ui.view, ui.query, ui.viOnly, ui.filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useScanStore(s => s.version);
  const [facets, setFacets] = useState<FilterFacetsDto | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { api.filterFacets(query).then(f => { if (alive) setFacets(f); }, () => { if (alive) setFacets(null); }); }, HISTOGRAM_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, query, version]);
  return facets;
}
