/** Font của một style để vẽ chữ mẫu: face đã có trong Library → loader chung; chưa tải → file xem trước trong cache. */
import type { FamilyCardDto } from '../../bindings';
import type { FamilyCardsApi } from '../../api/familyCards';
import type { FontFaceLoader } from './fontFaceLoader';

export type PreviewFont = { family: string; weight: number | null; italic: boolean; release?(): void };
export type PreviewSource = (card: FamilyCardDto, styleIndex: number) => Promise<PreviewFont | null>;

export function createPreviewSource(api: Pick<FamilyCardsApi, 'previewFamilyStyle'>, loader: FontFaceLoader | null): PreviewSource {
  const files = new Map<string, Promise<string>>();
  const loadFile = (file: string, url: string): Promise<string> => {
    let p = files.get(file);
    if (!p) {
      const family = `fa-fam-${file.replace(/[^a-z0-9]/gi, '')}`;
      const face = new FontFace(family, `url("${url}")`);
      p = face.load().then(f => { document.fonts.add(f); return family; });
      p.catch(() => files.delete(file));
      files.set(file, p);
    }
    return p;
  };
  return async (card, i) => {
    const st = card.styles[i];
    if (!st) return null;
    if (st.face) {
      if (!loader) return null;
      const row = { ...st.face, fileSize: 0 };
      const family = await loader.acquire(row);
      // face đã nạp mang đúng độ đậm/nghiêng của nó → không giả lập thêm.
      return family ? { family, weight: null, italic: false, release: () => loader.release(row) } : null;
    }
    const r = await api.previewFamilyStyle(card.key, i);
    if (!r.file) return null;
    return { family: await loadFile(r.file, r.url), weight: r.weight, italic: r.italic };
  };
}
