import { CmdError } from '../../api';
import { hasKey, t, type I18nKey } from '../../i18n';

export const codeOf = (e: unknown): string => (e instanceof CmdError ? e.code : 'internal');
export const errText = (code: string): string => (hasKey(`on.err.${code}`) ? t(`on.err.${code}` as I18nKey) : t('on.err.other', { code }));
const CAT_TERM: Record<string, string> = { 'sans-serif': 'class.sans', serif: 'class.serif', display: 'class.display', handwriting: 'class.handwriting', monospace: 'class.mono' };
export const GF_CATEGORIES = Object.keys(CAT_TERM);
export const catTerm = (c: string): string => CAT_TERM[c] ?? 'class';
