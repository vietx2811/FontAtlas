import { useState } from 'react';
import { Modal } from '../Modal';
import type { FaceDetailDto } from '../../api';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';

type Props = { detail: FaceDetailDto | null; expanded: boolean; onToggle(): void; onReveal(): void };
const clean = (v: string | null | undefined): string | null => (v && v.trim() ? v.trim() : null);
/** Giữ ngắt đoạn của văn bản dài (giấy phép): chuẩn hoá \r\n, dồn ≥3 dòng trống về 2. */
const isLong = (v: string): boolean => v.length > 180 || v.split('\n').length > 3;
const paras = (v: string | null | undefined): string | null => { const c = clean(v); return c ? c.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n') : null; };

export function FontInfoCard({ detail, expanded, onToggle, onReveal }: Props): React.JSX.Element | null {
  const [menu, setMenu] = useState(false);
  const [licOpen, setLicOpen] = useState(false);
  if (!detail) return null;
  const m = detail.metadata;
  const base: Array<[string, string | null, string?]> = [[t('info.designer'), clean(m.designer)]];
  const more: Array<[string, string | null, string?]> = [
    [t('info.license'), paras(m.license), 'long'], [t('info.manufacturer'), clean(m.manufacturer)], [t('info.version'), clean(m.version)], [t('info.copyright'), paras(m.copyright), 'soft long'], [t('info.file'), clean(detail.file.path), 'mono'],
  ];
  // Library: gọn một dòng (Đã có / Chưa có); mở rộng thì liệt kê từng vị trí (Library · đường dẫn). Thiếu `locations` = BE chưa có Library.
  const locs = detail.locations;
  if (locs) {
    base.push([t('lib.det.label'), locs.some(l => l.isLibrary) ? t('lib.det.in') : t('lib.det.none')]);
    // Vị trí gốc đã có ở dòng "Tệp"; chỉ thêm bản Library (không lặp đường dẫn).
    for (const l of locs) if (l.isLibrary) more.push([t('lib.det.libraryLoc'), `${l.path}${l.missing ? ` · ${t('lib.det.missing')}` : ''}`, 'mono-lib']);
  }
  const hasMore = more.some(([, v]) => v);
  const seen = new Set<string>();
  const rows = [...base, ...(expanded ? more : [])].filter(([k, v]) => { if (!v || seen.has(`${k}\u0000${v}`)) return false; seen.add(`${k}\u0000${v}`); return true; });
  return (
    <dl className="fa-meta-card">
      {rows.map(([k, v, cls]) => (
        <div key={`${k}\u0000${v}`}>
          <dt>{k}</dt>
          {k === t('info.license') && isLong(v!) ? (
            <dd className="long clamp">
              <span className="fa-clamp3" data-testid="license-text">{v}</span>
              <button type="button" className="fa-linkbtn" data-testid="license-full" onClick={() => setLicOpen(true)}>{t('info.licenseFull')}</button>
            </dd>
          ) : <Tooltip label={v!} onlyIfTruncated><dd className={cls} onContextMenu={cls === 'mono' ? e => { e.preventDefault(); setMenu(true); } : undefined}>{v}</dd></Tooltip>}
          {k === t('info.file') && menu && (
            <div role="menu" className="fa-ctx" onMouseLeave={() => setMenu(false)}>
              <button role="menuitem" type="button" onClick={() => { setMenu(false); onReveal(); }}>{t('info.reveal')}</button>
            </div>
          )}
        </div>
      ))}
      {hasMore && (
        <button type="button" className="meta-toggle" aria-expanded={expanded} onClick={onToggle}>
          {expanded ? t('info.collapse') : t('info.expandHint')}<span className="chev" aria-hidden />
        </button>
      )}
      {licOpen && (
        <Modal title={t('info.license')} onClose={() => setLicOpen(false)} className="fa-license-modal">
          <div className="fa-license-body" data-testid="license-modal-body" tabIndex={0}>{paras(m.license)}</div>
          <div className="fa-modal-actions"><button type="button" onClick={() => setLicOpen(false)}>{t('info.licenseClose')}</button></div>
        </Modal>
      )}
    </dl>
  );
}
