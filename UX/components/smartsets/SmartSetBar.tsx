// Nội dung trang Smart Set (mock Smart Sets, màn 1): hàng chip luật + ghi chú + nút Sửa điều kiện / Bật N font.
import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { CollectionDto } from '../../bindings';
import { formatNumber, t } from '../../i18n';
import { fieldLabel, opLabel } from '../../features/smart-sets/fields';
import { fromDto, type UiGroup, type UiRow } from '../../features/smart-sets/rules';
import { valueLabel } from '../../features/smart-sets/useOptions';
import { useScanStore } from '../../store/scan';
import { openSmartSetEditor } from '../../store/smartEditor';
import { useUiStore } from '../../store/ui';
import { useActivationFlow } from '../activation/useActivationFlow';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import { CONFIRM_ACTIVATE_FROM } from '../sidebar/sidebarMenu';
import './smartBar.css';

/** Danh sách + tia sáng: Smart Set. (Icon dòng sidebar do 06 thêm vào bộ icon chung.) */
const SmartIcon = (): React.JSX.Element => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h9M4 12h6M4 17h9M17.5 4.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" /></svg>
);
const isGroup = (x: UiRow | UiGroup): x is UiGroup => 'items' in x;

function RowChip({ row }: { row: UiRow }): React.JSX.Element {
  const showOp = row.op !== 'is';
  return (
    <span className="fa-smb-chip" data-field={row.field}>
      <span className="k">{fieldLabel(row.field)}</span>
      {showOp && <span className="o">{opLabel(row.field, row.op)}</span>}
      <span className="v">{row.values.map(v => valueLabel(row.field, v)).join(', ')}</span>
    </span>
  );
}

/** Các chip luật nối bằng "và"/"hoặc"; nhóm con là một hàng riêng "một trong: …". */
export function RuleChips({ group }: { group: UiGroup }): React.JSX.Element {
  const join = t(group.match === 'all' ? 'smart.join.all' : 'smart.join.any');
  return (
    <div className="fa-smb-rules" data-testid="smart-rules">
      {group.items.map((it, i) => (
        <span key={i} className="fa-smb-item">
          {isGroup(it)
            ? <span className="fa-smb-group"><span className="o">{t('smart.oneof')}</span>{it.items.filter((x): x is UiRow => !isGroup(x)).map((r, j) => <span key={j} className="fa-smb-item">{j > 0 && <span className="j">{t(it.match === 'all' ? 'smart.join.all' : 'smart.join.any')}</span>}<RowChip row={r} /></span>)}</span>
            : <RowChip row={it} />}
          {i < group.items.length - 1 && <span className="j">{join}</span>}
        </span>
      ))}
    </div>
  );
}

export function SmartSetBar({ api }: { api: Api }): React.JSX.Element | null {
  const view = useUiStore(s => s.view);
  const libraryRev = useUiStore(s => s.libraryRev);
  const scanVersion = useScanStore(s => s.version);
  const id = view.startsWith('col:') ? Number(view.slice(4)) : null;
  const [col, setCol] = useState<CollectionDto | null>(null);
  const [rules, setRules] = useState<UiGroup | null>(null);
  const [confirm, setConfirm] = useState(false);
  const activation = useActivationFlow(api);
  useEffect(() => {
    if (id == null) { setCol(null); setRules(null); return; }
    let alive = true;
    api.listCollections().then(async cs => {
      const c = cs.find(x => x.id === id) ?? null;
      const r = c?.smart ? await api.smartSetRules(id) : null;
      if (alive) { setCol(c?.smart ? c : null); setRules(r ? fromDto(r) : null); }
    }, () => { if (alive) { setCol(null); setRules(null); } });
    return () => { alive = false; };
  }, [api, id, libraryRev, scanVersion]);
  if (!col) return null;
  const more = col.newMatches ?? 0;
  const run = () => void activation.activateCollection(col.id);
  const activate = () => (col.itemCount > CONFIRM_ACTIVATE_FROM ? setConfirm(true) : run());
  return (
    <section className="fa-smb" aria-label={col.name} data-testid="smart-bar">
      <div className="fa-smb-top">
        <span className="fa-smb-title"><SmartIcon /><span>{t('smart.kind')}</span></span>
        <div className="fa-smb-actions">
          <button type="button" className="fa-smb-btn" data-testid="smart-edit" onClick={() => openSmartSetEditor({ id: col.id, name: col.name })}><Icon name="sliders" size={14} />{t('smart.page.edit')}</button>
          <button type="button" className="fa-smb-btn primary" data-testid="smart-activate" disabled={col.itemCount === 0} title={more > 0 ? t('smart.page.activateMore.tip', { n: formatNumber(more) }) : undefined} onClick={activate}>
            <Icon name="play" size={13} />{more > 0 ? t('smart.page.activateMore', { n: formatNumber(more) }) : t('smart.page.activate', { n: formatNumber(col.itemCount) })}
          </button>
        </div>
      </div>
      {rules && <RuleChips group={rules} />}
      <p className="fa-smb-note">{col.itemCount === 0 ? t('smart.page.empty') : t('smart.live.note')}</p>
      {confirm && (
        <Modal title={t('act.all.title', { n: col.itemCount })} onClose={() => setConfirm(false)}>
          <p>{t('act.all.body')}</p>
          <div className="fa-modal-actions">
            <button type="button" onClick={() => setConfirm(false)}>{t('act.all.cancel')}</button>
            <button type="button" className="primary" onClick={() => { setConfirm(false); run(); }}>{t('act.all.ok')}</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
