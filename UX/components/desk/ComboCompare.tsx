import { useEffect, useState } from 'react';
import type { Api } from '../../api';
import type { CaseCompareDto, ComboColumnDto, ComboDto, ComboRoleDto, FaceRowDto } from '../../bindings';
import { t, getLocale, tn } from '../../i18n';
import { useFontStatus } from '../detail/useFontFamily';
import { Icon } from '../sidebar/icons';
import { NoteMark } from '../ui/noteMark';
import { Tooltip } from '../ui/Tooltip';
import { isHeadingLike, roleGloss, roleLabel } from './deskRoles';
import { faceLabel, useNameClashes } from '../../store/nameClash';
import { ClashNote } from '../ui/ClashNote';
import { DupeLine, dupeHintOf, dupeHints } from '../compare/dupeNames';

const comboTitle = (c: { idx: number; name: string | null }): string => `${t('combo.label')} ${c.idx}${c.name && c.name !== `Combo ${c.idx}` ? ` · ${c.name}` : ''}`;
const nameOf = (r: FaceRowDto | null) => (r ? faceLabel(r) : '—');
const roleName = roleLabel;

type Edits = Readonly<Record<string, string>>;
/** Cỡ chữ trong cột so sánh (nhỏ hơn trang Edit, cùng thứ bậc). */
const SIZE: Record<string, number> = { display: 28, heading: 21, subheading: 16, accent: 14, quote: 15, body: 13, caption: 11, label: 11, numerals: 14 };
const sampleFor = (r: ComboRoleDto): string => (isHeadingLike(r) && r !== 'quote' ? t('desk.pageHeading') : r === 'numerals' ? '0123456789  1,234.56  €$₫%' : t('desk.pageBody').slice(0, r === 'body' ? 140 : 90));

/** Một vai trên trang thu nhỏ, bằng font của vai đó; vai trống nổi bật bằng ô nét đứt. */
function RoleLine({ api, role, row, text }: { api: Api; role: ComboRoleDto; row: FaceRowDto | null; text: string }): React.JSX.Element {
  // Font cloud đi qua cổng tải của backend: đang tải → ghi chú "đang tải"; lỗi/tắt công tắc → ghi chú cloud.
  const st = useFontStatus(api, row);
  const gloss = roleGloss(role);
  return (
    <div className="fa-cc-role" data-role={role} data-empty={row ? undefined : 'true'}>
      <small>{gloss ? <Tooltip label={gloss}><span data-term={`role.${role}`} tabIndex={0}>{roleName(role)}</span></Tooltip> : roleName(role)}</small>
      {row?.onCloudOnly && st.status === 'loading' && <NoteMark kind="info" inline testId="cc-cloud-loading" text={t('cloud.loading')} />}
      {row?.onCloudOnly && st.status === 'failed' && <NoteMark kind="warn" inline testId="cc-cloud" text={t('cloud.errFailed')} />}
      {row
        ? <div style={{ fontFamily: st.family ? `"${st.family}", var(--font-ui)` : undefined, fontWeight: row.weightClass ?? undefined, fontStyle: row.isItalic ? 'italic' : undefined, fontSize: SIZE[role] ?? 13, lineHeight: (SIZE[role] ?? 13) >= 20 ? 1.15 : 1.5 }}>{text}</div>
        : <div className="fa-cc-na">{t('desk.prev.empty')}</div>}
    </div>
  );
}

const reasonText = (r: string | null) => (r ? t(`cc.reason.${r}` as 'cc.reason.missing_font') : '');

/** Compare = các Combo đặt cạnh nhau (SPEC pairing-v2 §8): thứ tự cột = thứ tự trong dropdown; mỗi cột có đủ vai, font, VI, quan hệ, license. */
export function ComboCompare({ api, caseId, currentId, edits = {}, onOpen, onMain, onMove, onSaveList }: { api: Api; caseId: number; currentId: number; /** Chữ mẫu người dùng đã sửa ở Edit, theo vai. */ edits?: Edits; onOpen(id: number): void; onMain(id: number): void; onMove?(ids: number[]): void; onSaveList?(c: ComboDto): void }): React.JSX.Element {
  useNameClashes();
  const [data, setData] = useState<CaseCompareDto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; setErr(null);
    api.caseCompare(caseId, [], getLocale()).then(d => { if (alive) setData(d); }, e => { if (alive) setErr(e?.message ?? String(e)); });
    return () => { alive = false; };
  }, [api, caseId]);
  if (err) return <p role="alert" className="fa-desk-err">{t('desk.loadFail', { msg: err })}</p>;
  if (!data) return <p className="fa-desk-hint">{t('compare.loading')}</p>;
  const cols = [...data.columns].sort((a, b) => a.combo.idx - b.combo.idx);
  const swap = (i: number, d: -1 | 1) => { const ids = cols.map(c => c.combo.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; onMove?.(ids); };
  // Trùng tên xét theo từng vai (so các cột với nhau trong cùng vai).
  const hintsByRole = new Map<string, ReturnType<typeof dupeHints>>();
  for (const r of new Set(cols.flatMap(c => c.combo.slots.map(s => s.role)))) hintsByRole.set(r, dupeHints(cols.map(c => c.combo.slots.find(x => x.role === r)?.row)));
  const btn = (id: string, label: string, child: React.ReactNode, run: () => void, off?: boolean) => (
    <Tooltip label={label}><button type="button" data-testid={id} aria-label={label} aria-disabled={off || undefined} onClick={() => { if (!off) run(); }}>{child}</button></Tooltip>
  );
  return (
    <div className="fa-cc fa-cc-cols" data-testid="combo-compare">
      {cols.map((c, i) => {
        const roles: ComboRoleDto[] = c.combo.roles.length ? c.combo.roles : c.combo.slots.map(s => s.role);
        const slot = (r: ComboRoleDto) => c.combo.slots.find(s => s.role === r);
        return (
          <section key={c.combo.id} data-testid="cc-col" data-base={c.combo.id === currentId || undefined} aria-label={comboTitle(c.combo)}>
            <header>
              <b className="fa-cc-title">{comboTitle(c.combo)}</b>
              {c.combo.id === currentId && <small>{t('compare.base')}</small>}
              <span className="fa-cc-actions">
                {onMove && btn('cc-left', t('cc.moveLeft'), '‹', () => swap(i, -1), i === 0)}
                {onMove && btn('cc-right', t('cc.moveRight'), '›', () => swap(i, 1), i === cols.length - 1)}
                {btn('cc-main', c.combo.isMain ? t('combo.isMain') : t('cc.useThis'), <Icon name="star" size={13} />, () => onMain(c.combo.id), c.combo.isMain)}
                {btn('cc-open', t('cc.open'), <Icon name="edit" size={13} />, () => onOpen(c.combo.id))}
                {onSaveList && btn('cc-save-list', t('cc.saveList'), <Icon name="plus" size={13} />, () => onSaveList(c.combo), !c.combo.slots.some(s => !s.missing))}
              </span>
            </header>
            <div className="fa-cc-page" data-testid="cc-page">
              {roles.map(r => { const s = slot(r); return <RoleLine key={r} api={api} role={r} row={s && !s.missing ? s.row : null} text={edits[r] ?? sampleFor(r)} />; })}
            </div>
            <ul className="fa-cc-fonts">
              {roles.map(r => { const s = slot(r); return s ? <li key={r} data-role={r}>{nameOf(s.row)}{s.row && <ClashNote faceId={s.row.faceId} inline />}{s.missing && <NoteMark inline text={t('desk.missing')} />}{s.row && <DupeLine hint={dupeHintOf(hintsByRole.get(r)!, s.row)} />}</li> : null; })}
            </ul>
            <dl className="fa-cc-facts">
              <div data-testid="cc-vi"><dt><Tooltip label={t('cc.vi.tip')}><span tabIndex={0}>{t('cc.vi')}</span></Tooltip></dt><dd>
                {c.worstViMissing === null ? '—' : c.worstViMissing === 0 ? t('strip.viOk') : tn('strip.viMissing', { n: c.worstViMissing })}
                {c.missingCount > 0 && <NoteMark inline kind="warn" text={tn('cc.partial', { n: c.missingCount })} />}</dd></div>
              <div data-testid="cc-rel"><dt><Tooltip label={t('cc.relations.tip')}><span tabIndex={0}>{t('cc.relations')}</span></Tooltip></dt><dd>
                {c.relations.length === 0 ? <span className="fa-cc-na">{t('cc.noRelations')}</span> : c.relations.map(r => (
                  <div key={`${r.from}-${r.to}`}>{roleName(r.from)}↔{roleName(r.to)}: {r.assessment ? <Tooltip label={r.assessment.summary}><span tabIndex={0}>{r.assessment.labels.map(l => l.symbol).join('') || '○'}</span></Tooltip> : <span className="fa-cc-na">{reasonText(r.reason)}</span>}</div>
                ))}</dd></div>
              <div><dt>{t('cc.license')}</dt><dd>{c.licenses.length ? c.licenses.join(' · ') : '—'}</dd></div>
            </dl>
          </section>
        );
      })}
    </div>
  );
}
