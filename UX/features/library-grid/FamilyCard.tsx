import { useEffect, useRef, useState } from 'react';
import type { FamilyCardDto } from '../../bindings';
import { Tooltip } from '../../components/ui/Tooltip';
import { NoteMark } from '../../components/ui/noteMark';
import { formatNumber, t, useLocale } from '../../i18n';
import { CmdError } from '../../api/types';
import { defaultStyleIndex, useHoverScrub } from './useHoverScrub';
import type { PreviewFont, PreviewSource } from './familyPreview';
import { useStylePreload } from './useStylePreload';
import { familyStops, variationOf } from './familyStops';
import { useCardFields } from '../../store/cardFields';
import './libraryGrid.css';
import './familyCard.css';
import { CardTagChips, cardTags, FAMILY_TAGS_SHOWN, licenseLabel, ClassChip, type CardTag } from './cardParts';
import { GreyMissing } from './missingGlyphs';
import { ScriptNote, SomeStylesNote } from './ScriptNote';
import { sampleSetOf } from '../../i18n/sampleSets';
import { LangMissingNote, viBadgeFromMissing } from './LangBadge';

export { cardTags, FAMILY_TAGS_SHOWN, type CardTag };

/** Rê nhanh qua nhiều style: chỉ nạp style con trỏ đã dừng lại. */
export const SCRUB_LOAD_MS = 60;
/** Mờ chuyển giữa hai style. */
export const STYLE_FADE_MS = 120;
const fontStyleOf = (f: PreviewFont): React.CSSProperties => ({ fontFamily: `"${f.family}", var(--font-ui)`, fontWeight: f.weight ?? 400, fontStyle: f.italic ? 'italic' : 'normal' });
const fontId = (f: PreviewFont) => `${f.family} ${f.weight ?? ''} ${f.italic}`;

type Props = {
  card: FamilyCardDto; preview: PreviewSource; sample?: string;
  tagNames?: ReadonlyMap<number, string>; filteredTags?: ReadonlySet<number>;
  /** Giấy phép ở chân thẻ: khi đang lọc theo giấy phép hoặc bật trường đó trong View. */
  /** Ngôn ngữ mẫu đang chọn (mã Hyperglot); chỉ `vie` có dữ liệu thiếu ký tự trên thẻ family. */ lang?: string; active?: boolean;
  /** Cùng cỡ với thẻ kiểu đơn trong lưới. */
  boxHeight?: number; fontSize?: number;
  /** Family chỉ 1 kiểu hiện như thẻ đơn: nhãn định dạng của face đó (FamilyCardDto không mang đường dẫn file). */
  loadFormat?: (card: FamilyCardDto) => Promise<string | null>;
  onOpen?(card: FamilyCardDto): void;
  onToggleFavorite?(card: FamilyCardDto): void;
  /** Thư viện: bật/tắt cả họ; Google chưa tải: tải rồi bật. */
  onToggleActive?(card: FamilyCardDto): void;
  /** Dấu trạng thái nguồn trực tuyến (thay nhãn nguồn khi cả lưới cùng một nguồn). */
  mark?: React.ReactNode;
  /** Lưới đang lướt nhanh: chưa xin mẫu chữ. */
  defer?: boolean;
  /** Thẻ nằm trong khung nhìn: mẫu chữ tải trước thẻ dự phòng. */
  inView?: boolean;
};

const NO_NAMES: ReadonlyMap<number, string> = new Map();
const NO_FILTER: ReadonlySet<number> = new Set();

export function FamilyCard({ card, preview, sample, tagNames = NO_NAMES, filteredTags = NO_FILTER, boxHeight, fontSize, loadFormat, lang, mark, defer, inView, active = card.availability === 'active', onOpen, onToggleFavorite, onToggleActive }: Props): React.JSX.Element {
  useLocale();
  const fields = useCardFields(s => s.fields);
  const compact = useCardFields(s => s.density === 'compact');
  const def = defaultStyleIndex(card.styles, card.previewStyle);
  const { stops, at } = familyStops(card.styles, def);
  const scrub = useHoverScrub(stops.length, at);
  const stopNow = stops[scrub.index];
  const si = scrub.scrubbing && stopNow ? stopNow.si : def;
  const style = card.styles[si];
  // Lúc nghỉ hiện đúng style mặc định; đang rê thì theo điểm rê (có thể là một instance của file biến).
  const styleName = scrub.scrubbing ? stopNow?.name : style?.name;
  const coords = (scrub.scrubbing ? stopNow?.coords : style?.coords) ?? [];
  // Font và lỗi gắn với khoá họ: thẻ được tái sử dụng cho họ khác không bao giờ hiện font của họ cũ.
  const [loaded, setLoaded] = useState<{ key: string; font: PreviewFont } | null>(null);
  const [failed, setFailed] = useState<{ key: string; why: 'offline' | 'none' } | null>(null);
  const keyId = `${card.key.source}\u0000${card.key.family}`;
  const font = loaded?.key === keyId ? loaded.font : null;
  const error = failed?.key === keyId ? failed.why : null;

  const warm = useStylePreload(card, preview, keyId, si);
  const variation = variationOf(coords);
  // Style vừa rời: giữ thêm một nhịp làm lớp mờ dần phía trên.
  const [ghost, setGhost] = useState<{ key: string; font: PreviewFont } | null>(null);
  const last = useRef<{ key: string; font: PreviewFont } | null>(null);
  useEffect(() => {
    const prev = last.current; last.current = loaded;
    // Cùng một file biến thể thì trục tự chạy (CSS), không cần lớp mờ.
    if (!loaded || !prev || prev.key !== loaded.key || fontId(prev.font) === fontId(loaded.font) || (!!variation && prev.font.family === loaded.font.family)) { setGhost(null); return; }
    setGhost(prev);
    const id = setTimeout(() => setGhost(null), STYLE_FADE_MS);
    return () => clearTimeout(id);
  }, [loaded]);

  const shownKey = useRef('');
  useEffect(() => {
    if (defer) return;
    let alive = true;
    const gone = new AbortController();
    const load = () => {
      // Giữ font cũ (và quyền giữ nó) cho tới khi font mới sẵn sàng: không chớp khi lướt.
      preview(card, si, { signal: gone.signal, urgent: scrub.scrubbing || inView || undefined }).then(
        f => {
          if (!alive) { f?.release?.(); return; }
          if (f) { setLoaded({ key: keyId, font: f }); setFailed(null); } else if (f === null) setFailed({ key: keyId, why: 'none' });
        },
        e => { if (alive) setFailed({ key: keyId, why: e instanceof CmdError && e.code === 'offline' ? 'offline' : 'none' }); },
      );
    };
    const sameCard = shownKey.current === keyId;
    shownKey.current = keyId;
    const timer = sameCard && scrub.scrubbing && !warm.isWarm(si) ? setTimeout(load, SCRUB_LOAD_MS) : null;
    if (timer === null) load();
    return () => { alive = false; gone.abort(); if (timer !== null) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyId, si, preview, defer]);
  // Trả font CŨ chỉ sau khi font mới đã lên màn hình (hoặc khi thẻ bị gỡ).
  useEffect(() => () => loaded?.font.release?.(), [loaded]);

  const cloud = card.availability === 'notDownloaded';
  const total = card.styleCount;
  const nOn = active ? total : Math.min(total, card.styles.filter(s => s.availability === 'active').length);
  const dotState: 'all' | 'some' | 'none' = nOn >= total && total > 0 ? 'all' : nOn > 0 ? 'some' : 'none';
  const actionLabel = t(cloud ? 'fam.get' : active ? 'fam.off' : 'fam.on');
  const stateTip = cloud ? '' : dotState === 'none' ? t('fam.dot.none', { total }) : t('fam.dot.n', { n: nOn, total });
  const activeLabel = actionLabel;
  // Họ chỉ 1 kiểu hiện như thẻ đơn: không số kiểu, không lướt kiểu; nhãn định dạng của face đó.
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
  const tags = cardTags(card, tagNames, filteredTags);
  const source = card.key.source;

  const styleCount = !single && (
            <Tooltip label={t('fam.styles', { n: card.styleCount })}>
              <span className="fa-fam-count" data-testid="family-count">
                {!compact && <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" /></svg>}
                {compact ? t('fam.moreStyles', { n: formatNumber(card.styleCount - 1) }) : formatNumber(card.styleCount)}
              </span>
            </Tooltip>
            );
  const cls = tags.find(x => x.isClass);
  return (
    <div className="fa-fam" role="group" tabIndex={0} aria-label={card.family} data-testid="family-card" data-density={compact ? 'compact' : 'comfortable'} data-stack={single ? undefined : card.styleCount > 2 ? '2' : '1'} data-active={active || undefined} style={{ height: boxHeight }}
      onPointerEnter={warm.start} onPointerMove={scrub.onPointerMove} onPointerLeave={() => { scrub.reset(); warm.stop(); }}
      onFocus={warm.start} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { scrub.reset(); warm.stop(); } }}
      onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button')) onOpen?.(card); }}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return;
        // ←/→ thuộc về lưới (chuyển vùng chọn); lướt kiểu là ⌥←/⌥→.
        if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); scrub.step(e.key === 'ArrowRight' ? 1 : -1); }
        else if (e.key === 'Enter') { e.preventDefault(); onOpen?.(card); }
      }}>
      <div className="fa-fam-head">
        <div className="fa-fam-name">
        {onToggleActive ? (
          <Tooltip label={stateTip ? `${actionLabel} · ${stateTip}` : actionLabel}>
            <button type="button" className="fa-state" aria-label={activeLabel} aria-pressed={cloud ? undefined : dotState === 'all' ? true : dotState === 'some' ? 'mixed' : false} data-state={dotState} data-testid="family-active" onClick={stop(() => onToggleActive(card))} onKeyDown={e => e.stopPropagation()}>
              {cloud
                ? <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>
                : <span className="fa-dot" data-scope={dotState === 'all' ? 'session' : dotState === 'some' ? 'some' : 'off'} />}
            </button>
          </Tooltip>
        ) : <span className="fa-state" aria-hidden="true"><span className="fa-dot" data-scope={active ? 'session' : 'off'} /></span>}
          <Tooltip label={card.family} onlyIfTruncated><b>{card.family}</b></Tooltip>
          <span className="fa-fam-notes">
            {fields.includes('langMissing') && card.viMissing !== null && (lang ?? 'vie') === 'vie' && <LangMissingNote badge={viBadgeFromMissing(card.viMissing)} />}
            {!error && <ScriptNote text={sample ?? ''} family={font?.family} weight={font?.weight ?? 400} italic={font?.italic} />}
            {!error && <SomeStylesNote text={sample ?? ''} scripts={card.scripts} scriptsSome={card.scriptsSome} />}
            {mark}
            {mark === undefined && source !== 'library' && <Tooltip label={t(source === 'google' ? 'fam.src.google' : 'fam.src.adobe')}><span className="fa-fmt" data-testid="family-source">{source === 'google' ? 'G' : 'Ad'}</span></Tooltip>}
          </span>
        </div>
        <div className="fa-fam-info">
          {fields.includes('style') && (
            <span className="fa-fam-lead">
              {styleCount}
              <Tooltip label={styleName} onlyIfTruncated><span className="fa-fam-style" data-testid="family-style" aria-live="polite">{styleName}</span></Tooltip>
            </span>
          )}
          {fields.includes('tags') && <span className="fa-fam-class">{cls && <ClassChip tag={cls} />}</span>}
          <span className="fa-fam-badges">
            {fields.includes('format') && shownFormat && <Tooltip label={t('cell.format', { format: shownFormat })}><span className="fa-fmt" data-testid="family-format">{shownFormat}</span></Tooltip>}
            {fields.includes('license') && <Tooltip label={t('fam.license.tip', { license: card.license })}><span className="fa-fmt" data-testid="family-license" tabIndex={0}>{licenseLabel(card.license)}</span></Tooltip>}
            {fields.includes('variable') && card.axes.length > 0 && <Tooltip label={t('view.var.tip')}><span className="fa-fmt" data-testid="family-variable">VAR</span></Tooltip>}
          </span>
          {!fields.includes('style') && styleCount}
        </div>
      </div>
      {onToggleFavorite && (
        <Tooltip label={t('fam.fav')}>
          <button type="button" className="fa-star" aria-label={t('fam.fav')} aria-pressed={card.isFavorite} data-testid="family-favorite" onClick={stop(() => onToggleFavorite(card))} onKeyDown={e => e.stopPropagation()}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill={card.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
          </button>
        </Tooltip>
      )}
      <div className="fa-fam-preview" data-testid="family-preview" data-loaded={font?.family ?? ''}
        style={{ ...(fontSize ? { fontSize } : {}), ...(font ? fontStyleOf(font) : {}) }}>
        {error
          ? <span className="fa-fam-err" data-testid="family-error">{t(error === 'offline' ? 'fam.offline' : 'fam.noPreview')}</span>
          : <span key={font ? (variation ? font.family : fontId(font)) : ''} className="fa-fam-sample" dir="auto" lang={sampleSetOf(sample ?? '')?.lang} data-fade={ghost?.key === keyId || undefined} style={font && variation ? { fontVariationSettings: variation } : undefined}><GreyMissing text={font ? sample || t('fam.sample') : card.family} family={font?.family ?? null} weight={font?.weight ?? 400} italic={font?.italic} /></span>}
        {!error && ghost?.key === keyId && <span className="fa-fam-ghost" data-testid="family-ghost" aria-hidden="true" data-text={sample || t('fam.sample')} style={fontStyleOf(ghost.font)} />}
      </div>
      <div className="fa-fam-foot"><CardTagChips tags={fields.includes('tags') ? tags.filter(x => !x.isClass) : []} /></div>
      {stops.length > 1 && (
        <>
          <div className="fa-fam-ticks" aria-hidden="true">{stops.map((_, i) => <i key={i} data-on={i === scrub.index || undefined} />)}</div>
          <button type="button" className="fa-fam-step prev" aria-label={t('fam.prev')} onClick={stop(() => scrub.step(-1))}>‹</button>
          <button type="button" className="fa-fam-step next" aria-label={t('fam.next')} onClick={stop(() => scrub.step(1))}>›</button>
        </>
      )}
    </div>
  );
}
