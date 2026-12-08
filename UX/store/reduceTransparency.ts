// WKWebView không có `prefers-reduced-transparency` (đã đo trên macOS 27.3) nên hỏi thẳng macOS qua lệnh Rust.
// Người dùng đổi trong System Settings rồi quay lại app → đọc lại lúc cửa sổ được focus.
import type { Api } from '../api';

export function watchReduceTransparency(api: Pick<Api, 'reduceTransparency'>): () => void {
  let alive = true;
  const read = () => {
    void api.reduceTransparency().then(on => {
      if (!alive) return;
      if (on) document.documentElement.dataset.reduceTransparency = 'true';
      else delete document.documentElement.dataset.reduceTransparency;
    }, () => undefined);
  };
  read();
  window.addEventListener('focus', read);
  return () => { alive = false; window.removeEventListener('focus', read); };
}
