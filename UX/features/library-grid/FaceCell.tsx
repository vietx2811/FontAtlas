import { LangMissingNote, viBadgeFromMissing } from './LangBadge';
import { ScriptNote } from './ScriptNote';
import { CompareWithSource, SimilarScore } from './SimilarScore';
import { GreyMissing } from './missingGlyphs';
import { sampleSetOf } from '../../i18n/sampleSets';
import { memo, useEffect, useRef, useState } from 'react';
import './libraryGrid.css';
import { CardTagChips, faceTags, licenseLabel } from './cardParts';
import type { FaceTagSource } from './faceTags';
import type { FontFaceLoader } from './fontFaceLoader';
import { PreviewHttpError, type PreviewBlobs, type SampleMetrics } from './previewBlobs';
import { Tooltip } from '../../components/ui/Tooltip';
import { NoteMark } from '../../components/ui/noteMark';
import { LibMark } from '../../components/library/LibMark';
import { ClashNote } from '../../components/ui/ClashNote';
import { SameNameNote } from '../../components/ui/SameNameNote';
import { useSameNameFormats } from '../../store/sameName';
import { faceLabel, useNameClashes } from '../../store/nameClash';
import { t, useLocale } from '../../i18n';
import { ownerNote } from '../../components/activation/conflictModel';
import { ReasonBadge } from '../../components/activation/ReasonLine';
import { useUiStore } from '../../store/ui';
import { beginFaceDrag } from '../../store/faceDrag';
import { useCardFields } from '../../store/cardFields';
import { cssSize, listRowMetrics, previewBox, type FaceRow, type PxBucket, type WBucket } from './types';

export const HOVER_DELAY_MS = 150;
/** Chiều cao thêm của hàng thông tin thứ 2 (giấy phép, Variable) ở dạng lưới. */
export const CARD_ROW2_H = 18;

/** Mã lỗi preview của backend → câu giải thích trên thẻ font cloud (`not_found` là file mất thật, KHÔNG phải công tắc tắt). */
const CLOUD_ERR_KEY: Record<string, 'cloud.errTimeout' | 'cloud.errFailed' | 'cloud.errOff' | 'cloud.errMissing' | 'cloud.errBusy'> = {
  cloud_timeout: 'cloud.errTimeout', cloud_unavailable: 'cloud.errFailed', cloud_disabled: 'cloud.errOff', not_found: 'cloud.errMissing', cloud_busy: 'cloud.errBusy',
};

/** Nhãn định dạng theo đuôi file (TTF, OTF, TTC, WOFF, WOFF2…); không có đường dẫn thì không nhãn. */
export function fileFormat(path: string | null): string | null {
  const m = /\.([a-z0-9]{2,5})$/i.exec(path ?? '');
  return m ? m[1].toUpperCase() : null;
}
export type PreviewMode = 'mask' | 'img';
export const DEFAULT_PREVIEW_MODE: PreviewMode = 'mask';
export type CellState = 'loading' | 'ready' | 'error' | 'live';

type Props = {
  row: FaceRow | undefined; url: string | null; px: PxBucket; w?: WBucket; text: string; selected: boolean;
  mode: PreviewMode; blobs: PreviewBlobs; loader: FontFaceLoader | null; onSelect(row: FaceRow): void;
  /** Gặp 410: thế hệ backend đã đi tiếp → grid lấy lại thế hệ hiện tại. */
  onStale?(): void;
  /** Cỡ chữ mẫu (css px). Có → ảnh bucket co về cỡ này; không → cỡ gốc của bucket (harness cũ). */
  fontSize?: number; layout?: 'grid' | 'list'; active?: boolean; favorite?: boolean;
  /** Phạm vi bật (chỉ có nghĩa khi `active`): tooltip chấm xanh nói "phiên này" hay "Luôn bật". */
  /** `available`: không phải do Font Atlas bật — một bản giống hệt đã dùng được trên máy (chấm rỗng, không có nút nguồn). */
  activeScope?: 'session' | 'persistent' | 'available'; onToggleActive?(row: FaceRow): void;
  onToggleFavorite?(row: FaceRow): void; boxHeight?: number;
  /** Vị trí của ô trong truy vấn hiện tại (để chọn dải bằng index). */
  index?: number;
  /** Tag gán cho face (chân thẻ dạng lưới). Thiếu → không chip. */
  faceTags?: FaceTagSource;
  /** Bấm chọn kèm phím bổ trợ: ⌘/Ctrl bật tắt, Shift chọn dải. Thiếu → dùng onSelect. */
  onPick?(row: FaceRow, index: number, mods: PickMods): void;
  /** Chuột phải, phím ContextMenu hoặc Shift+F10. `rect` có khi mở bằng bàn phím. */
  onContextMenu?(row: FaceRow, index: number, at: { x: number; y: number; keyboard: boolean; el: HTMLElement }): void;
};
export type PickMods = { meta: boolean; shift: boolean };

function FaceCellImpl({ row, url, px, w = 10, text, selected, mode, blobs, loader, onSelect, onStale, fontSize, layout = 'grid', active = false, activeScope, onToggleActive, favorite, onToggleFavorite, boxHeight, index = 0, onPick, onContextMenu, faceTags: tagSource }: Props): React.JSX.Element {
  useNameClashes();
  const sameName = useSameNameFormats(row, row ? fileFormat(row.path) : null);
  const fields = useCardFields(s => s.fields);
  const density = useCardFields(s => s.density);
  useLocale(); // memo: vẽ lại khi đổi ngôn ngữ
  const avail = useUiStore(st => (activeScope === 'available' ? st.available.get(row?.hashHex ?? '') : undefined));
  // Màn «Đang bật»: lý do chính trên từng thẻ (icon + tên ngắn + «+N»).
  const reasons = useUiStore(st => (active && st.view === 'active' ? st.activeReasons.get(row?.hashHex ?? '') : undefined));
  const reasonNames = useUiStore(st => (active && st.view === 'active' ? st.activeReasonNames.get(row?.hashHex ?? '') : undefined));
  const { width: cw, height: ch } = fontSize ? previewBox(px, fontSize, w) : cssSize(px);
  const [state, setState] = useState<Exclude<CellState, 'live'>>('loading');
  const [errCode, setErrCode] = useState('');
  const [shown, setShown] = useState<{ src: string; blob: string; metrics?: SampleMetrics } | null>(null);
  const shownRef = useRef<{ src: string; blob: string; metrics?: SampleMetrics } | null>(null);
  const [imgShown, setImgShown] = useState<string | null>(null);
  const [live, setLive] = useState<string | null>(null);
  const hovering = useRef(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const acquired = useRef(false);
  // Tag của face cho chân thẻ (chỉ lưới): hỏi chậm 60ms để cuộn nhanh không dồn lệnh; kết quả gắn với khoá face.
  const [tagged, setTagged] = useState<{ key: string; tags: ReadonlyArray<{ id: number; name: string }> } | null>(null);
  const tagKey = row ? `${row.hashHex}:${row.faceIndex}` : '';
  useEffect(() => {
    if (!tagSource || !row || layout !== 'grid') return;
    let alive = true;
    const timer = setTimeout(() => { tagSource.tagsOf(row).then(tags => { if (alive) setTagged({ key: tagKey, tags }); }, () => {}); }, 60);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagSource, tagKey, layout]);

  // mask: tải một lần → blob URL; giữ ảnh cũ cho tới khi ảnh mới sẵn sàng.
  useEffect(() => {
    if (mode !== 'mask' || !url || shownRef.current?.src === url) return;
    let alive = true;
    let done = false;
    let raf = 0;
    setState('loading');
    blobs.acquire(url, { cloud: !!row?.onCloudOnly }).then(
      blob => {
        done = true;
        if (!alive) { blobs.release(url); return; }
        const prev = shownRef.current;
        shownRef.current = { src: url, blob, metrics: blobs.metricsOf(url) };
        setShown(shownRef.current);
        if (prev) blobs.release(prev.src);
        raf = requestAnimationFrame(() => { if (alive) setState('ready'); });
      },
      err => {
        done = true;
        if (!alive) return;
        if (err instanceof PreviewHttpError && err.status === 410) { onStale?.(); return; } // xin thế hệ mới, URL mới sẽ tới
        setErrCode(err instanceof PreviewHttpError ? err.code : '');
        setState('error');
      },
    );
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      if (!done) blobs.release(url);
    };
  }, [url, mode, blobs]);

  // img: URL đổi → chờ onLoad lại (trình duyệt giữ ảnh cũ trong lúc tải).
  useEffect(() => { if (mode === 'img' && url && url !== imgShown) setState('loading'); }, [url, mode, imgShown]);

  // Trả blob và font khi ô bị gỡ.
  useEffect(() => () => {
    if (shownRef.current) { blobs.release(shownRef.current.src); shownRef.current = null; }
  }, [blobs]);

  const canLive = !!row && row.faceIndex === 0 && !!loader;
  const startLive = () => {
    if (!row || !loader || acquired.current) return;
    acquired.current = true;
    loader.acquire(row, { urgent: true }).then(fam => { if (fam && (hovering.current || selected)) setLive(fam); });
  };
  const stopLive = () => {
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    if (acquired.current && row && loader) { loader.release(row); acquired.current = false; }
    setLive(null);
  };
  useEffect(() => {
    if (selected && canLive) { startLive(); return () => { if (!hovering.current) stopLive(); }; }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, canLive, row?.hashHex]);
  useEffect(() => () => stopLive(), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!row) {
    return <div role="gridcell" data-state="loading" data-layout={layout} className="fa-cell fa-cell-skeleton fa-skel" data-testid="grid-skeleton" style={{ height: boxHeight, '--k': (index ?? 0) % 6 } as React.CSSProperties} />;
  }

  const shownState: CellState = live ? 'live' : state;
  const shownUrl = mode === 'mask' ? shown?.src ?? '' : imgShown ?? '';
  const name = faceLabel(row);
  const missing = row.viMissing > 0;
  const format = fileFormat(row.path);
  const pick = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    if (onPick) onPick(row, index, { meta: e.metaKey || e.ctrlKey, shift: e.shiftKey });
    else onSelect(row);
  };
  // Chấm trạng thái đứng ĐẦU tên: xanh = đang bật, xám = chưa bật; có `onToggleActive` thì chính chấm là nút bật/tắt (Space khi focus).
  const dotScope = activeScope === 'persistent' ? 'persistent' : 'session';
  const onTip = t(activeScope === 'persistent' ? 'act.dot.persistent' : 'act.dot.session');
  const stateDot = active ? (
    onToggleActive ? (
      <Tooltip label={`${t('act.toggle')} · ${onTip}`}>
        <button type="button" className="fa-state" data-testid="cell-active" aria-label={t('act.toggle')} aria-pressed
          onClick={e => { e.stopPropagation(); onToggleActive(row); }} onKeyDown={e => e.stopPropagation()}>
          <span className="fa-dot" data-testid="active-dot" data-scope={dotScope} />
        </button>
      </Tooltip>
    ) : <Tooltip label={onTip}><span className="fa-state"><span className="fa-dot" data-testid="active-dot" data-scope={dotScope} /></span></Tooltip>
  ) : avail ? (
    <Tooltip label={t('act.available.dot', { who: ownerNote({ owner: avail.owner, existingPath: avail.path }) })}><span className="fa-state"><span className="fa-dot" data-testid="active-dot" data-scope="available" /></span></Tooltip>
  ) : onToggleActive ? (
    <Tooltip label={`${t('act.toggle')} · ${t('act.dot.off')}`}>
      <button type="button" className="fa-state" data-testid="cell-active" aria-label={t('act.toggle')} aria-pressed={false}
        onClick={e => { e.stopPropagation(); onToggleActive(row); }} onKeyDown={e => e.stopPropagation()}>
        <span className="fa-dot" data-scope="off" />
      </button>
    </Tooltip>
  ) : <span className="fa-state" aria-hidden><span className="fa-dot" data-scope="off" /></span>;
  const extras = <>
    {fields.includes('variable') && row.isVariable && <Tooltip label={t('view.var.tip')}><span className="fa-fmt" data-testid="face-variable">VAR</span></Tooltip>}
  </>;
  if (layout === 'grid') {
    const chips = tagSource && tagged?.key === tagKey ? faceTags(tagged.tags, tagSource.filtered) : [];
    const nameOnly = faceLabel({ faceId: row.faceId, family: row.family, subfamily: null });
    return (
      <div
        role="gridcell" tabIndex={0} aria-selected={selected} className="fa-fam fa-note-host" data-layout="grid" data-density={density}
        data-index={index} data-face-id={row.faceId} data-state={shownState} data-shown-url={shownUrl} style={{ height: boxHeight }}
        onClick={pick}
        onPointerDown={e => beginFaceDrag(e, row)} onDragStart={e => e.preventDefault()}
        onContextMenu={onContextMenu ? e => { e.preventDefault(); onContextMenu(row, index, { x: e.clientX, y: e.clientY, keyboard: false, el: e.currentTarget }); } : undefined}
        onKeyDown={e => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); }
          else if (onContextMenu && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            onContextMenu(row, index, { x: r.left + 24, y: r.top + Math.min(r.height - 8, 40), keyboard: true, el: e.currentTarget });
          }
        }}
        onPointerEnter={() => {
          if (!canLive) return;
          hovering.current = true;
          hoverTimer.current = setTimeout(() => { hoverTimer.current = null; startLive(); }, HOVER_DELAY_MS);
        }}
        onPointerLeave={() => { hovering.current = false; if (!selected) stopLive(); }}
      >
        <div className="fa-fam-head">
          <div className="fa-fam-name">
            {stateDot}
            <Tooltip label={name} onlyIfTruncated><b data-testid="face-name">{nameOnly}</b></Tooltip>
            <span className="fa-fam-notes">
              {/* theo trạng thái của ẢNH preview (state), không phải `shownState`: hover mở FontFace sống không được đổi ghi chú */}
              {row.onCloudOnly && (state === 'loading'
                ? <NoteMark inline kind="info" testId="cloud-loading-note" text={t('cloud.loading')} />
                : state === 'error'
                  ? <NoteMark inline kind="warn" testId="cloud-error-note" text={t(CLOUD_ERR_KEY[errCode] ?? 'cloud.errFailed')} />
                  : <NoteMark inline kind="info" testId="cloud-only-note" text={t('cloud.note')} />)}
              <ClashNote faceId={row.faceId} inline /><SameNameNote others={sameName} inline />
              <LibMark state={row.libraryState} pinned={active || !!favorite} />
              <SimilarScore row={row} />{fields.includes('langMissing') && <ScriptNote text={text} family={live} scripts={row.scripts} />}{fields.includes('langMissing') && <LangMissingNote badge={row.langBadge ?? viBadgeFromMissing(row.viMissing)} />}
            </span>
          </div>
          <div className="fa-fam-info">
            {fields.includes('style') && (
              <span className="fa-fam-lead">
                <Tooltip label={row.subfamily} onlyIfTruncated><span className="fa-fam-style" data-testid="face-style">{row.subfamily}</span></Tooltip>
              </span>
            )}
            <span className="fa-fam-badges">
              {format && fields.includes('format') && <Tooltip label={t('cell.format', { format })}><span className="fa-fmt" data-testid="face-format" data-samename={sameName || undefined}>{format}</span></Tooltip>}
              {fields.includes('license') && <span className="fa-fmt" data-testid="face-license">{licenseLabel(row.licenseClass)}</span>}
              {fields.includes('variable') && row.isVariable && <Tooltip label={t('view.var.tip')}><span className="fa-fmt" data-testid="face-variable">VAR</span></Tooltip>}
              <ReasonBadge reasons={reasons} reasonNames={reasonNames} />
            </span>
          </div>
        </div>
        <CompareWithSource row={row} />
        <CompareWithSource row={row} />
      <Tooltip label={favorite ? t('cell.unfavTip') : t('cell.favTip')}>
          <button type="button" className="fa-star" aria-label={t('cell.favTip')} aria-pressed={!!favorite}
            onClick={e => { e.stopPropagation(); onToggleFavorite?.(row); }} onKeyDown={e => e.stopPropagation()}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
          </button>
        </Tooltip>
        <div className="fa-fam-preview" data-preview-box data-aligned="middle">
          {live ? (
            <span data-live style={{ fontFamily: `"${live}"`, fontSize: fontSize ?? px / 2, lineHeight: `${ch}px`, whiteSpace: 'nowrap', unicodeBidi: 'plaintext' }} dir="auto" lang={sampleSetOf(text)?.lang}><GreyMissing text={text} family={live} /></span>
          ) : state === 'error' ? (
            <span className="fa-spec-error">{t('cell.noPreview')}</span>
          ) : mode === 'mask' ? (
            shown
              ? <div data-mask aria-hidden className="fa-preview-mask" style={{ width: cw, height: ch, ['--preview-url' as string]: `url("${shown.blob}")`, transform: `translateY(${(ch * 0.14).toFixed(1)}px)` }} />
              : row.onCloudOnly && state === 'loading' && <div data-cloud-skeleton aria-hidden className="fa-cloud-skeleton" style={{ width: Math.min(cw, 160), height: Math.max(10, Math.round(ch * 0.4)) }} />
          ) : (
            url && <img className="fa-preview-img" src={url} width={cw} height={ch} alt=""
              onLoad={() => { setImgShown(url); setState('ready'); }} onError={() => setState('error')} />
          )}
        </div>
        <div className="fa-fam-foot"><CardTagChips tags={fields.includes('tags') ? chips : []} /></div>
      </div>
    );
  }
  const listShift = layout === 'list' && fontSize ? listRowMetrics(px, fontSize, w, shown?.metrics).shift : 0;
  const notes = (
    <>
      {row.onCloudOnly && (state === 'loading'
        ? <NoteMark kind="info" className="fa-note-cloud" testId="cloud-loading-note" text={t('cloud.loading')} />
        : state === 'error'
          ? <NoteMark kind="warn" className="fa-note-cloud" testId="cloud-error-note" text={t(CLOUD_ERR_KEY[errCode] ?? 'cloud.errFailed')} />
          : <NoteMark kind="info" className="fa-note-cloud" testId="cloud-only-note" text={t('cloud.note')} />)}
      <ClashNote faceId={row.faceId} className="fa-note-clash" /><SameNameNote others={sameName} className="fa-note-clash" />
      <LibMark state={row.libraryState} pinned={active || !!favorite} className="fa-note-lib" />
    </>
  );
  const listName = faceLabel({ faceId: row.faceId, family: row.family, subfamily: null });
  return (
    <div
      role="gridcell" tabIndex={0} aria-selected={selected} className="fa-cell" data-layout={layout}
      data-index={index} data-face-id={row.faceId} data-state={shownState} data-shown-url={shownUrl} style={{ height: boxHeight }}
      onClick={pick}
      onPointerDown={e => beginFaceDrag(e, row)} onDragStart={e => e.preventDefault()}
      onContextMenu={onContextMenu ? e => { e.preventDefault(); onContextMenu(row, index, { x: e.clientX, y: e.clientY, keyboard: false, el: e.currentTarget }); } : undefined}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); }
        else if (onContextMenu && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          onContextMenu(row, index, { x: r.left + 24, y: r.top + Math.min(r.height - 8, 40), keyboard: true, el: e.currentTarget });
        }
      }}
      onPointerEnter={() => {
        if (!canLive) return;
        hovering.current = true;
        hoverTimer.current = setTimeout(() => { hoverTimer.current = null; startLive(); }, HOVER_DELAY_MS);
      }}
      onPointerLeave={() => { hovering.current = false; if (!selected) stopLive(); }}
    >
      {/* theo trạng thái của ẢNH preview (state), không phải `shownState`: hover mở FontFace sống không được đổi ghi chú */}
      {layout !== 'list' && notes}
      <Tooltip label={favorite ? t('cell.unfavTip') : t('cell.favTip')}>
        <button type="button" className="fa-star" aria-label={t('cell.favTip')} aria-pressed={!!favorite}
          onClick={e => { e.stopPropagation(); onToggleFavorite?.(row); }} onKeyDown={e => e.stopPropagation()}>
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
        </button>
      </Tooltip>
      <div className="fa-spec" data-preview-box data-aligned={layout === 'list' ? 'middle' : 'start'} style={layout === 'list' ? undefined : { minHeight: ch }}>
        {live ? (
          // Rust vẽ ở px trên canvas 2× → cỡ hiển thị px/2 css px, khớp ảnh preview (plan ghi nhầm px·3/4).
          <span data-live style={{ fontFamily: `"${live}"`, fontSize: fontSize ?? px / 2, lineHeight: `${ch}px`, whiteSpace: 'nowrap', unicodeBidi: 'plaintext' }} dir="auto" lang={sampleSetOf(text)?.lang}><GreyMissing text={text} family={live} /></span>
        ) : state === 'error' ? (
          <span className="fa-spec-error" style={{ lineHeight: `${ch}px` }}>{t('cell.noPreview')}</span>
        ) : mode === 'mask' ? (
          shown
            ? <div data-mask aria-hidden className="fa-preview-mask" style={{ width: cw, height: ch, ['--preview-url' as string]: `url("${shown.blob}")`, ...(listShift ? { transform: `translateY(${listShift.toFixed(1)}px)` } : null) }} />
            : row.onCloudOnly && state === 'loading' && <div data-cloud-skeleton aria-hidden className="fa-cloud-skeleton" style={{ width: Math.min(cw, 160), height: Math.max(10, Math.round(ch * 0.4)) }} />
        ) : (
          url && <img className="fa-preview-img" src={url} width={cw} height={ch} alt=""
            onLoad={() => { setImgShown(url); setState('ready'); }} onError={() => setState('error')} />
        )}
      </div>
      {layout === 'list' ? (
        <div className="fa-meta" data-tier="two">
          <div className="fa-meta-r1">
            {stateDot}
            <Tooltip label={name} onlyIfTruncated>
              <span className="fa-name" data-testid="face-name">{listName}</span>
            </Tooltip>
          </div>
          <div className="fa-meta-r2">
            {row.subfamily && <span className="fa-sty" data-testid="face-style">{row.subfamily}</span>}
            {format && fields.includes('format') && <Tooltip label={t('cell.format', { format })}><span className="fa-fmt" data-testid="face-format" data-samename={sameName || undefined}>{format}</span></Tooltip>}
            {fields.includes('license') && <span className="fa-fmt" data-testid="face-license">{licenseLabel(row.licenseClass)}</span>}
            {extras}
            <SimilarScore row={row} />{fields.includes('langMissing') && <ScriptNote text={text} family={live} scripts={row.scripts} />}{fields.includes('langMissing') && <LangMissingNote badge={row.langBadge ?? viBadgeFromMissing(row.viMissing)} />}
            <ReasonBadge reasons={reasons} reasonNames={reasonNames} />
            {notes}
          </div>
        </div>
      ) : (
        <div className="fa-meta">
          {stateDot}
          <Tooltip label={name} onlyIfTruncated>
            <span className="fa-name" data-testid="face-name">{name}</span>
          </Tooltip>
          {format && fields.includes('format') && <Tooltip label={t('cell.format', { format })}><span className="fa-fmt" data-testid="face-format" data-samename={sameName || undefined}>{format}</span></Tooltip>}
          {fields.includes('license') && <span className="fa-fmt" data-testid="face-license">{licenseLabel(row.licenseClass)}</span>}
          {extras}
          <SimilarScore row={row} />{fields.includes('langMissing') && <ScriptNote text={text} family={live} scripts={row.scripts} />}{fields.includes('langMissing') && <LangMissingNote badge={row.langBadge ?? viBadgeFromMissing(row.viMissing)} />}
          <ReasonBadge reasons={reasons} reasonNames={reasonNames} />
        </div>
      )}
    </div>
  );
}

/** memo: đổi vùng chọn/yêu thích chỉ vẽ lại đúng những thẻ có `selected`/`favorite`/`active` đổi (các callback truyền vào phải ổn định). */
export const FaceCell = memo(FaceCellImpl);
