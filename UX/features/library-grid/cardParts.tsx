import { useEffect, useRef, useState } from 'react';
import type { FamilyCardDto } from '../../bindings';
import { Tooltip } from '../../components/ui/Tooltip';
import { formatNumber, t, useLocale } from '../../i18n';
import { userTagsFirst } from '../../store/tags';
import './familyCard.css';

/** Số chip tag hiện thẳng ở chân thẻ; phần còn lại nằm sau "+n". */
export const FAMILY_TAGS_SHOWN = 2;

export type CardTag = { label: string; hot: boolean; isClass?: boolean; /** Lớp "có lẽ" (máy đoán ≥ 0.80): chip kèm "?" xám, tooltip "Có lẽ là …", không phần trăm. */ likely?: boolean };

/** Ưu tiên: tag đang lọc → tag của người dùng → class (hoặc danh mục nguồn khi chưa đo). */
export function cardTags(card: Pick<FamilyCardDto, 'tagIds' | 'class' | 'category'> & { likely?: string | null }, tagNames: ReadonlyMap<number, string>, filtered: ReadonlySet<number>): CardTag[] {
  // thứ tự theo `tagNames` (lưới dựng với tag người dùng đứng trước tag Google Fonts)
  const rank = new Map([...tagNames.keys()].map((id, i) => [id, i]));
  const mine = card.tagIds.filter(id => tagNames.has(id)).sort((a, b) => Number(filtered.has(b)) - Number(filtered.has(a)) || rank.get(a)! - rank.get(b)!);
  const out: CardTag[] = mine.map(id => ({ label: tagNames.get(id)!, hot: filtered.has(id) }));
  const cls = card.class ?? card.category;
  // Class không chắc thì không dựng chip (chip không nói được gì, và "Uncertain" không phải thuật ngữ chữ).
  if (cls && cls !== 'uncertain' && cls !== 'unclassified') out.push({ label: cls.charAt(0).toUpperCase() + cls.slice(1), hot: false, isClass: true });
  else if (cls === 'uncertain' && card.likely) out.push({ label: card.likely.charAt(0).toUpperCase() + card.likely.slice(1), hot: false, isClass: true, likely: true });
  return out;
}

/** Thẻ kiểu đơn không mang class: chỉ tag gán cho face, tag đang lọc đứng đầu. */
export function faceTags(tags: ReadonlyArray<{ id: number; name: string; source?: string }>, filtered: ReadonlySet<number>): CardTag[] {
  return userTagsFirst(tags).map(x => ({ label: x.name, hot: filtered.has(x.id) })).sort((a, b) => Number(b.hot) - Number(a.hot));
}

const LICENSE_KEY: Record<string, 'view.license.ofl' | 'view.license.apache' | 'view.license.other' | 'view.license.unknown'> = { ofl: 'view.license.ofl', apache: 'view.license.apache', other: 'view.license.other', unknown: 'view.license.unknown' };
/** Nhãn giấy phép trung tính (chữ thường, không màu cảnh báo): OFL, Apache, Khác, Chưa rõ; lạ thì viết hoa nguyên văn. */
export const licenseLabel = (raw: string): string => { const k = LICENSE_KEY[raw.toLowerCase()]; return k ? t(k) : raw.toUpperCase(); };

const NO_TAGS: readonly CardTag[] = [];
/** Ước lượng bề rộng chip (chữ 10px + padding + viền), trần theo CSS (max-width 96). */
const chipWidth = (label: string): number => Math.min(96, 17 + label.length * 5.8);
const GAP = 5; const MORE_W = 30;
/** Chip đầu được co (CSS cắt "…") tới bề rộng này: còn đọc được chừng 5–6 chữ, hẹp hơn thì gộp vào "+n". */
const MIN_CHIP = 52;
const firstMin = (labels: readonly string[]): number => Math.min(MIN_CHIP, chipWidth(labels[0])) + (labels.length > 1 ? GAP + MORE_W : 0);

/** Số chip vừa trọn trong `room` px; không đủ chỗ cho chip đầu thì 0 (ẩn, không co còn "S…"). `room` null = chưa đo → mặc định. */
export function chipsThatFit(labels: readonly string[], room: number | null): number {
  if (room === null) return Math.min(labels.length, FAMILY_TAGS_SHOWN);
  let used = 0; let n = 0;
  for (let i = 0; i < labels.length; i += 1) {
    const need = chipWidth(labels[i]) + (n ? GAP : 0);
    const more = i < labels.length - 1 ? GAP + MORE_W : 0; // còn chip phía sau thì phải chừa chỗ cho "+n"
    if (used + need + more > room) break;
    used += need; n += 1;
  }
  return n || (labels.length && room >= firstMin(labels) ? 1 : 0);
}

/**
 * Chip tag trên dòng info của thẻ: một hàng, không xuống dòng. Số chip theo chỗ còn trống (đo bề rộng vùng tag), chip không vừa thì ẩn
 * (tooltip hiện đủ khi chip dài quá trần bị cắt), phần dư nằm sau "+n" mở popover. Popover neo vào thẻ (`.fa-fam` có position: relative),
 * đóng bằng Esc, bấm ra ngoài hoặc khi chuột rời thẻ.
 */
export function CardTagChips({ tags: given = NO_TAGS }: { tags?: readonly CardTag[] }): React.JSX.Element | null {
  // Phân loại đứng đầu: nó cho biết font là gì, nên là chip cuối cùng bị ẩn.
  const tags = [...given].sort((a, b) => Number(!!b.isClass) - Number(!!a.isClass));
  useLocale();
  const [open, setOpen] = useState(false);
  const [room, setRoom] = useState<number | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // Thẻ chưa được dàn trang (rộng 0) = chưa đo; thẻ đã có bề rộng mà vùng chip 0 = hết chỗ thật.
    const measure = () => setRoom(el.closest<HTMLElement>('.fa-fam')?.clientWidth ? el.clientWidth : null);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [tags.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const host = box.current?.closest('.fa-fam');
    const away = (e: Event) => {
      if (e.type === 'keydown') { if ((e as KeyboardEvent).key === 'Escape') { e.stopPropagation(); setOpen(false); } return; }
      if (host && !host.contains(e.target as Node)) setOpen(false);
    };
    const leave = () => setOpen(false);
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', away, true);
    host?.addEventListener('pointerleave', leave);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', away, true); host?.removeEventListener('pointerleave', leave); };
  }, [open]);
  useEffect(() => { if (!tags.length) setOpen(false); }, [tags.length]);
  if (!tags.length) return null;
  const labels = tags.map(x => (x.likely ? `${x.label} ?` : x.label));
  const fit = chipsThatFit(labels, room);
  const shown = tags.slice(0, fit);
  // Không chip nào vừa vẫn giữ "+n" (tag không được biến mất); hẹp hơn cả nút thì mới ẩn.
  const rest = shown.length || (room ?? 0) >= MORE_W ? tags.length - shown.length : 0;
  const chip = (x: CardTag, focusable = false) => {
    const el = <span key={x.label} className="fa-fam-tag" data-hot={x.hot || undefined} data-likely={x.likely || undefined} data-testid="card-tag" tabIndex={focusable || x.isClass ? 0 : undefined}>{x.label}{x.likely && <i className="fa-fam-q" aria-hidden="true"> ?</i>}</span>;
    return x.isClass
      ? <Tooltip key={x.label} label={x.likely ? t('class.likely', { label: x.label }) : t('fam.class.tip', { name: x.label })}>{el}</Tooltip>
      : <Tooltip key={x.label} label={x.label} onlyIfTruncated>{el}</Tooltip>;
  };
  return (
    <>
      <span ref={box} className="fa-fam-tags" data-testid="card-tags" style={{ minWidth: MORE_W }}>
        {shown.map(x => chip(x))}
        {rest > 0 && (
          <button ref={more} type="button" className="fa-fam-more" data-testid="card-tags-more" aria-expanded={open} aria-label={t('fam.more', { n: rest })}
            onClick={e => { e.stopPropagation(); setOpen(o => !o); }} onKeyDown={e => e.stopPropagation()}>+{formatNumber(rest)}</button>
        )}
      </span>
      {open && <div className="fa-fam-pop" data-testid="card-tags-pop" onClick={e => e.stopPropagation()}>{tags.map(x => chip(x, true))}</div>}
    </>
  );
}

/** Chip phân loại đứng riêng ở ô cố định của dòng thông tin, để cùng một chỗ trên mọi thẻ. */
export function ClassChip({ tag }: { tag: CardTag }): React.JSX.Element {
  useLocale();
  return (
    <Tooltip label={tag.likely ? t('class.likely', { label: tag.label }) : t('fam.class.tip', { name: tag.label })}>
      <span className="fa-fam-tag" data-likely={tag.likely || undefined} data-testid="card-tag" tabIndex={0}>{tag.label}{tag.likely && <i className="fa-fam-q" aria-hidden="true"> ?</i>}</span>
    </Tooltip>
  );
}
