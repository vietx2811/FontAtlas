/**
 * Tag Google Fonts (tags/all/families.csv của repo google/fonts): chỉ đọc, tách khỏi Tags của người dùng.
 * Chỉ nhận điểm >= GF_TAG_MIN_SCORE; nhóm Quality/Purpose/Special use/Monospace không đưa vào.
 */
export const GF_TAG_MIN_SCORE = 50;
export type GfGroupId = 'feeling' | 'style' | 'theme' | 'seasonal';
export interface GfTag { path: string; key: GfTagKey; term?: string }
export type GfTagKey = keyof typeof import('../../i18n/gfTags').GF_TAGS_I18N;
export const GF_TAG_GROUPS: ReadonlyArray<{ id: GfGroupId; tags: readonly GfTag[] }> = [
  { id: 'feeling', tags: [
    { path: '/Expressive/Active', key: 'gft.expressive_active' },
    { path: '/Expressive/Artistic', key: 'gft.expressive_artistic' },
    { path: '/Expressive/Awkward', key: 'gft.expressive_awkward' },
    { path: '/Expressive/Business', key: 'gft.expressive_business' },
    { path: '/Expressive/Calm', key: 'gft.expressive_calm' },
    { path: '/Expressive/Childlike', key: 'gft.expressive_childlike' },
    { path: '/Expressive/Competent', key: 'gft.expressive_competent' },
    { path: '/Expressive/Cute', key: 'gft.expressive_cute' },
    { path: '/Expressive/Excited', key: 'gft.expressive_excited' },
    { path: '/Expressive/Fancy', key: 'gft.expressive_fancy' },
    { path: '/Expressive/Futuristic', key: 'gft.expressive_futuristic' },
    { path: '/Expressive/Happy', key: 'gft.expressive_happy' },
    { path: '/Expressive/Innovative', key: 'gft.expressive_innovative' },
    { path: '/Expressive/Loud', key: 'gft.expressive_loud' },
    { path: '/Expressive/Playful', key: 'gft.expressive_playful' },
    { path: '/Expressive/Rugged', key: 'gft.expressive_rugged' },
    { path: '/Expressive/Sincere', key: 'gft.expressive_sincere' },
    { path: '/Expressive/Sophisticated', key: 'gft.expressive_sophisticated' },
    { path: '/Expressive/Stiff', key: 'gft.expressive_stiff' },
    { path: '/Expressive/Vintage', key: 'gft.expressive_vintage' },
  ] },
  { id: 'style', tags: [
    { path: '/Sans/Geometric', key: 'gft.sans_geometric', term: 'sub.geometric' },
    { path: '/Sans/Glyphic', key: 'gft.sans_glyphic', term: 'sub.glyphic' },
    { path: '/Sans/Grotesque', key: 'gft.sans_grotesque', term: 'sub.grotesque' },
    { path: '/Sans/Humanist', key: 'gft.sans_humanist', term: 'sub.humanist' },
    { path: '/Sans/Neo Grotesque', key: 'gft.sans_neo_grotesque', term: 'sub.neo_grotesque' },
    { path: '/Sans/Rounded', key: 'gft.sans_rounded', term: 'sub.rounded' },
    { path: '/Sans/Superellipse', key: 'gft.sans_superellipse', term: 'sub.squarish' },
    { path: '/Serif/Didone', key: 'gft.serif_didone', term: 'sub.didone' },
    { path: '/Serif/Fat Face', key: 'gft.serif_fat_face', term: 'sub.fat_face' },
    { path: '/Serif/Humanist Venetian', key: 'gft.serif_humanist_venetian', term: 'sub.venetian_oldstyle' },
    { path: '/Serif/Modern', key: 'gft.serif_modern', term: 'sub.modern' },
    { path: '/Serif/Old Style Garalde', key: 'gft.serif_old_style_garalde', term: 'sub.garalde' },
    { path: '/Serif/Scotch', key: 'gft.serif_scotch', term: 'sub.scotch' },
    { path: '/Serif/Transitional', key: 'gft.serif_transitional', term: 'sub.transitional' },
    { path: '/Slab/Clarendon', key: 'gft.slab_clarendon', term: 'sub.clarendon' },
    { path: '/Slab/Geometric', key: 'gft.slab_geometric', term: 'sub.slab' },
    { path: '/Slab/Humanist', key: 'gft.slab_humanist', term: 'sub.humanist_slab' },
    { path: '/Script/Formal', key: 'gft.script_formal', term: 'sub.formal_copperplate' },
    { path: '/Script/Handwritten', key: 'gft.script_handwritten', term: 'class.handwriting' },
    { path: '/Script/Informal', key: 'gft.script_informal', term: 'sub.informal_script' },
    { path: '/Script/Upright Script', key: 'gft.script_upright_script', term: 'sub.upright_script' },
  ] },
  { id: 'theme', tags: [
    { path: '/Theme/Art Deco', key: 'gft.theme_art_deco', term: 'sub.art_deco' },
    { path: '/Theme/Art Nouveau', key: 'gft.theme_art_nouveau', term: 'sub.art_nouveau' },
    { path: '/Theme/Blackletter', key: 'gft.theme_blackletter', term: 'class.blackletter' },
    { path: '/Theme/Blobby', key: 'gft.theme_blobby' },
    { path: '/Theme/Brush', key: 'gft.theme_brush', term: 'sub.brush' },
    { path: '/Theme/Distressed', key: 'gft.theme_distressed' },
    { path: '/Theme/Inline', key: 'gft.theme_inline', term: 'sub.inline_outline' },
    { path: '/Theme/Medieval', key: 'gft.theme_medieval' },
    { path: '/Theme/Pixel', key: 'gft.theme_pixel', term: 'sub.pixel_bitmap' },
    { path: '/Theme/Shaded', key: 'gft.theme_shaded', term: 'sub.shaded_3d' },
    { path: '/Theme/Stencil', key: 'gft.theme_stencil', term: 'sub.stencil' },
    { path: '/Theme/Techno', key: 'gft.theme_techno', term: 'sub.techno' },
    { path: '/Theme/Tuscan', key: 'gft.theme_tuscan', term: 'sub.tuscan' },
    { path: '/Theme/Wacky', key: 'gft.theme_wacky' },
    { path: '/Theme/Woodtype', key: 'gft.theme_woodtype', term: 'sub.woodtype' },
  ] },
  { id: 'seasonal', tags: [
    { path: '/Seasonal/Christmas', key: 'gft.seasonal_christmas' },
    { path: '/Seasonal/Diwali', key: 'gft.seasonal_diwali' },
    { path: '/Seasonal/Halloween', key: 'gft.seasonal_halloween' },
    { path: '/Seasonal/Hanukkah', key: 'gft.seasonal_hanukkah' },
    { path: '/Seasonal/Holi', key: 'gft.seasonal_holi' },
    { path: '/Seasonal/Kwanzaa', key: 'gft.seasonal_kwanzaa' },
    { path: '/Seasonal/Lunar New Year', key: 'gft.seasonal_lunar_new_year' },
    { path: '/Seasonal/Valentine\'s Day', key: 'gft.seasonal_valentines_day' },
  ] },
];
const BY_PATH = new Map(GF_TAG_GROUPS.flatMap(g => g.tags).map(t => [t.path, t]));
export const GF_TAG_IDS: readonly string[] = [...BY_PATH.keys()];
export function gfTagId(path: string): GfTag { return BY_PATH.get(path)!; }
export function pickGfTags<T extends { path: string; score: number }>(rows: readonly T[]): Array<GfTag & { score: number }> {
  return rows.filter(r => r.score >= GF_TAG_MIN_SCORE && BY_PATH.has(r.path)).sort((a, b) => b.score - a.score).map(r => ({ ...BY_PATH.get(r.path)!, score: r.score }));
}
