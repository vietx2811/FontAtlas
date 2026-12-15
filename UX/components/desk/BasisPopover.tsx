import { useEffect, useRef } from 'react';
import type { PersonalityDimInfoDto } from '../../bindings';
import { dimName, personalityTip } from '../../features/personality/personality';
import { t } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { TermTip } from '../ui/terms';
import { Tooltip } from '../ui/Tooltip';
import '../ui/personality.css';
import { AXES, EMPTY_BASIS, LEVELS, setAxis, toggleLanguage, togglePersonality, type AxisId, type Basis } from './basis';

const LANGS: Array<{ code: string; label: string }> = [
  { code: 'latn', label: 'Latin' }, { code: 'vietnamese', label: '' }, { code: 'cyrl', label: 'Cyrillic' }, { code: 'grek', label: 'Greek' },
];
const AXIS_TERM: Record<AxisId, string> = { class: 'class', weight: 'weight_class', xheight: 'x_height' };

/**
 * "Cơ sở ghép": cho người dùng thấy và sửa căn cứ của gợi ý — vai, font neo, kiểu tương phản (3 nấc), tính cách (Aaker), ngôn ngữ.
 * Mở xuống dưới từ nút; Esc đóng; "Đặt lại" xoá mọi chỉnh sửa, "Gợi ý lại" chạy lại với cơ sở hiện tại.
 */
export function BasisPopover({ basis, onBasis, roles, anchor, onApply, onClose, personalityDims }: {
  basis: Basis; onBasis(b: Basis): void;
  /** Chiều tính cách lấy từ mô hình (kèm cờ validated); rỗng/thiếu = ẩn cả mục. */
  personalityDims?: PersonalityDimInfoDto[];
  roles: { from: string; to: string };
  anchor: { name: string; role: string } | null;
  onApply(): void; onClose(): void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button')?.focus(); }, []);
  return (
    <div ref={ref} className="fa-basis" role="dialog" aria-label={t('basis.title')} data-testid="basis-pop" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <h3>{t('basis.title')}</h3>
      <div className="fa-basis-body">
      <section><h4>{t('basis.roles')}</h4>
        <p className="fa-basis-row"><b>{roles.from}</b> <Icon name="chevron" size={12} /> <b>{roles.to}</b></p></section>
      <section><h4>{t('basis.anchor')}</h4>
        {anchor
          ? <p className="fa-basis-row" data-testid="basis-anchor"><Icon name="lock" size={13} /> <b>{anchor.name}</b> <span>· {anchor.role}</span></p>
          : <p className="fa-basis-row fa-basis-muted" data-testid="basis-anchor">{t('basis.noAnchor')}</p>}</section>
      <section><h4>{t('basis.contrastBy')}</h4>
        {AXES.map(ax => (
          <div className="fa-basis-axis" key={ax} data-testid={`basis-axis-${ax}`}>
            <TermTip term={AXIS_TERM[ax]}><span className="fa-basis-axname" tabIndex={0}>{t(`basis.axis.${ax}` as 'basis.axis.class')}</span></TermTip>
            <span className="fa-basis-seg" role="radiogroup" aria-label={t(`basis.axis.${ax}` as 'basis.axis.class')}>
              {LEVELS.map(lv => (
                <button key={lv} type="button" role="radio" aria-checked={basis.axes[ax] === lv} data-level={lv} onClick={() => onBasis(setAxis(basis, ax, lv))}>{t(`basis.level.${lv}` as 'basis.level.similar')}</button>))}
            </span>
          </div>))}
      </section>
      {!!personalityDims?.length && (
        <section><h4>{t('basis.personality')} <span className="fa-pers-beta">{t('per.beta')}</span></h4>
          <div className="fa-basis-chips" role="group" aria-label={t('basis.personality')} data-testid="basis-personality">
            {personalityDims.map(d => (
              <Tooltip key={d.dim} side="bottom" label={<span className="fa-ptip">{personalityTip({ dim: d.dim, validated: d.validated }, true)}</span>}>
                <button type="button" className="fa-tray-chip" aria-pressed={basis.personality === d.dim} data-dim={d.dim} data-validated={d.validated ? 'true' : 'false'} onClick={() => onBasis(togglePersonality(basis, d.dim))}>{dimName(d.dim)}</button>
              </Tooltip>))}
          </div></section>)}
      <section><h4>{t('basis.languages')}</h4>
        <div className="fa-basis-chips" role="group" aria-label={t('basis.languages')} data-testid="basis-languages">
          {LANGS.map(l => <button key={l.code} type="button" className="fa-tray-chip" aria-pressed={basis.languages.includes(l.code)} data-lang={l.code} onClick={() => onBasis(toggleLanguage(basis, l.code))}>{l.label || t('basis.lang.vi')}</button>)}
        </div></section>
      </div>
      <div className="fa-basis-acts">
        <Tooltip label={t('basis.reset.tip')}><button type="button" data-testid="basis-reset" onClick={() => onBasis(EMPTY_BASIS)}>{t('basis.reset')}</button></Tooltip>
        <button type="button" className="fa-desk-place" data-testid="basis-apply" onClick={onApply}>{t('basis.apply')}</button>
      </div>
    </div>
  );
}
