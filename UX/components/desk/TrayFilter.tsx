import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t, formatNumber } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';

/** Một nút icon lọc ở đầu khay; popover giữ mọi bộ lọc. Nội dung luôn được dựng (ẩn khi đóng) để phím tắt và trạng thái lọc không đổi. */
export function TrayFilter({ active, children }: { active: number; children: ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  const label = active ? t('tray.filter.n', { n: formatNumber(active) }) : t('tray.filter');
  return (
    <div className="fa-tray-filter" ref={root} onKeyDown={e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); } }}>
      <Tooltip label={label}>
        <button ref={btn} type="button" className="fa-desk-ibtn" data-testid="tray-filter" aria-label={label} aria-expanded={open} onClick={() => setOpen(v => !v)}>
          <Icon name="filter" size={15} />{active > 0 && <i data-testid="tray-filter-badge">{formatNumber(active)}</i>}
        </button>
      </Tooltip>
      <div className="fa-tray-pop" role="group" aria-label={t('tray.filter')} data-testid="tray-filter-pop" hidden={!open}>{children}</div>
    </div>
  );
}
