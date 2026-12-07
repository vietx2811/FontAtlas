import { useEffect, useRef, useState } from 'react';
import { Icon } from '../sidebar/icons';
import { useUiStore } from '../../store/ui';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';
import { useFilterHistory } from '../filter/useFilterHistory';
import { focusLastFilterChip } from '../filter/FilterBar';
import { clearAllFilters } from '../../store/filterBar';
import { shortcutText } from '../../platform';

/** Chờ ngắn để gộp các phím gõ liền; đây là lần chờ DUY NHẤT trước khi hỏi backend. */
export const SEARCH_DEBOUNCE_MS = 50;

/** `onWarm`: ô vừa được focus, tức sắp tìm. */
export function SearchField({ onWarm }: { onWarm?: () => void } = {}): React.JSX.Element {
  const query = useUiStore(s => s.query);
  const setQuery = useUiStore(s => s.setQuery);
  const [text, setText] = useState(query);
  const input = useRef<HTMLInputElement>(null);
  useFilterHistory();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Store đổi từ nơi khác (ví dụ xoá bộ lọc) → đồng bộ ô nhập.
  useEffect(() => { setText(query); }, [query]);

  // ⌘K / Ctrl+K focus từ bất kỳ đâu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (v: string) => { clearTimeout(timer.current); setText(v); setQuery(v); };
  const onChange = (v: string) => {
    setText(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setQuery(v), SEARCH_DEBOUNCE_MS);
  };

  return (
    <label className="fa-search" data-has={text !== ''}>
      <Icon name="search" size={16} />
      <input ref={input} value={text} placeholder={t('search.placeholder')} autoComplete="off" aria-label={t('search.placeholder')} onFocus={onWarm}
        onChange={e => onChange(e.target.value)} onKeyDown={e => {
          if (e.key === 'Escape' && text !== '') { e.preventDefault(); commit(''); return; }
          if (e.key === 'Backspace' && text === '') {
            // Ô trống: ⌫ đưa focus tới chip cuối (⌫ lần nữa ở đó thì gỡ); ⌘⌫ xoá hết.
            if (e.metaKey || e.ctrlKey) { e.preventDefault(); if (!e.repeat) clearAllFilters(); return; }
            if (focusLastFilterChip()) e.preventDefault();
          }
        }} />
      {text !== ''
        ? <Tooltip label={t('search.clear')} shortcut="Esc"><button type="button" className="fa-clear" aria-label={t('search.clear')} onClick={() => { commit(''); input.current?.focus(); }}><Icon name="x" size={13} /></button></Tooltip>
        : <span className="fa-kbd">{shortcutText('⌘K')}</span>}
    </label>
  );
}
