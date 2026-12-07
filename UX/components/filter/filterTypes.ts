// Loại filter của hàng chip: mỗi loại một chip; giá trị lấy từ filterChips() (cùng nguồn đếm với phần còn lại của app).
import type { SourceDto } from '../../api';
import type { LibraryFilters } from '../../store/ui';
import { t } from '../../i18n';
import { filterChips } from '../main/FilterChips';
import { PLAIN_AXIS_NAMES, termName } from '../ui/termNames';
import { AXIS_GROUPS } from './axisGroups';

/** Thứ tự chip khi nhiều loại xuất hiện cùng lúc; trục đo theo AXIS_GROUPS. */
export const BASE_TYPES = ['class', 'style', 'anatomy', 'vi', 'lang', 'library', 'license', 'traits', 'ot', 'color', 'format', 'styles'] as const;
export const isAxisType = (id: string): boolean => AXIS_GROUPS.some(g => g.axes.includes(id));

export function typeLabel(id: string): string {
  switch (id) {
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
  if (id === 'styleCount') return 'styles';
  return id;
}

export const GROUPS = ['category', 'properties', 'language', 'more'] as const;
export type GroupId = (typeof GROUPS)[number];
/** Nhóm nào đếm chip này (id của filterChips). */
export function groupOfChip(id: string): GroupId {
  const type = typeOfChip(id);
  if (type === 'class') return 'category';
  if (type === 'lang' || type === 'vi') return 'language';
  if (type === 'anatomy' || id === 'italic' || id === 'weightClass' || id === 'widthClass' || id.startsWith('axis:') || id === 'trait:monoline' || id === 'trait:high_contrast') return 'properties';
  return 'more';
}

const TYPE_ORDER: readonly string[] = [...BASE_TYPES, 'tags', ...AXIS_GROUPS.flatMap(g => g.axes)];
type Tags = ReadonlyArray<{ id: number; name: string }>;
export const VISIBLE_VALUES = 2;

/** Loại → các giá trị đang bật (đã bỏ phần tên loại lặp lại trong nhãn). */
export function filterValues(f: LibraryFilters, sources: SourceDto[], view: string, tags: Tags): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const c of filterChips(f, sources, view, tags)) {
    const type = typeOfChip(c.id);
    let v = c.label;
    if (type === 'weight_class' || type === 'width_class' || c.id.startsWith('axis:')) {
      const name = typeLabel(type);
      v = v.replace(/^(Weight|Width) /, '').replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `), '');
    }
    if (type === 'tags') v = tags.find(x => `tag:${x.id}` === c.id)?.name ?? '…';
    out.set(type, [...(out.get(type) ?? []), v]);
  }
  // Nhiều giá trị xuất hiện cùng lúc (khôi phục, hoàn tác) thì chip theo thứ tự của menu, không theo thứ tự khoá.
  const rank = (id: string) => { const i = TYPE_ORDER.indexOf(id); return i < 0 ? TYPE_ORDER.length : i; };
  return new Map([...out].sort((a, b) => rank(a[0]) - rank(b[0])));
}

export function valueText(type: string, values: string[] | undefined, f: LibraryFilters): string {
  if (!values?.length) return t('fbar.any');
  const head = values.slice(0, VISIBLE_VALUES).join(', ');
  const more = values.length > VISIBLE_VALUES ? ` +${values.length - VISIBLE_VALUES}` : '';
  const mode = type === 'lang' && (f.langs?.length ?? 0) > 1 ? ` · ${t(f.langMode === 'any' ? 'fgroup.lang.any' : 'fgroup.lang.all')}` : '';
  return `${head}${more}${mode}`;
}

/** Bỏ mọi giá trị của một loại (mỗi chip con tự biết gỡ phần của mình). */
export function removeType(f: LibraryFilters, type: string, sources: SourceDto[], view: string): LibraryFilters {
  let next = filterChips(f, sources, view).filter(c => typeOfChip(c.id) === type).reduce((acc, c) => c.remove(acc), f);
  if ((type === 'weight_class' && !next.widthClass) || (type === 'width_class' && !next.weightClass)) { const { varAxisMatch: _v, ...rest } = next; next = rest; }
  if (type === 'class') { const { includeSecondary: _s, confidentOnly: _c, ...rest } = next; next = rest; }
  return next;
}
