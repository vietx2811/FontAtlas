import type { Api } from '../../api';
import type { FaceRow } from '../../features/library-grid/types';
import { t } from '../../i18n';
import { cardSample } from '../../i18n/sample';
import { beginFaceDrag } from '../../store/faceDrag';
import { faceLabel } from '../../store/nameClash';
import { useUiStore } from '../../store/ui';
import { ClashNote } from '../ui/ClashNote';
import { FaceTitle } from '../ui/FaceTitle';
import { NoteMark } from '../ui/noteMark';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { matchTexts, warnTexts, type PickItem, type PickSource } from './pickerSources';
import { techniqueOf } from './techniques';
import { TechniqueMark } from './TechniqueMark';

/** Tooltip lý do: kỹ thuật ghép (nếu có) rồi MỌI lý do, không cắt. */
const whyFull = (c: PickItem): string => {
  const tq = techniqueOf(c.reasons, c.styles?.[0]);
  const all = matchTexts(c.reasons ?? []);
  return [tq === 'other' ? '' : t(`tech.${tq}.tip`), ...(all.length ? all : [c.summary])].filter(Boolean).join(' · ');
};

/** Thẻ font trong khay: chọn = thử, kéo = thả lên vai, ghim, đặt vào vai. Giữ nguyên test-id và hành vi của hàng ứng viên cũ. */
export function FontCard({ api, item, selected, source, viOnly, inUse, pinned, roleName, ticked, onTick, onHover, onPick, onPlace, onPin, onAdd }: {
  api: Api; item: PickItem; selected: boolean; source: PickSource; viOnly: boolean; inUse: boolean; pinned: boolean; roleName: string; ticked: boolean; onTick(): void;
  onHover(): void; onPick(): void; onPlace(): void; onPin(): void; onAdd(): void;
}): React.JSX.Element {
  const sample = useUiStore(s => s.sample);
  const c = item; const unavailable = c.row.missing;
  const weakVi = !!c.viMissing && viOnly && c.fit === 'weak' && source === 'pair'; // nhãn Yếu có tooltip lý do thay cho dấu "!"
  const warns = warnTexts(c.reasons ?? []);
  return (
    <li role="option" aria-selected={selected} data-testid="desk-cand" data-trial={c.fromPeek ? 'peek' : undefined} data-card="font"
      onPointerEnter={onHover} onPointerDown={e => beginFaceDrag(e, c.row as unknown as FaceRow, { solo: true })} onClick={onPick} onDoubleClick={onPlace}>
      <Tooltip label={ticked ? t('tray.untick') : t('tray.tick')}>
        <button type="button" role="checkbox" aria-checked={ticked} className="fa-desk-cand-tick" data-testid="desk-cand-tick" aria-label={ticked ? t('tray.untick') : t('tray.tick')}
          onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onTick(); }} onDoubleClick={e => e.stopPropagation()}>{ticked && <Icon name="check" size={12} />}</button>
      </Tooltip>
      <Tooltip label={faceLabel(c.row)}><span className="fa-desk-cand-name">{faceLabel(c.row)}</span></Tooltip><ClashNote faceId={c.row.faceId} inline face={{ hashHex: c.row.hashHex, faceIndex: c.row.faceIndex }} />
      <NoteMark kind="warn" className="fa-desk-cand-warn" testId="cand-warn" text={warns.join(' · ')} />
      {inUse && <span className="fa-desk-cand-sum" data-testid="cand-inuse">{t('pick.inUse')}</span>}
      {unavailable && <NoteMark inline text={t('pick.unavailable')} />}
      {(c.viMissing || (c.row.supportsVi === false && c.row.viMissing > 0)) && !weakVi && <NoteMark inline kind="warn" testId="cand-vi-note" text={t('pick.viMissing.note')} />}
      {(c.styles?.length || c.fit || c.gate) && source === 'pair' && (
        <span className="fa-desk-cand-tags" data-testid="cand-tags">
          {c.fit && c.fit !== 'unknown' && (weakVi
            ? <Tooltip label={t('pick.fit.weakVi')}><span data-testid="cand-fit" data-fit={c.fit} data-why="vi" tabIndex={0}>{t('pick.fit.weak')}</span></Tooltip>
            : <span data-testid="cand-fit" data-fit={c.fit}>{t(`pick.fit.${c.fit}` as 'pick.fit.good')}</span>)}
          {c.gate && c.gate !== 'safe' && <span data-testid="cand-gate">{t(`pick.gate.${c.gate}` as 'pick.gate.controlled')}</span>}
        </span>)}
      <FaceTitle api={api} face={c.row} className="fa-desk-cand-prev" data-testid="cand-preview">{sample ? cardSample(sample) : faceLabel(c.row)}</FaceTitle>
      {source !== 'pin' && source !== 'recent' && <TechniqueMark reasons={c.reasons ?? []} style={c.styles?.[0]} testId="cand-style" hideOff />}
      {c.summary && <Tooltip label={whyFull(c)}><span className="fa-desk-cand-why" data-testid="cand-why" tabIndex={0}>{c.summary}</span></Tooltip>}
      {!!c.alts?.length && <Tooltip label={t('pick.sameFamily', { n: c.alts.length, list: c.alts.map(a => faceLabel(a.row)).join(', ') })}><span className="fa-desk-cand-more" data-testid="cand-more" tabIndex={0}><svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" /></svg>{c.alts.length}</span></Tooltip>}
      <Tooltip label={pinned ? t('pick.unpin') : t('pick.pin')} shortcut="P">
        <button type="button" className="fa-desk-cand-pin" data-testid="desk-cand-pin" aria-pressed={pinned} aria-label={pinned ? t('pick.unpin') : t('pick.pin')}
          onClick={e => { e.stopPropagation(); onPin(); }} onDoubleClick={e => e.stopPropagation()}>{pinned ? '★' : '☆'}</button>
      </Tooltip>
      {!inUse && !unavailable && (
        <Tooltip label={t('desk.candAdd', { role: roleName })} shortcut="+">
          <button type="button" className="fa-desk-cand-add" data-testid="desk-cand-add" aria-label={t('desk.candAdd', { role: roleName })}
            onClick={e => { e.stopPropagation(); onAdd(); }} onDoubleClick={e => e.stopPropagation()}>+</button>
        </Tooltip>
      )}
    </li>
  );
}
