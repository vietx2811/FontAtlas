import type { PERSONALITY_I18N } from '../personality';

/** Personality (Aaker). Dimension names stay English; the gloss is in the tooltip. */
export const PERSONALITY_EN: Record<keyof typeof PERSONALITY_I18N, string> = {
  'per.title': 'Personality',
  'per.title.tip': 'Brand personality (Aaker): lists only the dimensions where the font reaches High. Machine estimate, not a human rating.',
  'per.beta': 'Beta',
  'per.dim.sincerity': 'Sincerity',
  'per.dim.excitement': 'Excitement',
  'per.dim.competence': 'Competence',
  'per.dim.sophistication': 'Sophistication',
  'per.dim.ruggedness': 'Ruggedness',
  'per.dim.sincerity.tip': 'Down-to-earth, honest, warm.',
  'per.dim.excitement.tip': 'Daring, energetic, imaginative.',
  'per.dim.competence.tip': 'Reliable, clear, professional.',
  'per.dim.sophistication.tip': 'Upscale, charming.',
  'per.dim.ruggedness.tip': 'Tough, rough-hewn, outdoorsy.',
  'per.facets': 'Aaker facets: {list}',
  'per.source': 'Source: {src} · confidence {conf}%',
  'per.src.claude': 'Claude, per Google Fonts family',
  'per.src.head': 'in-app model measured on the letters',
  'per.beta.validated': 'Estimate · Beta',
  'per.chip': 'Personality: {name}',
  'per.active': '{name} · High',
  'per.word.hint': 'Click to filter',
  'per.word.hint.enter': 'Click or press Enter',
  'per.filter.tip': 'Only fonts that reach High on this dimension; with several chosen, a font must reach all of them. The number counts styles (faces) under the current filters.',
  'per.beta.unvalidated': 'Machine estimate, not yet validated · Beta',
};
