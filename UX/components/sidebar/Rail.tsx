import type { ReactNode } from 'react';
import { t } from '../../i18n';
import { SIDEBAR_AREAS, type SidebarArea } from '../../store/sidebar';
import { Tooltip } from '../ui/Tooltip';
import { Icon, type IconName } from './icons';

const AREA_ICON: Record<SidebarArea, IconName> = { library: 'family', sets: 'list', pairing: 'pair', sources: 'folder' };
/** `run` = đang có việc chạy; `note` = cần xem. Lý do nối vào tooltip. */
export type AreaDot = { kind: 'run' | 'note'; why: string };

export function Rail({ area, lit, dots, onPick, onAdd, children }: {
  area: SidebarArea; /** Bảng đang hiện (mở rộng, hoặc bảng nổi): mục tương ứng được tô. */ lit: boolean; dots: Partial<Record<SidebarArea, AreaDot>>;
  onPick(a: SidebarArea): void; onAdd(): void; /** Cụm cuối rail (phẳng, chỉ icon). */ children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="fa-rail" data-testid="side-rail">
      <Tooltip label={t('side.addFont')} side="right"><button type="button" className="fa-rail-add fa-glass" aria-label={t('side.addFont')} onClick={onAdd}><Icon name="plus" size={18} /></button></Tooltip>
      {SIDEBAR_AREAS.map((a, i) => {
        const dot = dots[a];
        const label = t(`side.area.${a}`);
        return (
          <Tooltip key={a} label={dot ? `${label} · ${dot.why}` : label} shortcut={`⌘${i + 1}`} side="right">
            <button type="button" className="fa-rail-item" data-rail-area={a} aria-label={label} aria-current={lit && area === a ? 'true' : undefined} onClick={() => onPick(a)}>
              <Icon name={AREA_ICON[a]} size={20} />
              {dot && <i data-dot={dot.kind} aria-hidden />}
            </button>
          </Tooltip>
        );
      })}
      <span className="fa-rail-grow" />
      {children}
    </div>
  );
}
