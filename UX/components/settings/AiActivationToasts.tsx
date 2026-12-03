import { useEffect } from 'react';
import type { Api } from '../../api';
import type { AiActivationEvent } from '../../api/aiActivation';
import { CmdError } from '../../api';
import { t } from '../../i18n';
import { useNoticeStore, type NoticeStore } from '../../store/notices';

/** Toast không chặn khi AI vừa bật/tắt font: "Claude vừa bật 3 font" + Hoàn tác tới `undoUntil` (sau đó hoàn tác từ Nhật ký). */
export function aiActivationText(e: Pick<AiActivationEvent, 'app' | 'action' | 'done' | 'skipped' | 'failed'>): string {
  const base = t(e.action === 'activate' ? 'ai.act.toast.on' : 'ai.act.toast.off', { app: e.app, n: e.done });
  const more = [e.skipped > 0 ? t('ai.act.toast.skipped', { n: e.skipped }) : '', e.failed > 0 ? t('ai.act.toast.failed', { n: e.failed }) : ''].filter(Boolean).join(', ');
  return more ? `${base} (${more})` : base;
}

/** Lỗi hoàn tác → khoá chuỗi: đã hoàn tác rồi / hoàn tác được một phần / app đang bận / lỗi chung. */
export function undoErrorKey(e: unknown): 'ai.act.undo.done' | 'ai.act.undo.partial' | 'ai.act.undo.busy' | 'ai.act.undo.fail' {
  const code = e instanceof CmdError ? e.code : '';
  return code === 'already_undone' ? 'ai.act.undo.done' : code === 'undo_partial' ? 'ai.act.undo.partial' : code === 'app_busy' ? 'ai.act.undo.busy' : 'ai.act.undo.fail';
}

export function AiActivationToasts({ api, store = useNoticeStore, now = () => Date.now() }: { api: Api; store?: NoticeStore; now?: () => number }): null {
  useEffect(() => {
    let off: (() => void) | undefined; let alive = true;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const show = (e: AiActivationEvent) => {
      if (e.done + e.skipped + e.failed === 0) return;
      const left = Math.max(0, e.undoUntil * 1000 - now());
      const key = `ai-act-${e.logId}`;
      const undo = e.done > 0 && left > 0;
      store.getState().push({
        kind: e.failed > 0 && e.done === 0 ? 'error' : 'info', key, text: aiActivationText(e), ttlMs: undo ? left : undefined,
        action: undo ? { label: t('ai.act.undo'), run: () => { void api.undoAiActivation(e.logId).catch(err => store.getState().push({ kind: 'error', text: t(undoErrorKey(err)) })); } } : undefined,
      });
      if (undo) timers.add(setTimeout(() => store.getState().dismissKey(key), left));
    };
    void api.aiActivationSubscribe(show).then(u => { if (alive) off = u; else u(); }).catch(() => undefined);
    return () => { alive = false; off?.(); timers.forEach(clearTimeout); };
  }, [api, store, now]);
  return null;
}
