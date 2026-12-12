import { NoteMark } from '../../components/ui/noteMark';
import { t, type I18nKey } from '../../i18n';
import { sampleSetOf } from '../../i18n/sampleSets';
import { countMissing } from './missingGlyphs';

/**
 * Chữ mẫu thuộc một hệ chữ khác (Kirin, Hy Lạp, Ả Rập, Devanagari, Thái, CJK…) mà font đã nạp không phủ:
 * hiện dấu "!" xám có tooltip (ký tự thiếu đã xám nhạt, không để ô vuông). Tiếng Việt do LangMissingNote lo; Anh ai cũng có.
 */
/** Mã ISO 15924 của từng bộ chữ mẫu (khớp FaceRowDto.scripts). */
export const ISO15924: Record<string, string> = { latinExt: 'Latn', ru: 'Cyrl', el: 'Grek', ar: 'Arab', he: 'Hebr', hi: 'Deva', th: 'Thai', ja: 'Jpan', zh: 'Hans', ko: 'Hang' };

export function ScriptNote({ text, family, weight = 400, italic = false, scripts }: { text: string; family: string | null | undefined; weight?: number; italic?: boolean; scripts?: readonly string[] }): React.JSX.Element | null {
  const set = text ? sampleSetOf(text) : undefined;
  if (!set || set.id === 'vi' || set.id === 'en') return null;
  if (family) { if (countMissing(text, family, weight, italic) === 0) return null; }
  // Thẻ ảnh (Rust vẽ, không có font DOM): dùng độ phủ chữ viết từ BE; vắng `scripts` = chưa tính → không báo.
  else if (!scripts || !ISO15924[set.id] || scripts.includes(ISO15924[set.id])) return null;
  return <NoteMark inline kind="warn" testId="sample-missing-note" text={t('card.sampleMissing', { lang: t(`sample.set.${set.id}` as I18nKey) })} />;
}

/**
 * Thẻ họ: chữ mẫu thuộc hệ chữ mà chỉ MỘT SỐ kiểu của họ phủ (`scriptsSome` = hợp trừ giao, từ backend) → "!" xám "một số kiểu có".
 * Không kiểu nào phủ thì ScriptNote (đo bằng font đã nạp) lo; không có dữ liệu (`scriptsSome` vắng) thì không báo.
 */
export function SomeStylesNote({ text, scripts, scriptsSome }: { text: string; scripts?: readonly string[]; scriptsSome?: readonly string[] }): React.JSX.Element | null {
  const set = text ? sampleSetOf(text) : undefined;
  if (!set || set.id === 'vi' || set.id === 'en') return null;
  const iso = ISO15924[set.id];
  if (!iso || !scriptsSome?.includes(iso) || scripts?.includes(iso)) return null;
  return <NoteMark inline kind="info" testId="sample-some-note" text={t('card.sampleSome', { lang: t(`sample.set.${set.id}` as I18nKey) })} />;
}
