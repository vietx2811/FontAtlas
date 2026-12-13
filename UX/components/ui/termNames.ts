/** Tên tiếng Anh của thuật ngữ typo + ánh xạ khoá backend → khoá thuật ngữ (nguồn duy nhất, không phụ thuộc React). */
export const TERM_NAMES: Record<string, string> = {
  x_height: 'x-height', cap_height: 'cap height', ascender: 'ascender', descender: 'descender', stem: 'stem weight', contrast: 'contrast ⊥', contrast_h: 'contrast H',
  stress: 'stress', slant: 'slant', aperture: 'aperture c', aperture_e: 'aperture e', serif_foot: 'serif foot', width: 'width o', counter: 'counter o', spacing: 'letter spacing',
  darkness: 'ink density', x_height_cap: 'x / cap ratio', mean_advance: 'mean advance', width_cv: 'advance variation', terminal: 'terminal c', a_storeys: 'a storeys',
  scope_session: 'session scope', scope_persistent: 'persistent scope',
  dataless: 'Dataless file', always_keep: 'Always keep on this device',
  class: 'Class', style: 'Style', lang: 'Language', library: 'Library', license: 'License', tags: 'Tags',
  g_storeys: 'g storeys', weight_class: 'Weight', width_class: 'Width', overlay: 'Overlay', activate: 'Active', vi_marks: 'Stacked diacritics', baseline: 'baseline', classification: 'Classification',
  'class.serif': 'Serif', 'class.sans': 'Sans', 'class.mono': 'Mono', 'class.script': 'Script', 'class.blackletter': 'Blackletter', 'class.symbol': 'Symbol', 'class.uncertain': 'Uncertain',
  'sub.old_style': 'Old style', 'sub.transitional': 'Transitional', 'sub.didone': 'Didone', 'sub.slab': 'Slab', 'sub.geometric': 'Geometric', 'sub.humanist': 'Humanist', 'sub.grotesque': 'Grotesque', 'sub.neo_grotesque': 'Neo-grotesque',
  hybrid: 'Hybrid', aaker: 'Aaker brand personality', superfamily: 'Superfamily',
  variable_font: 'Variable', static_font: 'Static', font_collection: 'TTC / OTC', opentype: 'OpenType (OTF)', truetype: 'TrueType (TTF)', revision: 'Revision', glyph: 'Glyph',
  ofl: 'OFL', apache: 'Apache', mcp: 'MCP', server: 'Server', cli: 'CLI', config: 'Config file',
  anatomy: 'Anatomy', apex_a: 'A apex', apex_m: 'M apex', apex_v: 'V apex', apex_w: 'W apex', apex_pointed: 'Pointed apex', apex_flat: 'Flat apex', apex_round: 'Round apex',
  a_storey: 'a storeys', a_storey_single: 'Single-storey\u00A0a', a_storey_double: 'Double-storey\u00A0a', g_storey: 'g storeys', g_storey_single: 'Single-storey\u00A0g', g_storey_double: 'Double-storey\u00A0g',
  dot_shape: 'i dot', dot_shape_round: 'Round dot', dot_shape_square: 'Square dot', dot_shape_other: 'Other dot', q_tail: 'Q tail', q_tail_outside: 'Tail outside', q_tail_crossing: 'Tail crossing', q_tail_detached: 'Detached tail',
  cap_i_bars: 'Cap I', cap_i_bars_yes: 'I with bars', cap_i_bars_no: 'I without bars', m_legs: 'M legs', m_legs_vertical: 'Vertical legs', m_legs_splayed: 'Splayed legs',
  figures_default: 'Figures', figures_default_lining: 'Lining figures', figures_default_oldstyle: 'Oldstyle figures', zero_style: 'Zero', zero_style_plain: 'Plain zero', zero_style_slashed: 'Slashed zero', zero_style_dotted: 'Dotted zero',
  one_flag: 'Figure 1', one_flag_flag: '1 with flag', one_flag_flag_foot: '1 with flag and foot', one_flag_bare: 'Bare 1', four_top: 'Figure 4', four_top_open: 'Open 4', four_top_closed: 'Closed 4',
  seven_bar: 'Figure 7', seven_bar_yes: 'Barred 7', seven_bar_no: '7 without bar',
  grp_proportions: 'Proportions', grp_stroke: 'Stroke & contrast', grp_counters: 'Counters & terminals', grp_structure: 'Letter structure', grp_apexes: 'Apexes', grp_figures: 'Figures', grp_other: 'Other',
  auto_activation: 'Auto-activation', beta: 'Beta', postscript_name: 'PostScript name',
  'class.slab': 'Slab',
  'class.handwriting': 'Handwriting',
  'class.display': 'Display',
  'sub.venetian_oldstyle': 'Venetian oldstyle',
  'sub.garalde': 'Garalde',
  'sub.glyphic': 'Glyphic',
  'sub.wedge': 'Wedge',
  'sub.clarendon': 'Clarendon',
  'sub.egyptian': 'Egyptian',
  'sub.humanist_slab': 'Humanist slab',
  'sub.flared': 'Flared',
  'sub.squarish': 'Squarish',
  'sub.rounded': 'Rounded',
  'sub.sans_mono': 'Sans mono',
  'sub.serif_mono': 'Serif mono',
  'sub.typewriter': 'Typewriter',
  'sub.coding': 'Coding',
  'sub.formal_copperplate': 'Formal copperplate',
  'sub.brush': 'Brush',
  'sub.monoline_script': 'Monoline script',
  'sub.upright_script': 'Upright script',
  'sub.casual_print': 'Casual print',
  'sub.marker': 'Marker',
  'sub.stencil': 'Stencil',
  'sub.inline_outline': 'Inline / outline',
  'sub.pixel_bitmap': 'Pixel / bitmap',
  'sub.shaded_3d': 'Shaded 3D',
  'sub.techno': 'Techno',
  'sub.fat_face': 'Fat face',
  'sub.modern': 'Modern',
  'sub.scotch': 'Scotch',
  'sub.informal_script': 'Informal script',
  'sub.art_deco': 'Art Deco',
  'sub.art_nouveau': 'Art Nouveau',
  'sub.tuscan': 'Tuscan',
  'sub.woodtype': 'Woodtype',
};

/** Nhãn dễ đọc cho ba trục chính của Properties; tên kỹ thuật (TERM_NAMES) nằm trong tooltip. */
export const PLAIN_AXIS_NAMES: Record<string, string> = { x_height_em: 'X-height', contrast: 'Contrast', slant_deg: 'Slant' };
/** Khoá số đo/trục từ backend → khoá thuật ngữ. */
const ALIAS: Record<string, string> = {
  x_height_em: 'x_height', cap_height_em: 'cap_height', ascender_em: 'ascender', descender_em: 'descender', stress_deg: 'stress', slant_deg: 'slant',
  slant_i_t: 'slant', weight: 'stem', serif: 'serif_foot',
};
export const termKey = (k: string): string => ALIAS[k] ?? k;
/** Tên EN dùng chung cho mọi màn (Compare, Giải phẫu, Pair, bộ lọc): cùng một thuật ngữ, cùng một tên. */
export const termName = (k: string): string => TERM_NAMES[termKey(k)] ?? k;
export const classTermKey = (c: string): string => `class.${c}`;
export const subclassTermKey = (s: string): string => `sub.${s.toLowerCase().replace(/[\s-]+/g, '_')}`;
