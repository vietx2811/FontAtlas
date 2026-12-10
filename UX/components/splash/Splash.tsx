// Splash khi mở app (cũng là phần mở đầu của onboarding lần đầu — một component duy nhất).
// "FontAtlas" hiện ra bằng cách đảo font NGẪU NHIÊN (từ thư viện của người dùng, lọc an toàn; thiếu thì dùng font đóng gói), nhịp chậm dần,
// từng ký tự khoá lệch nhịp; frame cuối: "Font" = Newsreader, "Atlas" = Inter, CÙNG x-height, 'F' cao bằng 'A', chung baseline, không khoảng trắng.
// Gắn với khởi động thật: chưa `ready` thì đảo tiếp (không khoá chữ nào), thời gian tối thiểu như cũ; chậm thì nói đang chuẩn bị, quá lâu thì cho vào.
// Bấm/phím bất kỳ = bỏ qua (chưa sẵn sàng thì nhớ lại, bỏ qua ngay khi xong). prefers-reduced-motion = hiện thẳng frame cuối. Không chặn app: chỉ là lớp phủ, app dựng song song bên dưới.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Api } from '../../api';
import { t } from '../../i18n';
import { sharedFontLoader } from '../../features/library-grid/sharedLoader';
import { setSplashOpen } from './splashState';
import { usePrefersReducedMotion } from '../onboarding/blueprint';
import { BUNDLED_POOL, EXIT_LETTER_MS, EXIT_MS, EXIT_QUICK_LETTER_MS, EXIT_QUICK_MS, EXIT_QUICK_STAGGER_MS, EXIT_STAGGER_MS, FADE_MS, MORPH_LOCK_MS, morphMs, MAX_USER_FONTS, REDUCED_HOLD_MS, SANS_PART, SERIF_PART, SLOW_MS, GIVE_UP_MS, SPLASH_MS, TICKS, WORD, charSize, finalFont, lockTick, pickFonts, stepSlots, tickDelays, xRatio, type PoolFont, type Slot } from './splashModel';
import { SANS } from './wordmarkMetrics';
import './splash.css';

type Props = {
  /** Có api thì lấy font ngẫu nhiên từ thư viện; không (hoặc thư viện trống) thì chỉ font đóng gói. */
  api?: Pick<Api, 'queryFaces' | 'startupStatus'> & Parameters<typeof sharedFontLoader>[0];
  onDone(): void; durationMs?: number; rand?: () => number;
  /** Chỉ QA/ảnh chụp: không tự kết thúc. */ hold?: boolean;
  /** App phía dưới đã dùng được chưa; chưa thì splash chờ. */ ready?: boolean;
  /** Hết kiên nhẫn: cho vào app dù chưa xong. */ onLate?(): void;
};

/** x-height/em đo bằng canvas với font đã nạp; null khi không đo được (jsdom) hoặc kết quả vô lý. */
export function measureXRatio(family: string): number | null {
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return null;
    ctx.font = `200px "${family}"`;
    const m = ctx.measureText('x');
    const r = m.actualBoundingBoxAscent / 200;
    return r > 0.25 && r < 0.9 ? r : null;
  } catch { return null; }
}

/** keyup của phím vừa bỏ qua splash cũng không được tới phần dưới. */
const swallowUp = (e: KeyboardEvent) => { if (!(e.metaKey || e.ctrlKey || e.altKey)) { e.stopPropagation(); e.stopImmediatePropagation(); } };

const initialSlots = (final: boolean, pool: readonly PoolFont[], rand: () => number): Slot[] =>
  Array.from({ length: WORD.length }, (_, i) => final ? { font: finalFont(i), locked: true } : { font: pool[Math.floor(rand() * pool.length)], locked: false });

type Ghost = { font: PoolFont; size: number; n: number };

export function Splash({ api, onDone, durationMs = SPLASH_MS, rand = Math.random, hold = false, ready = true, onLate }: Props): React.JSX.Element {
  const reduced = usePrefersReducedMotion();
  const pool = useRef<PoolFont[]>([...BUNDLED_POOL]);
  const [slots, setSlots] = useState<Slot[]>(() => initialSlots(reduced, pool.current, rand));
  const [final, setFinal] = useState(reduced);
  // null = đang chạy; 'outline' = từng chữ ra nét viền rồi mất; 'fade' = mờ đi (bỏ qua, hoặc giảm chuyển động).
  const [exit, setExit] = useState<'outline' | 'fade' | null>(null);
  const [quick, setQuick] = useState(false);
  // Morph: mỗi ký tự giữ lớp font CŨ (ghost) mờ dần chồng lên lớp font mới hiện dần, qua bộ lọc gooey; `n` đổi mỗi nhịp để hoạt ảnh chạy lại.
  const [ghosts, setGhosts] = useState<Array<Ghost | null>>(() => Array.from({ length: WORD.length }, () => null));
  const [morph, setMorph] = useState(0);
  const [tickN, setTickN] = useState(0);
  const prevSlots = useRef<Slot[] | null>(null);
  const slotsRef = useRef<Slot[]>([]);
  const leaving = exit !== null;
  const done = useRef(onDone); done.current = onDone;
  const late = useRef(onLate); late.current = onLate;
  const isReady = useRef(ready); isReady.current = ready;
  const wantSkip = useRef(false);
  const [slow, setSlow] = useState(false);
  const [reducedShown, setReducedShown] = useState(false);

  // Báo "splash đang mở" để Onboarding/phím tắt không nhận phím bên dưới.
  useEffect(() => { setSplashOpen(true); return () => setSplashOpen(false); }, []);
  slotsRef.current = slots;
  const left = useRef<'outline' | 'fade' | 'pending' | null>(null); const lock = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const fade = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { clearTimeout(fade.current); clearTimeout(lock.current); }, []);
  const finish = useCallback((how: 'outline' | 'fade', fast = false) => {
    // Đã bắt đầu thoát thì chỉ chạy một lần (bấm thêm giữa chuỗi nét viền không đổi sang mờ: chuỗi nhanh đã ngắn).
    if (left.current) return;
    left.current = how; setExit(how); setQuick(fast);
    clearTimeout(fade.current);
    fade.current = setTimeout(() => done.current(), how === 'outline' ? (fast ? EXIT_QUICK_MS : EXIT_MS) + FADE_MS : FADE_MS); // xong hiệu ứng mới gỡ lớp phủ
  }, []);
  /** Chốt MỌI chữ vào font cuối rồi mới ra nét viền: chữ nào đang đảo thì chờ nó morph vào font cuối xong. */
  const lockThenOutline = useCallback((fast: boolean) => {
    if (left.current) return;
    left.current = 'pending';
    const unlocked = slotsRef.current.some(x => !x.locked);
    setSlots(initialSlots(true, pool.current, rand)); setFinal(true);
    clearTimeout(lock.current);
    lock.current = setTimeout(() => { left.current = null; finish('outline', fast); }, unlocked ? MORPH_LOCK_MS : 0);
  }, [finish, rand]);

  // Font người dùng: lọc (có file thật, không ở ổ cloud, đủ glyph = ngôn ngữ eng đủ, ≤ 14), nạp qua bộ nạp preview chung, thêm vào pool khi sẵn sàng.
  useEffect(() => {
    if (!api || reduced) return;
    let dead = false; const held: Array<{ hashHex: string; faceIndex: number; fileSize: number }> = [];
    const loader = sharedFontLoader(api).loader;
    (async () => {
      // Chỉ hỏi thư viện khi backend đã sẵn sàng (splash chạy song song với BootGate): chờ tối đa ~1,5 s, không thì chỉ font đóng gói.
      for (let i = 0; i < 4; i++) {
        if ((await api.startupStatus()).phase === 'ready') break;
        if (i === 3) return;
        await new Promise(r => setTimeout(r, 450));
        if (dead) return;
      }
      if (dead) return;
      const langs = [{ code: 'eng', level: 'full' as const }];
      const first = await api.queryFaces({ langs, limit: 1 });
      if (dead || first.total === 0) return;
      const page = await api.queryFaces({ langs, offset: Math.floor(rand() * Math.max(1, first.total - 60)), limit: 60 });
      if (dead) return;
      for (const r of pickFonts(page.items, rand, MAX_USER_FONTS)) {
        const key = { hashHex: r.hashHex, faceIndex: r.faceIndex, fileSize: r.fileSize };
        held.push(key);
        loader.acquire(key, { soft: true }).then(fam => {
          if (dead || !fam) return;
          pool.current.push({ family: fam, weight: 400, ratio: measureXRatio(fam) ?? xRatio(SANS), user: true });
        }, () => { /* bỏ font này */ });
      }
    })().catch(() => { /* thư viện chưa sẵn sàng: chỉ font đóng gói */ });
    return () => { dead = true; for (const k of held) loader.release(k, { soft: true }); };
  }, [api, reduced, rand]);

  // Nhịp đảo font: chậm dần, rồi frame cuối. Chưa sẵn sàng thì dừng ngay trước nhịp khoá chữ đầu tiên và đảo tiếp.
  useEffect(() => {
    if (reduced) return;
    const delays = tickDelays(TICKS); const waitAt = lockTick(0) - 1;
    let tick = 0; let h: ReturnType<typeof setTimeout>; let waited = false; let minPassed = false;
    const leave = () => { clearTimeout(h); lockThenOutline(false); };
    const step = () => {
      if (left.current) return; // đã chốt/thoát (vd bấm bỏ qua): không đảo thêm
      if (tick === waitAt && !isReady.current) {
        waited = true;
        setMorph(morphMs(delays[waitAt])); setTickN(n => n + 1);
        setSlots(prev => stepSlots(prev, 0, pool.current, rand));
        h = setTimeout(step, delays[waitAt]);
        return;
      }
      tick += 1;
      setMorph(morphMs(delays[Math.min(tick, TICKS - 1)])); setTickN(n => n + 1);
      setSlots(prev => stepSlots(prev, tick, pool.current, rand));
      if (tick >= TICKS) { setFinal(true); if (minPassed) leave(); return; }
      h = setTimeout(step, delays[tick]);
    };
    h = setTimeout(step, delays[0]);
    // Máy bận làm nhịp đảo trễ: chốt font cuối trước khi tan, để khung viền không còn chữ nào ở font tạm.
    // Đã phải chờ app thì để chuỗi khoá chữ chạy hết rồi mới tan.
    const end = setTimeout(() => { minPassed = true; if (isReady.current && (!waited || tick >= TICKS)) leave(); }, hold ? 1e9 : durationMs);
    return () => { clearTimeout(h); clearTimeout(end); };
  }, [reduced, finish, lockThenOutline, rand, durationMs, hold]);

  // Giảm chuyển động: khung cuối đứng yên đủ lâu và app đã sẵn sàng thì mờ đi.
  useEffect(() => {
    if (!reduced || hold) return;
    const h = setTimeout(() => setReducedShown(true), REDUCED_HOLD_MS);
    return () => clearTimeout(h);
  }, [reduced, hold]);
  // Giảm chuyển động chỉ mờ đi; còn lại (kể cả bỏ qua) vẫn là từng chữ ra nét viền, chuỗi rút ngắn.
  const skipNow = useCallback(() => { if (reduced) finish('fade'); else lockThenOutline(true); }, [reduced, finish, lockThenOutline]);
  useEffect(() => { if (ready && reducedShown) finish('fade'); else if (ready && wantSkip.current) skipNow(); }, [ready, reducedShown, finish, skipNow]);

  useEffect(() => {
    if (ready || hold) return;
    const a = setTimeout(() => setSlow(true), SLOW_MS);
    const b = setTimeout(() => { late.current?.(); skipNow(); }, GIVE_UP_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [ready, hold, skipNow]);

  // Bấm hoặc phím bất kỳ → bỏ qua, và NUỐT sự kiện (capture + stopImmediatePropagation) để Esc/Enter không rơi xuống Onboarding hay phím tắt bên dưới.
  // Tổ hợp ⌘/Ctrl/Alt và phím modifier đơn lẻ không tính là "bỏ qua" và không bị nuốt.
  // Đăng ký trên WINDOW (capture) và bằng useLayoutEffect: window capture luôn chạy trước mọi listener của document (kể cả sự kiện gửi thẳng vào document, nơi WebKit chạy theo thứ tự đăng ký),
  // còn layout effect gắn listener ngay lúc commit — không có khoảng hở giữa lúc splash hiện trong DOM và lúc nó bắt được phím (máy tải nặng).
  useLayoutEffect(() => {
    const skip = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta')) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (e instanceof KeyboardEvent && e.repeat) return;
      if (isReady.current) skipNow(); else wantSkip.current = true;
    };
    window.addEventListener('keydown', skip, true); window.addEventListener('keyup', swallowUp, true); window.addEventListener('pointerdown', skip, true);
    return () => { window.removeEventListener('keydown', skip, true); window.removeEventListener('keyup', swallowUp, true); window.removeEventListener('pointerdown', skip, true); };
  }, [skipNow]);

  // Ghost: ký tự nào vừa đổi font thì giữ lớp font cũ để morph. Layout effect nên không có khung nào hiện font mới mà thiếu lớp cũ.
  useLayoutEffect(() => {
    const prev = prevSlots.current; prevSlots.current = slots;
    if (!prev || reduced) return;
    setGhosts(g => slots.map((sl, i) => {
      if (final) return null;
      const p = prev[i]; if (!p || (p.font === sl.font && p.locked === sl.locked)) return g[i];
      return { font: p.font, size: charSize(i, p), n: tickN };
    }));
  }, [slots]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fa-splash" role="status" aria-label={t('splash.label')} data-testid="splash" data-final={final} data-leaving={leaving} data-exit={exit ?? undefined}
      data-morph={!final && !leaving && !reduced ? 'on' : undefined}
      style={{ '--exit-stagger': `${quick ? EXIT_QUICK_STAGGER_MS : EXIT_STAGGER_MS}ms`, '--exit-letter': `${quick ? EXIT_QUICK_LETTER_MS : EXIT_LETTER_MS}ms`, '--exit-ms': `${quick ? EXIT_QUICK_MS : EXIT_MS}ms`, '--morph-ms': `${morph}ms` } as React.CSSProperties}>
      {/* Gooey: làm nhoè rồi cắt ngưỡng alpha — hai lớp chữ chồng nhau tan chảy vào nhau thay vì đổi cứng. Chỉ bật khi đang đảo (data-morph). */}
      <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: 'absolute' }}>
        <filter id="sp-goo" colorInterpolationFilters="sRGB" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="b" />
          <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 14 -4" />
        </filter>
      </svg>
      <div className="fa-splash-stage">
        {/* Mỗi ký tự là một span riêng nhưng SÁT nhau (không khoảng trắng); căn theo baseline chung. */}
        <div className="fa-wm" aria-hidden>
          {[...WORD].map((ch, i) => {
            const { font } = slots[i];
            // Mọi font đảo đều chỉnh theo x-height của phần Atlas (cỡ gốc 1em = --wm) nên nhìn đều nhau khi đảo; riêng 'F' khoá cuối khớp chiều cao chữ hoa.
            const size = charSize(i, slots[i]);
            const g = ghosts[i];
            return <span key={i} data-testid="splash-char" data-family={font.family} data-locked={slots[i].locked} data-part={i < SERIF_PART.length ? 'serif' : 'sans'}
              style={{ '--i': i, fontFamily: `"${font.family}", var(--font-ui)`, fontWeight: font.weight, fontSize: `${size}em` } as React.CSSProperties}>
              {g && !exit && <i key={`g${g.n}`} className="fa-wm-ghost" aria-hidden data-ch={ch} style={{ fontFamily: `"${g.font.family}", var(--font-ui)`, fontWeight: g.font.weight, fontSize: `${g.size / size}em` }} />}
              <b key={`n${g?.n ?? 0}`} className={g ? 'fa-wm-new' : undefined}>{ch}</b>
            </span>;
          })}
        </div>
      </div>
      <p className="fa-splash-hint">{slow && !ready ? t('splash.preparing') : t('splash.skip')}</p>
      <span className="sr-only">{SERIF_PART}{SANS_PART}</span>
    </div>
  );
}
