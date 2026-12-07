import type { BACKUP_I18N } from '../backup';

export const BACKUP_EN: Record<keyof typeof BACKUP_I18N, string> = {
  'bk.title': 'Data backup',
  'bk.tip': 'App data only: Font Lists, Pairings, Tags, favourites, settings, the list of sources. Font files are NOT included (fonts live in the Library and your own folders).',
  'bk.now': 'Back up now', 'bk.now.busy': 'Backing up…', 'bk.done': 'Data backed up',
  'bk.empty': 'No backups yet.',
  'bk.count': '{n} backups',
  'bk.kind.manual': 'You backed up', 'bk.kind.auto': 'Automatic',
  'bk.kind.manual.tip': 'A backup you made with Back up now.', 'bk.kind.auto.tip': 'Made automatically (for example before a restore or an upgrade).',
  'bk.restore': 'Restore', 'bk.restore.aria': 'Restore the backup from {when}', 'bk.restore.tip': 'Replaces the current data with this backup. The app backs up the current state first.',
  'bk.dlg.title': 'Restore the backup from {when}?',
  'bk.dlg.body': 'Your current data (Font Lists, Pairings, Tags, favourites, settings) will be replaced by this backup. Font Atlas backs up the current state first, so you can go back. Fonts are not changed or deleted.',
  'bk.dlg.restart': 'You need to reopen Font Atlas after restoring.',
  'bk.dlg.ok': 'Restore', 'bk.dlg.cancel': 'Cancel',
  'bk.restored': 'Restored. Reopen Font Atlas to use the restored data.',
  'bk.err.busy': 'Something else is running: try again later', 'bk.err.not_found': 'That backup was not found', 'bk.err.io': 'Could not write or read: check free space and try again', 'bk.err.other': 'Backup error ({code})',
};
