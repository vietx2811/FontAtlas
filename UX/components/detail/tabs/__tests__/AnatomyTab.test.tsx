import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../../api/mock';
import type { AxisReadingDto, FaceDetailDto } from '../../../../api';
import { AXIS_META, AnatomyTab, guideLinesFrom, hxgStyle, percentileWord } from '../AnatomyTab';
import * as ink from '../../../ui/inkLines';
import { TOOLTIP_DELAY_MS } from '../../../ui/Tooltip';

async function detail(): Promise<FaceDetailDto> {
  const api = createMockApi();
  const r = (await api.queryFaces({})).items.find(x => x.faceId % 3 === 0)!; // có trục không đo được
  return api.getFace({ hashHex: r.hashHex, faceIndex: 0 }, 'vi');
}
const ax = (key: string, value: number | null, quality: AxisReadingDto['quality'] = 'measured'): AxisReadingDto => ({ key, value, rawValue: value, unit: key.endsWith("_em") ? "em" : "ratio", quality, reason: null, method: null, percentile: null });

/** Chữ của hàng + nhãn các NoteMark trong hàng (chi tiết phụ nằm trong tooltip). */
/** Mặc định chỉ có sáu số chính; các test cũ cần mọi hàng nên mở "Xem tất cả" ngay sau khi vẽ. */
function renderA(ui: React.ReactElement) {
  const r = render(ui);
  const b = screen.queryByTestId('anat-showall');
  if (b) fireEvent.click(b);
  return r;
}
const rowOf = (key: string) => screen.getAllByTestId('axis-row').find(r => r.getAttribute('data-axis') === key)!;
/** Chữ trong tooltip khi rê hàng (phân vị, phân loại, giá trị gốc nằm ở đây, không còn là dấu "!"). */
async function hover(el: Element): Promise<string> {
  vi.useFakeTimers();
  fireEvent.pointerEnter(el);
  await act(async () => { await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS + 20); });
  const text = screen.queryByRole('tooltip')?.textContent ?? '';
  fireEvent.pointerLeave(el);
  vi.useRealTimers();
  return text;
}
const notes = (el: Element) => el.querySelectorAll('.fa-note').length;
const full = (el: Element): string => `${el.textContent} ${[...el.querySelectorAll('.fa-note')].map(n => n.getAttribute('aria-label')).join(' ')}`;

describe('guideLinesFrom', () => {
  it('places baseline, x-height and cap lines from the measured ink', () => {
    const l = guideLinesFrom({ cap: 0.7, x: 0.5 }, 100, 110);
    expect(l.map(x => x.id)).toEqual(['cap', 'x', 'baseline']);
    expect(l.map(x => x.y)).toEqual([40, 60, 110]);
  });
  it('drops a line that could not be measured instead of guessing', () => {
    expect(guideLinesFrom({ cap: 0.7, x: null }, 100, 110).map(x => x.id)).toEqual(['cap', 'baseline']);
  });
});

describe('Hxg is drawn with exactly the measured face', () => {
  it('uses the own family, normal weight/style, no synthesis and default variation', () => {
    const st = hxgStyle('Fam');
    expect(st).toMatchObject({ fontFamily: '"Fam"', fontWeight: 'normal', fontStyle: 'normal', fontSynthesis: 'none', fontVariationSettings: 'normal' });
  });
});

describe('percentileWord', () => {
  it('turns a percentile into words, never a number', () => {
    expect([.05, .3, .5, .7, .95].map(percentileWord)).toEqual(['rất thấp', 'thấp', 'trung bình', 'cao', 'rất cao']);
  });
});

describe('AnatomyTab', () => {
  it('draws Hxg with cap / x / baseline guide lines', async () => {
    const d = await detail();
    vi.spyOn(ink.inkProbe, 'measure').mockResolvedValue({ cap: d.axes.find(a => a.key === 'cap_height_em')!.rawValue as number, x: d.axes.find(a => a.key === 'x_height_em')!.rawValue as number });
    renderA(<AnatomyTab detail={d} family="X" />);
    const svg = screen.getByRole('img', { name: /Hxg/ });
    expect(svg.textContent).toContain('Hxg');
    await waitFor(() => expect(within(svg as unknown as HTMLElement).getAllByTestId('guide-line').length).toBe(3));
    expect(within(svg as unknown as HTMLElement).getAllByTestId('guide-line').map(l => l.getAttribute('data-line'))).toEqual(['cap', 'x', 'baseline']);
  });

  it('lists all 22 axes, each with its own icon', async () => {
    renderA(<AnatomyTab detail={await detail()} family="X" />);
    const rows = screen.getAllByTestId('axis-row');
    expect(rows.length + screen.getAllByTestId(/^trait-[ag]_storey$/).length).toBeGreaterThanOrEqual(22 - 0);
    const icons = rows.map(r => r.querySelector('[data-icon]')!.getAttribute('data-icon'));
    expect(new Set(icons).size).toBe(rows.length);
    expect(Object.keys(AXIS_META).length).toBeGreaterThanOrEqual(22);
  });

  it('shows numbers with units, estimated status and failure reasons', async () => {
    const d = await detail();
    d.axes = [ax('slant_deg', -12), {...ax('x_height_em', .523, 'estimated'), percentile: .94}, ax('spacing', null, 'failed')];
    d.axes[0].unit = 'deg'; d.axes[2].reason = 'no_latin_lowercase';
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(full(rowOf('slant_deg'))).toContain('-12');
    expect(screen.getByTestId('unit-stroke').textContent).toBe('°'); // đơn vị chung nằm ở tiêu đề nhóm
    expect(full(rowOf('x_height_em'))).toContain('0,52'); // bảng mở rộng: 2 chữ số thập phân
    expect(full(rowOf('x_height_em'))).not.toContain('0,523');
    expect(screen.getByTestId('unit-proportions-em').textContent).toBe('em');
    expect(rowOf('x_height_em').textContent).not.toContain('em');
    expect(screen.getByTestId('group-proportions').querySelector('h3')!.textContent).toContain('Tỉ lệ chữ'); // tiêu đề tiếng Việt, không Title-Case EN
    expect(full(rowOf('x_height_em'))).toContain('Ước lượng');
    expect(await hover(rowOf('x_height_em'))).toContain('P94');
    expect(full(rowOf('spacing'))).toContain('Không đo được');
    expect(full(rowOf('spacing'))).toContain('chữ thường Latin');
  });

  it('says "not applicable" instead of a failed measurement when the trait has no meaning for the face', async () => {
    const d = await detail();
    d.axes = [{ ...ax('a_storeys', null, 'failed'), reason: 'not_applicable' }];
    renderA(<AnatomyTab detail={d} family="X" />);
    const row = screen.getByTestId('axis-row');
    expect(full(row)).toContain('Không áp dụng');
    expect(full(row)).not.toContain('Không đo được');
  });

  it('góc slant thiếu unit từ backend vẫn là độ: "0,0" trong khối °, nhãn "slant" (không mã I/T)', async () => {
    const d = await detail();
    d.axes = [{ ...ax('slant_deg', 0), unit: null }, { ...ax('stem', .2), unit: 'x_height_ratio' }];
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(screen.getByTestId('unit-stroke-deg').textContent).toBe('°');
    expect(rowOf('slant_deg').querySelector('.fa-axis-value')!.textContent).toContain('0,0');
    expect(rowOf('slant_deg').textContent).toContain('slant');
    expect(rowOf('slant_deg').textContent).not.toContain('I/T');
  });

  it('keeps raw serif values, units from caps fallback, zero and missing distinct', async () => {
    const d = await detail();
    d.axes = [{...ax('serif_foot', 1.8), value: 'serif'}, {...ax('stem', .2), unit: 'cap_height_ratio'}, ax('slant_deg', 0), ax('unknown', null)];
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(full(rowOf('serif_foot'))).toContain('1,8');
    expect(full(rowOf('serif_foot')) + await hover(rowOf('serif_foot'))).toContain('có chân');
    expect(screen.getByTestId('unit-stroke-cap_height_ratio').textContent).toContain('× cap-height'); // đơn vị ở tiêu đề khối
    expect(rowOf('slant_deg').querySelector('.fa-axis-value')!.textContent).toContain('0');
    expect(full(rowOf('unknown'))).toContain('Chưa đo');
  });

  it('categorical axes read as words (a một/hai tầng), without a track', async () => {
    renderA(<AnatomyTab detail={await detail()} family="X" />);
    const a = screen.queryAllByTestId('axis-row').find(r => r.getAttribute('data-axis') === 'a_storeys');
    const c = screen.queryByTestId('trait-a_storey');
    expect(c ?? a).toBeTruthy();
    expect((c ?? a)!.querySelector('[data-track]')).toBeNull();
  });

  it('keeps percentile 0 and 1 distinct from missing, including estimated readings', async () => {
    const d = await detail();
    d.axes = [{...ax('contrast', 1), percentile: 0}, {...ax('width', 2, 'estimated'), percentile: 1}, {...ax('spacing', .2), percentile: null}];
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(await hover(rowOf('contrast'))).toContain('P0');
    expect(await hover(rowOf('width'))).toContain('P100');
    expect(full(rowOf('width'))).toContain('Ước lượng');
    expect(full(rowOf('spacing'))).not.toMatch(/P[0-9]/);
  });

  it('never uses the pairing symbols ●◐◆○ or any score', async () => {
    const { container } = renderA(<AnatomyTab detail={await detail()} family="X" />);
    expect(container.textContent).not.toMatch(/[●◐◆○◑]/);
    expect(container.textContent).not.toMatch(/%/);
  });
});


describe('AnatomyTab guides vs the displayed glyphs', () => {
  afterEach(() => vi.restoreAllMocks());
  const capOf = async () => { const d = await detail(); return d.axes.find(a => a.key === 'cap_height_em')!.rawValue as number; };
  const xOf = async () => { const d = await detail(); return d.axes.find(a => a.key === 'x_height_em')!.rawValue as number; };

  it('matching: draws lines from the ink, no note', async () => {
    const [c, x] = [await capOf(), await xOf()];
    vi.spyOn(ink.inkProbe, 'measure').mockResolvedValue({ cap: c, x });
    renderA(<AnatomyTab detail={await detail()} family="X" />);
    await waitFor(() => expect(screen.getAllByTestId('guide-line')).toHaveLength(3));
    expect(screen.queryByTestId('guides-note')).toBeNull();
  });
  it('mismatch > 1.5% em: still draws by the glyph and shows an i18n note with both values', async () => {
    const [c, x] = [await capOf(), await xOf()];
    vi.spyOn(ink.inkProbe, 'measure').mockResolvedValue({ cap: c - 0.05, x });
    renderA(<AnatomyTab detail={await detail()} family="X" />);
    const note = await screen.findByTestId('guides-note');
    expect(note.getAttribute('aria-label')).toContain('Số đo analyzer khác hình hiển thị');
    const lines = screen.getAllByTestId('guide-line');
    const cap = lines.find(l => l.getAttribute('data-line') === 'cap')!;
    expect(Number(cap.getAttribute('y1'))).toBeCloseTo(112 - (c - 0.05) * 100, 5); // theo chữ, không theo analyzer
  });
  it('font cannot be loaded (TTC face ≥ 1 / no family): no guide lines at all, with a note', async () => {
    const d = await detail(); d.row.faceIndex = 1;
    renderA(<AnatomyTab detail={d} family={null} />);
    expect(screen.queryAllByTestId('guide-line')).toHaveLength(0);
    expect((await screen.findByTestId('guides-note')).getAttribute('aria-label')).toBe('Chưa nạp được font để minh hoạ đường kẻ');
  });
  it('measuring fails (loaded family but no ink): no lines and the unavailable note', async () => {
    vi.spyOn(ink.inkProbe, 'measure').mockResolvedValue(null);
    renderA(<AnatomyTab detail={await detail()} family="X" />);
    await screen.findByTestId('guides-note');
    expect(screen.queryAllByTestId('guide-line')).toHaveLength(0);
  });

  it('legacy a/g storeys 1/2 render as the same glyph + term cell as anatomy2 (no dashed text)', async () => {
    const d = await detail();
    d.axes = [{ ...ax('a_storeys', 1), value: 1 }, { ...ax('g_storeys', 2), value: 2 }];
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(screen.queryAllByTestId('axis-row')).toHaveLength(0);
    const a = screen.getByTestId('trait-a_storey'); const g = screen.getByTestId('trait-g_storey');
    expect(a).toHaveAttribute('data-code', 'single'); expect(g).toHaveAttribute('data-code', 'double');
    expect(a.querySelector('svg')).toBeTruthy(); expect(g.querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('group-structure')).toContainElement(a);
  });

  it('numeric cells carry no "!" for percentile/category; only real issues do', async () => {
    const d = await detail();
    d.axes = [{ ...ax('stem', .2), percentile: .5 }, { ...ax('contrast', 1), percentile: .9 }, ax('stress_deg', null, 'failed'), ax('slant_deg', 3)];
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(notes(rowOf('stem'))).toBe(0);
    expect(notes(rowOf('contrast'))).toBe(0);
    expect(notes(rowOf('stress_deg'))).toBe(1); // không đo được: giữ "!" riêng
  });

  it('a wholly estimated group gets ONE "!" on its header; a lone estimated cell keeps its own', async () => {
    const d = await detail();
    d.axes = [ax('stem', .2, 'estimated'), ax('contrast', 1, 'estimated'), ax('slant_deg', 3, 'estimated'), ax('x_height_em', .5), ax('cap_height_em', .7, 'estimated'), ax('ascender_em', .8)];
    renderA(<AnatomyTab detail={d} family="X" />);
    expect(screen.getByTestId('group-note-stroke')).toBeTruthy();
    expect(notes(rowOf('stem'))).toBe(0);
    expect(screen.queryByTestId('group-note-proportions')).toBeNull(); // chỉ 1/3 ước lượng: lệch nhóm
    expect(notes(rowOf('cap_height_em'))).toBe(1);
  });
});

describe('B1: sáu số chính + Thấp/Vừa/Cao', () => {
  it('shows at most six key cells first, hides the other groups until "Xem tất cả", and the level word carries "so với N font"', async () => {
    const d = await detail();
    d.axes = d.axes.map(a => (a.key === 'x_height_em' ? { ...a, quality: 'measured', rawValue: 0.51, value: 0.51, percentile: 0.9 } : a.key === 'contrast' ? { ...a, percentile: null } : a));
    const api = createMockApi();
    vi.spyOn(api, 'axisStats').mockResolvedValue([{ axis: 'x_height_em', unit: 'em', count: 1900, min: 0, max: 1, p1: 0, p99: 1, p33: 0.4, p50: 0.45, p67: 0.5 }]);
    render(<AnatomyTab detail={d} family="X" api={api} />);
    expect(screen.getAllByTestId('key-metric').length).toBeLessThanOrEqual(6);
    expect(screen.queryAllByTestId('axis-row')).toHaveLength(0);
    const x = screen.getAllByTestId('key-metric').find(k => k.getAttribute('data-axis') === 'x_height_em')!;
    const word = await within(x).findByTestId('key-level'); // ngưỡng p33/p67 về từ axisStats
    expect(word.textContent).toBe('Cao');
    expect(x.textContent).toContain('0,51');
    expect(x.textContent).not.toContain('0,510'); // sáu số chính: 2 chữ số thập phân
    const c = screen.getAllByTestId('key-metric').find(k => k.getAttribute('data-axis') === 'contrast');
    if (c) expect(within(c).queryByTestId('key-level')).toBeNull(); // thiếu dữ liệu → không có chữ
    await waitFor(async () => expect(await hover(word)).toMatch(/1\.900 font|1,900 font/));
    fireEvent.click(screen.getByTestId('anat-showall'));
    expect(screen.getAllByTestId('axis-row').length).toBeGreaterThan(6);
    fireEvent.click(screen.getByTestId('anat-showall'));
    expect(screen.queryAllByTestId('axis-row')).toHaveLength(0);
  });
});

describe('levelFromQuantiles', () => {
  it('v < p33 low, v ≤ p67 mid, otherwise high; no thresholds → null', async () => {
    const { levelFromQuantiles } = await import('../AnatomyTab');
    const s = { count: 500, p33: 0.4, p67: 0.5 };
    expect([0.39, 0.4, 0.5, 0.51].map(v => levelFromQuantiles(v, s))).toEqual(['low', 'mid', 'mid', 'high']);
    expect(levelFromQuantiles(0.4, { count: 500, p33: null, p67: 0.5 })).toBeNull();
    expect(levelFromQuantiles(0.4, undefined)).toBeNull();
    expect(levelFromQuantiles(0.1, { count: 29, p33: 0.4, p67: 0.5 })).toBeNull(); // thư viện quá nhỏ: không so
  });
});
