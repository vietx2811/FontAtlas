import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { FexAdapter, FexFound, FexReport } from '../../api/fex';
import { formatNumber, t, tn } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { FexImportDialog } from './FexImportDialog';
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
  const count = (id: 'sets' | 'tags', n: number) => `${formatNumber(n)} ${tn(`fex.noun.${id}`, { n })}`;
  const tile = (icon: 'list' | 'tag', n: string, label: string) => <li><span className="fa-fex-tile"><Icon name={icon} size={14} /><b>{n}</b><span>{label}</span></span></li>;
  return (
    <>
      <h1>{t('fex.found.title')}</h1>
      {done
        ? <p className="fa-fex-result" data-testid="onb-fex-done"><Icon name="check" size={16} />{t('fex.done.created', { sets: count('sets', done.sets.length), tags: count('tags', done.tags.length) })}</p>
        : <ul className="fa-fex-stats fa-fex-found" data-testid="onb-fex">
            {tile('list', `~${formatNumber(found.sets)}`, tn('fex.noun.sets', { n: found.sets }))}
            {tile('tag', formatNumber(found.tags), tn('fex.noun.tags', { n: found.tags }))}
          </ul>}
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
