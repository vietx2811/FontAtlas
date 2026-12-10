import { useState } from 'react';
import type { Api } from '../../api';
import type { FaceRowDto } from '../../bindings';
import { t } from '../../i18n';
import { cardSample, defaultSample } from '../../i18n/sample';
import { faceLabel } from '../../store/nameClash';
import { useUiStore } from '../../store/ui';
import { FaceTitle } from '../ui/FaceTitle';

/** Khoảng chờ để phân biệt bấm một lần (đặt font) với bấm đôi (sửa chữ mẫu). */
export const DOUBLE_MS = 260;

/** Chữ mẫu trên thẻ gợi ý. Bấm đôi để gõ chữ khác; chữ mẫu dùng chung cho mọi thẻ. */
export function CardSample({ api, row, onClick, onEdit }: { api: Api; row: FaceRowDto; /** `clicks` = lần bấm thứ mấy trong chuỗi. */ onClick(clicks: number): void; onEdit(): void }): React.JSX.Element {
  const sample = useUiStore(s => s.sample);
  const [draft, setDraft] = useState<string | null>(null);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const commit = () => {
    if (draft === null) return;
    useUiStore.getState().setSample(draft.trim() ? draft : defaultSample());
    setDraft(null);
  };
  if (draft !== null) {
    return (
      <input className="fa-desk-cand-edit" data-testid="cand-sample-input" aria-label={t('desk.sampleEdit')} autoFocus value={draft}
        onChange={e => setDraft(e.target.value)} onFocus={e => e.currentTarget.select()} onBlur={commit}
        onClick={stop} onDoubleClick={stop} onPointerDown={stop}
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); } }} />
    );
  }
  return (
    <span className="fa-desk-cand-sample" data-testid="cand-sample" title={t('desk.sampleEdit')}
      onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; /* chọn nhiều: để thẻ xử lý */ e.stopPropagation(); onClick(e.detail || 1); }}
      onDoubleClick={e => { e.stopPropagation(); onEdit(); setDraft(sample); }}>
      <FaceTitle api={api} face={row} className="fa-desk-cand-prev" data-testid="cand-preview">{sample ? cardSample(sample) : faceLabel(row)}</FaceTitle>
    </span>
  );
}
