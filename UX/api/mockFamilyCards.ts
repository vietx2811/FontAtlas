/** Mock thẻ family: gom các face mock theo họ. */
import type { FaceQueryDto, FacetDto, FamilyActivationDto, FamilyCardDto, FamilyKeyDto, FamilyQueryDto } from '../bindings';
import type { GfFamilyDto } from './onlineTypes';
import { matchesGfTags, mockGfTags } from './mockGfTags';
import { GF_TAG_GROUPS } from '../features/gf-tags/gfTags';
import type { FaceRow } from '../features/library-grid/types';
import { familyQuery, type FamilyCardsApi } from './familyCards';
import { CmdError } from './types';

export type MockGoogle = { list(): Array<GfFamilyDto & { dateAdded: string }>; activate(family: string): Promise<string>; deactivate(family: string): Promise<void> };

const CLASS_OF: Record<string, string> = { 'sans-serif': 'sans', serif: 'serif', display: 'display', handwriting: 'handwriting', monospace: 'mono' };

/** Như backend: bộ lọc theo face áp lên họ Google bằng metadata danh mục; `null` = danh mục không biết. */
function matchCatalogue(c: FamilyCardDto, m: FaceQueryDto): boolean | null {
  if (m.classes?.length && !(c.class && m.classes.includes(c.class))) return false;
  if (m.variable != null && m.variable !== c.axes.length > 0) return false;
  if (m.gfTags?.length && !matchesGfTags(c.family, m.gfTags)) return false;
  const unknown = m.subclasses?.length || m.traits?.length || m.anatomy?.length || m.otFeatures?.length || m.color != null || m.widthClass || m.rawAxisRanges?.length
    || m.langs?.some(l => l.code !== 'vie' || c.vi !== 'full');
  return unknown ? null : true;
}

export function createMockFamilyCards(rows: readonly FaceRow[], google?: MockGoogle): FamilyCardsApi {
  const favorites = new Set<string>(); const on = new Set<string>(); const tags = new Map<string, Set<number>>();
  const id = (k: FamilyKeyDto) => `${k.source}\u0000${k.family.toLowerCase()}`;
  const cards = (): FamilyCardDto[] => {
    const by = new Map<string, FaceRow[]>();
    for (const r of rows) { const a = by.get(r.family); if (a) a.push(r); else by.set(r.family, [r]); }
    return [...by].map(([family, faces]) => {
      const key: FamilyKeyDto = { source: 'library', family };
      const active = on.has(id(key));
      const miss = Math.max(...faces.map(f => f.viMissing));
      return {
        key, family, availability: active ? 'active' : 'local', measured: true, category: null, class: null, designers: [],
        license: faces[0].licenseClass, licenseReview: !['ofl', 'apache'].includes(faces[0].licenseClass), axes: [], subsets: [],
        vi: miss === 0 ? 'full' : 'partial', viMissing: miss, styleCount: faces.length,
        styles: faces.map(f => ({ name: f.subfamily ?? 'Regular', weight: f.weightClass, italic: f.isItalic, postscriptName: null, face: { hashHex: f.hashHex, faceIndex: f.faceIndex }, availability: 'local' as const, coords: [], instances: [], fileSize: null })),
        previewStyle: null, isFavorite: favorites.has(id(key)), tagIds: [...(tags.get(id(key)) ?? [])], updateAvailable: false, localCopy: false, dateAdded: null,
      };
    });
  };
  const googleCards = (): FamilyCardDto[] => (google?.list() ?? []).map(f => {
    const key: FamilyKeyDto = { source: 'google', family: f.family };
    const availability = f.state === 'notDownloaded' ? 'notDownloaded' as const : f.state === 'active' ? 'active' as const : 'downloaded' as const;
    return {
      key, family: f.family, availability, measured: false, category: f.category, class: CLASS_OF[f.category] ?? null, designers: f.designers, license: f.license, licenseReview: false,
      axes: f.axes.map(tag => ({ tag, min: 100, max: 900 })), subsets: f.subsets, vi: f.subsets.includes('vietnamese') ? 'full' as const : 'unknown' as const, viMissing: null, styleCount: f.styleCount,
      styles: Array.from({ length: f.styleCount }, (_, i) => ({ name: i === 0 ? 'Regular' : `Style ${i + 1}`, weight: 400 + 100 * (i % 4), italic: i % 2 === 1, postscriptName: null, face: null, availability, coords: [], instances: [], fileSize: null })),
      previewStyle: 0, isFavorite: favorites.has(id(key)), tagIds: [...(tags.get(id(key)) ?? [])], updateAvailable: f.state === 'updateAvailable' || !!f.updateAvailable, localCopy: f.localCopy, dateAdded: f.dateAdded,
    };
  });
  const from = (q: FamilyQueryDto) => [...(!q.sources.length || q.sources.includes('library') ? cards() : []), ...(q.sources.includes('google') ? googleCards() : [])];
  type Skip = 'availability' | 'category' | 'license' | 'subset' | 'axis' | 'vi' | 'favorite' | 'none';
  const keep = (c: FamilyCardDto, q: FamilyQueryDto, skip: Skip) => {
    const text = q.text?.trim().toLowerCase();
    return (!text || c.family.toLowerCase().includes(text))
      && (skip === 'availability' || !q.availability.length || q.availability.includes(c.availability))
      && (skip === 'category' || !q.categories.length || (!!c.category && q.categories.includes(c.category)))
      && (skip === 'license' || !q.license.length || q.license.includes(c.license))
      && (skip === 'subset' || q.subsets.every(s => c.subsets.includes(s)))
      && (skip === 'axis' || q.axes.every(a => c.axes.some(x => x.tag === a)))
      && (skip === 'vi' || !q.vietnamese || c.vi === 'full')
      && (skip === 'favorite' || !q.favoritesOnly || c.isFavorite)
      && (!q.updatesOnly || c.updateAvailable)
      && q.tagIds.every(t => c.tagIds.includes(t)) && (q.measured?.tagIds ?? []).every(t => c.tagIds.includes(t))
      && (c.key.source !== 'google' || !q.measured || matchCatalogue(c, q.measured) === true);
  };
  const find = (k: FamilyKeyDto) => {
    const c = (k.source === 'google' ? googleCards() : cards()).find(x => id(x.key) === id(k));
    if (!c) throw new CmdError('not_found', 'family not found');
    return c;
  };
  const done = (changed: number): FamilyActivationDto => ({ changed, needsConfirmation: 0, failed: 0, busy: 0, taskId: null });
  return {
    async queryFamilies(partial) {
      const q = familyQuery(partial);
      const all = from(q).filter(c => keep(c, q, 'none'))
        .sort((a, b) => (q.sort === 'styleCount' ? a.styleCount - b.styleCount : q.sort === 'dateAdded' && a.dateAdded && b.dateAdded ? a.dateAdded.localeCompare(b.dateAdded) : a.family.localeCompare(b.family)) * (q.descending ? -1 : 1));
      const excludedUnmeasured = q.measured ? from(q).filter(c => c.key.source === 'google' && matchCatalogue(c, q.measured!) === null).length : 0;
      return { total: all.length, offset: q.offset, items: all.slice(q.offset, q.offset + (q.limit ?? 100)), excludedUnmeasured };
    },
    async familyFacets(partial) {
      const q = familyQuery(partial);
      const all = from(q);
      const facet = (fid: string, skip: Skip, of: (c: FamilyCardDto) => string[]): FacetDto => {
        const m = new Map<string, number>();
        for (const c of all) if (keep(c, q, skip)) for (const v of of(c)) m.set(v, (m.get(v) ?? 0) + 1);
        return { id: fid, needsMeasure: false, unmeasured: 0, values: [...m].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)) };
      };
      // Đếm theo họ; mỗi nhóm tag bỏ lựa chọn của chính nhóm đó (như đếm theo face).
      const chosen = q.measured?.gfTags ?? [];
      const gfTag: FacetDto = { id: 'gfTag', needsMeasure: false, unmeasured: 0, values: GF_TAG_GROUPS.flatMap(g => {
        const own = new Set(g.tags.map(x => x.path));
        const qq: FamilyQueryDto = q.measured ? { ...q, measured: { ...q.measured, gfTags: chosen.filter(p => !own.has(p)) } } : q;
        const hits = all.filter(c => c.key.source === 'google' && keep(c, qq, 'none'));
        return g.tags.map(x => ({ value: x.path, count: hits.filter(c => mockGfTags(c.family)?.tags.some(y => y.path === x.path)).length })).filter(v => v.count > 0);
      }) };
      return {
        total: all.filter(c => keep(c, q, 'none')).length,
        facets: [
          facet('availability', 'availability', c => [c.availability]), facet('category', 'category', c => (c.category ? [c.category] : [])),
          facet('license', 'license', c => [c.license]), facet('subset', 'subset', c => c.subsets), facet('axis', 'axis', c => c.axes.map(a => a.tag)),
          facet('vi', 'vi', c => [c.vi]),
          // Facet theo face bỏ chính bộ lọc của nó: người gọi đã bỏ trước khi hỏi.
          facet('class', 'none', c => (c.class ? [c.class] : [])), facet('format', 'none', () => ['ttf']), facet('lang', 'none', c => (c.vi === 'full' ? ['vie'] : [])), facet('favorite', 'favorite', c => (c.isFavorite ? ['true'] : [])),
          gfTag,
        ],
      };
    },
    async getFamilyCard(k) { return find(k); },
    async setFamilyFavorite(k, v) { if (v) favorites.add(id(k)); else favorites.delete(id(k)); },
    async tagFamilies(tagId, keys, v) { for (const k of keys) { const s = tags.get(id(k)) ?? new Set<number>(); if (v) s.add(tagId); else s.delete(tagId); tags.set(id(k), s); } },
    async activateFamily(k) {
      const c = find(k);
      if (k.source === 'google') { const taskId = await google!.activate(c.family); return { ...done(0), taskId }; }
      on.add(id(k)); return done(c.styleCount);
    },
    async deactivateFamily(k) { const c = find(k); if (k.source === 'google') await google!.deactivate(c.family); else on.delete(id(k)); return done(c.styleCount); },
    async previewFamilyStyle() { return { file: '', url: '', axes: [], weight: null, italic: false }; },
    async gfPreviewCancel() { return 0; },
  };
}
