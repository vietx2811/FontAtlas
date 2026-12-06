import type { LangBadgeDto } from '../../bindings';
import { getLocale, tn, t } from '../../i18n';
import { NoteMark } from '../../components/ui/noteMark';
import { langName } from '../../components/filter/langNames';

/** Tổng số ký tự base tiếng Việt khi cần dựng độ phủ từ `viMissing` (font chưa có hồ sơ ngôn ngữ). */
export const VI_BASE_TOTAL = 134;
/** Dựng từ số ký tự thiếu: thiếu dù chỉ 1 ký tự tiếng Việt vẫn là thiếu (chưa có hồ sơ Hyperglot nên không có mức "gần đủ"). */
export const viBadgeFromMissing = (viMissing: number): LangBadgeDto => {
  const have = Math.max(0, VI_BASE_TOTAL - viMissing);
  const ratio = have / VI_BASE_TOTAL;
  return { code: 'vie', bcp47: 'vi', state: viMissing === 0 ? 'full' : ratio >= 0.25 ? 'partial' : 'low', have, total: VI_BASE_TOTAL };
};

/** Font thiếu ký tự của ngôn ngữ đang chọn? (đủ hoặc chưa phân tích = không). */
export const lacksLang = (badge: LangBadgeDto | null | undefined): boolean => !!badge && badge.state !== 'full' && badge.state !== 'unknown';

/**
 * Ngôn ngữ trên thẻ font: font đủ ký tự của ngôn ngữ mẫu đang chọn thì KHÔNG hiện gì; thiếu thì dấu "!" đỏ (note-mark) với tooltip
 * "Thiếu n ký tự <ngôn ngữ>" (không có số đếm, vd mức `below`, thì ghi "Thiếu ký tự <ngôn ngữ>").
 */
export function LangMissingNote({ badge }: { badge: LangBadgeDto | null | undefined }): React.JSX.Element | null {
  if (!badge || !lacksLang(badge)) return null;
  // Giữa câu tiếng Việt, tên ngôn ngữ chữ "Tiếng" viết thường: "Thiếu 26 ký tự tiếng Việt".
  const name = langName({ code: badge.code, bcp47: badge.bcp47 });
  const lang = getLocale() === 'vi' ? name.replace(/^\S+(?= )/, w => w.toLocaleLowerCase('vi')) : name;
  const n = Math.max(0, badge.total - badge.have);
  const base = n > 0 && badge.total > 0 ? tn('card.langMissing', { n, lang }) : t('card.langMissing.some', { lang });
  return <NoteMark inline kind="warn" testId="lang-note" text={base} />;
}
