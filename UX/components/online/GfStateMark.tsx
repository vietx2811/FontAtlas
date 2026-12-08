// Trạng thái của một họ Google Fonts trên thẻ: icon nhỏ viền nhạt + tooltip (motif note-mark), không chip chữ.
import type { FamilyCardDto } from '../../bindings';
import type { GfStateDto } from '../../api/onlineTypes';
import type { TaskDto } from '../../api/taskTypes';
import { formatNumber, t, type I18nKey } from '../../i18n';
import { Icon, type IconName } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';

export const STATE_ICON: Record<GfStateDto, IconName> = { notDownloaded: 'cloud', downloaded: 'check', active: 'power', updateAvailable: 'download' };

/** Có bản mới thắng "đã tải"; họ đang bật vẫn là "đang bật" (bản mới hiện bằng dấu riêng). */
export function gfStateOf(c: FamilyCardDto): GfStateDto {
  if (c.availability === 'notDownloaded') return 'notDownloaded';
  if (c.availability === 'active') return 'active';
  return c.updateAvailable ? 'updateAvailable' : 'downloaded';
}

const tipOf = (s: GfStateDto) => `${t(`on.state.${s}` as I18nKey)}. ${t(`on.state.${s}.tip` as I18nKey)}`;

function Mark({ icon, label, tip, testId, state, children }: { icon: IconName; label: string; tip: string; testId: string; state?: string; children?: React.ReactNode }): React.JSX.Element {
  return (
    <Tooltip label={tip}>
      <span className="fa-gfm" data-testid={testId} data-state={state} role="img" tabIndex={0} aria-label={label}><Icon name={icon} size={12} />{children}</span>
    </Tooltip>
  );
}

export function GfStateMark({ card, job }: { card: FamilyCardDto; job?: TaskDto | 'pending' }): React.JSX.Element {
  const state = gfStateOf(card);
  const progress = job && job !== 'pending' ? (job.total ? `${formatNumber(job.done)}/${formatNumber(job.total)}` : formatNumber(job.done)) : '';
  return (
    <>
      {card.localCopy && <Mark icon="folder" testId="gf-local" label={t('on.local.tip')} tip={t('on.local.tip')} />}
      {job
        ? <Mark icon="download" testId="gf-job" state="busy" label={`${t('on.act.busy')} ${progress}`} tip={`${t('on.act.busy')} ${progress}`}>{progress}</Mark>
        : <>
          <Mark icon={STATE_ICON[state]} testId="gf-state" state={state} label={t(`on.state.${state}` as I18nKey)} tip={tipOf(state)} />
          {state === 'active' && card.updateAvailable && <Mark icon="download" testId="gf-has-update" state="updateAvailable" label={t('on.state.updateAvailable')} tip={tipOf('updateAvailable')} />}
        </>}
    </>
  );
}
