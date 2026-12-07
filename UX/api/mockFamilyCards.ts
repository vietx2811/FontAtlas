/** Mock thẻ family: gom các face mock theo họ. */
import type { FamilyActivationDto, FamilyCardDto, FamilyKeyDto } from '../bindings';
import type { FaceRow } from '../features/library-grid/types';
import { familyQuery, type FamilyCardsApi } from './familyCards';
import { CmdError } from './types';

export function createMockFamilyCards(rows: readonly FaceRow[]): FamilyCardsApi {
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
  const find = (k: FamilyKeyDto) => {
    const c = cards().find(x => id(x.key) === id(k));
    if (!c) throw new CmdError('not_found', 'family not found');
    return c;
  };
  const done = (changed: number): FamilyActivationDto => ({ changed, needsConfirmation: 0, failed: 0, busy: 0, taskId: null });
  return {
    async queryFamilies(partial) {
      const q = familyQuery(partial);
      const text = q.text?.trim().toLowerCase();
      const all = cards()
        .filter(c => (!text || c.family.toLowerCase().includes(text)) && (!q.favoritesOnly || c.isFavorite) && (!q.sources.length || q.sources.includes(c.key.source)) && q.tagIds.every(t => c.tagIds.includes(t)) && (q.measured?.tagIds ?? []).every(t => c.tagIds.includes(t)))
        .sort((a, b) => (q.sort === 'styleCount' ? a.styleCount - b.styleCount : a.family.localeCompare(b.family)) * (q.descending ? -1 : 1));
      return { total: all.length, offset: q.offset, items: all.slice(q.offset, q.offset + (q.limit ?? 100)), excludedUnmeasured: 0 };
    },
    async getFamilyCard(k) { return find(k); },
    async setFamilyFavorite(k, v) { if (v) favorites.add(id(k)); else favorites.delete(id(k)); },
    async tagFamilies(tagId, keys, v) { for (const k of keys) { const s = tags.get(id(k)) ?? new Set<number>(); if (v) s.add(tagId); else s.delete(tagId); tags.set(id(k), s); } },
    async activateFamily(k) { const c = find(k); on.add(id(k)); return done(c.styleCount); },
    async deactivateFamily(k) { const c = find(k); on.delete(id(k)); return done(c.styleCount); },
    async previewFamilyStyle() { return { file: '', url: '', axes: [], weight: null, italic: false }; },
  };
}
