/** Rút gọn đường dẫn ở giữa: giữ gốc và tên thư mục cuối (~/…/Fonts). Đường đầy đủ nằm trong tooltip. */
export function shortPath(path: string): string {
  const p = path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~').replace(/(?!^)\/+$/, '');
  const parts = p.split('/');
  const head = parts[0] === '' ? 2 : 1; // '/Volumes' hoặc '~'
  return parts.length <= head + 2 ? p : `${parts.slice(0, head).join('/')}/…/${parts[parts.length - 1]}`;
}
