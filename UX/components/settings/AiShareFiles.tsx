import { useCallback, useEffect, useRef, useState } from 'react';
import { CmdError, type Api, type SettingsDto } from '../../api';
import type { AiShareEntry } from '../../api/aiActivation';
import { formatDate, formatNumber, hasKey, t } from '../../i18n';
import { Modal } from '../Modal';
import { AI_LOG_CLEARED } from './AiActivationLog';
import { NoteMark } from '../ui/noteMark';

/** Đã đọc cảnh báo giấy phép khi bật gửi đường dẫn/file cho AI (một lần cho cả hai công tắc). */
export const AI_SHARE_NOTICE_KEY = 'ui.ai.share_notice_ack';
/** Mã AI nhận khi bị từ chối (tool lỗi): có chuỗi giải thích `ai.share.err.<mã>`. */
export const AI_SHARE_ERR_CODES = ['font_path_disabled', 'font_file_disabled', 'file_too_large', 'file_missing', 'rate_limited', 'path_unsafe', 'adobe_managed', 'unknown_ref'] as const;

const when = (sec: number): string => formatDate(sec * 1000, { dateStyle: 'medium', timeStyle: 'short' });
const sizeText = (b: number): string => (b < 1024 ? `${formatNumber(b)} B` : b < 1024 * 1024 ? `${formatNumber(Math.round(b / 1024))} KB` : `${formatNumber(Math.round(b / 104857.6) / 10)} MB`);

type SwitchProps = {
  api: Api; s: SettingsDto; patch(p: Partial<SettingsDto>): Promise<void>; k: 'paths' | 'files';
  /** Chữ thay cho mặc định (onboarding). */
  label?: string; note?: React.ReactNode;
  /** Dấu "!" ở góc tiêu đề (motif note-mark). */
  mark?: React.ReactNode; onSaved?(): void; onSaveFailed(failed: boolean): void;
};

/** Một công tắc gửi đường dẫn / file cho AI, kèm cảnh báo giấy phép một lần (chung cho cả hai công tắc, Settings và onboarding). */
export function AiShareSwitch({ api, s, patch, k, label = t(`ai.sf.${k}`), note = t(`ai.sf.${k}.note`), mark, onSaved, onSaveFailed }: SwitchProps): React.JSX.Element {
  const field = k === 'paths' ? 'aiMcpPaths' : 'aiMcpFiles';
  const [ask, setAsk] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const save = (on: boolean) => { onSaveFailed(false); patch({ [field]: on }).then(() => onSaved?.()).catch(() => { if (alive.current) onSaveFailed(true); }); };
  const click = async () => {
    if (s[field]) { save(false); return; } // tắt: không cần xác nhận
    const acked = (await api.getSetting(AI_SHARE_NOTICE_KEY).catch(() => null)) === '1';
    if (!alive.current) return;
    if (acked) save(true); else setAsk(true);
  };
  const confirm = async () => {
    setAsk(false);
    await api.setSetting(AI_SHARE_NOTICE_KEY, '1').catch(() => undefined);
    save(true);
  };

  return (
    <>
      <div className="fa-set-row">
        <span>{mark ? <span className="fa-note-host fa-note-title">{label}{mark}</span> : label}<small className="fa-auto-sub" id={`ai-sf-${k}`}>{note}</small></span>
        <button type="button" role="switch" className="fa-switch" data-testid={`ai-sf-${k}-switch`} aria-checked={s[field]} aria-label={label} aria-describedby={`ai-sf-${k}`} onClick={() => void click()} />
      </div>
      {ask && (
        <Modal title={t('ai.sf.warn.title')} onClose={() => setAsk(false)} className="fa-ai-modal">
          <div className="fa-ai-notice" data-testid="ai-sf-warn">
            <p>{t('ai.sf.warn.body')}</p>
            <p>{t('ai.sf.warn.resp')}</p>
          </div>
          <div className="fa-modal-actions">
            <button type="button" data-testid="ai-sf-cancel" onClick={() => setAsk(false)}>{t('ai.cancel')}</button>
            <button type="button" className="primary" data-testid="ai-sf-confirm" onClick={() => void confirm()}>{t('ai.sf.warn.ok')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Settings → Kết nối AI: hai công tắc gửi ĐƯỜNG DẪN / FILE font cho AI (mặc định TẮT; bật lần đầu có cảnh báo giấy phép) + nhật ký gửi 30 ngày. */
export function AiShareFiles({ api, s, patch }: { api: Api; s: SettingsDto; patch(p: Partial<SettingsDto>): Promise<void> }): React.JSX.Element {
  const [saveFailed, setSaveFailed] = useState(false);
  const [rows, setRows] = useState<AiShareEntry[] | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async () => {
    try { const r = await api.listAiShareLog(50); if (alive.current) { setRows(r); setUnsupported(false); } }
    catch (e) { if (alive.current && e instanceof CmdError && e.code === 'unsupported') setUnsupported(true); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const f = () => void load(); window.addEventListener(AI_LOG_CLEARED, f); return () => window.removeEventListener(AI_LOG_CLEARED, f); }, [load]);

  return (
    <fieldset className="fa-ai-share fa-ai-sharefiles" data-testid="ai-sharefiles">
      <legend>{t('ai.sf')}</legend>
      {(['paths', 'files'] as const).map(k => <AiShareSwitch key={k} api={api} s={s} patch={patch} k={k} onSaved={() => void load()} onSaveFailed={setSaveFailed} />)}
      <p className="fa-set-note" data-testid="ai-sf-adobe">{t('ai.sf.adobe')}</p>
      {saveFailed && <p className="fa-ai-warn" role="alert" data-testid="ai-sf-error">{t('ai.share.saveFail')}</p>}
      <details className="fa-ai-sf-limits" data-testid="ai-sf-limits">
        <summary>{t('ai.sf.limits')}</summary>
        <ul>{AI_SHARE_ERR_CODES.map(c => <li key={c} data-code={c}>{hasKey(`ai.sf.err.${c}`) ? t(`ai.sf.err.${c}` as 'ai.sf.err.file_too_large') : c}</li>)}</ul>
      </details>
      {!unsupported && (
        <div className="fa-ai-log" data-testid="ai-sf-log">
          <div className="fa-set-bar"><b>{t('ai.sf.log')}</b><NoteMark inline kind="info" text={t('ai.sf.log.tip')} /></div>
          {rows && rows.length === 0 && <p className="fa-set-note" data-testid="ai-sf-empty">{t('ai.sf.log.empty')}</p>}
          {rows && rows.length > 0 && (
            <table className="fa-ai-logtable">
              <thead><tr><th>{t('ai.act.col.time')}</th><th>{t('ai.act.col.app')}</th><th>{t('ai.sf.col.kind')}</th><th>{t('ai.sf.col.size')}</th><th>{t('ai.sf.col.license')}</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.at}-${i}`} data-testid="ai-sf-row" data-kind={r.kind}>
                    <td>{when(r.at)}</td><td>{r.app}</td>
                    <td>{t(r.kind === 'file' ? 'ai.sf.kind.file' : r.kind === 'specimen' ? 'ai.sf.kind.specimen' : 'ai.sf.kind.path')}</td>
                    <td>{r.kind === 'path' ? '—' : sizeText(r.bytes)}</td>
                    <td>{r.licenseClass ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </fieldset>
  );
}
