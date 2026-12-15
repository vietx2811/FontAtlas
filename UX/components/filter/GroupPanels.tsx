import { useState } from 'react';
// Bốn popover nhóm: chia cột, mỗi mục là một Section (ghim được thành nút riêng trên thanh).
import type { Api } from '../../api';
import { t } from '../../i18n';
import { useUiStore } from '../../store/ui';
import { useTagsStore } from '../../store/tags';
import { useSourcesStore } from '../../store/sources';
import { useFilterBar } from '../../store/filterBar';
import { TermTip, termKey } from '../ui/terms';
import { AXIS_GROUPS } from './axisGroups';
import { FilterEditor, SlantQuick } from './FilterEditor';
import { useFilterFacets } from './useFilterFacets';
import { GfTagsPanel } from './GfTagsPanel';
import { MakerColumn } from './MakerColumn';
import { PersonalityColumn } from './PersonalityColumn';
import { typeLabel, typeTerm, type GroupId } from './filterTypes';

/** Mục đã có chỗ riêng trong Properties; phần còn lại nằm ở "Số đo khác". */
const SHOWN_AXES = ['weight_class', 'width_class', 'x_height_em', 'contrast'];
/** Mục tự vẽ tên (AxisRow, AnatomyEditor) thì không lặp tiêu đề. */
const SELF_TITLED = ['weight_class', 'width_class', 'x_height_em', 'contrast', 'lang', 'anatomy'];

export function Section({ api, id }: { api: Api; id: string }): React.JSX.Element {
  const pinned = useFilterBar(s => s.pins.includes(id));
  const name = typeLabel(id);
  // Ở danh mục Google Fonts thanh đo Contrast bị ẩn, nên mục không còn tự vẽ tên được.
  const selfTitled = useUiStore(s => SELF_TITLED.includes(id) && !(s.view === 'gf' && id === 'contrast'));
  return (
    <section className="fa-fg-sec" data-section={id} data-self={selfTitled}>
      <div className="fa-fg-sechead">
        {!selfTitled && <TermTip term={termKey(typeTerm(id))}><h4>{id === 'slant_deg' ? t('adv.slant') : id === 'lang' ? t('lang.quick') : name}</h4></TermTip>}
        <button type="button" className="fa-fg-pin" aria-pressed={pinned} data-testid={`pin-${id}`} aria-label={t(pinned ? 'fgrp.unpin' : 'fgrp.pin', { name })} title={t(pinned ? 'fgrp.unpin' : 'fgrp.pin', { name })} onClick={() => useFilterBar.getState().togglePin(id)}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round"><path d="M5.5 2h5l-.7 4 2.2 2.5H4l2.2-2.5zM8 8.5V14" /></svg>
        </button>
      </div>
      {/* Slant ở Properties chỉ có 3 nút; thanh độ nghiêng nằm ở "Số đo khác" (và popover của chip). */}
      {id === 'slant_deg' ? <SlantQuick /> : <FilterEditor api={api} type={id} />}
    </section>
  );
}

export function GroupPanel({ api, group }: { api: Api; group: GroupId }): React.JSX.Element {
  if (group === 'category') return <Section api={api} id="class" />;
  if (group === 'language') return <Section api={api} id="lang" />;
  if (group === 'google') return <GfTagsPanel api={api} />;
  if (group === 'anatomy') return <Section api={api} id="anatomy" />;
  if (group === 'properties') return <Properties api={api} />;
  return <More api={api} />;
}

function Properties({ api }: { api: Api }): React.JSX.Element {
  const catalog = useUiStore(s => s.view === 'gf');
  const rest = AXIS_GROUPS.flatMap(g => g.axes).filter(a => !SHOWN_AXES.includes(a));
  const ranges = useUiStore(s => s.filters.rawAxisRanges);
  // Số đo khác mở ngay trong popover; trục đang lọc luôn hiện để chỉnh lại được.
  const [opened, setOpened] = useState<string[]>([]);
  const extra = rest.filter(a => opened.includes(a) || ranges?.some(r => r.axis === a && a !== 'slant_deg'));
  return (
    <>
      <div className="fa-fg-cols" data-cols="2">
        <div className="fa-fg-col">
          <Section api={api} id="weight_class" />
          <Section api={api} id="width_class" />
          {!catalog && <Section api={api} id="x_height_em" />}
        </div>
        <div className="fa-fg-col">
          <Section api={api} id="contrast" />
          <Section api={api} id="slant_deg" />
        </div>
      </div>
      {!catalog && <details className="fa-fg-other" open={extra.length > 0 || undefined}>
        <summary>{t('fgrp.otherAxes')}</summary>
        <div className="fa-fg-chips">
          {rest.map(a => <TermTip key={a} term={termKey(a)}><button type="button" className="fa-fg-opt" data-axis-add={a} aria-pressed={extra.includes(a)} onClick={() => { useFilterBar.setState({ dropped: null }); setOpened(list => (list.includes(a) ? list.filter(x => x !== a) : [...list, a])); }}>{a === 'slant_deg' ? `${typeLabel(a)} (°)` : typeLabel(a)}</button></TermTip>)}
        </div>
        {extra.length > 0 && <div className="fa-fg-cols" data-cols="2">{extra.map(a => <Section key={a} api={api} id={a} />)}</div>}
      </details>}
    </>
  );
}

function More({ api }: { api: Api }): React.JSX.Element {
  const facets = useFilterFacets(api);
  const filters = useUiStore(s => s.filters);
  const tags = useTagsStore(s => s.tags);
  const sources = useSourcesStore(s => s.sources);
  // Chỉ hiện mục có dữ liệu thật (hoặc đang lọc, để bỏ được).
  const hasOt = !!filters.otFeatures?.length || !!facets?.otFeatures.length;
  const hasFormat = !!filters.formats?.length || !!facets?.formats.length;
  // Họ chưa tải chưa biết hãng: trang Google Fonts không có hai cột người làm chữ.
  const catalog = useUiStore(s => s.view === 'gf');
  return (
    <div className="fa-fg-cols" data-cols={catalog ? 3 : 6}>
      {!catalog && <div className="fa-fg-col"><MakerColumn api={api} kind="foundry" /></div>}
      {!catalog && <div className="fa-fg-col"><MakerColumn api={api} kind="designer" /></div>}
      {!catalog && <div className="fa-fg-col"><PersonalityColumn api={api} /></div>}
      <div className="fa-fg-col">{hasOt && <Section api={api} id="ot" />}</div>
      <div className="fa-fg-col">
        <Section api={api} id="tech" />
        {hasFormat && <Section api={api} id="format" />}
        <Section api={api} id="styles" />
      </div>
      <div className="fa-fg-col">
        <Section api={api} id="traits" />
        {tags.length > 0 && <Section api={api} id="tags" />}
        <Section api={api} id="library" />
        <Section api={api} id="license" />
      </div>
    </div>
  );
}
