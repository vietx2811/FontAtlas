import type { I18nKey } from '..';
import { EN_ACTIVATION } from './activation';
import { EN_CLOUD } from './cloud';
import { EN_COMPARE_V2 } from './compareV2';
import { EN_DESK } from './desk';
import { EN_FILTER, EN_FILTER_2, EN_FILTER_3, EN_FILTER_4, EN_FILTER_5 } from './filter';
import { EN_MAIN } from './main';
import { EN_ONBOARDING } from './onboarding';
import { EN_TERMS } from './terms';
import { EN_VIEW } from './view';
import { EN_FAMILY } from './familyCard';
import { EN_ERR } from './err';
import { EN_SETTINGS } from './settings';
import { EN_DETAIL } from './detail';
import { EN_UI } from './ui';
import { EN_FACES } from './faces';
import { GF_TAGS_EN } from './gfTags';
import { PERSONALITY_EN } from './personality';
import { SMART_EN } from './smart';
import { FEX_EN } from './fex';
import { MAKERS_EN } from './makers';
import { EN_SIDEBAR } from './sidebar';
import { NOTIF_EN } from './notif';
import { DUP_EN, DUP_TERMS_EN } from './dup';
import { REPLACE_I18N_EN } from '../replace';
import { VFPAIR_I18N_EN } from '../vfpair';
import { AUTO_EN } from './auto';
import { AI_EN } from './ai';
import { ONLINE_EN } from './online';
import { LIBUI_EN } from './libui';
import { BACKUP_EN } from './backup';
import { LIBRARY_EN } from './library.en';

/** Bảng tiếng Anh: `Record<I18nKey, string>` nên tsc báo ngay khi thêm khoá vi mà quên khoá en (và ngược lại). */
export const en: Record<I18nKey, string> = {
  ...EN_TERMS, ...EN_COMPARE_V2, ...EN_ACTIVATION, ...EN_CLOUD, ...EN_FILTER, ...EN_FILTER_2, ...EN_FILTER_3, ...EN_FILTER_4, ...EN_FILTER_5, ...EN_DESK, ...EN_ONBOARDING, ...EN_VIEW, ...EN_FAMILY, ...EN_ERR, ...EN_SETTINGS, ...EN_DETAIL, ...EN_UI, ...EN_FACES, ...GF_TAGS_EN, ...PERSONALITY_EN, ...SMART_EN, ...FEX_EN, ...MAKERS_EN, ...EN_SIDEBAR, ...NOTIF_EN, ...DUP_EN, ...DUP_TERMS_EN, ...REPLACE_I18N_EN, ...VFPAIR_I18N_EN, ...AUTO_EN, ...AI_EN, ...ONLINE_EN, ...LIBUI_EN, ...BACKUP_EN, ...LIBRARY_EN, ...EN_MAIN,
};
