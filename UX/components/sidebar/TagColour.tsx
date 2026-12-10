// Màu của thẻ: chỉ là nhãn hiển thị (chấm nhỏ ở đầu thẻ), lưu trong cài đặt `ui.tag_colors` (id thẻ → màu), không đụng dữ liệu font.
import { useEffect, useState } from 'react';
import type { Api, TagDto } from '../../api';
import { t } from '../../i18n';
import { Modal } from '../Modal';

export const TAG_COLOURS = ['#E5484D', '#F76B15', '#F5B100', '#30A46C', '#12A594', '#3E63DD', '#8E4EC6', '#E93D82'] as const;
const KEY = 'ui.tag_colors';
type Map = Record<string, string>;

const parse = (raw: string | null): Map => { try { const v = JSON.parse(raw ?? '{}') as unknown; return v && typeof v === 'object' ? (v as Map) : {}; } catch { return {}; } };

export function useTagColours(api: Api): [Map, (id: number, colour: string | null) => void] {
  const [map, setMap] = useState<Map>({});
  useEffect(() => { let live = true; void api.getSetting(KEY).then(r => { if (live) setMap(parse(r)); }, () => undefined); return () => { live = false; }; }, [api]);
  const set = (id: number, colour: string | null) => {
    setMap(cur => {
      const next = { ...cur }; if (colour) next[String(id)] = colour; else delete next[String(id)];
      void api.setSetting(KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  };
  return [map, set];
}

/** Hộp chọn màu cho một thẻ: 8 màu + "Không màu". Chọn là áp dụng ngay và đóng. */
export function TagColourDialog({ tag, current, onPick, onClose }: { tag: TagDto; current: string | undefined; onPick(colour: string | null): void; onClose(): void }): React.JSX.Element {
  return (
    <Modal title={t('smenu.colour.title', { name: tag.name })} onClose={onClose}>
      <div className="fa-tagcolours" role="radiogroup" aria-label={t('smenu.colour.title', { name: tag.name })}>
        {TAG_COLOURS.map(c => (
          <button key={c} type="button" role="radio" aria-checked={current === c} aria-label={c} data-testid="tag-colour" className="fa-tagcolour" style={{ background: c }} onClick={() => { onPick(c); onClose(); }} />
        ))}
      </div>
      <div className="fa-modal-actions">
        <button type="button" data-testid="tag-colour-none" disabled={!current} onClick={() => { onPick(null); onClose(); }}>{t('smenu.colour.none')}</button>
        <button type="button" onClick={onClose}>{t('smenu.cancel')}</button>
      </div>
    </Modal>
  );
}
