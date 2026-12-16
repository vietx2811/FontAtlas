import { useEffect, useMemo, useState } from 'react';
import type { Api } from '../../api';
import { defaultFex, type FexAdapter } from '../../api/fex';
import { FexImportDialog } from '../fex/FexImportDialog';
import type { CollectionDto, FaceRowDto } from '../../bindings';
import { t, tn } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { faceLabel } from '../../store/nameClash';
import { useActivationFlow } from '../activation/useActivationFlow';
import { CONFIRM_ACTIVATE_FROM } from '../sidebar/sidebarMenu';
import { Icon } from '../sidebar/icons';
import { FaceTitle } from '../ui/FaceTitle';
import { deleteFontList } from './deleteFontList';
import { Tooltip } from '../ui/Tooltip';
import { Menu } from '../ui/Menu';
import { NamePrompt } from '../ui/NamePrompt';
import { Modal } from '../Modal';
import './fontlists.css';

const SHOWN = 6;
type Row = { list: CollectionDto; faces: FaceRowDto[] };

/** Font Sets (view riêng ở Sidebar, SPEC pairing-v2 §7): mỗi danh sách một hàng — tên, vài font vẽ bằng chính nó, bật/tắt cả danh sách. */
export function FontListsPage({ api, fex: given }: { api: Api; fex?: FexAdapter | null }): React.JSX.Element {
  const fex = useMemo(() => (given === undefined ? defaultFex(api) : given), [api, given]);
  const [importing, setImporting] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]); // Set vừa nhập, sau khi bấm "Xem Set"
  const rev = useUiStore(s => s.libraryRev);
  const activation = useActivationFlow(api);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ list: CollectionDto; el: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<{ list: CollectionDto; el: HTMLElement } | null>(null);
  const bump = () => useUiStore.getState().bumpLibrary(false);
  const fail = (e: unknown) => setErr(t('side.opFail', { msg: (e as Error)?.message ?? String(e) }));
  const rename = (c: CollectionDto, name: string) => { if (name.trim() && name.trim() !== c.name) void api.renameCollection(c.id, name.trim()).then(bump, fail); };
  const [deleting, setDeleting] = useState<CollectionDto | null>(null);
  const remove = (c: CollectionDto) => { setDeleting(null); void deleteFontList(api, c, { deleted: bump, restored: bump, fail: setErr }); };
  const [arm, setArm] = useState<number | null>(null); // danh sách lớn: bấm lần hai mới bật
  useEffect(() => {
    let alive = true;
    api.listCollections()
      .then(ls => Promise.all(ls.map(async list => ({ list, faces: (await api.queryFaces({ collectionId: list.id, limit: SHOWN })).items }))))
      .then(r => { if (alive) { setRows(r); setErr(null); } }, e => { if (alive) setErr(t('side.loadFail', { msg: e?.message ?? String(e) })); });
    return () => { alive = false; };
  }, [api, rev]);
  const on = (c: CollectionDto) => {
    if (c.itemCount > CONFIRM_ACTIVATE_FROM && arm !== c.id) { setArm(c.id); return; }
    setArm(null); void activation.activateCollection(c.id);
  };
  const btn = (id: string, label: string, icon: 'play' | 'pause', run: () => void, off: boolean) => (
    <Tooltip label={label}><button type="button" data-testid={id} aria-label={label} aria-disabled={off || undefined} onClick={() => { if (!off) run(); }}><Icon name={icon} size={14} /></button></Tooltip>
  );
  return (
    <div className="fa-fl" data-testid="fontlists-page">
      <h1>{t('side.projects')}</h1>
      <p>{t('side.projects.tip')}</p>
      {fex && <button type="button" className="fa-fl-import" data-testid="fl-fex" onClick={() => setImporting(true)}><Icon name="download" size={14} />{t('fex.entry')}</button>}
      {fex && importing && <FexImportDialog fex={fex} onClose={() => setImporting(false)} onChanged={bump} onView={names => { setImporting(false); setFresh(names); }} />}
      {err && <p role="alert">{err}</p>}
      {rows?.length === 0 && <p data-testid="fl-empty">{t('fl.empty')}</p>}
      <ul>
        {rows?.map(({ list, faces }) => (
          <li key={list.id} data-testid="fl-row" data-new={fresh.includes(list.name) || undefined} ref={list.name === fresh[0] ? el => el?.scrollIntoView?.({ block: 'nearest' }) : undefined}>
            <button type="button" className="fa-fl-name" data-testid="fl-open" onClick={() => useUiStore.getState().setView(`col:${list.id}`)}>{list.name}</button>
            <span className="fa-fl-fonts">{faces.map(f => <FaceTitle key={f.faceId} api={api} face={f}>{faceLabel(f)}</FaceTitle>)}{list.itemCount > faces.length && <span>+{list.itemCount - faces.length}</span>}</span>
            <small>{tn('fl.fonts', { n: list.itemCount })}</small>
            {arm === list.id
              ? <button type="button" className="fa-fl-confirm" data-testid="fl-confirm" autoFocus onClick={() => on(list)} onBlur={() => setArm(null)}>{t('act.all.title', { n: list.itemCount })}</button>
              : btn('fl-activate', t('fl.on', { name: list.name }), 'play', () => on(list), list.itemCount === 0)}
            {btn('fl-deactivate', t('fl.off', { name: list.name }), 'pause', () => { void api.activationDeactivateCollection(list.id).then(() => useUiStore.getState().bumpLibrary(false), fail); }, list.itemCount === 0)}
            <Tooltip label={t('side.options', { name: list.name })}><button type="button" data-testid="fl-more" aria-label={t('side.options', { name: list.name })} aria-haspopup="menu" onClick={e => setMenu({ list, el: e.currentTarget })}><Icon name="more" size={14} /></button></Tooltip>
          </li>
        ))}
      </ul>
      {menu && <Menu label={menu.list.name} anchor={{ rect: menu.el.getBoundingClientRect() }} returnFocus={menu.el} onClose={() => setMenu(null)} entries={[
        { id: 'rename', label: t('side.renameProject'), onSelect: () => setRenaming(menu) },
        { id: 'delete', label: t('smenu.deleteCollection'), danger: true, onSelect: () => setDeleting(menu.list) },
      ]} />}
      {deleting && (
        <Modal title={t('smenu.delCol.title', { name: deleting.name })} onClose={() => setDeleting(null)}>
          <p>{t('smenu.delCol.body')}</p>
          <div className="fa-modal-actions">
            <button type="button" autoFocus onClick={() => setDeleting(null)}>{t('combo.cancel')}</button>
            <button type="button" className="danger" data-testid="fl-delete-confirm" onClick={() => remove(deleting)}>{t('smenu.delCol.ok')}</button>
          </div>
        </Modal>
      )}
      {renaming && <NamePrompt label={t('side.renameProject')} initial={renaming.list.name} submitLabel={t('combo.save')} cancelLabel={t('combo.cancel')} anchor={{ rect: renaming.el.getBoundingClientRect() }} onCancel={() => setRenaming(null)} onSubmit={n => { const c = renaming.list; setRenaming(null); rename(c, n); }} />}
    </div>
  );
}
