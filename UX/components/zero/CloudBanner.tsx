import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Api } from '../../api';
import type { SourceDto } from '../../api/types';
import { t, tn } from '../../i18n';
import { cancelSourceDownload, downloadSourceToMac, useCloudDownloadStore } from '../../store/cloudDownload';
import { useNoticeStore } from '../../store/notices';
import { useScanStore } from '../../store/scan';
import { useSourcesStore } from '../../store/sources';
import { useUiStore } from '../../store/ui';
import { downloadTargets, notDownloadedOf } from './zeroStates';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import './zero.css';

/** Số lượt huỷ: lượt "tải cả" đang chạy thấy số đổi thì dừng, không tải tiếp nguồn đang xếp hàng. */
let cancelled = 0;

/** Tải lần lượt: mỗi nguồn tự giới hạn số file tải cùng lúc, không bật mọi nguồn một lượt. */
export async function downloadAll(api: Api, targets: SourceDto[]): Promise<void> {
  const start = cancelled;
  for (const s of targets) {
    if (cancelled !== start) return;
    await downloadSourceToMac(api, s);
  }
}

/** Nút Huỷ của dải: huỷ nguồn đang chạy VÀ phần còn lại của lượt. */
export function cancelAll(api: Api, running: SourceDto[]): void {
  cancelled++;
  for (const s of running) void cancelSourceDownload(api, s.id);
}

/** Đưa các nguồn vào hàng chép Library (backend tải file còn trên cloud trước khi chép). */
export async function copyToLibrary(api: Api, targets: SourceDto[]): Promise<void> {
  try {
    for (const s of targets) if (s.kind !== 'library') await api.sourceSetAutoSync(s.id, true);
    useNoticeStore.getState().push({ kind: 'info', text: t('cloud.copyQueued') });
  } catch (e) {
    useNoticeStore.getState().push({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
  } finally { useScanStore.getState().bumpSources(); }
}

const POP_W = 280;

/**
 * Chip nhỏ ☁ số cạnh số đếm ở tiêu đề (thay dải rộng trên lưới): tooltip nói số font còn trên cloud;
 * bấm mở thẻ nhỏ có một dòng giải thích + Tải về máy / Chép vào Library. Đang tải thì chip hiện tiến độ, thẻ có nút Huỷ. Không có font trên cloud thì không hiện.
 */
export function CloudBanner({ api, targets, count }: { api: Api; targets: SourceDto[]; count: number }): React.JSX.Element | null {
  const runs = useCloudDownloadStore(s => s.runs);
  const running = targets.filter(s => runs[s.id]);
  const [open, setOpen] = useState(false);
  const chip = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const shown = running.length > 0 || count > 0;
  useLayoutEffect(() => {
    if (!open || !chip.current) return;
    const r = chip.current.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8)), top: r.bottom + 6 });
  }, [open, running.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); chip.current?.focus(); } };
    const onDown = (e: MouseEvent) => { const n = e.target as Node; if (!pop.current?.contains(n) && !chip.current?.contains(n)) setOpen(false); };
    window.addEventListener('keydown', onKey, true); window.addEventListener('mousedown', onDown);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onDown); };
  }, [open]);
  useEffect(() => { if (!shown) setOpen(false); }, [shown]);
  if (!shown) return null;
  const done = running.reduce((n, s) => n + runs[s.id].done, 0);
  const total = running.reduce((n, s) => n + runs[s.id].total, 0);
  const label = running.length ? (total > 0 ? t('cdl.running', { done, total }) : t('cdl.starting')) : tn('cloud.chip.tip', { n: count });
  const act = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <>
      <Tooltip label={label}>
        <button ref={chip} type="button" className="fa-cloud-chip" data-testid="cloud-banner" aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={() => setOpen(o => !o)}>
          <Icon name="cloud" size={13} />
          {running.length
            ? <span role="status" data-testid="cloud-banner-progress">{total > 0 ? `${done}/${total}` : '…'}</span>
            : <span data-testid="cloud-banner-count">{count}</span>}
        </button>
      </Tooltip>
      {open && pos && createPortal(
        <div ref={pop} className="fa-cloud-pop" role="dialog" aria-label={label} data-testid="cloud-popover" style={{ left: pos.left, top: pos.top, width: POP_W }}>
          <p>{running.length ? label : t('cloud.chip.note')}</p>
          <div className="fa-cloud-pop-actions">
            {running.length ? (
              <button type="button" className="fa-link" data-testid="cloud-banner-cancel" onClick={act(() => cancelAll(api, running))}>{t('cdl.cancel')}</button>
            ) : (<>
              <Tooltip label={t('cdl.tip')}><button type="button" className="fa-link" data-testid="cloud-banner-dl" onClick={act(() => void downloadAll(api, targets))}>{t('cdl.btn')}</button></Tooltip>
              {targets.some(s => s.kind !== 'library') && <button type="button" className="fa-link" data-testid="cloud-banner-copy" onClick={act(() => void copyToLibrary(api, targets))}>{t('cloud.copyToLibrary')}</button>}
            </>)}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Chip đặt trên thanh tiêu đề: tự lấy nguồn + trạng thái cloud của view đang xem ("Tất cả" hoặc một nguồn Library). */
export function CloudChip({ api }: { api: Api }): React.JSX.Element | null {
  const view = useUiStore(s => s.view);
  const sources = useSourcesStore(s => s.sources);
  const cloud = useScanStore(s => s.cloud);
  const runs = useCloudDownloadStore(s => s.runs);
  const aggregate = view === 'all' || sources.some(x => x.kind === 'library' && view === `src:${x.id}`);
  if (!aggregate) return null;
  const inView = sources.filter(x => view === 'all' || view === `src:${x.id}`);
  // Chưa có font nào trong view: trạng thái trống đã nói số font trên cloud và có nút, không lặp ở chip.
  if (!inView.some(x => x.faceCount > 0 || runs[x.id])) return null;
  const pending = downloadTargets(view, sources, cloud);
  const targets = inView.filter(x => runs[x.id] || pending.includes(x));
  const count = pending.reduce((n, x) => n + notDownloadedOf(x, cloud), 0);
  return <CloudBanner api={api} targets={targets} count={count} />;
}
