import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PairingTitle } from './PairingTitle';
import { CandStrip } from './CandStrip';
import { applyAutoName, suggestedName } from './pairingName';
import { newPairing } from './openPairing';
import { Modal } from '../Modal';
import { useActivationFlow } from '../activation/useActivationFlow';
import type { Api, FaceKeyDto, PairCandidateDto } from '../../api';
import type { CaseDto, ComboDto, ComboRoleDto, FaceRowDto, PersonalityDimInfoDto, StyleUnavailableDto } from '../../bindings';
import { t, tn, formatNumber } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { COMPARE_MAX, COMPARE_MIN, defaultSample, useUiStore, type DeskState } from '../../store/ui';
import { Icon } from '../sidebar/icons';
import { setWindowTitle } from '../../theme';
import { useFontFamily } from '../detail/useFontFamily';
import { FaceTitle } from '../ui/FaceTitle';
import { SUGGEST_LIMIT, TECHNIQUES, groupByTechnique, techniqueOfItem, type Technique } from './techniques';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { ROLE_ORDER, anchorRoles, isHeadingLike, presetKey, roleLabel } from './deskRoles';
import { useAppPickerStore } from '../../store/appPicker';
import { useDeskDrop } from './useDeskDrop';
import { beginFaceDrag } from '../../store/faceDrag';
import type { FaceRow } from '../../features/library-grid/types';
import { PairingTips } from './PairingTips';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { useFaceActions } from '../faces/FaceActions';
import { menuTargets, pickNext, selectAllOf, type PickEvent } from '../faces/listSelection';
import { usePairingTips } from '../../store/pairingTips';
import { PickerBar, SourceTabs } from './PickerBar';
import { MethodPicker } from './MethodPicker';
import { TrayFilter } from './TrayFilter';
import { FontCard } from './FontCard';
import type { ComboSuggestionDto } from '../../bindings';
import { TrayHead, type TrayView } from './TrayHead';
import { DraftBar, useSmartDraft } from './smartDraft';
import { SOURCES, guessProfile, keepClasses, groupFamilies, loadSource, notFamily, tooThin, type PickItem, type PickSource, type Profile } from './pickerSources';
import { ComboCompare } from './ComboCompare';
import { ComboStepper } from './ComboStepper';
import { FontCompare } from './FontCompare';
import { SpecDock } from './SpecDock';
import { applyTemplate, type TemplateId } from './roleTemplates';
import { RolePreview } from './RolePreview';
import { useTrayHidden, useTrayHeight, TRAY_MIN, PREVIEW_MIN, isCompact } from './trayPref';
import { TrayGrabber } from './TrayGrabber';
import { BasisPopover } from './BasisPopover';
import { ComboGrid } from './ComboGrid';
import { EMPTY_BASIS, basisCount, basisRequest, keepLanguages, type Basis } from './basis';
import './desk.css';
import { faceLabel, useNameClashes } from '../../store/nameClash';
import { ClashNote } from '../ui/ClashNote';

const faceOf = (r: { hashHex: string; faceIndex: number }): FaceKeyDto => ({ hashHex: r.hashHex, faceIndex: r.faceIndex });
const same = (a: FaceKeyDto | null | undefined, b: FaceKeyDto | null | undefined) => !!a && !!b && a.hashHex === b.hashHex && a.faceIndex === b.faceIndex;
const nameOf = (r: FaceRowDto | null): string => (r ? faceLabel(r) : '—');
const keyStr = (f: FaceKeyDto | null | undefined) => (f ? `${f.hashHex}:${f.faceIndex}` : '');
/** Số font từ đó hỏi xác nhận trước khi bật hàng loạt (spec C6). */
const CONFIRM_ACTIVATE_FROM = 200;
const roleName = roleLabel;
type Trial = PickItem;

/** Pairing Desk (lát 1 của 2b): cột vai · Cuộn chọn (nguồn Ghép) · trang mẫu. */
export function PairingDesk({ api, desk }: { api: Api; desk: DeskState }): React.JSX.Element {
  useNameClashes();
  const closeDesk = useUiStore(s => s.closeDesk);
  const openDesk = useUiStore(s => s.openDesk);
  const openCompare = useUiStore(s => s.openCompare);
  const [mode, setMode] = useState<'pairing' | 'fonts' | 'combos'>('pairing');
  // Đối tượng đang gợi ý: một vai (cột giữa = ứng viên cho vai) hoặc cả Combo (cột giữa = thẻ gợi ý combo).
  // Vai ghim "Giữ font này khi gợi ý combo" theo từng Combo (trong phiên Desk). Mặc định không vai nào.
  const [pins, setPins] = useState<Record<number, string[]>>({});
  const [cmpRev, setCmpRev] = useState(0);
  const [edits, setEdits] = useState<Record<string, string>>({}); // chữ mẫu sửa tại chỗ, theo vai, trong phiên
  const sample = useUiStore(s => s.sample);
  const [data, setData] = useState<CaseDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState<Trial[]>([]);
  const [candError, setCandError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const [idx, setIdx] = useState<number>(-1);
  // G5: nguồn theo vai (nhớ trong phiên Desk), lọc class và "Cần tiếng Việt" giữ khi đổi nguồn.
  const srcByRole = useRef(new Map<string, PickSource>());
  const [source, setSourceState] = useState<PickSource>('role');
  const setSource = useCallback((s: PickSource, r?: string) => { srcByRole.current.set(r ?? desk.role, s); setSourceState(s); }, [desk.role]);
  const [pairStyle, setPairStyle] = useState('');
  const [basis, setBasis] = useState<Basis>(EMPTY_BASIS);
  const basisKey = JSON.stringify(basisRequest(basis));
  /** "Thử trong Pairing" từ màn so font: hiện lên trang, chưa lưu gì. */
  const [tried, setTried] = useState<{ comboId: number; role: ComboRoleDto; face: FaceKeyDto; row: FaceRowDto } | null>(null);
  const [unavailable, setUnavailable] = useState<StyleUnavailableDto[]>([]);
  const [classes, setClasses] = useState<string[]>([]);
  const [viOnly, setViOnly] = useState(false);
  const viInit = useRef(false);
  const [passSet, setPassSet] = useState<Set<string> | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile | null>>({});
  const root = useRef<HTMLDivElement>(null);
  const activation = useActivationFlow(api);
  const [dockOpen, setDockOpen] = useState(false);
  const [trayHidden, setTrayHidden] = useTrayHidden();
  const [trayH, setTrayH] = useTrayHeight();
  const [bodyH, setBodyH] = useState(0);
  const trayMax = Math.max(TRAY_MIN, bodyH ? bodyH - PREVIEW_MIN : 900);
  const compact = !trayHidden && isCompact(bodyH, Math.min(trayH, trayMax));
  const [confirmAll, setConfirmAll] = useState(false);
  const [activating, setActivating] = useState(false);
  /** Sau «Tắt cả Case»: số font vẫn bật vì lý do khác (0 = không báo). */
  const [keptOther, setKeptOther] = useState(0);
  const role = desk.role;

  const libraryRev = useUiStore(s => s.libraryRev);
  useEffect(() => {
    let alive = true; setError(null);
    api.getCase(desk.caseId).then(c => { if (alive) setData(c); }, e => { if (alive) setError(e?.message ?? String(e)); });
    return () => { alive = false; };
  }, [api, desk.caseId]);

  // Đổi tên ở thanh bên → tên trên thanh trên theo kịp (chỉ lấy tên, không đè trạng thái đang sửa).
  useEffect(() => {
    let alive = true;
    api.getCase(desk.caseId).then(c => { if (alive) setData(d => (d && d.id === c.id && d.name !== c.name ? { ...d, name: c.name } : d)); }, () => undefined);
    return () => { alive = false; };
  }, [api, desk.caseId, libraryRev]);
  // Pairing mới còn mang tên tự đặt: đủ hai font chính thì đổi tên theo font.
  const autoSig = data ? suggestedName(data) : null;
  useEffect(() => {
    if (!data || !autoSig) return;
    const id = data.id;
    applyAutoName(api, id).then(name => {
      if (!name) return;
      setData(d => (d && d.id === id ? { ...d, name } : d));
      useUiStore.getState().bumpLibrary(false);
    }, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, data?.id, autoSig]);

  const combo: ComboDto | undefined = useMemo(() => data?.combos.find(c => c.id === desk.comboId) ?? data?.combos[0], [data, desk.comboId]);
  const slotOf = useCallback((r: ComboRoleDto) => combo?.slots.find(s => s.role === r), [combo]);
  // refreshCase/goCombo khai báo phía dưới: bọc lại để chỉ đọc lúc gọi.
  const draftCtl = useSmartDraft({ api, data, combo, pinned: (combo && pins[combo.id]) || [], refresh: () => refreshCase(), go: id => goCombo(id) });
  // Khay gợi ý theo đúng thứ đang hiện trên trang: đang xem nháp thì font của nháp đứng thay font đã lưu.
  const draftSlots = draftCtl.current?.slots;
  const shownOf = useCallback((r: ComboRoleDto): { role: ComboRoleDto; key: FaceKeyDto; row: FaceRowDto; missing: boolean } | undefined => {
    const d = draftSlots?.find(x => (presetKey(x.role.name) ?? x.role.name).toLowerCase() === (presetKey(r) ?? r).toLowerCase());
    return d ? { role: r, key: d.face, row: d.row, missing: false } : slotOf(r);
  }, [draftSlots, slotOf]);
  const anchor = useMemo(() => { for (const r of anchorRoles(role)) { const s = shownOf(r); if (s && !s.missing) return s; } return undefined; }, [role, shownOf]);

  const anchorKey = keyStr(anchor?.key);
  const selRef = useRef<{ role: ComboRoleDto; key: string } | null>(null);
  const mode0 = data?.settings.mode ?? 'safe'; const vi0 = data?.settings.vi ?? true; const ready = !!data && !!combo;
  // Đổi vai: nguồn đã nhớ của vai đó, nếu chưa có thì Role fit (Lead chốt).
  const candRole = useRef(role);
  useEffect(() => {
    if (candRole.current === role) return;
    candRole.current = role; setAll([]); setIdx(-1); // đổi vai: bỏ ứng viên của vai cũ tới khi vai mới về
    setSourceState(srcByRole.current.get(role) ?? 'role');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);
  useEffect(() => { if (data && !viInit.current) { viInit.current = true; setViOnly(!!data.settings.vi); } }, [data]);
  // projectVi gửi backend = công tắc "Cần tiếng Việt" đang hiện (không phải cài đặt Case lúc mở). Trước lần khởi tạo đầu thì dùng cài đặt Case để khỏi tải hai lần.
  const viEff = viInit.current ? viOnly : vi0;
  const profile: Profile | null = profiles[role] ?? null;
  const profileGuess = guessProfile(role);
  // Hồ sơ vai: vai preset tự biết; vai tuỳ ý dùng hồ sơ người dùng chọn (chưa chọn → backend trả fit unknown + role_unknown).
  const currentKey = keyStr(shownOf(role)?.key);
  const userPicked = useRef(false);
  useEffect(() => {
    if (!ready || !data) return;
    let alive = true; setCandError(null); setLoading(true);
    const slotCur = shownOf(role);
    const run = (src: PickSource): Promise<Trial[]> => loadSource(api, src, { role, profile, anchor: anchor?.key ?? null, anchorRole: anchor?.role ?? null, style: pairStyle, onUnavailable: list => { if (alive) setUnavailable(list); }, current: slotCur && !slotCur.missing ? slotCur.key : null, caseId: desk.caseId, projectVi: viEff, mode: mode0, extra: basisRequest(basis) });
    run(source).then(async merged => {
      if (!alive) return;
      const keep = await keepClasses(api, merged, classes).catch(() => null);
      if (!alive) return;
      const prev = selRef.current && selRef.current.role === role ? merged.findIndex(x => keyStr(x.face) === selRef.current!.key) : -1;
      setAll(merged); setPassSet(classes.length ? keep : null); setLoading(false);
      setIdx(prev);
    }, e => {
      if (!alive) return;
      setLoading(false);
      // Role fit chưa dùng được và người dùng chưa tự chọn nguồn: lùi về Ghép (rồi Đã ghim) như spec.
      if (source === 'role' && !userPicked.current && !srcByRole.current.has(role)) { setSourceState(anchor ? 'pair' : 'pin'); return; }
      setAll([]); setIdx(-1); setCandError(e?.message ?? String(e));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ready, mode0, viEff, anchorKey, role, source, profile, classes, retry, currentKey, pairStyle, basisKey]);

  // Khay Smart: ít gợi ý, gom theo kỹ thuật, lọc theo kỹ thuật. Ghim và Gần đây giữ nguyên danh sách đầy đủ.
  const smart = source !== 'pin' && source !== 'recent';
  const [technique, setTechnique] = useState<Technique | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { setTechnique(null); setShowAll(false); }, [role, source]);
  const passed = useMemo(() => keepLanguages(all.filter(c => (!viOnly || c.row.supportsVi) && (!passSet || passSet.has(keyStr(c.face)))), basis.languages), [all, viOnly, passSet, basis.languages]);
  const techniques = useMemo(() => (smart ? TECHNIQUES.filter((tq): tq is Exclude<Technique, 'other'> => tq !== 'other' && passed.some(c => techniqueOfItem(c) === tq)) : []), [smart, passed]);
  const matching = useMemo(() => (technique ? passed.filter(c => techniqueOfItem(c) === technique) : passed), [passed, technique]);
  // Đang xem nháp: trang đã hiện font của vai này, không gợi ý lại chính họ đó. Ngoài nháp thì giữ (thẻ "Đang dùng", đặt xong không nhảy sang font khác).
  const drafted = draftSlots ? shownOf(role) : undefined;
  // Ghép theo độ đậm / bề ngang: nhiều face của một họ (kể cả họ neo) là chính kết quả, không gom lại.
  const families = useMemo(() => (smart && pairStyle !== 'weight_width' ? notFamily(notFamily(groupFamilies(matching, !isHeadingLike(role)), anchor?.row.family), drafted?.row?.family) : smart && !isHeadingLike(role) && matching.some(i => !tooThin(i.row)) ? matching.filter(i => !tooThin(i.row)) : matching), [smart, pairStyle, matching, role, anchor, drafted?.row?.family]);
  const cands = useMemo(() => (smart ? groupByTechnique(families, showAll ? families.length : SUGGEST_LIMIT) : families), [smart, families, showAll]);
  const hiddenN = all.length - passed.length;
  // Danh sách đổi do lọc: thẻ đang trỏ bằng bàn phím giữ theo khoá nếu còn.
  useEffect(() => {
    setIdx(i => { const k = selRef.current && selRef.current.role === role ? cands.findIndex(x => keyStr(x.face) === selRef.current!.key) : -1; return k >= 0 ? k : Math.min(i, cands.length - 1); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cands]);

  const current = slotOf(role);
  // Đổi Combo hoặc vai thì hết thử; font thử chỉ thay vào bản sao dùng để vẽ trang.
  const trying = tried && combo && tried.comboId === combo.id && tried.role === role ? tried : null;
  useEffect(() => { if (tried && !trying && combo) setTried(null); }, [tried, trying, combo]);
  const previewCombo = trying && combo
    ? { ...combo, slots: [...combo.slots.filter(x => x.role !== trying.role), { role: trying.role, key: trying.face, row: trying.row, missing: false, note: null, style: combo.slots.find(x => x.role === trying.role)?.style ?? null }] }
    : combo;
  const pinnedKeys = useMemo(() => new Set((data?.faces ?? []).map(f => keyStr(f.key))), [data]);
  const chooseSource = (src: PickSource) => { userPicked.current = true; if (src !== 'pin') lastSmart.current = src; setSource(src); };
  // Khay: tab dọc Added (= nguồn Đã ghim) / Smart (nguồn gợi ý gần nhất, mặc định Hợp vai hoặc Ghép).
  const lastSmart = useRef<PickSource>('role');
  useEffect(() => { if (source !== 'pin') lastSmart.current = source; }, [source]);
  const [trayView, setTrayView] = useState<TrayView>('fonts');
  const [basisOpen, setBasisOpen] = useState(false);
  const [personalityDims, setPersonalityDims] = useState<PersonalityDimInfoDto[]>([]);
  useEffect(() => { let alive = true; api.personalityInfo().then(r => { if (alive) setPersonalityDims(r.dims); }, () => {}); return () => { alive = false; }; }, [api]);
  const [comboNonce, setComboNonce] = useState(0);
  const disabledSources: Partial<Record<PickSource, string>> = {
    ...(!anchor ? { pair: t('pick.needAnchor', { role: roleName(anchorRoles(role)[0]) }) } : {}),
    ...(!current || current.missing ? { sim: t('pick.needAnchor', { role: roleName(role) }) } : {}),
  };
  /** Thẻ đang trỏ bằng bàn phím (↑↓): chỉ để Enter đặt / P ghim, không đổi trang xem trước. */
  const picked = idx >= 0 ? cands[idx] : undefined;
  useEffect(() => { selRef.current = picked ? { role, key: keyStr(picked.face) } : null; }, [picked, role]);
  const inUseSame = same(current?.key, picked?.face);
  /** Trả vai về như trước; font chỉ vào Pairing vì lần đặt này thì gỡ ra luôn. */
  const undoPlace = useCallback(async (before: CaseDto, comboId: number, r: ComboRoleDto, face: FaceKeyDto) => {
    const prev = before.combos.find(c => c.id === comboId)?.slots.find(x => x.role === r);
    try {
      await api.setComboSlot(comboId, r, prev?.key ?? null, prev?.note ?? undefined, prev?.style);
      if (!before.faces.some(f => same(f.key, face))) {
        const now = await api.getCase(before.id);
        if (!now.combos.some(c => c.slots.some(x => same(x.key, face)))) await api.removeFromCase(before.id, [face]);
      }
      const fresh = await api.getCase(before.id);
      setData(d => (d && d.id === fresh.id ? fresh : d)); setCmpRev(n => n + 1);
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }) }); }
  }, [api]);
  const placing = useRef(false);
  const placeIn = useCallback(async (r: ComboRoleDto, face: FaceKeyDto, label: string): Promise<boolean> => {
    if (!combo || placing.current) return false;
    placing.current = true;
    try {
      const before = await api.getCase(desk.caseId);
      if (same(before.combos.find(c => c.id === combo.id)?.slots.find(x => x.role === r)?.key, face)) return true;
      await api.setComboSlot(combo.id, r, face);
      const fresh = await api.getCase(desk.caseId);
      setData(fresh); setCmpRev(n => n + 1);
      useNoticeStore.getState().push({ kind: 'info', key: 'desk-place', ttlMs: 8000, text: t('desk.placed', { font: label, role: roleName(r) }), action: { label: t('role.undo'), run: () => void undoPlace(before, combo.id, r, face) } });
      return true;
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }) }); return false; }
    finally { placing.current = false; }
  }, [api, combo, desk.caseId, undoPlace]);
  const placeFace = useCallback((face: FaceKeyDto, row: FaceRowDto) => placeIn(role, face, nameOf(row)), [placeIn, role]);
  /** Cỡ chữ của một vai lưu cùng slot, nên mở lại Combo vẫn giữ. */
  const setSize = async (r: ComboRoleDto, size: number) => {
    const slot = combo?.slots.find(x => x.role === r);
    if (!combo || !slot) return;
    try {
      const next = await api.setComboSlot(combo.id, r, slot.key, undefined, { ...(slot.style as object | null), size });
      setData(d => (d ? { ...d, combos: d.combos.map(c => (c.id === next.id ? next : c)) } : d)); setCmpRev(n => n + 1);
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }) }); }
  };
  const place = useCallback(async () => { if (picked) await placeFace(picked.face, picked.row); }, [placeFace, picked]);
  useDeskDrop(api, combo ?? null, next => { setData(d => (d ? { ...d, combos: d.combos.map(c => (c.id === next.id ? next : c)) } : d)); setCmpRev(n => n + 1); });

  const fail = (e: unknown) => useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: e instanceof Error ? e.message : String(e) }) });
  const goCombo = useCallback((id: number) => { openDesk({ caseId: desk.caseId, comboId: id, role }); }, [openDesk, desk.caseId, role]);
  const [confirmDel, setConfirmDel] = useState(false);
  // Mọi thao tác Combo (tạo/nhân bản/đổi tên/đặt chính/xoá) đọc lại Case và làm mới bảng So sánh Combo.
  const refreshCase = async () => { const c = await api.getCase(desk.caseId); setData(c); setCmpRev(n => n + 1); return c; };
  /** Ghim = thêm vào Case; bỏ ghim = gỡ khỏi Case (không cho khi font đang đặt ở một vai: gỡ sẽ làm vai đó rỗng). */
  const togglePin = async (c: Trial) => {
    const k = keyStr(c.face); const pinned = pinnedKeys.has(k);
    if (pinned && combo?.slots.some(sl => keyStr(sl.key) === k)) { useNoticeStore.getState().push({ kind: 'info', text: t('pick.unpin.inUse') }); return; }
    try {
      if (pinned) await api.removeFromCase(desk.caseId, [c.face]); else await api.addToCase(desk.caseId, [c.face]);
      await refreshCase();
      useNoticeStore.getState().push({ kind: 'info', text: t(pinned ? 'pick.unpin.done' : 'pick.pin.done', { font: nameOf(c.row) }) });
    } catch (e) { useNoticeStore.getState().push({ kind: 'error', text: t('pick.fail.pin', { msg: e instanceof Error ? e.message : String(e) }) }); }
  };
  /** "Lưu thành Font Set": một danh sách mới gồm các font của Combo (Font Set không liên kết ngược với Pairing). */
  const saveAsList = async (c: ComboDto) => {
    const seen = new Map(c.slots.filter(x => !x.missing).map(x => [`${x.key.hashHex}:${x.key.faceIndex}`, x.key]));
    const name = `${data?.name ?? ''} · ${c.name ?? `${t('combo.label')} ${c.idx}`}`.slice(0, 80);
    try {
      const list = await api.createCollection(name, null);
      await api.addToCollection(list.id, [...seen.values()]);
      useUiStore.getState().bumpLibrary(false);
      useNoticeStore.getState().push({ kind: 'info', text: t('cc.savedList', { name }) });
    } catch (e) { fail(e); }
  };
  const comboOps = {
    go: goCombo,
    create: () => { void api.createCombo(desk.caseId).then(async c => { await refreshCase(); goCombo(c.id); }).catch(fail); },
    duplicate: () => { if (combo) void api.createCombo(desk.caseId, undefined, combo.id).then(async c => { await refreshCase(); goCombo(c.id); }).catch(fail); },
    rename: (name: string) => { if (combo) void api.updateCombo(combo.id, { name }).then(async () => { await refreshCase(); }).catch(fail); },
    makeMain: () => { if (combo) comboOps.makeMainOf(combo.id); },
    template: (id: TemplateId) => { if (combo) void applyTemplate(api, combo, id).then(async next => { await refreshCase(); if (!next.roles.includes(role)) openDesk({ caseId: desk.caseId, comboId: next.id, role: next.roles[0] }); }).catch(fail); },
    makeMainOf: (id: number) => { void api.updateCombo(id, { isMain: true }).then(async () => { await refreshCase(); }).catch(fail); },
    remove: () => setConfirmDel(true),
    removeNow: async () => {
      if (!combo || !data) return;
      const pos = data.combos.findIndex(c => c.id === combo.id);
      try {
        await api.deleteCombo(combo.id);
        const fresh = await refreshCase();
        const next = fresh.combos[Math.max(0, Math.min(pos - 1, fresh.combos.length - 1))];
        if (next) goCombo(next.id);
      } catch (e) { fail(e); }
    },
  };
  const step = (d: -1 | 1) => { if (!data || !combo) return; const i = data.combos.findIndex(c => c.id === combo.id); const n = data.combos[i + d]; if (n) goCombo(n.id); };
  const useStarter = async (s: ComboSuggestionDto) => {
    if (!combo) return;
    try { for (const sl of s.slots) await api.setComboSlot(combo.id, sl.role.name, sl.face); await refreshCase(); } catch (e) { fail(e); }
  };
  const selectRole = (r: ComboRoleDto) => { if (combo && r !== role) openDesk({ caseId: desk.caseId, comboId: combo.id, role: r }); };

  useEffect(() => { root.current?.focus(); }, []);
  // Nút vừa bị vô hiệu (‹ ở Combo 1, Xoá…) làm focus rơi về body: đưa về Desk để phím tắt còn sống.
  useEffect(() => {
    if (confirmDel || confirmCase) return; // hộp xác nhận đang giữ focus: không cướp
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body || !root.current?.contains(a) || (a as HTMLButtonElement).disabled) root.current?.focus();
  }, [desk.comboId, mode, confirmDel]);
  const leave = useCallback(() => { closeDesk(); requestAnimationFrame(() => (document.querySelector('[data-testid=open-desk]') as HTMLElement | null)?.focus()); }, [closeDesk]);
  const cmpFaces = picked ? (current && !current.missing && !inUseSame ? [current.key, picked.face] : [picked.face]) : [];
  const compareReason = cmpFaces.length < 2 ? t('desk.compareNeed') : null;
  // So sánh font (khay): font đã tick; chưa tick = toàn bộ danh sách đang hiện. Tick giữ khi đổi tab; tick/bỏ tick không đổi "đang thử".
  const [ticked, setTicked] = useState<Map<string, PickItem>>(() => new Map());
  const tickAnchor = useRef<number | null>(null);
  const candKey = (c: PickItem) => keyStr(c.face);
  /** Chọn nhiều trong khay: ô tick = bật tắt; ⌘/Ctrl-click = bật tắt, ⇧-click = dải (click thường vẫn là ĐẶT vào vai). */
  const pickCard = (i: number, e: PickEvent) => { const r = pickNext(cands, candKey, ticked, tickAnchor.current, i, e); tickAnchor.current = r.anchor; setTicked(r.sel); };
  const tickFace = (i: number) => pickCard(i, { metaKey: true, ctrlKey: false, shiftKey: false });
  const faceActions = useFaceActions();
  const trayFaces: FaceKeyDto[] = ticked.size ? [...ticked.values()].map(c => c.face) : cands.map(c => c.face);
  /** Chuột phải thẻ khay: thẻ đã tick → cả vùng tick; chưa tick → chọn riêng nó (như Finder). Mục riêng: Đặt vào vai, Ghim. */
  const openCardMenu = (i: number, at: MenuAnchor, keyboard: boolean, el: HTMLElement) => {
    if (!faceActions) return;
    const r = menuTargets(cands, candKey, ticked, i);
    if (!r.targets.length) return;
    if (r.sel) { setTicked(r.sel); tickAnchor.current = i; }
    const one = r.targets.length === 1 ? r.targets[0] : null;
    const taken = !!one && (same(current?.key, one.face) || !!one.row.missing);
    const allPinned = r.targets.every(c => pinnedKeys.has(keyStr(c.face)));
    const extra: MenuEntry[] = [
      ...(one ? [{ id: 'place', icon: <Icon name="plus" size={15} />, label: t('ctx.placeInRole', { role: roleName(role) }), disabled: taken, reason: t('ctx.placeBlocked'), onSelect: () => void placeFace(one.face, one.row) }] : []),
      { id: 'pin', icon: <Icon name="pin" size={15} />, label: t(allPinned ? 'pick.unpin' : 'pick.pin'), onSelect: () => { for (const c of r.targets) if (pinnedKeys.has(keyStr(c.face)) === allPinned) void togglePin(c); } },
    ];
    faceActions.openMenu(r.targets.map(c => c.row as unknown as FaceRow), at, { keyboard, returnFocus: el, extra });
  };
  const toTrayCompare = () => { if (trayFaces.length >= COMPARE_MIN) openCompare(trayFaces); };
  const toCompare = () => { if (!compareReason) openCompare(cmpFaces); };
  const toggleSuggest = () => { setMode('pairing'); if (draftCtl.draft) draftCtl.close(); else void draftCtl.generate(); };
  const activateAllNow = () => { if (!data || activating || data.faces.length === 0) return; if (data.faces.length > CONFIRM_ACTIVATE_FROM) setConfirmAll(true); else void runActivateAll(); };
  const onKey = (e: React.KeyboardEvent) => {
    const picking = mode === 'pairing' && !draftCtl.draft; // khi chọn Combo, phím của danh sách ứng viên (1–5, V, P, ↑↓…) không chạy ngầm
    if (confirmDel) return; // hộp xác nhận mở: không phím tắt nào của Desk chạy
    const tgt = e.target as HTMLElement;
    // Sự kiện nổi bọt từ portal (menu, hộp đổi tên) hoặc từ ô nhập không thuộc phím tắt của Desk.
    if (!root.current?.contains(tgt) || tgt.closest('input, textarea, select, [contenteditable]')) return;
    const mod = (e.metaKey || e.ctrlKey) && !(e.metaKey && e.ctrlKey); const k = e.key.toLowerCase();
    if (mod && e.shiftKey && !e.altKey && k === 's' && combo) { e.preventDefault(); toggleSuggest(); return; }
    if (mod && e.altKey && !e.shiftKey && (k === 'a' || e.code === 'KeyA') && combo) { e.preventDefault(); activateAllNow(); return; }
    if (mod && e.shiftKey && !e.altKey && k === 'b') { e.preventDefault(); setTrayHidden(h => !h); return; }
    const onList = tgt === root.current || !!tgt.closest('[role=option]');
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && picking && onList) { e.preventDefault(); setTicked(selectAllOf(cands, candKey)); tickAnchor.current = 0; }
    else if (e.key === 'Escape' && picking && ticked.size > 0 && !draftCtl.draft) { e.preventDefault(); setTicked(new Map()); tickAnchor.current = null; }
    else if (e.key === 'Escape' && basisOpen) { e.preventDefault(); setBasisOpen(false); }
    else if (e.key === 'Escape') { e.preventDefault(); if (draftCtl.draft) draftCtl.close(); else if (trying) setTried(null); else leave(); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && picking) { e.preventDefault(); setIdx(i => Math.min(cands.length - 1, i + 1)); }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowLeft') && picking) { e.preventDefault(); setIdx(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && onList && !tgt.closest('button') && !e.repeat && picking && picked && !inUseSame) { e.preventDefault(); void place(); }
    else if (picking && !e.metaKey && !e.ctrlKey && !e.altKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); const src = SOURCES[Number(e.key) - 1]; if (!disabledSources[src]) chooseSource(src); }
    else if (picking && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); setViOnly(v => !v); }
    else if (picking && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === 'p' || e.key === 'P') && picked) { e.preventDefault(); void togglePin(picked); }
    else if (picking && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === '/' || e.key === 'f' || e.key === 'F')) { e.preventDefault(); root.current?.querySelector<HTMLElement>('[data-testid=pick-class]')?.focus(); }
    else if ((e.key === '+' || e.key === '=') && onList && !tgt.closest('button') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && picking && picked && !inUseSame) { e.preventDefault(); void place(); }
    else if ((e.key === '[' || e.key === ']') && mode !== 'fonts' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); step(e.key === '[' ? -1 : 1); }
    else if ((e.key === 'i' || e.key === 'I') && !e.metaKey && !e.ctrlKey && !e.altKey && picking) { e.preventDefault(); setDockOpen(o => !o); }
    else if ((e.key === 'c' || e.key === 'C') && e.shiftKey && picking && picked && !compareReason) { e.preventDefault(); toCompare(); }
  };

  const runActivateAll = async () => { setConfirmAll(false); setActivating(true); try { await activation.activateCase(desk.caseId); } finally { setActivating(false); } };
  const runDeactivateAll = async () => { setActivating(true); try { const k = await activation.deactivateCase(desk.caseId); setKeptOther(Math.max(0, k)); } finally { setActivating(false); } };
  // Vai theo thứ tự đã lưu; Combo chưa lưu vai nào thì dùng bộ mặc định (các vai đã có font) và luôn có vai đang chọn.
  const shownRoles: ComboRoleDto[] = (() => {
    if (!combo) return [role];
    const list: ComboRoleDto[] = combo.roles.length ? [...combo.roles] : ROLE_ORDER.filter(r => slotOf(r));
    for (const s of combo.slots) if (!list.includes(s.role)) list.push(s.role);
    if (!list.some(r => r.toLowerCase() === role.toLowerCase())) list.push(role);
    return list;
  })();

  const pinnedRoles = (combo && pins[combo.id]) || [];
  const togglePinRole = (r: ComboRoleDto) => { if (combo) setPins(p => { const cur = p[combo.id] ?? []; return { ...p, [combo.id]: cur.includes(r) ? cur.filter(x => x !== r) : [...cur, r] }; }); };
  const [helpAnchor, setHelpAnchor] = useState<MenuAnchor | null>(null);
  // Vòng sáng Auto Suggest dừng khi cửa sổ mất focus hoặc bị ẩn (tiết kiệm CPU).
  useEffect(() => {
    const set = (paused: boolean) => root.current?.toggleAttribute('data-paused', paused);
    const onVis = () => set(document.hidden);
    const onBlur = () => set(true); const onFocus = () => set(document.hidden);
    set(document.hidden || !document.hasFocus());
    window.addEventListener('focus', onFocus); window.addEventListener('blur', onBlur); document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener('blur', onBlur); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  const comboBar = data && combo ? (
        <div className="fa-desk-combobar" data-testid="desk-combobar">
          <ComboStepper data={data} combo={combo} ops={comboOps} />
        </div>) : null;
  const [moreAnchor, setMoreAnchor] = useState<MenuAnchor | null>(null);
  const [renameSig, setRenameSig] = useState(0);
  const [confirmCase, setConfirmCase] = useState(false);
  const removeThisCase = async () => {
    setConfirmCase(false);
    if (!data) return;
    const { id, name } = data;
    try {
      await api.deleteCase(id); useUiStore.getState().bumpLibrary(false); leave();
      const key = `del-case-${id}`;
      useNoticeStore.getState().dismissKey(key);
      useNoticeStore.getState().push({ kind: 'info', key, ttlMs: 10000, text: t('smenu.delPairing.done', { name }), action: { label: t('smenu.undo'), run: () => { void api.restoreCase(id).then(() => useUiStore.getState().bumpLibrary(false)).catch(fail); } } });
    } catch (e) { fail(e); }
  };
  const rb = (id: string, label: string, icon: React.ComponentProps<typeof Icon>['name'], onClick: (e: React.MouseEvent<HTMLButtonElement>) => void, extra: Record<string, unknown> = {}, shortcut?: string) => (
    <Tooltip label={label} side="left" shortcut={shortcut}><button type="button" data-testid={id} aria-label={label} onClick={onClick} {...extra}><Icon name={icon} size={16} /></button></Tooltip>
  );
  const rail = data && combo ? (
    <nav className="fa-desk-rail" data-testid="desk-rail" aria-label={t('desk.rail')}>
      <Tooltip label={t('cs.smart.tip')} side="left" shortcut="⇧⌘S">
        <button type="button" className="fa-desk-combo-suggest" data-testid="desk-combo-suggest" aria-label={t('cs.smart')} aria-pressed={!!draftCtl.draft} data-busy={draftCtl.draft?.loading || undefined}
          onClick={toggleSuggest}><span className="fa-ai-ring" aria-hidden="true" /><Icon name="spark" size={16} /></button>
      </Tooltip>
      <hr />
      {rb('desk-new-combo', t('combo.new'), 'plus', () => comboOps.create())}
      {rb('desk-dup-combo', t('combo.duplicate'), 'copy', () => comboOps.duplicate())}
      <hr />
      <span className="fa-desk-rail-grp" onClick={e => e.stopPropagation()}>
        {rb('desk-activate-all', t('desk.activateAll'), 'power', activateAllNow, { className: 'fa-desk-activate', 'aria-disabled': activating || data.faces.length === 0 || undefined }, '⌥⌘A')}
        {rb('desk-deactivate-all', t('desk.deactivateAll'), 'minus', () => { if (activating || data.faces.length === 0) return; setKeptOther(0); void runDeactivateAll(); }, { className: 'fa-desk-activate', 'aria-disabled': activating || data.faces.length === 0 || undefined })}
        {keptOther > 0 && <NoteMark kind="info" testId="desk-kept-other" text={tn('desk.deactivateAll.kept', { n: keptOther })} />}
      </span>
      <hr />
      {rb('desk-panel-toggle', t(trayHidden ? 'desk.panel.show' : 'desk.panel.hide'), 'panel', () => setTrayHidden(h => !h), { 'aria-pressed': trayHidden }, '⇧⌘B')}
      <hr />
      {rb('desk-open-with', t('case.openWith'), 'appwin', () => useAppPickerStore.getState().open(desk.caseId, data.name), { className: 'fa-desk-openwith' })}
      <span className="fa-desk-rail-grow" />
      {rb('desk-help', t('tip.help'), 'help', e => { const rect = e.currentTarget.getBoundingClientRect(); setHelpAnchor(a => (a ? null : { rect })); }, { className: 'fa-desk-help', 'aria-haspopup': 'menu', 'aria-expanded': !!helpAnchor })}
      {rb('desk-more', t('desk.more'), 'more', e => { const rect = e.currentTarget.getBoundingClientRect(); setMoreAnchor(a => (a ? null : { rect })); }, { 'aria-haspopup': 'menu', 'aria-expanded': !!moreAnchor })}
    </nav>) : null;
  const trayTools = (<span className="fa-tray-tools" data-testid="tray-tools">
            <TrayFilter active={classes.length + (viOnly ? 1 : 0) + (technique ? 1 : 0)}>
          <PickerBar source={source} classes={classes} onClasses={setClasses} viOnly={viOnly} onViOnly={setViOnly}
            shown={cands.length} hidden={hiddenN} profile={profile} profileGuess={profileGuess} showProfile={source === 'role' && !presetKey(role)}
            onProfile={p => setProfiles(m => ({ ...m, [role]: p }))} clearRecent={() => { void api.clearRecentViews().then(() => { setAll([]); setIdx(-1); useNoticeStore.getState().push({ kind: 'info', text: t('pick.recent.cleared') }); }, fail); }} />
          {techniques.length > 0 && (
            <div className="fa-tech-filter" role="group" aria-label={t('tech.filter')} data-testid="tech-filter">
              {techniques.map(tq => <Tooltip key={tq} label={t(`tech.${tq}.tip`)}><button type="button" aria-pressed={technique === tq} onClick={() => setTechnique(v => (v === tq ? null : tq))}>{t(`style.${tq}`)}</button></Tooltip>)}
            </div>)}
            </TrayFilter>
            <Tooltip label={t('desk.mode.fonts')}><button type="button" className="fa-desk-ibtn" data-testid="mode-fonts" aria-label={t('desk.mode.fonts')} onClick={() => setMode('fonts')}><Icon name="link" size={15} /></button></Tooltip>
            {ticked.size > 0 && <Tooltip label={trayFaces.length < COMPARE_MIN ? t('tray.compare.need') : t(ticked.size ? 'tray.compare.tipTicked' : 'tray.compare.tipAll', { n: Math.min(trayFaces.length, COMPARE_MAX), max: COMPARE_MAX })}>
              <button type="button" className="fa-tray-compare" data-testid="tray-compare" aria-disabled={trayFaces.length < COMPARE_MIN || undefined} onClick={toTrayCompare}>
                <Icon name="compare" size={14} /><span>{t('tray.compare')}</span><i>{formatNumber(Math.min(trayFaces.length, COMPARE_MAX))}</i>
              </button>
            </Tooltip>}
            {ticked.size > 0 && <button type="button" className="fa-tray-untick" data-testid="tray-untick-all" onClick={() => setTicked(new Map())}>{t('tray.untickAll', { n: ticked.size })}</button>}
  </span>);
  return (
    <div ref={root} className="fa-desk" data-testid="pairing-desk" tabIndex={-1} onKeyDown={onKey}>
      {combo && <PairingTips api={api} hasFont={combo.slots.some(sl => !sl.missing)} draftOpen={!!draftCtl.draft} />}
      {helpAnchor && <Menu anchor={helpAnchor} label={t('tip.help')} onClose={() => setHelpAnchor(null)} entries={[{ id: 'replay', label: t('tip.replay'), onSelect: () => { setHelpAnchor(null); usePairingTips.getState().replay(api); } }]} />}
      <header className="fa-desk-head">
        <Tooltip label={t('desk.backTip')} shortcut="Esc"><button type="button" className="fa-desk-ibtn" data-testid="desk-back" aria-label={t('desk.back')} onClick={leave}><Icon name="back" size={16} /></button></Tooltip>
        {data && <PairingTitle key={data.id} api={api} id={data.id} name={data.name} renameSignal={renameSig} onRenamed={name => setData(d => (d ? { ...d, name } : d))} />}
        <span className="fa-desk-mode" role="group" aria-label={t('desk.mode.tip')}>
          <Tooltip label={t('desk.mode.edit.tip')}><button type="button" data-testid="mode-pairing" aria-label={t('desk.mode.edit')} aria-pressed={mode === 'pairing'} onClick={() => setMode('pairing')}><Icon name="edit" size={15} /><span>{t('desk.case')}</span></button></Tooltip>
          <Tooltip label={t('desk.mode.compare.tip')}><button type="button" data-testid="mode-combos" aria-label={t('desk.mode.combos')} aria-pressed={mode === 'combos'} onClick={() => setMode('combos')}><Icon name="compare" size={15} /><span>{t('desk.mode.cmpShort')}</span></button></Tooltip>
        </span>
        {comboBar}
      </header>
      {error && <p role="alert" className="fa-desk-err">{t('desk.loadFail', { msg: error })}</p>}
      <div className="fa-desk-main">
      <div className="fa-desk-content">
      {mode === 'fonts' && data && combo ? (
        <FontCompare key={`${combo.id}:${role}`} api={api} role={role}
          base={current && !current.missing ? { face: current.key, row: current.row } : null}
          partner={(anchor?.row ?? null)} suggestions={cands.map(c => ({ face: c.face, row: c.row }))}
          onPlace={f => placeFace(f.face, f.row)}
          onTry={f => { setTried({ comboId: combo.id, role, face: f.face, row: f.row }); setMode('pairing'); }} />
      ) : mode === 'combos' && data && combo ? (
        <ComboCompare key={cmpRev} api={api} caseId={desk.caseId} currentId={combo.id} edits={edits} onMove={ids => { void api.reorderCombos(desk.caseId, ids).then(async () => { await refreshCase(); }).catch(fail); }} onSaveList={c => void saveAsList(c)} onOpen={id => { setMode('pairing'); goCombo(id); }} onMain={id => comboOps.makeMainOf(id)} />
      ) : (
      <div className="fa-desk-body" data-tray={trayHidden ? 'off' : undefined} style={{ ['--tray-h' as string]: `${Math.min(trayH, trayMax)}px` }} data-compact={compact || undefined} ref={el => { if (el) { const h = Math.round(el.getBoundingClientRect().height); if (Math.abs(h - bodyH) > 2) queueMicrotask(() => setBodyH(h)); } }}>
        <section className="fa-desk-picker fa-tray" aria-label={t('desk.picker')}>
          <TrayGrabber height={Math.min(trayH, trayMax)} onHeight={setTrayH} max={trayMax} />
          <div className="fa-tray-main" data-testid="tray-main">
          <TrayHead roleName={roleName(role)} view={trayView} onView={setTrayView} source={source} onSource={chooseSource} disabled={disabledSources}
            counts={{ pin: pinnedKeys.size, ...(!loading && source !== 'pin' ? { [source]: cands.length } : {}) }}
            style={pairStyle} onStyle={setPairStyle} unavailable={unavailable} basisCount={basisCount(basis)} basisOpen={basisOpen} onBasis={() => setBasisOpen(o => !o)} onCollapse={() => setTrayHidden(true)} tools={trayTools} />
          {basisOpen && <BasisPopover personalityDims={personalityDims} basis={basis} onBasis={setBasis} roles={(([a, b]) => ({ from: roleName(a), to: roleName(b) }))(isHeadingLike(role) ? [role, anchorRoles(role)[0]] : [anchorRoles(role)[0], role])} anchor={anchor ? { name: nameOf(anchor.row), role: roleName(anchor.role) } : null} onApply={() => { setBasisOpen(false); setRetry(n => n + 1); setComboNonce(n => n + 1); }} onClose={() => setBasisOpen(false)} />}
          {trayView === 'combo' && combo && data ? (
            <ComboGrid api={api} combo={combo} extra={basisRequest(basis)} caseVi={!!data.settings.vi} pinned={pinnedRoles} style={pairStyle || null} nonce={comboNonce} onUse={s => void useStarter(s).then(() => setTrayView('fonts'))} />
          ) : (<>
          {!anchor && source === 'role' && <p className="fa-desk-hint" data-testid="desk-needanchor">{t('pick.empty.needAnchor', { role: roleName(anchorRoles(role)[0]) })}</p>}
          {source === 'pair' && !anchor && <p className="fa-desk-hint" data-testid="desk-noanchor">{t('desk.noAnchor', { role: roleName(anchorRoles(role)[0]) })}</p>}
          {candError && <div role="alert" className="fa-desk-err">{t('pick.fail', { msg: candError })} <button type="button" data-testid="pick-retry" onClick={() => setRetry(n => n + 1)}>{t('pick.retry')}</button></div>}
          {loading && all.length === 0 && !candError && <div className="fa-pick-loading" data-testid="pick-loading" aria-busy="true" role="status"><span className="fa-pick-skel" /><span className="fa-pick-skel" /><span className="fa-pick-skel" /></div>}
          {!loading && !candError && all.length === 0 && (source !== 'pair' || anchor) && <p className="fa-desk-hint" data-testid="pick-empty">{t(`pick.empty.${source}` as 'pick.empty.pair')}</p>}
          {!loading && !candError && all.length > 0 && cands.length === 0 && <p className="fa-desk-hint" data-testid="pick-filtered">{t('pick.filtered', { n: hiddenN })}</p>}
          <CandStrip label={t('desk.picker')} stale={loading && all.length > 0} selected={idx}>
            {cands.map((c, i) => {
              const tq = smart && source === 'pair' && techniques.length > 0 ? techniqueOfItem(c) : null;
              const head = tq && (i === 0 || techniqueOfItem(cands[i - 1]) !== tq);
              return (<Fragment key={`${c.face.hashHex}:${c.face.faceIndex}`}>
              {head && <li role="presentation" className="fa-tech-group" data-testid="tech-group">{tq === 'other' ? t('tech.other') : <Tooltip label={t(`tech.${tq}.tip`)}><span tabIndex={0}>{t(`style.${tq}`)}</span></Tooltip>}</li>}
              <FontCard api={api} item={c} selected={i === idx} source={source} viOnly={viOnly} inUse={same(current?.key, c.face) || !!c.alts?.some(a => a.row.fullName === c.row.fullName && same(current?.key, a.face))}
                pinned={pinnedKeys.has(keyStr(c.face))} roleName={roleName(role)} ticked={ticked.has(keyStr(c.face))} onTick={() => tickFace(i)} onPlace={() => void placeFace(c.face, c.row)} onPin={() => void togglePin(c)}
                onSelect={e => pickCard(i, e)} onMenu={faceActions ? (at, keyboard, el) => openCardMenu(i, at, keyboard, el) : undefined} />
              </Fragment>);
            })}
          </CandStrip>
          {smart && families.length > SUGGEST_LIMIT && <button type="button" className="fa-tech-more" data-testid="tech-more" aria-pressed={showAll} onClick={() => setShowAll(v => !v)}>{showAll ? t('tech.less') : t('tech.more', { n: families.length })}</button>}
          </>)}
          <p className="fa-desk-keys">{t('pick.keys')}</p>
          </div>
        </section>
        <section className="fa-desk-page" aria-label={t('desk.sampleLabel')}>
          {trying && (
            <div className="fa-trying" data-testid="desk-trying" role="status">
              <span>{t('desk.trying')} <b>{nameOf(trying.row)}</b> · {roleName(trying.role)}</span>
              <button type="button" data-testid="trying-place" onClick={() => { void placeIn(trying.role, trying.face, nameOf(trying.row)).then(ok => { if (ok) setTried(null); }); }}>{t('desk.place')}</button>
              <button type="button" data-testid="trying-stop" aria-label={t('desk.trying.stop')} onClick={() => setTried(null)}>×</button>
            </div>)}
          <DraftBar smart={draftCtl} pinned={pinnedRoles.length} onUnpinAll={() => combo && setPins(p => ({ ...p, [combo.id]: [] }))} />
          <div className="fa-desk-sheet">
            <RolePreview added={data?.faces ?? []} onFont={(r, face, label) => void placeIn(r, face, label)} onSize={(r, n) => void setSize(r, n)} edits={edits} setEdits={setEdits} api={api} trying={trying?.role} combo={previewCombo} roles={shownRoles} role={role} selected={!draftCtl.draft} draft={draftCtl.current?.slots}
              headline={sample.trim() && sample !== defaultSample() ? sample : t('desk.pageHeading')} body={t('desk.pageBody')} onSelect={selectRole} list={{ pinned: pinnedRoles, onTogglePin: togglePinRole, onCombo: (c, sel) => { setData(d => (d ? { ...d, combos: d.combos.map(x => (x.id === c.id ? c : x)) } : d)); setCmpRev(n => n + 1); if (sel && sel !== role) openDesk({ caseId: desk.caseId, comboId: c.id, role: sel }); }, onRenamed: (from, to) => { if (from === role) openDesk({ caseId: desk.caseId, comboId: combo.id, role: to }); } }} />
          </div>
          <SpecDock api={api} inUse={current && !current.missing ? current.row : null} open={dockOpen} onOpen={setDockOpen} />
        </section>
      </div>
      )}
      </div>
      {rail}
      </div>
      {moreAnchor && <Menu anchor={moreAnchor} label={t('desk.more')} onClose={() => setMoreAnchor(null)} entries={[
        { id: 'rename', label: t('side.renamePairing'), icon: <Icon name="edit" size={15} />, onSelect: () => { setMoreAnchor(null); setRenameSig(n => n + 1); } },
        { id: 'new', label: t('desk.newPairing'), icon: <Icon name="plus" size={15} />, onSelect: () => { setMoreAnchor(null); void newPairing(api); } },
        { type: 'sep', id: 'sep-del' },
        { id: 'del', label: t('smenu.delPairing.ok'), danger: true, onSelect: () => { setMoreAnchor(null); setConfirmCase(true); } },
      ]} />}
      {confirmCase && data && (
        <Modal title={t('smenu.delPairing.title', { name: data.name })} onClose={() => setConfirmCase(false)}>
          <p>{t('smenu.delPairing.body')}</p>
          <div className="fa-modal-actions">
            <button type="button" data-testid="case-delete-cancel" onClick={() => setConfirmCase(false)}>{t('combo.cancel')}</button>
            <button type="button" className="primary" data-testid="case-delete-confirm" onClick={() => void removeThisCase()}>{t('smenu.delPairing.ok')}</button>
          </div>
        </Modal>
      )}
      {confirmAll && data && (
        <Modal title={t('act.all.title', { n: data.faces.length })} onClose={() => setConfirmAll(false)}>
          <p>{t('act.all.body')}</p>
          <div className="fa-modal-actions">
            <button type="button" data-testid="desk-activate-cancel" onClick={() => setConfirmAll(false)}>{t('act.all.cancel')}</button>
            <button type="button" className="primary" data-testid="desk-activate-confirm" onClick={() => void runActivateAll()}>{t('act.all.ok')}</button>
          </div>
        </Modal>
      )}
      {confirmDel && combo && (
        <Modal title={t('combo.delete.title', { n: combo.idx })} onClose={() => setConfirmDel(false)}>
          <p>{t('combo.delete.body', { n: String(combo.slots.length) })}</p>
          <div className="fa-modal-actions">
            <button type="button" data-testid="combo-delete-cancel" onClick={() => setConfirmDel(false)}>{t('combo.cancel')}</button>
            <button type="button" className="primary" data-testid="combo-delete-confirm" onClick={() => { setConfirmDel(false); void comboOps.removeNow(); }}>{t('combo.delete')}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
