import { useEffect, useState } from 'react';
import type { Api, BootStatusDto } from '../../api';
import { useNoticeStore } from '../../store/notices';
import { markAllReady, markReady } from '../../store/readiness';
import { needsOnboarding } from '../../store/onboarding';
import { Onboarding } from '../onboarding/Onboarding';
import './boot.css';
import { t, initLocale, hasChosenThisSession } from '../../i18n';

const phaseText = (phase: string): string => ({ starting: t('boot.starting'), scanning: t('boot.scanning'), indexing: t('boot.indexing'), activation: t('boot.activation') } as Record<string, string>)[phase] ?? t('boot.default');

type Gate = { kind: 'loading'; phase: string } | { kind: 'failed'; code: string; message: string; backup: string | null; backupDir: string | null } | { kind: 'onboarding' } | { kind: 'ready' };

/** Cổng khởi động: chờ backend `ready`, báo lỗi nếu không mở được, rồi onboarding (lần đầu) trước khi vào thư viện. */
export function BootGate({ api, children }: { api: Api; children: React.ReactNode }): React.JSX.Element {
  const [gate, setGate] = useState<Gate>({ kind: 'loading', phase: 'starting' });

  useEffect(() => {
    let alive = true; let off: (() => void) | undefined; let announced = false;
    const fail = (b: BootStatusDto | null, e?: Error) => alive && setGate({ kind: 'failed', code: b?.storeError?.code ?? 'internal', message: b?.storeError?.message ?? e?.message ?? t('boot.unknownReason'), backup: b?.userBackup ?? null, backupDir: b?.backupDir ?? null });
    const advance = async (b: BootStatusDto) => {
      if (!alive) return;
      if (b.phase === 'failed') return fail(b);
      if (b.phase !== 'ready') { setGate({ kind: 'loading', phase: b.phase }); return; }
      if (b.libraryRecreated && !announced) {
        announced = true;
        useNoticeStore.getState().push({ kind: 'info', text: t('boot.recreated') });
      }
      // Backend đã sẵn sàng: đọc lại ngôn ngữ đã lưu (lần vẽ đầu có thể đã dùng ngôn ngữ hệ thống). Không ghi đè lựa chọn vừa làm trong phiên.
      void api.getSettings().then(s => { if (alive && !hasChosenThisSession()) initLocale(s.uiLang); }, () => {}).finally(() => markReady('settings'));
      const ob = await api.onboardingState();
      if (alive) setGate(needsOnboarding(ob) || (import.meta.env.DEV && /[#&]ob=/.test(location.hash)) ? { kind: 'onboarding' } : { kind: 'ready' });
    };
    (async () => {
      off = await api.bootSubscribe(e => {
        if (e.type === 'phase') {
          if (e.phase === 'ready' || e.phase === 'failed') void api.startupStatus().then(advance, err => fail(null, err)); // lấy đủ chi tiết (libraryRecreated, storeError…)
          else setGate(g => (g.kind === 'loading' ? { kind: 'loading', phase: e.phase } : g)); // pha đến muộn không kéo cổng đã sẵn sàng/onboarding/lỗi về "đang tải"
        }
        else if (e.type === 'failed') {
          const fromEvent = () => { if (alive) setGate({ kind: 'failed', code: e.error.code, message: e.error.message, backup: null, backupDir: null }); };
          fromEvent(); // hiện ngay; sau đó lấy đủ chi tiết (thư mục sao lưu)
          void api.startupStatus().then(b => (b.phase === 'failed' ? advance(b) : undefined), fromEvent);
        }
      }, 'boot.gate');
      await advance(await api.startupStatus());
    })().catch(e => fail(null, e));
    return () => { alive = false; off?.(); };
  }, [api]);

  const noLibrary = gate.kind === 'onboarding' || gate.kind === 'failed';
  useEffect(() => { if (noLibrary) markAllReady(); }, [noLibrary]);

  if (gate.kind === 'ready') return <>{children}</>;
  if (gate.kind === 'onboarding') return <Onboarding api={api} onDone={() => setGate({ kind: 'ready' })} />;
  if (gate.kind === 'failed' && gate.code === 'newer_schema') return <NewerLibrary api={api} gate={gate} />;
  if (gate.kind === 'failed') {
    return (
      <div className="fa-boot" role="alert">
        <h1>{t('boot.failTitle')}</h1>
        <p><code>{gate.code}</code> · {gate.message}</p>
        {gate.backup && <p>{t('boot.backup')} <code>{gate.backup}</code>.</p>}
        <button type="button" onClick={() => location.reload()}>{t('boot.retry')}</button>
      </div>
    );
  }
  return <div className="fa-boot" role="status"><p>{phaseText(gate.phase)}</p></div>;
}

/** Thư viện do bản app mới hơn tạo: nói bằng lời thường + cách xử lý; mã lỗi nằm trong phần thu gọn. App vẫn từ chối mở như cũ. */
function NewerLibrary({ api, gate }: { api: Api; gate: { code: string; message: string; backupDir: string | null } }): React.JSX.Element {
  const [openFailed, setOpenFailed] = useState(false);
  return (
    <div className="fa-boot" role="alert">
      <h1>{t('boot.newer.title')}</h1>
      <p>{t('boot.newer.body')}</p>
      {gate.backupDir && <p>{t('boot.newer.orRestore')}</p>}
      <div className="fa-boot-actions">
        <button type="button" onClick={() => location.reload()}>{t('boot.retry')}</button>
        {gate.backupDir && <button type="button" className="fa-boot-second" onClick={() => { setOpenFailed(false); api.revealBackups().catch(() => setOpenFailed(true)); }}>{t('boot.newer.open')}</button>}
      </div>
      {openFailed && <p>{t('boot.newer.openFail')}</p>}
      <details>
        <summary>{t('boot.details')}</summary>
        {gate.backupDir && <p>{t('boot.newer.restore')} <code>{gate.backupDir}</code></p>}
        <p><code>{gate.code}</code> · {gate.message}</p>
      </details>
    </div>
  );
}
