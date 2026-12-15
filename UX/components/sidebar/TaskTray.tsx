// Khay "Tác vụ nền" ở chân thanh bên (beta.5). Ẩn hẳn khi rảnh; không lịch sử; chỉ có huỷ.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Api } from '../../api';
import type { TaskDto } from '../../api/taskTypes';
import { formatNumber, t, tn, hasKey, type I18nKey } from '../../i18n';
import { buildRows, shownTasks, summarize, taskTitle, KIND_ICON, useTaskHubStore, type TaskHubStore, type TaskRow } from '../../store/taskHub';
import { Menu, type MenuAnchor } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { useOnlineStore } from '../../store/online';
import { useReadiness } from '../../store/readiness';
import { Icon } from './icons';
import './taskTray.css';

const kindLabel = (k: TaskDto['kind']): string => t(`task.kind.${k}` as I18nKey);

function Ring({ value }: { value: number | null }): React.JSX.Element {
  const C = 2 * Math.PI * 9;
  return (
    <svg className={`fa-task-ring${value === null ? ' spin' : ''}`} viewBox="0 0 22 22" width="26" height="26" aria-hidden data-testid="task-ring" data-value={value === null ? 'indeterminate' : value.toFixed(2)}>
      <circle className="bgc" cx="11" cy="11" r="9" />
      <circle className="fgc" cx="11" cy="11" r="9" strokeDasharray={value === null ? `${C * 0.28} ${C}` : C} strokeDashoffset={value === null ? 0 : C * (1 - Math.min(1, Math.max(0, value)))} />
    </svg>
  );
}

/** "3/12" (items), "62%" (percent), "12 / 40 MB" (bytes); chưa biết tổng thì chỉ số đã làm. */
export function progressText(x: { done: number; total: number | null; unit: TaskDto['unit'] }): string {
  if (x.unit === 'percent') return `${formatNumber(Math.round(x.total ? (x.done / x.total) * 100 : x.done))}%`;
  const mb = (n: number) => formatNumber(Math.round(n / 1048576));
  if (x.unit === 'bytes') return x.total === null ? `${mb(x.done)} MB` : `${mb(x.done)}/${mb(x.total)} MB`;
  return x.total === null ? formatNumber(x.done) : `${formatNumber(x.done)}/${formatNumber(x.total)}`;
}

/** Việc tự tải font Google Fonts (file thiết kế cần): xong thì dòng đổi thành "Đã tải từ Google Fonts" kèm Hoàn tác (tắt font; file giữ nguyên). */
const autoFamily = (x: TaskDto): string | null => (x.groupKey?.startsWith('gf:') && x.titleArgs.auto && typeof x.titleArgs.family === 'string' ? x.titleArgs.family : null);

function Row({ row, confirming, onAsk, onCancel, onKeep, onUndo, onPause, undoable }: { row: TaskRow; confirming: boolean; onAsk(): void; onCancel(): void; onKeep(): void; onUndo(family: string): void; onPause(paused: boolean): void; undoable: ReadonlySet<string> }): React.JSX.Element {
  const first = row.tasks[0];
  const grouped = row.tasks.length > 1;
  const autoFam = row.finished && !grouped ? autoFamily(first) : null;
  const undoFamily = autoFam && undoable.has(autoFam) ? autoFam : null;
  const doneAuto = autoFam !== null;
  const title = grouped ? t('task.group', { n: row.tasks.length }) : doneAuto ? t('on.job.fromGf', { family: autoFam }) : taskTitle(first);
  const frac = row.total && row.total > 0 ? Math.min(1, row.done / row.total) : null;
  const paused = row.state === 'paused';
  const text = row.finished ? t('task.done') : paused ? t('task.paused') : row.state === 'queued' && row.done === 0 ? t('task.queued') : row.total === null && row.done === 0 ? t('task.unknownTotal') : progressText({ done: row.done, total: row.total, unit: first.unit });
  // Việc nền anatomy: pha traits tạm dừng được; đang nhường vì người dùng bấm (why=user) hay vì lượt quét (why=scan).
  const why = paused && first.titleKey === 'task.anatomy' ? first.titleArgs.why : null;
  const pausedWhy = why === 'user' || why === 'scan' ? t(`task.anatomy.paused.${why}`) : null;
  const kindTip = first.trigger === 'watcher' ? t('task.watcherHint') : hasKey(`task.kindTip.${row.kind}`) ? t(`task.kindTip.${row.kind}` as I18nKey) : kindLabel(row.kind);
  const cancelLabel = grouped ? t('task.cancelAll') : t('task.cancel');
  return (
    <li className="fa-task-row" data-testid="task-row" data-kind={row.kind} data-state={row.state}>
      <Tooltip label={kindTip}><span className="fa-task-kind"><Icon name={row.finished ? 'check' : KIND_ICON[row.kind]} size={15} /></span></Tooltip>
      <span className="fa-task-name" title={title}>{grouped ? `${kindLabel(row.kind)} · ${title}` : title}</span>
      {pausedWhy ? <Tooltip label={pausedWhy}><span className="fa-task-num" data-testid="task-num" tabIndex={0}>{text}</span></Tooltip> : <span className="fa-task-num" data-testid="task-num">{text}</span>}
      {undoFamily && <Tooltip label={t('on.job.fromGf.tip', { family: undoFamily })}><button type="button" className="fa-task-undo" data-testid="task-undo" aria-label={t('on.undo.tip', { family: undoFamily })} onClick={() => onUndo(undoFamily)}>{t('on.undo')}</button></Tooltip>}
      {!row.finished && row.pausable && !confirming && row.state !== 'cancelling' && (
        <Tooltip label={paused ? t('task.paused.tip') : t('task.pause')}><button type="button" className="fa-task-x" data-testid={paused ? 'task-resume' : 'task-pause'} aria-label={`${paused ? t('task.resume') : t('task.pause')}: ${title}`} onClick={() => onPause(paused)}><Icon name={paused ? 'play' : 'pause'} size={13} /></button></Tooltip>
      )}
      {!row.finished && row.cancellable && !confirming && (
        row.state === 'cancelling'
          ? <span className="fa-task-cancelling">{t('task.cancelling')}</span>
          : <Tooltip label={cancelLabel}><button type="button" className="fa-task-x" aria-label={`${cancelLabel}: ${title}`} data-testid="task-cancel" onClick={row.confirmKey ? onAsk : onCancel}><Icon name="x" size={13} /></button></Tooltip>
      )}
      {confirming && row.confirmKey && (
        <span className="fa-task-confirm" role="group" aria-label={hasKey(row.confirmKey) ? t(row.confirmKey) : t('task.cancel')} data-testid="task-confirm">
          <span>{hasKey(row.confirmKey) ? t(row.confirmKey) : ''}</span>
          <button type="button" data-testid="task-keep" onClick={onKeep}>{t('task.keep')}</button>
          <button type="button" className="danger" data-testid="task-confirm-yes" onClick={onCancel}>{t('task.cancelYes')}</button>
        </span>
      )}
      {!row.finished && <span className="fa-task-bar" aria-hidden><i style={{ width: frac === null ? '30%' : `${Math.round(frac * 100)}%` }} className={frac === null ? 'indet' : ''} /></span>}
    </li>
  );
}

const LATE_START: TaskDto = { id: 'fe:startup', rev: 0, kind: 'other', trigger: 'user', titleKey: 'splash.preparing', titleArgs: {}, done: 0, total: null, unit: 'items', state: 'running', cancellable: false, startedAt: 0 };

export function TaskTray({ api, store = useTaskHubStore }: { api: Api; store?: TaskHubStore }): React.JSX.Element | null {
  const tasks = store(s => s.tasks);
  const doneMap = store(s => s.done);
  // Splash đã cho vào khi thư viện chưa nạp xong: một dòng của riêng FE, tự mất khi xong.
  const late = useReadiness(s => s.late);
  const running = useMemo(() => [...(late ? [LATE_START] : []), ...shownTasks({ rev: 0, tasks, done: {} })], [tasks, late]);
  const finished = useMemo(() => Object.values(doneMap), [doneMap]);
  const rows = useMemo(() => buildRows(running, finished), [running, finished]);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Họ vừa tự tải + bật mà còn hoàn tác được (gf_auto_recent, hỏi lại khi có việc tự tải vừa xong).
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(new Set());
  const autoDone = useMemo(() => finished.map(autoFamily).filter((x): x is string => x !== null).join('|'), [finished]);
  useEffect(() => { if (autoDone) void api.gfAutoRecent().then(r => setUndoable(new Set(r.filter(x => x.faceCount > 0).map(x => x.family))), () => undefined); }, [api, autoDone]);
  // Trong sidebar (nút nằm ở rail hẹp) popover vẽ ra ngoài bằng portal + position:fixed cạnh nút.
  const [fixedAt, setFixedAt] = useState<{ left: number; bottom: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const idle = running.length === 0 && finished.length === 0;

  useEffect(() => {
    if (!idle) return;
    // Khay đã unmount cùng popover đang mở: focus rơi về <body>; trả về nút Cài đặt (cùng chân sidebar) để bàn phím không mất chỗ.
    const a = document.activeElement;
    if (open && (!a || a === document.body)) document.querySelector<HTMLElement>(`.fa-foot-actions button[aria-label="${t('side.settings')}"]`)?.focus();
    setOpen(false); setConfirming(null);
  }, [idle, open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { const n = e.target as Node; if (!pop.current?.contains(n) && !btn.current?.contains(n)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  if (idle) return null;
  const sum = summarize(running);
  const label = running.length === 0 ? t('task.doneBtn', { n: formatNumber(finished.length) }) : sum.count === 1 ? t('task.btnOne') : tn('task.btn', { n: sum.count });
  const head = running.length === 1 ? taskTitle(running[0]) : kindLabel(running[0]?.kind ?? 'other');
  const num = running.length === 0 ? '' : sum.single && sum.total !== null ? progressText({ done: sum.done, total: sum.total, unit: running[0].unit }) : sum.count > 1 ? formatNumber(sum.count) : '';
  const cancellable = running.filter(x => x.cancellable && x.state !== 'cancelling');
  const cancelEvery = () => { cancellable.forEach(x => { void api.taskCancel(x.id).catch(() => undefined); }); };
  const cancel = (r: TaskRow) => { setConfirming(null); r.tasks.filter(x => x.cancellable && x.state !== 'cancelling').forEach(x => { void api.taskCancel(x.id).catch(() => undefined); }); };

  const popover = (
        <div ref={pop} id={id} className={`fa-taskpop${fixedAt ? ' fixed' : ''}`} style={fixedAt ?? undefined} role="dialog" aria-label={t('task.title')} data-testid="task-popover">
          <ul className="fa-task-list">
            {rows.map(r => <Row key={r.key} row={r} onPause={paused => { r.tasks.filter(x => x.pausable).forEach(x => { void (paused ? api.taskResume(x.id) : api.taskPause(x.id)).catch(() => undefined); }); }} onUndo={f => { void api.gfAutoUndo(f).then(() => { setUndoable(s => { const n = new Set(s); n.delete(f); return n; }); useOnlineStore.getState().bump(); }, () => undefined); }} undoable={undoable} confirming={confirming === r.key} onAsk={() => setConfirming(r.key)} onKeep={() => setConfirming(null)} onCancel={() => cancel(r)} />)}
          </ul>
        </div>
  );

  return (
    <div className="fa-taskwrap">
      <Tooltip label={running.length === 0 ? label : `${label} · ${head}`} disabled={open}>
        <button ref={btn} type="button" className="fa-iconbtn fa-taskbtn" data-testid="task-button" onContextMenu={e => { e.preventDefault(); setOpen(false); setMenu({ x: e.clientX, y: e.clientY }); }} onKeyDown={e => { if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); setOpen(false); setMenu({ rect: e.currentTarget.getBoundingClientRect() }); } }} aria-label={label} aria-expanded={open} aria-controls={id} aria-haspopup="dialog" onClick={() => { if (!open) { const r = btn.current?.getBoundingClientRect(); const col = !!btn.current?.closest('.fa-side'); setFixedAt(col && r ? { left: r.right + 6, bottom: Math.max(8, window.innerHeight - r.bottom) } : null); } setOpen(o => !o); }}>
          {running.length === 0 ? <Icon name="check" size={16} /> : <Ring value={sum.progress} />}
          {num && <span className="fa-task-count" data-testid="task-count">{num}</span>}
        </button>
      </Tooltip>
      {menu && <Menu anchor={menu} label={t('task.title')} focusFirst returnFocus={btn.current} onClose={() => setMenu(null)} entries={[{ id: 'cancelAll', label: t('task.cancelAll'), disabled: cancellable.length === 0, reason: t('task.nothingToCancel'), onSelect: cancelEvery }]} />}
      {open && (fixedAt ? createPortal(popover, document.body) : popover)}
    </div>
  );
}
