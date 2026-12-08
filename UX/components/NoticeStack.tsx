import { useEffect, useId, useRef } from 'react';
import { Toaster, toast } from 'sonner';
import { NoteMark } from './ui/noteMark';
import { useNoticeStore, type Notice, type NoticeStore } from '../store/notices';
import { t } from '../i18n';
import { useToastAnchor } from './toastAnchor';

export const NOTICE_TTL_MS = 8000;
const MAX_VISIBLE = 3;
/** Giữa-dưới vùng nội dung (xem toastAnchor): góc dưới phải để dành cho nút chữ mẫu. */
const TOAST_BOTTOM = 'var(--toast-bottom, 16px)';
let serial = 0;

function Body({ n, dismiss }: { n: Notice; dismiss(id: number): void }): React.JSX.Element {
  return (
    <div className={`fa-toast ${n.kind}`} role={n.kind === 'error' ? 'alert' : 'status'}>
      <span className="fa-toast-text">{n.text}</span>
      {n.detail && <NoteMark kind="info" inline testId="notice-detail" text={n.detail} />}
      {n.action && <button type="button" onClick={() => { n.action!.run(); dismiss(n.id); }}>{n.action.label}</button>}
      {n.action2 && <button type="button" onClick={() => { n.action2!.run(); dismiss(n.id); }}>{n.action2.label}</button>}
      <button type="button" aria-label={t('notice.dismiss')} onClick={() => dismiss(n.id)}>×</button>
    </div>
  );
}

/** Store giữ danh sách thông báo; Sonner lo xếp chồng, xoè khi rê, đồng hồ (dừng khi rê hoặc app khuất) và hiệu ứng. */
export function NoticeStack({ store = useNoticeStore }: { store?: NoticeStore }): React.JSX.Element {
  const notices = store(s => s.notices);
  const dismiss = store(s => s.dismiss);
  const toasterId = useId();
  useToastAnchor(notices.length > 0);
  // Chỗ đứng của một thông báo: cùng `key` = cùng một việc ⇒ giữ nguyên toast, chỉ đổi nội dung.
  const shown = useRef(new Map<string, { sid: string; notice: Notice }>());
  const latest = useRef(notices); latest.current = notices;
  const frame = useRef<number | null>(null);
  const sync = () => {
    const live = new Set<string>();
    for (const n of latest.current) {
      // Cùng việc (`key`) hoặc cùng nội dung = cùng một chỗ đứng.
      const slot = n.key ? `key:${n.key}` : `${n.kind}:${n.text}`;
      live.add(slot);
      const cur = shown.current.get(slot);
      if (cur?.notice === n) continue;
      const sid = cur?.sid ?? `fa-notice-${++serial}`;
      shown.current.set(slot, { sid, notice: n });
      // Chỉ báo về store khi toast này còn đứng ở chỗ đó (gỡ do chính mình thì thôi).
      const gone = () => { if (shown.current.get(slot)?.sid === sid) dismiss(n.id); };
      toast.custom(() => <Body n={n} dismiss={dismiss} />, {
        id: sid, toasterId, unstyled: true,
        duration: n.kind === 'error' ? Infinity : n.ttlMs ?? NOTICE_TTL_MS,
        onAutoClose: gone, onDismiss: gone,
      });
    }
    for (const [slot, { sid }] of shown.current) if (!live.has(slot)) { shown.current.delete(slot); toast.dismiss(sid); }
  };
  const syncRef = useRef(sync); syncRef.current = sync;
  // Chỉ đưa sang Sonner ở nhịp vẽ: Sonner gỡ toast bằng requestAnimationFrame, nên khi cửa sổ bị ẩn (không có khung hình)
  // mà vẫn dựng thì toast đã đóng sẽ dồn lại. Không có khung hình = không dựng gì; có lại = dựng đúng những gì store còn giữ.
  useEffect(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(() => { frame.current = null; syncRef.current(); });
  }, [notices]);
  useEffect(() => () => { if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; } }, []);
  useEffect(() => { const m = shown.current; return () => { const ids = [...m.values()].map(v => v.sid); m.clear(); ids.forEach(id => toast.dismiss(id)); }; }, []);
  return (
    <Toaster id={toasterId} className="fa-notices" position="bottom-center" visibleToasts={MAX_VISIBLE} gap={8}
      offset={{ bottom: TOAST_BOTTOM }} mobileOffset={{ bottom: TOAST_BOTTOM, right: 16, left: 16 }} containerAriaLabel={t('notice.region')}
      style={{ '--width': 'min(360px, calc(100vw - 32px))' } as React.CSSProperties} />
  );
}
