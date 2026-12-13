// Tooltip của một tag Google Fonts: thẻ thuật ngữ nếu tag là thuật ngữ chữ, không thì nghĩa + nguồn.
import { gfTagHint, type GfTag } from '../../features/gf-tags/gfTags';
import { t } from '../../i18n';
import { TermTip } from './terms';
import { Tooltip } from './Tooltip';

export function GfTagTip({ tag, children }: { tag: GfTag; children: React.ReactElement }): React.JSX.Element {
  return tag.term ? <TermTip term={tag.term} extra={t('gft.source')}>{children}</TermTip> : <Tooltip label={gfTagHint(tag)}>{children}</Tooltip>;
}
