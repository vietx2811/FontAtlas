import type { MockOptions } from './mock';

/** Dev (mock): `#update=0.9.2` giả một bản mới có ghi chú vi/en để xem thông báo và lớp phủ ghi chú. */
export function devUpdate(o: MockOptions): MockOptions {
  const v = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.hash.replace(/^#/, '')).get('update') : null;
  if (!v) return o;
  const notes = '## Ti\u1ebfng Vi\u1ec7t\n\n### Sua loi\n- Nut loc tren thanh cong cu: nen hover khop chieu cao nut.\n- The dang loc nam o **chan** bang loc.\n\n## English\n\n### Fixes\n- Toolbar filter buttons: the hover background now matches the button height.\n- Selected tags sit in the **footer** of the filter panel; the content no longer jumps.\n\n### New\n- Update notification with release notes: install now or skip.\n';
  return { ...o, update: { ...o.update, version: v, found: true, notes, date: '2026-12-11T06:00:00Z' } };
}
