// Chữ mẫu thu thành một nút "Aa" ở góc dưới phải lưới; popover: gõ chữ, chọn mẫu, cỡ chữ.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useUiStore } from '../../store/ui';
import './composer.css';
import { Tooltip } from '../ui/Tooltip';
import { t, type I18nKey } from '../../i18n';
import { SAMPLE_PRESETS, defaultSample, isDefaultSample } from '../../i18n/sample';
import { SAMPLE_SETS, sampleSetById, sampleSetOf, type SampleSetId } from '../../i18n/sampleSets';
import { getLocale } from '../../i18n';

export const COMPOSER_INSET = 64; // khoảng chừa ở đáy lưới để thẻ cuối không bị nút nổi che
export const SAMPLE_KEY = 'fa.sample';
export const SAMPLE_SET_KEY = 'fa.sampleSet';
const AA = 'Aa';
const IBEAM = (
  <svg width="14" height="20" viewBox="0 0 14 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
    <path d="M3 2.2c2.4 0 4 .9 4 2.8v10c0 1.9-1.6 2.8-4 2.8M11 2.2c-2.4 0-4 .9-4 2.8m0 10c0 1.9 1.6 2.8 4 2.8M4.8 10h4.4" />
  </svg>
);

/** Nhớ chữ mẫu người dùng chọn/gõ; chữ mặc định thì không lưu (để còn đổi theo ngôn ngữ giao diện). */
function useRememberedSample(): void {
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SAMPLE_KEY);
      if (saved !== null && isDefaultSample(useUiStore.getState().sample)) useUiStore.getState().setSample(saved);
    } catch { /* không đọc được thì dùng mặc định */ }
    return useUiStore.subscribe((s, prev) => {
      if (s.sample === prev.sample) return;
      try { if (isDefaultSample(s.sample)) localStorage.removeItem(SAMPLE_KEY); else localStorage.setItem(SAMPLE_KEY, s.sample); } catch { /* chỉ giữ trong phiên */ }
    });
  }, []);
}

/** Bộ ngôn ngữ chọn gần nhất: nhớ qua các lần mở; chưa chọn thì theo chữ mẫu đang dùng, rồi theo ngôn ngữ giao diện. */
function useSampleSet(sample: string): [SampleSetId, (id: SampleSetId) => void] {
  const [saved, setSaved] = useState<string | null>(() => { try { return localStorage.getItem(SAMPLE_SET_KEY); } catch { return null; } });
  const id = sampleSetOf(sample)?.id ?? sampleSetById(saved)?.id ?? (getLocale() === 'vi' ? 'vi' : 'en');
  const pick = useCallback((next: SampleSetId) => { setSaved(next); try { localStorage.setItem(SAMPLE_SET_KEY, next); } catch { /* chỉ giữ trong phiên */ } }, []);
  return [id, pick];
}

export function SampleComposer(): React.JSX.Element {
  useRememberedSample();
  const sample = useUiStore(s => s.sample);
  const size = useUiStore(s => s.sampleSize);
  const setSample = useUiStore(s => s.setSample);
  const setSize = useUiStore(s => s.setSampleSize);
  const [setId, pickSet] = useSampleSet(sample);
  const set = sampleSetById(setId) ?? SAMPLE_SETS[0];
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const close = useCallback((refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus(); }, []);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    const down = (e: PointerEvent) => { const el = e.target as Element; if (!root.current?.contains(el) && !el.closest?.('[role=tooltip]')) close(false); };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open, close]);

  return (
    <div ref={root} className="fa-composer" onKeyDown={e => { if (open && e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); close(true); } }}>
      {open && (
        <div className="fa-composer-pop" role="dialog" aria-label={t('sample.group')} data-testid="sample-pop">
          <input ref={field} type="text" dir="auto" value={sample} autoComplete="off" aria-label={t('sample.group')} onChange={e => setSample(e.target.value)} />
          <ul className="fa-presets">
            {(['line', 'para'] as const).map(k => (
              <li key={k}><button type="button" aria-pressed={sample === set[k]} data-testid={`sample-set-${k}`} onClick={() => setSample(set[k])}>
                <span>{t(`sample.p.${k}` as I18nKey)}</span><small dir={set.dir} lang={set.lang}>{set[k]}</small>
              </button></li>
            ))}
            {SAMPLE_PRESETS.map(p => {
              const on = sample === p.text;
              return (
                <li key={p.id}><button type="button" aria-pressed={on} data-testid={`sample-${p.id}`} onClick={() => setSample(p.text)}>
                  <span>{t(`sample.p.${p.id}` as I18nKey)}</span><small dir="auto">{p.text}</small>
                </button></li>
              );
            })}
            <li><button type="button" aria-pressed={isDefaultSample(sample)} data-testid="sample-default" onClick={() => setSample(defaultSample())}><span>{t('sample.p.default')}</span><small>{defaultSample()}</small></button></li>
          </ul>
          <div className="fa-size" title={t('sample.size', { size })}>
            <span className="a1" aria-hidden="true">A</span>
            <input type="range" min={18} max={72} value={size} aria-label={t('sample.sizeLabel')} onChange={e => setSize(Number(e.target.value))} />
            <span className="a2" aria-hidden="true">A</span>
            <output>{size}</output>
          </div>
        </div>
      )}
      <div className="fa-composer-bar fa-glass" data-open={open || undefined}>
        <select className="fa-composer-lang" data-testid="sample-lang" value={setId} aria-label={t('sample.lang')} tabIndex={0}
          onChange={e => { const next = sampleSetById(e.target.value); if (!next) return; pickSet(next.id); setSample(next.line); }}>
          {SAMPLE_SETS.map(o => <option key={o.id} value={o.id}>{t(`sample.set.${o.id}` as I18nKey)}</option>)}
        </select>
        <Tooltip label={t('sample.group')} disabled={open}>
          <button ref={button} type="button" className="fa-composer-btn" data-testid="sample-open" data-size={size} aria-label={t('sample.group')} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>{IBEAM}{AA}</button>
        </Tooltip>
      </div>
    </div>
  );
}
