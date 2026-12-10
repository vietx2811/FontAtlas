// Ghi chú phát hành (markdown đơn giản từ latest.json): tiêu đề, danh sách, đậm, mã. Dựng bằng nút React, không dùng HTML thô.
import { Fragment } from 'react';
import type { Locale } from '../../i18n';

/** Ghi chú có hai phần "## Tiếng Việt" / "## English" thì chỉ lấy phần khớp ngôn ngữ giao diện; không thì giữ nguyên. */
export function pickLanguage(notes: string, locale: Locale): string {
  const parts = notes.split(/^##[ \t]+/m).slice(1);
  const vi = parts.find(p => /^(Tiếng Việt|Vietnamese)\b/i.test(p));
  const en = parts.find(p => /^English\b/i.test(p));
  if (!vi || !en) return notes;
  const keep = locale === 'en' ? en : vi;
  return keep.replace(/^[^\n]*\n?/, '').trim();
}

function inline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((p, i) =>
    p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : <Fragment key={i}>{p}</Fragment>);
}

export function RenderNotes({ markdown }: { markdown: string }): React.JSX.Element {
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flushList = () => { if (list.length) { out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = []; } };
  const flushPara = () => { if (para.length) { out.push(<p key={out.length}>{inline(para.join(' '))}</p>); para = []; } };
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const li = /^[-*•]\s+(.*)$/.exec(line);
    if (h) { flushList(); flushPara(); out.push(<h4 key={out.length}>{inline(h[2])}</h4>); }
    else if (li) { flushPara(); list.push(li[1]); }
    else if (!line) { flushList(); flushPara(); }
    else { flushList(); para.push(line); }
  }
  flushList(); flushPara();
  return <>{out}</>;
}
