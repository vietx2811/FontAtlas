import { useState } from 'react';
import type { Api } from '../../api';
import { useFaceDragStore } from '../../store/faceDrag';
import type { ComboDto, ComboRoleDto, FaceRowDto } from '../../bindings';
import { t } from '../../i18n';
import { useFontFamily } from '../detail/useFontFamily';
import { Tooltip } from '../ui/Tooltip';
import { isHeadingLike, presetKey, roleLabel } from './deskRoles';
import { faceLabel } from '../../store/nameClash';

/** Cỡ chữ mẫu theo vai (px). Vai lạ dùng cỡ đoạn văn. */
const SIZE: Record<string, number> = { display: 40, heading: 30, subheading: 22, accent: 18, quote: 20, body: 16, caption: 12, label: 11, numerals: 18 };
const sizeOf = (r: ComboRoleDto): number => SIZE[presetKey(r) ?? ''] ?? 16;

function Slot({ api, row, text, size, testId, label, onEdit }: { api: Api; row: FaceRowDto; text: string; size: number; testId?: string; label: string; onEdit(text: string): void }): React.JSX.Element {
  const fam = useFontFamily(api, row);
  // Sửa mẫu chữ tại chỗ: chỉ giữ trong phiên (theo vai), chỉ chữ thuần, Enter hoặc Esc thoát.
  return <div className="fa-prev-text" data-testid={testId} contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false} aria-label={label}
    onBlur={e => onEdit(e.currentTarget.textContent ?? '')} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); } }} style={{ fontFamily: fam ? `"${fam}", var(--font-ui)` : undefined, fontWeight: row.weightClass ?? undefined, fontStyle: row.isItalic ? 'italic' : undefined, fontSize: size, lineHeight: size >= 28 ? 1.15 : 1.5 }}>{text}</div>;
}

/**
 * Xem trước MỌI vai của Combo (Heading, Body, Caption… đúng bộ vai đang có), mỗi vai bằng font của nó.
 * Vai chưa có font hiện ô trống. Bấm một vai = chọn vai đó (cột giữa chuyển sang gợi ý cho vai đó).
 */
export function RolePreview({ api, combo, roles, role, selected, trial, draft, headline, body, onSelect }: {
  api: Api; combo: ComboDto | undefined; roles: readonly ComboRoleDto[]; role: ComboRoleDto; /** Có đang chọn một vai (không phải Combo). */ selected: boolean;
  /** Font đang thử cho vai đang chọn (thay font hiện tại). */ trial: FaceRowDto | null; /** Nháp Smart Suggest đang xem: thay font trên trang, chưa lưu. */ draft?: ReadonlyArray<{ role: { name: string }; row: FaceRowDto }>; headline: string; body: string; onSelect(r: ComboRoleDto): void;
}): React.JSX.Element {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const drag = useFaceDragStore(d => d.drag);
  // Nháp có thể có vai combo chưa có: hiện thêm trên trang.
  const extra = (draft ?? []).map(d => d.role.name).filter(n => !roles.some(r => (presetKey(r) ?? r).toLowerCase() === (presetKey(n) ?? n).toLowerCase()));
  const shown = [...roles, ...extra];
  const firstHeading = shown.find(isHeadingLike);
  const firstBody = shown.find(r => !isHeadingLike(r));
  return (
    <div className="fa-prev" data-testid="desk-preview">
      {shown.map(r => {
        const slot = combo?.slots.find(s => s.role === r);
        const drafted = draft?.find(d => (presetKey(d.role.name) ?? d.role.name).toLowerCase() === (presetKey(r) ?? r).toLowerCase())?.row;
        const row = drafted || (r === role && trial) || (slot && !slot.missing ? slot.row : null);
        const heading = isHeadingLike(r);
        const text = r === firstHeading || (heading && presetKey(r) !== 'quote') ? headline : presetKey(r) === 'numerals' ? '0123456789  1,234.56  €$₫%' : presetKey(r) === 'caption' || presetKey(r) === 'label' ? body.slice(0, 90) : body;
        const on = selected && r === role;
        return (
          <section key={r} className="fa-prev-role" data-testid="desk-prev-role" data-role={r} data-selected={on ? 'true' : undefined} data-empty={row ? undefined : 'true'}
            data-drop-role={r} data-drop-name={roleLabel(r)} data-drop-armed={drag ? 'true' : undefined} data-drop-over={drag?.over?.kind === 'role' && drag.over.role === r ? (drag.over.valid ? 'ok' : 'no') : undefined}>
            <Tooltip label={row ? t('desk.prev.tip') : t('desk.prev.empty.tip')}>
              <button type="button" className="fa-prev-label" data-testid="desk-prev-pick" aria-pressed={on} onClick={() => onSelect(r)}>
                <span className="fa-prev-role-name">{roleLabel(r)}</span>
                <span className="fa-prev-font">{row ? faceLabel(row) : t('desk.prev.empty')}</span>
              </button>
            </Tooltip>
            {row
              ? <Slot api={api} row={row} text={edits[r] ?? text} label={t('desk.prev.edit', { role: roleLabel(r) })} onEdit={v => setEdits(m => (v === text || !v.trim() ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== r)) : { ...m, [r]: v }))} size={sizeOf(r)} testId={r === firstHeading ? 'desk-heading' : r === firstBody ? 'desk-body' : undefined} />
              : <button type="button" className="fa-prev-empty" onClick={() => onSelect(r)}>{'＋ '}{t('desk.prev.empty')}</button>}
          </section>
        );
      })}
    </div>
  );
}
