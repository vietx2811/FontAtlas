/** Các điểm rê trên thẻ family, và vị trí trục biến của mỗi điểm. */
import type { AxisCoordDto, CardStyleDto } from '../../bindings';

export type Stop = { si: number; name: string; coords: readonly AxisCoordDto[] };

/** `font-variation-settings` để CSS chạy từ vị trí cũ sang mới; font tĩnh (không toạ độ) thì không đặt. */
export function variationOf(coords: readonly AxisCoordDto[]): string | undefined {
  return coords.length ? coords.map(c => `"${c.tag}" ${c.value}`).join(', ') : undefined;
}

const same = (a: readonly AxisCoordDto[], b: readonly AxisCoordDto[]) => a.length === b.length && a.every(x => b.some(y => y.tag === x.tag && y.value === x.value));

/**
 * Thường mỗi style là một điểm. Họ chỉ có 1–2 style mà là font biến (file có named instance) thì rê qua các instance.
 * `at`: điểm ứng với style mặc định.
 */
export function familyStops(styles: readonly CardStyleDto[], defStyle: number): { stops: Stop[]; at: number } {
  const plain = { stops: styles.map((s, si) => ({ si, name: s.name, coords: s.coords })), at: defStyle };
  if (styles.length > 2 || !styles.some(s => s.face && s.instances.length > 1)) return plain;
  const seen = new Set<string>();
  const stops: Stop[] = [];
  styles.forEach((s, si) => {
    const id = s.face ? `${s.face.hashHex}:${s.face.faceIndex}` : `style:${si}`;
    if (s.face && seen.has(id)) return; // hai style chung một file: instance chỉ kể một lần
    seen.add(id);
    if (s.face && s.instances.length > 1) s.instances.forEach(i => stops.push({ si, name: i.name, coords: i.coords }));
    else stops.push({ si, name: s.name, coords: s.coords });
  });
  const exact = stops.findIndex(p => p.si === defStyle && same(p.coords, styles[defStyle]?.coords ?? []));
  return { stops, at: exact >= 0 ? exact : Math.max(0, stops.findIndex(p => p.si === defStyle)) };
}
