import { useCallback, useEffect, useRef, useState } from 'react';
import { CmdError, type Api, type CollectionDto, type SourceDto, type TagDto } from '../../api';
import type { CaseSummaryDto } from '../../bindings';
import type { ActivationReportDto } from '../../bindings';
import { AiPresence } from '../ai/AiPresence';
import { savedTheme, setWindowTitle, syncNativeTheme, toggleDark } from '../../theme';
import { useScanStore } from '../../store/scan';
import { useStarDelta } from '../../store/selection';
import { CloudDownloadControl } from './CloudDownload';
import { cancelSourceDownload, downloadSourceToMac, useCloudDownloadStore } from '../../store/cloudDownload';
import { CloudChip } from '../zero/CloudBanner';
import { cloudHint, notDownloadedOf } from '../zero/zeroStates';
import { dropTags, singleTagId, useUiStore } from '../../store/ui';
import { useTagsStore } from '../../store/tags';
import { busyPart } from '../activation/busyNotice';
import { useAppPickerStore } from '../../store/appPicker';
import { targetAt, useFaceDragStore } from '../../store/faceDrag';
import { useNoticeStore } from '../../store/notices';
import { ModelProgress } from './ModelProgress';
import { TaskTray } from './TaskTray';
import { NotificationBell } from './NotificationBell';
import { markReady, whenViewReady } from '../../store/readiness';
import { NestedSourceDialog, type Nesting } from './NestedSourceDialog';
import { CloudAsk } from './CloudAsk';
import { NavItem } from './NavItem';
import { newPairing, openPairing } from '../desk/openPairing';
import { t, tn } from '../../i18n';
import { NavSection } from './NavSection';
import { Icon } from './icons';
import { Rail, type AreaDot } from './Rail';
import { groupSets, searchSets } from './setsGroups';
import { SIDEBAR_AREAS, areaForView, loadSetPrefs, useSidebarStore, type SidebarArea } from '../../store/sidebar';
import { exportFaces } from './exportFonts';
import { isFontFile, parentDir, pickFolderWithDialog, useDropPaths, type DropAt } from './useDropPaths';
import { hoverFinderDrop, useFinderDropStore } from '../../store/finderDrop';
import { importPathsIntoTarget } from '../dnd/importDrop';
import './sidebar.css';
import { Tooltip } from '../ui/Tooltip';
import { Menu, type MenuAnchor } from '../ui/Menu';
import { openSmartSetEditor } from '../../store/smartEditor';
import { Modal } from '../Modal';
import { TagColourDialog, useTagColours } from './TagColour';
import { CONFIRM_ACTIVATE_FROM, CONFIRM_DEACTIVATE_FROM, CONFIRM_REANALYZE_FROM, buildSidebarMenu, type SidebarMenuKind } from './sidebarMenu';
import { NoteMark } from '../ui/noteMark';
import { SyncDialog, libErr } from '../library/SyncDialog';
import { runReanalyzeSource } from '../faces/reanalyze';
import { FolderChoiceDialog } from '../library/FolderChoiceDialog';
import '../library/library.css';
import { deleteFontList } from '../fontlists/deleteFontList';
import { useOnlineStore } from '../../store/online';
import { formatNumber } from '../../i18n';
import { RemoveSourceDialog } from '../sources/RemoveSourceDialog';
import { focusLibraryGrid } from '../sources/focusLibrary';
import { useActivationFlow } from '../activation/useActivationFlow';

type Props = { api: Api; pickFolder?: () => Promise<string | null>; onOpenSettings?: () => void };
type Counts = { all: number | null; star: number | null; dups: number | null };
type Nested = { newPath: string; existing: SourceDto; nesting: Nesting };
type Ctx = { kind: SidebarMenuKind; id: number | null; name: string; anchor: MenuAnchor; el: HTMLElement; keyboard: boolean; colActive?: number; srcActive?: number; favActive?: number };
type Confirm = { title: string; body: string; ok: string; run(): Promise<void> | void };
type Notice = { text: string; error?: boolean; action?: { label: string; run(): void } };
/** Thông báo của thanh bên đi qua toast chung: một chỗ duy nhất (khoá `side`), lỗi ở lại tới khi đóng. */
const SIDE_KEY = 'side';
const setNotice = (n: Notice | null): void => {
  const store = useNoticeStore.getState();
  if (!n) { store.dismissKey(SIDE_KEY); return; }
  store.push({ kind: n.error ? 'error' : 'info', key: SIDE_KEY, text: n.text, action: n.action, ttlMs: n.action ? 30_000 : undefined });
};

/** Tag hệ thống (style:/mood:/use:): do danh mục sở hữu, không đổi tên/xoá từ thanh bên. */
const isSystemTag = (name: string): boolean => /^(style|mood|use):/.test(name);
const tl = t; // `t` bị che bởi tham số Thẻ trong vòng lặp
const prefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export const cloudTip = (): string => t('side.cloudTip');

/** Tên hiển thị của thư mục theo dõi. Trùng tên với hàng Library thật (vd. thư mục "Library" của Organized cũ) thì kèm tên thư mục cha để không có HAI hàng "Library". */
export function watchedLabel(s: { name: string; path: string | null }, hasLibrary: boolean): string {
  if (!hasLibrary || s.name.trim().toLowerCase() !== t('lib.name').trim().toLowerCase()) return s.name;
  const parent = (s.path ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).slice(-2, -1)[0];
  return parent ? `${s.name} · ${parent}` : s.name;
}

/** Kéo lướt qua mục rail: chuyển bảng ngay (thu gọn thì mở bảng nổi), không cần thả tay. */
function springRail(x: number, y: number): void {
  const a = document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-rail-area]')?.dataset.railArea as SidebarArea | undefined;
  if (a) useSidebarStore.setState({ area: a, fly: useUiStore.getState().sidebarCollapsed });
}

export function SidebarToggle(): React.JSX.Element {
  const collapsed = useUiStore(s => s.sidebarCollapsed);
  const toggle = useUiStore(s => s.toggleSidebar);
  return (
    <Tooltip label={collapsed ? t('side.expand') : t('side.collapse')} side="right">
      <button type="button" className="fa-iconbtn" aria-pressed={collapsed} aria-label={collapsed ? t('side.expand') : t('side.collapse')} onClick={toggle}>
        <Icon name="panel" />
      </button>
    </Tooltip>
  );
}

export function Sidebar({ api, pickFolder = pickFolderWithDialog, onOpenSettings }: Props): React.JSX.Element {
  const view = useUiStore(s => s.view);
  const tag = useUiStore(s => { const id = singleTagId(s.filters); return id === null ? null : String(id); });
  const open = useUiStore(s => s.openSections);
  const dragOver = useFaceDragStore(s => s.drag?.over ?? null);
  const dragging = useFaceDragStore(s => s.drag !== null);
  const tagOver = (id: number) => (dragOver?.kind === 'tag' && dragOver.id === id ? (dragOver.valid ? 'ok' : 'no') : undefined);
  const collapsed = useUiStore(s => s.sidebarCollapsed);
  const scanVersion = useScanStore(s => s.version);
  const sourcesRev = useScanStore(s => s.sourcesRev);
  const scanning = useScanStore(s => s.scanning);
  const access = useScanStore(s => s.access);
  const cloud = useScanStore(s => s.cloud);
  const dlRuns = useCloudDownloadStore(s => s.runs);
  // Nguồn đã chạy "Tải về máy" trong phiên này: tải xong vẫn giữ dòng phụ (✓M) để các nguồn bên dưới không giật. Không áp cho nguồn đã tải hết từ trước.
  const hadRun = useRef(new Set<number>());
  for (const id in dlRuns) hadRun.current.add(Number(id));
  const keepsLine = (s: SourceDto) => hadRun.current.has(s.id) && s.available && s.faceCount > 0;
  const cloudNow = Object.values(cloud).reduce((a, b) => a + b, 0);
  const addRequest = useUiStore(s => s.addFolderRequest);
  const cmpSession = useUiStore(s => s.compareSession);
  const cmpOpen = useUiStore(s => s.compare !== null);
  const libraryRev = useUiStore(s => s.libraryRev);
  // "Đang bật" đếm theo store (nạp lại sau mỗi lần bật/tắt), không theo lần nạp thanh bên: bật xong con số phải đổi ngay.
  const activeCount = useUiStore(s => s.active.size);
  const { setView, setTag, toggleSection } = useUiStore.getState();
  const online = useOnlineStore(s => s.status);
  const onlineSupported = useOnlineStore(s => s.supported);
  const onlineRev = useOnlineStore(s => s.rev);
  const onlineUpdates = useOnlineStore(s => s.updates);
  useEffect(() => { void useOnlineStore.getState().load(api); }, [api, onlineRev]);
  // Mở app: hỏi danh mục mới một lần (BE không làm lúc boot). Sau lần load đầu mới biết nhóm có được hỗ trợ/bật không.
  useEffect(() => { void useOnlineStore.getState().load(api).then(() => useOnlineStore.getState().refresh(api)); }, [api]);

  const [sources, setSources] = useState<SourceDto[]>([]);
  const [cols, setCols] = useState<CollectionDto[]>([]);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [cases, setCases] = useState<CaseSummaryDto[]>([]);
  const studioOpen = useUiStore(s => s.studio || s.desk !== null);
  const [counts, setCounts] = useState<Counts>({ all: null, star: null, dups: null });
  const starDelta = useStarDelta(s => s.n);
  const [nested, setNested] = useState<Nested | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renamingTag, setRenamingTag] = useState<number | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const activation = useActivationFlow(api);
  // Tag tạo từ Google Fonts có thể rất nhiều: gom một nhóm gập lại, để tag của người dùng không bị chìm.
  const [googleToggle, setGoogleToggle] = useState<boolean | null>(null);
  const [removingSrc, setRemovingSrc] = useState<SourceDto | null>(null);
  const [syncing, setSyncing] = useState<SourceDto | null>(null);
  const [colouring, setColouring] = useState<TagDto | null>(null);
  const [tagColours, setTagColour] = useTagColours(api);
  const [choosing, setChoosing] = useState<string | null>(null);
  const library = sources.find(s => s.kind === 'library');
  const watched = sources.filter(s => s.kind !== 'library');
  const recentCount = useUiStore(s => s.recentViews.length);
  const scanningNow = useScanStore(s => s.scanning);

  // Mỗi nhánh tự setState ngay khi xong; lỗi/chậm của một nhánh (vd đếm trùng khi đang quét) không chặn các nhánh khác.
  // Một lần nạp chạy tại một thời điểm: yêu cầu đến lúc đang chạy gộp thành đúng 1 lần chạy lại (không xếp chồng IPC tranh khoá DB).
  const alive = useRef(true); const running = useRef(false); const again = useRef(false); const loaded = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const loadOnce = useCallback(async () => {
    const live = () => alive.current;
    const core = Promise.all([
      api.listSources().then(x => { if (live()) setSources(x); }),
      api.listTags().then(t => {
        if (!live()) return;
        setTags(t); useTagsStore.getState().set(t);
        // Thẻ đã xoá nơi khác mà bộ lọc còn giữ id: dọn, để không lọc ra rỗng với chip vô danh.
        const have = new Set(t.map(x => x.id)); const cur = useUiStore.getState().filters;
        if (cur.tagIds?.some(id => !have.has(id))) useUiStore.getState().setFilters(cur.tagIds.every(id => !have.has(id)) ? dropTags(cur) : { ...cur, tagIds: cur.tagIds.filter(id => have.has(id)) });
      }),
    ]);
    // Splash chỉ chờ nguồn và tag. Font Set (đọc nó tính lại Smart Set), số đếm, đếm trùng và Pairing đợi trang đầu của lưới: ở 100k chúng tranh khoá Store với nó.
    await core; markReady('sidebar');
    await whenViewReady();
    if (!live()) return;
    await Promise.all([
      api.listCollections().then(x => { if (live()) setCols(x); }),
      api.queryFaces({ limit: 1 }).then(r => { if (live()) setCounts(c => ({ ...c, all: r.total })); }, () => undefined),
      api.queryFaces({ favoritesOnly: true, limit: 1 }).then(r => { if (live()) { setCounts(c => ({ ...c, star: r.total })); useStarDelta.getState().reset(); } }, () => undefined),
      // Lỗi đọc trùng không làm hỏng thanh bên; chưa có số thì giữ số cũ (null lúc đầu → "…", lỗi lần đầu → 0).
      api.duplicateSummary({}).then(d => { if (live()) setCounts(c => ({ ...c, dups: d.total })); }, () => { if (live()) setCounts(c => (c.dups === null ? { ...c, dups: 0 } : c)); }),
      api.listCases().then(cs => { if (live()) setCases([...cs].sort((a, b) => b.openedAt - a.openedAt)); }, () => undefined), // Case lỗi không làm hỏng thanh bên
    ]);
  }, [api]);
  const refresh = useCallback(async () => {
    if (running.current) { again.current = true; return; }
    running.current = true;
    try { do { again.current = false; await loadOnce(); } while (again.current && alive.current); }
    finally { running.current = false; loaded.current = true; markReady('sidebar'); }
  }, [loadOnce]);
  // Lần nạp đầu chưa xong thì bump/libraryRev đến sớm không kích thêm lần nạp: lần đang chạy sẽ lấy số mới nhất.
  useEffect(() => { if (running.current && !loaded.current) return; refresh().catch(e => setNotice({ error: true, text: t('side.loadFail', { msg: e?.message ?? e }) })); }, [refresh, scanVersion, libraryRev]);
  // sourcesRev (quét changed=false còn file chưa tải, tải cloud xong/huỷ) chỉ đổi số liệu nguồn: nạp lại mỗi danh sách nguồn, không chạy cả loadOnce (thẻ, tag, queryFaces, trùng, case).
  const lastSourcesRev = useRef(sourcesRev);
  useEffect(() => {
    if (lastSourcesRev.current === sourcesRev) return;
    lastSourcesRev.current = sourcesRev;
    api.listSources().then(x => { if (alive.current) setSources(x); }, () => {});
  }, [api, sourcesRev]);
  // Dự án/Case có thể được tạo ngoài luồng thanh bên (Desk, lệnh ngoài, cửa sổ khác): nạp lại khi cửa sổ lấy lại focus.
  useEffect(() => {
    const onFocus = () => { if (!useScanStore.getState().scanning) refresh().catch(() => undefined); }; // đang quét: đã có nhịp bump, không chồng thêm truy vấn
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const addPath = useCallback(async (path: string) => {
    try {
      const s = await api.addSource(path);
      await refresh();
      setView(`src:${s.id}`);
      setNotice(null);
    } catch (e) {
      if (e instanceof CmdError && e.code === 'nested_source') {
        const d = (e.detail ?? {}) as { existingId?: number; existingPath?: string };
        const existing = (await api.listSources()).find(x => x.id === d.existingId);
        const norm = (p: string) => p.replace(/[\\/]+$/, '');
        if (!existing?.path) setNotice({ text: t('side.nested') });
        else if (norm(path) === norm(existing.path)) {
          setNotice({ text: t('side.exists', { name: existing.name }), action: { label: t('side.viewSource'), run: () => { setView(`src:${existing.id}`); setNotice(null); } } });
        } else setNested({ newPath: path, existing, nesting: norm(path).startsWith(`${norm(existing.path)}/`) ? 'inside' : 'contains' });
      } else setNotice({ error: true, text: t('side.addFail', { msg: (e as Error).message }) });
    }
  }, [api, refresh, sources, setView]);

  const replaceSource = async (n: Nested) => {
    setNested(null);
    try { await api.removeSource(n.existing.id); await addPath(n.newPath); }
    catch (e) { setNotice({ error: true, text: t('side.replaceFail', { msg: (e as Error).message }) }); }
  };
  /** Thư mục mới: khi đã có Library thì hỏi "Theo dõi" (mặc định) hay "Chép vào Library"; chưa có thì thêm như cũ. */
  const addFolder = useCallback((path: string) => { if (library) setChoosing(path); else void addPath(path); }, [library, addPath]);
  const chooseFolder = (choice: 'watch' | 'copy') => {
    const path = choosing; setChoosing(null);
    if (!path) return;
    if (choice === 'watch') { void addPath(path); return; }
    void api.libraryCopyFolder(path).then(() => useNoticeStore.getState().push({ kind: 'info', key: `libcopy:${path}`, text: t('lib.drop.copying', { name: String(path.split(/[\\/]/).filter(Boolean).pop()) }) }), e => useNoticeStore.getState().push({ kind: 'error', key: `libcopy:${path}`, text: libErr(e) }));
  };
  /** Thả file font rời: chép vào Library (bản gốc giữ nguyên); file trùng hash đã có thì chỉ báo. */
  const importFiles = (paths: string[]) => {
    void api.libraryImportFiles(paths.filter(isFontFile)).then(r => {
      const push = useNoticeStore.getState().push;
      if (r.queued > 0) push({ kind: 'info', text: tn('lib.drop.files', { n: r.queued }) });
      if (r.alreadyInLibrary > 0) push({ kind: 'info', text: tn('lib.drop.alreadyIn', { n: r.alreadyInLibrary }) });
    }, e => useNoticeStore.getState().push({ kind: 'error', text: libErr(e) }));
  };
  const onAddFont = async () => { const p = await pickFolder(); if (p) addFolder(p); };
  const lastAddRequest = useRef(addRequest);
  useEffect(() => { if (addRequest !== lastAddRequest.current) { lastAddRequest.current = addRequest; void onAddFont(); } }); // eslint-disable-line react-hooks/exhaustive-deps
  const onDrop = useCallback((paths: string[], at?: DropAt) => {
    const [first] = paths;
    if (!first) return;
    // G8: thả lên một Dự án/Case ở thanh bên → nhập thẳng vào đó (có Hoàn tác); thả chỗ khác → thêm Source như trước.
    const tg = at ? targetAt(at.x, at.y) : null;
    if (tg && (tg.kind === 'col' || tg.kind === 'case')) { void importPathsIntoTarget(api, paths, { kind: tg.kind, id: tg.id, name: tg.name }, () => void refresh()); return; }
    if (!isFontFile(first)) { addFolder(first); return; }
    if (library) { importFiles(paths); return; }
    const dir = parentDir(first);
    setNotice({ text: t('side.addFolder', { dir: String(dir.split(/[\\/]/).pop()) }), action: { label: t('side.add'), run: () => { setNotice(null); void addPath(dir); } } });
  }, [addPath, addFolder, library, api, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Bấm Case: mở trong Pairing Desk ở Combo chính (không có Combo chính thì Combo đầu). */
  const openCaseInDesk = async (id: number) => {
    try {
      await openPairing(api, id);
    } catch (e) {
      // Pairing đã bị xoá ở nơi khác mà danh sách còn cũ: nạp lại danh sách, nói bằng lời thường (không đưa chuỗi lỗi của kho ra).
      if (e instanceof CmdError && e.code === 'not_found') { setNotice({ text: t('side.caseGone') }); await refresh().catch(() => undefined); } else warn(e);
    }
  };
  const createCollection = async (name: string) => {
    setAdding(false);
    if (!name.trim()) return;
    const c = await api.createCollection(name.trim(), null);
    await refresh();
    setView(`col:${c.id}`);
  };
  const focusNav = (navId: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-nav-id="${navId}"]`)?.focus());
  const [renamingCase, setRenamingCase] = useState<number | null>(null);
  // Tên cửa sổ = tên Pairing đang mở, để vẫn biết đang ở đâu khi Studio không còn tiêu đề.
  const openPairingId = useUiStore(s => s.desk?.caseId ?? null);
  const openPairingName = cases.find(c => c.id === openPairingId)?.name ?? '';
  useEffect(() => { setWindowTitle(openPairingName); }, [openPairingName]);
  const endCaseRename = (id: number, refocus: boolean) => { setRenamingCase(null); if (refocus) focusNav(`case:${id}`); };
  /** Đổi tên Pairing ngay tại sidebar; rỗng hoặc không đổi → giữ tên cũ. */
  const commitCaseRename = async (id: number, old: string, raw: string, via: 'enter' | 'blur') => {
    const name = raw.trim();
    endCaseRename(id, via === 'enter');
    if (!name || name === old) return;
    try { await api.updateCase(id, { name }); await refresh(); } catch (e) { warn(e); }
  };
  const renameBusy = useRef(false);
  const endRename = (id: number, refocus: boolean) => { setRenaming(null); if (refocus) focusNav(`col:${id}`); };
  /** Enter / blur: rỗng → báo và giữ ô; lỗi → báo và giữ ô (không mất tên đã gõ); xong → trả focus về mục. */
  const commitRename = async (c: CollectionDto, raw: string, input: HTMLInputElement, via: 'enter' | 'blur') => {
    if (renameBusy.current) return;
    const name = raw.trim();
    if (name === c.name) { endRename(c.id, via === 'enter'); return; }
    if (!name) {
      if (via === 'blur') { endRename(c.id, false); return; }
      setNotice({ error: true, text: t('smenu.rename.empty') }); input.focus(); return;
    }
    renameBusy.current = true;
    try { await api.renameCollection(c.id, name); await refresh(); endRename(c.id, via === 'enter'); }
    catch (e) { warn(e); if (via === 'enter') input.focus(); }
    finally { renameBusy.current = false; }
  };
  const removeCollection = (id: number, name: string) => deleteFontList(api, { id, name }, {
    deleted: async () => { if (useUiStore.getState().view === `col:${id}`) setView('all'); await refresh(); },
    restored: refresh,
    fail: text => setNotice({ error: true, text }),
  });
  const focusTag = (id: number) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-tag-id="${id}"]`)?.focus());
  const tagRenameBusy = useRef(false);
  const endTagRename = (id: number, refocus: boolean) => { setRenamingTag(null); if (refocus) focusTag(id); };
  /** Enter / blur: rỗng hoặc lỗi → báo và giữ ô (không mất tên đã gõ); trùng tên → báo rõ, không gộp ngầm. */
  const commitTagRename = async (tg: TagDto, raw: string, input: HTMLInputElement, via: 'enter' | 'blur') => {
    if (tagRenameBusy.current) return;
    const name = raw.normalize('NFC').trim(); // cùng dạng với tên lưu (NFC): gõ "Phở" ở dạng tổ hợp không bị coi là đổi tên
    if (name === tg.name.normalize('NFC')) { endTagRename(tg.id, via === 'enter'); return; }
    if (!name) {
      if (via === 'blur') { endTagRename(tg.id, false); return; }
      setNotice({ error: true, text: t('smenu.tag.empty') }); input.focus(); return;
    }
    tagRenameBusy.current = true;
    try { await api.renameTag(tg.id, name); await refresh(); endTagRename(tg.id, via === 'enter'); }
    catch (e) {
      const code = e instanceof CmdError ? e.code : '';
      setNotice({ error: true, text: code === 'conflict' ? t('smenu.tag.conflict', { name }) : code === 'invalid_arg' ? t('smenu.tag.invalid') : code === 'not_found' ? t('smenu.tag.gone') : t('smenu.tag.fail', { msg: (e as Error)?.message ?? String(e) }) });
      if (code === 'not_found') { endTagRename(tg.id, false); await refresh().catch(() => undefined); } else if (via === 'enter') input.focus(); else endTagRename(tg.id, false);
    } finally { tagRenameBusy.current = false; }
  };
  const removeTag = async (tg: TagDto) => {
    const n = await api.deleteTag(tg.id);
    useNoticeStore.getState().push({ kind: 'info', text: t('smenu.delTag.done', { name: tg.name, n }) });
    await refresh();
  };
  const [addMenu, setAddMenu] = useState<{ rect: DOMRect; el: HTMLElement } | null>(null);
  const at = (e: { x: number; y: number; keyboard: boolean; el: HTMLElement }): MenuAnchor => (e.keyboard ? { rect: e.el.getBoundingClientRect() } : { x: e.x, y: e.y });
  const openCtx = (kind: SidebarMenuKind, id: number | null, name: string) => (e: { x: number; y: number; keyboard: boolean; el: HTMLElement }) => {
    setCtx({ kind, id, name, anchor: at(e), el: e.el, keyboard: e.keyboard });
    // Font Set / nguồn / Yêu thích: đếm font ĐANG BẬT (không phải số font) cho nhãn, ngưỡng xác nhận và trạng thái của "Tắt tất cả".
    const q = kind === 'collection' && id !== null ? { collectionId: id } : kind === 'source' && id !== null ? { sourceIds: [id] } : kind === 'favorites' ? { favoritesOnly: true } : null;
    if (q) {
      void api.queryFaces({ ...q, limit: 20000 }).then(p => {
        const on = useUiStore.getState().active;
        const n = new Set(p.items.filter(r => on.has(r.hashHex)).map(r => r.hashHex)).size;
        setCtx(cur => (cur && cur.kind === kind && cur.id === id ? { ...cur, [kind === 'collection' ? 'colActive' : kind === 'source' ? 'srcActive' : 'favActive']: n } : cur));
      }, () => undefined);
    }
  };
  const warn = (e: unknown) => setNotice({ error: true, text: t('side.opFail', { msg: (e as Error)?.message ?? String(e) }) });
  /** Báo kết quả tắt hàng loạt: đã tắt / lỗi / còn bật vì còn được giữ / cần xác nhận. Không im lặng khi có phần không tắt được. */
  const reportOff = (rep: ActivationReportDto, retry?: () => void, retried = false) => {
    const failed = rep.failed; const kept = rep.results.filter(r => r.outcome.kind === 'kept_active' || r.outcome.kind === 'held_by_collections').length;
    const summary = rep.changed > 0 || failed > 0 || kept > 0 || rep.needsConfirmation > 0;
    const busy = busyPart(rep);
    const parts: string[] = [];
    if (summary || !retried) { parts.push(failed ? tn('smenu.off.doneErr', { n: rep.changed, m: failed }) : tn('smenu.off.done', { n: rep.changed })); }
    if (kept) parts.push(t('smenu.off.kept', { k: kept }));
    if (rep.needsConfirmation) parts.push(t('smenu.off.confirm', { c: rep.needsConfirmation }));
    if (busy) parts.push(busy); // MỘT thông báo: kết quả + "N đang bận, sẽ thử lại"; không đẩy tóm tắt "0 đã tắt" khi thử lại
    if (parts.length === 0) { useNoticeStore.getState().push({ kind: 'info', text: t('act.busy.cleared') }); return; }
    useNoticeStore.getState().push({ kind: failed || rep.needsConfirmation ? 'error' : 'info', text: parts.join('. '), action: busy && retry ? { label: t('act.busy.retry'), run: retry } : undefined });
  };
  const deactivate = (n: number, run: () => Promise<ActivationReportDto>) => {
    // Thử lại = chạy lại ĐÚNG thao tác gốc (Tắt hết / Tắt cả Dự án): cùng cách gỡ lý do, không đổi sang tắt tay (sẽ bị "đang được dự án giữ").
    const attempt = async (retried: boolean) => { try { reportOff(await run(), () => void attempt(true), retried); } catch (e) { warn(e); } await useUiStore.getState().refreshActive(api).catch(() => undefined); };
    const go = () => attempt(false);
    if (n >= CONFIRM_DEACTIVATE_FROM) setConfirm({ title: tn('smenu.off.title', { n }), body: t('smenu.off.body'), ok: t('smenu.off.ok'), run: go }); else void go();
  };
  /** Bật hàng loạt các font của một truy vấn (nguồn / thẻ / Yêu thích): hỏi xác nhận khi quá nhiều, đi qua đúng luồng bật thường. */
  const activateQuery = async (q: Parameters<Api['queryFaces']>[0]) => {
    try {
      const p = await api.queryFaces({ ...q, limit: 20000 });
      const n = new Set(p.items.map(r => r.hashHex)).size;
      if (n === 0) return;
      const go = () => void activation.toggle(p.items, true);
      if (n > CONFIRM_ACTIVATE_FROM) setConfirm({ title: t('act.all.title', { n }), body: t('act.all.body'), ok: t('act.all.ok'), run: go }); else go();
    } catch (e) { warn(e); }
  };
  const deactivateQuery = (q: Parameters<Api['queryFaces']>[0], n: number) => deactivate(n, async () => api.activationDeactivate((await api.queryFaces({ ...q, limit: 20000 })).items));
  const duplicateCollection = async (col: CollectionDto) => {
    try {
      const p = await api.queryFaces({ collectionId: col.id, limit: 20000 });
      const nc = await api.createCollection(t('smenu.copyName', { name: col.name }), col.color);
      if (p.items.length) await api.addToCollection(nc.id, p.items);
      await refresh();
      useNoticeStore.getState().push({ kind: 'info', text: t('smenu.dup.done', { name: nc.name }) });
    } catch (e) { warn(e); }
  };
  const duplicateCase = async (id: number, name: string) => {
    try {
      const nc = await api.duplicateCase(id, t('smenu.copyName', { name }));
      await refresh();
      useNoticeStore.getState().push({ kind: 'info', text: t('smenu.dup.done', { name: nc.name }) });
    } catch (e) { warn(e); }
  };
  const exportCollection = async (col: CollectionDto, zip = false) => {
    try {
      const dest = await pickFolder();
      if (!dest) return;
      const p = await api.queryFaces({ collectionId: col.id, limit: 20000 });
      await exportFaces(api, p.items, dest, { zip, zipName: col.name });
    } catch (e) { warn(e); }
  };
  /** Xoá Pairing: xác nhận, rồi toast Hoàn tác 10 giây (restoreCase). */
  const removeCase = async (id: number, name: string) => {
    try {
      await api.deleteCase(id); await refresh();
      const key = `del-case-${id}`;
      useNoticeStore.getState().dismissKey(key);
      useNoticeStore.getState().push({ kind: 'info', key, ttlMs: 10000, text: t('smenu.delPairing.done', { name }), action: { label: t('smenu.undo'), run: () => { void api.restoreCase(id).then(() => refresh()).catch(warn); } } });
    } catch (e) { warn(e); }
  };
  const menuEntries = (c: Ctx) => {
    const col = c.kind === 'collection' ? cols.find(x => x.id === c.id) : undefined;
    const src = c.kind === 'source' || c.kind === 'library' ? sources.find(x => x.id === c.id) : undefined;
    const tg = c.kind === 'tag' ? tags.find(x => x.id === c.id) : undefined;
    const goView = (v: string) => () => setView(v as never);
    return buildSidebarMenu(c.kind, {
      open: c.kind === 'compare' ? () => useUiStore.getState().resumeCompare() : c.kind === 'case' ? () => void openCaseInDesk(c.id as number) : goView(c.kind === 'source' || c.kind === 'library' ? `src:${c.id}` : c.kind === 'collection' ? `col:${c.id}` : c.kind),
      openWithApp: () => { if (c.kind === 'case' && c.id !== null) useAppPickerStore.getState().open(c.id, c.name); },
      sourceAvailable: src?.available, sourceLoose: src?.kind === 'loose', hasPath: !!src?.path, scanning: scanningNow,
      reveal: () => { if (src) api.revealSource(src.id).catch(warn); },
      sourceAvailableForRead: src?.available, reanalyze: () => { if (!src) return; const go = () => void runReanalyzeSource(api, src.id); if (src.faceCount >= CONFIRM_REANALYZE_FROM) setConfirm({ title: tn('smenu.reanalyze.title', { n: src.faceCount }), body: t('smenu.reanalyze.body'), ok: t('smenu.reanalyze.ok'), run: go }); else go(); },
      rescan: () => { if (src) api.rescanSources([src.id]).catch(warn); },
      cloudSource: !!src && (!!src.cloudProvider || notDownloadedOf(src, cloud) > 0), cloudLeft: src ? notDownloadedOf(src, cloud) : 0, downloading: !!src && src.id in dlRuns,
      downloadCloud: () => { if (src) void downloadSourceToMac(api, src); },
      cancelDownload: () => { if (src) void cancelSourceDownload(api, src.id); },
      removeSource: () => { if (src) setRemovingSrc(src); },
      rename: () => { if (col) setRenaming(col.id); else if (c.kind === 'case') setRenamingCase(c.id as number); },
      smart: !!col?.smart,
      editCriteria: col?.smart ? () => openSmartSetEditor({ id: col.id, name: col.name }) : undefined,
      colActive: c.colActive, colSize: col?.itemCount,
      activateAll: () => { if (col) { const n = col.itemCount; if (n > CONFIRM_ACTIVATE_FROM) setConfirm({ title: t('act.all.title', { n }), body: t('act.all.body'), ok: t('act.all.ok'), run: () => activation.activateCollection(col.id) }); else void activation.activateCollection(col.id); } },
      deactivateAll: c.kind === 'active' ? () => deactivate(activeCount ?? 0, () => api.activationDeactivateAll()) : () => { if (col) deactivate(c.colActive ?? 0, () => api.activationDeactivateCollection(col.id)); },
      remove: () => { if (col) setConfirm({ title: t(col.smart ? 'smenu.delSmart.title' : 'smenu.delCol.title', { name: col.name }), body: t(col.smart ? 'smenu.delSmart.body' : 'smenu.delCol.body'), ok: t(col.smart ? 'smenu.delSmart.ok' : 'smenu.delCol.ok'), run: () => removeCollection(col.id, col.name) }); },
      filterByTag: () => setTag(tag === String(c.id) ? null : String(c.id)), tagOn: c.kind === 'tag' && tag === String(c.id),
      renameTag: tg && !isSystemTag(tg.name) ? () => setRenamingTag(tg.id) : undefined,
      deleteTag: tg && isSystemTag(tg.name) ? undefined : () => { if (tg) setConfirm({ title: t('smenu.delTag.title', { name: tg.name }), body: t('smenu.delTag.body', { n: tg.faceCount }), ok: t('smenu.delTag.ok'), run: () => removeTag(tg).catch(warn) }); },
      recentCount, clearRecent: () => setConfirm({ title: t('smenu.clearRecent.title'), body: t('smenu.clearRecent.body'), ok: t('smenu.clearRecent.ok'), run: () => useUiStore.getState().clearRecent() }),
      activeCount, closeSession: () => useUiStore.getState().closeCompareSession(),
      srcSize: src?.faceCount, srcActive: c.srcActive,
      activateSource: () => { if (src) void activateQuery({ sourceIds: [src.id] }); },
      deactivateSource: () => { if (src) deactivateQuery({ sourceIds: [src.id] }, c.srcActive ?? 0); },
      syncToLibrary: library && src && src.id !== library.id && src.kind !== 'loose' ? () => setSyncing(src) : undefined, syncCount: src?.notInLibrary ?? 0,
      duplicate: col && !col.smart ? () => void duplicateCollection(col) : c.kind === 'case' && c.id !== null ? () => void duplicateCase(c.id as number, c.name) : undefined,
      exportFonts: col ? () => void exportCollection(col) : undefined,
      exportZip: col ? () => void exportCollection(col, true) : undefined,
      activateCase: () => { if (c.kind === 'case' && c.id !== null) void activation.activateCase(c.id); },
      caseSize: cases.find(x => x.id === c.id)?.faceCount,
      deleteCase: () => { if (c.kind === 'case' && c.id !== null) { const id = c.id; setConfirm({ title: t('smenu.delPairing.title', { name: c.name }), body: t('smenu.delPairing.body'), ok: t('smenu.delPairing.ok'), run: () => removeCase(id, c.name) }); } },
      tagSize: tg?.faceCount, activateTagged: () => { if (tg) void activateQuery({ tagIds: [tg.id] }); },
      changeColour: tg ? () => setColouring(tg) : undefined,
      favSize: counts.star === null ? undefined : Math.max(0, counts.star + starDelta),
      activateFavorites: () => void activateQuery({ favoritesOnly: true }),
      deactivateFavorites: () => deactivateQuery({ favoritesOnly: true }, c.favActive ?? 0),
    });
  };

  const area = useSidebarStore(s => s.area);
  const fly = useSidebarStore(s => s.fly);
  const pins = useSidebarStore(s => s.pins);
  const openedSets = useSidebarStore(s => s.opened);
  const activeReasons = useUiStore(s => s.activeReasons);
  const shown = !collapsed || fly;
  const [query, setQuery] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => { void loadSetPrefs(api); }, [api]);
  // Bảng đi theo vùng nội dung khi nó đổi từ nơi khác (mở Pairing, bấm Nguồn trong toast…). Bấm rail thì không đổi view.
  const followed = areaForView(view, studioOpen, library?.id ?? null);
  useEffect(() => { useSidebarStore.getState().setArea(followed); }, [followed, view]);
  useEffect(() => { if (view.startsWith('col:')) useSidebarStore.getState().markOpened(Number(view.slice(4))); }, [view]);
  useEffect(() => { if (!collapsed) useSidebarStore.getState().closeFly(); }, [collapsed]);
  const pick = (a: SidebarArea) => useSidebarStore.getState().pick(a, useUiStore.getState().sidebarCollapsed);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const a = SIDEBAR_AREAS[Number(e.key) - 1];
      if (!a) return;
      e.preventDefault();
      pick(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Bảng nổi: đóng khi bấm ra ngoài hoặc Esc. Menu, hộp thoại và tooltip của chính nó nằm ngoài cây DOM nên không tính là "ngoài".
  useEffect(() => {
    if (!collapsed || !fly) return;
    const close = () => useSidebarStore.getState().closeFly();
    const outside = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el || panelRef.current?.contains(el) || el.closest('[data-testid=side-rail], [role=menu], [role=dialog], .fa-modal-scrim, [data-sonner-toaster]')) return;
      close();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=menu], [role=dialog]')) close(); };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', esc); };
  }, [collapsed, fly]);
  // Đang kéo font (hoặc file từ Finder) lướt qua một mục rail → mở bảng đó để thả được vào Set / Pairing / Thẻ.
  const dragX = useFaceDragStore(s => s.drag?.x ?? null);
  const dragY = useFaceDragStore(s => s.drag?.y ?? null);
  useEffect(() => { if (dragX !== null && dragY !== null) springRail(dragX, dragY); }, [dragX, dragY]);
  const onFinderHover = useCallback((at: DropAt | null) => { hoverFinderDrop(at); if (at) springRail(at.x, at.y); }, []);

  useDropPaths(onDrop, onFinderHover);

  const offline = watched.filter(s => !s.available).length;
  const dots: Partial<Record<SidebarArea, AreaDot>> = {};
  if (counts.dups) dots.library = { kind: 'note', why: t('side.dot.dups') };
  if (offline) dots.sources = { kind: 'note', why: t('side.dot.offline') };
  if (scanningNow) dots.sources = { kind: 'run', why: t('side.dot.scan') };
  else if (Object.keys(dlRuns).length) dots.sources = { kind: 'run', why: t('side.dot.download') };

  const activeSets = new Set<number>();
  for (const rs of activeReasons.values()) for (const r of rs) if (r.kind === 'collection') activeSets.add(r.collectionId);
  const groups = groupSets(cols, { pins, opened: openedSets, active: activeSets, now: Date.now() });
  const hits = searchSets(cols, query);

  const [dark, setDark] = useState(false);
  useEffect(() => {
    const saved = savedTheme();
    if (saved !== 'system') document.documentElement.dataset.theme = saved;
    syncNativeTheme(saved);
    setDark(saved === 'dark' || (saved === 'system' && prefersDark()));
  }, []);
  const toggleTheme = () => setDark(toggleDark());

  const cur = (v: string) => !studioOpen && view === v; // đang ở Pairing Studio thì chỉ mục Studio được tô
  const setRow = (c: CollectionDto, match?: { from: number; to: number }) => (renaming === c.id
    ? <input key={c.id} className="fa-inline-input" aria-label={t('side.renameProject')} autoFocus defaultValue={c.name}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void commitRename(c, e.currentTarget.value, e.currentTarget, 'enter'); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(c.id, true); } }} onBlur={e => void commitRename(c, e.currentTarget.value, e.currentTarget, 'blur')} />
    : <NavItem key={c.id} {...(c.smart ? { icon: 'listSpark' as const, title: `${c.name} · ${t('side.smartSet')}` } : { swatch: c.color })} label={c.name} count={c.itemCount || null} drop={c.smart ? undefined : { id: c.id, name: c.name, here: cur(`col:${c.id}`) }} current={cur(`col:${c.id}`)} onClick={() => setView(`col:${c.id}`)}
        labelNode={match ? <>{c.name.slice(0, match.from)}<mark>{c.name.slice(match.from, match.to)}</mark>{c.name.slice(match.to)}</> : undefined}
        status={activeSets.has(c.id) ? <span className="fa-on" role="img" aria-label={t('side.setOn')} /> : undefined}
        navId={`col:${c.id}`} onContextMenu={openCtx('collection', c.id, c.name)} onRename={() => setRenaming(c.id)} context={ctx?.kind === 'collection' && ctx.id === c.id}
        more={<span className="fa-mores">
          <Tooltip label={t(pins.includes(c.id) ? 'side.unpin' : 'side.pin', { name: c.name })}><button type="button" className="fa-more" aria-label={t(pins.includes(c.id) ? 'side.unpin' : 'side.pin', { name: c.name })} aria-pressed={pins.includes(c.id)} onClick={() => useSidebarStore.getState().togglePin(c.id)}><Icon name="pin" size={14} /></button></Tooltip>
          <Tooltip label={t('side.options', { name: c.name })}><button type="button" className="fa-more" aria-label={t('side.options', { name: c.name })} aria-haspopup="menu" aria-expanded={ctx?.kind === 'collection' && ctx.id === c.id}
            onClick={e => { const el = e.currentTarget; openCtx('collection', c.id, c.name)({ x: 0, y: 0, keyboard: true, el }); }}><Icon name="more" size={14} /></button></Tooltip>
        </span>} />);
  const pane = (id: SidebarArea, title: string, action: React.ReactNode, body: React.ReactNode) => (
    <section className="fa-pane" data-pane={id} data-active={area === id} aria-label={title}>
      <div className="fa-pane-head"><h2>{title}</h2>{action}</div>
      <div className="fa-side-scroll" data-drag-scroll>{body}</div>
    </section>
  );
  /** Icon + số "n chưa vào Library" (chỉ khi n > 0; chi tiết ở tooltip). */
  const libMark = (s: SourceDto) => ((s.notInLibrary ?? 0) > 0
    ? <Tooltip label={t('lib.notIn.tip', { n: formatNumber(s.notInLibrary!) })}><span className="fa-status" data-testid="src-notin" role="img" tabIndex={0} aria-label={t('lib.notIn', { n: formatNumber(s.notInLibrary!) })}><Icon name="book" size={12} />{s.notInLibrary}</span></Tooltip>
    : null);
  const userTags = tags.filter(x => x.source !== 'google');
  const googleTags = tags.filter(x => x.source === 'google');
  const filteredTagIds = useUiStore(s => s.filters.tagIds);
  // chưa bấm lần nào thì mở khi đang lọc theo một tag trong nhóm
  const googleOpen = googleToggle ?? googleTags.some(x => filteredTagIds?.includes(x.id));
  const tagChip = (t: TagDto) => (renamingTag === t.id
              ? <input key={t.id} className="fa-inline-input fa-tag-input" data-testid="tag-rename" aria-label={tl('smenu.tag.renameLabel')} autoFocus defaultValue={t.name}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void commitTagRename(t, e.currentTarget.value, e.currentTarget, 'enter'); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTagRename(t.id, true); } }}
                  onBlur={e => void commitTagRename(t, e.currentTarget.value, e.currentTarget, 'blur')} />
              : (
              <button key={t.id} data-tag-id={t.id} data-drop-tag={isSystemTag(t.name) ? undefined : t.id} data-drop-name={t.name} data-drop-over={tagOver(t.id)} data-drop-armed={dragging && !isSystemTag(t.name) ? 'true' : undefined} type="button" className="fa-tag" style={tagColours[String(t.id)] ? ({ '--tag-c': tagColours[String(t.id)] } as React.CSSProperties) : undefined} data-coloured={tagColours[String(t.id)] ? 'true' : undefined} aria-pressed={tag === String(t.id)} data-context={ctx?.kind === 'tag' && ctx.id === t.id ? 'true' : undefined}
                onContextMenu={e => { e.preventDefault(); openCtx('tag', t.id, t.name)({ x: e.clientX, y: e.clientY, keyboard: false, el: e.currentTarget }); }}
                onKeyDown={e => { if (e.key === 'F2' && !isSystemTag(t.name)) { e.preventDefault(); setRenamingTag(t.id); } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); openCtx('tag', t.id, t.name)({ x: 0, y: 0, keyboard: true, el: e.currentTarget }); } }} onClick={() => setTag(tag === String(t.id) ? null : String(t.id))}>{t.name}</button>
            ));

  return (
    <>
    <CloudAsk api={api} sources={sources} />
    {nested && <NestedSourceDialog {...nested} onCancel={() => setNested(null)} onReplace={() => void replaceSource(nested)}
      onCreateCollection={name => { setNested(null); void createCollection(name); }} />}
    <nav className="fa-side" data-testid="sidebar" data-collapsed={collapsed} aria-label={t('side.nav')}>
      <Rail area={area} lit={shown} dots={dots} onPick={pick} onAdd={() => void onAddFont()}>
        {collapsed && <ModelProgress api={api} />}
        <div className="fa-foot-actions">
        <SidebarToggle />
        <AiPresence api={api} />
        <TaskTray api={api} />
        <NotificationBell />
        <Tooltip label={dark ? t('side.themeLight') : t('side.themeDark')} side="right"><button type="button" className="fa-iconbtn" aria-label={t('side.themeToggle')} aria-pressed={dark} onClick={toggleTheme}><Icon name="moon" /></button></Tooltip>
        <Tooltip label={t('side.settings')} shortcut="⌘," side="right"><button type="button" className="fa-iconbtn" aria-label={t('side.settings')} onClick={() => (onOpenSettings ?? useUiStore.getState().toggleSettings)()}><Icon name="gear" /></button></Tooltip>
        </div>
      </Rail>
      <div className="fa-side-panel" data-testid="side-panel" data-fly={collapsed && fly} data-shown={shown} inert={!shown} ref={panelRef}>
        {pane('library', t('side.area.library'), null, <>
        <div className="fa-cloudrow">
          <NavItem icon="all" label={t('side.all')} count={counts.all} navId="all" current={cur('all')} onClick={() => setView('all')} />
          <span className="fa-cloudrow-slot" style={{ right: `calc(${String(counts.all ?? '').length}ch + 16px)` }}><CloudChip api={api} view="all" /></span>
        </div>
        <NavItem icon="star" label={t('side.favorites')} navId="star" count={counts.star === null ? null : Math.max(0, counts.star + starDelta)} current={cur('star')} onClick={() => setView('star')} onContextMenu={openCtx('favorites', null, t('side.favorites'))} context={ctx?.kind === 'favorites'} />
        <NavItem icon="clock" label={t('side.recent')} current={cur('recent')} onClick={() => setView('recent')} onContextMenu={openCtx('recent', null, t('side.recent'))} context={ctx?.kind === 'recent'} />
        <NavItem icon="power" label={t('side.active')} count={activeCount} current={cur('active')} onClick={() => setView('active')} onContextMenu={openCtx('active', null, t('side.active'))} context={ctx?.kind === 'active'} drop={{ kind: 'active', id: 0, name: t('side.active'), here: false }} />
        {(counts.dups === null || counts.dups > 0 || cur('dups')) && <NavItem icon="copy" label={t('dup.title')} count={counts.dups ?? '…'} current={cur('dups')} onClick={() => setView('dups')} />}
        {cmpSession && <NavItem icon="compare" label={t('compare.session', { n: cmpSession.faces.length })} title={t('compare.session.tip', { n: cmpSession.faces.length })} current={cmpOpen} onClick={() => useUiStore.getState().resumeCompare()} onContextMenu={openCtx('compare', null, t('compare.session', { n: cmpSession.faces.length }))} context={ctx?.kind === 'compare'} drop={{ kind: 'compare', id: 0, name: t('compare.session', { n: cmpSession.faces.length }), here: false }} />}

        {library && (
          <div className="fa-lib-top" data-testid="library-top">
          <div className="fa-cloudrow">
            <NavItem icon="book" label={t('lib.name')} count={library.faceCount} title={t('lib.tip', { n: formatNumber(library.faceCount) })} navId="library" current={cur(`src:${library.id}`)} onClick={() => setView(`src:${library.id}`)} onContextMenu={openCtx('library', library.id, t('lib.name'))} context={ctx?.kind === 'library'} />
            <span className="fa-cloudrow-slot" style={{ right: `calc(${String(library.faceCount).length}ch + 16px)` }}><CloudChip api={api} view={`src:${library.id}`} /></span>
          </div>
          </div>
        )}

        <NavSection title={t('side.tags')} open={open.tag} onToggle={() => toggleSection('tag')}>
          <div className="fa-tags">
            {userTags.map(tagChip)}
            {googleTags.length > 0 && <Tooltip label={tl('gft.tags.tip')}>
              <button type="button" className="fa-tags-group" data-testid="tags-google" aria-expanded={googleOpen} onClick={() => setGoogleToggle(!googleOpen)}>
                <Icon name="chevron" size={11} />{tl('gft.tags.group')}<span>{googleTags.length}</span>
              </button>
            </Tooltip>}
            {googleOpen && googleTags.map(tagChip)}
          </div>
        </NavSection>
        </>)}
        {pane('sets', t('side.area.sets'),
          <Tooltip label={t('side.addProject')}><button type="button" className="fa-pane-add" data-testid="side-add-set" aria-label={t('side.addProject')} aria-haspopup="menu" aria-expanded={!!addMenu} onClick={e => { const el = e.currentTarget; setAddMenu({ rect: el.getBoundingClientRect(), el }); }}><Icon name="plus" size={14} /></button></Tooltip>, <>
          <div className="fa-setsearch">
            <Icon name="search" size={13} />
            <input type="search" aria-label={t('side.sets.search')} placeholder={t('side.sets.search')} value={query} onChange={e => setQuery(e.currentTarget.value)}
              onKeyDown={e => { if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); } }} />
          </div>
          {adding && <input className="fa-inline-input" aria-label={t('side.projectName')} autoFocus placeholder={t('side.projectName')}
            onKeyDown={e => { if (e.key === 'Enter') void createCollection(e.currentTarget.value); if (e.key === 'Escape') setAdding(false); }} onBlur={() => setAdding(false)} />}
          {query.trim()
            ? <div data-testid="set-results">
                {hits.map(h => setRow(h.set, h))}
                {hits.length === 0 && <div className="fa-empty"><b>{t('side.sets.none')}</b><p>{t('side.sets.noneHint')}</p></div>}
              </div>
            : <>
                <NavItem icon="list" label={t('fl.all')} count={cols.length} title={t('side.projects.tip')} navId="fontlists" current={cur('fontlists')} onClick={() => setView('fontlists')} />
                {groups.pinned.length > 0 && <div data-testid="sets-pinned"><h3 className="fa-side-group">{t('side.pinned')}</h3>{groups.pinned.map(c => setRow(c))}</div>}
                {groups.inUse.length > 0 && <div data-testid="sets-inuse"><Tooltip label={t('side.inUse.tip')}><h3 className="fa-side-group">{t('side.inUse')}</h3></Tooltip>{groups.inUse.map(c => setRow(c))}</div>}
                {groups.fex.length > 0 && <div data-testid="sets-fex"><Tooltip label={t('side.fex.tip')}><h3 className="fa-side-group">{t('side.fex')} <span className="fa-side-count">{groups.fex.length}</span></h3></Tooltip>{groups.fex.map(c => setRow(c))}</div>}
                <NavSection title={t('side.projects')} tip={t('side.projects.tip')} open={open.col} onToggle={() => toggleSection('col')}>
                  {groups.rest.map(c => setRow(c))}
                </NavSection>
              </>}
        </>)}
        {pane('pairing', t('side.area.pairing'),
          <Tooltip label={t('desk.newPairing')}><button type="button" className="fa-pane-add" data-testid="side-new-pairing" aria-label={t('desk.newPairing')} onClick={() => void newPairing(api)}><Icon name="plus" size={14} /></button></Tooltip>, <>
        <div className="fa-studio-group" data-testid="studio-group">
        <NavItem icon="pair" label={t('side.studio')} count={cases.length} title={t('side.studio.tip')} navId="studio" current={studioOpen}
          onClick={() => { if (cases[0]) void openCaseInDesk(cases[0].id); else useUiStore.getState().openStudio(); }} />
          {cases.length === 0 && (
            <div className="fa-empty">
              <b>{t('side.pairing.none')}</b>
              <p>{t('side.pairing.noneHint')}</p>
              <button type="button" className="fa-glass" onClick={() => void newPairing(api)}>{t('side.pairing.create')}</button>
            </div>
          )}
          <div className="fa-studio-sub">
            {cases.map(c => renamingCase === c.id ? (
              <input key={c.id} className="fa-inline-input" data-testid="case-rename" aria-label={t('side.renamePairing')} autoFocus defaultValue={c.name} onFocus={e => e.currentTarget.select()}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void commitCaseRename(c.id, c.name, e.currentTarget.value, 'enter'); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endCaseRename(c.id, true); } }} onBlur={e => void commitCaseRename(c.id, c.name, e.currentTarget.value, 'blur')} />
            ) : (
              <NavItem key={c.id} icon="pair" label={c.name} onRename={() => setRenamingCase(c.id)} count={c.faceCount} title={t('side.caseTip', { name: c.name })} navId={`case:${c.id}`} onContextMenu={openCtx('case', c.id, c.name)} context={ctx?.kind === 'case' && ctx.id === c.id}
                drop={{ kind: 'case', id: c.id, name: c.name, here: useUiStore.getState().desk?.caseId === c.id }} onClick={() => void openCaseInDesk(c.id)} />
            ))}
          </div>
        </div>

        </>)}
        {pane('sources', t('side.area.sources'),
          <Tooltip label={t('side.addSource')}><button type="button" className="fa-pane-add" aria-label={t('side.addSource')} onClick={() => void onAddFont()}><Icon name="plus" size={14} /></button></Tooltip>, <>
        {onlineSupported && online && (
          <NavSection title={t('on.group')} open={open.online} onToggle={() => toggleSection('online')}>
            <NavItem icon="srcGoogle" label={t('on.gf')} count={online.familyCount > 0 ? formatNumber(online.familyCount) : null} unavailable={!online.enabled}
              title={online.enabled ? t('on.gf.tip', { n: formatNumber(online.familyCount) }) : t('on.disabled.tip')} current={cur('gf')} navId="gf"
              onClick={() => (online.enabled ? setView('gf') : (onOpenSettings ?? useUiStore.getState().toggleSettings)())}
              status={online.enabled && onlineUpdates > 0
                ? <Tooltip label={t('on.state.updateAvailable.tip')}><span className="fa-status" data-testid="gf-updates" role="img" aria-label={`${t('on.state.updateAvailable')} ${onlineUpdates}`}><Icon name="download" size={12} />{onlineUpdates}</span></Tooltip>
                : undefined} />
            <NavItem icon="srcAdobe" label={t('on.adobe')} unavailable={!online.enabled} title={online.enabled ? t('on.adobe.tip') : t('on.disabled.tip')} current={cur('adobe')} navId="adobe"
              onClick={() => (online.enabled ? setView('adobe') : (onOpenSettings ?? useUiStore.getState().toggleSettings)())} />
          </NavSection>
        )}

        <NavSection title={library || (onlineSupported && online) ? t('on.local') : t('side.sources')} tip={library ? t('lib.watched.tip') : undefined} open={open.src} onToggle={() => toggleSection('src')}>
          {watched.map(s => (
            <NavItem key={s.id} icon={s.id in access ? 'lock' : s.available ? 'folder' : 'eject'} label={s.kind === 'loose' ? t('side.loose') : watchedLabel(s, !!library)} count={s.faceCount} unavailable={!s.available}
              title={s.id in access ? t('side.needsAccess', { name: s.name }) : s.available ? s.path ?? s.name : t('side.notConnected', { name: s.name })} current={cur(`src:${s.id}`)} onClick={() => setView(`src:${s.id}`)} onContextMenu={openCtx('source', s.id, s.name)} context={ctx?.kind === 'source' && ctx.id === s.id}
              // Mặc định hàng Folder chỉ có tên + số + (nếu cần) 1 icon trạng thái. ☁N/✓M/tải về/gợi ý chỉ hiện khi CHỌN nguồn hoặc đang tải.
              status={<>{notDownloadedOf(s, cloud) > 0 && !cur(`src:${s.id}`) && !(s.id in dlRuns)
                ? <Tooltip label={`${cloudTip()} · ${tn('side.notDownloaded', { n: notDownloadedOf(s, cloud) })}`}><span className="fa-status" data-testid="src-cloud-status" role="img" aria-label={tn('side.notDownloaded', { n: notDownloadedOf(s, cloud) })}><Icon name="cloud" size={12} />{notDownloadedOf(s, cloud)}</span></Tooltip>
                : null}{libMark(s)}{!s.available && <span className="fa-gone" aria-hidden>!</span>}</>}
              more={library && (s.notInLibrary ?? 0) > 0 && s.available ? <Tooltip label={t('lib.sync.tip')}><button type="button" className="fa-more" data-testid="src-sync" aria-label={t('lib.sync.aria', { name: s.name })} onClick={() => setSyncing(s)}><Icon name="download" size={14} /></button></Tooltip> : undefined}
              // Khối phụ là đúng MỘT dòng, cao cố định ở mọi trạng thái (chưa tải / đang tải / huỷ / xong) để các nguồn bên dưới không giật.
              sub={(cur(`src:${s.id}`) || s.id in dlRuns) && (notDownloadedOf(s, cloud) > 0 || cloudHint(s) || s.id in dlRuns || keepsLine(s))
                ? <div className="fa-cloud fa-cloud-stats" data-testid="src-cloud-line">
                    {notDownloadedOf(s, cloud) > 0 && <Tooltip label={cloudTip()}><span className="fa-cloud-n" data-testid="not-downloaded" tabIndex={0} role="img" aria-label={tn('side.notDownloaded', { n: notDownloadedOf(s, cloud) })}><Icon name="cloud" size={12} />{notDownloadedOf(s, cloud)}</span></Tooltip>}
                    {/* ✓M chỉ khi còn mục chưa tải, hoặc vừa tải xong trong phiên này (nguồn đã tải hết từ trước không cần, trùng số đếm).
                        Đang tải thì bỏ ✓M: tiến độ done/total đã đủ, và dòng chỉ có chỗ cho một thứ. */}
                    {!(s.id in dlRuns) && s.faceCount > 0 && (notDownloadedOf(s, cloud) > 0 || keepsLine(s)) && <Tooltip label={tn('side.readyTip', { n: s.faceCount })}><span className="fa-cloud-n" data-testid="cloud-ready" tabIndex={0} role="img" aria-label={tn('side.readyTip', { n: s.faceCount })}><Icon name="check" size={12} />{s.faceCount}</span></Tooltip>}
                    <CloudDownloadControl api={api} source={s} notDownloaded={notDownloadedOf(s, cloud)} compact />
                    {cloudHint(s) && <NoteMark kind="info" inline className="fa-cloud-hint" testId="cloud-hint" text={cloudHint(s)!} />}
                  </div>
                : undefined} />
          ))}
        </NavSection>

        </>)}
        <div className="fa-side-foot">
          {/* Khay Tác vụ nền là chỗ duy nhất báo việc nền (quét…); ở đây chỉ còn cảnh báo font chưa tải về trong lúc quét. */}
          {scanning && cloudNow > 0 && <div className="fa-scan"><Tooltip label={cloudTip()}><span className="fa-scan-cloud" data-testid="scan-not-downloaded"><Icon name="cloud" size={12} />{tn('side.notDownloaded', { n: cloudNow })}</span></Tooltip></div>}
          {!collapsed && <ModelProgress api={api} />}
        </div>
      </div>
    </nav>
    {choosing && <FolderChoiceDialog path={choosing} name={String(choosing.split(/[\\/]/).filter(Boolean).pop())} onChoose={chooseFolder} onClose={() => setChoosing(null)} />}
    {syncing && <SyncDialog api={api} source={syncing} onClose={() => setSyncing(null)} />}
    {removingSrc && <RemoveSourceDialog api={api} source={removingSrc} onClose={() => { setRemovingSrc(null); focusLibraryGrid(); }}
      onRemoved={rep => {
        const s = removingSrc; setRemovingSrc(null); focusLibraryGrid();
        if (useUiStore.getState().view === `src:${s.id}`) setView('all');
        useNoticeStore.getState().push({ kind: 'info', text: t('rmsrc.done', { name: s.name, n: rep.removedLocations }) });
        useUiStore.getState().bumpLibrary(true);
        void refresh();
      }} />}
    {addMenu && <Menu anchor={{ rect: addMenu.rect }} label={t('side.addProject')} focusFirst returnFocus={addMenu.el} onClose={() => setAddMenu(null)} entries={[
      { id: 'newSet', label: t('side.newSet'), onSelect: () => { if (!open.col) toggleSection('col'); setAdding(true); } },
      { id: 'newSmartSet', label: t('side.newSmartSet'), onSelect: () => openSmartSetEditor() },
    ]} />}
    {ctx && <Menu entries={menuEntries(ctx)} anchor={ctx.anchor} label={t('smenu.menuOf', { name: ctx.name })} focusFirst={ctx.keyboard} returnFocus={ctx.el} onClose={() => setCtx(null)} />}
    {colouring && <TagColourDialog tag={colouring} current={tagColours[String(colouring.id)]} onPick={c => setTagColour(colouring.id, c)} onClose={() => setColouring(null)} />}
    {confirm && (
      <Modal title={confirm.title} onClose={() => setConfirm(null)}>
        <p>{confirm.body}</p>
        <div className="fa-modal-actions">
          <button type="button" data-testid="smenu-cancel" onClick={() => setConfirm(null)}>{t('smenu.cancel')}</button>
          <button type="button" className="primary" data-testid="smenu-confirm" onClick={() => { const c = confirm; setConfirm(null); void Promise.resolve(c.run()); }}>{confirm.ok}</button>
        </div>
      </Modal>
    )}
    </>
  );
}
