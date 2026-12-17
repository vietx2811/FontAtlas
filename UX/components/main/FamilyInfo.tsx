import { useEffect, useState } from 'react';
import { userTagsFirst } from '../../store/tags';
import type { Api } from '../../api';
import type { FaceDetailDto, FamilyStyleDto, TagDto } from '../../bindings';
import { formatNumber, t, tn, useLocale } from '../../i18n';
import { Icon } from '../sidebar/icons';
import { Tooltip } from '../ui/Tooltip';
import { classLabel } from './classLabels';

/** Mã script OpenType / tên subset → tên tiếng Anh; mã lạ giữ nguyên. "vietnamese" đã có nhãn VI. */
const SCRIPT: Record<string, string> = { latn: 'Latin', latin: 'Latin', cyrl: 'Cyrillic', cyrillic: 'Cyrillic', grek: 'Greek', greek: 'Greek', arab: 'Arabic', hebr: 'Hebrew', thai: 'Thai', deva: 'Devanagari', hani: 'Han', kana: 'Kana', hang: 'Hangul' };
const scriptNames = (list: string[]) => [...new Set(list.filter(x => x !== 'vietnamese' && x !== 'DFLT').map(x => SCRIPT[x] ?? x))];

type Info = { styles: FamilyStyleDto[]; detail: FaceDetailDto; tags: TagDto[] };

/** Tóm tắt một family đang mở: mỗi mục một ký hiệu + giá trị, nghĩa nằm trong tooltip. Không đọc được thì không hiện. */
export function FamilyInfo({ api, family }: { api: Api; family: string }): React.JSX.Element | null {
  const locale = useLocale();
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    let alive = true;
    setInfo(null);
    void (async () => {
      const styles = await api.getFamilyStyles(family);
      const face = (styles.find(s => !s.italic && s.weight === 400) ?? styles[0])?.face;
      if (!face) return;
      const [detail, tags] = await Promise.all([api.getFace(face, locale), api.tagsOf(face)]);
      if (alive) setInfo({ styles, detail, tags });
    })().catch(() => undefined);
    return () => { alive = false; };
  }, [api, family, locale]);
  if (!info) return null;
  const { styles, detail, tags } = info;
  const weights = styles.flatMap(s => (s.weight ? [s.weight] : []));
  const lo = Math.min(...weights), hi = Math.max(...weights);
  const italics = styles.filter(s => s.italic).length;
  const m = detail.metadata;
  const inLibrary = !!detail.locations?.some(l => l.isLibrary && !l.missing);
  const item = (id: string, tip: string, mark: React.ReactNode, value: string) => (
    <li key={id} data-testid={`faminfo-${id}`}><Tooltip label={tip}><span tabIndex={0}><i aria-hidden>{mark}</i>{value}<span className="sr-only"> {tip}</span></span></Tooltip></li>
  );
  return (
    <ul className="fa-faminfo" data-testid="family-info" aria-label={t('fam.info', { name: family })}>
      {item('styles', t('fam.info.styles'), <Icon name="family" size={13} />, tn('fam.info.styleN', { n: styles.length }))}
      {weights.length > 0 && item('weight', t('fam.info.weight'), 'W', lo === hi ? String(lo) : `${lo}–${hi}`)}
      {item('italic', t('fam.info.italic'), <em>I</em>, italics ? formatNumber(italics) : '—')}
      {m.variableAxes.length > 0 && item('axes', t('fam.info.axes'), '↔', m.variableAxes.map(a => a.tag).join(' '))}
      {item('class', t('fam.info.class'), 'Aa', classLabel(detail.classificationInfo.class))}
      {item('lang', t('fam.info.lang'), 'Ặ', [detail.vietnamese.supports ? 'VI' : null, ...scriptNames(m.scripts)].filter(Boolean).join(' · ') || '—')}
      {item('source', t(inLibrary ? 'fam.info.inLibrary' : 'fam.info.inFolder'), <Icon name={inLibrary ? 'book' : 'folder'} size={13} />, inLibrary ? 'Library' : 'Local')}
      {m.designer?.trim() && item('designer', t('fam.info.designer'), '✎', m.designer.trim())}
      {tags.length > 0 && item('tags', t('fam.info.tags'), '#', userTagsFirst(tags).map(x => x.name).join(' · '))}
    </ul>
  );
}
