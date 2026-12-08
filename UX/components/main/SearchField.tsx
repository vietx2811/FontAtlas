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

  // ⌘F hoặc ⌘K (Ctrl) mở ô tìm từ bất kỳ đâu. ⌥⌘F là của nhóm lọc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && (key === 'k' || (key === 'f' && !e.altKey && !e.shiftKey))) {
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
      <Tooltip label={placeholder} shortcut={shortcutText('⌘F')} disabled={text !== ''}><span className="fa-search-ico"><Icon name="search" size={16} /></span></Tooltip>
      <input ref={input} value={text} placeholder={placeholder} autoComplete="off" aria-label={placeholder} data-testid={source ? 'gf-search' : undefined} onFocus={onWarm}
        onChange={e => onChange(e.target.value)} onKeyDown={e => {
          if (e.key === 'Escape' && text !== '') { e.preventDefault(); commit(''); return; }
          if (e.key === 'Escape') { input.current?.blur(); return; } // trống: rời ô, ô thu lại thành icon
          // Ô trống: ⌘⌫ xoá hết bộ lọc.
          if (e.key === 'Backspace' && text === '' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!e.repeat) (source?.clearAll ?? clearAllFilters)(); }
        }} />
      {text !== ''
        ? <Tooltip label={t('search.clear')} shortcut="Esc"><button type="button" className="fa-clear" aria-label={t('search.clear')} onClick={() => { commit(''); input.current?.focus(); }}><Icon name="x" size={13} /></button></Tooltip>
        : <span className="fa-kbd">{shortcutText('⌘F')}</span>}
    </label>
  );
}
