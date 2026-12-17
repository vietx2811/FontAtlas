// Khối "Personality · Beta" ở panel chi tiết: chỉ chiều font đạt mức Cao; không có chiều nào thì ẩn cả khối.
// Tách khỏi "Google Fonts tags" (khác nguồn, không trộn).
import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { FaceDetailDto, PersonalityDimInfoDto } from '../../bindings';
import { dimName, personalityChips, personalityTip } from '../../features/personality/personality';
import { t } from '../../i18n';
import { TermTip } from '../ui/terms';
import { Tooltip } from '../ui/Tooltip';
import '../ui/personality.css';
import './personalityBlock.css';

export function PersonalityBlock({ api, detail }: { api: Api; detail: FaceDetailDto }): React.JSX.Element | null {
  const [info, setInfo] = useState<PersonalityDimInfoDto[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.personalityInfo().then(r => { if (alive) setInfo(r.dims); }, () => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [api]);
  const chips = personalityChips(info, detail.personality);
  if (!chips.length) return null;
  return (
    <section className="fa-pers" data-testid="personality-block">
      <div className="fa-pers-head">
        <TermTip term="aaker" extra={t('per.title.tip')}><h3 tabIndex={0}>{t('per.title')}</h3></TermTip>
        {/* giá trị từ tag Google Fonts do người gắn: không phải Beta */}
        {chips.some(c => c.source !== 'google') && <span className="fa-pers-beta">{t('per.beta')}</span>}
      </div>
      <ul>
        {chips.map(c => (
          <li key={c.dim} data-dim={c.dim} data-validated={c.validated ? 'true' : 'false'}>
            <Tooltip label={<span className="fa-ptip">{personalityTip(c)}</span>}><span tabIndex={0}>{dimName(c.dim)}</span></Tooltip>
          </li>
        ))}
      </ul>
    </section>
  );
}
