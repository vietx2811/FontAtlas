import { useRef, useState, type CSSProperties } from 'react';
import { t, type I18nKey } from '../../../i18n';
import { SAMPLE_SETS } from '../../../i18n/sampleSets';
import { peekSet, usePeekSample } from '../../../store/peekSample';
import { countMissing } from '../../../features/library-grid/missingGlyphs';
import { Menu, type MenuAnchor } from '../../ui/Menu';
import { NoteMark } from '../../ui/noteMark';
import { Tooltip } from '../../ui/Tooltip';

export const WATERFALL_SIZES = [48, 32, 24, 18, 14, 11];
/** Đoạn tiếng Việt dùng chung cho tab Pairing và trang Pair these (không phải mẫu của tab Preview). */
export const PARAGRAPH = 'Hà Nội mùa thu, cây cơm nguội vàng, cây bàng lá đỏ, nằm kề bên nhau, phố xưa nhà cổ, mái ngói thâm nâu.';

type Props = { css: CSSProperties; /** Tên family đã nạp, để biết font có phủ chữ mẫu không. */ family?: string | null; weight?: number; italic?: boolean };

/** Tab Preview (Aa): mẫu tiếng Anh mặc định; chọn bộ ngôn ngữ ở danh sách thả xuống hoặc bấm vào chữ để tự gõ. */
export function SpecimenTab({ css, family = null, weight = 400, italic = false }: Props): React.JSX.Element {
  const { setId, line, para, setSet, setLine, setPara, reset } = usePeekSample();
  const set = peekSet(setId);
  const btn = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const shownLine = line ?? set.line;
  const shownPara = para ?? set.para;
  const edited = line !== null || para !== null;
  const missing = countMissing(`${shownLine}${shownPara}`, family, weight, italic) > 0;
  return (
    <>
      <div className="fa-peek-tools">
        <button ref={btn} type="button" className="fa-peek-lang" data-testid="peek-lang" data-set={setId} aria-label={t('sample.lang')} aria-haspopup="menu" aria-expanded={!!menu}
          onClick={() => setMenu(menu ? null : { rect: btn.current!.getBoundingClientRect() })}
          onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setMenu({ rect: btn.current!.getBoundingClientRect() }); } }}>
          <span className="cur">{t(`sample.set.${set.id}` as I18nKey)}</span><span className="chev" aria-hidden />
        </button>
        {menu && <Menu anchor={menu} anchorEl={btn.current} label={t('sample.lang')} focusFirst returnFocus={btn.current} onClose={() => setMenu(null)}
          entries={SAMPLE_SETS.map(o => ({ id: o.id, label: t(`sample.set.${o.id}` as I18nKey), checked: o.id === setId, onSelect: () => setSet(o.id) }))} />}
        {missing && <NoteMark inline kind="warn" testId="peek-missing-note" text={t('card.sampleMissing', { lang: t(`sample.set.${set.id}` as I18nKey) })} />}
        <Tooltip label={t('peek.resetTip')}>
          <button type="button" className="fa-peek-reset" data-testid="peek-reset" disabled={!edited} onClick={reset}>{t('peek.reset')}</button>
        </Tooltip>
      </div>
      <textarea className="fa-big fa-peek-field" data-testid="specimen-big" style={css} dir="auto" lang={set.lang} spellCheck={false} rows={4} aria-label={t('peek.editLine')}
        value={shownLine} onChange={e => setLine(e.target.value)} />
      <textarea className="fa-para fa-peek-field" data-testid="specimen-para" style={css} dir="auto" lang={set.lang} spellCheck={false} rows={7} aria-label={t('peek.editPara')}
        value={shownPara} onChange={e => setPara(e.target.value)} />
      <div className="fa-waterfall" style={css} dir="auto" lang={set.lang}>
        {WATERFALL_SIZES.map(s => (
          <div key={s} className="fa-wf-row" data-testid="waterfall-row" data-size={s}>
            <span className="fa-wf-size">{s}</span>
            <span data-sample style={{ fontSize: s }}>{shownLine}</span>
          </div>
        ))}
      </div>
    </>
  );
}
