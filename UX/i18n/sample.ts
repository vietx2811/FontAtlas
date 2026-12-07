import { getLocale, type Locale } from './locale';

/** Chữ mẫu mặc định: trung tính (người dùng là designer / dàn trang, không riêng F&B), có dấu chồng tiếng Việt để thấy ngay lỗi dấu. */
export const SAMPLE_DEFAULT: Record<Locale, string> = { vi: 'Chữ Việt đẹp — Ấn tượng', en: 'Typeface · Chữ Việt' };
/** Mặc định cũ (mang chất F&B); backend vẫn có thể trả nó khi người dùng chưa từng đổi, nên coi như "chưa đổi". */
export const SAMPLE_LEGACY = 'Phở bò Hà Nội';

export const defaultSample = (loc: Locale = getLocale()): string => SAMPLE_DEFAULT[loc];
/** Chữ mẫu người dùng CHƯA đổi (mặc định của bất kỳ ngôn ngữ nào, hoặc mặc định cũ): đổi theo ngôn ngữ; chữ do người dùng gõ thì không bao giờ bị ghi đè. */
export const isDefaultSample = (s: string): boolean => s === SAMPLE_LEGACY || s === SAMPLE_DEFAULT.vi || s === SAMPLE_DEFAULT.en;

/** Chữ mẫu ngắn cho thẻ hẹp (khay Pairing): vừa một ô, vẫn có dấu tiếng Việt; chữ người dùng tự gõ thì giữ nguyên. */
export const SAMPLE_CARD: Record<Locale, string> = { vi: 'Chữ Việt Ấn', en: 'Aa Chữ Việt' };
export const cardSample = (s: string, loc: Locale = getLocale()): string => (s && !isDefaultSample(s) ? s : SAMPLE_CARD[loc]);

/**
 * Mẫu chọn nhanh ở nút "Aa". Chữ mẫu là nội dung, không phải chuỗi giao diện (không dịch).
 * Chưa có mẫu "tên font": ảnh xem trước vẽ cùng một dòng chữ cho mọi thẻ.
 */
export const SAMPLE_PRESETS: ReadonlyArray<{ id: 'vietnamese' | 'pangram' | 'headline' | 'paragraph' | 'numbers' | 'alphabet'; text: string }> = [
  { id: 'vietnamese', text: 'Do bạch kim rất quý nên sẽ để lắp vô xương' },
  { id: 'pangram', text: 'The quick brown fox jumps over the lazy dog' },
  { id: 'headline', text: 'The Art of Type' },
  { id: 'paragraph', text: 'Typography gives language a visible form. Chữ rõ ràng giúp người đọc đi xa hơn.' },
  { id: 'numbers', text: '0123456789 & @ # % € ₫ ! ?' },
  { id: 'alphabet', text: 'AaBbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvWwXxYyZz' },
];
