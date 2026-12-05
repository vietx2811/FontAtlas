import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { AdobeFamilyDto, AdobeStateDto } from '../../api/onlineTypes';
import { formatNumber, t, tn } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { NoteMark } from '../ui/noteMark';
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

export const ADOBE_POLL_MS = 500;

/** Adobe Fonts: chỉ đọc. Liệt kê họ đã thêm trong Creative Cloud (đã cài / chỉ trong app Adobe); không có nút bật/tắt hoạt động, không đụng file. */
export function AdobePage({ api }: { api: Api }): React.JSX.Element {
  const [list, setList] = useState<AdobeFamilyDto[] | null>(null);
  const [scanning, setScanning] = useState(true);
  const [openFailed, setOpenFailed] = useState(false);
  const openCc = (): void => { setOpenFailed(false); void api.adobeOpenCreativeCloud().catch(() => setOpenFailed(true)); };
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const load = useCallback((read: () => Promise<AdobeStateDto>) => {
    const show = (s: AdobeStateDto): void => {
      if (!alive.current) return;
      setScanning(s.scanning);
      // đang đọc mà chưa có gì: giữ "đang đọc", đừng báo "chưa có font nào"
      setList(prev => (s.scanning && s.families.length === 0 ? prev : s.families));
      clearTimeout(timer.current);
      // lượt đọc khác không đổi gì thì không có sự kiện: hỏi lại tới khi đọc xong
      if (s.scanning) timer.current = setTimeout(() => load(() => api.adobeFamilies()), ADOBE_POLL_MS);
    };
    void read().then(show, () => { if (alive.current) { setScanning(false); setList(prev => prev ?? []); } });
  }, [api]);
  const installed = list?.filter(f => f.availability === 'installed').length ?? 0;
  const refresh = useCallback(() => { setScanning(true); load(() => api.adobeFontsRefresh()); }, [api, load]);

  useEffect(() => {
    alive.current = true;
    let off: (() => void) | undefined;
    void api.activationSubscribe(e => { if (e.type === 'adobeChanged') load(() => api.adobeFamilies()); }, 'adobe.page')
      .then(u => { if (alive.current) off = u; else u(); });
    // mở trang là đọc lại: người dùng có thể vừa bật font trong Creative Cloud
    load(() => api.adobeFontsRefresh());
    return () => { alive.current = false; clearTimeout(timer.current); off?.(); };
  }, [api, load]);

  return (
    <div className="fa-gf-page" data-testid="adobe-page">
      <header className="fa-gf-head">
        <h2><Icon name="srcAdobe" size={18} /><span>{t('on.adobe')}</span></h2>
        {list && <span className="fa-gf-count" data-testid="adobe-count">{t('on.adobe.count', { n: formatNumber(installed), m: formatNumber(list.length - installed) })}</span>}
        <Tooltip label={t('on.adobe.managed.tip')}><span className="fa-gf-offline" data-testid="adobe-managed" tabIndex={0}><Icon name="lock" size={12} />{t('on.adobe.managed')}</span></Tooltip>
        {scanning && <span className="fa-gf-count" role="status" data-testid="adobe-scanning">{t('on.adobe.scanning')}</span>}
        <span className="fa-gf-spacer" />
        <Tooltip label={t('on.adobe.refresh.tip')}>
          <button type="button" className="fa-gf-btn icon" data-testid="adobe-refresh" aria-label={t('on.adobe.refresh')} aria-disabled={scanning} onClick={() => { if (!scanning) refresh(); }}><Icon name="refresh" size={14} /></button>
        </Tooltip>
        <FindOnAdobe family="" />
      </header>
      <div className="fa-adobe-note">
        <Tooltip label={t('on.adobe.scope.tip')}><p className="fa-adobe-scope" data-testid="adobe-scope" tabIndex={0}>{t('on.adobe.scope')}</p></Tooltip>
        <Tooltip label={t('on.adobe.cc.tip')}>
          <button type="button" className="fa-gf-btn" data-testid="adobe-open-cc" onClick={openCc}><Icon name="link" size={13} /><span>{t('on.adobe.cc')}</span></button>
        </Tooltip>
        {openFailed && <span className="fa-adobe-scope" role="alert" data-testid="adobe-cc-failed">{t('on.adobe.cc.failed')}</span>}
      </div>
      <div className="fa-gf-scroll">
        {list === null ? null : list.length === 0
          ? <div className="fa-gf-center" data-testid="adobe-empty"><p>{t('on.adobe.empty')}</p></div>
          : (
            <ul className="fa-adobe-list">
              {list.map(f => {
                const appsOnly = f.availability === 'adobeAppsOnly';
                const total = f.styles.length + f.appsOnlyStyles.length;
                const stylesTip = !appsOnly && f.appsOnlyStyles.length > 0
                  ? t('on.adobe.styles.mixed', { n: formatNumber(f.styles.length), m: formatNumber(f.appsOnlyStyles.length) })
                  : tn('on.styles.tip', { n: total });
                return (
                  <li key={f.family} className="fa-adobe-row" data-testid="adobe-row" data-family={f.family} data-availability={f.availability}>
                    <strong>{f.family}</strong>
                    {appsOnly && <NoteMark kind="info" inline testId="adobe-apps-only" text={t('on.adobe.appsOnly.tip')} />}
                    <Tooltip label={stylesTip}><span className="fa-gf-n" tabIndex={0} aria-label={tn('on.styles', { n: total })}><Icon name="list" size={12} />{formatNumber(total)}</span></Tooltip>
                    <span className="fa-gf-spacer" />
                    {appsOnly ? (
                      <Tooltip label={t('on.adobe.cc.tip')}>
                        <button type="button" className="fa-gf-btn" data-testid="adobe-install-cc" aria-label={`${t('on.adobe.cc.install')}: ${f.family}`} onClick={openCc}><Icon name="link" size={13} /><span>{t('on.adobe.cc.install')}</span></button>
                      </Tooltip>
                    ) : (
                      <Tooltip label={t('on.adobe.disabled')}>
                        <button type="button" className="fa-gf-btn icon" aria-disabled="true" aria-label={t('on.act.activate')} data-testid="adobe-activate" onClick={e => e.preventDefault()}><Icon name="power" size={14} /></button>
                      </Tooltip>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </div>
  );
}
