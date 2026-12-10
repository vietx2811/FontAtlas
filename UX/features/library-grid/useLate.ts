import { useEffect, useState } from 'react';

/** Chỉ báo đang tải (làm mờ lưới) khi chờ quá ngưỡng này, để truy vấn nhanh không nháy. */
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
