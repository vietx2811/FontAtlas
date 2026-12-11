import type { Api } from '../../api';
import type { FaceRowDto } from '../../bindings';
import { t, formatNumber } from '../../i18n';
import { faceLabel, useNameClashes } from '../../store/nameClash';
import { ClashNote } from '../ui/ClashNote';
import { Icon } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import { TermTip } from '../ui/terms';
import { Tooltip } from '../ui/Tooltip';
import { LangMissingNote, viBadgeFromMissing } from '../../features/library-grid/LangBadge';
import { DetailStrip, useStripFaces } from './DetailStrip';
import { goToFont } from '../../features/goto/goToFont';

const keyOf = (r: FaceRowDto) => ({ hashHex: r.hashHex, faceIndex: r.faceIndex });

/** Dải thông số một hàng dưới trang: font đang dùng ở vai đang chọn, icon + số; ⓘ mở bảng số đo đầy đủ. */
export function SpecDock({ api, inUse, open: full, onOpen }: {
  api: Api; inUse: FaceRowDto | null; /** Bảng số đo đầy đủ (ⓘ / phím I). */ open: boolean; onOpen(open: boolean): void;
}): React.JSX.Element {
  useNameClashes();
  // Một bộ nhớ đo dùng chung cho dải gọn và bảng đầy đủ: mỗi font chỉ đọc một lần.
  const faces = useStripFaces(api, inUse, null);
  const face = faces.a;
  const axes = face?.variableAxes?.length ?? 0;
  return (
    <div className="fa-dock-wrap">
      <div className="fa-dock" data-testid="spec-dock">
        {inUse ? <>
          <span className="fa-dock-name" data-testid="desk-using" data-tone="use">
            <small>{t('desk.inUse')}</small> <b>{faceLabel(inUse)}</b><ClashNote faceId={inUse.faceId} inline face={keyOf(inUse)} />
          </span>
          <LangMissingNote badge={inUse.langBadge ?? viBadgeFromMissing(inUse.viMissing)} />
          {face?.glyphs != null && <TermTip term="glyph"><span className="fa-dock-n">{t('det.glyphs', { n: face.glyphs })}</span></TermTip>}
          {axes > 0 && <TermTip term="variable_font"><span className="fa-dock-n"><Icon name="filter" size={13} />{formatNumber(axes)}</span></TermTip>}
          {face?.vi?.stackedMarksOverflow && <NoteMark inline kind="warn" text={t('compare.viWarn')} />}
          <Tooltip label={t('goto.tip')}><button type="button" className="fa-desk-ibtn" data-testid="dock-goto-font" aria-label={t('goto.btn')} onClick={() => void goToFont(api, inUse)}><Icon name="all" size={15} /></button></Tooltip>
        </> : <span className="fa-dock-empty">{t('strip.tryHint')}</span>}
        <Tooltip label={t('strip.title')}><button type="button" className="fa-desk-ibtn" data-testid="dock-info" aria-label={t('strip.title')} aria-expanded={full} onClick={() => onOpen(!full)}><Icon name="info" size={15} /></button></Tooltip>
      </div>
      <div className="fa-dock-full" data-testid="dock-full" hidden={!full}>
        <DetailStrip api={api} inUse={inUse} collapsed={false} onToggle={() => onOpen(false)} faces={faces} />
      </div>
    </div>
  );
}
