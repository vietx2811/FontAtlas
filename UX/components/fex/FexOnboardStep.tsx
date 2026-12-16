import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { FexAdapter, FexFound, FexReport } from '../../api/fex';
import { formatNumber, t, tn } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { FexImportDialog, Stats, skippedOf } from './FexImportDialog';
import { Tooltip } from '../ui/Tooltip';
import './fex.css';

/** Font còn đang được đọc thì chưa cho nhập: nhập sớm sẽ "không tìm thấy" font, mà mỗi tệp chỉ nhập một lần. */
function useReading(api: Api): boolean {
  const [reading, setReading] = useState(false);
  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => api.scanStatus().then(s => {
      if (!alive) return;
      setReading(s.running);
      if (s.running) timer = setTimeout(check, 1500);
    }, () => undefined);
    void check();
    return () => { alive = false; clearTimeout(timer); };
  }, [api]);
  return reading;
}

export function FexOnboardStep({ api, fex, found, next }: { api: Api; fex: FexAdapter; found: FexFound; next(): void }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<FexReport | null>(null);
  const reading = useReading(api);
  const [kept, setKept] = useState<string[]>([]); // Set đã sửa tay nên hoàn tác giữ lại
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const undo = async (token: string) => {
    setBusy(true); setError(null);
    try { setKept((await fex.undo(token)).edited); setDone(null); }
    catch (e) { setError(t('fex.error', { msg: (e as Error).message ?? String(e) })); }
    finally { setBusy(false); }
  };
  const count = (id: 'sets' | 'tags', n: number) => `${formatNumber(n)} ${tn(`fex.noun.${id}`, { n })}`;
  const tile = (icon: 'list' | 'tag', n: number, label: string) => <span className="fa-fex-tile" tabIndex={icon === 'list' ? 0 : undefined}><Icon name={icon} size={14} /><b>{formatNumber(n)}</b><span>{label}</span></span>;
  return (
    <>
      <h1>{t('fex.found.title')}</h1>
      {done ? (
        <>
          <p className="fa-fex-result" data-testid="onb-fex-done"><Icon name="check" size={16} />{t('fex.done.created', { sets: count('sets', done.sets.length), tags: count('tags', done.tags.length) })}</p>
          <Stats key="done" side={skippedOf(done)} />
          {done.undo && <button type="button" className="fa-fex-link" disabled={busy} onClick={() => void undo(done.undo!)}>{t('fex.undo')}</button>}
        </>
      ) : (
        <>
          <p className="fa-fex-what">{t('fex.found.what')}</p>
          <ul className="fa-fex-stats fa-fex-found" data-testid="onb-fex">
            <li><Tooltip label={t('fex.found.estimate')}>{tile('list', found.sets, tn('fex.noun.sets', { n: found.sets }))}</Tooltip></li>
            <li>{tile('tag', found.tags, tn('fex.noun.tags', { n: found.tags }))}</li>
          </ul>
          {kept.length > 0 && <Stats key="kept" side={[{ id: 'edited', icon: 'edit', n: kept.length, names: kept, note: 'fex.note.edited' }]} />}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!done && reading && <p className="fa-onb-note" role="status">{t('fex.found.reading')}</p>}
      <div className="fa-modal-actions fa-onb-actions">
        {done
          ? <button type="button" className="primary" data-keynav="" onClick={next}>{t('onb.continue')}</button>
          : <><button type="button" onClick={next}>{t('onb.later')}</button><button type="button" className="primary" disabled={reading} onClick={() => setOpen(true)}>{t('fex.import')}</button></>}
      </div>
      {open && <FexImportDialog fex={fex} path={found.path} onClose={() => setOpen(false)} onChanged={report => setDone(report ?? null)} />}
    </>
  );
}
