import { useEffect, useMemo, useRef, useState } from 'react';
import type { Api } from '../../api';
import { CmdError } from '../../api';
import type { GfCategoryDto, GfFamilyDto, GfSearchDto, GfStateDto } from '../../api/onlineTypes';
import { formatDate, formatNumber, hasKey, t, type I18nKey } from '../../i18n';
import { gfPreview } from '../../store/gfPreview';
import { useNoticeStore } from '../../store/notices';
import { useOnlineStore } from '../../store/online';
import { shownTasks, useTaskHubStore } from '../../store/taskHub';
import { useUiStore } from '../../store/ui';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { termName, TermTip } from '../ui/terms';
import { catTerm, GfCard, STATE_ICON } from './GfCard';
import { useGfPages } from './useGfPages';
import './online.css';

const CATS: GfCategoryDto[] = ['sans-serif', 'serif', 'display', 'handwriting', 'monospace'];
const AXES = ['wght', 'wdth', 'opsz', 'ital', 'slnt'] as const;
const STATES: GfStateDto[] = ['notDownloaded', 'downloaded', 'active', 'updateAvailable'];
const CARD_MIN = 250; const GAP = 12; const ROW_H = 136; const OVERSCAN = 1;

const toggle = <T,>(a: T[], v: T): T[] => (a.includes(v) ? a.filter(x => x !== v) : [...a, v]);
const SORTS = ['name', 'dateAdded'] as const;
export const codeOf = (e: unknown): string => (e instanceof CmdError ? e.code : 'internal');
export const errText = (code: string): string => (hasKey(`on.err.${code}`) ? t(`on.err.${code}` as I18nKey) : t('on.err.other', { code }));

export function GoogleFontsPage({ api }: { api: Api }): React.JSX.Element {
  const rev = useOnlineStore(s => s.rev);
  const status = useOnlineStore(s => s.status);
  const sample = useUiStore(s => s.sample);
  const tasks = useTaskHubStore(s => s.tasks);
  const previews = gfPreview.useStore(s => s.state);
  const push = useNoticeStore(s => s.push);
  useEffect(() => { void useOnlineStore.getState().refresh(api); }, [api]); // vào Online Sources: hỏi danh mục mới (BE giới hạn một lần/ngày)

  const [search, setSearch] = useState('');
  const [cats, setCats] = useState<GfCategoryDto[]>([]);
  const [axes, setAxes] = useState<string[]>([]);
  const [vi, setVi] = useState(false);
  const [states, setStates] = useState<GfStateDto[]>([]);
  const [sort, setSort] = useState<(typeof SORTS)[number]>('name');
  const [menu, setMenu] = useState<{ f: GfFamilyDto; anchor: MenuAnchor; el: HTMLElement } | null>(null);
  const [removing, setRemoving] = useState<GfFamilyDto | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const base = useMemo<Omit<GfSearchDto, 'offset' | 'limit'>>(() => ({ query: search.trim() || undefined, category: cats, axes, vietnamese: vi || undefined, state: states, sort }), [search, cats, axes, vi, states, sort]);
  const [debounced, setDebounced] = useState(base);
  useEffect(() => { const id = setTimeout(() => setDebounced(base), 160); return () => clearTimeout(id); }, [base]);
  const pages = useGfPages(api, debounced, rev);
  const filtered = !!(base.query || cats.length || axes.length || vi || states.length);

  // Cuộn ảo: chỉ dựng hàng đang hiện (+1 hàng đệm); thẻ dựng ra là thẻ xin xem trước.
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 960, h: 600, top: 0 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => setView(v => ({ w: el.clientWidth || v.w, h: el.clientHeight || v.h, top: el.scrollTop }));
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const cols = Math.max(1, Math.floor((view.w + GAP) / (CARD_MIN + GAP)));
  const total = pages.total ?? 0;
  const rows = Math.ceil(total / cols);
  const first = Math.max(0, Math.floor(view.top / (ROW_H + GAP)) - OVERSCAN);
  const last = Math.min(rows - 1, Math.ceil((view.top + view.h) / (ROW_H + GAP)) + OVERSCAN);
  useEffect(() => { if (rows > 0) pages.need(first * cols, Math.min(total - 1, (last + 1) * cols - 1)); });
  useEffect(() => { box.current?.scrollTo?.({ top: 0 }); setView(v => ({ ...v, top: 0 })); }, [debounced]);

  const jobOf = useMemo(() => {
    const m = new Map<string, (typeof tasks)[string]>();
    for (const x of shownTasks({ rev: 0, tasks, done: {} })) if (x.groupKey?.startsWith('gf:') && typeof x.titleArgs.family === 'string') m.set(x.titleArgs.family, x);
    return m;
  }, [tasks]);

  const fail = (e: unknown) => push({ kind: 'error', text: errText(codeOf(e)) });
  const run = (f: GfFamilyDto, go: () => Promise<unknown>) => {
    setPending(p => new Set(p).add(f.family));
    void go().catch(fail).finally(() => { setPending(p => { const n = new Set(p); n.delete(f.family); return n; }); useOnlineStore.getState().bump(); });
  };
  const actions = {
    onActivate: (f: GfFamilyDto) => run(f, () => api.gfDownload(f.family, true)),
    onUpdate: (f: GfFamilyDto) => run(f, () => api.gfUpdate(f.family)),
    onDeactivate: (f: GfFamilyDto) => run(f, () => api.gfDeactivate(f.family)),
    onMenu: (f: GfFamilyDto, el: HTMLElement) => setMenu({ f, el, anchor: { rect: el.getBoundingClientRect() } }),
  };
  const confirmRemove = () => {
    const f = removing; if (!f) return;
    setRemoving(null);
    // BE từ chối gỡ họ đang bật (lỗi `active`): tắt trước, đúng như hộp xác nhận đã nói.
    const wasActive = f.state === 'active';
    void (wasActive ? api.gfDeactivate(f.family) : Promise.resolve()).then(() => api.gfRemoveDownload(f.family)).then(r => {
      useOnlineStore.getState().bump();
      push({ kind: 'info', key: `gf-rm:${f.family}`, text: t('on.rm.done', { family: f.family }), action: { label: t('on.undo'), run: () => {
        // Hoàn tác trả lại file, và nếu họ đang bật trước khi gỡ thì bật lại các face đã tắt (họ đã tải nên chỉ kích hoạt, không tải lại).
        void api.gfUndoRemove(r.undoToken).then(() => (wasActive ? api.gfDownload(f.family, true) : undefined)).then(() => useOnlineStore.getState().bump(), fail);
      } } });
    }, fail);
  };
  const menuEntries = (f: GfFamilyDto): MenuEntry[] => [
    ...(f.state === 'notDownloaded' ? [{ id: 'dl', label: t('on.act.download'), icon: <Icon name="download" size={14} />, onSelect: () => run(f, () => api.gfDownload(f.family, false)) }] : []),
    ...(f.state !== 'notDownloaded' ? [{ id: 'rm', label: t('on.act.remove'), icon: <Icon name="x" size={14} />, danger: true, onSelect: () => setRemoving(f) }] : []),
  ];
  const clear = () => { setSearch(''); setCats([]); setAxes([]); setVi(false); setStates([]); };

  if (pages.error && pages.total === null) {
    // Không có cache + ngoại tuyến: biểu ngữ riêng (không phải lỗi chung).
    if (pages.error === 'offline' || (status?.offline && !status.available)) {
      return (
        <div className="fa-gf-page" data-testid="gf-page">
          <div className="fa-gf-center" role="status" data-testid="gf-offline"><Icon name="eject" size={18} /><p>{t('on.nocat.offline')}</p><p className="fa-gf-dim">{t('on.nocat.tip')}</p><button type="button" className="fa-gf-btn" onClick={pages.retry}>{t('on.retry')}</button></div>
        </div>
      );
    }
    return (
      <div className="fa-gf-page" data-testid="gf-page">
        <div className="fa-gf-center" role="alert"><p>{t('on.error')}</p><p className="fa-gf-dim">{errText(pages.error)}</p><button type="button" className="fa-gf-btn" onClick={pages.retry}>{t('on.retry')}</button></div>
      </div>
    );
  }

  return (
    <div className="fa-gf-page" data-testid="gf-page">
      <header className="fa-gf-head">
        <h2><Icon name="srcGoogle" size={18} /><span>{t('on.gf')}</span></h2>
        <Tooltip label={t('on.gf.tip', { n: formatNumber(status?.familyCount ?? 0) })}><span className="fa-gf-count" data-testid="gf-count" tabIndex={0}>{pages.total === null ? '…' : filtered ? t('on.count.of', { n: formatNumber(total), total: formatNumber(status?.familyCount ?? total) }) : t('on.count', { n: formatNumber(total) })}</span></Tooltip>
        {status?.offline && <Tooltip label={t('on.offline.tip', { date: status.fetchedAt ? formatDate(status.fetchedAt) : '—' })}><span className="fa-gf-offline" data-testid="gf-offline" tabIndex={0}><Icon name="eject" size={12} />{t('on.offline')}</span></Tooltip>}
        <label className="fa-gf-search"><Icon name="search" size={14} /><input type="search" value={search} placeholder={t('on.search')} aria-label={t('on.search.aria')} data-testid="gf-search" onChange={e => setSearch(e.target.value)} /></label>
      </header>

      <div className="fa-gf-filters" role="toolbar" aria-label={t('on.gf')}>
        <TermTip term="class" extra={t('on.cat.tip')}><span className="fa-gf-lbl" tabIndex={0}>{t('on.cat')}</span></TermTip>
        {CATS.map(c => <button key={c} type="button" className="fa-gf-chip" aria-pressed={cats.includes(c)} data-testid={`gf-cat-${c}`} onClick={() => setCats(toggle(cats, c))}><TermTip term={catTerm(c)}><span>{termName(catTerm(c))}</span></TermTip></button>)}
        <span className="fa-gf-sep" />
        <Tooltip label={t('on.axes.tip')}><span className="fa-gf-lbl" tabIndex={0}>{t('on.axes')}</span></Tooltip>
        {AXES.map(a => <Tooltip key={a} label={t(`on.axis.${a}` as I18nKey)}><button type="button" className="fa-gf-chip mono" aria-pressed={axes.includes(a)} data-testid={`gf-axis-${a}`} onClick={() => setAxes(toggle(axes, a))}>{a}</button></Tooltip>)}
        <span className="fa-gf-sep" />
        <Tooltip label={t('on.vi.tip')}><button type="button" className="fa-gf-chip" aria-pressed={vi} data-testid="gf-vi-filter" onClick={() => setVi(!vi)}>{t('on.vi')}</button></Tooltip>
        <span className="fa-gf-sep" />
        {STATES.map(s => (
          <Tooltip key={s} label={`${t(`on.state.${s}` as I18nKey)}. ${t(`on.state.${s}.tip` as I18nKey)}`}>
            <button type="button" className="fa-gf-chip icon" aria-pressed={states.includes(s)} aria-label={t(`on.state.${s}` as I18nKey)} data-testid={`gf-state-${s}`} onClick={() => setStates(toggle(states, s))}><Icon name={STATE_ICON[s]} size={13} /></button>
          </Tooltip>
        ))}
        <span className="fa-gf-spacer" />
        <label className="fa-gf-sort"><span>{t('on.sort')}</span>
          <select value={sort} data-testid="gf-sort" onChange={e => setSort(e.target.value as (typeof SORTS)[number])}>{SORTS.map(s => <option key={s} value={s}>{t(`on.sort.${s}` as I18nKey)}</option>)}</select>
        </label>
      </div>

      <div ref={box} className="fa-gf-scroll" data-testid="gf-scroll" onScroll={e => { const top = e.currentTarget.scrollTop; setView(v => ({ ...v, top })); }}>
        {pages.total === null
          ? <div className="fa-gf-center"><p className="fa-gf-dim">{t('on.loading')}</p></div>
          : total === 0
            ? <div className="fa-gf-center" data-testid="gf-empty"><p>{filtered ? t('on.empty') : t('on.nocat')}</p>{filtered ? <button type="button" className="fa-gf-btn" onClick={clear}>{t('on.empty.clear')}</button> : <p className="fa-gf-dim">{t('on.nocat.tip')}</p>}</div>
            : (
              <div className="fa-gf-spacer-y" style={{ height: rows * (ROW_H + GAP) }}>
                {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map(r => (
                  <div key={r} className="fa-gf-row" style={{ top: r * (ROW_H + GAP), height: ROW_H, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                    {Array.from({ length: cols }, (_, c) => {
                      const i = r * cols + c; if (i >= total) return null;
                      const f = pages.row(i);
                      return f
                        ? <GfCard key={f.family} api={api} f={f} sample={sample} previewState={previews[f.family]} actions={actions} job={jobOf.get(f.family) ?? (pending.has(f.family) ? PENDING : undefined)} />
                        : <div key={`s${i}`} className="fa-gf-card skeleton" aria-hidden />;
                    })}
                  </div>
                ))}
              </div>
            )}
      </div>

      {menu && <Menu entries={menuEntries(menu.f)} anchor={menu.anchor} label={t('on.act.more', { family: menu.f.family })} focusFirst returnFocus={menu.el} onClose={() => setMenu(null)} />}
      {removing && (
        <Modal title={t('on.rm.title', { family: removing.family })} onClose={() => setRemoving(null)}>
          <p data-testid="gf-rm-body">{t(removing.state === 'active' ? 'on.rm.bodyActive' : 'on.rm.body')}</p>
          <div className="fa-modal-actions"><button type="button" autoFocus onClick={() => setRemoving(null)}>{t('on.rm.cancel')}</button><button type="button" className="danger" data-testid="gf-rm-confirm" onClick={confirmRemove}>{t('on.rm.ok')}</button></div>
        </Modal>
      )}
    </div>
  );
}

const PENDING = { id: 'pending', rev: 0, kind: 'other', trigger: 'user', titleKey: '', titleArgs: {}, done: 0, total: null, unit: 'items', state: 'queued', cancellable: false, startedAt: 0 } as const;
