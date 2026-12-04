import { useCallback, useEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { CaseDto, ComboDto, ComboSuggestionDto, RoleRefDto } from '../../bindings';
import { t, tn, formatNumber } from '../../i18n';
import { useNoticeStore } from '../../store/notices';
import { Icon } from '../sidebar/icons';
import { BetaBadge } from '../ui/BetaBadge';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { isHeadingLike, presetKey } from './deskRoles';
import { intentName, matchIntent } from './intents';
import { guessProfile, matchTexts, tooThin } from './pickerSources';
import { TechniqueMark } from './TechniqueMark';

const MAX_ROLES = 6;
const DRAFTS = 5;
const say = (kind: 'info' | 'error', text: string, action?: { label: string; run(): void }) => void useNoticeStore.getState().push({ kind, text, action });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const kOf = (k: { hashHex: string; faceIndex: number }) => `${k.hashHex}:${k.faceIndex}`;
const same = (a: string, b: string) => (presetKey(a) ?? a).toLowerCase() === (presetKey(b) ?? b).toLowerCase();

/** Vai gửi backend: preset hoặc vai đoán được hồ sơ; vai lạ bỏ qua; tối đa 6, tiêu đề đứng trước. */
export function draftRoles(combo: ComboDto): RoleRefDto[] {
  const intent = matchIntent(combo.name ?? '');
  const roles: string[] = combo.roles.length ? [...combo.roles] : intent ? [...intent.roles] : ['heading', 'body'];
  for (const s of combo.slots) if (!roles.some(r => same(r, s.role))) roles.push(s.role);
  if (roles.length < 2) roles.push(roles.length && !isHeadingLike(roles[0]) ? 'heading' : 'body');
  return roles.flatMap(r => { const k = presetKey(r) ?? guessProfile(r); return k ? [{ name: presetKey(r) ?? r, profile: presetKey(r) ? null : k, size: null } as RoleRefDto] : []; })
    .sort((a, b) => Number(isHeadingLike(b.name)) - Number(isHeadingLike(a.name))).slice(0, MAX_ROLES);
}

export type Draft = { list: ComboSuggestionDto[]; i: number; loading: boolean; error: string | null };

/** Smart Suggest = nháp combo ngay trong Edit (SPEC §8–9): xem trên trang, ‹ › giữa các gợi ý, Lưu hoặc Bỏ. */
export function useSmartDraft({ api, data, combo, pinned, refresh, go }: { api: Api; data: CaseDto | null; combo: ComboDto | undefined; pinned: readonly string[]; refresh(): Promise<CaseDto>; go(id: number): void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const seed = useRef(0);
  const run = useRef(0);
  const close = useCallback(() => { run.current++; setDraft(null); }, []);
  useEffect(() => { close(); }, [combo?.id, close]);

  const generate = async () => {
    if (!data || !combo) return;
    const mine = ++run.current;
    setDraft({ list: [], i: 0, loading: true, error: null });
    const roles = draftRoles(combo);
    const seen = new Set<string>();
    // Chỉ vai người dùng ghim bị khoá; một font không khoá hai lần.
    const locked = combo.slots.flatMap(s => {
      const role = roles.find(r => same(r.name, s.role));
      if (s.missing || !role || !pinned.some(p => same(p, s.role)) || seen.has(kOf(s.key))) return [];
      seen.add(kOf(s.key)); return [{ role, face: s.key }];
    });
    try {
      const all = locked.length === roles.length ? [] : await api.suggestCombos({ styles: [...(matchIntent(combo.name ?? '')?.styles ?? [])], roles, locked, scope: 'library', caseId: null, projectVi: !!data.settings.vi, k: DRAFTS + 1, seed: ++seed.current, template: combo.template });
      if (run.current !== mine) return;
      // Gợi ý giống hệt combo đang mở không phải gợi ý.
      const fresh = all.filter(x => !x.slots.every(sl => combo.slots.some(c => !c.missing && same(c.role, sl.role.name) && kOf(c.key) === kOf(sl.face))));
      // Chữ nền không dùng nét quá mảnh (font người dùng đã ghim thì giữ).
      const sturdy = fresh.filter(x => x.slots.every(sl => isHeadingLike(sl.role.name) || sl.locked || !tooThin(sl.row)));
      const list = (sturdy.length ? sturdy : fresh).slice(0, DRAFTS);
      setDraft({ list, i: 0, loading: false, error: null });
    } catch (e) { if (run.current === mine) setDraft({ list: [], i: 0, loading: false, error: errMsg(e) }); }
  };
  const step = (d: number) => setDraft(v => (v && v.list.length ? { ...v, i: (v.i + d + v.list.length) % v.list.length } : v));

  /** Lưu: combo đang rỗng → điền tại chỗ; đã có font → combo MỚI, combo cũ nguyên. Có Hoàn tác. */
  const save = async () => {
    const s = draft?.list[draft.i];
    if (!s || !data || !combo) return;
    const fill = async (id: number) => { for (const sl of s.slots) await api.setComboSlot(id, sl.role.name, sl.face); };
    const undo = (f: () => Promise<void>) => ({ label: t('cs.undo'), run: () => void f().then(() => say('info', t('cs.undone')), e => say('error', t('cs.fail.take', { msg: errMsg(e) }))) });
    try {
      if (combo.slots.length === 0) {
        await fill(combo.id); await refresh(); close();
        say('info', t('cs.done.fill', { name: combo.name || `Combo ${combo.idx}` }), undo(async () => { for (const sl of s.slots) await api.setComboSlot(combo.id, sl.role.name, null); await refresh(); }));
      } else {
        const named = combo.name && combo.name !== `Combo ${combo.idx}` ? `${combo.name} 2` : undefined;
        const c = await api.createCombo(data.id, named);
        if (combo.template) await api.updateCombo(c.id, { template: combo.template });
        await fill(c.id); await refresh(); close(); go(c.id);
        say('info', t('cs.done.all', { name: c.name }), undo(async () => { await api.deleteCombo(c.id); await refresh(); go(combo.id); }));
      }
    } catch (e) { say('error', t('cs.fail.take', { msg: errMsg(e) })); }
  };
  return { draft, current: draft?.list[draft.i] ?? null, intent: matchIntent(combo?.name ?? ''), generate, step, save, close };
}

export function DraftBar({ smart, pinned, onUnpinAll }: { smart: ReturnType<typeof useSmartDraft>; pinned: number; onUnpinAll(): void }): React.JSX.Element | null {
  const { draft, current, intent } = smart;
  if (!draft) return null;
  const n = draft.list.length;
  const basis = [intent ? t('cs.understood', { intent: intentName(intent) }) : t('cs.unknown'), ...(current ? matchTexts(current.reasons).slice(0, 2) : [])].join(' · ');
  const btn = (id: string, label: string, body: React.ReactNode, run: () => void, off = false) => (
    <Tooltip label={label}><button type="button" className="fa-desk-ibtn" data-testid={id} aria-label={label} aria-disabled={off || undefined} onClick={() => { if (!off) run(); }}>{body}</button></Tooltip>
  );
  return (
    <div className="fa-draft fa-holo" role="region" aria-label={t('cs.dialog')} data-testid="draft-bar" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); smart.close(); } }}>
      <div className="fa-draft-head">
      <b data-testid="draft-count" aria-live="polite">{draft.loading ? t('cs.loading') : n ? t('cs.draft', { i: formatNumber(draft.i + 1), n: formatNumber(n) }) : t('cs.empty')}</b><BetaBadge />
      {draft.error && <span role="alert" className="fa-desk-err">{t('cs.fail', { msg: draft.error })}</span>}
      {current && <><TechniqueMark reasons={[...current.reasons, ...current.warnings]} style={current.style} />
        {current.viMissing > 0 && <NoteMark inline kind="warn" text={tn('strip.viMissing', { n: current.viMissing })} />}</>}
      {pinned > 0 && <span data-testid="draft-pins">{tn('cs.pins', { n: pinned })} <button type="button" className="fa-link" data-testid="draft-unpin" onClick={onUnpinAll}>{t('cs.unpinAll')}</button></span>}
      </div>
      {/* Nền tảng của gợi ý: ý đồ suy ra và lý do chung; lý do riêng từng vai nằm cạnh ô vai. */}
      <Tooltip label={basis}><p className="fa-draft-basis" data-testid="draft-basis" tabIndex={0}>{basis}</p></Tooltip>
      <div className="fa-draft-acts">
      {btn('draft-prev', t('cs.prev'), '‹', () => smart.step(-1), n < 2)}
      {btn('draft-next', t('cs.next'), '›', () => smart.step(1), n < 2)}
      {btn('draft-again', t('cs.again'), '⟳', () => void smart.generate(), draft.loading)}
      <button type="button" className="fa-desk-place" data-testid="draft-save" aria-disabled={!current} onClick={() => void smart.save()}>{t('cs.save')}</button>
      {btn('draft-discard', t('cs.discard'), <Icon name="x" size={14} />, smart.close)}
      </div>
    </div>
  );
}
