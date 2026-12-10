import { Fragment } from 'react';

let ctx: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, boolean>();
function c2d(): CanvasRenderingContext2D | null {
  if (ctx === undefined) { try { ctx = document.createElement('canvas').getContext('2d'); } catch { ctx = null; } }
  return ctx ?? null;
}

/** Font có glyph cho ký tự này không? Đo với hai font dự phòng khác nhau: nếu độ rộng khác nhau thì ký tự rơi về dự phòng. */
export function hasGlyph(family: string, ch: string, weight = 400, italic = false): boolean {
  if (/\s/.test(ch)) return true;
  const g = c2d(); if (!g) return true;
  const key = `${family}|${weight}|${italic}|${ch}`;
  const hit = cache.get(key); if (hit !== undefined) return hit;
  const w = (fallback: string) => { g.font = `${italic ? 'italic ' : ''}${weight} 40px "${family}", ${fallback}`; return g.measureText(ch).width; };
  const ok = w('monospace') === w('serif');
  cache.set(key, ok); return ok;
}

/** Số ký tự (khác nhau) của văn bản mà font không có glyph. */
export function countMissing(text: string, family: string | null, weight = 400, italic = false): number {
  if (!family) return 0;
  let n = 0;
  for (const ch of new Set(text)) if (!hasGlyph(family, ch, weight, italic)) n++;
  return n;
}

/** Văn bản mẫu: ký tự font không có hiện xám nhạt (class `fa-miss`), không đổi bố cục. */
export function GreyMissing({ text, family, weight, italic }: { text: string; family: string | null; weight?: number; italic?: boolean }): React.JSX.Element {
  if (!family) return <>{text}</>;
  return <>{[...text].map((ch, i) => hasGlyph(family, ch, weight, italic) ? <Fragment key={i}>{ch}</Fragment> : <span key={i} className="fa-miss" data-testid="miss-glyph">{ch}</span>)}</>;
}
