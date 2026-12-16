// Minh hoạ cho từng bước onboarding: bản vẽ kỹ thuật phòng lab (blueprint), glyph Inter vẽ nét rồi đổ đặc, callout đánh số, đo kích thước.
// Bước quét (o4) có hình riêng trong ScanBlocks; ở đây o4 chỉ chừa khung (slot) để ScanBlocks gắn vào qua portal.
import type { ReactNode } from 'react';
import { formatNumber, t, type I18nKey } from '../../i18n';
import type { Step } from '../../store/onboarding';
import { CAP_HEIGHT, GLYPHS, UPM, X_HEIGHT } from './glyphOutlines';
import { Callout, Dimension, GlyphArt, Guide, Readout, Sheet, VB_SQ, VB_W, circlePath, delay, glyphWidth } from './blueprint';

export const ILLUSTRATED_STEPS = ['o1', 'o2', 'o3', 'fx', 'o6', 'o7', 'o8', 'end'] as const;
type S = typeof ILLUSTRATED_STEPS[number];

export type ArtData = { legacy?: { sources: number; favorites: number; collections: number; tags: number }; sourceCounts?: number[]; fonts?: number; mins?: number };
const em = (units: number, size: number) => (units * size) / UPM;

function Welcome(): React.JSX.Element {
  const size = 210; const base = 236; const x = 170;
  const cap = base - em(CAP_HEIGHT, size); const xh = base - em(X_HEIGHT, size); const top = base - em(GLYPHS['Ặ'].top, size);
  const apex = x + em((GLYPHS.A.x0 + GLYPHS.A.x1) / 2, size);
  return (
    <>
      <Sheet fig="FIG.01 · ANATOMY" h={VB_SQ}>
      <Guide y={cap} name="cap" at={200} />
      <Guide y={xh} name="x-height" at={320} />
      <Guide y={base} name="baseline" at={440} tone="base" />
      <Dimension x={150} y1={cap} y2={base} at={1000} />
      <Dimension x={84} y1={xh} y2={base} at={1100} />
      <GlyphArt ch="Ặ" x={x} y={base} size={size} at={700} fillAt={1700} />
      {/* Nhãn nằm trên chính vạch của nó (đầu trái), đường dẫn chạy dọc vạch; số đo ở giữa thanh kích thước. */}
      <Callout term="cap_height" px={apex} py={cap} cx={40} cy={cap} at={1400} />
      <Callout term="x_height" px={x + em(449, size)} py={xh} cx={40} cy={xh} at={1520} />
      <Callout term="baseline" px={x + em(51, size)} py={base} cx={40} cy={base} at={1640} />
      <Callout term="vi_marks" px={apex} py={(top + cap) / 2 - 2} cx={apex + 38} cy={top + 6} at={1760} />
      <Readout x={144} y={(cap + base) / 2 + 4} to={CAP_HEIGHT / UPM} at={1000} anchor="end" />
      <Readout x={78} y={(xh + base) / 2 + 4} to={X_HEIGHT / UPM} at={1100} anchor="end" />
      </Sheet>
    </>
  );
}

function Legacy({ data }: { data?: ArtData }): React.JSX.Element {
  const size = 118; const base = 200;
  const w = glyphWidth('ẫ', size);
  return (
    <>
      <Sheet fig="FIG.02 · MIGRATION" h={VB_SQ}>
      <g className="bp-frame old" style={delay(100)}><rect x="40" y="64" width="160" height="176" rx="6" /><text x="52" y="82" className="bp-tag">v1</text></g>
      <g className="bp-frame new" style={delay(500)}><rect x="280" y="64" width="160" height="176" rx="6" /><text x="292" y="82" className="bp-tag">v2</text></g>
      <GlyphArt ch="ẫ" x={120 - w / 2} y={base} size={size} at={300} fill={false} className="old" />
      <path d="M208 152H272M264 146L272 152L264 158" className="bp-flow" pathLength={1} style={delay(900)} />
      {[0, 1, 2].map(i => <rect key={i} x="208" y="147" width="8" height="10" rx="1.5" className="bp-packet" style={delay(1300 + i * 420)} />)}
      <GlyphArt ch="ẫ" x={360 - w / 2} y={base} size={size} at={1500} fillAt={2300} />
      {data?.legacy && [['src', data.legacy.sources], ['fav', data.legacy.favorites], ['col', data.legacy.collections], ['tag', data.legacy.tags]].map(([k, n], i) => (
        <g key={String(k)}>
          <text x="52" y={104 + i * 14} className="bp-tag bp-dim" style={delay(700 + i * 120)}>{t(`onb.tag.${k}` as I18nKey, { n })}</text>
          <text x="292" y={104 + i * 14} className="bp-tag bp-dim" style={delay(2300 + i * 120)}>{t(`onb.tag.${k}` as I18nKey, { n })}</text>
        </g>
      ))}
      </Sheet>
    </>
  );
}

function Tray({ data }: { data?: ArtData }): React.JSX.Element {
  const tiles = ['A', 'a', 'g', 'H', 'x', 'ê'];
  const size = 40;
  return (
    <>
      <Sheet fig="FIG.03 · SAMPLE TRAY" h={VB_SQ}>
      <path className="bp-tray" pathLength={1} style={delay(150)} d="M64 124V104a6 6 0 0 1 6-6h88l16 22h236a6 6 0 0 1 6 6V252a6 6 0 0 1-6 6H70a6 6 0 0 1-6-6z" />
      {tiles.map((ch, i) => {
        const col = i % 3; const row = Math.floor(i / 3);
        const cx = 84 + col * 108; const cy = 150 + row * 52;
        return (
          <g key={ch} data-well={i}>
            <rect x={cx} y={cy} width="92" height="42" rx="4" className="bp-well" />
            {data?.sourceCounts?.[i] !== undefined && <text x={cx + 88} y={cy + 11} textAnchor="end" className="bp-tag bp-dim" style={delay(1400 + i * 120)}>{formatNumber(data.sourceCounts[i]!)}</text>}
            <g className="bp-drop" style={delay(700 + i * 260)}>
              <GlyphArt ch={ch} x={cx + 46 - glyphWidth(ch, size) / 2} y={cy + 30} size={size} at={900 + i * 260} fillAt={1200 + i * 260} sw={1.2} />
            </g>
          </g>
        );
      })}
      <path d="M240 36V84M232 76L240 84L248 76" className="bp-flow" pathLength={1} style={delay(300)} />
      {data?.fonts !== undefined && <text x="76" y="116" className="bp-tag bp-dim" style={delay(1600)}>{t('onb.tag.fonts', { n: formatNumber(data.fonts) })}</text>}
      </Sheet>
    </>
  );
}

/** Nhập từ FontExplorer X: danh sách Set và vài chip tag đi vào cửa sổ FontAtlas. */
function Import(): React.JSX.Element {
  const size = 64; const w = glyphWidth('A', size) + glyphWidth('a', size);
  return (
    <>
      <Sheet fig="FIG.05 · IMPORT" h={VB_SQ}>
      <rect x="40" y="88" width="148" height="112" rx="6" className="bp-frame-box" style={delay(150)} />
      {[0, 1, 2].map(i => (
        <g key={i} data-set={i}>
          <rect x="56" y={108 + i * 30} width="14" height="14" rx="3" className="bp-wire" />
          <rect x="80" y={112 + i * 30} width={[88, 68, 80][i]} height="6" rx="3" className="bp-bar" style={delay(600 + i * 180)} />
        </g>
      ))}
      {[[40, 56], [104, 42], [154, 34]].map(([x, wd], i) => (
        <g key={x} data-chip={i}>
          <rect x={x} y="216" width={wd} height="24" rx="12" className="bp-wire" />
          <circle cx={x! + 12} cy="228" r="3" className="bp-dot" />
        </g>
      ))}
      <path d="M204 168H262M254 160L262 168L254 176" className="bp-flow" pathLength={1} style={delay(900)} />
      {[0, 1, 2].map(i => <rect key={i} x="200" y="163" width="8" height="10" rx="1.5" className="bp-packet" style={delay(1300 + i * 420)} />)}
      <g className="bp-window" style={delay(1100)}>
        <rect x="272" y="88" width="168" height="160" rx="8" className="bp-wire" />
        <path d="M272 112H440M328 112V248" className="bp-wire" />
        {[0, 1, 2].map(i => <circle key={i} cx={286 + i * 13} cy="100" r="3" className="bp-dot" />)}
        {[0, 1, 2].map(i => <rect key={i} x="282" y={126 + i * 18} width="36" height="5" rx="2.5" className="bp-bar" style={delay(1800 + i * 200)} />)}
        <GlyphArt ch="A" x={384 - w / 2} y={190} size={size} at={1600} fillAt={2300} />
        <GlyphArt ch="a" x={384 - w / 2 + glyphWidth('A', size)} y={190} size={size} at={1800} fillAt={2500} />
        {[[342, 36], [386, 30]].map(([x, wd]) => <rect key={x} x={x} y="212" width={wd} height="16" rx="8" className="bp-wire" />)}
      </g>
      </Sheet>
    </>
  );
}

function Embedding({ data }: { data?: ArtData }): React.JSX.Element {
  const size = 188; const base = 236; const x = 52; const w = glyphWidth('ê', size);
  const top = base - em(GLYPHS['ê'].top, size);
  const pts: React.JSX.Element[] = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) {
    const px = x + 8 + c * ((w - 16) / 4); const py = top + 14 + r * ((base - top - 28) / 5);
    pts.push(<circle key={`${r}${c}`} cx={px} cy={py} r="2.2" className="bp-sample" style={delay(1000 + ((r * 5 + c) * 53) % 700)} />);
  }
  return (
    <>
      <Sheet fig="FIG.06 · FEATURE SCAN" h={VB_SQ}>
      <GlyphArt ch="ê" x={x} y={base} size={size} at={250} fillAt={1800} className="ghost" />
      {pts}
      <rect x={x - 8} y={top} width={w + 16} height="3" className="bp-beam sweep" style={{ ...delay(900), ['--travel' as string]: `${base - top}px` }} />
      {/* Điểm lấy mẫu có nhãn ngay trên glyph; không còn biểu đồ cột. */}
      <Callout term="contrast" px={x + w * 0.2} py={top + 60} cx={x + w + 22} cy={top + 6} at={1500} />
      <Callout term="weight_class" px={x + w * 0.5} py={top + 110} cx={x + w + 22} cy={base - 36} at={1650} />
      <Callout term="x_height" px={x + w * 0.9} py={base - em(X_HEIGHT, size)} cx={x + w + 22} cy={base - em(X_HEIGHT, size)} at={1800} />
      <text x={x + w + 16} y={base + 26} className="bp-tag bp-dim" style={delay(1000)}>{t('onb.tag.dl', { mins: data?.mins ?? 0 })}</text>
      </Sheet>
    </>
  );
}

function Activate(): React.JSX.Element {
  const size = 92; const w = glyphWidth('ă', size);
  return (
    <>
      <Sheet fig="FIG.07 · PROTOTYPE" h={VB_SQ}>
      <rect x="48" y="130" width="112" height="112" rx="6" className="bp-frame-box" style={delay(150)} />
      <GlyphArt ch="ă" x={104 - w / 2} y={206} size={size} at={400} fillAt={1100} className="src" />
      <Callout term="activate" px={150} py={77} cx={176} cy={46} at={1200} />
      <g className="bp-switch" style={delay(1000)}><rect x="86" y="62" width="64" height="30" rx="15" className="bp-pill" /><circle cx="101" cy="77" r="11" className="bp-knob" /></g>
      <path d="M168 186H236" className="bp-flow dash" pathLength={1} style={delay(1400)} />
      <g className="bp-window" style={delay(1500)}>
        <rect x="244" y="104" width="196" height="148" rx="8" className="bp-wire" />
        <path d="M244 128H440" className="bp-wire" />
 {[0, 1, 2].map(i => <circle key={i} cx={258 + i * 13} cy="116" r="3" className="bp-dot" />)}
        <text x="342" y="119" textAnchor="middle" className="bp-tag bp-dim">{t('onb.tag.app')}</text>
        <GlyphArt ch="ă" x={342 - w / 2} y={220} size={size} at={1900} fillAt={2400} className="fly" />
        <rect x="262" y="142" width="60" height="5" rx="2.5" className="bp-bar" style={delay(2400)} />
        <rect x="360" y="142" width="62" height="5" rx="2.5" className="bp-bar" style={delay(2500)} />
      </g>
      </Sheet>
    </>
  );
}

function Connect(): React.JSX.Element {
  const size = 72; const w = glyphWidth('A', size) + glyphWidth('a', size);
  return (
    <>
      <Sheet fig="FIG.08 · MCP" h={VB_SQ}>
      <rect x="48" y="104" width="148" height="132" rx="6" className="bp-frame-box" style={delay(150)} />
      <GlyphArt ch="A" x={122 - w / 2} y={196} size={size} at={400} fillAt={1200} />
      <GlyphArt ch="a" x={122 - w / 2 + glyphWidth('A', size)} y={196} size={size} at={600} fillAt={1400} />
      <path d="M204 170H274M266 162L274 170L266 178" className="bp-flow" pathLength={1} style={delay(900)} />
      <text x="239" y="156" textAnchor="middle" className="bp-tag bp-dim" style={delay(1000)}>{t('onb.tag.mcp')}</text>
      {[0, 1, 2].map(i => <rect key={i} x="204" y="165" width="8" height="10" rx="1.5" className="bp-packet" style={delay(1300 + i * 420)} />)}
      <g className="bp-window" style={delay(1100)}>
        <rect x="284" y="104" width="148" height="132" rx="8" className="bp-wire" />
        <path d="M284 128H432" className="bp-wire" />
        {[0, 1, 2].map(i => <circle key={i} cx={298 + i * 13} cy="116" r="3" className="bp-dot" />)}
        {[[150, 108], [168, 84], [186, 96]].map(([y, wd], i) => <rect key={y} x="302" y={y} width={wd} height="6" rx="3" className="bp-bar" style={delay(1800 + i * 200)} />)}
      </g>
      </Sheet>
    </>
  );
}

function Done(): React.JSX.Element {
  return (
    <>
      <Sheet fig="FIG.09 · COMPLETE" h={VB_SQ}>
      <Guide y={238} name="baseline" at={200} tone="base" />
      <Guide y={238 - em(X_HEIGHT, 150)} name="x-height" at={320} />
      <GlyphArt ch="A" x={100} y={238} size={150} at={500} fillAt={1500} />
      <GlyphArt ch="a" x={100 + glyphWidth('A', 150) + 6} y={238} size={150} at={800} fillAt={1700} />
      <path d={circlePath(388, 104, 34)} className="bp-ring-solid" pathLength={1} style={delay(1600)} />
      <path d="M372 105l11 11 21-23" className="bp-tick-mark" pathLength={1} style={delay(2100)} />
      <Readout x={440} y={252} to={X_HEIGHT / CAP_HEIGHT} unit="x / cap" at={1700} anchor="end" />
      </Sheet>
    </>
  );
}

const ART: Record<S, (p: { data?: ArtData }) => React.JSX.Element> = { o1: Welcome, o2: Legacy, o3: Tray, fx: Import, o6: Embedding, o7: Activate, o8: Connect, end: Done };

/** Khung hình (stage) của một bước. `slotRef` chỉ dùng ở o4: nơi ScanBlocks gắn hình quét vào. */
export function Illustration({ step, slotRef, data }: { step: Step | S; slotRef?: (el: HTMLDivElement | null) => void; data?: ArtData }): React.JSX.Element | null {
  if (step === 'o4') return <figure className="fa-stage" data-step="o4"><div className="fa-stage-slot" ref={slotRef} /></figure>;
  const Art = (ART as Record<string, ((p: { data?: ArtData }) => React.JSX.Element) | undefined>)[step];
  if (!Art) return null;
  const node: ReactNode = <Art data={data} />;
  return (
    <figure className="fa-stage" data-step={step}>
      <svg className="fa-bp" role="img" aria-label={t(`onb.art.${step}` as I18nKey)} viewBox={`0 0 ${VB_W} ${VB_SQ}`} preserveAspectRatio="xMidYMid meet">{node}</svg>
    </figure>
  );
}
