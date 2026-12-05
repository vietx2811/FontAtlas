import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Api } from '../../api';
import type { AiClientDto, AiPresenceDto } from '../../bindings';
import { getLocale, t, type I18nKey } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { requestSettingsGroup } from '../settings/groupRequest';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import './aiPresence.css';

const HOLD_MS = 1500; // đa số lượt gọi xong < 200 ms: giữ nháy đủ lâu để thấy
const toolName = (code: string): string => {
  const key = `aip.tool.${code}` as I18nKey;
  const s = t(key);
  return s === key ? code : s;
};
/** Hai chữ để phân biệt các app trùng chữ đầu: "Claude Code" → Cc, "Cursor" → Cu. (DTO chưa có icon của .app.) */
export function initials(name: string): string {
  const [a = '', b] = name.trim().split(/\s+/);
  return (a[0] ?? '?').toUpperCase() + (b ? b[0] : a[1] ?? '').toLowerCase();
}
function ago(at: number, now: number): string {
  const s = Math.max(0, now / 1000 - at);
  if (s < 60) return t('aip.now');
  if (s < 3600) return t('aip.minAgo', { n: Math.floor(s / 60) });
  if (s < 86400) return t('aip.hourAgo', { n: Math.floor(s / 3600) });
  return new Date(at * 1000).toLocaleDateString(getLocale() === 'en' ? 'en-US' : 'vi-VN');
}

/** Ảnh chụp mới nhất + `active`: đang gọi tool, hoặc số lượt vừa tăng (giữ ≥1,5 s). Bản chạy chưa có lệnh thì im lặng. */
function usePresence(api: Api): { clients: AiClientDto[]; active: boolean } {
  const [p, setP] = useState<AiPresenceDto>({ busy: false, clients: [] });
  const [held, setHeld] = useState(false);
  const calls = useRef<Map<string, number> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    let alive = true; let off: (() => void) | undefined; let pushed = false;
    calls.current = null;
    const take = (next: AiPresenceDto) => {
      const prev = calls.current;
      const bumped = !!prev && next.clients.some(c => c.calls > (prev.get(`${c.kind}:${c.name}`) ?? 0));
      calls.current = new Map(next.clients.map(c => [`${c.kind}:${c.name}`, c.calls]));
      setP(next);
      if (bumped || next.busy) {
        setHeld(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setHeld(false), HOLD_MS);
      }
    };
    void (async () => {
      try {
        off = await api.aiPresenceSubscribe(next => { if (alive) { pushed = true; take(next); } });
        if (!alive) { off(); return; }
        const first = await api.aiPresence();
        if (alive && !pushed) take(first); // sự kiện đến trước thì mới hơn ảnh chụp đầu
      } catch { /* chưa có lệnh: ẩn chỉ báo */ }
    })();
    return () => { alive = false; clearTimeout(timer.current); off?.(); };
  }, [api]);
  return { clients: p.clients.filter(c => c.open), active: p.busy || held };
}

/**
 * Chỉ báo AI ở góc dưới trái: chỉ hiện khi có app AI đang nối. Rỗi = chấm rỗng; đang làm việc = chấm đặc + nháy
 * (reduced-motion: không nháy, chấm to và đậm hơn). Bấm mở danh sách: tên, lệnh gần nhất, bao lâu trước.
 */
export function AiPresence({ api }: { api: Api }): React.JSX.Element | null {
  const { clients, active } = usePresence(api);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: 0, bottom: 0 });
  const id = useId();
  const shown = open && clients.length > 0;
  useEffect(() => { if (!clients.length) setOpen(false); }, [clients.length]);
  useEffect(() => {
    if (!shown) return;
    const tick = setInterval(() => setNow(Date.now()), 15000);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    const out = (e: PointerEvent) => { const el = e.target as Node; if (!root.current?.contains(el) && !pop.current?.contains(el)) setOpen(false); };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', out, true);
    return () => { clearInterval(tick); document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', out, true); };
  }, [shown]);
  if (!clients.length) return null;
  const names = clients.map(c => c.name).join(', ');
  const label = t(active ? 'aip.busy' : 'aip.open', { names });
  const settings = () => {
    setOpen(false);
    requestSettingsGroup('ai');
    useUiStore.getState().setSettingsOpen(true);
  };
  return (
    <div ref={root} className="fa-aip">
      <Tooltip label={label}>
        <button ref={trigger} type="button" className="fa-iconbtn fa-aip-btn" data-busy={active || undefined} aria-label={label} aria-expanded={shown} aria-controls={shown ? id : undefined}
          onClick={() => {
            const r = trigger.current!.getBoundingClientRect();
            setAt({ left: r.left, bottom: window.innerHeight - r.top + 8 });
            setNow(Date.now()); setOpen(o => !o);
          }}>
          <Icon name="spark" />
          <span className="fa-aip-dot" aria-hidden="true" />
        </button>
      </Tooltip>
      {shown && createPortal(
        <div ref={pop} style={at} id={id} className="fa-aip-pop" role="group" aria-label={t('aip.title')}>
          <ul>
            {clients.map(c => (
              <li key={`${c.kind}:${c.name}`}>
                <span className="fa-aip-ava" data-kind={c.kind} aria-hidden="true">{initials(c.name)}</span>
                <span className="fa-aip-name">{c.name}</span>
                {/* key theo nội dung: đổi trạng thái thì chữ mới mờ dần vào */}
                {(when => <span key={when} className="fa-aip-when">{when}</span>)(c.busy ? t('aip.working') : c.lastUsedAt === null ? t('aip.noCalls') : ago(c.lastUsedAt, now))}
                {c.lastTool && <span key={c.lastTool} className="fa-aip-tool">{toolName(c.lastTool)}{c.lastOk === false && <b> · {t('aip.failed')}</b>}</span>}
              </li>
            ))}
          </ul>
          <button type="button" className="fa-aip-set" onClick={settings}><Icon name="gear" size={14} />{t('aip.settings')}</button>
        </div>, document.body)}
    </div>
  );
}
