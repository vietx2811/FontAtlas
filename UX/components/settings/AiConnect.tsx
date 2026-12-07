import { useEffect, useRef, useState } from 'react';
import { CmdError, type Api, type AiActionDto, type AiAppIdDto, type AiAppStatusDto, type AiPreviewDto, type AiStatusDto, type SettingsDto } from '../../api';
import { hasKey, t, type I18nKey } from '../../i18n';
import { Modal } from '../Modal';
import { Icon, type IconName } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { AiActivationLog } from './AiActivationLog';
import { AiShareFiles } from './AiShareFiles';
import { termName, TermTip } from '../ui/terms';

/** Đã đọc thông báo trách nhiệm (lần nối đầu tiên). */
export const AI_NOTICE_KEY = 'ui.ai.notice_ack';

type Status = AiStatusDto | 'unsupported';
const STATUS_ICON: Record<Status, IconName> = { connected: 'check', not_connected: 'plus', needs_relink: 'link', foreign_entry: 'lock', unreadable: 'doc', not_installed: 'minus', unsupported: 'minus' };
const WARN: ReadonlySet<Status> = new Set(['needs_relink', 'foreign_entry', 'unreadable']);
const MARK: Record<AiAppIdDto | 'chatgpt_web', string> = { claude_desktop: 'CD', claude_code: 'CC', cursor: 'Cu', codex: 'Cx', chatgpt_web: 'GPT' };

const codeOf = (e: unknown): string => (e instanceof CmdError ? e.code : 'internal');
const errLabel = (code: string): string => { const k = `ai.err.${code}`; return hasKey(k) ? t(k) : t('ai.err.other', { code }); };
const errTip = (code: string): string | null => { const k = `ai.err.${code}.tip`; return hasKey(k) ? t(k) : null; };
const backupOf = (e: unknown): string | null => {
  const d = e instanceof CmdError ? (e.detail as { backupPath?: unknown } | undefined) : undefined;
  return typeof d?.backupPath === 'string' ? d.backupPath : null;
};

type RowNote = { kind: 'done'; action: AiActionDto; backup: string | null } | { kind: 'error'; code: string; backup: string | null };
type Pending = { app: AiAppStatusDto; preview: AiPreviewDto; relink: boolean; changed: boolean; firstTime: boolean };

/** Chip «Beta» của tính năng Kết nối AI — dùng cạnh tiêu đề mục và trong nav Settings. */
export function BetaChip({ focusable = true }: { focusable?: boolean }): React.JSX.Element {
  const tip = t('ai.beta.tip');
  return (
    <Tooltip label={tip}>
      <span className="fa-badge fa-ai-beta" data-testid="ai-beta" tabIndex={focusable ? 0 : undefined} aria-label={focusable ? `${t('ai.beta')}. ${tip}` : undefined} aria-hidden={focusable ? undefined : true}>{t('ai.beta')}</span>
    </Tooltip>
  );
}

function StatusBadge({ status, app }: { status: Status; app: string }): React.JSX.Element {
  const label = t(`ai.status.${status}` as I18nKey);
  const tip = t(`ai.tip.${status}` as I18nKey, { app });
  return (
    <Tooltip label={tip}>
      <span className="fa-ai-status" data-testid="ai-status" data-status={status} data-tone={status === 'connected' ? 'ok' : WARN.has(status) ? 'warn' : 'idle'} tabIndex={0} aria-label={`${label}. ${tip}`}>
        <Icon name={STATUS_ICON[status]} size={14} /><span>{label}</span>
      </span>
    </Tooltip>
  );
}

/** Tên thuật ngữ (tiếng Anh, bảng chung) kèm tooltip giải thích. */
function Word({ term }: { term: string }): React.JSX.Element {
  return <TermTip term={term}><span data-term={term} tabIndex={0} className="fa-termword">{termName(term)}</span></TermTip>;
}

type Props = { api: Api; s: SettingsDto; patch(p: Partial<SettingsDto>): Promise<void>;
  /** Bước "Kết nối AI" của hướng dẫn: chỉ dò + nối (không công tắc, không nhật ký), chỉ liệt kê app đã cài; không thấy app nào thì cho chép cấu hình. */
  onboarding?: boolean };

/** Settings → Kết nối AI (thiết kế docs/team/plans/2026-12-01-ai-connect-design.md). Chỉ gửi id app, hành động, token. */
export function AiConnect({ api, s, patch, onboarding = false }: Props): React.JSX.Element {
  const [apps, setApps] = useState<AiAppStatusDto[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Partial<Record<AiAppIdDto, RowNote>>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const alive = useRef(true);
  const running = useRef(false); // một lệnh một lúc, chống bấm đôi
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const read = async () => {
    try { const list = await api.aiAppsStatus(); if (alive.current) { setApps(list); setLoadError(null); } }
    catch (e) { if (alive.current) { setApps(null); setLoadError(codeOf(e)); } }
  };
  const scan = async () => {
    if (running.current) return;
    running.current = true; setScanning(true); setNotes({});
    await read();
    running.current = false; if (alive.current) setScanning(false);
  };
  const note = (id: AiAppIdDto, n: RowNote | undefined) => setNotes(prev => ({ ...prev, [id]: n }));

  const ask = async (app: AiAppStatusDto, action: AiActionDto, changed = false) => {
    const relink = action === 'connect' && app.status === 'needs_relink';
    const preview = await api.aiConnectPreview(app.id, action);
    const firstTime = action === 'connect' && (await api.getSetting(AI_NOTICE_KEY).catch(() => null)) !== '1';
    if (alive.current) setPending({ app, preview, relink, changed, firstTime });
  };
  const open = async (app: AiAppStatusDto, action: AiActionDto) => {
    if (running.current) return;
    running.current = true; setBusy(true); note(app.id, undefined);
    try { await ask(app, action); }
    catch (e) { if (alive.current) note(app.id, { kind: 'error', code: codeOf(e), backup: null }); await read(); }
    finally { running.current = false; if (alive.current) setBusy(false); }
  };
  const apply = async (p: Pending) => {
    if (running.current) return;
    running.current = true; setBusy(true);
    const { app, preview } = p;
    try {
      const r = await api.aiConnectApply(preview.token);
      if (p.firstTime) await api.setSetting(AI_NOTICE_KEY, '1').catch(() => undefined);
      if (!alive.current) return;
      setPending(null);
      note(app.id, { kind: 'done', action: preview.action, backup: r.backupPath });
      setLive(t(`ai.done.${preview.action}`, { app: app.name }));
      await read();
    } catch (e) {
      const code = codeOf(e);
      if (!alive.current) return;
      // File đổi giữa xem trước và xác nhận: quay lại bước xác nhận với bản xem trước mới.
      if (code === 'changed' || code === 'bad_token') {
        // Đọc lại trạng thái TRƯỚC: hộp mới phải nói đúng việc apply sẽ làm (thêm mới / sửa mục có sẵn).
        try {
          const list = await api.aiAppsStatus();
          if (alive.current) setApps(list);
          await ask(list.find(a => a.id === app.id) ?? app, preview.action, true);
          return;
        }
        catch (again) { if (alive.current) { setPending(null); note(app.id, { kind: 'error', code: codeOf(again), backup: backupOf(e) }); await read(); } return; }
      }
      setPending(null);
      note(app.id, { kind: 'error', code, backup: backupOf(e) });
      await read();
    } finally { running.current = false; if (alive.current) setBusy(false); }
  };

  const button = (app: AiAppStatusDto, action: AiActionDto, label: 'ai.connect' | 'ai.relink' | 'ai.disconnect' | 'onb.o8.connect') => (
    <button type="button" data-testid={`ai-${action}`} aria-label={t(`${label}.aria`, { app: app.name })} aria-disabled={busy || scanning || undefined}
      onClick={() => { if (!busy && !scanning) void open(app, action); }}>{t(label)}</button>
  );

  const rowNote = (app: AiAppStatusDto): React.ReactNode => {
    const n = notes[app.id];
    if (!n) return null;
    const backup = n.backup ? t('ai.backupAt', { path: n.backup }) : null;
    if (n.kind === 'done') {
      return (
        <p className="fa-ai-note" data-testid="ai-restart">
          {t(app.id === 'claude_code' ? 'ai.newSession' : 'ai.restart', { app: app.name })}
          {backup && <NoteMark inline kind="info" text={backup} testId="ai-backup" />}
        </p>
      );
    }
    const detail = [errTip(n.code), backup].filter(Boolean).join(' ');
    return (
      <p className="fa-ai-note" role="alert" data-testid="ai-row-error" data-code={n.code}>
        {errLabel(n.code)}{detail && <NoteMark inline kind="warn" text={detail} />}
      </p>
    );
  };

  const shown = onboarding ? apps?.filter(a => a.status !== 'not_installed') : apps;

  return (
    <div className="fa-ai" data-testid="ai-connect">
      {!onboarding && <p className="fa-set-note">{t('ai.intro')} <Word term="mcp" /> · <Word term="server" /></p>}
      <div role="status" aria-live="polite" className="fa-sr-only" data-testid="ai-live">{live}</div>
      <div className="fa-set-bar">
        <button type="button" data-testid="ai-scan" aria-disabled={scanning || busy || undefined} onClick={() => { if (!scanning && !busy) void scan(); }}>
          {scanning ? t('ai.scanning') : apps ? t('ai.rescan') : t(onboarding ? 'onb.o8.find' : 'ai.scan')}
        </button>
      </div>
      {loadError && (
        <p className="fa-set-note" role="alert" data-testid="ai-load-error" data-code={loadError}>
          {loadError === 'isolated_build' ? t('ai.isolated') : <>{t('ai.loadFail')} {errLabel(loadError)}</>}
          {loadError === 'isolated_build' && <> <NoteMark inline kind="info" text={t('ai.isolated.tip')} /></>}
        </p>
      )}
      {onboarding && shown?.length === 0 && <CopyConfig api={api} />}
      {shown && shown.length > 0 && (
        <ul className="fa-ai-apps" aria-label={t('ai.apps')}>
          {shown.map(app => (
            <li key={app.id} data-testid="ai-app" data-app={app.id} data-missing={app.status === 'not_installed' || undefined}>
              <span className="fa-ai-mark" aria-hidden>{MARK[app.id]}</span>
              <span className="fa-ai-name">
                <b>{app.name}</b>
                {app.configPath && <Tooltip label={app.configPath}><small tabIndex={0}>{app.configPath}</small></Tooltip>}
              </span>
              <StatusBadge status={app.status} app={app.name} />
              <span className="fa-ai-actions">
                {app.status === 'not_connected' && button(app, 'connect', onboarding ? 'onb.o8.connect' : 'ai.connect')}
                {app.status === 'needs_relink' && button(app, 'connect', 'ai.relink')}
                {(app.status === 'connected' || app.status === 'needs_relink') && button(app, 'disconnect', 'ai.disconnect')}
              </span>
              {rowNote(app)}
            </li>
          ))}
          {!onboarding && <li data-testid="ai-app" data-app="chatgpt_web" data-missing>
            <span className="fa-ai-mark" aria-hidden>{MARK.chatgpt_web}</span>
            <span className="fa-ai-name"><b>{t('ai.web')}</b></span>
            <StatusBadge status="unsupported" app={t('ai.web')} />
            <span className="fa-ai-actions" />
          </li>}
        </ul>
      )}
      {!onboarding && <>
      <fieldset className="fa-ai-share" data-testid="ai-share">
        <legend>{t('ai.share')}</legend>
        {([
          ['read', 'aiMcpRead'], ['cases', 'aiMcpCases'], ['open', 'aiMcpOpenOnly'], ['preview', 'aiMcpPreviews'],
        ] as const).map(([k, field]) => (
          <div className="fa-set-row" key={k}>
            <span>{t(`ai.share.${k}`)}<small className="fa-auto-sub" id={`ai-share-${k}`}>{t(`ai.share.${k}.note`)}{k === 'open' && <> {t('ai.share.open.kinds')} <Word term="ofl" /> / <Word term="apache" /></>}</small></span>
            <button type="button" role="switch" className="fa-switch" data-testid={`ai-share-${k}-switch`} aria-checked={s[field]} aria-label={t(`ai.share.${k}`)} aria-describedby={`ai-share-${k}`}
              onClick={() => { setSaveFailed(false); patch({ [field]: !s[field] }).catch(() => { if (alive.current) setSaveFailed(true); }); }} />
          </div>
        ))}
        {saveFailed && <p className="fa-ai-warn" role="alert" data-testid="ai-save-error">{t('ai.share.saveFail')}</p>}
      </fieldset>
      <AiActivationLog api={api} s={s} patch={patch} />
      <AiShareFiles api={api} s={s} patch={patch} />
      </>}
      {pending && <Confirm p={pending} busy={busy} onCancel={() => { if (!running.current) setPending(null); }} onConfirm={() => void apply(pending)} />}
    </div>
  );
}

/** Không thấy app AI nào: đưa khối cấu hình MCP để người dùng tự dán. Không ghi file nào. */
function CopyConfig({ api }: { api: Api }): React.JSX.Element {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    api.aiConfigSnippet().then(v => { if (alive) setText(v); }, e => { if (alive) setError(codeOf(e)); });
    return () => { alive = false; };
  }, [api]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text ?? ''); setCopied(true); }
    catch { setCopied(false); }
  };
  return (
    <div data-testid="ai-copy">
      <p className="fa-set-note">{t(error ? 'onb.o8.noneBare' : 'onb.o8.none')}</p>
      {error && <p className="fa-set-note" role="alert" data-testid="ai-copy-error">{errLabel(error)}</p>}
      {text && (
        <>
          <pre className="fa-ai-code" tabIndex={0}>{text}</pre>
          <div className="fa-set-bar"><button type="button" onClick={() => void copy()}>{t('onb.o8.copy')}</button></div>
          {copied !== null && <p className="fa-set-note" role="status">{t(copied ? 'onb.o8.copied' : 'onb.o8.copyFail')}</p>}
        </>
      )}
    </div>
  );
}

function Confirm({ p, busy, onCancel, onConfirm }: { p: Pending; busy: boolean; onCancel(): void; onConfirm(): void }): React.JSX.Element {
  const { app, preview, relink, changed, firstTime } = p;
  const verb = preview.action === 'disconnect' ? 'disconnect' : relink ? 'relink' : 'connect';
  const cli = preview.method === 'cli';
  return (
    <Modal title={t(`ai.dlg.${verb}`, { app: app.name })} onClose={onCancel} className="fa-ai-modal">
      {changed && <p className="fa-ai-warn" role="alert" data-testid="ai-changed">{t('ai.dlg.changed')}</p>}
      <p className="fa-ai-h">{t(cli ? 'ai.dlg.cli' : 'ai.dlg.file')} <Word term={cli ? 'cli' : 'config'} /></p>
      <pre className="fa-ai-code" data-testid="ai-target" tabIndex={0}>{preview.target}</pre>
      {cli && app.configPath && <p className="fa-set-note">{t('ai.dlg.cliFile', { path: app.configPath })}</p>}
      <p className="fa-ai-h">{t(preview.action === 'disconnect' ? 'ai.dlg.remove' : relink ? 'ai.dlg.update' : 'ai.dlg.add')}</p>
      <pre className="fa-ai-code" data-testid="ai-addition" tabIndex={0}>{preview.addition}</pre>
      {(verb === 'disconnect' || (verb === 'relink' && cli)) && <p className="fa-set-note" data-testid="ai-lost">{t('ai.dlg.lost')}</p>}
      <p className="fa-set-note" data-testid="ai-backup-line">{t(preview.willBackup ? 'ai.dlg.backup' : 'ai.dlg.noBackup')}</p>
      {firstTime && (
        <div className="fa-ai-notice" data-testid="ai-notice">
          <b>{t('ai.notice.title')}</b>
          <p>{t('ai.notice.body')}</p>
        </div>
      )}
      <div className="fa-modal-actions">
        <button type="button" data-testid="ai-cancel" onClick={onCancel}>{t('ai.cancel')}</button>
        <button type="button" className="primary" data-testid="ai-confirm" aria-disabled={busy || undefined} onClick={() => { if (!busy) onConfirm(); }}>
          {busy ? t('ai.dlg.working') : t(verb === 'disconnect' ? 'ai.disconnect' : verb === 'relink' ? 'ai.relink' : 'ai.connect')}
        </button>
      </div>
    </Modal>
  );
}
