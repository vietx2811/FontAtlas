// Lựa chọn giá trị cho từng trường luật (tải lười khi mở ô chọn) + tên hiển thị của giá trị đã chọn.
import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { MakerKindDto } from '../../bindings';
import { t } from '../../i18n';
import { useMakersStore } from '../../store/makers';
import { CLASS_ORDER, classLabel, subclassLabel } from '../../components/main/classLabels';
import { LICENSE_OPTIONS, VI_OPTIONS } from '../../components/main/filterOptions';
import { GF_TAG_IDS, gfTagId } from '../gf-tags/gfTags';
import type { RuleValue } from './rules';

export type Opt = { value: RuleValue; label: string; count?: number };
/** Tên của giá trị theo số (tag, nguồn, Font Set) hoặc mã (ngôn ngữ) đã từng tải: chip hiện tên thay vì mã. */
const NAMES = new Map<string, string>();
export const rememberName = (field: string, value: RuleValue, label: string): void => { NAMES.set(`${field}:${value}`, label); };

export function valueLabel(field: string, v: RuleValue): string {
  switch (field) {
    case 'class': return classLabel(String(v));
    case 'subclass': return subclassLabel(String(v));
    case 'license': { const o = LICENSE_OPTIONS.find(([k]) => k === v); return o ? t(o[1]) : String(v); }
    case 'vi': { const o = VI_OPTIONS.find(([k]) => k === v); return o ? t(o[1]) : String(v); }
    case 'format': return String(v).toUpperCase();
    case 'ot_feature': return String(v);
    case 'gf_tag': return GF_TAG_IDS.includes(String(v)) ? gfTagId(String(v)).label : String(v).split('/').pop() ?? String(v);
    case 'foundry': case 'designer': return v === '' ? t('smart.val.unknown') : useMakersStore.getState().names[`${field}:${v}`] ?? String(v);
    case 'favorite': case 'variable': case 'italic': case 'color': return v ? t('smart.val.yes') : t('smart.val.no');
    default: return NAMES.get(`${field}:${v}`) ?? (typeof v === 'number' && ['tag', 'source', 'set'].includes(field) ? `${t('smart.val.gone')}` : String(v));
  }
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
const matchOpt = (o: Opt, q: string) => !q || fold(o.label).includes(q) || fold(String(o.value)).includes(q);

async function load(api: Api, field: string, search: string): Promise<Opt[]> {
  switch (field) {
    case 'class': {
      const rank = (c: string) => { const i = (CLASS_ORDER as readonly string[]).indexOf(c); return i < 0 ? 99 : i; };
      return (await api.classFacets({})).filter(c => c.class !== 'unclassified').sort((a, b) => rank(a.class) - rank(b.class)).map(c => ({ value: c.class, label: classLabel(c.class), count: c.count }));
    }
    case 'subclass': return (await api.classFacets({})).flatMap(c => c.subclasses.map(s => ({ value: s.subclass, label: subclassLabel(s.subclass), count: s.count })));
    case 'license': return LICENSE_OPTIONS.map(([v, k]) => ({ value: v, label: t(k) }));
    case 'vi': return VI_OPTIONS.map(([v, k]) => ({ value: v, label: t(k) }));
    case 'format': return (await api.filterFacets({})).formats.map(f => ({ value: f.value, label: f.value.toUpperCase(), count: f.count }));
    case 'ot_feature': return (await api.filterFacets({})).otFeatures.map(f => ({ value: f.value, label: f.value, count: f.count }));
    case 'gf_tag': return GF_TAG_IDS.map(p => ({ value: p, label: gfTagId(p).label }));
    case 'lang': return (await api.languageList({})).items.map(l => { rememberName('lang', l.code, l.nameEn); return { value: l.code, label: l.nameEn, count: l.near }; });
    case 'tag': return (await api.listTags()).map(x => { rememberName('tag', x.id, x.name); return { value: x.id, label: x.name }; });
    case 'source': return (await api.listSources()).map(s => { rememberName('source', s.id, s.name); return { value: s.id, label: s.name }; });
    case 'set': return (await api.listCollections()).filter(c => !c.smart).map(c => { rememberName('set', c.id, c.name); return { value: c.id, label: c.name, count: c.itemCount }; });
    case 'foundry': case 'designer': {
      const kind = field as MakerKindDto;
      const rows = await api.makerFacets({}, kind, search.trim() || null);
      useMakersStore.getState().remember(kind, rows);
      return rows.map(r => ({ value: r.key, label: r.key ? r.name : t('smart.val.unknown'), count: r.faces }));
    }
    default: return [];
  }
}

/** `unknown` luôn xuống cuối. Foundry/Designer tìm ở BE (có số đếm theo tên); còn lại lọc tại chỗ. */
export function useOptions(api: Api, field: string, search: string): { opts: Opt[]; ready: boolean } {
  const [got, setGot] = useState<{ key: string; opts: Opt[] } | null>(null);
  const remote = field === 'foundry' || field === 'designer';
  const key = remote ? `${field}|${search}` : field;
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { load(api, field, search).then(o => { if (alive) setGot({ key, opts: o }); }, () => { if (alive) setGot({ key, opts: [] }); }); }, remote ? 150 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, field, search, key, remote]);
  if (!got || got.key !== key) return { opts: [], ready: false };
  const q = remote ? '' : fold(search.trim());
  const list = got.opts.filter(o => matchOpt(o, q));
  const unknown = list.filter(o => o.value === ''), named = list.filter(o => o.value !== '');
  return { opts: [...named, ...unknown], ready: true };
}
