import { useCallback, useEffect, useRef, useState } from 'react';
import { CmdError, type Api, type SettingsDto } from '../../api';
import { aiActivateOn, type AiLogEntry, type AiSkipCode } from '../../api/aiActivation';
import { formatDate, formatNumber, hasKey, t } from '../../i18n';
import { Modal } from '../Modal';
import { NoteMark } from '../ui/noteMark';
import { undoErrorKey } from './AiActivationToasts';

const PAGE = 20;
const when = (sec: number): string => formatDate(sec * 1000, { dateStyle: 'medium', timeStyle: 'short' });
const skipText = (c: AiSkipCode | string): string => (hasKey(`ai.skip.${c}`) ? t(`ai.skip.${c}` as 'ai.skip.rate_limited') : c);

/** Settings → Kết nối AI: công tắc "Cho AI bật/tắt font" (mặc định bật) + Nhật ký 30 ngày (chỉ số lượng, không tên font, không đường dẫn). */
/** Báo cho bảng nhật ký gửi (AiShareFiles) nạp lại sau khi xoá nhật ký. */
export const AI_LOG_CLEARED = 'fa-ai-log-cleared';

export function AiActivationLog({ api, s, patch }: { api: Api; s: SettingsDto; patch(p: Partial<SettingsDto>): Promise<void> }): React.JSX.Element {
  const on = aiActivateOn(s);
  const [saveFailed, setSaveFailed] = useState(false);
  const [rows, setRows] = useState<AiLogEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [shareRows, setShareRows] = useState(0);
  const [unsupported, setUnsupported] = useState(false);
  const [busy, setBusy] = useState<number | 'clear' | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async (offset = 0) => {
    try {
      const p = await api.listAiLog(offset, PAGE);
      const sh = await api.listAiShareLog(1).then(r => r.length, () => 0);
      if (!alive.current) return;
      setShareRows(sh);
      setUnsupported(false); setTotal(p.total); setRows(prev => (offset === 0 || !prev ? p.entries : [...prev, ...p.entries]));
    } catch (e) { if (alive.current) { if (e instanceof CmdError && e.code === 'unsupported') setUnsupported(true); else setErr('ai.act.log.loadFail'); } }
  }, [api]);
  useEffect(() => {
    void load();
  }, [api, load]);
  // AI bật/tắt font trong lúc Cài đặt đang mở: nạp lại trang đầu (không nạp chồng: đang nạp thì chỉ đánh dấu nạp lại một lần sau).
  useEffect(() => {
    let live = true; let off: (() => void) | undefined; let running = false; let again = false;
    const refresh = async (): Promise<void> => {
      if (running) { again = true; return; }
      running = true;
      try { do { again = false; await load(); } while (again && live); } finally { running = false; }
    };
    void api.aiActivationSubscribe(() => { if (live) void refresh(); }).then(u => { if (live) off = u; else u(); }).catch(() => undefined);
    return () => { live = false; off?.(); };
  }, [api, load]);

  const toggle = () => {
    setSaveFailed(false);
    patch({ aiMcpActivate: !on } as Partial<SettingsDto>).catch(() => { if (alive.current) setSaveFailed(true); });
  };
  const undo = async (id: number) => {
    if (busy !== null) return;
    setBusy(id); setErr(null);
    try { await api.undoAiActivation(id); await load(); } catch (e) { if (alive.current) setErr(undoErrorKey(e)); await load(); } finally { if (alive.current) setBusy(null); }
  };
  const clear = async () => {
    if (busy !== null) return;
    setConfirmClear(false); setBusy('clear'); setErr(null);
    try { await api.clearAiLog(); await load(); window.dispatchEvent(new Event(AI_LOG_CLEARED)); } catch { if (alive.current) setErr('ai.act.log.clearFail'); } finally { if (alive.current) setBusy(null); }
  };

  return (
    <fieldset className="fa-ai-share fa-ai-act" data-testid="ai-activate">
      <legend>{t('ai.act')}</legend>
      <div className="fa-set-row">
        <span>{t('ai.act.switch')}<small className="fa-auto-sub" id="ai-act-note">{t('ai.act.note', { n: 50, m: 200 })}</small></span>
        <button type="button" role="switch" className="fa-switch" data-testid="ai-activate-switch" aria-checked={on} aria-label={t('ai.act.switch')} aria-describedby="ai-act-note" onClick={toggle} />
      </div>
      {saveFailed && <p className="fa-ai-warn" role="alert" data-testid="ai-activate-error">{t('ai.share.saveFail')}</p>}
      {!unsupported && (
        <div className="fa-ai-log" data-testid="ai-log">
          <div className="fa-set-bar">
            <b>{t('ai.act.log')}</b>
            <NoteMark inline kind="info" text={t('ai.act.log.tip')} />
            <button type="button" data-testid="ai-log-clear" aria-disabled={!(rows?.length || shareRows) || busy !== null || undefined} onClick={() => { if ((rows?.length || shareRows) && busy === null) setConfirmClear(true); }}>{t('ai.act.log.clear')}</button>
          </div>
          {err && <p className="fa-ai-warn" role="alert" data-testid="ai-log-error">{t(err as ReturnType<typeof undoErrorKey>)}</p>}
          {rows && rows.length === 0 && <p className="fa-set-note" data-testid="ai-log-empty">{t('ai.act.log.empty')}</p>}
          {rows && rows.length > 0 && (
            <table className="fa-ai-logtable">
              <thead><tr><th>{t('ai.act.col.time')}</th><th>{t('ai.act.col.app')}</th><th>{t('ai.act.col.action')}</th><th>{t('ai.act.col.count')}</th><th>{t('ai.act.col.result')}</th><th /></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} data-testid="ai-log-row" data-undone={r.undone || undefined}>
                    <td>{when(r.at)}</td>
                    <td>{r.app}</td>
                    <td>{t(r.action === 'activate' ? 'ai.act.on' : 'ai.act.off')}</td>
                    <td>{formatNumber(r.done)}</td>
                    <td>
                      {r.skipped > 0 && <span data-testid="ai-log-skipped">{t('ai.act.toast.skipped', { n: r.skipped })}{r.skipCodes.length > 0 && <NoteMark inline kind="warn" text={[...new Set(r.skipCodes)].map(skipText).join('\n')} />}</span>}
                      {r.failed > 0 && <span data-testid="ai-log-failed"> {t('ai.act.toast.failed', { n: r.failed })}</span>}
                      {r.skipped === 0 && r.failed === 0 && <span aria-label={t('ai.act.ok')}>✓</span>}
                    </td>
                    <td>{r.undone ? <small data-testid="ai-log-undone">{t('ai.act.undone')}</small> : r.canUndo && <button type="button" data-testid="ai-log-undo" aria-disabled={busy !== null || undefined} onClick={() => void undo(r.id)}>{t('ai.act.undo')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows && rows.length < total && <button type="button" data-testid="ai-log-more" onClick={() => void load(rows.length)}>{t('ai.act.log.more', { n: total - rows.length })}</button>}
        </div>
      )}
      {confirmClear && (
        <Modal title={t('ai.act.log.clear.title')} onClose={() => setConfirmClear(false)} className="fa-ai-modal">
          <p data-testid="ai-log-clear-note">{t('ai.act.log.clear.body')}</p>
          <div className="fa-modal-actions">
            <button type="button" data-testid="ai-log-clear-cancel" onClick={() => setConfirmClear(false)}>{t('ai.cancel')}</button>
            <button type="button" className="primary danger" data-testid="ai-log-clear-confirm" onClick={() => void clear()}>{t('ai.act.log.clear.ok')}</button>
          </div>
        </Modal>
      )}
    </fieldset>
  );
}
