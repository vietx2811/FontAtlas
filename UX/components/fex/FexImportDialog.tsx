import { useEffect, useRef, useState } from 'react';
import type { FexAdapter, FexReport, FexUndone } from '../../api/fex';
import { formatNumber, t, tn, type I18nKey } from '../../i18n';
import { Modal } from '../Modal';
import { Icon } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import './fex.css';

type StatId = 'sets' | 'tags' | 'matched' | 'unmatched' | 'smart' | 'empty' | 'already' | 'edited';
type Stat = { id: StatId; icon: React.ComponentProps<typeof Icon>['name']; names?: string[]; n: number; /** Câu giải thích cạnh dấu "!" xám. */ note?: I18nKey };
type Step =
  | { at: 'pick'; error?: string }
  | { at: 'preview'; path: string; report: FexReport; error?: string }
  | { at: 'done'; report: FexReport; error?: string }
  | { at: 'undone'; undone: FexUndone };

const noun = (id: StatId, n: number) => tn(`fex.noun.${id}` as I18nKey, { n });
const count = (id: 'sets' | 'tags', n: number) => `${formatNumber(n)} ${noun(id, n)}`;

const message = (e: unknown) => {
  const { code, message: msg } = (e ?? {}) as { code?: string; message?: string };
  return code === 'not_fex_db' ? t('fex.notFex') : t('fex.error', { msg: msg ?? String(e) });
};
/** Tệp này đã nhập trước đó và lần này không có gì mới. */
const alreadyDone = (r: FexReport) => !r.sets.length && r.alreadyImported.length > 0;

/** `main`: việc sẽ xảy ra (ô số to). `side`: phần bỏ qua, một hàng chữ xám. Bấm vào số mới liệt kê tên. */
export function Stats({ main = [], side }: { main?: Stat[]; side: Stat[] }): React.JSX.Element {
  const [open, setOpen] = useState<StatId | null>(null);
  const shown = [...main, ...side].find(s => s.id === open);
  const skipped = side.filter(s => s.n > 0);
  const button = (s: Stat, children: React.ReactNode) => (
    <button type="button" data-testid={`fex-stat-${s.id}`} aria-expanded={s.names?.length ? open === s.id : undefined}
      onClick={() => { if (s.names?.length) setOpen(open === s.id ? null : s.id); }}>{children}</button>
  );
  return (
    <>
      {main.length > 0 && (
        <ul className="fa-fex-stats">
          {main.map(s => <li key={s.id}>{button(s, <><Icon name={s.icon} size={14} /><b>{formatNumber(s.n)}</b><span>{noun(s.id, s.n)}</span></>)}</li>)}
        </ul>
      )}
      {skipped.length > 0 && (
        <ul className="fa-fex-skipped" data-testid="fex-skipped">
          {skipped.map(s => (
            <li key={s.id}>
              {button(s, <><Icon name={s.icon} size={12} />{formatNumber(s.n)} {noun(s.id, s.n)}</>)}
              {s.note && <NoteMark kind="info" inline text={t(s.note)} />}
            </li>
          ))}
        </ul>
      )}
      {shown?.names && <Names title={`${noun(shown.id, shown.n)} · ${formatNumber(shown.n)}`} names={shown.names} testId="fex-detail" />}
    </>
  );
}

function Names({ title, names, testId }: { title: string; names: string[]; testId: string }): React.JSX.Element {
  return (
    <section className="fa-fex-detail" data-testid={testId}>
      <h3>{title}</h3>
      <ul>{names.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </section>
  );
}

const planned = (r: FexReport): Stat[] => [
  { id: 'sets', icon: 'list', n: r.sets.length, names: r.sets },
  { id: 'tags', icon: 'tag', n: r.tags.length, names: r.tags },
  { id: 'matched', icon: 'check', n: r.matchedFonts },
];
export const skippedOf = (r: FexReport): Stat[] => [
  { id: 'unmatched', icon: 'help', n: r.unmatched.length, names: r.unmatched, note: 'fex.note.unmatched' },
  { id: 'smart', icon: 'spark', n: r.skippedSmart.length, names: r.skippedSmart, note: 'fex.note.smart' },
  { id: 'empty', icon: 'minus', n: r.skippedEmpty.length, names: r.skippedEmpty, note: 'fex.note.empty' },
  { id: 'already', icon: 'clock', n: r.alreadyImported.length, names: r.alreadyImported, note: 'fex.note.already' },
];

export function FexImportDialog({ fex, path: initial, onClose, onChanged, onView }: { fex: FexAdapter; /** Tệp đã biết (onboarding): vào thẳng bước xem trước. */ path?: string; onClose(): void; /** Sau khi nhập hoặc hoàn tác: danh sách Set/tag đã đổi. */ onChanged(report?: FexReport): void; /** "Xem Set": đóng hộp và chỉ ra các Set vừa tạo. */ onView?(sets: string[]): void }): React.JSX.Element {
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
  const opened = useRef(false);
  useEffect(() => {
    if (!initial || opened.current) return;
    opened.current = true;
    void run(async () => ({ at: 'preview', path: initial, report: await fex.preview(initial) }), error => ({ at: 'pick', error }));
  }, [initial]);
  const doImport = (path: string, preview: FexReport) => run(async () => {
    const report = await fex.import(path);
    onChanged(report);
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
      {step.at === 'preview' && <><p data-testid="fex-preview">{t(alreadyDone(step.report) ? 'fex.already' : 'fex.preview.hint')}</p><Stats key="preview" main={alreadyDone(step.report) ? [] : planned(step.report)} side={skippedOf(step.report)} /></>}
      {step.at === 'done' && (
        <>
          <p className="fa-fex-result" data-testid="fex-done"><Icon name="check" size={16} />{t('fex.done.created', { sets: count('sets', step.report.sets.length), tags: count('tags', step.report.tags.length) })}</p>
          {step.report.sets.length > 0 && <Names title={`${noun('sets', step.report.sets.length)} · ${formatNumber(step.report.sets.length)}`} names={step.report.sets} testId="fex-created" />}
          <Stats key="done" side={skippedOf(step.report)} />
        </>
      )}
      {step.at === 'undone' && (
        <>
          <p className="fa-fex-result" data-testid="fex-undone">{t('fex.undone', { sets: count('sets', step.undone.removed.length) })}</p>
          <Stats key="undone" side={[{ id: 'edited', icon: 'edit', n: step.undone.edited.length, names: step.undone.edited, note: 'fex.note.edited' }]} />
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
        {step.at === 'done' && onView && step.report.sets.length > 0 && <button type="button" data-testid="fex-view" disabled={busy} onClick={() => onView(step.report.sets)}>{t('fex.view')}</button>}
        {(step.at === 'done' || step.at === 'undone') && <button type="button" className="primary" disabled={busy} onClick={onClose}>{t('fex.close')}</button>}
      </div>
    </Modal>
  );
}
