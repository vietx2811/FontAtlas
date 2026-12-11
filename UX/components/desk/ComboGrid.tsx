import { useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { ComboDto, ComboSuggestionDto } from '../../bindings';
import { t, formatNumber } from '../../i18n';
import { faceLabel } from '../../store/nameClash';
import { Icon } from '../sidebar/icons';
import { FaceTitle } from '../ui/FaceTitle';
import { Tooltip } from '../ui/Tooltip';
import { draftRoles } from './smartDraft';
import { isHeadingLike } from './deskRoles';
import { basisChips, reasonChips } from './reasonChips';
import { tooThin } from './pickerSources';

const COUNT = 9;
const kOf = (k: { hashHex: string; faceIndex: number }) => `${k.hashHex}:${k.faceIndex}`;
const pct = (n: number): number => Math.round(n <= 1 ? n * 100 : n);

/** Gợi ý cả bộ (Auto Combo) cho khay: lưới thẻ 3 cột; mỗi thẻ cho thấy chữ mẫu bằng chính font, tên font từng vai, lý do icon + số. */
export function ComboGrid({ api, combo, caseVi, pinned, style, nonce, onUse, extra }: {
  /** Cơ sở ghép (ngôn ngữ, trục tương phản) gửi kèm. */ extra?: object;
  api: Api; combo: ComboDto; caseVi: boolean; pinned: readonly string[]; style: string | null; nonce: number; onUse(s: ComboSuggestionDto): void;
}): React.JSX.Element {
  const [state, setState] = useState<{ list: ComboSuggestionDto[]; loading: boolean; error: string | null }>({ list: [], loading: true, error: null });
  const run = useRef(0); const seed = useRef(0);
  useEffect(() => {
    const mine = ++run.current;
    setState(s => ({ ...s, loading: true, error: null }));
    const roles = draftRoles(combo);
    const seen = new Set<string>();
    const locked = combo.slots.flatMap(s => {
      const role = roles.find(r => r.name.toLowerCase() === s.role.toLowerCase());
      if (s.missing || !role || !pinned.some(p => p.toLowerCase() === s.role.toLowerCase()) || seen.has(kOf(s.key))) return [];
      seen.add(kOf(s.key)); return [{ role, face: s.key }];
    });
    api.suggestCombos({ styles: style ? [style] : [], roles, locked, scope: 'library', caseId: null, projectVi: caseVi, k: COUNT + 3, seed: ++seed.current, template: null, ...extra } as never)
      .then(all => {
        if (run.current !== mine) return;
        const sturdy = all.filter(x => x.slots.every(sl => isHeadingLike(sl.role.name) || sl.locked || !tooThin(sl.row)));
        setState({ list: (sturdy.length ? sturdy : all).slice(0, COUNT), loading: false, error: null });
      })
      .catch(e => { if (run.current === mine) setState({ list: [], loading: false, error: e instanceof Error ? e.message : String(e) }); });
  }, [api, combo.id, combo.slots.length, caseVi, style, nonce, pinned.join('|'), JSON.stringify(extra ?? {})]); // eslint-disable-line react-hooks/exhaustive-deps
  const { list, loading, error } = state;
  return (
    <div className="fa-combogrid" data-testid="combo-grid" aria-busy={loading || undefined}>
      {error && <p role="alert" className="fa-desk-err">{t('cs.fail', { msg: error })}</p>}
      {!loading && !error && list.length === 0 && <p className="fa-desk-hint" data-testid="combo-grid-empty">{t('cs.empty')}</p>}
      <ul className="fa-combogrid-list" aria-label={t('tray.combo')}>
        {list.map((s, i) => {
          const measured = basisChips(s.slots.flatMap(x => x.basis?.reasons ?? []));
          const have = new Set(measured.map(c => c.icon + c.text.split(' ')[0]));
          const chips = [...measured, ...reasonChips([...s.reasons, ...s.warnings], { viMissing: measured.some(c => c.code === 'vi_coverage') ? undefined : s.viMissing, max: 5 }).filter(c => !have.has(c.icon + c.text.split(' ')[0]))].slice(0, 5);
          const head = s.slots.find(x => isHeadingLike(x.role.name)) ?? s.slots[0];
          const body = s.slots.find(x => x !== head) ?? head;
          return (
            <li key={`${i}:${s.seed}`} data-testid="combo-card" className="fa-combo-card">
              <button type="button" className="fa-combo-use" data-testid="combo-use" aria-label={t('cs.save')} onClick={() => onUse(s)}>
                <FaceTitle api={api} face={head.row} className="fa-combo-h">{t('desk.pageHeading')}</FaceTitle>
                <FaceTitle api={api} face={body.row} className="fa-combo-b">{t('desk.pageBody')}</FaceTitle>
              </button>
              <p className="fa-combo-names" data-testid="combo-names"><span><small>{head.role.name}</small> {faceLabel(head.row)}</span><span><small>{body.role.name}</small> {faceLabel(body.row)}</span></p>
              <p className="fa-combo-why" data-testid="combo-why">
                {chips.map(c => <Tooltip key={c.code} label={c.tip}><span className="fa-rc" data-bad={c.bad || undefined} tabIndex={0}><Icon name={c.icon} size={12} />{c.text}</span></Tooltip>)}
                <Tooltip label={t('rc.score')}><span className="fa-rc fa-rc-score" tabIndex={0}>{formatNumber(pct(s.score))}</span></Tooltip>
              </p>
            </li>);
        })}
      </ul>
    </div>
  );
}
