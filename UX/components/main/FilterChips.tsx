import { useEffect } from 'react';
import { anatomyCodeLabel } from '../filter/anatomyTraits';
import type { Api, SourceDto } from '../../api';
import type { LibraryFilters } from '../../store/ui';
import { useSourcesStore } from '../../store/sources';
import { useScanStore } from '../../store/scan';
import { t } from '../../i18n';
import { classLabel, subclassLabel } from './classLabels';
import { LICENSE_OPTIONS, VI_OPTIONS, forcedFacets } from './filterOptions';
import { langName } from '../filter/langNames';
import { weightName, widthName } from '../filter/classNames';
import { otName } from '../filter/otFeatures';
import { BACKSLANT, styleRangeLabel } from '../filter/presets';
import { traitLabel } from './classLabels';
import { termName } from '../ui/terms';
import { AXIS_META, numberText, plainAxisValue, unitText } from '../detail/tabs/measurements';
import { PLAIN_AXIS_NAMES } from '../ui/termNames';
import { gfTagId } from '../../features/gf-tags/gfTags';
import { dimName } from '../../features/personality/personality';
import { useMakersStore } from '../../store/makers';
import { MAKER_LABEL } from '../filter/filterTypes';

export type Chip = { id: string; label: string; remove(f: LibraryFilters): LibraryFilters };

/** Bộ lọc đang bật → danh sách chip (thứ tự cố định); mỗi chip tự biết cách gỡ chính nó. */
export function filterChips(f: LibraryFilters, sources: SourceDto[] = [], view = 'all', tags: ReadonlyArray<{ id: number; name: string }> = []): Chip[] {
  const forced = forcedFacets(view);
  const out: Chip[] = [];
  const drop = (k: keyof LibraryFilters) => (x: LibraryFilters) => { const { [k]: _, ...rest } = x; return rest; };
  if (f.vi) out.push({ id: 'vi', label: VI_OPTIONS.find(o => o[0] === f.vi) ? t(VI_OPTIONS.find(o => o[0] === f.vi)![1]) : f.vi, remove: drop('vi') });
  for (const l of f.license ?? []) out.push({ id: `license:${l}`, label: LICENSE_OPTIONS.find(o => o[0] === l) ? t(LICENSE_OPTIONS.find(o => o[0] === l)![1]) : l, remove: x => { const next = (x.license ?? []).filter(v => v !== l); const { license: _, ...rest } = x; return next.length ? { ...rest, license: next } : rest; } });
  if (f.variable != null) out.push({ id: 'variable', label: t('filter.variable'), remove: drop('variable') });
  if (f.italic != null) out.push({ id: 'italic', label: t(f.italic ? 'filter.italic' : 'filter.upright'), remove: drop('italic') });
  if (f.favoritesOnly && !forced.favorites) out.push({ id: 'favorites', label: t('filter.favorites'), remove: drop('favoritesOnly') });
  for (const id of forced.source ? [] : f.sourceIds ?? []) out.push({ id: `source:${id}`, label: sources.find(s => s.id === id)?.name ?? t('main.sourceN', { id }), remove: x => { const next = (x.sourceIds ?? []).filter(v => v !== id); const { sourceIds: _, ...rest } = x; return next.length ? { ...rest, sourceIds: next } : rest; } });
  // Trang Trùng lặp không lọc theo thẻ: không hiện chip/đếm bộ lọc không có tác dụng.
  for (const id of view === 'dups' ? [] : f.tagIds ?? []) out.push({ id: `tag:${id}`, label: t('filter.tag', { name: tags.find(x => x.id === id)?.name ?? '…' }), remove: x => { const next = (x.tagIds ?? []).filter(v => v !== id); const { tagIds: _, ...rest } = x; return next.length ? { ...rest, tagIds: next } : rest; } });
  // Ô "Unknown" chọn cả uncertain lẫn unclassified: gộp thành một chip.
  const unknown = !!f.classes?.includes('uncertain') && !!f.classes.includes('unclassified');
  for (const c of (f.classes ?? []).filter(c => !unknown || c !== 'unclassified')) out.push({ id: `class:${c}`, label: unknown && c === 'uncertain' ? t('fgrp.unknown') : classLabel(c), remove: x => { const next = (x.classes ?? []).filter(v => v !== c && !(unknown && c === 'uncertain' && v === 'unclassified')); const { classes: _, ...rest } = x; return next.length ? { ...rest, classes: next } : rest; } });
  // Cờ hybrid không có tác dụng khi chưa chọn class/subclass: không hiện chip, không tính vào phễu.
  if (f.includeSecondary && (f.classes?.length || f.subclasses?.length)) out.push({ id: 'class:+hybrid', label: t('filter.hybrid'), remove: drop('includeSecondary') });
  if (f.confidentOnly) out.push({ id: 'class:+confident', label: t('filter.confident'), remove: x => { const { confidentOnly: _a, certainOnly: _b, ...rest } = x; return rest; } });
  for (const c of f.subclasses ?? []) out.push({ id: `subclass:${c}`, label: subclassLabel(c), remove: x => { const next = (x.subclasses ?? []).filter(v => v !== c); const { subclasses: _, ...rest } = x; return next.length ? { ...rest, subclasses: next } : rest; } });
  if (f.weightClass) out.push({ id: 'weightClass', label: `Weight ${f.weightClass[0] === f.weightClass[1] ? weightName(f.weightClass[0]) : `${weightName(f.weightClass[0])}–${weightName(f.weightClass[1])}`}`, remove: x => { const { weightClass: _w, varAxisMatch: vm, ...rest } = x; return vm && x.widthClass ? { ...rest, varAxisMatch: vm } : rest; } });
  if (f.widthClass) out.push({ id: 'widthClass', label: `Width ${f.widthClass[0] === f.widthClass[1] ? widthName(f.widthClass[0]) : `${widthName(f.widthClass[0])}–${widthName(f.widthClass[1])}`}`, remove: x => { const { widthClass: _w, varAxisMatch: vm, ...rest } = x; return vm && x.weightClass ? { ...rest, varAxisMatch: vm } : rest; } });
  for (const l of f.langs ?? []) out.push({ id: `lang:${l.code}`, label: `${langName(l)} · ${t(l.level === 'full' ? 'lang.full' : 'lang.near')}`, remove: x => { const next = (x.langs ?? []).filter(v => v.code !== l.code); const { langs: _l, langMode: _m, ...rest } = x; return next.length ? { ...rest, langs: next, ...(x.langMode ? { langMode: x.langMode } : {}) } : rest; } });
  for (const a of f.anatomy ?? []) for (const code of a.codes) {
    out.push({ id: `anatomy:${a.traitId}:${code}`, label: `${termName(a.traitId)} · ${anatomyCodeLabel(a.traitId, code)}`, remove: x => {
      const left = (x.anatomy ?? []).map(v => (v.traitId === a.traitId ? { ...v, codes: v.codes.filter(c => c !== code) } : v)).filter(v => v.codes.length > 0);
      const { anatomy: _, ...rest } = x; return left.length ? { ...rest, anatomy: left } : rest;
    } });
  }
  for (const r of f.rawAxisRanges ?? []) {
    if (r.axis === 'slant_deg' && r.range[0] === BACKSLANT[0] && r.range[1] === BACKSLANT[1]) { out.push({ id: 'axis:slant_deg', label: t('filter.backslant'), remove: x => { const next = (x.rawAxisRanges ?? []).filter(a => a.axis !== r.axis); const { rawAxisRanges: _, ...rest } = x; return next.length ? { ...rest, rawAxisRanges: next } : rest; } }); continue; }
    const unit = r.axis === 'aperture_deg' ? 'deg' : null;
    const plain = plainAxisValue(r.axis);
    const range = plain ? `${plain(r.range[0])}–${plain(r.range[1])}` : `${numberText(r.range[0], unit)}–${numberText(r.range[1], unit)}${unit ? unitText(unit) : ''}`;
    out.push({ id: `axis:${r.axis}`, label: `${PLAIN_AXIS_NAMES[r.axis] ?? AXIS_META[r.axis]?.label ?? r.axis} ${range}`, remove: x => { const next = (x.rawAxisRanges ?? []).filter(a => a.axis !== r.axis); const { rawAxisRanges: _, ...rest } = x; return next.length ? { ...rest, rawAxisRanges: next } : rest; } });
  }
  for (const v of f.traits ?? []) out.push({ id: `trait:${v}`, label: v === 'monoline' ? `Contrast ${t('filter.monoline')}` : v === 'high_contrast' ? `Contrast ${t('filter.highContrast')}` : traitLabel(v), remove: x => { const next = (x.traits ?? []).filter(a => a !== v); const { traits: _, ...rest } = x; return next.length ? { ...rest, traits: next } : rest; } });
  for (const v of f.otFeatures ?? []) out.push({ id: `ot:${v}`, label: otName(v), remove: x => { const next = (x.otFeatures ?? []).filter(a => a !== v); const { otFeatures: _, otMode: m, ...rest } = x; return next.length ? { ...rest, otFeatures: next, ...(m && next.length > 1 ? { otMode: m } : {}) } : rest; } });
  if (f.color != null) out.push({ id: 'color', label: t('filter.color'), remove: drop('color') });
  for (const v of f.formats ?? []) out.push({ id: `format:${v}`, label: v.toUpperCase(), remove: x => { const next = (x.formats ?? []).filter(a => a !== v); const { formats: _, ...rest } = x; return next.length ? { ...rest, formats: next } : rest; } });
  if (f.styleCount) out.push({ id: 'styleCount', label: t('filter.styles', { range: styleRangeLabel(f.styleCount) }), remove: drop('styleCount') });
  for (const path of f.gfTags ?? []) out.push({ id: `gftag:${path}`, label: t('gft.chip', { name: gfTagId(path)?.label ?? path }), remove: x => { const next = (x.gfTags ?? []).filter(a => a !== path); const { gfTags: _, ...rest } = x; return next.length ? { ...rest, gfTags: next } : rest; } });
  for (const dim of f.personality ?? []) out.push({ id: `personality:${dim}`, label: t('per.chip', { name: dimName(dim) }), remove: x => { const next = (x.personality ?? []).filter(a => a !== dim); const { personality: _, ...rest } = x; return next.length ? { ...rest, personality: next } : rest; } });
  for (const [kind, field] of [['foundry', 'foundries'], ['designer', 'designers']] as const) {
    for (const key of f[field] ?? []) out.push({ id: `${kind}:${key}`, label: t('maker.chip', { kind: MAKER_LABEL[kind], name: key ? useMakersStore.getState().names[`${kind}:${key}`] ?? key : t('maker.unknown') }), remove: x => { const next = (x[field] ?? []).filter(a => a !== key); const { [field]: _, ...rest } = x; return next.length ? { ...rest, [field]: next } : rest; } });
  }
  return out;
}

export function useSources(api: Api): SourceDto[] {
  const sources = useSourcesStore(x => x.sources);
  const version = useScanStore(x => x.version);
  useEffect(() => { void useSourcesStore.getState().load(api, `${version}`); }, [api, version]);
  return sources;
}
