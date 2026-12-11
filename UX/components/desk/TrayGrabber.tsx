import { useRef } from 'react';
import { t } from '../../i18n';
import { TRAY_MIN, clampTray } from './trayPref';

const STEP = 24;

/** Tay nắm ở mép trên khay: kéo lên = khay cao hơn (vùng làm việc co lại); phím ↑/↓ chỉnh từng nấc. */
export function TrayGrabber({ height, onHeight, max }: { height: number; onHeight(h: number): void; max: number }): React.JSX.Element {
  const drag = useRef<{ y: number; h: number } | null>(null);
  return (
    <div className="fa-tray-grabber" data-testid="tray-grabber" role="separator" aria-orientation="horizontal" aria-label={t('tray.resize')} aria-valuemin={TRAY_MIN} aria-valuemax={max} aria-valuenow={height} tabIndex={0}
      onPointerDown={e => { drag.current = { y: e.clientY, h: height }; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); }}
      onPointerMove={e => { if (drag.current) onHeight(clampTray(drag.current.h + (drag.current.y - e.clientY), max)); }}
      onPointerUp={() => { drag.current = null; }}
      onKeyDown={e => {
        if (e.key === 'ArrowUp') { e.preventDefault(); onHeight(clampTray(height + STEP, max)); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); onHeight(clampTray(height - STEP, max)); }
      }}><span aria-hidden="true" /></div>
  );
}
