// Hộp soạn điều kiện Smart Set (mock Smart Sets, màn 3–4): trái = tên + luật, phải = số font khớp.
import { useUiStore } from '../../store/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Api } from '../../api';
import type { RuleOpDto, RuleGroupDto } from '../../bindings';
import { formatNumber, t, type I18nKey } from '../../i18n';
import { FIELDS, defaultValues, fieldDef, fieldLabel, opLabel } from '../../features/smart-sets/fields';
import { fromDto, isRulesValid, numberRange, rowAllowsMulti, toDto, type RuleValue, type UiGroup, type UiRow } from '../../features/smart-sets/rules';
import { useOptions, valueLabel } from '../../features/smart-sets/useOptions';
import { useScanStore } from '../../store/scan';
import { useSmartEditor } from '../../store/smartEditor';
import { Modal } from '../Modal';
import { NoteMark } from '../ui/noteMark';
import { BetaBadge } from '../ui/BetaBadge';
import './smartEditor.css';

const isGroup = (x: UiRow | UiGroup): x is UiGroup => 'items' in x;
const newRow = (): UiRow => ({ field: 'class', op: 'is', values: [] });

/** Gắn ở gốc app: hiện hộp khi `openSmartSetEditor()` được gọi. */
export function SmartSetEditorHost({ api }: { api: Api }): React.JSX.Element | null {
  const req = useSmartEditor(s => s.req);
  return req ? <SmartSetEditor key={req.id ?? 'new'} api={api} /> : null;
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, on: () => void): void {
  useEffect(() => {
    const down = (e: Event) => { if (!ref.current?.contains(e.target as Node)) on(); };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [ref, on]);
}

function FieldMenu({ value, onPick }: { value: string; onPick(key: string): void }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickOutside(box, () => setOpen(false));
  const col = (groups: Array<'font' | 'text' | 'yours' | 'personality'>) => groups.map(g => (
    <div key={g} className="fa-sm-fgroup">
      <h5>{t(`smart.group.${g}` as I18nKey)}{g === 'personality' && <BetaBadge />}</h5>
      {FIELDS.filter(f => f.group === g).map(f => (
        <button key={f.key} type="button" role="menuitem" data-field={f.key} aria-current={f.key === value || undefined} onClick={() => { setOpen(false); onPick(f.key); }}>{fieldLabel(f.key)}</button>
      ))}
    </div>));
  return (
    <div ref={box} className="fa-sm-pop-wrap">
      <button type="button" className="fa-sm-select" aria-haspopup="menu" aria-expanded={open} aria-label={t('smart.field.pick')} onClick={() => setOpen(o => !o)}>{fieldLabel(value)}</button>
      {open && <div className="fa-sm-pop fa-sm-fieldmenu" role="menu"><div>{col(['font'])}</div><div>{col(['yours', 'text', 'personality'])}</div></div>}
    </div>
  );
}

function ValuePicker({ api, row, multi, onChange }: { api: Api; row: UiRow; multi: boolean; onChange(v: RuleValue[]): void }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickOutside(box, () => setOpen(false));
  const { opts, ready } = useOptions(api, open ? row.field : '', search);
  const TOP = 8;
  const named = opts.filter(o => o.value !== '');
  const unknown = opts.find(o => o.value === '');
  const shown = all || search ? named : named.filter((o, i) => i < TOP || row.values.includes(o.value));
  const toggle = (v: RuleValue) => {
    const has = row.values.includes(v);
    onChange(multi ? (has ? row.values.filter(x => x !== v) : [...row.values, v]) : has ? [] : [v]);
    if (!multi) setOpen(false);
  };
  const line = (v: RuleValue, label: string, count?: number) => (
    <li key={String(v)}><label><input type="checkbox" checked={row.values.includes(v)} onChange={() => toggle(v)} /><span className="l">{label}</span>{count != null && <span className="n">{formatNumber(count)}</span>}</label></li>
  );
  return (
    <div ref={box} className="fa-sm-pop-wrap">
      <button type="button" className="fa-sm-add" aria-label={t('smart.val.add')} aria-expanded={open} onClick={() => setOpen(o => !o)}>+</button>
      {open && (
        <div className="fa-sm-pop fa-sm-values" role="dialog" aria-label={fieldLabel(row.field)}>
          <h5>{fieldLabel(row.field)}</h5>
          <input type="search" autoFocus value={search} placeholder={t('smart.val.search')} aria-label={t('smart.val.search')} onChange={e => setSearch(e.target.value)} />
          {ready && !opts.length && <p className="fa-sm-none">{t('smart.val.none')}</p>}
          <ul>
            {shown.map(o => line(o.value, o.label, o.count))}
            {row.values.filter(v => v !== '' && !named.some(o => o.value === v)).map(v => line(v, valueLabel(row.field, v)))}
          </ul>
          {!all && !search && named.length > shown.length && <button type="button" className="fa-sm-more" onClick={() => setAll(true)}>{t('smart.val.more', { n: formatNumber(named.length - shown.length) })}</button>}
          {unknown && <ul className="fa-sm-unknown">{line('', t('smart.val.unknown'), unknown.count)}</ul>}
        </div>
      )}
    </div>
  );
}

function RowEditor({ api, row, parent, nested, onChange, onRemove }: { api: Api; row: UiRow; parent: 'all' | 'any'; nested: boolean; onChange(r: UiRow): void; onRemove(): void }): React.JSX.Element {
  const f = fieldDef(row.field);
  const multi = rowAllowsMulti(row.field, row.op, parent, nested);
  const setField = (key: string) => { const nf = fieldDef(key); onChange({ field: key, op: nf.ops[0], values: defaultValues(nf) }); };
  const setOp = (op: RuleOpDto) => onChange({ ...row, op, values: rowAllowsMulti(row.field, op, parent, nested) ? row.values : row.values.slice(0, 1) });
  return (
    <div className="fa-sm-row" data-field={row.field}>
      <FieldMenu value={row.field} onPick={setField} />
      {f.ops.length > 1
        ? <select className="fa-sm-select" aria-label={t('smart.field.pick')} value={row.op} onChange={e => setOp(e.target.value as RuleOpDto)}>{f.ops.map(o => <option key={o} value={o}>{opLabel(row.field, o)}</option>)}</select>
        : <span className="fa-sm-op">{opLabel(row.field, row.op)}</span>}
      <div className="fa-sm-vals">
        {f.kind === 'bool' && (
          <span className="fa-sm-seg" role="group">{[true, false].map(b => <button key={String(b)} type="button" aria-pressed={row.values[0] === b} onClick={() => onChange({ ...row, values: [b] })}>{t(b ? 'smart.val.yes' : 'smart.val.no')}</button>)}</span>
        )}
        {f.kind === 'personality' && <span className="fa-sm-chip">{t('smart.val.high')}<NoteMark kind="info" inline text={t('smart.val.personality.tip')} /></span>}
        {f.kind === 'number' && <input type="number" min={numberRange(row.field).min} max={numberRange(row.field).max} className="fa-sm-input" aria-label={fieldLabel(row.field)} placeholder={t('smart.val.number')} value={typeof row.values[0] === 'number' ? row.values[0] : ''} onChange={e => onChange({ ...row, values: e.target.value === '' ? [] : [Math.round(Number(e.target.value))] })} />}
        {f.kind === 'text' && <input type="text" className="fa-sm-input" aria-label={fieldLabel(row.field)} placeholder={t('smart.val.text')} value={String(row.values[0] ?? '')} onChange={e => onChange({ ...row, values: e.target.value === '' ? [] : [e.target.value] })} />}
        {(f.kind === 'choice' || f.kind === 'maker') && (
          <>
            {row.values.map(v => (
              <span key={String(v)} className="fa-sm-chip" data-value={String(v)}>{valueLabel(row.field, v)}
                <button type="button" aria-label={t('smart.remove')} onClick={() => onChange({ ...row, values: row.values.filter(x => x !== v) })}>×</button></span>
            ))}
            {(multi || !row.values.length) && <ValuePicker api={api} row={row} multi={multi} onChange={values => onChange({ ...row, values })} />}
            {!multi && row.values.length > 0 && <ValuePicker api={api} row={row} multi={false} onChange={values => onChange({ ...row, values })} />}
          </>
        )}
      </div>
      <button type="button" className="fa-sm-x" aria-label={t('smart.remove')} onClick={onRemove}>×</button>
    </div>
  );
}

function MatchToggle({ value, onChange }: { value: 'all' | 'any'; onChange(v: 'all' | 'any'): void }): React.JSX.Element {
  return (
    <div className="fa-sm-match"><span>{t('smart.match')}</span>
      <span className="fa-sm-seg" role="group" aria-label={t('smart.match')} title={t('smart.match.tip')}>
        {(['all', 'any'] as const).map(m => <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}>{t(`smart.${m}`)}</button>)}
      </span>
    </div>
  );
}

function SmartSetEditor({ api }: { api: Api }): React.JSX.Element {
  const req = useSmartEditor(s => s.req)!;
  const close = useSmartEditor(s => s.close);
  const editing = req.id != null;
  const [name, setName] = useState(req.name ?? (editing ? '' : t('smart.name.default')));
  const [group, setGroup] = useState<UiGroup>(() => (req.rules ? fromDto(req.rules) : { match: 'all', items: [] }));
  const [loaded, setLoaded] = useState(!editing || !!req.rules);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (loaded || req.id == null) return;
    let alive = true;
    api.smartSetRules(req.id).then(r => { if (alive) { if (r) setGroup(fromDto(r)); setLoaded(true); } }, () => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [api, req.id, loaded]);

  const dto: RuleGroupDto = useMemo(() => toDto(group), [group]);
  const valid = isRulesValid(dto);
  const [preview, setPreview] = useState<{ faces: number; families: number } | null>(null);
  useEffect(() => {
    if (!valid) { setPreview(null); return; }
    let alive = true;
    const timer = setTimeout(() => { api.previewSmartRules(dto).then(p => { if (alive) setPreview(p); }, () => { if (alive) setPreview(null); }); }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, dto, valid]);

  const setItems = (path: number | null, f: (items: Array<UiRow | UiGroup>) => Array<UiRow | UiGroup>) => setGroup(g => (
    path == null ? { ...g, items: f(g.items) } : { ...g, items: g.items.map((it, i) => (i === path && isGroup(it) ? { ...it, items: f(it.items) } : it)) }));
  const rowsOf = (items: Array<UiRow | UiGroup>, path: number | null, parent: 'all' | 'any') => items.map((it, i) => (isGroup(it)
    ? (
      <div key={i} className="fa-sm-group">
        <MatchToggle value={it.match} onChange={m => setGroup(g => ({ ...g, items: g.items.map((x, j) => (j === i && isGroup(x) ? { ...x, match: m } : x)) }))} />
        {rowsOf(it.items, i, it.match)}
        <div className="fa-sm-adds">
          <button type="button" onClick={() => setItems(i, xs => [...xs, newRow()])}>+ {t('smart.add.cond')}</button>
          <button type="button" onClick={() => setItems(null, xs => xs.filter((_, j) => j !== i))}>{t('smart.remove.group')}</button>
        </div>
      </div>
    )
    : <RowEditor key={i} api={api} row={it} parent={parent} nested={path != null} onChange={r => setItems(path, xs => xs.map((x, j) => (j === i ? r : x)))} onRemove={() => setItems(path, xs => xs.filter((_, j) => j !== i))} />));

  const canSave = loaded && valid && name.trim() !== '' && !busy;
  const save = async () => {
    if (!canSave) return;
    setBusy(true); setErr(false);
    try {
      const c = req.id != null ? await api.updateSmartSet(req.id, dto) : await api.createSmartSet(name.trim(), null, dto);
      if (req.id != null && name.trim() !== (req.name ?? name.trim())) await api.renameCollection(req.id, name.trim());
      useScanStore.getState().bump(); // sidebar nạp lại danh sách Font Sets
      // Tạo mới mà không ai dặn đi đâu (vd. từ nút + ở thanh bên): mở luôn Smart Set vừa tạo để thấy kết quả.
      if (req.onSaved) req.onSaved(c); else if (!editing) useUiStore.getState().setView(`col:${c.id}`);
      close();
    } catch { setErr(true); setBusy(false); }
  };
  return (
    <Modal title={t(editing ? 'smart.title.edit' : 'smart.title.new')} onClose={close} className="fa-smart-editor" initialFocus=".fa-sm-name">
      <div className="fa-sm-body">
        <div className="fa-sm-left">
          <input className="fa-sm-name" value={name} aria-label={t('smart.name')} placeholder={t('smart.name')} onChange={e => setName(e.target.value)} />
          <MatchToggle value={group.match} onChange={m => setGroup(g => ({ ...g, match: m }))} />
          <div className="fa-sm-rows">{rowsOf(group.items, null, group.match)}</div>
          <div className="fa-sm-adds">
            <button type="button" onClick={() => setItems(null, xs => [...xs, newRow()])}>+ {t('smart.add.cond')}</button>
            {!group.items.some(isGroup) && (
              <details className="fa-sm-opts"><summary>{t('smart.more')}</summary>
                <button type="button" onClick={() => setItems(null, xs => [...xs, { match: 'any', items: [newRow()] }])}>+ {t('smart.add.group')}</button>
              </details>
            )}
          </div>
          <div className="fa-sm-foot">
            {err ? <span className="fa-sm-err" role="alert">{t('smart.err.save')}</span> : (
              <span className="fa-sm-count" aria-live="polite">
                {preview && preview.faces === 0
                  ? <>{t('smart.count.zero')}<NoteMark kind="warn" inline text={`${t('smart.zero.tip')} ${t('smart.live.short')}`} /></>
                  : <>
                    {preview ? <>{formatNumber(preview.faces)} {t('smart.matches', { families: formatNumber(preview.families) })}</> : t(group.items.length && !valid ? 'smart.preview.invalid' : 'smart.preview.empty')}
                    <NoteMark kind="info" glyph="?" inline text={t('smart.live.short')} />
                  </>}
              </span>
            )}
            <button type="button" onClick={close}>{t('smart.cancel')}</button>
            <button type="button" className="primary" disabled={!canSave} onClick={() => void save()}
              title={!name.trim() ? t('smart.save.disabled.name') : !valid ? t('smart.save.disabled.rules') : undefined}>{t('smart.save')}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
