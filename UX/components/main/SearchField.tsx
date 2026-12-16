import { useEffect, useRef, useState } from 'react';
import { Icon } from '../sidebar/icons';
import { useUiStore } from '../../store/ui';
import { Tooltip } from '../ui/Tooltip';
import { t } from '../../i18n';
import { useFilterHistory } from '../filter/useFilterHistory';
import { clearAllFilters } from '../../store/filterBar';
import { shortcutText } from '../../platform';
import { matchPersonalityWords } from '../../features/personality/words';
import { dimName, personalityTip } from '../../features/personality/personality';
import { usePersonalityDims } from '../../store/personality';
import { applyPersonaWord } from '../../features/personality/applyWord';
import type { PersonalityDimDto } from '../../bindings';
import '../ui/personality.css';

/** Chờ ngắn để gộp các phím gõ liền; đây là lần chờ DUY NHẤT trước khi hỏi backend. */
export const SEARCH_DEBOUNCE_MS = 150;

/** `onWarm`: ô vừa được focus, tức sắp tìm. */
type Props = {
  onWarm?: () => void;
  /** Ô tìm của một nguồn khác Library: giá trị, chỗ ghi và chữ gợi ý riêng. */
  source?: { value: string; set(v: string): void; placeholder: string };
};

export function SearchField({ onWarm, source }: Props = {}): React.JSX.Element {
  const libraryQuery = useUiStore(s => s.query);
  const setLibraryQuery = useUiStore(s => s.setQuery);
  const query = source?.value ?? libraryQuery;
  const setQuery = source?.set ?? setLibraryQuery;
  const placeholder = source?.placeholder ?? t('search.placeholder');
  const [text, setText] = useState(query);
  const input = useRef<HTMLInputElement>(null);
  // Mở theo state chứ không theo :focus-within: WebKit không khớp :focus khi cửa sổ không ở trước, ô trống sẽ tự thu lại khi đổi app.
  const [open, setOpen] = useState(false);
  useFilterHistory();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const applied = useRef(query); applied.current = query;
  // Store đổi từ nơi khác (ví dụ xoá bộ lọc) → đồng bộ ô nhập.
  useEffect(() => { setText(query); }, [query]);

  // ⌘F hoặc ⌘K (Ctrl) mở ô tìm từ bất kỳ đâu. ⌥⌘F là của nhóm lọc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && (key === 'k' || (key === 'f' && !e.altKey && !e.shiftKey))) {
        e.preventDefault();
        setOpen(true);
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (v: string) => { clearTimeout(timer.current); setText(v); setQuery(v); };
  // Gợi ý từ tính cách: chỉ ô tìm của Library, chỉ chiều mô hình đang hiển thị.
  const dims = usePersonalityDims(s => s.dims);
  const words = !source && open ? matchPersonalityWords(text, dims.map(d => d.dim)) : [];
  const applyWord = (dim: PersonalityDimDto) => { commit(''); applyPersonaWord(dim); };

  const onChange = (v: string) => {
    setText(v);
    clearTimeout(timer.current);
    // Gõ rồi xoá về đúng chữ đang lọc: không đặt lại (setQuery còn xoá phạm vi họ/tương tự).
    timer.current = setTimeout(() => { if (v !== applied.current) setQuery(v); }, SEARCH_DEBOUNCE_MS);
  };

  return (
    <label className="fa-search" data-has={text !== ''} data-open={open}>
      <Tooltip label={placeholder} shortcut={shortcutText('⌘F')} disabled={text !== ''}><span className="fa-search-ico"><Icon name="search" size={16} /></span></Tooltip>
      <span className="fa-search-label" aria-hidden>{t('search.label')}</span>
      <input ref={input} value={text} placeholder={placeholder} autoComplete="off" aria-label={placeholder} data-testid={source ? 'gf-search' : undefined} onFocus={() => { setOpen(true); onWarm?.(); }}
        // Đổi sang app khác cũng bắn blur nhưng ô vẫn là activeElement: giữ mở.
        onBlur={() => { if (document.activeElement !== input.current) setOpen(false); }}
        onChange={e => onChange(e.target.value)} onKeyDown={e => {
          const hit = e.key === 'Enter' && words.find(w => w.exact);
          if (hit) { e.preventDefault(); applyWord(hit.dim); return; }
          if (e.key === 'Escape' && text !== '') { e.preventDefault(); commit(''); return; }
          if (e.key === 'Escape') { setOpen(false); input.current?.blur(); return; } // trống: rời ô, ô thu lại thành icon
          // Ô trống: ⌘⌫ xoá hết bộ lọc.
          if (e.key === 'Backspace' && text === '' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!e.repeat) clearAllFilters(); }
        }} />
      {text !== ''
        ? <Tooltip label={t('search.clear')} shortcut="Esc"><button type="button" className="fa-clear" aria-label={t('search.clear')} onClick={() => { commit(''); input.current?.focus(); }}><Icon name="x" size={13} /></button></Tooltip>
        : <span className="fa-kbd">{shortcutText('⌘F')}</span>}
      {words.length > 0 && (
        <span className="fa-search-persona">
          {words.map(w => (
            <Tooltip key={w.dim} side="bottom" label={<span className="fa-ptip">{`“${w.word}”\n${personalityTip({ dim: w.dim, validated: dims.find(d => d.dim === w.dim)?.validated ?? false })}`}</span>}>
              {/* preventDefault giữ focus ở ô nhập, chip không biến mất trước khi click */}
              <button type="button" className="fa-tray-chip" data-testid={`persona-suggest-${w.dim}`} onMouseDown={e => e.preventDefault()} onClick={() => applyWord(w.dim)}>
                → {dimName(w.dim)} · {t('per.beta')}
              </button>
            </Tooltip>
          ))}
        </span>
      )}
    </label>
  );
}
