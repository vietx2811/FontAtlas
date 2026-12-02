import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { AdobeFamilyDto } from '../../api/onlineTypes';
import { formatNumber, t, tn } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { openExternalUrl } from '../../privacy';
import './online.css';

export const adobeSearchUrl = (family: string): string => `https://fonts.adobe.com/search?query=${encodeURIComponent(family)}`;

/** "Tìm trên Adobe Fonts": mở fonts.adobe.com bằng trình duyệt. `family` rỗng = trang tìm kiếm chung. Dùng lại được ở luồng font thiếu. */
export function FindOnAdobe({ family }: { family: string }): React.JSX.Element {
  const label = family ? t('on.adobe.find') : t('on.adobe.open');
  return (
    <Tooltip label={t('on.adobe.find.tip', { family: family || '…' })}>
      <button type="button" className="fa-gf-btn" data-testid="adobe-find" aria-label={family ? `${label}: ${family}` : label} onClick={() => { void openExternalUrl(adobeSearchUrl(family)); }}>
        <Icon name="link" size={13} /><span>{label}</span>
      </button>
    </Tooltip>
  );
}

/** Adobe Fonts: chỉ đọc. Liệt kê họ Creative Cloud đã bật; không có nút bật/tắt hoạt động, không đụng file. */
export function AdobePage({ api }: { api: Api }): React.JSX.Element {
  const [list, setList] = useState<AdobeFamilyDto[] | null>(null);
  useEffect(() => { let on = true; void api.adobeFamilies().then(l => { if (on) setList(l); }, () => { if (on) setList([]); }); return () => { on = false; }; }, [api]);
  return (
    <div className="fa-gf-page" data-testid="adobe-page">
      <header className="fa-gf-head">
        <h2><Icon name="eye" size={18} /><span>{t('on.adobe')}</span></h2>
        {list && <span className="fa-gf-count" data-testid="adobe-count">{formatNumber(list.length)}</span>}
        <Tooltip label={t('on.adobe.managed.tip')}><span className="fa-gf-offline" data-testid="adobe-managed" tabIndex={0}><Icon name="lock" size={12} />{t('on.adobe.managed')}</span></Tooltip>
        <span className="fa-gf-spacer" />
        <FindOnAdobe family="" />
      </header>
      <div className="fa-gf-scroll">
        {list === null ? null : list.length === 0
          ? <div className="fa-gf-center" data-testid="adobe-empty"><p>{t('on.adobe.empty')}</p></div>
          : (
            <ul className="fa-adobe-list">
              {list.map(f => (
                <li key={f.family} className="fa-adobe-row" data-testid="adobe-row" data-family={f.family}>
                  <strong>{f.family}</strong>
                  <Tooltip label={tn('on.styles.tip', { n: f.styles.length })}><span className="fa-gf-n" tabIndex={0} aria-label={tn('on.styles', { n: f.styles.length })}><Icon name="list" size={12} />{formatNumber(f.styles.length)}</span></Tooltip>
                  <span className="fa-gf-spacer" />
                  <Tooltip label={t('on.adobe.disabled')}>
                    <button type="button" className="fa-gf-btn icon" aria-disabled="true" aria-label={t('on.act.activate')} data-testid="adobe-activate" onClick={e => e.preventDefault()}><Icon name="power" size={14} /></button>
                  </Tooltip>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}
