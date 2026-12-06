import type { FILTER_I18N, FILTER_I18N_2, FILTER_I18N_3, FILTER_I18N_4 } from '../filter';

export const EN_FILTER: Record<keyof typeof FILTER_I18N, string> = {


  'fgroup.tags': 'Tags',
  'filter.tag': 'Tag: {name}',
  'filter.hybrid': 'Include hybrid fonts',
  'filter.confident': 'Confident labels only',
  'filter.hybrid.need': 'Choose a class first.',
  'filter.confident.tip': 'Hides fonts whose label Font Atlas isn’t sure of (confidence below 88%, or Uncertain). Labels you set yourself always count as confident.',
  'fgroup.license': 'License',



  'fgroup.clearAll': 'Clear all',
  'fhist.undo': 'Undo',
  'fhist.toast': 'Removed the “{label}” filter',
  'fhist.toastAll': 'Cleared all filters',
};
export const EN_FILTER_2: Record<keyof typeof FILTER_I18N_2, string> = {




  'adv.error': 'Couldn’t load the measurement ranges: {msg}',
  'adv.retry': 'Try again',
  'adv.class': 'Class',
  'adv.style': 'Style',
  'adv.library': 'Library',
  'adv.license': 'License',
  'adv.vi': 'Vietnamese',
  'adv.measured': 'measured',
  'adv.osClass': 'OS/2 class',
  'adv.varMatch': 'Variable fonts also match when their {axis} axis range overlaps this range',

};
export const EN_FILTER_3: Record<keyof typeof FILTER_I18N_3, string> = {
  'adv.lang': 'Language',
  'lang.search': 'Search languages',
  'lang.incomplete': 'Still computing language coverage ({done}/{total} fonts): counts include only what’s been computed.',
  'lang.mode': 'How languages combine',
  'lang.mode.all': 'All of them',
  'lang.mode.any': 'Any of them',
  'lang.counts': '{full} fonts at 100% · {near} fonts at 90% or more',
  'lang.levels': '● full 100% · ◐ near-full (≥ 90%, with all accents and special letters)',
  'lang.full': 'full',
  'lang.near': 'near-full',

  'card.langMissing': 'Missing {n} {lang} characters',
  'card.langMissing.some': 'Missing {lang} characters',
  'badge.full': '{lang} · all characters',
  'badge.near': '{lang} · nearly complete ({have}/{total} characters)',
  'badge.partial': '{lang} · missing {miss}/{total} characters',
  'badge.low': '{lang} · missing most ({have}/{total} characters)',
  'badge.below': '{lang} · incomplete (under 90%)',
  'badge.unknown': '{lang} · not analyzed yet',
  'credit.hyperglot': 'Language data: Hyperglot © Rosetta, Apache-2.0',
};
export const EN_FILTER_4: Record<keyof typeof FILTER_I18N_4, string> = {

  'fgroup.lang.all': 'all of',
  'fgroup.lang.any': 'any of',
  'search.placeholder': 'Search fonts',
  'search.clear': 'Clear search',
  'slider.min': 'minimum',
  'slider.max': 'maximum',
  'lang.state.off': 'not selected',
  'lang.state.full': 'full',
  'lang.state.near': 'near-full',
  'lang.row': '{name}: {state}',
};
