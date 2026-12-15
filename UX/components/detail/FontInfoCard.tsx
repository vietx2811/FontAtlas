import { useState } from 'react';
import { Modal } from '../Modal';
import type { FaceDetailDto } from '../../api';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';
import type { MakerKindDto, MakerRefDto } from '../../bindings';
import { filterByMaker } from '../../features/goto/filterByMaker';
import { MAKER_LABEL } from '../filter/filterTypes';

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
  type Row = { id: string; label: string; value: string | null; cls?: string; makers?: { kind: MakerKindDto; refs: MakerRefDto[] } };
  const makerRow = (id: string, label: string, kind: MakerKindDto, refs: MakerRefDto[], plain: string | null): Row =>
    refs.length ? { id, label, value: refs.map(r => r.name).join(', '), makers: { kind, refs } } : { id, label, value: plain };
  const base: Row[] = [
    makerRow('designer', t('info.designer'), 'designer', detail.designers ?? [], clean(m.designer)),
  ];
  const more: Row[] = [
    { id: 'license', label: t('info.license'), value: paras(m.license), cls: 'long' }, makerRow('manufacturer', detail.foundry ? MAKER_LABEL.foundry : t('info.manufacturer'), 'foundry', detail.foundry ? [detail.foundry] : [], clean(m.manufacturer)),
    { id: 'version', label: t('info.version'), value: clean(m.version) }, { id: 'copyright', label: t('info.copyright'), value: paras(m.copyright), cls: 'soft long' }, { id: 'file', label: t('info.file'), value: clean(detail.file.path), cls: 'mono' },
  ];
  // Library: gọn một dòng (Đã có / Chưa có); mở rộng thì liệt kê từng vị trí bản chép. Thiếu `locations` = BE chưa có Library.
  // Mỗi hàng có id ổn định làm key (KHÔNG dùng nhãn: hai hàng cùng nhãn từng làm React giữ hàng cũ).
  const locs = detail.locations;
  if (locs) {
    base.push({ id: 'lib', label: t('lib.det.label'), value: locs.some(l => l.isLibrary) ? t('lib.det.in') : t('lib.det.none') });
    // Vị trí gốc đã có ở dòng "Tệp"; chỉ thêm bản Library (không lặp đường dẫn).
    for (const l of locs) if (l.isLibrary) more.push({ id: `libLoc:${l.path}`, label: t('lib.det.libraryLoc'), value: `${l.path}${l.missing ? ` · ${t('lib.det.missing')}` : ''}`, cls: 'mono-lib' });
  }
  const hasMore = more.some(r => r.value);
  const rows = [...base, ...(expanded ? more : [])].filter(r => r.value);
  return (
    <dl className="fa-meta-card">
      {rows.map(({ id, label, value: v, cls, makers }) => (
        <div key={id} data-row={id}>
          <dt>{label}</dt>
          {makers ? (
            <dd className="fa-meta-makers">
              {makers.refs.map(r => <Tooltip key={r.key} label={t('maker.show', { name: r.name })}><button type="button" className="fa-linkbtn" onClick={() => filterByMaker(makers.kind, r)}>{r.name}</button></Tooltip>)}
            </dd>
          ) : id === 'license' && isLong(v!) ? (
            <dd className="long clamp">
              <span className="fa-clamp3" data-testid="license-text">{v}</span>
              <button type="button" className="fa-linkbtn" data-testid="license-full" onClick={() => setLicOpen(true)}>{t('info.licenseFull')}</button>
            </dd>
          ) : <Tooltip label={v!} onlyIfTruncated><dd className={cls} onContextMenu={cls === 'mono' ? e => { e.preventDefault(); setMenu(true); } : undefined}>{v}</dd></Tooltip>}
          {id === 'file' && menu && (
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
