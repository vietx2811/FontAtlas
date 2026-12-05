import { useEffect, useRef, useState } from 'react';
import type { FamilyCardDto } from '../../bindings';
import { Tooltip } from '../../components/ui/Tooltip';
import { NoteMark } from '../../components/ui/noteMark';
import { formatNumber, t, useLocale } from '../../i18n';
import { CmdError } from '../../api/types';
import { defaultStyleIndex, useHoverScrub } from './useHoverScrub';
import type { PreviewFont, PreviewSource } from './familyPreview';
import { bucketFor, previewBox } from './types';
import './libraryGrid.css';
import './familyCard.css';
import { LangBadge, viBadgeFromMissing } from './LangBadge';

/** Rê nhanh qua nhiều style: chỉ nạp style con trỏ đã dừng lại. */
export const SCRUB_LOAD_MS = 60;

type Props = {
  card: FamilyCardDto; preview: PreviewSource; sample?: string;
  /** Hàng thông tin thứ 2 (giấy phép): khi đang lọc theo giấy phép hoặc bật trường đó trong View. */
  showLicense?: boolean; active?: boolean;
  /** Cùng cỡ với thẻ kiểu đơn trong lưới. */
  boxHeight?: number; fontSize?: number;
  /** Family chỉ 1 kiểu hiện như thẻ đơn: nhãn định dạng của face đó (FamilyCardDto không mang đường dẫn file). */
  loadFormat?: (card: FamilyCardDto) => Promise<string | null>;
  onOpen?(card: FamilyCardDto): void;
  onToggleFavorite?(card: FamilyCardDto): void;
  /** Thư viện: bật/tắt cả họ; Google chưa tải: tải rồi bật. */
  onToggleActive?(card: FamilyCardDto): void;
};

export function FamilyCard({ card, preview, sample, showLicense = false, boxHeight, fontSize, loadFormat, active = card.availability === 'active', onOpen, onToggleFavorite, onToggleActive }: Props): React.JSX.Element {
  useLocale();
  const def = defaultStyleIndex(card.styles, card.previewStyle);
  const scrub = useHoverScrub(card.styles.length, def);
  const style = card.styles[scrub.index];
  // Font và lỗi gắn với khoá họ: thẻ được tái sử dụng cho họ khác không bao giờ hiện font của họ cũ.
  const [loaded, setLoaded] = useState<{ key: string; font: PreviewFont } | null>(null);
  const [failed, setFailed] = useState<{ key: string; why: 'offline' | 'none' } | null>(null);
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

  const cloud = card.availability === 'notDownloaded';
  const activeLabel = t(cloud ? 'fam.get' : active ? 'fam.off' : 'fam.on');
  const single = card.styleCount < 2;
  const [format, setFormat] = useState<{ id: string; value: string | null } | null>(null);
  const formatId = `${card.key.source}:${card.family}`;
  useEffect(() => {
    if (!single || !loadFormat) return;
    let alive = true;
    loadFormat(card).then(value => { if (alive) setFormat({ id: formatId, value }); }, () => {});
    return () => { alive = false; };
  }, [single, loadFormat, formatId]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownFormat = single && loadFormat && format?.id === formatId ? format.value : null;
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };

  const source = card.key.source;
  // Khung, chữ mẫu, hàng meta và nút ★ dùng chung lớp với thẻ kiểu đơn (libraryGrid.css); riêng family có badge số kiểu và mép xếp chồng.
  return (
    <div className="fa-cell fa-fam" role="group" tabIndex={0} aria-label={card.family} data-testid="family-card" data-stack={card.styleCount > 1 || undefined} data-active={active || undefined} data-review={card.licenseReview || undefined} style={{ height: boxHeight }}
      onPointerMove={scrub.onPointerMove} onPointerLeave={() => scrub.reset()}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) scrub.reset(); }}
      onClick={() => onOpen?.(card)}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); scrub.step(e.key === 'ArrowRight' ? 1 : -1); }
        else if (e.key === 'Enter') { e.preventDefault(); onOpen?.(card); }
      }}>
      {card.licenseReview && <NoteMark className="fa-fam-review" testId="family-review" text={t('fam.review', { license: card.license })} />}
      {onToggleFavorite && (
        <Tooltip label={t('fam.fav')}>
          <button type="button" className="fa-star" aria-label={t('fam.fav')} aria-pressed={card.isFavorite} data-testid="family-favorite" onClick={stop(() => onToggleFavorite(card))}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill={card.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
          </button>
        </Tooltip>
      )}
      <div className="fa-spec">
        <div className="fa-fam-preview" data-testid="family-preview" data-loaded={font?.family ?? ''}
          style={{ fontSize,
            // Cùng độ hạ chữ mẫu như thẻ kiểu đơn trong lưới (FaceCell: translateY 14% hộp xem trước).
            ...(fontSize ? { transform: `translateY(${(previewBox(bucketFor(fontSize), fontSize).height * 0.14).toFixed(1)}px)` } : {}),
            ...(font ? { fontFamily: `"${font.family}", var(--font-ui)`, fontWeight: font.weight ?? 400, fontStyle: font.italic ? 'italic' : 'normal' } : {}) }}>
          {error
            ? <span className="fa-spec-error" data-testid="family-error">{t(error === 'offline' ? 'fam.offline' : 'fam.noPreview')}</span>
            : sample || t('fam.sample')}
        </div>
      </div>
      {card.styles.length > 1 && (
        <>
          <div className="fa-fam-ticks" aria-hidden="true">{card.styles.map((_, i) => <i key={i} data-on={i === scrub.index || undefined} />)}</div>
          <button type="button" className="fa-fam-step prev" aria-label={t('fam.prev')} onClick={stop(() => scrub.step(-1))}>‹</button>
          <button type="button" className="fa-fam-step next" aria-label={t('fam.next')} onClick={stop(() => scrub.step(1))}>›</button>
        </>
      )}
      <div className="fa-meta">
        {onToggleActive ? (
          <Tooltip label={activeLabel}>
            <button type="button" className="fa-state" aria-label={activeLabel} aria-pressed={cloud ? undefined : active} data-testid="family-active" onClick={stop(() => onToggleActive(card))} onKeyDown={e => e.stopPropagation()}>
              {cloud
                ? <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>
                : <span className="fa-dot" data-scope={active ? 'session' : 'off'} />}
            </button>
          </Tooltip>
        ) : <span className="fa-state" aria-hidden="true"><span className="fa-dot" data-scope={active ? 'session' : 'off'} /></span>}
        <span className="fa-name"><b>{card.family}</b> <span className="fa-fam-style" data-testid="family-style" aria-live="polite">{style?.name}</span></span>
        {single
          ? shownFormat && <Tooltip label={t('cell.format', { format: shownFormat })}><span className="fa-fmt" data-testid="family-format">{shownFormat}</span></Tooltip>
          : (
            <Tooltip label={t('fam.styles', { n: card.styleCount })}>
            <span className="fa-fmt fa-fam-count" data-testid="family-count">
              <svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" /></svg>
              {formatNumber(card.styleCount)}
            </span>
          </Tooltip>
          )}
        {card.viMissing !== null && <LangBadge badge={viBadgeFromMissing(card.viMissing)} />}
        {source !== 'library' && <Tooltip label={t(source === 'google' ? 'fam.src.google' : 'fam.src.adobe')}><span className="fa-fmt" data-testid="family-source">{source === 'google' ? 'G' : 'Ad'}</span></Tooltip>}
      </div>
      {showLicense && (
        <div className="fa-meta fa-meta2">
          <Tooltip label={t('fam.license.tip', { license: card.license })}><span className="fa-fmt" data-testid="family-license" tabIndex={0}>{card.license}</span></Tooltip>
        </div>
      )}
    </div>
  );
}
