import { useState } from 'react';
import type { FexAdapter, FexReport, FexUndone } from '../../api/fex';
import { t, type I18nKey } from '../../i18n';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import './fex.css';

type Stat = { id: string; icon: React.ComponentProps<typeof Icon>['name']; n: number; names?: string[]; /** Có giá trị > 0 thì hiện dấu "!" xám với câu này. */ note?: I18nKey };
type Step =
  | { at: 'pick'; error?: string }
  | { at: 'preview'; path: string; report: FexReport; error?: string }
  | { at: 'done'; report: FexReport; error?: string }
  | { at: 'undone'; undone: FexUndone };

const message = (e: unknown) => {
  const { code, message: msg } = (e ?? {}) as { code?: string; message?: string };
  return code === 'not_fex_db' ? t('fex.notFex') : t('fex.error', { msg: msg ?? String(e) });
};
/** Tệp này đã nhập trước đó và lần này không có gì mới. */
const alreadyDone = (r: FexReport) => !r.sets.length && r.alreadyImported.length > 0;

/** Số + biểu tượng, tên đầy đủ ở tooltip; bấm vào số mới liệt kê chi tiết. */
function Stats({ items }: { items: Stat[] }): React.JSX.Element {
  const [open, setOpen] = useState<string | null>(null);
  const shown = items.find(s => s.id === open);
  return (
    <>
      <ul className="fa-fex-stats">
        {items.map(s => (
          <li key={s.id} className="fa-note-host">
            <Tooltip label={t(`fex.stat.${s.id}` as I18nKey)}>
              <button type="button" data-testid={`fex-stat-${s.id}`} aria-label={`${t(`fex.stat.${s.id}` as I18nKey)}: ${s.n}`}
                aria-expanded={s.names?.length ? open === s.id : undefined} onClick={() => { if (s.names?.length) setOpen(open === s.id ? null : s.id); }}>
                <Icon name={s.icon} size={14} /><b>{s.n}</b><span>{t(`fex.stat.${s.id}.short` as I18nKey)}</span>
              </button>
            </Tooltip>
            {s.note && s.n > 0 && <NoteMark kind="info" text={t(s.note)} />}
          </li>
        ))}
      </ul>
      {shown?.names && <ul className="fa-fex-detail" data-testid="fex-detail">{shown.names.map((name, i) => <li key={i}>{name}</li>)}</ul>}
    </>
  );
}

const reportStats = (r: FexReport): Stat[] => [
  { id: 'sets', icon: 'list', n: r.sets.length, names: r.sets },
  ...(r.alreadyImported.length ? [{ id: 'already', icon: 'clock' as const, n: r.alreadyImported.length, names: r.alreadyImported }] : []),
  { id: 'tags', icon: 'tag', n: r.tags.length, names: r.tags },
  { id: 'matched', icon: 'check', n: r.matched },
  { id: 'unmatched', icon: 'search', n: r.unmatched.length, names: r.unmatched, note: 'fex.note.unmatched' },
  { id: 'smart', icon: 'spark', n: r.skippedSmart.length, names: r.skippedSmart, note: 'fex.note.smart' },
  { id: 'empty', icon: 'minus', n: r.skippedEmpty.length, names: r.skippedEmpty },
];

export function FexImportDialog({ fex, onClose, onChanged }: { fex: FexAdapter; onClose(): void; /** Sau khi nhập hoặc hoàn tác: danh sách Set/tag đã đổi. */ onChanged(): void }): React.JSX.Element {
  const [step, setStep] = useState<Step>({ at: 'pick' });
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<Step | null>, fail: (error: string) => Step) => {
    setBusy(true);
    try { const next = await work(); if (next) setStep(next); }
    catch (e) { setStep(fail(message(e))); }
    finally { setBusy(false); }
  };
  const pick = () => run(async () => {
    const path = await fex.pickFile();
    return path ? { at: 'preview', path, report: await fex.preview(path) } : null;
  }, error => ({ at: 'pick', error }));
  const doImport = (path: string, preview: FexReport) => run(async () => {
    const report = await fex.import(path);
    onChanged();
    return { at: 'done', report };
  }, error => ({ at: 'preview', path, report: preview, error }));
  const undo = (report: FexReport, token: string) => run(async () => {
    const undone = await fex.undo(token);
    onChanged();
    return { at: 'undone', undone };
  }, error => ({ at: 'done', report, error }));
  const error = 'error' in step ? step.error : undefined;
  return (
    <Modal title={t('fex.title')} onClose={() => { if (!busy) onClose(); }} className="fa-fex">
      {step.at === 'pick' && <p>{t('fex.pick.hint')}</p>}
      {step.at === 'preview' && <><p data-testid="fex-preview">{t(alreadyDone(step.report) ? 'fex.already' : 'fex.preview.hint')}</p><Stats key="preview" items={reportStats(step.report)} /></>}
      {step.at === 'done' && <><p data-testid="fex-done">{t('fex.done')}</p><Stats key="done" items={reportStats(step.report)} /></>}
      {step.at === 'undone' && (
        <>
          <p data-testid="fex-undone">{t('fex.undone')}</p>
          <Stats key="undone" items={[
            { id: 'removed', icon: 'list', n: step.undone.removed.length, names: step.undone.removed },
            { id: 'edited', icon: 'edit', n: step.undone.edited.length, names: step.undone.edited, note: 'fex.note.edited' },
          ]} />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="fa-modal-actions">
        {busy && <span className="fa-fex-busy" role="status">{t('fex.busy')}</span>}
        {(step.at === 'pick' || step.at === 'preview') && <button type="button" disabled={busy} onClick={onClose}>{t('combo.cancel')}</button>}
        {step.at === 'pick' && <button type="button" className="primary" data-testid="fex-pick" disabled={busy} onClick={() => void pick()}>{t('fex.pick')}</button>}
        {step.at === 'preview' && (
          <>
            <button type="button" data-testid="fex-pick" disabled={busy} onClick={() => void pick()}>{t('fex.pickOther')}</button>
            <button type="button" className="primary" data-testid="fex-import" disabled={busy || alreadyDone(step.report) || (!step.report.sets.length && !step.report.tags.length)} onClick={() => void doImport(step.path, step.report)}>{t('fex.import')}</button>
          </>
        )}
        {step.at === 'done' && step.report.undo && <button type="button" data-testid="fex-undo" disabled={busy} onClick={() => void undo(step.report, step.report.undo!)}>{t('fex.undo')}</button>}
        {(step.at === 'done' || step.at === 'undone') && <button type="button" className="primary" disabled={busy} onClick={onClose}>{t('fex.close')}</button>}
      </div>
    </Modal>
  );
}
