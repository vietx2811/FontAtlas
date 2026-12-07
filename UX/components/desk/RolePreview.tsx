import { RoleList } from './RoleList';
import { ZoneMeta } from './ZoneMeta';
import type { Api } from '../../api';
import type { ComboDto, ComboRoleDto, ComboSlotSuggestionDto, FaceRowDto } from '../../bindings';
import { t } from '../../i18n';
import { useFontFamily } from '../detail/useFontFamily';
import { isHeadingLike, presetKey, roleLabel } from './deskRoles';
import { matchTexts, warnTexts } from './pickerSources';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';

/** Cỡ chữ mẫu theo vai (px). Vai lạ dùng cỡ đoạn văn. */
const SIZE: Record<string, number> = { display: 56, heading: 36, subheading: 22, accent: 18, quote: 20, body: 18, caption: 13, label: 11, numerals: 18 };
const sizeOf = (r: ComboRoleDto): number => SIZE[presetKey(r) ?? ''] ?? 16;

function Slot({ api, row, text, size, testId, label, onEdit }: { api: Api; row: FaceRowDto; text: string; size: number; testId?: string; label: string; onEdit(text: string): void }): React.JSX.Element {
  const fam = useFontFamily(api, row);
  // Sửa mẫu chữ tại chỗ: chỉ giữ trong phiên (theo vai), chỉ chữ thuần, Enter hoặc Esc thoát.
  return <div className="fa-prev-text" data-testid={testId} contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false} aria-label={label}
    onBlur={e => onEdit(e.currentTarget.textContent ?? '')} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); } }} style={{ fontFamily: fam ? `"${fam}", var(--font-ui)` : undefined, fontWeight: row.weightClass ?? undefined, fontStyle: row.isItalic ? 'italic' : undefined, fontSize: size, lineHeight: size >= 28 ? 1.15 : 1.5 }}>{text}</div>;
}

/** Lý do của riêng một ô gợi ý: mức hợp vai + tối đa 2 lý do; đủ danh sách ở tooltip. Mã chưa có câu thì bỏ qua. */
function SlotWhy({ s }: { s: ComboSlotSuggestionDto }): React.JSX.Element | null {
  const fit = s.locked ? t('cs.fit.locked') : s.fit === 'unknown' ? '' : t(`cs.fit.${s.fit}` as 'cs.fit.good');
  const found = matchTexts(s.reasons), warns = warnTexts(s.reasons);
  const why = found.length ? found : s.reasons.length ? [t('why.neutral')] : [];
  const all = [fit, ...why].filter(Boolean);
  if (!all.length) return null;
  return <Tooltip label={all.join(' · ')}><p className="fa-zone-why" data-testid="zone-why" data-fit={s.locked ? 'locked' : s.fit} tabIndex={0}>{[fit, ...why.slice(0, 2)].filter(Boolean).join(' · ')}<NoteMark inline kind="warn" testId="zone-warn" text={warns.join(' · ')} /></p></Tooltip>;
}

/**
 * Xem trước MỌI vai của Combo (Heading, Body, Caption… đúng bộ vai đang có), mỗi vai bằng font của nó.
 * Vai chưa có font hiện ô trống. Bấm một vai = chọn vai đó (cột giữa chuyển sang gợi ý cho vai đó).
 */
export function RolePreview({ api, combo, roles, role, selected, trial, draft, headline, body, onSelect, list, edits, setEdits }: {
  api: Api; combo: ComboDto | undefined; roles: readonly ComboRoleDto[]; role: ComboRoleDto; /** Có đang chọn một vai (không phải Combo). */ selected: boolean;
  /** Font đang thử cho vai đang chọn (thay font hiện tại). */ list: Omit<React.ComponentProps<typeof RoleList>, 'api' | 'combo' | 'roles' | 'role' | 'selected' | 'onSelect' | 'renderBody' | 'emptyRoles' | 'drafted' | 'trying'>; trial: FaceRowDto | null; /** Nháp Smart Suggest đang xem: thay font trên trang, chưa lưu. */ draft?: ReadonlyArray<ComboSlotSuggestionDto>; headline: string; body: string; onSelect(r: ComboRoleDto): void; /** Chữ mẫu đã sửa theo vai (giữ ở Desk để Compare cùng hiện). */ edits: Readonly<Record<string, string>>; setEdits: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}): React.JSX.Element {
  // Nháp có thể có vai combo chưa có: hiện thêm trên trang.
  const extra = (draft ?? []).map(d => d.role.name).filter(n => !roles.some(r => (presetKey(r) ?? r).toLowerCase() === (presetKey(n) ?? n).toLowerCase()));
  const shown = [...roles, ...extra];
  const firstHeading = shown.find(isHeadingLike);
  const firstBody = shown.find(r => !isHeadingLike(r));
  const slotOf = (r: ComboRoleDto) => draft?.find(d => (presetKey(d.role.name) ?? d.role.name).toLowerCase() === (presetKey(r) ?? r).toLowerCase());
  const draftedOf = (r: ComboRoleDto): FaceRowDto | undefined => slotOf(r)?.row;
  const rowOf = (r: ComboRoleDto): FaceRowDto | null => {
    const drafted = draftedOf(r);
    const slot = combo?.slots.find(s => s.role === r);
    return drafted || (r === role && trial) || (slot && !slot.missing ? slot.row : null);
  };
  const part = (r: ComboRoleDto) => {
    const row = rowOf(r);
    const heading = isHeadingLike(r);
    const text = r === firstHeading || (heading && presetKey(r) !== 'quote') ? headline : presetKey(r) === 'numerals' ? '0123456789  1,234.56  €$₫%' : presetKey(r) === 'caption' || presetKey(r) === 'label' ? body.slice(0, 90) : body;
    const suggested = slotOf(r);
    const content = row
      ? <Slot api={api} row={row} text={edits[r] ?? text} label={t('desk.prev.edit', { role: roleLabel(r) })} onEdit={v => setEdits(m => (v === text || !v.trim() ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== r)) : { ...m, [r]: v }))} size={sizeOf(r)} testId={r === firstHeading ? 'desk-heading' : r === firstBody ? 'desk-body' : undefined} />
      : <button type="button" className="fa-prev-empty" onClick={() => onSelect(r)}>{'＋ '}{t('desk.prev.empty')}</button>;
    return <>{content}{suggested && <SlotWhy s={suggested} />}{row && <ZoneMeta api={api} row={row} />}</>;
  };
  if (!combo) return <div className="fa-prev" data-testid="desk-preview" />;
  return (
    <div className="fa-prev" data-testid="desk-preview">
      <RoleList {...list} api={api} combo={combo} roles={shown} role={role} selected={selected} onSelect={onSelect} renderBody={part} drafted={draftedOf} trying={r => { const placed = combo.slots.find(s => s.role === r); return r === role && trial && !draftedOf(r) && !(placed && placed.key.hashHex === trial.hashHex && placed.key.faceIndex === trial.faceIndex) ? trial : undefined; }} emptyRoles={new Set(shown.filter(r => !rowOf(r)))} />
    </div>
  );
}
