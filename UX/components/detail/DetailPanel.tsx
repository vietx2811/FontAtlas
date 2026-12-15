import '../library/organized.css';
import { faceLabel } from '../../store/nameClash';
import { RemoveCopyButton } from './RemoveCopy';
import { useEffect, useRef } from 'react';
import type { Api } from '../../api';
import { useUiStore, type PanelTab } from '../../store/ui';
import { useFamilySelection } from '../../store/familySelection';
import { SelectionPeek, useMultiSelected } from './SelectionPeek';
import './selectionPeek.css';
import { Icon } from '../sidebar/icons';
import { ClassChip } from './ClassChip';
import { FontInfoCard } from './FontInfoCard';
import { GfTagBlock } from './GfTagBlock';
import { PersonalityBlock } from './PersonalityBlock';
import { StyleDropdown, styleLabel } from './StyleDropdown';
import { useActivationFlow } from '../activation/useActivationFlow';
import { ActiveRow } from '../activation/ActiveRow';
import { AnatomyTab } from './tabs/AnatomyTab';
import { PairTab } from './tabs/PairTab';
import { SimilarTab } from './tabs/SimilarTab';
import { SpecimenTab } from './tabs/SpecimenTab';
import { ViTab } from './tabs/ViTab';
import { useFaceDetail } from './useFaceDetail';
import { loaderFor, useFontFamily } from './useFontFamily';
import { FaceTitle } from '../ui/FaceTitle';
import { Tooltip } from '../ui/Tooltip';
import { NoteMark } from '../ui/noteMark';
import { t, tn, formatNumber } from '../../i18n';
import './detail.css';
import { ClashNote } from '../ui/ClashNote';
import { goToFont } from '../../features/goto/goToFont';
import { clashRoleOf, useNameClashes, vfDisplayName } from '../../store/nameClash';

const tabs = (): Array<[PanelTab, string, string]> => [['spec', t('det.specimen'), 'Aa'], ['vi', t('det.vietnamese'), 'Ặ'], ['anat', t('det.anatomy'), '⌖'], ['sim', t('det.similar'), '◎'], ['pair', t('det.pairing'), '∞']];
const FORMAT: Record<string, string> = { glyf: 'TTF', cff: 'OTF', cff2: 'OTF', none: '' };

export function DetailPanel({ api }: { api: Api }): React.JSX.Element | null {
  useNameClashes();
  const panel = useRef<HTMLElement>(null);
  const away = useUiStore(s => s.view !== 'all' || !!s.similarScope || !!s.familyScope || s.query.trim() !== '' || Object.keys(s.filters).length > 0);
  const selectedId = useUiStore(s => s.selectedId);
  const style = useUiStore(s => s.style);
  const tab = useUiStore(s => s.panelTab);
  const infoExpanded = useUiStore(s => s.infoExpanded);
  const { setStyle, setPanelTab, toggleInfo } = useUiStore.getState();
  const { detail, styles, error, retry, face, loading } = useFaceDetail(api);
  const flow = useActivationFlow(api);
  const active = useUiStore(s => s.active);
  const available = useUiStore(s => s.available);
  const familyOn = styles.length > 0 && styles.every(s => active.has(s.face.hashHex) || available.has(s.face.hashHex));
  const family = useFontFamily(api, detail ? { hashHex: detail.row.hashHex, faceIndex: detail.row.faceIndex, fileSize: detail.row.fileSize } : null);

  const multi = useMultiSelected();
  const familyCards = useFamilySelection(s => s.cards);
  const openFamily = useFamilySelection(s => s.actions?.open);
  const family1 = familyCards.size === 1 ? [...familyCards.values()][0]! : null;

  // Chỉ đổi TAB mới về đầu; đổi face (Next) hay kiểu giữ nguyên vị trí cuộn, nội dung đổi tại chỗ.
  useEffect(() => { if (panel.current && panel.current.scrollTop !== 0) panel.current.scrollTop = 0; }, [tab]);
  if (multi) return <SelectionPeek />;
  if (!selectedId) return null;
  const shown = detail ? styles.find(s => s.face.hashHex === detail.row.hashHex && s.face.faceIndex === detail.row.faceIndex) : undefined;
  const label = style ?? (shown ? styleLabel(shown) : null) ?? detail?.row.subfamily ?? null;
  const chosen = styles.find(s => styleLabel(s) === label);
  const bodyCss: React.CSSProperties = {
    fontFamily: family ? `"${family}", var(--font-ui)` : undefined, fontWeight: chosen?.weight ?? undefined, fontStyle: chosen?.italic ? 'italic' : undefined,
  };
  const fmt = detail ? [detail.classification ?? '', `${detail.row.isVariable ? 'Variable ' : ''}${FORMAT[detail.file.outline] ?? ''}`.trim(), tn('det.glyphs', { n: formatNumber(detail.file.numGlyphs) })].filter(Boolean).join(' · ') : '';

  return (
    <aside ref={panel} className="fa-panel" data-tip-bounds data-pending={loading && !!detail ? 'true' : undefined} aria-label={t('det.panel')}>
      {error ? (
        <div role="alert" className="fa-panel-error">{t('det.readFail', { msg: error })} <button type="button" onClick={retry}>{t('det.retry')}</button></div>
      ) : (
        <div className="fa-p-head">
          <div className="fa-p-row">
            <Tooltip label={t('det.close')}><button type="button" className="fa-panel-close" aria-label={t('det.close')} onClick={() => useUiStore.getState().select(null)}>×</button></Tooltip>
            <Tooltip label={detail?.row.family} onlyIfTruncated>
              <FaceTitle as="h2" api={api} face={detail ? { hashHex: detail.row.hashHex, faceIndex: detail.row.faceIndex, fileSize: detail.row.fileSize } : null} className="fa-p-name">{detail ? vfDisplayName(detail.row.family, clashRoleOf(detail.row.faceId)) : ''}</FaceTitle>
            </Tooltip>
            {detail && <ClashNote faceId={detail.row.faceId} inline face={{ hashHex: detail.row.hashHex, faceIndex: detail.row.faceIndex }} />}
          </div>
          {detail?.derivedFrom && <div className="fa-p-derived" data-testid="derived-badge"><span>{t('dnd.derived.badge', { name: detail.derivedFrom.name })}</span><NoteMark kind="info" inline text={t('dnd.derived.tip')} /><RemoveCopyButton api={api} face={{ hashHex: detail.row.hashHex, faceIndex: detail.row.faceIndex }} name={faceLabel(detail.row)} /></div>}
          {family1 && openFamily && family1.styleCount > 1 && <button type="button" className="fa-peek-view" data-testid="peek-view-family" onClick={() => openFamily(family1)}><Icon name="family" size={14} />{t('fam.view')} · {formatNumber(family1.styleCount)}</button>}
          {detail && away && <Tooltip label={t('goto.tip')}><button type="button" className="fa-peek-view" data-testid="peek-goto-font" onClick={() => void goToFont(api, detail.row)}><Icon name="all" size={14} />{t('goto.btn')}</button></Tooltip>}
          <ActiveRow face={detail ? face : null} flow={flow} api={api} />
          <div className="fa-p-sub" data-testid="panel-sub">{fmt}{detail?.row.onCloudOnly && <NoteMark kind="info" inline testId="cloud-only-note" text={t('cloud.note')} />}</div>
          {detail && face && detail.row.hashHex === face.hashHex && detail.row.faceIndex === face.faceIndex && <ClassChip key={`${face.hashHex}:${face.faceIndex}`} api={api} face={face} info={detail.classificationInfo} onChanged={retry} />}
          {styles.length > 0 && <StyleDropdown styles={styles} value={label} onChange={setStyle} loader={loaderFor(api)} family={{ on: familyOn, onToggle: () => void flow.toggle(styles.map(s => s.face), !familyOn) }} />}
          {detail && face && detail.row.hashHex === face.hashHex && detail.row.faceIndex === face.faceIndex && <GfTagBlock api={api} face={face} />}
          {detail && face && detail.row.hashHex === face.hashHex && detail.row.faceIndex === face.faceIndex && <PersonalityBlock api={api} detail={detail} />}
          <FontInfoCard detail={detail} expanded={infoExpanded} onToggle={toggleInfo} onReveal={() => { if (face) void api.revealInFinder(face); }} />
        </div>
      )}
      <div className="fa-tabs" role="tablist">
        {tabs().map(([id, name, glyph]) => (
          <Tooltip key={id} label={name}><button type="button" role="tab" aria-label={name} aria-selected={tab === id} onClick={() => setPanelTab(id)}><span className="g">{glyph}</span></button></Tooltip>
        ))}
      </div>
      <div className="fa-p-body" role="tabpanel" data-style={label ?? ''} data-tab={tab}>
        {tab === 'spec' && <SpecimenTab css={bodyCss} family={family} weight={chosen?.weight ?? 400} italic={!!chosen?.italic} />}
        {tab === 'vi' && detail && <ViTab detail={detail} css={bodyCss} />}
        {tab === 'anat' && detail && <AnatomyTab detail={detail} family={family} api={api} />}
        {tab === 'sim' && detail && <SimilarTab api={api} detail={detail} />}
        {tab === 'pair' && detail && <PairTab api={api} detail={detail} css={bodyCss} />}
      </div>
    </aside>
  );
}
