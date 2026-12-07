import { useEffect, useMemo, useState } from 'react';
import type { Api, LangListDto, FaceQuery } from '../../api';
import { t, useLocale, formatNumber } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { langName } from './langNames';
import { TermTip } from '../ui/terms';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';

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
export function LangPicker({ api, query, refreshKey, scripts }: { api: Api; query: FaceQuery; refreshKey?: unknown; /** Thêm cột hệ chữ bên trái. */ scripts?: boolean }): React.JSX.Element {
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
  const [script, setScript] = useState('latin');
  const present = new Set((list?.items ?? []).map(i => scriptGroup(i.script)));
  const groups = [...SCRIPT_GROUPS, { id: 'other', label: t('fgrp.script.other') }].filter(g => present.has(g.id));
  const current = present.has(script) ? script : groups[0]?.id ?? script;
  // Đang gõ tìm thì tìm trên mọi hệ chữ.
  const visible = scripts && !needle ? items.filter(i => scriptGroup(i.script) === current) : items;
  const selectedIn = (id: string) => (langs ?? []).filter(l => scriptGroup(list?.items.find(i => i.code === l.code)?.script) === id).length;
  // Ngôn ngữ đang chọn nhưng không còn face nào khớp vẫn hiện để bỏ chọn được.
  const ghosts = (langs ?? []).filter(l => !list?.items.some(i => i.code === l.code));
  // Popover nhóm mở ở danh sách nhanh; đang chọn ngôn ngữ ngoài danh sách đó thì mở luôn danh sách đủ để bỏ được.
  const [all, setAll] = useState(false);
  const quick = !!scripts && !all && !(langs ?? []).some(l => !QUICK_LANGS.includes(l.code));
  const pick = (code: string, level: Level | null) => set([...(langs ?? []).filter(l => l.code !== code), ...(level ? [{ code, level }] : [])]);
  const incomplete = list && !list.complete && <Tooltip label={t('lang.incomplete', { done: list.ready.done, total: list.ready.total })}><p className="fa-lang-note fa-lang-progress" role="status" tabIndex={0} data-testid="lang-incomplete" aria-label={t('lang.incomplete', { done: list.ready.done, total: list.ready.total })}><Icon name="refresh" size={12} />{formatNumber(list.ready.done)}/{formatNumber(list.ready.total)}</p></Tooltip>;
  const modeRow = (langs?.length ?? 0) > 1 && (
    <div className="fa-lang-mode" role="radiogroup" aria-label={t('lang.mode')}>
      {(['all', 'any'] as const).map(m => <label key={m}><input type="radio" name="fa-lang-mode" checked={mode === m} onChange={() => set(langs ?? [], m)} />{t(m === 'all' ? 'lang.mode.all' : 'lang.mode.any')}</label>)}
    </div>
  );
  const gloss = <p className="fa-lang-gloss"><TermTip term="vi_marks"><span data-term="vi_marks">{t('lang.levels')}</span></TermTip></p>;

  if (quick) {
    const rows = QUICK_LANGS.flatMap(code => { const i = list?.items.find(x => x.code === code); return i ? [i] : []; });
    return (
      <div className="fa-lang" data-testid="lang-picker">
        {incomplete}
        <ul className="fa-lang-quick" aria-label={t('lang.quick')}>
          {rows.map(i => {
            const level = levelOf(i.code);
            const lead = i.code === 'vie';
            return (
              <li key={i.code} data-lead={lead || undefined} data-level={level ?? 'off'}>
                <LangRow name={langName(i)} sub={lead && i.autonym !== langName(i) ? i.autonym : undefined} level={level} full={i.full} near={i.near} code={i.code} onClick={() => pick(i.code, level ? null : 'full')} />
                {lead && <span className="fa-lang-levels" role="group" aria-label={langName(i)}>
                  {(['full', 'near'] as const).map(l => <Tooltip key={l} label={t(l === 'full' ? 'lang.vie.full.tip' : 'lang.vie.near.tip')}><button type="button" data-testid={`lang-level-${l}`} aria-pressed={level === l} onClick={() => pick(i.code, l)}><span aria-hidden>{l === 'full' ? '● ' : '◐ '}</span>{t(l === 'full' ? 'lang.full' : 'lang.near')}</button></Tooltip>)}
                </span>}
              </li>
            );
          })}
        </ul>
        <button type="button" className="fa-lang-all" data-testid="lang-all" onClick={() => setAll(true)}>{t('lang.all')}</button>
        {modeRow}
        {gloss}
      </div>
    );
  }

  return (
    <div className="fa-lang" data-testid="lang-picker">
      <input type="search" className="fa-lang-search" placeholder={t('lang.search')} aria-label={t('lang.search')} value={search} onChange={e => setSearch(e.target.value)} />
      {incomplete}
      <div className={scripts ? 'fa-lang-cols' : undefined}>
      {scripts && (
        <ul className="fa-lang-scripts" aria-label={t('fgrp.scripts')}>
          {groups.map(g => <li key={g.id}><button type="button" className="fa-lang-row" data-script={g.id} aria-current={!needle && g.id === current} onClick={() => { setSearch(''); setScript(g.id); }}>
            <span className="fa-lang-name">{g.label}</span>{selectedIn(g.id) > 0 && <span className="fa-fg-n">{selectedIn(g.id)}</span>}
          </button></li>)}
        </ul>
      )}
      <ul className="fa-lang-list">
        {ghosts.map(g => <li key={g.code}><LangRow name={langName(g)} level={g.level} full={0} near={0} onClick={() => cycle(g.code)} code={g.code} /></li>)}
        {visible.map(i => <li key={i.code}><LangRow name={langName(i)} sub={i.autonym !== langName(i) ? i.autonym : undefined} level={levelOf(i.code)} full={i.full} near={i.near} code={i.code} onClick={() => cycle(i.code)} /></li>)}
      </ul>
      </div>
      {modeRow}
      {gloss}
    </div>
  );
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
