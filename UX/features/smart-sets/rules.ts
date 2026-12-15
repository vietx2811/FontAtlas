// Smart Sets: mô hình luật phía UI ⇄ RuleGroupDto của BE (một cấp lồng, mỗi điều kiện một giá trị).
import type { RuleCondDto, RuleDto, RuleGroupDto, RuleOpDto } from '../../bindings';
import type { FaceQuery } from '../library-grid/types';

export type RuleValue = string | number | boolean;
/** Một hàng trong trình soạn: nhiều giá trị = "một trong" (là) hoặc "không phải cái nào" (không là). */
export type UiRow = { field: string; op: RuleOpDto; values: RuleValue[] };
export type UiGroup = { match: 'all' | 'any'; items: Array<UiRow | UiGroup> };

export const PERSONALITY_FIELDS = ['sincerity', 'excitement', 'competence', 'sophistication', 'ruggedness'] as const;
export const MAX_CONDITIONS = 100;

const isGroup = (x: UiRow | UiGroup): x is UiGroup => 'items' in x;
const NEGATIVE: RuleOpDto[] = ['is_not'];
/** Cách hàng nhiều giá trị tự kết hợp: "là" = một trong; "không là" = không phải cái nào. */
const rowCombiner = (op: RuleOpDto): 'all' | 'any' => (NEGATIVE.includes(op) ? 'all' : 'any');
const MULTI_OK = (field: string) => !['favorite', 'variable', 'italic', 'color', 'weight', 'width', 'style_count', 'name', 'family', 'postscript_name', 'style', 'path'].includes(field);
/** Hàng này có cho nhập nhiều giá trị trong nhóm `match` không (nếu không thì UI chỉ nhận một giá trị). */
export function rowAllowsMulti(field: string, op: RuleOpDto, parent: 'all' | 'any', nested: boolean): boolean {
  if (!MULTI_OK(field) || !['is', 'is_not'].includes(op)) return false;
  return !nested || rowCombiner(op) === parent;
}

const cond = (field: string, op: RuleOpDto, value: RuleValue): RuleCondDto => ({ field, op, value });

function rowToDto(row: UiRow, parent: 'all' | 'any', nested: boolean): RuleDto | RuleDto[] | null {
  if (!row.values.length) return null;
  const conds = row.values.map(v => cond(row.field, row.op, v));
  if (conds.length === 1) return conds[0];
  if (rowCombiner(row.op) === parent) return conds;
  // Khác kiểu kết hợp với nhóm cha: cần nhóm con, chỉ có ở cấp trên cùng.
  return nested ? conds.slice(0, 1) : { match: rowCombiner(row.op), rules: conds };
}

function itemsToDto(items: Array<UiRow | UiGroup>, parent: 'all' | 'any', nested: boolean): RuleDto[] {
  const out: RuleDto[] = [];
  for (const it of items) {
    if (isGroup(it)) {
      if (nested) continue;
      const rules = itemsToDto(it.items, it.match, true);
      if (rules.length) out.push({ match: it.match, rules });
    } else {
      const d = rowToDto(it, parent, nested);
      if (d) out.push(...(Array.isArray(d) ? d : [d]));
    }
  }
  return out;
}

export function toDto(g: UiGroup): RuleGroupDto {
  return { match: g.match, rules: itemsToDto(g.items, g.match, false) };
}

const isCondDto = (r: RuleDto): r is RuleCondDto => 'field' in r;

function collapse(g: RuleGroupDto): UiRow | null {
  const cs = g.rules.filter(isCondDto);
  if (cs.length !== g.rules.length || cs.length < 2) return null;
  const { field, op } = cs[0];
  if (!cs.every(c => c.field === field && c.op === op) || rowCombiner(op) !== g.match || !MULTI_OK(field)) return null;
  return { field, op, values: cs.map(c => c.value) };
}

/** Gộp các điều kiện liền kề cùng trường + phép (cùng kiểu kết hợp với nhóm) thành một hàng nhiều giá trị. */
function mergeRows(items: Array<UiRow | UiGroup>, parent: 'all' | 'any'): Array<UiRow | UiGroup> {
  const out: Array<UiRow | UiGroup> = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    if (!isGroup(it) && prev && !isGroup(prev) && prev.field === it.field && prev.op === it.op && rowCombiner(it.op) === parent && MULTI_OK(it.field) && ['is', 'is_not'].includes(it.op)) prev.values.push(...it.values);
    else out.push(it);
  }
  return out;
}

export function fromDto(g: RuleGroupDto): UiGroup {
  const items: Array<UiRow | UiGroup> = g.rules.map(r => {
    if (isCondDto(r)) return { field: r.field, op: r.op, values: [r.value] };
    const row = collapse(r);
    if (row) return row;
    return { match: r.match, items: mergeRows(r.rules.filter(isCondDto).map(c => ({ field: c.field, op: c.op, values: [c.value] })), r.match) };
  });
  return { match: g.match, items: mergeRows(items, g.match) };
}

// ── kiểm tra, phản chiếu `validate_cond` của BE ──
const TEXT_OPS: RuleOpDto[] = ['contains', 'not_contains', 'begins_with', 'not_begins_with', 'ends_with', 'not_ends_with'];
const filled = (v: RuleValue) => typeof v === 'string' && v.trim() !== '';
export function isCondValid(c: RuleCondDto): boolean {
  const choice = c.op === 'is' || c.op === 'is_not';
  const v = c.value;
  switch (c.field) {
    case 'class': case 'subclass': case 'license': case 'format': case 'lang': case 'ot_feature': case 'gf_tag': return choice && filled(v);
    case 'vi': return choice && (v === 'full' || v === 'supported');
    case 'tag': case 'source': case 'set': return choice && typeof v === 'number' && Number.isInteger(v);
    case 'favorite': case 'variable': case 'italic': case 'color': return c.op === 'is' && typeof v === 'boolean';
    case 'weight': case 'width': case 'style_count': {
      const r = numberRange(c.field);
      return ['is', 'gte', 'lte'].includes(c.op) && typeof v === 'number' && Number.isInteger(v) && v >= r.min && v <= r.max;
    }
    case 'name': case 'family': case 'postscript_name': case 'style': case 'path': return TEXT_OPS.includes(c.op) && filled(v);
    case 'foundry': case 'designer': return (choice && typeof v === 'string') || (TEXT_OPS.includes(c.op) && filled(v));
    case 'unsupported': return true;
    default: return (PERSONALITY_FIELDS as readonly string[]).includes(c.field) && choice && v === 'high';
  }
}
export function isRulesValid(g: RuleGroupDto): boolean {
  const all: RuleCondDto[] = [];
  for (const r of g.rules) { if (isCondDto(r)) all.push(r); else all.push(...r.rules.filter(isCondDto)); }
  return all.length > 0 && all.length <= MAX_CONDITIONS && all.every(isCondValid);
}
export function conditionCount(g: RuleGroupDto): number {
  return g.rules.reduce((n, r) => n + (isCondDto(r) ? 1 : r.rules.length), 0);
}

// ── bộ lọc Library → luật ──
/** Bộ lọc không có trường luật tương ứng: chặn "Lưu thành Smart Set". */
const BLOCKERS: Array<[keyof FaceQuery, (q: FaceQuery) => boolean]> = [
  ['text', q => !!q.text?.trim()],
  ['rawAxisRanges', q => !!q.rawAxisRanges?.length],
  ['anatomy', q => !!q.anatomy?.length],
  ['traits', q => !!q.traits?.length],
  ['confidentOnly', q => !!q.confidentOnly || q.minConfidence != null],
  ['faceKeys', q => !!q.faceKeys?.length],
];

export function filtersToRules(q: FaceQuery): { rules: RuleGroupDto | null; blockers: string[] } {
  const blockers = BLOCKERS.filter(([, t]) => t(q)).map(([k]) => k as string);
  const items: UiRow[] = [];
  const push = (field: string, op: RuleOpDto, values: RuleValue[] | undefined) => { if (values?.length) items.push({ field, op, values }); };
  push('class', 'is', q.classes); push('subclass', 'is', q.subclasses);
  push('license', 'is', q.license); push('vi', 'is', q.vi ? [q.vi] : undefined);
  if (q.variable != null) push('variable', 'is', [q.variable]);
  if (q.italic != null) push('italic', 'is', [q.italic]);
  if (q.color) push('color', 'is', [true]);
  if (q.favoritesOnly) push('favorite', 'is', [true]);
  push('source', 'is', q.sourceIds);
  if (q.collectionId != null) push('set', 'is', [q.collectionId]);
  for (const id of q.tagIds ?? []) push('tag', 'is', [id]);
  if (q.langMode === 'any') push('lang', 'is', q.langs?.map(l => l.code)); else for (const l of q.langs ?? []) push('lang', 'is', [l.code]);
  push('gf_tag', 'is', q.gfTags); push('foundry', 'is', q.foundries); push('designer', 'is', q.designers);
  push('format', 'is', q.formats);
  if (q.otMode === 'any') push('ot_feature', 'is', q.otFeatures); else for (const f of q.otFeatures ?? []) push('ot_feature', 'is', [f]);
  const range = (field: string, r?: [number, number]) => { if (r) { push(field, 'gte', [r[0]]); push(field, 'lte', [r[1]]); } };
  range('weight', q.weightClass); range('width', q.widthClass); range('style_count', q.styleCount);
  for (const d of q.personality ?? []) push(d, 'is', ['high']);
  if (!items.length) return { rules: null, blockers };
  const rules = toDto({ match: 'all', items });
  return { rules: blockers.length ? null : rules, blockers };
}

/** Thang số hợp lệ của từng trường số (khớp backend: weight 100..900, width 1..9). */
export function numberRange(field: string): { min: number; max: number } {
  if (field === 'weight') return { min: 100, max: 900 };
  if (field === 'width') return { min: 1, max: 9 };
  return { min: 0, max: 1000 };
}
