import { useEffect, useRef, useState } from 'react';
import type { StyleUnavailableDto } from '../../bindings';
import { t, formatNumber } from '../../i18n';
import { Icon, type IconName } from '../sidebar/icons';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import type { PickSource } from './pickerSources';

/** Phong cách ghép (id của engine) theo thứ tự chip. "Cổ điển" = same_era, "Biên tập" = display_vs_neutral (chốt với owner/08). */
export const STYLE_CHIPS = ['contrast', 'harmony', 'superfamily', 'same_era', 'display_vs_neutral', 'same_structure', 'mono_companion', 'weight_width'] as const;
const STYLE_ICON: Record<string, IconName> = { contrast: 'pair', harmony: 'eye', superfamily: 'link', same_era: 'clock', display_vs_neutral: 'star', same_structure: 'grid', mono_companion: 'family', weight_width: 'sliders' };
export type TrayView = 'fonts' | 'combo';

/** Số chip phong cách hiện thẳng theo bề rộng khay; phần dư vào "Thêm ⋯". */
export const visibleChips = (w: number): number => (w >= 1500 ? 5 : w >= 1150 ? 3 : 2);

/**
 * MỘT hàng điều khiển của khay Studio: [Đã thêm | Giống | Phong cách] + chip phong cách + [Auto Combo] [Cơ sở ghép] [Thu khay].
 * Hợp vai và Vừa xem nằm trong "Thêm ⋯" cùng các phong cách chưa vừa hàng.
 */
export function TrayHead({ roleName, view, onView, source, onSource, disabled, counts, style, onStyle, unavailable, comboCount, basisCount, basisOpen, onBasis, onCollapse, basisBtn, tools }: {
  /** Công cụ phụ (lọc, so sánh khi chọn thẻ) nằm trong CHÍNH hàng này. */ tools?: React.ReactNode;
  roleName: string; view: TrayView; onView(v: TrayView): void;
  source: PickSource; onSource(s: PickSource): void; disabled: Partial<Record<PickSource, string>>; counts: Partial<Record<PickSource, number>>;
  style: string; onStyle(s: string): void; unavailable: readonly StyleUnavailableDto[];
  comboCount?: number; basisCount: number; basisOpen: boolean; onBasis(): void; onCollapse(): void; basisBtn?: React.Ref<HTMLButtonElement>;
}): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1280);
  useEffect(() => {
    const el = root.current; if (!el) return;
    const read = () => setWidth(el.getBoundingClientRect().width || 1280);
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const [more, setMore] = useState<MenuAnchor | null>(null);
  const n = visibleChips(width);
  const fonts = view === 'fonts';
  const off = (id: string): string | null => {
    if (disabled.pair) return disabled.pair;
    if (id !== 'harmony') return null;
    const c = unavailable.find(u => u.style === id)?.code;
    return c === 'harmony_not_embedded' ? t('method.harmony.notEmbedded') : c === 'harmony_no_model' ? t('method.harmony.noModel') : null;
  };
  const pickStyle = (id: string) => { onView('fonts'); onSource('pair'); onStyle(style === id ? '' : id); };
  const seg = (s: PickSource, icon: IconName, label: string, count?: number) => {
    const why = disabled[s];
    const on = fonts && source === s;
    const b = (
      <button type="button" role="radio" aria-checked={on} aria-disabled={why ? true : undefined} data-testid={`pick-src-${s}`} data-src={s} data-icon="true"
        onClick={() => { if (why) return; onView('fonts'); onSource(s); }}>
        <Icon name={icon} size={14} /><span>{label}</span>{count !== undefined && <i>{formatNumber(count)}</i>}
      </button>);
    return <Tooltip key={s} label={why ?? t(`pick.src.${s}.gloss` as 'pick.src.pair.gloss')}>{b}</Tooltip>;
  };
  const chip = (id: string) => {
    const why = off(id);
    const on = fonts && source === 'pair' && style === id;
    return (
      <Tooltip key={id} label={why ? (id === 'harmony' && !disabled.pair ? `${why} ${t('tech.harmony.tip')}` : why) : t(`tech.${id}.tip` as 'tech.contrast.tip')}>
        <button type="button" className="fa-tray-chip" data-testid={`method-${id}`} data-method={id} aria-pressed={on} aria-disabled={why ? true : undefined}
          onClick={() => { if (!why) pickStyle(id); }}><Icon name={STYLE_ICON[id]} size={13} /><span>{t(`pst.${id}` as 'pst.contrast')}</span>{on && counts.pair !== undefined && <i>{formatNumber(counts.pair)}</i>}</button>
      </Tooltip>);
  };
  const rest = STYLE_CHIPS.slice(n);
  const moreEntries: MenuEntry[] = [
    ...rest.map(id => ({ id: `st-${id}`, label: t(`pst.${id}` as 'pst.contrast'), disabled: !!off(id), reason: off(id) ?? undefined, onSelect: () => pickStyle(id), term: undefined })),
    ...(rest.length ? [{ type: 'sep' as const, id: 'sep-st' }] : []),
    { id: 'src-role', label: t('pick.src.role'), icon: <Icon name="spark" size={14} />, onSelect: () => { onView('fonts'); onSource('role'); } },
    { id: 'src-recent', label: t('pick.src.recent'), icon: <Icon name="clock" size={14} />, onSelect: () => { onView('fonts'); onSource('recent'); } },
  ];
  const extra = rest.length + 2;
  const moreOn = fonts && (source === 'recent' || (source === 'pair' && rest.includes(style as typeof STYLE_CHIPS[number])));
  return (
    <div className="fa-tray-head" ref={root} data-testid="tray-head">
      <h2 aria-label={t('pick.title', { role: roleName })}>{roleName}</h2>
      <div className="fa-tray-seg fa-glass" role="radiogroup" aria-label={t('pick.src.label')} data-testid="tray-src">
        {seg('pin', 'pin', t('pick.src.added'), counts.pin)}
        {seg('sim', 'link', t('pick.src.sim'), counts.sim)}
        {seg('pair', 'sliders', t('pick.src.pair.short'))}
      </div>
      <div className="fa-tray-chips" role="group" aria-label={t('pick.style')} data-testid="tray-chips">
        {STYLE_CHIPS.slice(0, n).map(chip)}
        <button type="button" className="fa-tray-chip" data-testid="tray-more" aria-haspopup="menu" aria-expanded={!!more} aria-pressed={moreOn} onClick={e => { const rect = e.currentTarget.getBoundingClientRect(); setMore(a => (a ? null : { rect })); }}>
          <span>{t('tray.more')}</span><Icon name="more" size={13} /><i>{extra}</i>
        </button>
      </div>
      <span className="fa-tray-grow" />
      {tools}
      <Tooltip label={t('tray.combo.tip')}>
        <button type="button" className="fa-tray-btn fa-glass" data-testid="tray-combo" aria-pressed={view === 'combo'} onClick={() => onView(view === 'combo' ? 'fonts' : 'combo')}>
          <Icon name="spark" size={14} /><span>{t('tray.combo')}</span>{comboCount !== undefined && <i>{formatNumber(comboCount)}</i>}
        </button>
      </Tooltip>
      <Tooltip label={t('basis.tip')}>
        <button ref={basisBtn} type="button" className="fa-tray-btn fa-tray-icon fa-glass" data-testid="tray-basis" aria-label={t('basis.title')} aria-haspopup="dialog" aria-expanded={basisOpen} onClick={onBasis}>
          <Icon name="sliders" size={14} />{basisCount > 0 && <i>{formatNumber(basisCount)}</i>}
        </button>
      </Tooltip>
      <Tooltip label={t('desk.panel.hide')} shortcut="⇧⌘B"><button type="button" className="fa-tray-btn fa-tray-icon fa-glass" data-testid="tray-collapse" aria-label={t('desk.panel.hide')} onClick={onCollapse}><Icon name="chevron" size={14} /></button></Tooltip>
      {more && <Menu anchor={more} label={t('tray.more')} onClose={() => setMore(null)} entries={moreEntries} />}
    </div>
  );
}
