import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { CollectionDto, FaceRowDto } from '../../bindings';
import { t, tn } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { faceLabel } from '../../store/nameClash';
import { useActivationFlow } from '../activation/useActivationFlow';
import { CONFIRM_ACTIVATE_FROM } from '../sidebar/sidebarMenu';
import { Icon } from '../sidebar/icons';
import { FaceTitle } from '../ui/FaceTitle';
import { Tooltip } from '../ui/Tooltip';
import { Menu } from '../ui/Menu';
import { NamePrompt } from '../ui/NamePrompt';
import { Modal } from '../Modal';
import './fontlists.css';

const SHOWN = 6;
type Row = { list: CollectionDto; faces: FaceRowDto[] };

/** Font Lists (view riêng ở Sidebar, SPEC pairing-v2 §7): mỗi danh sách một hàng — tên, vài font vẽ bằng chính nó, bật/tắt cả danh sách. */
export function FontListsPage({ api }: { api: Api }): React.JSX.Element {
  const rev = useUiStore(s => s.libraryRev);
  const activation = useActivationFlow(api);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ list: CollectionDto; el: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<{ list: CollectionDto; el: HTMLElement } | null>(null);
  const bump = () => useUiStore.getState().bumpLibrary(false);
  const fail = (e: unknown) => setErr((e as Error)?.message ?? String(e));
  const rename = (c: CollectionDto, name: string) => { if (name.trim() && name.trim() !== c.name) void api.renameCollection(c.id, name.trim()).then(bump, fail); };
  const [deleting, setDeleting] = useState<CollectionDto | null>(null);
  /** Xoá không hoàn tác được (backend chưa có xoá mềm): hỏi trước, tắt font của danh sách trước; tắt không xong thì không xoá. */
  const remove = async (c: CollectionDto) => {
    setDeleting(null);
    try {
      const rep = await api.activationDeactivateCollection(c.id);
      if (rep.failed > 0 || rep.needsConfirmation > 0) { setErr(t('fl.delBlocked', { name: c.name })); return; }
      await api.deleteCollection(c.id); bump();
    } catch (e) { fail(e); }
  };
  const [arm, setArm] = useState<number | null>(null); // danh sách lớn: bấm lần hai mới bật
  useEffect(() => {
    let alive = true;
    api.listCollections()
      .then(ls => Promise.all(ls.map(async list => ({ list, faces: (await api.queryFaces({ collectionId: list.id, limit: SHOWN })).items }))))
      .then(r => { if (alive) { setRows(r); setErr(null); } }, e => { if (alive) setErr(e?.message ?? String(e)); });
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
      {err && <p role="alert">{t('side.loadFail', { msg: err })}</p>}
      {rows?.length === 0 && <p data-testid="fl-empty">{t('fl.empty')}</p>}
      <ul>
        {rows?.map(({ list, faces }) => (
          <li key={list.id} data-testid="fl-row">
            <button type="button" className="fa-fl-name" data-testid="fl-open" onClick={() => useUiStore.getState().setView(`col:${list.id}`)}>{list.name}</button>
            <span className="fa-fl-fonts">{faces.map(f => <FaceTitle key={f.faceId} api={api} face={f}>{faceLabel(f)}</FaceTitle>)}{list.itemCount > faces.length && <span>+{list.itemCount - faces.length}</span>}</span>
            <small>{tn('fl.fonts', { n: list.itemCount })}</small>
            {arm === list.id
              ? <button type="button" className="fa-fl-confirm" data-testid="fl-confirm" autoFocus onClick={() => on(list)} onBlur={() => setArm(null)}>{t('act.all.title', { n: list.itemCount })}</button>
              : btn('fl-activate', t('fl.on', { name: list.name }), 'play', () => on(list), list.itemCount === 0)}
            {btn('fl-deactivate', t('fl.off', { name: list.name }), 'pause', () => { void api.activationDeactivateCollection(list.id).then(() => useUiStore.getState().bumpLibrary(false), e => setErr(e?.message ?? String(e))); }, list.itemCount === 0)}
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
          <p>{t('smenu.delCol.body')} {t('fl.delOff')}</p>
          <div className="fa-modal-actions">
            <button type="button" autoFocus onClick={() => setDeleting(null)}>{t('combo.cancel')}</button>
            <button type="button" className="danger" data-testid="fl-delete-confirm" onClick={() => void remove(deleting)}>{t('smenu.delCol.ok')}</button>
          </div>
        </Modal>
      )}
      {renaming && <NamePrompt label={t('side.renameProject')} initial={renaming.list.name} submitLabel={t('combo.save')} cancelLabel={t('combo.cancel')} anchor={{ rect: renaming.el.getBoundingClientRect() }} onCancel={() => setRenaming(null)} onSubmit={n => { const c = renaming.list; setRenaming(null); rename(c, n); }} />}
    </div>
  );
}
