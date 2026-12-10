import { useEffect, useMemo, useRef } from 'react';
import type { Api } from '../../api';
import { t } from '../../i18n';
import { useActivationFlow } from '../activation/useActivationFlow';
import { NarrowTag } from './NarrowTag';
import { useNoticeStore } from '../../store/notices';
import { rowKey, useSelectionStore } from '../../store/selection';
import { faceKey, useUiStore, type PanelTab } from '../../store/ui';
import { Icon, type IconName } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import './selectionPill.css';

const COMPARE_MAX = 4; // ngưỡng gợi ý "nên ≤ 4"
const COMPARE_MAX_FACES = 8; // trần cứng của màn Compare
const PAIR_MAX_FACES = 4; // trần của Pair these

type Row = { hashHex: string; faceIndex: number };
const keys = (rows: readonly Row[]) => rows.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex }));
/** Mở panel chi tiết của font đầu tiên ở tab đã cho. */
function openOn(first: Row, tab: PanelTab): void {
  const ui = useUiStore.getState();
  ui.select(rowKey(first));
  ui.setPanelTab(tab);
}
/** Ở view "Giống với …" (chip bật): font gốc luôn đứng đầu bộ chọn; ngoài view đó không thêm gì. */
export function withSource<R extends Row>(rows: readonly R[]): Row[] {
  const sc = useUiStore.getState().similarScope;
  if (!sc || sc.includeSource === false) return [...rows];
  const sk = faceKey(sc.face);
  return [sc.face, ...rows.filter(r => faceKey(r) !== sk)];
}
const rawRows = () => [...useSelectionStore.getState().rows.values()];
const currentRows = () => withSource(rawRows());
/** Dùng chung cho pill, phím tắt và menu chuột phải. */
export function pairRows(rows: readonly Row[]): void {
  if (!rows.length) return;
  if (rows.length === 1) { openOn(rows[0], 'pair'); return; }
  if (rows.length > PAIR_MAX_FACES) useNoticeStore.getState().push({ kind: 'info', text: t('pair.cut', { n: rows.length }) });
  useUiStore.getState().openPairThese(keys(rows));
}
export function compareRows(rows: readonly Row[]): void {
  if (rows.length < 2) return;
  if (rows.length > COMPARE_MAX_FACES) useNoticeStore.getState().push({ kind: 'info', text: t('topbar.compareCut', { n: rows.length }) });
  useUiStore.getState().openCompare(keys(rows));
}
const doPair = (): void => pairRows(currentRows());
const doCompare = (): void => compareRows(currentRows());
const doSimilar = (): void => { const r = rawRows(); if (r.length === 1) openOn(r[0], 'sim'); };
/** Phím tắt chỉ chạy khi không có lớp phủ/hộp thoại/menu, không gõ chữ, không đang IME hay giữ phím. */
export function shortcutBlocked(e: KeyboardEvent): boolean {
  if (useUiStore.getState().compare || useUiStore.getState().pairThese) return true; // đang ở màn Compare/Pair these: ⇧P/⇧C không đổi thư viện ẩn
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return true;
  return e.defaultPrevented || e.isComposing || e.repeat || !!document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"], [aria-modal="true"]');
}

type SelRow = { hashHex: string; faceIndex: number; missing?: boolean };
/**
 * Phím tắt ⌘⇧A bật/tắt kích hoạt cho cả lựa chọn (cả khi chọn 1 font). Không có nút riêng trong pill chọn: thanh chọn đã có nút
 * "Kích hoạt / Tắt kích hoạt" có nhãn, hai nút cùng việc chỉ làm rối. Font mất file bị bỏ qua; font đã dùng được nhờ bản giống hệt của
 * bên khác coi như đã bật. Hộp thoại (xung đột / đang được dự án giữ) nằm ở hàng đợi chung, không mất khi bỏ chọn.
 */
function ActivationShortcut({ api, rows }: { api: Api; rows: SelRow[] }): null {
  const flow = useActivationFlow(api);
  const active = useUiStore(s => s.active);
  const available = useUiStore(s => s.available);
  const usable = useMemo(() => rows.filter(r => !r.missing), [rows]);
  const allOn = usable.length > 0 && usable.every(r => active.has(r.hashHex) || available.has(r.hashHex));
  const run = () => { if (usable.length) void flow.toggle(usable.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })), !allOn); };
  const runRef = useRef(run); runRef.current = run;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== 'a' || shortcutBlocked(e)) return;
      e.preventDefault(); runRef.current();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);
  return null;
}

/**
 * Pill chọn ở đáy, cạnh thanh xem trước nhưng là nhóm riêng. Hiện ngay khi có chọn (trượt lên + một nhịp sáng accent): số font đang chọn,
 * Pair (nền accent, có nhãn), Compare (nền accent nhạt, có nhãn), Find similar (icon). Bỏ chọn đã có ở thanh chọn và Esc. Nút chưa dùng được chỉ mờ (aria-disabled) để vẫn đọc được tooltip.
 * 0 font → không hiện. >4 → thêm tag gợi ý thu hẹp nổi phía trên.
 */
export function SelectionPill({ api }: { api?: Api } = {}): React.JSX.Element | null {
  const selected = useSelectionStore(s => s.rows);
  const rows = useMemo(() => [...selected.values()], [selected]);
  const n = rows.length;
  const scope = useUiStore(s => s.similarScope);
  const setSource = useUiStore(s => s.setSimilarSource);
  const withSrc = !!scope && scope.includeSource !== false;
  const srcIn = !!scope && rows.some(r => faceKey(r) === faceKey(scope.face)); // đã tự chọn thẻ Gốc: không cộng thêm lần nữa
  const eff = withSrc ? n + (srcIn ? 0 : 1) : n; // số font thật sự đi vào Compare/Pair
  const narrow = () => {
    const keep = rows.slice(0, COMPARE_MAX);
    const anchor = useSelectionStore.getState().anchor;
    useSelectionStore.getState().replace(keep, anchor && keep.some(r => rowKey(r) === anchor.key) ? anchor : { key: rowKey(keep[0]), index: 0 });
  };

  useEffect(() => {
    if (n === 0) return;
    const on = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || shortcutBlocked(e)) return;
      const k = e.key.toLowerCase();
      if (k === 'p') { e.preventDefault(); doPair(); } else if (k === 'c' && currentRows().length >= 2) { e.preventDefault(); doCompare(); }
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, [n, scope]);

  if (n === 0) return null;
  const btn = (icon: IconName, key: 'pair' | 'pairThese' | 'compare' | 'similar', kbd: string | null, off: boolean, run: () => void, tone?: 'primary' | 'soft') => (
    <Tooltip label={`${t(`topbar.${key}`)} — ${t(`topbar.${key}.gloss`)}`} shortcut={kbd ?? undefined}>
      <button type="button" className="fa-act" data-tone={tone} aria-label={t(`topbar.${key}`)} aria-disabled={off || undefined} onClick={run}><Icon name={icon} size={17} />{tone && <span className="fa-act-l" aria-hidden="true">{t(`topbar.${key}`)}</span>}</button>
    </Tooltip>
  );
  return (
    <div className="fa-selpill" role="group" aria-label={t('topbar.group')}>
      <button type="button" className="fa-selpill-n" aria-label={withSrc && !srcIn ? t('sim.selectedSrc', { n }) : t('topbar.selected', { n })}><Icon name="check" size={14} /><b>{n}</b>{withSrc && !srcIn && <small className="fa-selpill-src" data-testid="selection-src">{t('sim.srcPlus')}</small>}</button>
      <div className="fa-selpill-acts">
        <div>
          {btn('pair', eff === 1 ? 'pair' : 'pairThese', '⇧P', false, doPair, 'primary')}
          {btn('compare', 'compare', '⇧C', eff < 2, doCompare, 'soft')}
          {btn('similar', 'similar', null, n !== 1, doSimilar)}
        </div>
      </div>
      {scope && (
        <Tooltip label={t(withSrc ? 'sim.srcChipOnTip' : 'sim.srcChipOffTip', { name: scope.name })}>
          <button type="button" className="fa-srcchip" data-testid="source-chip" aria-label={t('sim.srcChip', { name: scope.name })} aria-pressed={withSrc} onClick={() => setSource(!withSrc)}>{withSrc ? '+ ' : ''}{t('sim.srcChipLabel')}<span className="fa-srcchip-name">: {scope.name}</span></button>
        </Tooltip>
      )}
      {eff > COMPARE_MAX && <NarrowTag n={eff} max={COMPARE_MAX} onNarrow={narrow} />}
      {api && <ActivationShortcut api={api} rows={rows} />}
    </div>
  );
}
