// Danh mục trường luật Smart Set: nhóm menu, kiểu giá trị, phép cho phép (khớp validate_cond của BE).
import type { RuleOpDto } from '../../bindings';
import { t, type I18nKey } from '../../i18n';
import { PERSONALITY_FIELDS, type RuleValue } from './rules';

export type FieldKind = 'choice' | 'maker' | 'bool' | 'number' | 'text' | 'personality';
export type FieldGroup = 'font' | 'text' | 'yours' | 'personality';
export type FieldDef = { key: string; group: FieldGroup; kind: FieldKind; ops: RuleOpDto[] };

const IS: RuleOpDto[] = ['is', 'is_not'];
const TEXT: RuleOpDto[] = ['contains', 'not_contains', 'begins_with', 'not_begins_with', 'ends_with', 'not_ends_with'];
const def = (key: string, group: FieldGroup, kind: FieldKind, ops: RuleOpDto[]): FieldDef => ({ key, group, kind, ops });

export const FIELDS: FieldDef[] = [
  def('class', 'font', 'choice', IS), def('subclass', 'font', 'choice', IS), def('lang', 'font', 'choice', IS), def('vi', 'font', 'choice', ['is']),
  def('foundry', 'font', 'maker', IS), def('designer', 'font', 'maker', IS), def('gf_tag', 'font', 'choice', IS), def('license', 'font', 'choice', IS),
  def('format', 'font', 'choice', IS), def('ot_feature', 'font', 'choice', IS),
  def('variable', 'font', 'bool', ['is']), def('italic', 'font', 'bool', ['is']), def('color', 'font', 'bool', ['is']),
  def('weight', 'font', 'number', ['is', 'gte', 'lte']), def('width', 'font', 'number', ['is', 'gte', 'lte']), def('style_count', 'font', 'number', ['is', 'gte', 'lte']),
  def('name', 'text', 'text', TEXT), def('family', 'text', 'text', TEXT), def('postscript_name', 'text', 'text', TEXT), def('style', 'text', 'text', TEXT), def('path', 'text', 'text', TEXT),
  def('tag', 'yours', 'choice', IS), def('favorite', 'yours', 'bool', ['is']), def('source', 'yours', 'choice', IS), def('set', 'yours', 'choice', IS),
  ...PERSONALITY_FIELDS.map(d => def(d, 'personality', 'personality', IS)),
];
export const FIELD_BY_KEY = new Map(FIELDS.map(f => [f.key, f]));
export const fieldDef = (key: string): FieldDef => FIELD_BY_KEY.get(key) ?? def(key, 'font', 'choice', IS);

export function fieldLabel(key: string): string {
  if ((PERSONALITY_FIELDS as readonly string[]).includes(key)) return t(`per.dim.${key}` as I18nKey);
  return t(`smart.field.${key}` as I18nKey);
}

export function opLabel(field: string, op: RuleOpDto): string {
  if (op === 'gte' || op === 'lte') return t(`smart.op.${op}` as I18nKey);
  if (op === 'is' && fieldDef(field).kind === 'number') return t('smart.op.eq');
  if (field === 'lang') return t(op === 'is' ? 'smart.op.supports' : 'smart.op.not_supports');
  if (field === 'gf_tag') return t(op === 'is' ? 'smart.op.has' : 'smart.op.not_has');
  return t(`smart.op.${op}` as I18nKey);
}

/** Giá trị mặc định khi vừa chọn trường: trường không cần chọn giá trị (bool, tính cách) có sẵn. */
export function defaultValues(f: FieldDef): RuleValue[] {
  if (f.kind === 'bool') return [true];
  if (f.kind === 'personality') return ['high'];
  return [];
}
