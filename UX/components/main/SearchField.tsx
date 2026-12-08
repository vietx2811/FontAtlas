import { useEffect, useRef, useState } from 'react';
import { Icon } from '../sidebar/icons';
import { useUiStore } from '../../store/ui';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';
import { useFilterHistory } from '../filter/useFilterHistory';
import { clearAllFilters } from '../../store/filterBar';
import { shortcutText } from '../../platform';

/** Chờ ngắn để gộp các phím gõ liền; đây là lần chờ DUY NHẤT trước khi hỏi backend. */
export const SEARCH_DEBOUNCE_MS = 50;

/** `onWarm`: ô vừa được focus, tức sắp tìm. */
type Props = {
  onWarm?: () => void;
  /** Ô tìm của một nguồn khác Library: giá trị, chỗ ghi, chữ gợi ý và "xoá hết bộ lọc" riêng. */
  source?: { value: string; set(v: string): void; placeholder: string; clearAll(): void };
};

export function SearchField({ onWarm, source }: Props = {}): React.JSX.Element {
  const libraryQuery = useUiStore(s => s.query);
  const setLibraryQuery = useUiStore(s => s.setQuery);
  const query = source?.value ?? libraryQuery;
  const setQuery = source?.set ?? setLibraryQuery;
  const placeholder = source?.placeholder ?? t('search.placeholder');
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
      <input ref={input} value={text} placeholder={placeholder} autoComplete="off" aria-label={placeholder} data-testid={source ? 'gf-search' : undefined} onFocus={onWarm}
        onChange={e => onChange(e.target.value)} onKeyDown={e => {
          if (e.key === 'Escape' && text !== '') { e.preventDefault(); commit(''); return; }
          // Ô trống: ⌘⌫ xoá hết bộ lọc.
          if (e.key === 'Backspace' && text === '' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!e.repeat) (source?.clearAll ?? clearAllFilters)(); }
        }} />
      {text !== ''
        ? <Tooltip label={t('search.clear')} shortcut="Esc"><button type="button" className="fa-clear" aria-label={t('search.clear')} onClick={() => { commit(''); input.current?.focus(); }}><Icon name="x" size={13} /></button></Tooltip>
        : <span className="fa-kbd">{shortcutText('⌘K')}</span>}
    </label>
  );
}
