// Thanh lọc 4 nhóm của Google Fonts: cùng nút, popover và chip như thanh lọc Library, nội dung lấy từ danh mục (facet).
import { useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { FamilyAvailabilityDto, FamilyFacetsDto, FamilyQueryDto } from '../../bindings';
import { formatNumber, t, type I18nKey } from '../../i18n';
import { NO_GF_FILTERS, useGfFilters, type GfFilters } from '../../store/gfFilters';
import { FilterPopover } from '../filter/FilterPopover';
import { GROUPS, type GroupId } from '../filter/filterTypes';
import { termName, TermTip } from '../ui/terms';
import { Tooltip } from '../ui/Tooltip';
import { catTerm, GF_CATEGORIES } from './gfText';
import '../filter/filterGroups.css';
import '../filter/filterBar.css';

const AXES = ['wght', 'wdth', 'opsz', 'ital', 'slnt'];
const AVAILABILITY: FamilyAvailabilityDto[] = ['notDownloaded', 'downloaded', 'active'];
const LICENSES = ['OFL', 'Apache', 'UFL'];
const SUBSETS_SHOWN = 24;
const LABEL: Record<GroupId, 'fgrp.category' | 'fgrp.properties' | 'fgrp.language' | 'fgrp.more'> = { category: 'fgrp.category', properties: 'fgrp.properties', language: 'fgrp.language', more: 'fgrp.more' };
const KEYS: Record<GroupId, Array<keyof GfFilters>> = { category: ['categories'], properties: ['axes'], language: ['vietnamese', 'subsets'], more: ['availability', 'updatesOnly', 'license', 'favoritesOnly'] };
const sizeOf = (v: GfFilters[keyof GfFilters]) => (Array.isArray(v) ? v.length : v ? 1 : 0);

export function GfFilterGroups({ api, query, rev }: { api: Api; query: Partial<FamilyQueryDto>; rev: number }): React.JSX.Element {
  const filters = useGfFilters(s => s.filters);
  const toggle = useGfFilters(s => s.toggle);
  const patch = useGfFilters(s => s.patch);
  const [open, setOpen] = useState<GroupId | null>(null);
  const [facets, setFacets] = useState<FamilyFacetsDto | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api.familyFacets(query).then(f => { if (alive) setFacets(f); }, () => { if (alive) setFacets(null); });
    return () => { alive = false; };
  }, [api, query, rev, open]);

  const values = (id: string) => facets?.facets.find(f => f.id === id)?.values ?? [];
  const count = (id: string, v: string) => values(id).find(x => x.value === v)?.count ?? 0;
  // Hàm trả thẳng <button> (không phải component con) để Tooltip gắn được sự kiện và nút không bị dựng lại mỗi lần vẽ.
  const opt = (p: { id: string; on: boolean; n?: number; onClick(): void; children: React.ReactNode }) => (
    <button key={p.id} type="button" className="fa-fg-opt" aria-pressed={p.on} data-testid={p.id} onClick={p.onClick}>
      {p.children}{facets && p.n !== undefined && <span className="fa-count">{formatNumber(p.n)}</span>}
    </button>
  );
  const n = (g: GroupId) => KEYS[g].reduce((sum, k) => sum + sizeOf(filters[k]), 0);
  const reset = (g: GroupId) => patch(Object.fromEntries(KEYS[g].map(k => [k, NO_GF_FILTERS[k]])));
  const close = (focus: boolean) => { if (focus && open) bar.current?.querySelector<HTMLElement>(`[data-group="${open}"]`)?.focus(); setOpen(null); };
  const subsets = values('subset').map(v => v.value).filter(v => v !== 'vietnamese' && v !== 'menu').slice(0, SUBSETS_SHOWN);

  const panel = (g: GroupId) => {
    if (g === 'category') {
      return <div className="fa-fg-chips">{GF_CATEGORIES.map(c => opt({ id: `gf-cat-${c}`, on: filters.categories.includes(c), n: count('category', c), onClick: () => toggle('categories', c), children: <><TermTip term={catTerm(c)}><span>{termName(catTerm(c))}</span></TermTip></> }))}</div>;
    }
    if (g === 'properties') {
      return (
        <>
          <Tooltip label={t('on.axes.tip')}><span className="fa-gf-lbl" tabIndex={0}>{t('on.axes')}</span></Tooltip>
          <div className="fa-fg-chips">{AXES.map(a => <Tooltip key={a} label={t(`on.axis.${a}` as I18nKey)}>{opt({ id: `gf-axis-${a}`, on: filters.axes.includes(a), n: count('axis', a), onClick: () => toggle('axes', a), children: a })}</Tooltip>)}</div>
          <p className="fa-gf-dim" data-testid="gf-measure-note">{t('on.measure.note')}</p>
        </>
      );
    }
    if (g === 'language') {
      return (
        <div className="fa-fg-chips">
          <Tooltip label={t('on.vi.tip')}>{opt({ id: 'gf-vi-filter', on: filters.vietnamese, n: count('vi', 'full'), onClick: () => patch({ vietnamese: !filters.vietnamese }), children: t('on.vi') })}</Tooltip>
          {subsets.map(s => opt({ id: `gf-subset-${s}`, on: filters.subsets.includes(s), n: count('subset', s), onClick: () => toggle('subsets', s), children: s }))}
        </div>
      );
    }
    return (
      <>
        <span className="fa-gf-lbl">{t('on.state')}</span>
        <div className="fa-fg-chips">
          {AVAILABILITY.map(a => <Tooltip key={a} label={t(`on.state.${a}.tip` as I18nKey)}>{opt({ id: `gf-state-${a}`, on: filters.availability.includes(a), n: count('availability', a), onClick: () => toggle('availability', a), children: t(`on.state.${a}` as I18nKey) })}</Tooltip>)}
          <Tooltip label={t('on.state.updateAvailable.tip')}>{opt({ id: 'gf-state-updateAvailable', on: filters.updatesOnly, onClick: () => patch({ updatesOnly: !filters.updatesOnly }), children: t('on.state.updateAvailable') })}</Tooltip>
        </div>
        <span className="fa-gf-lbl">{t('on.license')}</span>
        <div className="fa-fg-chips">{LICENSES.map(l => opt({ id: `gf-license-${l}`, on: filters.license.includes(l), n: count('license', l), onClick: () => toggle('license', l), children: l }))}</div>
        <div className="fa-fg-chips">{opt({ id: 'gf-fav-filter', on: filters.favoritesOnly, n: count('favorite', 'true'), onClick: () => patch({ favoritesOnly: !filters.favoritesOnly }), children: t('filter.favorites') })}</div>
      </>
    );
  };

  const any = GROUPS.some(g => n(g) > 0);
  return (
    <div ref={bar} className="fa-fgroups fa-gf-groups" role="group" aria-label={t('fgrp.bar')} data-testid="gf-filter-groups">
      {GROUPS.map(g => (
        <button key={g} type="button" className="fa-fg-btn" data-group={g} data-set={n(g) > 0} aria-haspopup="dialog" aria-expanded={open === g} onClick={() => setOpen(open === g ? null : g)}>
          <span>{t(LABEL[g])}</span>{n(g) > 0 && <span className="fa-fg-n">· {n(g)}</span>}<span className="fa-fg-caret" aria-hidden>▾</span>
        </button>
      ))}
      {any && <button type="button" className="fa-fb-clear fa-fg-clear" data-testid="gf-filter-clear" onClick={() => patch(NO_GF_FILTERS)}><span aria-hidden>✕ </span>{t('fgroup.clearAll')}</button>}
      {open && (
        <FilterPopover key={open} bar={bar} anchor={`[data-group="${open}"]`} inside=".fa-gf-groups" testId="group-popover" type={open} label={t(LABEL[open])} width={open === 'category' ? 336 : 420} onClose={close}>
          <div className="fa-fg-head"><h3>{t(LABEL[open])}</h3><button type="button" className="fa-fb-clear" data-testid="group-reset" disabled={!n(open)} onClick={() => reset(open)}>{t('fgrp.reset')}</button></div>
          {panel(open)}
        </FilterPopover>
      )}
    </div>
  );
}
