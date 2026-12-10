import { NoteMark } from '../../components/ui/noteMark';
import { t, type I18nKey } from '../../i18n';
import { sampleSetOf } from '../../i18n/sampleSets';
import { countMissing } from './missingGlyphs';

/**
 * Chữ mẫu thuộc một hệ chữ khác (Kirin, Hy Lạp, Ả Rập, Devanagari, Thái, CJK…) mà font đã nạp không phủ:
 * hiện dấu "!" xám có tooltip (ký tự thiếu đã xám nhạt, không để ô vuông). Tiếng Việt do LangMissingNote lo; Anh ai cũng có.
 */
export function ScriptNote({ text, family, weight = 400, italic = false }: { text: string; family: string | null | undefined; weight?: number; italic?: boolean }): React.JSX.Element | null {
  const set = text ? sampleSetOf(text) : undefined;
  if (!family || !set || set.id === 'vi' || set.id === 'en') return null;
  if (countMissing(text, family, weight, italic) === 0) return null;
  return <NoteMark inline kind="warn" testId="sample-missing-note" text={t('card.sampleMissing', { lang: t(`sample.set.${set.id}` as I18nKey) })} />;
}
