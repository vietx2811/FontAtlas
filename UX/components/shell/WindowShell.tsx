import type { ReactNode } from 'react';
import { getOs, isMac } from '../../platform';
import './windowShell.css';

/** Bề rộng sidebar (px). Plan 6b G2: sidebar luôn nằm trong layout, không đè nội dung. */
export const SIDEBAR_WIDTH = 268;
/** Bề rộng rail icon. */
export const RAIL_WIDTH = 52;
/** Thu gọn trên macOS: rail phải rộng hơn cụm đèn giao thông, kẻo mép nội dung chạy xuyên qua đèn. */
export const MAC_COLLAPSED_WIDTH = 72;
/** Chỗ chừa cho nút đèn giao thông của macOS khi titleBarStyle = Overlay. */
export const TRAFFIC_LIGHT_INSET = 78;
/** Dải đầu sidebar trên macOS, chỉ dành cho đèn giao thông (và kéo cửa sổ). */
export const TITLEBAR_HEIGHT = 52;

type Props = {
  collapsed?: boolean;
  sidebar: ReactNode;
  /** Nút đặt ở bên phải hàng kéo (ví dụ nút thu gọn sidebar, T4). */
  titlebarAccessory?: ReactNode;
  children: ReactNode;
};

export function WindowShell({ collapsed = false, sidebar, titlebarAccessory, children }: Props): React.JSX.Element {
  const rail = collapsed && isMac() ? MAC_COLLAPSED_WIDTH : RAIL_WIDTH;
  return (
    <div data-testid="window-shell" className="fa-shell" data-native={typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && isMac()} data-os={getOs()} data-collapsed={collapsed} style={{ ['--sidebar-w' as string]: `${collapsed ? rail : SIDEBAR_WIDTH}px`, ['--rail-w' as string]: `${rail}px` }}>
      <aside className="fa-shell-sidebar">
        <div className="fa-shell-titlebar" data-tauri-drag-region>
          {titlebarAccessory}
        </div>
        <div className="fa-shell-sidebar-body">{sidebar}</div>
      </aside>
      <div className="fa-shell-sheet">{children}</div>
    </div>
  );
}
