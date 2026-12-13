/**
 * Tag Google Fonts (tags/all/families.csv của repo google/fonts): chỉ đọc, tách khỏi Tags của người dùng.
 * Chỉ nhận điểm >= GF_TAG_MIN_SCORE; nhóm Quality/Purpose/Special use/Monospace không đưa vào.
 */
import { t } from '../../i18n';
import type { GF_TAGS_I18N } from '../../i18n/gfTags';

export const GF_TAG_MIN_SCORE = 50;
export type GfGroupId = 'feeling' | 'style' | 'theme' | 'seasonal';
/** `label` là tên Google Fonts, luôn tiếng Anh. `term` có thẻ gloss riêng; còn lại `hint` là nghĩa của tên cho tooltip. */
export interface GfTag { path: string; label: string; term?: string; hint?: keyof typeof GF_TAGS_I18N }
export const GF_TAG_GROUPS: ReadonlyArray<{ id: GfGroupId; tags: readonly GfTag[] }> = [
  { id: 'feeling', tags: [
    { path: '/Expressive/Active', label: 'Active', hint: 'gft.hint.expressive_active' },
    { path: '/Expressive/Artistic', label: 'Artistic', hint: 'gft.hint.expressive_artistic' },
    { path: '/Expressive/Awkward', label: 'Awkward', hint: 'gft.hint.expressive_awkward' },
    { path: '/Expressive/Business', label: 'Business', hint: 'gft.hint.expressive_business' },
    { path: '/Expressive/Calm', label: 'Calm', hint: 'gft.hint.expressive_calm' },
    { path: '/Expressive/Childlike', label: 'Childlike', hint: 'gft.hint.expressive_childlike' },
    { path: '/Expressive/Competent', label: 'Competent', hint: 'gft.hint.expressive_competent' },
    { path: '/Expressive/Cute', label: 'Cute', hint: 'gft.hint.expressive_cute' },
    { path: '/Expressive/Excited', label: 'Excited', hint: 'gft.hint.expressive_excited' },
    { path: '/Expressive/Fancy', label: 'Fancy', hint: 'gft.hint.expressive_fancy' },
    { path: '/Expressive/Futuristic', label: 'Futuristic', hint: 'gft.hint.expressive_futuristic' },
    { path: '/Expressive/Happy', label: 'Happy', hint: 'gft.hint.expressive_happy' },
    { path: '/Expressive/Innovative', label: 'Innovative', hint: 'gft.hint.expressive_innovative' },
    { path: '/Expressive/Loud', label: 'Loud', hint: 'gft.hint.expressive_loud' },
    { path: '/Expressive/Playful', label: 'Playful', hint: 'gft.hint.expressive_playful' },
    { path: '/Expressive/Rugged', label: 'Rugged', hint: 'gft.hint.expressive_rugged' },
    { path: '/Expressive/Sincere', label: 'Sincere', hint: 'gft.hint.expressive_sincere' },
    { path: '/Expressive/Sophisticated', label: 'Sophisticated', hint: 'gft.hint.expressive_sophisticated' },
    { path: '/Expressive/Stiff', label: 'Stiff', hint: 'gft.hint.expressive_stiff' },
    { path: '/Expressive/Vintage', label: 'Vintage', hint: 'gft.hint.expressive_vintage' },
  ] },
  { id: 'style', tags: [
    { path: '/Sans/Geometric', label: 'Geometric', term: 'sub.geometric' },
    { path: '/Sans/Glyphic', label: 'Glyphic', term: 'sub.glyphic' },
    { path: '/Sans/Grotesque', label: 'Grotesque', term: 'sub.grotesque' },
    { path: '/Sans/Humanist', label: 'Humanist', term: 'sub.humanist' },
    { path: '/Sans/Neo Grotesque', label: 'Neo-grotesque', term: 'sub.neo_grotesque' },
    { path: '/Sans/Rounded', label: 'Rounded', term: 'sub.rounded' },
    { path: '/Sans/Superellipse', label: 'Superellipse', term: 'sub.squarish' },
    { path: '/Serif/Didone', label: 'Didone', term: 'sub.didone' },
    { path: '/Serif/Fat Face', label: 'Fat face', term: 'sub.fat_face' },
    { path: '/Serif/Humanist Venetian', label: 'Venetian oldstyle', term: 'sub.venetian_oldstyle' },
    { path: '/Serif/Modern', label: 'Modern', term: 'sub.modern' },
    { path: '/Serif/Old Style Garalde', label: 'Garalde', term: 'sub.garalde' },
    { path: '/Serif/Scotch', label: 'Scotch', term: 'sub.scotch' },
    { path: '/Serif/Transitional', label: 'Transitional', term: 'sub.transitional' },
    { path: '/Slab/Clarendon', label: 'Clarendon', term: 'sub.clarendon' },
    { path: '/Slab/Geometric', label: 'Geometric slab', term: 'sub.slab' },
    { path: '/Slab/Humanist', label: 'Humanist slab', term: 'sub.humanist_slab' },
    { path: '/Script/Formal', label: 'Formal script', term: 'sub.formal_copperplate' },
    { path: '/Script/Handwritten', label: 'Handwritten', term: 'class.handwriting' },
    { path: '/Script/Informal', label: 'Informal script', term: 'sub.informal_script' },
    { path: '/Script/Upright Script', label: 'Upright script', term: 'sub.upright_script' },
  ] },
  { id: 'theme', tags: [
    { path: '/Theme/Art Deco', label: 'Art Deco', term: 'sub.art_deco' },
    { path: '/Theme/Art Nouveau', label: 'Art Nouveau', term: 'sub.art_nouveau' },
    { path: '/Theme/Blackletter', label: 'Blackletter', term: 'class.blackletter' },
    { path: '/Theme/Blobby', label: 'Blobby', hint: 'gft.hint.theme_blobby' },
    { path: '/Theme/Brush', label: 'Brush', term: 'sub.brush' },
    { path: '/Theme/Distressed', label: 'Distressed', hint: 'gft.hint.theme_distressed' },
    { path: '/Theme/Inline', label: 'Inline', term: 'sub.inline_outline' },
    { path: '/Theme/Medieval', label: 'Medieval', hint: 'gft.hint.theme_medieval' },
    { path: '/Theme/Pixel', label: 'Pixel', term: 'sub.pixel_bitmap' },
    { path: '/Theme/Shaded', label: 'Shaded', term: 'sub.shaded_3d' },
    { path: '/Theme/Stencil', label: 'Stencil', term: 'sub.stencil' },
    { path: '/Theme/Techno', label: 'Techno', term: 'sub.techno' },
    { path: '/Theme/Tuscan', label: 'Tuscan', term: 'sub.tuscan' },
    { path: '/Theme/Wacky', label: 'Wacky', hint: 'gft.hint.theme_wacky' },
    { path: '/Theme/Woodtype', label: 'Woodtype', term: 'sub.woodtype' },
  ] },
  { id: 'seasonal', tags: [
    { path: '/Seasonal/Christmas', label: 'Christmas', hint: 'gft.hint.seasonal_christmas' },
    { path: '/Seasonal/Diwali', label: 'Diwali', hint: 'gft.hint.seasonal_diwali' },
    { path: '/Seasonal/Halloween', label: 'Halloween', hint: 'gft.hint.seasonal_halloween' },
    { path: '/Seasonal/Hanukkah', label: 'Hanukkah', hint: 'gft.hint.seasonal_hanukkah' },
    { path: '/Seasonal/Holi', label: 'Holi', hint: 'gft.hint.seasonal_holi' },
    { path: '/Seasonal/Kwanzaa', label: 'Kwanzaa', hint: 'gft.hint.seasonal_kwanzaa' },
    { path: '/Seasonal/Lunar New Year', label: 'Lunar New Year', hint: 'gft.hint.seasonal_lunar_new_year' },
    { path: '/Seasonal/Valentine\'s Day', label: 'Valentine’s Day', hint: 'gft.hint.seasonal_valentines_day' },
  ] },
];
const BY_PATH = new Map(GF_TAG_GROUPS.flatMap(g => g.tags).map(t => [t.path, t]));
export const GF_TAG_IDS: readonly string[] = [...BY_PATH.keys()];
export function gfTagId(path: string): GfTag { return BY_PATH.get(path)!; }
export function pickGfTags<T extends { path: string; score: number }>(rows: readonly T[]): Array<GfTag & { score: number }> {
  return rows.filter(r => r.score >= GF_TAG_MIN_SCORE && BY_PATH.has(r.path)).sort((a, b) => b.score - a.score).map(r => ({ ...BY_PATH.get(r.path)!, score: r.score }));
}
/** Tooltip của tag không có thẻ thuật ngữ: nghĩa theo ngôn ngữ giao diện (bỏ khi trùng tên) + nguồn. */
export function gfTagHint(tag: GfTag): string {
  const meaning = tag.hint ? t(tag.hint) : tag.label;
  return meaning === tag.label ? t('gft.source') : `${meaning} · ${t('gft.source')}`;
}
