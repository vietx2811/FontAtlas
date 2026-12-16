import type { FEX_I18N } from '../fex';

/** Import from FontExplorer X. */
export const FEX_EN: Record<keyof typeof FEX_I18N, string> = {
  'fex.entry': 'Import from FontExplorer X',
  'fex.title': 'Import from FontExplorer X',
  'fex.pick.hint': 'Choose FontDatabase.db. The file is only read.',
  'fex.pick': 'Choose file…',
  'fex.pickOther': 'Other file…',
  'fex.preview.hint': 'Preview. Nothing has changed yet.',
  'fex.import': 'Import',
  'fex.done': 'Imported.',
  'fex.undo': 'Undo',
  'fex.undone': 'Import undone.',
  'fex.close': 'Done',
  'fex.busy': 'Working…',
  'fex.error': 'Import failed: {msg}',
  'fex.stat.sets': 'Font Sets', 'fex.stat.sets.short': 'Sets',
  'fex.stat.tags': 'Tags from ratings and label colors', 'fex.stat.tags.short': 'Tags',
  'fex.stat.matched': 'Set members matched in your library', 'fex.stat.matched.short': 'Matched',
  'fex.stat.unmatched': 'Fonts not in your library', 'fex.stat.unmatched.short': 'Unmatched',
  'fex.stat.smart': 'Smart Sets skipped', 'fex.stat.smart.short': 'Smart Sets',
  'fex.stat.empty': 'Empty sets skipped', 'fex.stat.empty.short': 'Empty',
  'fex.stat.removed': 'Sets removed', 'fex.stat.removed.short': 'Removed',
  'fex.stat.edited': 'Sets edited after import', 'fex.stat.edited.short': 'Edited',
  'fex.note.unmatched': 'These fonts are not added to any set. Click the number for names.',
  'fex.note.smart': 'FontExplorer X Smart Set rules are not imported.',
  'fex.note.edited': 'These sets are removed too, including your later edits.',
};
