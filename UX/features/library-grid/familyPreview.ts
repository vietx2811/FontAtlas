/** Font của một style để vẽ chữ mẫu: face đã có trong Library → loader chung; chưa tải → file xem trước trong cache. */
import type { FamilyCardDto } from '../../bindings';
import type { FamilyCardsApi } from '../../api/familyCards';
import type { FontFaceLoader } from './fontFaceLoader';
import { createPreviewQueue } from './previewQueue';

export type PreviewFont = { family: string; weight: number | null; italic: boolean; release?(): void };
/** `idle`: nạp trước, đi làn thấp. `urgent`: style đang rê tới. */
export type PreviewOpts = { idle?: boolean; urgent?: boolean; signal?: AbortSignal };
export type PreviewSource = (card: FamilyCardDto, styleIndex: number, o?: PreviewOpts) => Promise<PreviewFont | null>;

/** Số font xem trước (file cache) giữ trong `document.fonts` khi không thẻ nào dùng. */
export const PREVIEW_FILES_MAX = 48;
type Entry = { ready: Promise<string>; face?: FontFace; refs: number };
// Một hàng đợi cho cả app: mọi lưới và khung xem nhanh cùng chia băng thông.
const network = createPreviewQueue();
// Dùng chung mọi lưới: Map giữ thứ tự dùng gần nhất (LRU).
const files = new Map<string, Entry>();

function evict(): void {
  for (const [file, e] of files) {
    if (files.size <= PREVIEW_FILES_MAX) return;
    if (e.refs > 0) continue;
    files.delete(file);
    if (e.face) document.fonts.delete(e.face);
  }
}

async function loadFile(file: string, url: string): Promise<{ family: string; release(): void }> {
  let e = files.get(file);
  if (e) files.delete(file);
  else {
    const family = `fa-fam-${file.replace(/[^a-z0-9]/gi, '')}`;
    const made: Entry = { refs: 0, ready: Promise.resolve('') };
    made.ready = new FontFace(family, `url("${url}")`).load().then(f => { made.face = f; document.fonts.add(f); return family; });
    made.ready.catch(() => { if (files.get(file) === made) files.delete(file); });
    e = made;
  }
  files.set(file, e);
  const entry = e;
  entry.refs += 1;
  let done = false;
  const release = () => { if (done) return; done = true; entry.refs -= 1; evict(); };
  try {
    const family = await entry.ready;
    evict();
    return { family, release };
  } catch (err) { release(); throw err; }
}

export function createPreviewSource(api: Pick<FamilyCardsApi, 'previewFamilyStyle'>, loader: FontFaceLoader | null): PreviewSource {
  return async (card, i, o) => {
    const st = card.styles[i];
    if (!st) return null;
    if (st.face) {
      if (!loader) return null;
      const row = { ...st.face, fileSize: st.fileSize ?? 0 };
      const lane = { soft: !!o?.idle, urgent: !!o?.urgent };
      const family = await loader.acquire(row, lane);
      // face đã nạp mang đúng độ đậm/nghiêng của nó → không giả lập thêm.
      return family ? { family, weight: null, italic: false, release: () => loader.release(row, lane) } : null;
    }
    // Chưa tải: mỗi style là một file qua mạng. Không nạp trước style kề, chỉ tải cái đang cần nhìn.
    if (o?.idle) return null;
    const r = await network.run(`${card.key.source}\u0000${card.key.family}\u0000${i}`, () => api.previewFamilyStyle(card.key, i), { urgent: o?.urgent, signal: o?.signal });
    if (!r.file) return null;
    const got = await loadFile(r.file, r.url);
    return { ...got, weight: r.weight, italic: r.italic };
  };
}
