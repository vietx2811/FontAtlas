import type { Api } from '../../api';
import type { FaceRowDto } from '../../bindings';
import { t, formatNumber } from '../../i18n';
import { faceLabel, useNameClashes } from '../../store/nameClash';
import { ClashNote } from '../ui/ClashNote';
import { Icon } from '../sidebar/icons';
import { LicenseMark } from '../ui/LicenseMark';
import { NoteMark } from '../ui/noteMark';
import { TermTip } from '../ui/terms';
import { Tooltip } from '../ui/Tooltip';
import { ViRing } from '../ui/ViRing';
import { DetailStrip, useStripFaces } from './DetailStrip';

const keyOf = (r: FaceRowDto) => ({ hashHex: r.hashHex, faceIndex: r.faceIndex });

/** Dải thông số một hàng dưới trang (SPEC §2): tên, đang thử/đang dùng, icon + số; ⓘ mở bảng số đo đầy đủ. */
export function SpecDock({ api, inUse, trial, open: full, onOpen, canPlace, onPlace, onCompare, compareReason }: {
  api: Api; inUse: FaceRowDto | null; trial: FaceRowDto | null; /** Bảng số đo đầy đủ (ⓘ / phím I). */ open: boolean; onOpen(open: boolean): void; canPlace: boolean; onPlace(): void; onCompare?(): void; compareReason?: string | null;
}): React.JSX.Element {
  useNameClashes();
  const row = trial ?? inUse;
  const trying = !!trial && !(inUse && inUse.hashHex === trial.hashHex && inUse.faceIndex === trial.faceIndex);
  // Một bộ nhớ đo dùng chung cho dải gọn và bảng đầy đủ: mỗi font chỉ đọc một lần.
  const faces = useStripFaces(api, inUse, trial && trying ? trial : null);
  const face = trying ? faces.b : faces.a;
  const axes = face?.variableAxes?.length ?? 0;
  return (
    <div className="fa-dock-wrap">
      <div className="fa-dock" data-testid="spec-dock">
        {row ? <>
          <span className="fa-dock-name" data-testid={trying ? 'desk-trying' : 'desk-using'} data-tone={trying ? 'try' : 'use'}>
            <small>{trying ? t('desk.trying') : t('desk.inUse')}</small> <b>{faceLabel(row)}</b><ClashNote faceId={row.faceId} inline face={keyOf(row)} />
          </span>
          {face?.vi && <ViRing missing={face.vi.missing} total={face.vi.total} supports={face.vi.supports} />}
          {face?.glyphs != null && <TermTip term="glyph"><span className="fa-dock-n"><Icon name="grid" size={13} />{formatNumber(face.glyphs)}</span></TermTip>}
          {axes > 0 && <TermTip term="variable_font"><span className="fa-dock-n"><Icon name="filter" size={13} />{formatNumber(axes)}</span></TermTip>}
          {face && <LicenseMark license={face.license} testId="dock-license" />}
          {face?.vi?.stackedMarksOverflow && <NoteMark inline kind="warn" text={t('compare.viWarn')} />}
        </> : <span className="fa-dock-empty">{t('strip.tryHint')}</span>}
        <Tooltip label={t('desk.place')} shortcut="↵"><button type="button" className="fa-desk-place" data-testid="desk-place" aria-label={t('desk.place')} aria-disabled={!canPlace} onClick={() => { if (canPlace) onPlace(); }}><Icon name="check" size={15} /></button></Tooltip>
        <Tooltip label={t('strip.title')}><button type="button" className="fa-desk-ibtn" data-testid="dock-info" aria-label={t('strip.title')} aria-expanded={full} onClick={() => onOpen(!full)}><Icon name="info" size={15} /></button></Tooltip>
      </div>
      <div className="fa-dock-full" data-testid="dock-full" hidden={!full}>
        <DetailStrip api={api} inUse={inUse} trial={trial} collapsed={false} onToggle={() => onOpen(false)} faces={faces} onCompare={onCompare} compareReason={compareReason} />
      </div>
    </div>
  );
}
