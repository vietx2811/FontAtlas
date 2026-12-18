// Khối "Tags" ở panel chi tiết: tag của người dùng rồi tag có sẵn, cùng kiểu chip, không ghi nguồn.
import { useEffect, useState } from 'react';
import type { Api, FaceKeyDto } from '../../api';
import type { GfFaceTagsDto } from '../../bindings';
import { pickGfTags } from '../../features/gf-tags/gfTags';
import { t } from '../../i18n';
import { userTagsFirst } from '../../store/tags';
import { GfTagTip } from '../ui/GfTagTip';
import { NoteMark } from '../ui/noteMark';
import './gfTagBlock.css';

export function GfTagBlock({ api, face }: { api: Api; face: FaceKeyDto }): React.JSX.Element | null {
  const { hashHex, faceIndex } = face;
  const id = `${hashHex}:${faceIndex}`;
  const [got, setGot] = useState<{ id: string; data: GfFaceTagsDto | null; mine: readonly string[] } | null>(null);
  useEffect(() => {
    let alive = true;
    // Một khối "Tags": tag của bạn (kể cả tag nhập từ FEX) rồi tag có sẵn của họ font; lỗi một nguồn thì vẫn hiện nguồn kia.
    Promise.all([api.gfFaceTags({ hashHex, faceIndex }).catch(() => null), api.tagsOf({ hashHex, faceIndex }).catch(() => [])])
      .then(([data, mine]) => { if (alive) setGot({ id, data, mine: userTagsFirst(mine).filter(x => x.source !== 'google').map(x => x.name) }); });
    return () => { alive = false; };
  }, [api, id, hashHex, faceIndex]);
  // Kết quả của face trước không được hiện dưới tên face mới.
  const cur = got?.id === id ? got : null;
  const data = cur?.data ?? null;
  const catalogue = data ? pickGfTags(data.tags) : [];
  const mine = cur?.mine ?? [];
  if (!mine.length && !catalogue.length) return null;
  return (
    <section className="fa-gftb" data-testid="gf-tags">
      <div className="fa-gftb-head">
        <h3>{t('gft.title')}</h3>
        {data && !data.exact && catalogue.length > 0 && <NoteMark kind="info" inline testId="gft-likely" text={t('gft.likely')} />}
      </div>
      <ul className="fa-gftb-list">
        {mine.map(name => <li key={`u:${name}`}><span data-testid="detail-tag">{name}</span></li>)}
        {catalogue.map(tag => <li key={tag.path}><GfTagTip tag={tag}><span tabIndex={0} data-testid="detail-tag">{tag.label}</span></GfTagTip></li>)}
      </ul>
    </section>
  );
}
