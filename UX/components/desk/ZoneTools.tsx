import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { CaseFaceDto, ComboRoleDto, FaceKeyDto, FaceRowDto, FamilyStyleDto } from '../../bindings';
import { t } from '../../i18n';
import { faceLabel } from '../../store/nameClash';
import { useNoticeStore } from '../../store/notices';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { Icon } from '../sidebar/icons';
import { roleLabel } from './deskRoles';
import { ZoneMeta } from './ZoneMeta';

export const SIZE_MIN = 8, SIZE_MAX = 200;
const same = (a: FaceKeyDto, b: FaceKeyDto) => a.hashHex === b.hashHex && a.faceIndex === b.faceIndex;

type Props = {
  api: Api; role: ComboRoleDto; row: FaceRowDto; face: FaceKeyDto; size: number;
  /** Font đã thêm vào Pairing (chọn nhanh ngay tại khối). */ added: readonly CaseFaceDto[];
  onFont(face: FaceKeyDto, label: string): void; onSize(size: number): void;
};

/** Công cụ trên nhãn nổi của một khối chữ: đổi font tại chỗ, cỡ chữ, số đo. */
export function ZoneTools({ api, role, row, face, size, added, onFont, onSize }: Props): React.JSX.Element {
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; styles: FamilyStyleDto[] } | null>(null);
  const [info, setInfo] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const label = roleLabel(role);
  // Bảng số đo đóng bằng Esc hoặc bấm ra ngoài nhãn.
  useEffect(() => {
    if (!info) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setInfo(false); } };
    const out = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.fa-zone-pop, [data-testid=zone-info]')) setInfo(false); };
    window.addEventListener('keydown', key, true); window.addEventListener('pointerdown', out, true);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', out, true); };
  }, [info]);
  const commit = () => {
    if (draft === null) return;
    const n = Math.round(Number(draft));
    setDraft(null);
    if (draft.trim() && Number.isFinite(n)) { const next = Math.min(SIZE_MAX, Math.max(SIZE_MIN, n)); if (next !== size) onSize(next); }
  };
  const styleName = (s: FamilyStyleDto) => s.subfamily ?? String(s.weight ?? '');
  const others = added.filter(f => f.row && !f.missing && !same(f.key, face) && f.row.family !== row.family);
  const entries: MenuEntry[] = menu ? [
    { type: 'label', text: row.family },
    ...menu.styles.map(s => ({ id: `s-${s.face.hashHex}-${s.face.faceIndex}`, label: styleName(s), checked: same(s.face, face), onSelect: () => { if (!same(s.face, face)) onFont(s.face, `${row.family} ${styleName(s)}`); } })),
    ...(others.length ? [{ type: 'sep' as const }, { type: 'label' as const, text: t('zone.added') }] : []),
    ...others.map(f => ({ id: `a-${f.key.hashHex}-${f.key.faceIndex}`, label: faceLabel(f.row!), onSelect: () => onFont(f.key, faceLabel(f.row!)) })),
  ] : [];
  return (
    <>
      <Tooltip label={t('zone.font', { role: label })}>
        <button type="button" className="fa-zone-font" data-testid="zone-font" aria-label={t('zone.font', { role: label })} aria-haspopup="menu" aria-expanded={!!menu}
          onClick={e => {
            if (menu) { setMenu(null); return; }
            const rect = e.currentTarget.getBoundingClientRect();
            api.getFamilyStyles(row.family).then(styles => setMenu({ anchor: { rect }, styles }), err => useNoticeStore.getState().push({ kind: 'error', text: t('desk.opFail', { msg: err instanceof Error ? err.message : String(err) }) }));
          }}>▾</button>
      </Tooltip>
      <Tooltip label={t('zone.size', { role: label })}>
        <input className="fa-zone-size" data-testid="zone-size" type="number" min={SIZE_MIN} max={SIZE_MAX} aria-label={t('zone.size', { role: label })} value={draft ?? size}
          onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); } }} />
      </Tooltip>
      <Tooltip label={t('strip.title')}>
        <button type="button" className="fa-zone-info" data-testid="zone-info" aria-label={t('strip.title')} aria-expanded={info} onClick={() => setInfo(v => !v)}><Icon name="info" size={13} /></button>
      </Tooltip>
      {info && <div className="fa-zone-pop"><ZoneMeta api={api} row={row} /></div>}
      {menu && <Menu anchor={menu.anchor} label={t('zone.font', { role: label })} entries={entries} onClose={() => setMenu(null)} />}
    </>
  );
}
