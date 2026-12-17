import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { userTagsFirst } from '../../store/tags';
import type { ReactNode } from 'react';
import type { Api, CollectionDto, FaceKeyDto, TagDto } from '../../api';
import type { CaseSummaryDto } from '../../bindings';
import { dropFacesInto } from '../dnd/dropFaces';
import type { FaceRow } from '../../features/library-grid/types';
import { useNoticeStore } from '../../store/notices';
import { dropFromSelection, rowKey, useFavoriteStore, useSelectionStore, useStarDelta } from '../../store/selection';
import { faceKey, useUiStore } from '../../store/ui';
import { useActivationFlow } from '../activation/useActivationFlow';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { NamePrompt } from '../ui/NamePrompt';
import { compareRows, pairRows } from '../main/SelectionPill';
import { buildFaceMenu, faceName, projectEntries, type FaceMenuActions } from './faceMenuModel';
import { fetchFamilyScope } from './familyScope';
import { runReanalyze } from './reanalyze';
import { t, formatNumber, tn } from '../../i18n';
import { CopyConfirmDialog } from '../library/CopyConfirmDialog';
import { libErr } from '../library/SyncDialog';

export type OpenOpts = { keyboard?: boolean; returnFocus?: HTMLElement | null; /** Mục riêng của nơi gọi, đặt trên đầu menu. */ extra?: readonly MenuEntry[] };
export interface FaceActionsApi {
  /** Menu ngữ cảnh đầy đủ cho 1 hoặc nhiều font. */
  openMenu(rows: readonly FaceRow[], at: MenuAnchor, opts?: OpenOpts): void;
  /** Chỉ danh sách dự án (nút "Thêm vào…" của thanh chọn: Font Set + Pairing). */
  openProjectMenu(rows: readonly FaceRow[], at: MenuAnchor, opts?: OpenOpts): void;
  /** Như `openProjectMenu`, nhưng danh sách font còn phải lấy (có thể chậm): menu hiện NGAY, `load` chạy song song và chỉ cần xong trước khi ghi. */
  openProjectMenuLazy(load: () => Promise<readonly FaceRow[]>, at: MenuAnchor, opts?: OpenOpts): void;
  setFavorite(rows: readonly FaceRow[], on: boolean): Promise<void>;
  setActive(rows: readonly FaceRow[], on: boolean): Promise<void>;
  isFavorite(row: FaceRow): boolean;
  /** "Chép vào Library": xếp bản chép nền cho các font chưa có (lô > 2 GB hỏi xác nhận một lần). */
  copyToLibrary(rows: readonly FaceRow[]): Promise<void>;
}

const Ctx = createContext<FaceActionsApi | null>(null);
/** Null khi không có provider (test riêng lẻ): nơi gọi bỏ qua và để menu mặc định của trình duyệt. */
export const useFaceActions = (): FaceActionsApi | null => useContext(Ctx);

const CHUNK = 12;
const keyOf = (r: FaceRow): FaceKeyDto => ({ hashHex: r.hashHex, faceIndex: r.faceIndex });
const what = (rows: readonly FaceRow[]): string => (rows.length === 1 ? `«${faceName(rows[0])}»` : tn('faces.nFonts', { n: formatNumber(rows.length) }));
const errText = (e: unknown): string => (e as { message?: string } | null)?.message ?? String(e);
const say = (kind: 'info' | 'error', text: string): void => void useNoticeStore.getState().push({ kind, text });

export async function copyText(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); return; } catch { /* WebView không cho: thử cách cũ */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error(t('faces.clipboardFail'));
}

type CopyAsk = { rows: readonly FaceRow[]; bytes: number };
type MenuState = { kind: 'full' | 'projects'; rows: readonly FaceRow[]; anchor: MenuAnchor; opts: OpenOpts; /** Font đang được lấy: hành động chờ nó rồi mới ghi. */ pending?: Promise<readonly FaceRow[]> };
const NO_ROWS: readonly FaceRow[] = [];
type PromptState = { kind: 'project' | 'tag'; rows: readonly FaceRow[]; anchor: MenuAnchor };

export function FaceActionsProvider({ api, children }: { api: Api; children: ReactNode }): React.JSX.Element {
  const flow = useActivationFlow(api);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [copyAsk, setCopyAsk] = useState<CopyAsk | null>(null);
  const [data, setData] = useState<{ cols: CollectionDto[]; tags: TagDto[]; cases: CaseSummaryDto[] } | null>(null);
  const active = useUiStore(s => s.active);
  const flowRef = useRef(flow); flowRef.current = flow;
  const anchorRef = useRef<MenuAnchor>({ x: 0, y: 0 });

  // Đọc store tại thời điểm gọi → `value` của context ổn định, không làm cả lưới vẽ lại mỗi lần đổi yêu thích.
  const isFavorite = useCallback((r: FaceRow) => useFavoriteStore.getState().overrides.get(r.faceId) ?? r.isFavorite, []);

  // Mỗi lần mở menu: nạp danh sách dự án/thẻ mới nhất (có thể vừa đổi ở thanh bên).
  const menuRows = menu?.rows;
  useEffect(() => {
    if (!menuRows) return;
    let alive = true;
    setData(null);
    Promise.all([api.listCollections(), api.listTags(), api.listCases().catch(() => [] as CaseSummaryDto[])]).then(
      ([cols, tags, cases]) => { if (alive) setData({ cols, tags: userTagsFirst(tags), cases }); },
      e => { if (alive) { setData({ cols: [], tags: [], cases: [] }); say('error', t('faces.listFail', { msg: errText(e) })); } },
    );
    return () => { alive = false; };
  }, [menuRows, api]);

  const setFavorite = useCallback(async (rows: readonly FaceRow[], on: boolean) => {
    const todo = rows.filter(r => isFavorite(r) !== on);
    if (!todo.length) return;
    const done: FaceRow[] = []; const failed: string[] = [];
    useStarDelta.getState().add(on ? todo.length : -todo.length);
    for (let i = 0; i < todo.length; i += CHUNK) {
      const part = todo.slice(i, i + CHUNK);
      const res = await Promise.allSettled(part.map(r => api.setFavorite(keyOf(r), on)));
      res.forEach((r, j) => (r.status === 'fulfilled' ? done.push(part[j]) : failed.push(errText(r.reason))));
    }
    if (done.length) {
      useFavoriteStore.getState().set(done, on);
      say('info', on ? t('faces.favAdded', { what: what(done) }) : t('faces.favRemoved', { what: what(done) }));
      const reload = !on && useUiStore.getState().view === 'star';
      if (reload) dropFromSelection(done); // lưới sắp nạp lại và các thẻ này không còn trong truy vấn
      useUiStore.getState().bumpLibrary(reload);
    }
    if (failed.length) { useStarDelta.getState().add(on ? -failed.length : failed.length); say('error', t('faces.favFailed', { n: failed.length, msg: failed[0] })); }
  }, [api, isFavorite]);

  const setActive = useCallback(async (rows: readonly FaceRow[], on: boolean) => {
    const faces = rows.filter(r => !r.missing).map(keyOf);
    if (faces.length) await flowRef.current.toggle(faces, on);
  }, []);

  const addToProject = useCallback(async (rows: readonly FaceRow[], id: number, name: string) => {
    try {
      await api.addToCollection(id, rows.map(keyOf));
      say('info', t('faces.addedTo', { what: what(rows), name }));
      useUiStore.getState().bumpLibrary(false);
    } catch (e) { say('error', t('faces.addFail', { name, msg: errText(e) })); }
  }, [api]);

  /** Chép vào Library: chỉ các font chưa có (`none`) và còn file. `confirmed` = người dùng đã đồng ý lô lớn. */
  const copyToLibrary = useCallback(async (rows: readonly FaceRow[], confirmed = false): Promise<void> => {
    const todo = rows.filter(r => r.libraryState === 'none' && !r.missing);
    if (!todo.length) { say('info', t('lib.copy.nothing')); return; }
    try {
      const r = await api.libraryQueueAdd(todo.map(keyOf), confirmed);
      if (r.needsConfirmBytes !== null) { setCopyAsk({ rows: todo, bytes: r.needsConfirmBytes }); return; }
      const parts = [r.queued > 0 ? tn('lib.copy.queued', { n: r.queued }) : '', r.already > 0 ? t('lib.copy.already', { n: formatNumber(r.already) }) : '', r.unavailable > 0 ? t('lib.copy.unavailable', { n: formatNumber(r.unavailable) }) : ''].filter(Boolean);
      say(r.unavailable > 0 && r.queued === 0 ? 'error' : 'info', parts.join(' · ') || t('lib.copy.nothing'));
    } catch (e) { say('error', libErr(e)); }
  }, [api]);

  const actions: FaceMenuActions = useMemo(() => ({
    openDetail: r => { useUiStore.getState().select(faceKey(r)); },
    viewFamily: r => {
      fetchFamilyScope(api, r.family).then(
        scope => useUiStore.getState().openFamily(scope),
        e => say('error', errText(e)),
      );
    },
    findSimilar: r => { const ui = useUiStore.getState(); ui.select(faceKey(r)); ui.setPanelTab('sim'); },
    pairWith: r => { const ui = useUiStore.getState(); ui.select(faceKey(r)); ui.setPanelTab('pair'); },
    compare: compareRows,
    pairThese: pairRows,
    setFavorite: (rows, on) => void setFavorite(rows, on),
    addToProject: (rows, id, name) => void addToProject(rows, id, name),
    addToCase: (rows, id, name) => void dropFacesInto(api, rows, { kind: 'case', id, name }),
    newProject: rows => setPrompt({ kind: 'project', rows, anchor: anchorRef.current }),
    tag: (rows, id, name) => {
      api.tagFaces(id, rows.map(keyOf)).then(
        () => { say('info', t('faces.tagged', { name, what: what(rows) })); useUiStore.getState().bumpLibrary(false); },
        e => say('error', t('faces.tagFail', { name, msg: errText(e) })),
      );
    },
    newTag: rows => setPrompt({ kind: 'tag', rows, anchor: anchorRef.current }),
    setActive: (rows, on) => void setActive(rows, on),
    reveal: r => { api.revealInFinder(keyOf(r)).catch(e => say('error', t('faces.finderFail', { msg: errText(e) }))); },
    copyToLibrary: rows => void copyToLibrary(rows),
    reanalyze: rows => void runReanalyze(api, rows.map(keyOf)),
    copyNames: rows => {
      copyText(rows.map(faceName).join('\n')).then(
        () => say('info', rows.length === 1 ? t('faces.copiedOne') : t('faces.copiedN', { n: formatNumber(rows.length) })),
        e => say('error', errText(e)),
      );
    },
    removeFromProject: (rows, id) => {
      api.removeFromCollection(id, rows.map(keyOf)).then(
        () => { say('info', t('faces.removed', { what: what(rows) })); useSelectionStore.getState().clear(); useUiStore.getState().bumpLibrary(true); },
        e => say('error', t('faces.removeFail', { msg: errText(e) })),
      );
    },
  }), [api, setFavorite, setActive, addToProject, copyToLibrary]);

  const open = useCallback((kind: MenuState['kind'], rows: readonly FaceRow[], anchor: MenuAnchor, opts: OpenOpts = {}) => {
    if (!rows.length) return;
    anchorRef.current = anchor;
    setPrompt(null);
    setMenu({ kind, rows, anchor, opts });
  }, []);

  const openLazy = useCallback((load: () => Promise<readonly FaceRow[]>, anchor: MenuAnchor, opts: OpenOpts = {}) => {
    anchorRef.current = anchor;
    setPrompt(null);
    const pending = load();
    setMenu({ kind: 'projects', rows: NO_ROWS, anchor, opts, pending });
    pending.catch(e => { setMenu(m => (m?.pending === pending ? null : m)); say('error', t('fam.actFail', { msg: errText(e) })); });
  }, []);

  const value = useMemo<FaceActionsApi>(() => ({
    openMenu: (rows, at, opts) => open('full', rows, at, opts),
    openProjectMenu: (rows, at, opts) => open('projects', rows, at, opts),
    openProjectMenuLazy: openLazy,
    setFavorite, setActive, isFavorite, copyToLibrary,
  }), [open, openLazy, setFavorite, setActive, isFavorite, copyToLibrary]);

  const submitPrompt = async (name: string) => {
    const p = prompt!; setPrompt(null);
    try {
      if (p.kind === 'project') {
        const c = await api.createCollection(name, null);
        await addToProject(p.rows, c.id, c.name);
      } else {
        const tag = await api.createTag(name);
        await api.tagFaces(tag.id, p.rows.map(keyOf));
        say('info', t('faces.tagged', { name: tag.name, what: what(p.rows) }));
        useUiStore.getState().bumpLibrary(false);
      }
    } catch (e) { say('error', t(p.kind === 'project' ? 'faces.createProjectFail' : 'faces.createTagFail', { msg: errText(e) })); }
  };

  const entries = menu && (() => {
    // Font còn đang lấy: mỗi hành động chờ danh sách rồi mới ghi (menu không bị khoá, mục "Font Set mới…" cũng chờ).
    const pend = menu.pending;
    const lazy: FaceMenuActions = pend ? {
      ...actions,
      addToProject: (_r, id, name) => void pend.then(r => actions.addToProject(r, id, name), () => {}),
      addToCase: actions.addToCase && ((_r, id, name) => void pend.then(r => actions.addToCase!(r, id, name), () => {})),
      newProject: () => void pend.then(r => actions.newProject(r), () => {}),
    } : actions;
    const ctx = {
      view: useUiStore.getState().view, isFavorite, isActive: (r: FaceRow) => active.has(r.hashHex),
      collections: data?.cols ?? null, cases: data?.cases ?? null, tags: data?.tags ?? null, actions: lazy, extra: menu.opts.extra,
    };
    return menu.kind === 'projects' ? projectEntries(menu.rows, ctx) : buildFaceMenu(menu.rows, ctx);
  })();

  return (
    <Ctx.Provider value={value}>
      {children}
      {menu && entries && (
        <Menu key={`${menu.kind}:${menu.rows.map(rowKey).join('|')}`} anchor={menu.anchor} focusFirst={menu.opts.keyboard} returnFocus={menu.opts.returnFocus}
          label={menu.kind === 'projects' ? t('faces.addToProject') : t('faces.menuFont')} onClose={() => setMenu(null)} entries={entries} />
      )}
      {copyAsk && <CopyConfirmDialog count={copyAsk.rows.length} bytes={copyAsk.bytes} onClose={() => setCopyAsk(null)} onConfirm={() => { const a = copyAsk; setCopyAsk(null); void copyToLibrary(a.rows, true); }} />}
      {prompt && <NamePrompt label={prompt.kind === 'project' ? t('faces.projectName') : t('faces.tagName')} initial={prompt.kind === 'project' ? t('faces.newProjectName') : ''} anchor={prompt.anchor}
        onSubmit={n => void submitPrompt(n)} onCancel={() => setPrompt(null)} />}
    </Ctx.Provider>
  );
}

/** onContextMenu + phím ContextMenu/Shift+F10 cho một khối chứa font (kết quả Tương tự, ứng viên Ghép cặp…). Không có provider → rỗng. */
export function faceMenuProps(actions: FaceActionsApi | null, rows: readonly FaceRow[]): {
  onContextMenu?(e: React.MouseEvent<HTMLElement>): void; onKeyDown?(e: React.KeyboardEvent<HTMLElement>): void;
} {
  if (!actions) return {};
  return {
    onContextMenu: e => { e.preventDefault(); actions.openMenu(rows, { x: e.clientX, y: e.clientY }, { returnFocus: e.target instanceof HTMLElement ? e.target : null }); },
    onKeyDown: e => {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
      e.preventDefault();
      const el = e.target as HTMLElement; const r = el.getBoundingClientRect();
      actions.openMenu(rows, { x: r.left + 8, y: r.bottom }, { keyboard: true, returnFocus: el });
    },
  };
}
