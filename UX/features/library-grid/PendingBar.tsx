import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import './pendingBar.css';

/** Chỉ báo đang tải khi chờ quá ngưỡng này, để truy vấn nhanh không nháy. */
export const PENDING_AFTER_MS = 120;

export function useLate(flag: boolean, ms = PENDING_AFTER_MS): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!flag) { setLate(false); return; }
    const id = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(id);
  }, [flag, ms]);
  return flag && late;
}

/** Thanh mảnh trên đầu lưới; không chặn thao tác. */
export function PendingBar({ on }: { on: boolean }): React.JSX.Element | null {
  if (!on) return null;
  return <div className="fa-pending" role="progressbar" aria-label={t('grid.searching')} data-testid="grid-pending" />;
}
