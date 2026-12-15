import type { MAKERS_I18N } from '../makers';

export const MAKERS_EN: Record<keyof typeof MAKERS_I18N, string> = {
  'maker.foundry.tip': 'Foundry: the company that publishes the font.',
  'maker.unknown': 'Unknown',
  'maker.search': 'Find {name}…',
  'maker.more': 'Show {n} more',
  'maker.less': 'Show less',
  'maker.none': 'No match',
  'maker.chip': '{kind}: {name}',
  'maker.count': 'Families: {families} · Styles: {faces}',
  'maker.show': 'Show fonts by {name}',
};
