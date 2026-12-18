// Loại filter của hàng chip: mỗi loại một chip; giá trị lấy từ filterChips() (cùng nguồn đếm với phần còn lại của app).
import type { SourceDto } from '../../api';
import type { LibraryFilters } from '../../store/ui';
import { t } from '../../i18n';
import { filterChips } from '../main/FilterChips';
import { PLAIN_AXIS_NAMES, termName } from '../ui/termNames';
import { AXIS_GROUPS } from './axisGroups';

export const isAxisType = (id: string): boolean => AXIS_GROUPS.some(g => g.axes.includes(id));

/** Mục không áp được cho họ chưa tải (cần đo hình chữ / đọc file): ẩn ở trang Google Fonts. Weight, Width lọc được theo danh mục. */
export const catalogHidden = (id: string): boolean => id === 'anatomy' || id === 'ot' || id === 'foundry' || id === 'designer' || id === 'personality' || (isAxisType(id) && id !== 'weight_class' && id !== 'width_class' && id !== 'contrast');

/** Thuật ngữ, luôn tiếng Anh. */
export const MAKER_LABEL = { foundry: 'Foundry', designer: 'Designer' } as const;

export function typeLabel(id: string): string {
  switch (id) {
    case 'foundry': case 'designer': return MAKER_LABEL[id];
    case 'gftags': return t('gft.title');
    case 'personality': return t('per.title');
    case 'class': return t('adv.class');
    case 'style': return t('adv.style');
    case 'vi': return t('adv.vi');
    case 'lang': return t('adv.lang');
    case 'library': return t('adv.library');
    case 'license': return t('adv.license');
    case 'tags': return t('fgroup.tags');
    case 'traits': return t('adv.traits');
    case 'ot': return t('adv.ot');
    case 'color': return t('filter.color');
    case 'tech': return t('adv.tech');
    case 'format': return t('adv.format');
    case 'styles': return t('adv.styles');
    default: return PLAIN_AXIS_NAMES[id] ?? termName(id);
  }
}

/** Khoá thuật ngữ cho tooltip trên tên chip (TermTip tự bỏ qua khi chưa có gloss). */
export const typeTerm = (id: string): string => (id === 'vi' ? 'vi_marks' : id);

/** Loại của một chip con (id của filterChips). */
export function typeOfChip(id: string): string {
  const head = id.split(':')[0];
  if (head === 'class' || head === 'subclass') return 'class';
  if (head === 'anatomy') return 'anatomy';
  if (id === 'variable' || id === 'italic') return 'style';
  if (id === 'vi') return 'vi';
  if (head === 'lang') return 'lang';
  if (head === 'source' || id === 'favorites') return 'library';
  if (head === 'tag') return 'tags';
  if (head === 'license') return 'license';
  if (id === 'weightClass') return 'weight_class';
  if (id === 'widthClass') return 'width_class';
  if (head === 'axis') return id.slice(5);
  if (head === 'trait') return 'traits';
  if (head === 'ot') return 'ot';
  if (head === 'format') return 'format';
  if (head === 'gftag') return 'gftags';
  if (head === 'foundry' || head === 'designer' || head === 'personality') return head;
  if (id === 'styleCount') return 'styles';
  return id;
}

export const GROUPS = ['category', 'properties', 'anatomy', 'language', 'google', 'more'] as const;
export type GroupId = (typeof GROUPS)[number];
/** Nhóm nào đếm chip này (id của filterChips). */
export function groupOfChip(id: string): GroupId {
  const type = typeOfChip(id);
  if (type === 'class') return 'category';
  if (type === 'lang' || type === 'vi') return 'language';
  if (type === 'anatomy') return 'anatomy';
  if (type === 'gftags' || type === 'tags') return 'google'; // một nút "Tags": tag của bạn + tag có sẵn
  if (id === 'italic' || id === 'weightClass' || id === 'widthClass' || id.startsWith('axis:') || id === 'trait:monoline' || id === 'trait:high_contrast') return 'properties';
  return 'more';
}
