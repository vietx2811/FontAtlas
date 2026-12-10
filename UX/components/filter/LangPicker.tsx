import { useEffect, useMemo, useRef, useState } from 'react';
import type { Api, LangListDto, FaceQuery } from '../../api';
import { t, useLocale, formatNumber } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { langName } from './langNames';
import { TermTip } from '../ui/terms';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { NoteMark } from '../ui/noteMark';

type Level = 'full' | 'near';

/** Thứ tự danh sách: Vietnamese đầu, rồi các ngôn ngữ Latin phổ biến, rồi Cyrillic/Greek, còn lại ABC theo tên. */
const LATIN_COMMON = ['eng', 'fra', 'deu', 'spa', 'ita', 'por', 'nld', 'pol', 'tur', 'ces', 'slk', 'hun', 'ron', 'swe', 'dan', 'nob', 'fin', 'ind', 'cat', 'hrv', 'slv'];
export function langRank(i: { code: string; script?: string }): number {
  if (i.code === 'vie') return 0;
  const c = LATIN_COMMON.indexOf(i.code);
  if (c >= 0) return 1 + c;
  if (i.script === 'Cyrl') return 100;
  if (i.script === 'Grek') return 101;
  return 200;
}

export const SCRIPT_GROUPS: ReadonlyArray<{ id: string; label: string; codes: string[] }> = [
  { id: 'latin', label: 'Latin', codes: ['Latn'] }, { id: 'cyrillic', label: 'Cyrillic', codes: ['Cyrl'] }, { id: 'greek', label: 'Greek', codes: ['Grek'] },
  { id: 'arabic', label: 'Arabic', codes: ['Arab'] }, { id: 'hebrew', label: 'Hebrew', codes: ['Hebr'] },
  { id: 'indic', label: 'Indic', codes: ['Deva', 'Beng', 'Taml', 'Telu', 'Knda', 'Mlym', 'Gujr', 'Guru', 'Orya', 'Sinh'] },
  { id: 'cjk', label: 'CJK', codes: ['Hans', 'Hant', 'Jpan', 'Kore', 'Hang', 'Hani'] },
];
export const scriptGroup = (script: string | undefined): string => SCRIPT_GROUPS.find(g => g.codes.includes(script ?? ''))?.id ?? 'other';

/** Ngôn ngữ bấm một lần là áp (dòng Vietnamese đứng đầu, rộng cả hàng). */
export const QUICK_LANGS = ['vie', 'eng', 'fra', 'deu', 'pol', 'rus', 'ell'];

/** Chọn ngôn ngữ cần hỗ trợ. Bấm một dòng: bỏ → full → near → bỏ. 2+ ngôn ngữ thì chọn "đủ tất cả" hay "một trong". */
export function LangPicker({ api, query, refreshKey }: { api: Api; query: FaceQuery; refreshKey?: unknown }): React.JSX.Element {
  const langs = useUiStore(s => s.filters.langs);
  const mode = useUiStore(s => s.filters.langMode) ?? 'all';
  const [list, setList] = useState<LangListDto | null>(null);
  const [search, setSearch] = useState('');
  const key = JSON.stringify({ ...query, langs: undefined, langMode: undefined });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { api.languageList(JSON.parse(key) as FaceQuery).then(l => { if (alive) setList(l); }, () => { if (alive) setList(null); }); }, 160);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, key, refreshKey]);

  const set = (next: Array<{ code: string; level: Level }>, nextMode = mode) => {
    const { langs: _l, langMode: _m, ...rest } = useUiStore.getState().filters;
    useUiStore.getState().setFilters(next.length ? { ...rest, langs: next, ...(nextMode === 'any' && next.length > 1 ? { langMode: 'any' as const } : {}) } : rest);
  };
  const levelOf = (code: string): Level | null => langs?.find(l => l.code === code)?.level ?? null;
  const cycle = (code: string) => {
    const cur = levelOf(code); const others = (langs ?? []).filter(l => l.code !== code);
    set(cur === null ? [...others, { code, level: 'full' }] : cur === 'full' ? [...others, { code, level: 'near' }] : others);
  };
  const locale = useLocale();
  const needle = search.trim().toLowerCase();
  const items = useMemo(() => [...(list?.items ?? [])].sort((a, b) => langRank(a) - langRank(b) || langName(a).localeCompare(langName(b))).filter(i => !needle || [i.nameEn, i.autonym, i.code, langName(i)].some(s => s.toLowerCase().includes(needle))), [list, needle, locale]);
  // "Gần đây" (ngôn ngữ vừa chọn) đứng đầu cột trái; có thì mở thẳng vào đó, không thì Latin. Lưu ở setting `lang.recent` (đổi sang lang_recent của BE khi có).
  const [recent, setRecent] = useState<string[]>([]);
  const [recentLoaded, setRecentLoaded] = useState(false);
  useEffect(() => { let alive = true; api.getSetting(RECENT_KEY).then(v => { if (alive) setRecentLoaded(true); if (alive && v) { try { const a = JSON.parse(v) as unknown; if (Array.isArray(a)) setRecent(a.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX)); } catch { /* bỏ */ } } }, () => { if (alive) setRecentLoaded(true); }); return () => { alive = false; }; }, [api]);
  const pushRecent = (code: string) => setRecent(prev => { const next = [code, ...prev.filter(c => c !== code)].slice(0, RECENT_MAX); void api.setSetting(RECENT_KEY, JSON.stringify(next)).catch(() => {}); return next; });
  const byCode = new Map((list?.items ?? []).map(i => [i.code, i]));
  const recentItems = recent.flatMap(c => { const i = byCode.get(c); return i ? [i] : []; });
  const [script, setScript] = useState<string | null>(null);
  const present = new Set((list?.items ?? []).map(i => scriptGroup(i.script)));
  const groups: Array<{ id: string; label: string }> = [
    ...(recentItems.length ? [{ id: RECENT_ID, label: t('lang.recent') }] : []),
    ...[...SCRIPT_GROUPS, { id: 'other', label: t('fgrp.script.other') }].filter(g => present.has(g.id)),
  ];
  // Nhóm mở sẵn chốt MỘT lần khi danh sách tới (Gần đây nếu có, không thì Latin): chọn thêm ngôn ngữ không làm cột nhảy.
  const first = useRef<string | null>(null);
  if (first.current === null && list && recentLoaded) first.current = groups[0]?.id ?? 'latin';
  const wanted = script ?? first.current;
  const current = wanted && groups.some(g => g.id === wanted) ? wanted : groups.find(g => g.id !== RECENT_ID)?.id ?? 'latin';
  // Đang gõ tìm thì tìm trên mọi hệ chữ.
  const visible = needle ? items : current === RECENT_ID ? recentItems.filter(i => items.includes(i)) : items.filter(i => scriptGroup(i.script) === current);
  const selectedIn = (id: string) => id === RECENT_ID ? 0 : (langs ?? []).filter(l => scriptGroup(list?.items.find(i => i.code === l.code)?.script) === id).length;
  // Ngôn ngữ đang chọn nhưng không còn face nào khớp vẫn hiện để bỏ chọn được.
  const ghosts = (langs ?? []).filter(l => !list?.items.some(i => i.code === l.code));
  const incomplete = list && !list.complete && <Tooltip label={t('lang.incomplete', { done: list.ready.done, total: list.ready.total })}><p className="fa-lang-note fa-lang-progress" role="status" tabIndex={0} data-testid="lang-incomplete" aria-label={t('lang.incomplete', { done: list.ready.done, total: list.ready.total })}><Icon name="refresh" size={12} />{formatNumber(list.ready.done)}/{formatNumber(list.ready.total)}</p></Tooltip>;
  const modeRow = (langs?.length ?? 0) > 1 && (
    <div className="fa-lang-mode" role="radiogroup" aria-label={t('lang.mode')}>
      {(['all', 'any'] as const).map(m => <label key={m}><input type="radio" name="fa-lang-mode" checked={mode === m} onChange={() => set(langs ?? [], m)} />{t(m === 'all' ? 'lang.mode.all' : 'lang.mode.any')}</label>)}
    </div>
  );
  // Chú giải mức nằm trong tooltip của dấu "i" cạnh hàng Việt, không còn dải chữ riêng.
  const gloss = null;
  const pick = (code: string, level: Level | null) => set([...(langs ?? []).filter(l => l.code !== code), ...(level ? [{ code, level }] : [])]);
  const click = (code: string) => { if (levelOf(code) === null) pushRecent(code); cycle(code); };

  return (
    <div className="fa-lang" data-testid="lang-picker">
      <input type="search" className="fa-lang-search" placeholder={t('lang.search')} aria-label={t('lang.search')} value={search} onChange={e => setSearch(e.target.value)} />
      {incomplete}
      <div className="fa-lang-cols">
        <ul className="fa-lang-scripts" aria-label={t('fgrp.scripts')}>
          {groups.map(g => <li key={g.id}><button type="button" className="fa-lang-row" data-script={g.id} aria-current={!needle && g.id === current} onClick={() => { setSearch(''); setScript(g.id); }}>
            <span className="fa-lang-name">{g.label}</span>{selectedIn(g.id) > 0 && <span className="fa-fg-n">{selectedIn(g.id)}</span>}
          </button></li>)}
        </ul>
        <ul className="fa-lang-chips" data-testid="lang-chips">
          {!needle && <li><button type="button" className="fa-lang-chip" data-testid="lang-any" data-level={langs?.length ? 'off' : 'any'} aria-pressed={!langs?.length} onClick={() => set([])}>{t('lang.any')}</button></li>}
          {ghosts.map(g => <li key={g.code}><LangChip name={langName(g)} level={g.level} n={0} code={g.code} onClick={() => cycle(g.code)} /></li>)}
          {visible.map(i => <li key={i.code}><LangChip name={langName(i)} level={levelOf(i.code)} n={levelOf(i.code) === 'near' ? i.near : i.full} code={i.code} tip={i.autonym !== langName(i) ? i.autonym : undefined} onClick={() => click(i.code)} /></li>)}
        </ul>
      </div>
      {byCode.has('vie') && (
        <div className="fa-lang-vierow">
        <div className="fa-lang-levels" role="group" aria-label={langName(byCode.get('vie')!)}>
          {(['full', 'near'] as const).map(l => <Tooltip key={l} label={t(l === 'full' ? 'lang.vie.full.tip' : 'lang.vie.near.tip')}><button type="button" data-testid={`lang-level-${l}`} aria-pressed={levelOf('vie') === l} onClick={() => { if (levelOf('vie') === null) pushRecent('vie'); pick('vie', l); }}><span aria-hidden>{l === 'full' ? '● ' : '◐ '}</span>{t('lang.vie.level', { level: t(l === 'full' ? 'lang.full' : 'lang.near') })}</button></Tooltip>)}
        </div>
        <TermTip term="vi_marks"><NoteMark kind="info" inline text={t('lang.levels')} testId="lang-legend" /></TermTip>
        </div>
      )}
      {modeRow}
      {gloss}
    </div>
  );
}

const RECENT_KEY = 'lang.recent';
const RECENT_MAX = 8;
export const RECENT_ID = 'recent';

/** Chip ngôn ngữ: bấm một lần: bỏ → đủ → gần đủ → bỏ. Số = face khớp. */
function LangChip({ name, level, n, code, tip, onClick }: { name: string; level: Level | null; n: number; code: string; tip?: string; onClick(): void }): React.JSX.Element {
  const state = t(level === 'full' ? 'lang.state.full' : level === 'near' ? 'lang.state.near' : 'lang.state.off');
  const chip = (
    <button type="button" className="fa-lang-chip" data-code={code} data-level={level ?? 'off'} aria-pressed={level !== null} aria-label={t('lang.row', { name, state })} onClick={onClick}>
      {level && <span className="fa-lang-lv" aria-hidden>{level === 'full' ? '●' : '◐'}</span>}
      <span className="fa-lang-name">{name}</span>
      <span className="fa-lang-n">{n}</span>
    </button>
  );
  return tip ? <Tooltip label={tip}>{chip}</Tooltip> : chip;
}

function LangRow({ name, sub, level, full, near, code, onClick }: { name: string; sub?: string; level: Level | null; full: number; near: number; code: string; onClick(): void }): React.JSX.Element {
  return (
    <button type="button" className="fa-lang-row" data-code={code} data-level={level ?? 'off'} aria-pressed={level !== null} aria-label={t('lang.row', { name, state: t(level === 'full' ? 'lang.state.full' : level === 'near' ? 'lang.state.near' : 'lang.state.off') })} onClick={onClick}>
      <span className="fa-lang-lv" aria-hidden>{level === 'full' ? '●' : level === 'near' ? '◐' : '○'}</span>
      <span className="fa-lang-name">{name}{sub && <small> {sub}</small>}</span>
      <span className="fa-lang-n" title={t('lang.counts', { full, near })}>{level === 'near' ? near : full}</span>
    </button>
  );
}
