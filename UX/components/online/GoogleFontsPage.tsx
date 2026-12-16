// Google Fonts: cùng thẻ, lưới, View và thanh lọc như Library (lưới luôn theo họ). Trạng thái = icon trên thẻ;
// tải / bật / gỡ ở menu chuột phải và khung xem nhanh. Xem trước họ chưa tải đi qua hàng đợi mạng (features/library-grid).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTopbarHeight } from '../main/useTopbarHeight';
import type { Api } from '../../api';
import type { FamilyCardDto, FamilyKeyDto } from '../../bindings';
import { createPreviewSource } from '../../features/library-grid/familyPreview';
import { sharedFontLoader } from '../../features/library-grid/sharedLoader';
import { formatDate, formatNumber, t } from '../../i18n';
import { clearAllFilters } from '../../store/filterBar';
import { noticeLibraryFiltersBack } from '../../store/filtersBack';
import { useGfView, type GfSort } from '../../store/gfView';
import { useNoticeStore } from '../../store/notices';
import { useOnlineStore } from '../../store/online';
import { shownTasks, useTaskHubStore } from '../../store/taskHub';
import { toMetadataQuery, useUiStore } from '../../store/ui';
import { FilterGroups } from '../filter/FilterGroups';
import { filterChips } from '../main/FilterChips';
import { FamilyGrid, familyQueryOf, type FamilyScope } from '../main/FamilyGrid';
import { COMPOSER_INSET, SampleComposer } from '../main/SampleComposer';
import { SearchField } from '../main/SearchField';
import { ViewOptions, type SourceSort } from '../main/ViewOptions';
import { Icon } from '../sidebar/icons';
import type { MenuEntry } from '../ui/Menu';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { gfFilterApi } from './gfFilterApi';
import { GfQuickView } from './GfQuickView';
import { useFamilySelection } from '../../store/familySelection';
import { FamilySelectionBar } from '../main/FamilySelectionBar';
import { SelectionPeek } from '../detail/SelectionPeek';
import { GfStateMark } from './GfStateMark';
import { codeOf, errText } from './gfText';
import { useGfActions } from './useGfActions';
import '../main/topbar.css';
import './online.css';

const SORTS: GfSort[] = ['name', 'dateAdded', 'styleCount'];
const NO_QUERY = {};

export function GoogleFontsPage({ api }: { api: Api }): React.JSX.Element {
  const header = useRef<HTMLElement>(null);
  useTopbarHeight(header);
  const rev = useOnlineStore(s => s.rev);
  const status = useOnlineStore(s => s.status);
  const sample = useUiStore(s => s.sample);
  const fontSize = useUiStore(s => s.sampleSize);
  const tasks = useTaskHubStore(s => s.tasks);
  const { text, sort, desc, setText, setSort } = useGfView();
  const filters = useUiStore(s => s.filters);
  const viOnly = useUiStore(s => s.viOnly);
  const [excluded, setExcluded] = useState(0);
  const actions = useGfActions(api);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [quick, setQuick] = useState<FamilyKeyDto | null>(null);
  const many = useFamilySelection(s => s.cards.size > 1);
  useEffect(() => () => noticeLibraryFiltersBack(), []); // rời GF: bộ lọc Library hiện lại → báo số đang bật
  useEffect(() => { void useOnlineStore.getState().refresh(api); }, [api]); // vào Online Sources: hỏi danh mục mới (BE giới hạn một lần/ngày)

  // View 'gf' đặt ở đây chứ không đọc từ store: bộ lọc của Library không bao giờ lọt vào truy vấn danh mục.
  const faceQuery = useMemo(() => toMetadataQuery({ view: 'gf', query: '', viOnly, filters }), [viOnly, filters]);
  const query = useMemo(() => ({ ...familyQueryOf('google', faceQuery, text), sort, descending: desc }), [faceQuery, text, sort, desc]);
  const filtered = !!text.trim() || filterChips(filters, [], 'gf').length > 0;
  const clear = () => { setText(''); clearAllFilters(); };
  const filterApi = useMemo(() => gfFilterApi(api, text), [api, text, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const jobs = useMemo(() => {
    const m = new Map<string, (typeof tasks)[string]>();
    for (const x of shownTasks({ rev: 0, tasks, done: {} })) if (x.groupKey?.startsWith('gf:') && typeof x.titleArgs.family === 'string') m.set(x.titleArgs.family, x);
    return m;
  }, [tasks]);
  const loader = useMemo(() => sharedFontLoader(api).loader, [api]);
  const preview = useMemo(() => createPreviewSource(api, loader), [api, loader]);

  const entries = (targets: FamilyCardDto[]): MenuEntry[] => {
    const missing = targets.filter(c => c.availability === 'notDownloaded');
    const updates = targets.filter(c => c.updateAvailable);
    const one = targets.length === 1 ? targets[0]! : null;
    const part = (n: number) => (n < targets.length ? t('fam.applies', { n, m: targets.length }) : undefined);
    return [
      ...(missing.length ? [{ id: 'gf-download', label: t('on.act.download'), icon: <Icon name="download" size={15} />, hint: part(missing.length), onSelect: () => missing.forEach(actions.download) }] : []),
      ...(updates.length ? [{ id: 'gf-update', label: t('on.act.update'), icon: <Icon name="refresh" size={15} />, hint: part(updates.length), onSelect: () => updates.forEach(actions.update) }] : []),
      // Gỡ hỏi lại từng họ nên chỉ làm một họ mỗi lần.
      ...(one && one.availability !== 'notDownloaded' ? [{ id: 'gf-remove', label: t('on.act.remove'), icon: <Icon name="x" size={15} />, danger: true, onSelect: () => actions.remove(one) }] : []),
    ];
  };
  const scope: FamilyScope = {
    query, rev,
    mark: c => <GfStateMark card={c} job={jobs.get(c.family) ?? (actions.pending.has(c.family) ? 'pending' : undefined)} />,
    entries,
    open: c => setQuick(c.key),
    closePeek: () => setQuick(null),
    onResult: (n, out) => { setTotal(n); setExcluded(out); setError(null); },
    onError: e => setError(codeOf(e)),
    changed: () => useOnlineStore.getState().bump(),
    // Mục Yêu thích đếm font có trên máy: sao họ chưa tải thì tải về Library (dấu yêu thích chuyển sang file khi tải xong).
    favorited: cs => {
      const missing = cs.filter(c => c.availability === 'notDownloaded');
      if (!missing.length) return;
      missing.forEach(actions.download);
      useNoticeStore.getState().push({ kind: 'info', text: missing.length === 1 ? t('on.fav.download', { family: missing[0]!.family }) : t('on.fav.downloadN', { n: missing.length }) });
    },
  };
  const sortSource: SourceSort = {
    by: sort, desc, changed: sort !== 'name' || desc,
    options: SORTS.map(id => ({ id, label: t(`on.sort.${id}`), asc: t(`on.sort.${id}.asc`), desc: t(`on.sort.${id}.desc`) })),
    set: (by, d) => setSort(by as GfSort, d), reset: () => setSort('name', false),
  };

  const all = status?.familyCount ?? total ?? 0;
  const retry = () => { setError(null); setTotal(null); setAttempt(a => a + 1); void useOnlineStore.getState().refresh(api); };
  // Chưa có danh mục lưu: nói rõ cần mạng một lần, không phải "không khớp bộ lọc".
  const noCatalog = !!status && !status.available;
  const empty = (
    <div className="fa-gf-center" data-testid={noCatalog && status?.offline ? 'gf-offline' : 'gf-empty'} role="status">
      {noCatalog
        ? <><p>{t(status?.offline ? 'on.nocat.offline' : 'on.nocat')}</p><p className="fa-gf-dim">{t('on.nocat.tip')}</p><button type="button" className="fa-gf-btn" onClick={retry}>{t('on.retry')}</button></>
        : <><p>{filtered ? t('on.empty') : t('on.nocat')}</p>{filtered && <button type="button" className="fa-gf-btn" onClick={clear}>{t('on.empty.clear')}</button>}</>}
    </div>
  );

  return (
    <div className="fa-gf-page" data-testid="gf-page">
      <header ref={header} className={`fa-topbar has-groups${many ? ' has-row' : ''}`}>
        <div className="fa-ttl">
          <h1>{t('on.gf')}</h1>
          <Tooltip label={t('on.gf.tip', { n: formatNumber(all) })}><span className="fa-cnt" data-testid="gf-count" tabIndex={0}>{total === null ? '…' : filtered ? t('on.count.of', { n: formatNumber(total), total: formatNumber(all) }) : formatNumber(total)}</span></Tooltip>
          {excluded > 0 && <span className="fa-gf-excluded" data-testid="gf-excluded"><NoteMark inline kind="info" text={t('on.unmeasured.tip', { n: formatNumber(excluded) })} /><span aria-hidden>{formatNumber(excluded)}</span></span>}
          {status?.offline && !noCatalog && <Tooltip label={t('on.offline.tip', { date: status.fetchedAt ? formatDate(status.fetchedAt) : '—' })}><span className="fa-gf-offline" data-testid="gf-offline" tabIndex={0} role="img" aria-label={t('on.offline')}><Icon name="eject" size={12} /></span></Tooltip>}
        </div>
        <div className="fa-tools">
          <SearchField source={{ value: text, set: setText, placeholder: t('on.search') }} onWarm={() => { void api.queryFamilies({ sources: ['google'], limit: 1 }).catch(() => {}); }} />
          <FilterGroups api={filterApi} count={total} />
        </div>
        <span className="fa-tools-sep" aria-hidden />
        <ViewOptions source={sortSource} />
        {many && <div className="fa-family-row"><FamilySelectionBar /></div>}
      </header>
      <div className="fa-gf-body">
        <div className="fa-gf-main">
          {error
            ? <div className="fa-gf-center" role="alert"><p>{t('on.error')}</p><p className="fa-gf-dim">{errText(error)}</p><button type="button" className="fa-gf-btn" onClick={retry}>{t('on.retry')}</button></div>
            : <FamilyGrid key={attempt} scope={scope} api={api} loader={loader} query={NO_QUERY} sample={sample.trim()} fontSize={fontSize} bottomInset={COMPOSER_INSET} emptyState={empty} />}
          <SampleComposer />
        </div>
        {many && <SelectionPeek />}
        {quick && !many && <GfQuickView api={api} familyKey={quick} rev={rev} preview={preview} busy={jobs.has(quick.family) || actions.pending.has(quick.family)} actions={actions} onClose={() => { setQuick(null); useFamilySelection.getState().clear(); }} />}
      </div>
      {actions.dialog}
    </div>
  );
}
