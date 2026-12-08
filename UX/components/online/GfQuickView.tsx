// Khung xem nhanh một họ Google Fonts: mọi kiểu (chữ mẫu nạp lười khi cuộn tới) và các việc theo trạng thái.
import { useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { FamilyCardDto, FamilyKeyDto } from '../../bindings';
import type { PreviewFont, PreviewSource } from '../../features/library-grid/familyPreview';
import { formatNumber, t, tn, type I18nKey } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { termName, TermTip } from '../ui/terms';
import { catTerm } from './gfText';
import { gfStateOf, STATE_ICON } from './GfStateMark';
import type { GfActions } from './useGfActions';

function StyleLine({ card, index, preview, sample }: { card: FamilyCardDto; index: number; preview: PreviewSource; sample: string }): React.JSX.Element {
  const el = useRef<HTMLLIElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  const [font, setFont] = useState<PreviewFont | null>(null);
  useEffect(() => {
    if (seen || !el.current) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setSeen(true); });
    io.observe(el.current);
    return () => io.disconnect();
  }, [seen]);
  const style = card.styles[index]!;
  useEffect(() => {
    if (!seen) return;
    let alive = true; let got: PreviewFont | null = null;
    const gone = new AbortController();
    preview(card, index, { signal: gone.signal }).then(f => { if (!alive) { f?.release?.(); return; } got = f; setFont(f); }, () => {});
    return () => { alive = false; gone.abort(); got?.release?.(); };
  }, [seen, preview, card.key.family, index, style.face?.hashHex]); // eslint-disable-line react-hooks/exhaustive-deps
  const variation = style.coords.map(c => `"${c.tag}" ${c.value}`).join(', ');
  return (
    <li ref={el} data-testid="gf-quick-style">
      <small>{style.name}</small>
      <span aria-hidden data-loaded={font ? '' : undefined} style={font ? { fontFamily: `"${font.family}", var(--font-ui)`, fontWeight: font.weight ?? 400, fontStyle: font.italic ? 'italic' : 'normal', fontVariationSettings: variation || undefined } : undefined}>{sample}</span>
    </li>
  );
}

export function GfQuickView({ api, familyKey, rev, preview, busy, actions, onClose }: { api: Api; familyKey: FamilyKeyDto; rev: number; preview: PreviewSource; busy: boolean; actions: GfActions; onClose(): void }): React.JSX.Element | null {
  const sample = useUiStore(s => s.sample).trim() || t('fam.sample');
  const [card, setCard] = useState<FamilyCardDto | null>(null);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    let alive = true;
    api.getFamilyCard(familyKey).then(c => { if (alive) setCard(c); }, () => { if (alive) onClose(); });
    return () => { alive = false; };
  }, [api, familyKey, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = card?.key.family === familyKey.family;
  useEffect(() => { if (ready) root.current?.focus(); }, [familyKey, ready]);
  if (!card || !ready) return null;
  const state = gfStateOf(card);
  const downloaded = card.availability !== 'notDownloaded';
  const faces = card.styles.flatMap(s => (s.face ? [s.face] : []));
  const button = (id: string, label: I18nKey, run: () => void, opts: { primary?: boolean; tip?: I18nKey } = {}) => {
    const b = <button type="button" className="fa-gf-btn" data-primary={opts.primary || undefined} data-testid={`gf-${id}`} disabled={busy} onClick={run}>{t(label)}</button>;
    return opts.tip ? <Tooltip label={t(opts.tip)}>{b}</Tooltip> : b;
  };
  return (
    <aside ref={root} className="fa-gf-quick" tabIndex={-1} aria-label={card.family} data-testid="gf-quick" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
      <header>
        <h2>{card.family}</h2>
        <button type="button" className="fa-iconbtn" aria-label={t('on.quick.close')} data-testid="gf-quick-close" onClick={onClose}><Icon name="x" size={14} /></button>
      </header>
      <p className="fa-gf-quick-by">{card.designers.join(', ')}</p>
      <div className="fa-gf-quick-meta">
        <Tooltip label={`${t(`on.state.${state}` as I18nKey)}. ${t(`on.state.${state}.tip` as I18nKey)}`}><span className="fa-gfm" data-state={state} tabIndex={0}><Icon name={STATE_ICON[state]} size={12} />{t(`on.state.${state}` as I18nKey)}</span></Tooltip>
        {card.category && <TermTip term={catTerm(card.category)}><span className="fa-gf-tag" tabIndex={0}>{termName(catTerm(card.category))}</span></TermTip>}
        <Tooltip label={t('on.lic.tip')}><span className="fa-gf-tag" tabIndex={0}>{card.license}</span></Tooltip>
        <Tooltip label={tn('on.styles.tip', { n: card.styleCount })}><span className="fa-gf-n" tabIndex={0}><Icon name="list" size={12} />{formatNumber(card.styleCount)}</span></Tooltip>
      </div>
      <div className="fa-gf-quick-actions">
        {card.availability === 'active'
          ? button('deactivate', 'on.act.deactivate', () => actions.deactivate(card), { tip: 'on.act.deactivate.tip' })
          : button('activate', 'on.act.activate', () => actions.activate(card), { primary: true, tip: 'on.act.activate.tip' })}
        {card.updateAvailable && button('update', 'on.act.update', () => actions.update(card), { tip: 'on.act.update.tip' })}
        {!downloaded && button('download', 'on.act.download', () => actions.download(card))}
        {downloaded && button('remove', 'on.act.remove', () => actions.remove(card))}
        {faces.length > 0 && button('open-faces', 'on.quick.faces', () => { useUiStore.getState().setView('all'); useUiStore.getState().openFamily({ name: card.family, faces }); })}
      </div>
      <ul>{card.styles.map((s, i) => <StyleLine key={`${s.name}:${i}`} card={card} index={i} preview={preview} sample={sample} />)}</ul>
    </aside>
  );
}
