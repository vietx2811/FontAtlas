import { useEffect, useState } from 'react';
import type { Api, FaceKeyDto } from '../../../api';
import type { FaceAnatomyDto, FaceTraitDto } from '../../../api/anatomyTypes';
import { t } from '../../../i18n';
import { ANATOMY_ORDER, AnatomyGlyph, anatomyTerm } from '../../filter/anatomyTraits';
import { NoteMark } from '../../ui/noteMark';
import { TermTip, termName } from '../../ui/terms';
import './anatomyTraits.css';

/** Đang đo lại thì hỏi lại sau mỗi khoảng này (cùng nhịp với bộ lọc Anatomy). */
const POLL_MS = 4000;

function Cell({ x }: { x: FaceTraitDto }): React.JSX.Element {
  const live = x.state === 'measured' && x.code !== null;
  const term = live ? anatomyTerm(x.traitId, x.code!) : x.traitId;
  const note = x.state === 'unreadable' ? t('anat.traits.unreadable') : x.state === 'not_applicable' ? t('anat.traits.na') : x.beta && live ? t('anat.beta.note') : '';
  return (
    <li className="fa-trait fa-note-host" data-testid={`trait-${x.traitId}`} data-state={x.state} data-code={x.code ?? undefined} data-beta={x.beta || undefined}>
      <TermTip term={term}>
        <span className="fa-trait-main" tabIndex={0}>
          <span className="fa-trait-glyph">{live ? <AnatomyGlyph trait={x.traitId} code={x.code!} size={26} /> : <i aria-hidden="true">{x.state === 'pending' ? '…' : '–'}</i>}</span>
          <span className="fa-trait-code" data-testid="trait-code">{live ? termName(term) : x.state === 'pending' ? t('anat.traits.pending') : t('anat.traits.none')}</span>
        </span>
      </TermTip>
      <span className="fa-trait-name">{termName(x.traitId)}</span>
      {note && <NoteMark kind="info" text={note} />}
    </li>
  );
}

/** Đặc điểm giải phẫu của face đang chọn: lưới cột glyph + thuật ngữ EN; chưa đo lại thì hiện trạng thái đang đo, không để trống. */
export function AnatomyTraits({ api, face }: { api: Api; face: FaceKeyDto }): React.JSX.Element | null {
  const [data, setData] = useState<FaceAnatomyDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const key = `${face.hashHex}:${face.faceIndex}`;
  useEffect(() => {
    let alive = true;
    api.faceAnatomy(face).then(d => { if (alive) { setData(d); setFailed(false); } }, () => { if (alive) { setData(null); setFailed(true); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, tick]);
  useEffect(() => {
    if (!data?.measuring) return;
    const timer = setTimeout(() => setTick(n => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [data]);
  if (failed || !data) return null;
  const by = new Map(data.traits.map(x => [x.traitId, x]));
  const items = ANATOMY_ORDER.map(id => by.get(id) ?? { traitId: id, code: null, state: 'pending' as const, beta: false });
  return (
    <section className="fa-traits" data-testid="anat-traits" aria-label={termName('anatomy')}>
      <h3 className="fa-traits-h">{t('anat.traits.title')}</h3>
      {data.measuring && <p className="fa-traits-wait" role="status" data-testid="traits-measuring"><span className="fa-traits-spin" aria-hidden="true" />{t('anat.traits.measuring')}</p>}
      <ul className="fa-traits-grid">{items.map(x => <Cell key={x.traitId} x={x} />)}</ul>
    </section>
  );
}
