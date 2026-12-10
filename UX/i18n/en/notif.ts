import type { NOTIF_I18N } from '../notif';

export const NOTIF_EN: Record<keyof typeof NOTIF_I18N, string> = {
  'notif.title': 'Notifications',
  'notif.button': 'Notifications',
  'notif.buttonN': 'Notifications: {n} unread',
  'notif.empty': 'Nothing needs your attention',
  'notif.action': 'Needs attention · {n}',
  'notif.done': 'Done',
  'notif.readAll': 'Mark all read',
  'notif.clearAll': 'Clear all',
  'notif.nothingUnread': 'Nothing unread',
  'notif.clearDone': 'Clear done',
  'notif.remove': 'Dismiss notification: {title}',
  'notif.now': 'just now',
  'notif.min': '{n} min',
  'notif.hour': '{n} h',
  'notif.day': '{n} d',
  'notif.unread': 'Unread',
};
