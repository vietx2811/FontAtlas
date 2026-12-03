import { useEffect, useRef, useState } from 'react';
import type { FamilyCardDto } from '../../bindings';
import { Tooltip } from '../../components/ui/Tooltip';
import { NoteMark } from '../../components/ui/noteMark';
import { formatNumber, t, useLocale } from '../../i18n';
import { CmdError } from '../../api/types';
import { defaultStyleIndex, useHoverScrub } from './useHoverScrub';
import type { PreviewFont, PreviewSource } from './familyPreview';
import './familyCard.css';

export const FAMILY_TAGS_SHOWN = 2;
/** Rê nhanh qua nhiều style: chỉ nạp style con trỏ đã dừng lại. */
export const SCRUB_LOAD_MS = 60;

export type CardTag = { label: string; hot: boolean; isClass?: boolean };

/** Ưu tiên: tag đang lọc → tag của người dùng → class (hoặc danh mục nguồn khi chưa đo). */
export function cardTags(card: Pick<FamilyCardDto, 'tagIds' | 'class' | 'category'>, tagNames: ReadonlyMap<number, string>, filtered: ReadonlySet<number>): CardTag[] {
  const mine = card.tagIds.filter(id => tagNames.has(id)).sort((a, b) => Number(filtered.has(b)) - Number(filtered.has(a)));
  const out: CardTag[] = mine.map(id => ({ label: tagNames.get(id)!, hot: filtered.has(id) }));
  const cls = card.class ?? card.category;
  if (cls) out.push({ label: cls.charAt(0).toUpperCase() + cls.slice(1), hot: false, isClass: true });
  return out;
}

type Props = {
  card: FamilyCardDto; preview: PreviewSource; sample?: string;
  tagNames?: ReadonlyMap<number, string>; filteredTags?: ReadonlySet<number>;
  /** Chỉ hiện giấy phép khi đang lọc theo giấy phép. */
  showLicense?: boolean; active?: boolean;
  onOpen?(card: FamilyCardDto): void;
  onToggleFavorite?(card: FamilyCardDto): void;
  /** Thư viện: bật/tắt cả họ; Google chưa tải: tải rồi bật. */
  onToggleActive?(card: FamilyCardDto): void;
};

const NO_NAMES: ReadonlyMap<number, string> = new Map();
const NO_FILTER: ReadonlySet<number> = new Set();

export function FamilyCard({ card, preview, sample, tagNames = NO_NAMES, filteredTags = NO_FILTER, showLicense = false, active = card.availability === 'active', onOpen, onToggleFavorite, onToggleActive }: Props): React.JSX.Element {
  useLocale();
  const def = defaultStyleIndex(card.styles, card.previewStyle);
  const scrub = useHoverScrub(card.styles.length, def);
  const style = card.styles[scrub.index];
  // Font và lỗi gắn với khoá họ: thẻ được tái sử dụng cho họ khác không bao giờ hiện font của họ cũ.
  const [loaded, setLoaded] = useState<{ key: string; font: PreviewFont } | null>(null);
  const [failed, setFailed] = useState<{ key: string; why: 'offline' | 'none' } | null>(null);
  const [open, setOpen] = useState(false);
  const keyId = `${card.key.source}\u0000${card.key.family}`;
  const font = loaded?.key === keyId ? loaded.font : null;
  const error = failed?.key === keyId ? failed.why : null;

  const shownKey = useRef('');
  useEffect(() => {
    let alive = true;
    const load = () => {
      // Giữ font cũ (và quyền giữ nó) cho tới khi font mới sẵn sàng: không chớp khi lướt.
      preview(card, scrub.index).then(
        f => {
          if (!alive) { f?.release?.(); return; }
          if (f) { setLoaded({ key: keyId, font: f }); setFailed(null); } else if (f === null) setFailed({ key: keyId, why: 'none' });
        },
        e => { if (alive) setFailed({ key: keyId, why: e instanceof CmdError && e.code === 'offline' ? 'offline' : 'none' }); },
      );
    };
    const sameCard = shownKey.current === keyId;
    shownKey.current = keyId;
    const timer = sameCard && scrub.scrubbing ? setTimeout(load, SCRUB_LOAD_MS) : null;
    if (timer === null) load();
    return () => { alive = false; if (timer !== null) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyId, scrub.index, preview]);
  // Trả font CŨ chỉ sau khi font mới đã lên màn hình (hoặc khi thẻ bị gỡ).
  useEffect(() => () => loaded?.font.release?.(), [loaded]);

  const tags = cardTags(card, tagNames, filteredTags);
  const shown = tags.slice(0, FAMILY_TAGS_SHOWN);
  const rest = tags.length - shown.length;
  const cloud = card.availability === 'notDownloaded';
  const viMissing = card.vi === 'partial' || card.vi === 'none';
  const activeLabel = t(cloud ? 'fam.get' : active ? 'fam.off' : 'fam.on');
  const chip = (x: CardTag, focusable = false) => {
    const el = <span key={x.label} className="fa-fam-tag" data-hot={x.hot || undefined} tabIndex={focusable || x.isClass ? 0 : undefined}>{x.label}</span>;
    return x.isClass ? <Tooltip key={x.label} label={t('fam.class.tip', { name: x.label })}>{el}</Tooltip> : el;
  };
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };

  return (
    <div className="fa-fam" role="group" tabIndex={0} aria-label={card.family} data-testid="family-card" data-active={active || undefined} data-review={card.licenseReview || undefined}
      onPointerMove={scrub.onPointerMove} onPointerLeave={() => { scrub.reset(); setOpen(false); }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { scrub.reset(); setOpen(false); } }}
      onClick={() => onOpen?.(card)}
      onKeyDown={e => {
        if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); return; }
        if (e.target !== e.currentTarget) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); scrub.step(e.key === 'ArrowRight' ? 1 : -1); }
        else if (e.key === 'Enter') { e.preventDefault(); onOpen?.(card); }
      }}>
      {card.licenseReview && <NoteMark className="fa-fam-review" testId="family-review" text={t('fam.review', { license: card.license })} />}
      <div className="fa-fam-head">
        <div className="fa-fam-name">
          <b>{card.family}</b>
          <Tooltip label={t('fam.styles', { n: card.styleCount })}>
            <span className="fa-fam-count" data-testid="family-count">
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" /></svg>
              {formatNumber(card.styleCount)}
            </span>
          </Tooltip>
        </div>
        <div className="fa-fam-style" data-testid="family-style" aria-live="polite">{style?.name}</div>
      </div>
      <div className="fa-fam-icons">
        {onToggleActive && (
          <Tooltip label={activeLabel}>
            <button type="button" className="fa-fam-power" aria-label={activeLabel} aria-pressed={cloud ? undefined : active} data-testid="family-active" onClick={stop(() => onToggleActive(card))}>
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d={cloud ? 'M12 4v11M7 11l5 5 5-5M5 20h14' : 'M12 3v8M6.3 7a8 8 0 1 0 11.4 0'} /></svg>
            </button>
          </Tooltip>
        )}
        {onToggleFavorite && (
          <Tooltip label={t('fam.fav')}>
            <button type="button" aria-label={t('fam.fav')} aria-pressed={card.isFavorite} data-testid="family-favorite" onClick={stop(() => onToggleFavorite(card))}>
              <svg viewBox="0 0 24 24" aria-hidden="true" fill={card.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
            </button>
          </Tooltip>
        )}
      </div>
      <div className="fa-fam-preview" data-testid="family-preview" data-loaded={font?.family ?? ''}
        style={font ? { fontFamily: `"${font.family}", var(--font-ui)`, fontWeight: font.weight ?? 400, fontStyle: font.italic ? 'italic' : 'normal' } : undefined}>
        {error
          ? <span className="fa-fam-err" data-testid="family-error">{t(error === 'offline' ? 'fam.offline' : 'fam.noPreview')}</span>
          : sample || t('fam.sample')}
      </div>
      {card.styles.length > 1 && (
        <>
          <div className="fa-fam-ticks" aria-hidden="true">{card.styles.map((_, i) => <i key={i} data-on={i === scrub.index || undefined} />)}</div>
          <button type="button" className="fa-fam-step prev" aria-label={t('fam.prev')} onClick={stop(() => scrub.step(-1))}>‹</button>
          <button type="button" className="fa-fam-step next" aria-label={t('fam.next')} onClick={stop(() => scrub.step(1))}>›</button>
        </>
      )}
      <div className="fa-fam-foot">
        {shown.map(x => chip(x))}
        {rest > 0 && <button type="button" className="fa-fam-more" data-testid="family-more" aria-expanded={open} aria-label={t('fam.more', { n: rest })} onClick={stop(() => setOpen(o => !o))}>+{formatNumber(rest)}</button>}
        <span className="fa-fam-right">
          {showLicense && <Tooltip label={t('fam.license.tip', { license: card.license })}><span className="fa-fam-badge" data-testid="family-license" tabIndex={0}>{card.license}</span></Tooltip>}
          {viMissing && <Tooltip label={t('fam.viNo')}><span className="fa-fam-vi">{t('fam.vi')}</span></Tooltip>}
          {card.key.source !== 'library' && <Tooltip label={t(card.key.source === 'google' ? 'fam.src.google' : 'fam.src.adobe')}><span className="fa-fam-badge" data-testid="family-source">{card.key.source === 'google' ? 'G' : 'Ad'}</span></Tooltip>}
        </span>
      </div>
      {open && <div className="fa-fam-pop" data-testid="family-tags-pop" onClick={e => e.stopPropagation()}>{tags.map(x => chip(x, true))}</div>}
    </div>
  );
}
