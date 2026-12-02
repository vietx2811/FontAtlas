import { useCallback, useEffect, useMemo, useState } from 'react';
import { CmdError, type Api, type SourceDto } from '../../api';
import type { LibraryAdoptPreviewDto, LibraryLocationCheckDto, LibraryStatusDto } from '../../api/libraryTypes';
import { useNoticeStore } from '../../store/notices';
import { formatNumber, hasKey, t, type I18nKey } from '../../i18n';
import { fmtBytes, libErr } from '../library/SyncDialog';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import { pickFolderWithDialog } from '../sidebar/useDropPaths';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';

/** Tên dịch vụ cloud (BE: icloud | google_drive | dropbox | one_drive | …; chuỗi lạ hiện nguyên văn). */
const cloudText = (c: string): string => {
  const k = `lib.set.cloud.${c === 'one_drive' ? 'onedrive' : c}`;
  return t('lib.set.cloudWarn', { service: hasKey(k) ? t(k as I18nKey) : c });
};

/** Cài đặt → Thư viện → Library: vị trí + Chuyển…, hai dòng SỰ THẬT (không phải công tắc), tự đồng bộ từng thư mục theo dõi. */
export function LibrarySettings({ api, sources: all, onChanged, pickFolder = pickFolderWithDialog }: { api: Api; sources: SourceDto[]; onChanged?(): void; pickFolder?: () => Promise<string | null> }): React.JSX.Element | null {
  const sources = useMemo(() => all.filter(s => s.kind !== 'library'), [all]); // ổn định: dùng làm phụ thuộc effect bên dưới
  const fontCount = all.find(s => s.kind === 'library')?.faceCount ?? 0;
  const [st, setSt] = useState<LibraryStatusDto | null>(null);
  const [moving, setMoving] = useState(false);
  const [failed, setFailed] = useState<number | null>(null);
  const [auto, setAuto] = useState<Record<number, boolean>>({});
  const [adopt, setAdopt] = useState<LibraryAdoptPreviewDto | null>(null);
  const [adopting, setAdopting] = useState(false);
  useEffect(() => { let on = true; api.libraryAdoptPreview().then(p => { if (on && p.available) setAdopt(p); }, () => undefined); return () => { on = false; }; }, [api]);
  const doAdopt = async () => {
    setAdopting(true);
    try {
      const r = await api.libraryAdoptOrganized();
      setAdopt(null);
      useNoticeStore.getState().push({ kind: 'info', text: t('lib.adopt.done', { n: formatNumber(r.moved) }) + (r.failed > 0 ? t('lib.adopt.failed', { n: formatNumber(r.failed) }) : ''), action: { label: t('lib.adopt.undo'), run: () => { void api.organizedResortUndo(r.batchId).then(() => { useNoticeStore.getState().push({ kind: 'info', text: t('lib.adopt.undone') }); onChanged?.(); }, e => useNoticeStore.getState().push({ kind: 'error', text: libErr(e) })); } } });
      onChanged?.();
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: libErr(e) }); }
    finally { setAdopting(false); }
  };
  const load = useCallback(() => { let on = true; api.libraryStatus().then(s => { if (on) setSt(s); }, () => undefined); return () => { on = false; }; }, [api]);
  useEffect(() => load(), [load]);
  useEffect(() => setAuto(Object.fromEntries(sources.map(s => [s.id, !!s.autoSync]))), [sources]);
  const toggle = useCallback(async (s: SourceDto) => {
    const next = !auto[s.id];
    setFailed(null); setAuto(a => ({ ...a, [s.id]: next }));
    try { await api.sourceSetAutoSync(s.id, next); onChanged?.(); }
    catch { setAuto(a => ({ ...a, [s.id]: !next })); setFailed(s.id); }
  }, [api, auto, onChanged]);
  if (!st) return null; // chưa có Library (bản chạy cũ hoặc đang tải): không hiện mục
  const watched = sources.filter(s => s.kind !== 'library');
  return (
    <section className="fa-lib-set" data-testid="library-settings">
      <h3>{t('lib.set.title')}</h3>
      <div className="fa-set-row">
        <span>{t('lib.set.where')} {st.cloudWarning && <NoteMark kind="warn" inline testId="lib-cloud-warn" text={cloudText(st.cloudWarning)} />}
          <small className="fa-auto-sub" data-testid="lib-path">{st.path}</small>
          <small className="fa-auto-sub" data-testid="lib-stats">{t('lib.set.stats', { n: formatNumber(fontCount), size: fmtBytes(st.sizeBytes) })}</small>
        </span>
        <Tooltip label={t('lib.set.move.tip')}><button type="button" className="fa-set-btn" data-testid="lib-move" onClick={() => setMoving(true)}>{t('lib.set.move')}</button></Tooltip>
      </div>
      {(st.queue.diskLow || st.queue.failed > 0) && (
        <p className="fa-ai-warn" role="alert" data-testid="lib-queue-warn">
          {st.queue.diskLow ? t('lib.err.diskLow') : t('lib.err.copy')}{' '}
          <button type="button" className="fa-set-btn" data-testid="lib-queue-resume" onClick={() => { void api.libraryQueueResume().then(q => setSt(s => (s ? { ...s, queue: q } : s)), () => undefined); }}>{t('task.resume')}</button>
        </p>
      )}
      {!st.queue.diskLow && st.queue.failed === 0 && st.queue.pending + st.queue.copying > 0 && (
        <p className="fa-set-note" data-testid="lib-queue-line"><Icon name="book" size={12} /> {t('lib.set.queue', { n: formatNumber(st.queue.pending + st.queue.copying), size: fmtBytes(st.queue.bytesPending) })}</p>
      )}
      {adopt && (
        <div className="fa-lib-adopt" data-testid="lib-adopt">
          <p className="fa-ai-h">{t('lib.adopt.title')}</p>
          <p data-testid="lib-adopt-counts">{t('lib.adopt.counts', { files: formatNumber(adopt.files), moves: formatNumber(adopt.moves) })}</p>
          <p className="fa-set-note">{t('lib.adopt.note')}</p>
          <button type="button" className="fa-set-btn" data-testid="lib-adopt-ok" disabled={adopting} onClick={() => void doAdopt()}>{t('lib.adopt.ok')}</button>
        </div>
      )}
      <ul className="fa-lib-facts" data-testid="lib-facts">
        {(['active', 'fav'] as const).map(k => (
          <li key={k}><Icon name="check" size={14} /><Tooltip label={t('lib.set.fact.tip')}><span tabIndex={0}>{t(`lib.set.fact.${k}`)}</span></Tooltip></li>
        ))}
      </ul>
      <p className="fa-ai-h">{t('lib.set.auto')} <NoteMark kind="info" inline text={t('lib.set.auto.tip')} /></p>
      {watched.length === 0
        ? <p className="fa-set-note">{t('lib.set.auto.empty')}</p>
        : watched.map(s => (
          <div className="fa-set-row" key={s.id} data-testid="lib-auto-row" data-source={s.id}>
            <span>{s.name}</span>
            <button type="button" role="switch" className="fa-switch" data-testid={`lib-auto-${s.id}`} aria-checked={!!auto[s.id]} aria-label={`${t('lib.set.auto')}: ${s.name}`} onClick={() => void toggle(s)} />
          </div>
        ))}
      {failed !== null && <p className="fa-ai-warn" role="alert" data-testid="lib-auto-error">{t('lib.set.autoFail')}</p>}
      {moving && <MoveDialog api={api} current={st.path} pickFolder={pickFolder} onClose={() => setMoving(false)} />}
    </section>
  );
}

function MoveDialog({ api, current, pickFolder, onClose }: { api: Api; current: string; pickFolder(): Promise<string | null>; onClose(): void }): React.JSX.Element {
  const [path, setPath] = useState<string | null>(null);
  const [chk, setChk] = useState<LibraryLocationCheckDto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const p = await pickFolder(); if (!p) return;
    setPath(p); setChk(null); setErr(null);
    try { setChk(await api.libraryCheckLocation(p)); } catch (e) { setErr(libErr(e)); }
  };
  const go = async () => {
    if (!path) return;
    setBusy(true); setErr(null);
    try { await api.libraryMove(path); onClose(); } // trả taskId: việc chạy ở khay Tác vụ
    catch (e) { setErr(e instanceof CmdError && e.code === 'not_writable' ? t('lib.err.not_writable') : libErr(e)); setBusy(false); }
  };
  const writable = chk?.writable !== false;
  return (
    <Modal title={t('lib.set.moveDlg.title')} onClose={() => { if (!busy) onClose(); }} className="fa-ai-modal">
      <p className="fa-ai-h">{t('lib.set.moveDlg.from')}</p>
      <pre className="fa-ai-code" tabIndex={0}>{current}</pre>
      <p className="fa-ai-h">{t('lib.set.moveDlg.to')}</p>
      <pre className="fa-ai-code" data-testid="lib-move-new" tabIndex={0}>{path ?? '—'}</pre>
      <p><button type="button" className="fa-set-btn" data-testid="lib-move-pick" onClick={() => void pick()}>{t('lib.set.moveDlg.pick')}</button></p>
      {chk?.cloudWarning && <p className="fa-ai-warn" role="alert" data-testid="lib-move-cloud">{cloudText(chk.cloudWarning)}</p>}
      {chk && writable && <p className="fa-set-note" data-testid="lib-move-free">{t('lib.set.moveDlg.free', { free: fmtBytes(chk.freeBytes) })}</p>}
      {chk && !writable && <p className="fa-ai-warn" role="alert" data-testid="lib-move-ro">{t('lib.err.not_writable')}</p>}
      {err && <p className="fa-ai-warn" role="alert" data-testid="lib-move-error">{err}</p>}
      <p className="fa-set-note">{t('lib.set.moveDlg.note')}</p>
      <div className="fa-modal-actions">
        <button type="button" onClick={onClose} disabled={busy}>{t('lib.drop.cancel')}</button>
        <button type="button" className="primary" data-testid="lib-move-ok" disabled={!path || !chk || !writable || busy} onClick={() => void go()}>{t('lib.set.moveDlg.ok')}</button>
      </div>
    </Modal>
  );
}
void hasKey;
