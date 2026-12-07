import { useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { StyleUnavailableDto } from '../../bindings';
import { t } from '../../i18n';
import { Tooltip } from '../ui/Tooltip';

/** Cách ghép gom theo cách người thiết kế nghĩ (bảng của 02). Mỗi id có tên, một câu ngắn, tooltip và hình "Aa Aa". */
export const METHOD_GROUPS = [
  ['family', ['superfamily', 'weight_width']],
  ['contrast', ['contrast', 'display_vs_neutral', 'mono_companion']],
  ['harmony', ['same_structure', 'same_era', 'harmony']],
] as const;
type Method = typeof METHOD_GROUPS[number][1][number];

/** Nút "Cách ghép: …" ở đầu khay; popover thay cho danh sách chọn cũ. */
export function MethodPicker({ api, value, onChange, unavailable }: { api: Api; value: string; onChange(v: string): void; unavailable: readonly StyleUnavailableDto[] }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [noModel, setNoModel] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api.modelStatus().then(s => { if (alive) setNoModel(s.state !== 'ready'); }, () => { if (alive) setNoModel(false); });
    const out = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => { alive = false; document.removeEventListener('pointerdown', out); };
  }, [api, open]);

  const close = () => { setOpen(false); btn.current?.focus(); };
  const why = (id: Method): string | null => {
    if (id !== 'harmony') return null;
    const code = unavailable.find(u => u.style === id)?.code;
    if (code === 'harmony_not_embedded') return t('method.harmony.notEmbedded');
    return code === 'harmony_no_model' || noModel ? t('method.harmony.noModel') : null;
  };
  const option = (id: Method | '') => {
    const off = id ? why(id) : null;
    const name = id ? t(`style.${id}`) : t('method.auto');
    return (
      <Tooltip key={id || 'auto'} label={off ? `${off} ${t('tech.harmony.tip')}` : id ? t(`tech.${id}.tip`) : t('method.auto.tip')}>
        <button type="button" role="menuitemradio" className="fa-method-opt" data-testid={`method-${id || 'auto'}`} data-method={id || 'auto'} aria-checked={value === id} aria-disabled={off ? true : undefined}
          onClick={() => { if (off) return; onChange(id); close(); }}>
          <span className="fa-method-art" aria-hidden data-art={id || 'auto'}>{id ? <><b>Aa</b><i>Aa</i></> : '✦'}</span>
          <span className="fa-method-name">{name}</span>
          <small>{off ? t('method.harmony.short') : id ? t(`method.${id}.line`) : t('method.auto.line')}</small>
        </button>
      </Tooltip>
    );
  };
  return (
    <div className="fa-method" ref={root} onKeyDown={e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Tooltip label={t('method.tip')}>
        <button ref={btn} type="button" className="fa-method-btn" data-testid="pick-style" data-value={value} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          <span>{t('method.label')}</span><b>{value ? t(`style.${value}` as 'style.contrast') : t('method.auto')}</b><i aria-hidden>▾</i>
        </button>
      </Tooltip>
      {open && (
        <div className="fa-method-pop" role="menu" aria-label={t('pick.style')} data-testid="method-pop">
          {option('')}
          {METHOD_GROUPS.map(([group, ids]) => (
            <div key={group} role="group" aria-label={t(`method.group.${group}`)} className="fa-method-col">
              <h3>{t(`method.group.${group}`)}</h3>
              {ids.map(id => option(id))}
            </div>))}
        </div>)}
    </div>
  );
}
