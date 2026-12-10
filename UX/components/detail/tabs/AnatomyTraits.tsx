import { useEffect, useState } from 'react';
import type { Api, FaceKeyDto } from '../../../api';
import type { FaceAnatomyDto, FaceTraitDto } from '../../../api/anatomyTypes';
import { t } from '../../../i18n';
import { AnatomyGlyph, anatomyTerm } from '../../filter/anatomyTraits';
import { NoteMark } from '../../ui/noteMark';
import { TermTip, termName } from '../../ui/terms';
import '../../ui/skeleton.css';
import './anatomyTraits.css';

/** Đang đo lại thì hỏi lại sau mỗi khoảng này (cùng nhịp với bộ lọc Anatomy). */
const POLL_MS = 4000;

/** Đặc điểm anatomy2 của face; `null` = chưa có (chưa tải hoặc lệnh lỗi: không bịa số). */
export function useFaceAnatomy(api: Api | undefined, face: FaceKeyDto): FaceAnatomyDto | null {
  const [data, setData] = useState<FaceAnatomyDto | null>(null);
  const [tick, setTick] = useState(0);
  const key = `${face.hashHex}:${face.faceIndex}`;
  useEffect(() => {
    if (!api) return;
    let alive = true;
    api.faceAnatomy(face).then(d => { if (alive) setData(d); }, () => { if (alive) setData(null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, tick]);
  useEffect(() => {
    if (!data?.measuring) return;
    const timer = setTimeout(() => setTick(n => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [data]);
  return api ? data : null;
}

/** Ô hình dạng: glyph + thuật ngữ EN (chính), tên đặc trưng (phụ, xám). */
export function TraitCell({ x, quiet = false }: { x: FaceTraitDto; quiet?: boolean }): React.JSX.Element {
  const live = x.state === 'measured' && x.code !== null;
  const term = live ? anatomyTerm(x.traitId, x.code!) : x.traitId;
  const note = x.state === 'unreadable' ? t('anat.traits.unreadable') : x.state === 'not_applicable' ? t('anat.traits.na') : x.beta && live && !quiet ? t('anat.beta.note') : '';
  return (
    <li className="fa-trait fa-note-host" data-testid={`trait-${x.traitId}`} data-state={x.state} data-code={x.code ?? undefined} data-beta={x.beta || undefined}>
      <TermTip term={term}>
        <span className="fa-trait-main" tabIndex={0}>
          <span className="fa-trait-glyph">{live ? <AnatomyGlyph trait={x.traitId} code={x.code!} size={26} /> : <i aria-hidden="true">–</i>}</span>
          <span className="fa-trait-code" data-testid="trait-code">{live ? termName(term) : t('anat.traits.none')}</span>
        </span>
      </TermTip>
      <span className="fa-trait-name">{termName(x.traitId)}</span>
      {note && <NoteMark kind="info" text={note} />}
    </li>
  );
}

/** Ô chờ đo lại: hai khối trống (glyph + nhãn) đổi màu nhẹ, không chữ "đang chờ" lặp lại ở từng ô. */
export function TraitSkeleton({ traitId, k }: { traitId: string; k: number }): React.JSX.Element {
  return (
    <li className="fa-trait fa-trait-skel" data-testid={`trait-${traitId}`} data-state="pending" aria-hidden="true" style={{ '--k': k } as React.CSSProperties}>
      <span className="fa-skel fa-trait-skel-g" /><span className="fa-skel fa-trait-skel-l" />
    </li>
  );
}
