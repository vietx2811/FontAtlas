import { useEffect, useRef, useState } from 'react';
import type { Api, ClassificationDto, FaceKeyDto } from '../../api';
import { t, type I18nKey } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { useUiStore } from '../../store/ui';
import { TermTip, classTermKey, subclassTermKey } from '../ui/terms';
import { classGloss, classLabel, subclassLabel, traitLabel } from '../main/classLabels';
import { Tooltip } from '../ui/Tooltip';
import { NoteMark } from '../ui/noteMark';
import { signalReason, topSignals } from './classSignals';

const PICKABLE = ['serif', 'slab', 'sans', 'mono', 'script', 'handwriting', 'display', 'blackletter', 'symbol'];
const tr = (key: string, fallback: string): string => { try { return (t as (k: string) => string)(key) || fallback; } catch { return fallback; } };
const KNOWN_SIGNAL_SOURCES = ['measure', 'panose', 'os2_class', 'name', 'cmap', 'post'];
/** Nguồn lạ (backend mới hơn UI) không bao giờ hiện mã thô: nhãn chung, mã chỉ ra console.debug ở dev. */
const signalSource = (s: string) => {
  if (KNOWN_SIGNAL_SOURCES.includes(s)) return tr(`class.signal.${s}`, tr('class.signal.other', ''));
  if (import.meta.env?.DEV) console.debug('[ClassChip] unknown signal source:', s);
  return tr('class.signal.other', '');
};
// Trong tooltip của chip: tên tiếng Anh kèm nghĩa theo ngôn ngữ.
const usageLabel = (u: string) => { const gloss = tr(`class.usage.${u}.gloss`, ''); return gloss ? `${tr(`class.usage.${u}`, u)} (${gloss})` : tr(`class.usage.${u}`, u); };

type Props = { api: Api; face: FaceKeyDto; info: ClassificationDto; onChanged(): void };

/**
 * Chip phân loại ở đầu panel chi tiết: class · subclass, Uncertain → "có lẽ là …", ghi đè qua menu.
 * Dùng với `key={faceKey}` để đổi font thì menu đóng và trạng thái đặt lại.
 */
export function ClassChip({ api, face, info, onChanged }: Props): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // `traits` (Stencil, Rounded…) do backend thêm sau (feat/classify-display-tag): tuỳ chọn, chưa có thì bỏ qua.
  const traits = info.traits ?? [];
  const uncertain = info.class === 'uncertain';
  // Backend chỉ đưa `likely` (Serif/Script, độ chắc ≥ 0.80) cho lớp Uncertain; hiện tên lớp đó + dấu "?" xám, tooltip không ghi phần trăm (chưa hiệu chỉnh).
  const likely = uncertain && info.likely ? info.likely : null;
  const overridden = info.source === 'override';
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
  const close = (refocus: boolean) => { setOpen(false); if (refocus) chip.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const els = items();
    (els.find(e => e.getAttribute('aria-checked') === 'true') ?? els[0])?.focus();
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const act = async (fn: () => Promise<void>) => {
    close(true);
    try {
      await fn();
    } catch (e) {
      useNoticeStore.getState().push({ kind: 'error', text: t('class.error', { msg: e instanceof Error ? e.message : String(e) }) });
      return;
    }
    useUiStore.getState().bumpLibrary(true); // lưới và facet đang lọc theo class phải đọc lại
    onChanged();
  };
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === 'Tab') { close(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const els = items(); const i = els.indexOf(document.activeElement as HTMLElement);
    els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
  };

  // tag do người gắn trên Google Fonts: không có độ chắc hay tín hiệu đo, chỉ nói nguồn và số đo của máy
  const google = info.source === 'google';
  const fromGoogle = google ? t('gft.class', { label: info.autoClass ? classLabel(info.autoClass) : '—' }) : '';
  const tip = [
    ...(google ? [fromGoogle] : [
      t('class.tip.conf', { pct: Math.round(info.confidence * 100) }),
      ...topSignals(info.signals).map(s => `${s.key ? '' : `${signalSource(s.source)}: `}${signalReason(s)} → ${classLabel(s.vote)}`),
    ]),
    traits.length ? traits.map(traitLabel).join(', ') : '',
    info.usage.length ? t('class.tip.usage', { usage: info.usage.map(usageLabel).join(', ') }) : '',
  ].filter(Boolean).join(' · ');
  const spoken = [likely ? t('class.likely', { label: classLabel(likely) }) : classLabel(info.class), !likely && uncertain && info.candidate ? t('class.maybe', { label: classLabel(info.candidate) }) : info.subclass ? subclassLabel(info.subclass) : ''].filter(Boolean).join(', ');
  return (
    <div className="fa-class" ref={root} data-testid="class-wrap">
      <Tooltip label={tip}>
        <button ref={chip} type="button" className="fa-class-chip" data-testid="class-chip" data-uncertain={uncertain} aria-haspopup="menu" aria-expanded={open} aria-label={`${spoken} — ${t('class.menu')}`} onClick={() => setOpen(v => !v)}>
          <TermTip term={classTermKey(likely ?? info.class)}><span className="c" data-term={classTermKey(likely ?? info.class)}>{classLabel(likely ?? info.class)}</span></TermTip>
          {!likely && uncertain && info.candidate && <span className="m">{t('class.maybe', { label: classLabel(info.candidate) })}</span>}
          {traits.map(x => <span key={x} className="m">· {traitLabel(x)}</span>)}
          {!uncertain && info.subclass && <TermTip term={subclassTermKey(info.subclass)}><span className="m" data-term={subclassTermKey(info.subclass)}>· {subclassLabel(info.subclass)}</span></TermTip>}
        </button>
      </Tooltip>
      {likely && <NoteMark inline kind="info" glyph="?" testId="class-likely" text={t('class.likely', { label: classLabel(likely) })} />}
      {!uncertain && info.secondary && <NoteMark inline kind="info" testId="class-secondary" text={t('class.secondary', { label: [classLabel(info.secondary.class), info.secondary.subclass ? subclassLabel(info.secondary.subclass) : ''].filter(Boolean).join(' · ') })} />}
      {google && <NoteMark inline kind="info" testId="class-google" text={fromGoogle} />}
      {overridden && <Tooltip label={t('class.machine', { label: info.autoClass ? classLabel(info.autoClass) : '—' })}><span className="fa-class-edited" tabIndex={0}>{t('class.edited')}</span></Tooltip>}
      {open && <div ref={menu} role="menu" aria-label={t('class.menu')} className="fa-class-menu" onKeyDown={onMenuKey}>
        {PICKABLE.map(c => <button key={c} type="button" role="menuitemradio" aria-checked={info.class === c} data-current={info.class === c} onClick={() => void act(() => api.setClassificationOverride({ face, class: c, subclass: null }))}>{classLabel(c)}<small>{classGloss(c)}</small></button>)}
        {overridden && <button type="button" role="menuitem" className="auto" onClick={() => void act(() => api.clearClassificationOverride(face))}>{t('class.auto')}</button>}
      </div>}
    </div>
  );
}
