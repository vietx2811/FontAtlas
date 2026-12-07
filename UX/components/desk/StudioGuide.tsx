import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { ComboSuggestionDto, FaceRowDto, RoleRefDto } from '../../bindings';
import { getLocale, t } from '../../i18n';
import { faceLabel } from '../../store/nameClash';
import { Icon } from '../sidebar/icons';
import { FaceTitle } from '../ui/FaceTitle';
import { Tooltip } from '../ui/Tooltip';
import { roleGloss, roleLabel } from './deskRoles';
import { matchTexts, tooThin, warnTexts } from './pickerSources';
import { TechniqueMark } from './TechniqueMark';
import { useUiStore } from '../../store/ui';
import './studioGuide.css';

const STARTERS = 3;
const ref = (name: string): RoleRefDto => ({ name, profile: null, size: null });
const kOf = (k: { hashHex: string; faceIndex: number }) => `${k.hashHex}:${k.faceIndex}`;

/** Cặp khởi đầu từ thư viện người dùng: mốc Display là font yêu thích rồi font xem gần đây, bạn ghép do backend gợi ý; thiếu thì để backend tự chọn. */
export async function loadStarters(api: Api): Promise<ComboSuggestionDto[]> {
  const [fav, recent] = await Promise.all([
    api.queryFaces({ favoritesOnly: true, limit: STARTERS }).then(r => r.items as unknown as FaceRowDto[], () => []),
    api.recentViews(12).then(r => r.flatMap(v => (v.row && !v.row.missing ? [v.row] : [])), () => [] as FaceRowDto[]),
  ]);
  // Giao diện tiếng Việt: không mời một cặp thiếu ký tự tiếng Việt khi còn cặp đủ (xếp cặp đủ lên trước).
  const vi = getLocale() === 'vi';
  const out: ComboSuggestionDto[] = [], used = new Set<string>(), tried = new Set<string>();
  const roles = [ref('display'), ref('body')];
  const ask = (locked: Parameters<Api['suggestCombos']>[0]['locked'], k: number) =>
    api.suggestCombos({ styles: [], roles, locked, scope: 'library', caseId: null, projectVi: vi, k, seed: 1, template: null }).then(r => (vi ? [...r].sort((a, b) => a.viMissing - b.viMissing) : r), () => []);
  // Một cặp là hai HỌ khác nhau: không mời ghép một font (hay một họ) với chính nó.
  const famsOf = (c: ComboSuggestionDto) => c.slots.map(s => s.row.family.trim().toLowerCase());
  // App tự gợi ý thì không kèm cảnh báo: cặp có cảnh báo (vd cùng nhóm, tương phản thấp) không đưa vào mốc khởi đầu; cảnh báo chỉ hiện khi người dùng tự ghép.
  const clean = (c: ComboSuggestionDto) => { try { return warnTexts([...(c.reasons ?? []), ...(c.slots ?? []).flatMap(s => s.reasons ?? []), ...(c.warnings ?? [])]).length === 0; } catch { return false; } };
  const usable = (c: ComboSuggestionDto, strict = true) => { const f = famsOf(c); return f.length > 0 && new Set(f).size === f.length && !used.has(f.join('|')) && (!strict || clean(c)) && c.slots.every(s => s.role.name !== 'body' || !tooThin(s.row)); };
  const take = (c: ComboSuggestionDto | undefined, strict = true) => {
    if (c && out.length < STARTERS && usable(c, strict)) { used.add(famsOf(c).join('|')); out.push(c); }
  };
  // Song song và giới hạn số font mốc: lọc cặp sạch không được kéo dài chuỗi gọi backend tuần tự.
  const seeds: FaceRowDto[] = [];
  for (const row of [...fav, ...recent]) { if (seeds.length < STARTERS * 2 && !tried.has(row.family)) { tried.add(row.family); seeds.push(row); } }
  const perSeed = await Promise.all(seeds.map(row => ask([{ role: roles[0], face: { hashHex: row.hashHex, faceIndex: row.faceIndex } }], 6)));
  for (const r of perSeed) take(r.find(c => usable(c)));
  let pool: ComboSuggestionDto[] = [];
  if (out.length < STARTERS) { pool = await ask([], 12); for (const c of pool) take(c); }
  // Thư viện không đủ cặp sạch: lấp chỗ trống bằng cặp còn lại (thẻ mẫu không hiện cảnh báo) để Studio không trống trơn.
  if (out.length < STARTERS) for (const c of [...perSeed.flat(), ...pool]) take(c, false);
  return out;
}

/** Zero state của Pairing Studio: vài cặp khởi đầu kèm lý do ghép. Hướng dẫn từng bước là tip tuần tự (PairingTips), không còn khối cố định. */
export function StudioGuide({ api, onUse, busy }: { api: Api; onUse(c: ComboSuggestionDto): void; busy?: boolean }): React.JSX.Element {
  const [pairs, setPairs] = useState<ComboSuggestionDto[] | null>(null);
  useEffect(() => { let alive = true; void loadStarters(api).then(p => { if (alive) setPairs(p); }, () => { if (alive) setPairs([]); }); return () => { alive = false; }; }, [api]);
  return (
    <section className="fa-guide" data-testid="studio-guide" aria-label={t('guide.starters')}>
      <h3>{t('guide.starters')}</h3>
      {pairs && pairs.length === 0 && <p className="fa-guide-none" data-testid="guide-none">{t('guide.none')}</p>}
      <ul className="fa-guide-pairs" aria-busy={pairs === null}>
        {(pairs ?? []).map(c => {
          const all = [...c.reasons, ...c.slots.flatMap(s => s.reasons)];
          const found = matchTexts(all);
          const why = found.length ? found : all.length ? [t('why.neutral')] : [];
          const names = c.slots.map(s => `${roleLabel(s.role.name)}: ${faceLabel(s.row)}`).join(' · ');
          return (
            <li key={c.slots.map(s => kOf(s.face)).join('+')} data-testid="guide-pair" className="fa-note-host">
              <div className="fa-guide-sample" title={names}>{c.slots.map((s, i) => (
                <div key={s.role.name} className="fa-guide-slot" data-testid="guide-slot">
                  <Tooltip label={roleGloss(s.role.name) ?? ''}><span className="fa-guide-role" tabIndex={0}>{roleLabel(s.role.name)}</span></Tooltip>
                  <FaceTitle api={api} face={s.row} className={i === 0 ? 'fa-guide-big' : 'fa-guide-small'}>{faceLabel(s.row)}</FaceTitle>
                </div>))}</div>
              <div className="fa-guide-meta">
              <TechniqueMark reasons={[...c.reasons, ...c.warnings]} style={c.style} hideOff />
              {why.length > 0 && <Tooltip label={why.join(' · ')}><span className="fa-guide-why" data-testid="guide-why" tabIndex={0}>{why[0]}</span></Tooltip>}
              </div>
              <button type="button" className="fa-guide-use" data-testid="guide-use" disabled={busy} onClick={() => onUse(c)}>{t('guide.use')}</button>
            </li>
          );
        })}
        {pairs && pairs.length > 0 && pairs.length < STARTERS && (
          <li className="fa-guide-more" style={{ gridColumn: `span ${STARTERS - pairs.length}` }}><button type="button" data-testid="guide-more" onClick={() => useUiStore.getState().requestAddFolder()}><Icon name="plus" size={18} /><span>{t('guide.more')}</span></button></li>)}
      </ul>
    </section>
  );
}
