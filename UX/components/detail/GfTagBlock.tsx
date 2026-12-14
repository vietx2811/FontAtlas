// Khối "Google Fonts tags" ở panel chi tiết: chỉ đọc, tách khỏi Tags của người dùng.
import { useEffect, useState } from 'react';
import type { Api, FaceKeyDto } from '../../api';
import type { GfFaceTagsDto } from '../../bindings';
import { GF_TAG_GROUPS, pickGfTags } from '../../features/gf-tags/gfTags';
import { t } from '../../i18n';
import { GfTagTip } from '../ui/GfTagTip';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import './gfTagBlock.css';

export function GfTagBlock({ api, face }: { api: Api; face: FaceKeyDto }): React.JSX.Element | null {
  const { hashHex, faceIndex } = face;
  const id = `${hashHex}:${faceIndex}`;
  const [got, setGot] = useState<{ id: string; data: GfFaceTagsDto | null } | null>(null);
  useEffect(() => {
    let alive = true;
    api.gfFaceTags({ hashHex, faceIndex }).then(data => { if (alive) setGot({ id, data }); }, () => { if (alive) setGot(null); });
    return () => { alive = false; };
  }, [api, id, hashHex, faceIndex]);
  // Kết quả của face trước không được hiện dưới tên face mới.
  const data = got?.id === id ? got.data : null;
  const tags = data ? pickGfTags(data.tags) : [];
  if (!data || !tags.length) return null;
  return (
    <section className="fa-gftb" data-testid="gf-tags">
      <div className="fa-gftb-head">
        <Tooltip label={t('gft.title.tip')}><h3 tabIndex={0}>{t('gft.title')}</h3></Tooltip>
        {!data.exact && <NoteMark kind="info" inline testId="gft-likely" text={t('gft.likely')} />}
      </div>
      {GF_TAG_GROUPS.map(g => {
        const mine = tags.filter(tag => g.tags.some(x => x.path === tag.path));
        return mine.length ? (
          <div key={g.id} className="fa-gftb-row" data-gft-group={g.id}>
            <Tooltip label={t(`gft.group.${g.id}.tip`)}><span tabIndex={0}>{t(`gft.group.${g.id}`)}</span></Tooltip>
            <ul>{mine.map(tag => <li key={tag.path}><GfTagTip tag={tag}><span tabIndex={0}>{tag.label}</span></GfTagTip></li>)}</ul>
          </div>
        ) : null;
      })}
    </section>
  );
}
