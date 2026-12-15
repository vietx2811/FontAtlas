import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import { useScanStore } from '../../store/scan';
import { useUiStore, type View } from '../../store/ui';

/** Nếu `view` là một Smart Set thì trả id + tên của nó, ngược lại null. Cập nhật khi thư viện/quét đổi. */
export function useSmartSetOf(api: Api, view: View): { id: number; name: string } | null {
  const libraryRev = useUiStore(s => s.libraryRev);
  const scanVersion = useScanStore(s => s.version);
  const [out, setOut] = useState<{ id: number; name: string } | null>(null);
  useEffect(() => {
    if (!view.startsWith('col:')) { setOut(null); return; }
    const id = Number(view.slice(4));
    let alive = true;
    api.listCollections().then(cs => { const c = cs.find(x => x.id === id); if (alive) setOut(c?.smart ? { id: c.id, name: c.name } : null); }, () => { if (alive) setOut(null); });
    return () => { alive = false; };
  }, [api, view, libraryRev, scanVersion]);
  return out;
}
