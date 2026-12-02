import { useEffect } from 'react';
import type { Api } from '../../api';
import type { GfFamilyDto, GfStateDto } from '../../api/onlineTypes';
import { formatNumber, t, tn, type I18nKey } from '../../i18n';
import { gfPreview, previewCss } from '../../store/gfPreview';
import type { TaskDto } from '../../api/taskTypes';
import { Icon, type IconName } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { termName, TermTip } from '../ui/terms';

export const STATE_ICON: Record<GfStateDto, IconName> = { notDownloaded: 'cloud', downloaded: 'check', active: 'power', updateAvailable: 'download' };
const CAT_TERM: Record<GfFamilyDto['category'], string> = { 'sans-serif': 'class.sans', serif: 'class.serif', display: 'class.display', handwriting: 'class.handwriting', monospace: 'class.mono' };
const FALLBACK: Record<GfFamilyDto['category'], string> = { 'sans-serif': 'sans-serif', serif: 'serif', display: 'sans-serif', handwriting: 'cursive', monospace: 'monospace' };
export const catTerm = (c: GfFamilyDto['category']): string => CAT_TERM[c];

export type CardActions = { onActivate(f: GfFamilyDto): void; onDeactivate(f: GfFamilyDto): void; onUpdate(f: GfFamilyDto): void; onMenu(f: GfFamilyDto, el: HTMLElement): void };

/** Một họ Google Fonts: xem trước lười (chỉ khi thẻ đang được dựng = đang hiện), trạng thái = icon + tooltip, một nút chính theo trạng thái. */
export function GfCard({ api, f, job, sample, actions, previewState }: { api: Api; f: GfFamilyDto; job?: TaskDto; sample: string; actions: CardActions; previewState: 'ready' | 'failed' | undefined }): React.JSX.Element {
  // Mọi thẻ đang dựng (= đang hiện) xin xem trước; hàng đợi giữ tối đa 4 cùng lúc, thẻ cuộn qua trước khi tới lượt thì bị bỏ.
  useEffect(() => gfPreview.request(api, f.family), [api, f.family]);

  const busy = !!job;
  const stateLabel = t(`on.state.${f.state}` as I18nKey);
  // Cờ `updateAvailable` riêng: họ ĐANG BẬT vẫn có nút tắt, kèm nút cập nhật. State cũ 'updateAvailable' (đã tải, chưa bật) vẫn hiểu như trước.
  const hasUpdate = f.updateAvailable === true || f.state === 'updateAvailable';
  const primary = f.state === 'active' ? { k: 'deactivate' as const, icon: 'power' as IconName, run: () => actions.onDeactivate(f) }
    : f.state === 'updateAvailable' ? { k: 'update' as const, icon: 'download' as IconName, run: () => actions.onUpdate(f) }
      : { k: 'activate' as const, icon: 'power' as IconName, run: () => actions.onActivate(f) };
  const prog = job ? (job.total ? `${formatNumber(job.done)}/${formatNumber(job.total)}` : formatNumber(job.done)) : '';
  return (
    <article className="fa-gf-card" data-testid="gf-card" data-family={f.family} data-state={f.state} aria-label={`${f.family}. ${stateLabel}`}>
      <div className="fa-gf-prev" data-preview={previewState ?? 'wait'} style={{ fontFamily: previewState === 'ready' ? `"${previewCss(f.family)}", ${FALLBACK[f.category]}` : FALLBACK[f.category] }} aria-hidden>
        {sample}
      </div>
      <div className="fa-gf-line">
        <strong className="fa-gf-name" title={f.family}>{f.family}</strong>
        <Tooltip label={`${stateLabel}. ${t(`on.state.${f.state}.tip` as I18nKey)}`}>
          <span className="fa-gf-state" data-testid="gf-state" data-state={f.state} role="img" tabIndex={0} aria-label={stateLabel}><Icon name={STATE_ICON[f.state]} size={14} /></span>
        </Tooltip>
      </div>
      <div className="fa-gf-meta">
        <TermTip term={CAT_TERM[f.category]}><span className="fa-gf-tag" tabIndex={0}>{termName(CAT_TERM[f.category])}</span></TermTip>
        {f.axes.length > 0 && <TermTip term="variable_font"><span className="fa-gf-tag" tabIndex={0} data-testid="gf-vf">{termName('variable_font')}</span></TermTip>}
        {f.subsets.includes('vietnamese') && <Tooltip label={t('on.vi.tip')}><span className="fa-gf-tag" tabIndex={0} data-testid="gf-vi">{t('on.vi.badge')}</span></Tooltip>}
        <Tooltip label={tn('on.styles.tip', { n: f.styleCount })}><span className="fa-gf-n" tabIndex={0} aria-label={tn('on.styles', { n: f.styleCount })}><Icon name="list" size={12} />{formatNumber(f.styleCount)}</span></Tooltip>
        {f.localCopy && <Tooltip label={t('on.local.tip')}><span className="fa-gf-n" tabIndex={0} data-testid="gf-local" role="img" aria-label={t('on.local.tip')}><Icon name="folder" size={12} /></span></Tooltip>}
        <span className="fa-gf-spacer" />
        {busy
          ? <Tooltip label={`${t('on.act.busy')} ${prog}`}><span className="fa-gf-job" data-testid="gf-job" tabIndex={0} aria-label={`${t('on.act.busy')} ${prog}`}><Icon name="cloud" size={13} />{prog}</span></Tooltip>
          : (
            <>
              <Tooltip label={t(`on.act.${primary.k}.tip` as I18nKey)}>
                <button type="button" className="fa-gf-btn icon" data-testid={`gf-${primary.k}`} aria-label={`${t(`on.act.${primary.k}` as I18nKey)}: ${f.family}`} onClick={primary.run}><Icon name={primary.icon} size={14} /></button>
              </Tooltip>
              {hasUpdate && f.state === 'active' && (
                <Tooltip label={t('on.act.update.also')}>
                  <button type="button" className="fa-gf-btn icon" data-testid="gf-update" aria-label={`${t('on.act.update')}: ${f.family}`} onClick={() => actions.onUpdate(f)}><Icon name="download" size={14} /></button>
                </Tooltip>
              )}
              <Tooltip label={t('on.act.more', { family: f.family })}>
                <button type="button" className="fa-gf-more" data-testid="gf-more" aria-haspopup="menu" aria-label={t('on.act.more', { family: f.family })} onClick={e => actions.onMenu(f, e.currentTarget)}><Icon name="more" size={14} /></button>
              </Tooltip>
            </>
          )}
      </div>
    </article>
  );
}
