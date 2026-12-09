import { describe, expect, it } from 'vitest';
import { LIST_PAD, LIST_MIN_H, SAMPLE_BASELINE, SAMPLE_CAP_TOP, listRowMetrics, previewBox, PX_BUCKETS, W_BUCKETS } from '../types';

describe('Danh sách: một trục dọc cho cụm info và chữ mẫu', () => {
  it('trục = tâm dải chữ (cap-height → baseline), không phải tâm hộp ảnh: ảnh dịch xuống (0.5 − tâm dải)·cao', () => {
    const px = 96; const fs = 42; const box = previewBox(px, fs).height;
    const m = listRowMetrics(px, fs, 10);
    const center = (SAMPLE_CAP_TOP + SAMPLE_BASELINE) / 2;
    expect(center).toBeLessThan(0.5); // ảnh chừa descender nên dải chữ nằm trên tâm hộp
    expect(m.shift).toBeCloseTo((0.5 - center) * box, 6);
  });
  it('sau khi dịch, tâm dải chữ trùng tâm dòng (ảnh căn giữa trong khung)', () => {
    for (const px of PX_BUCKETS) for (const fs of [18, 30, 42, 72]) {
      const box = previewBox(px, fs).height; const m = listRowMetrics(px, fs, 10);
      const bandCenterFromRowTop = m.rowHeight / 2 - box / 2 + m.shift + ((SAMPLE_CAP_TOP + SAMPLE_BASELINE) / 2) * box;
      expect(bandCenterFromRowTop).toBeCloseTo(m.rowHeight / 2, 6);
    }
  });
  it('chiều cao dòng = dải chữ + padding đều hai bên (tối thiểu để chứa cụm info), không phụ thuộc bậc w', () => {
    const px = 96; const fs = 42; const box = previewBox(px, fs).height;
    const band = (SAMPLE_BASELINE - SAMPLE_CAP_TOP) * box;
    const m = listRowMetrics(px, fs, 10);
    expect(m.rowHeight).toBe(Math.ceil(Math.max(LIST_MIN_H, band + 2 * LIST_PAD)));
    for (const w of W_BUCKETS) expect(listRowMetrics(px, fs, w).rowHeight).toBe(m.rowHeight);
  });
  it('chữ lớn: dòng cao hơn; chữ nhỏ: chạm sàn tối thiểu', () => {
    expect(listRowMetrics(96, 72, 10).rowHeight).toBeGreaterThan(listRowMetrics(96, 42, 10).rowHeight);
    expect(listRowMetrics(32, 18, 10).rowHeight).toBe(LIST_MIN_H);
  });
  it('phần dư của ảnh không bị cắt: descender (≈0.7·cao ảnh) và dấu chồng nằm trong nửa dòng ở cỡ mặc định', () => {
    const px = 96; const fs = 42; const box = previewBox(px, fs).height; const m = listRowMetrics(px, fs, 10);
    const centerY = ((SAMPLE_CAP_TOP + SAMPLE_BASELINE) / 2) * box;
    expect(0.72 * box - centerY).toBeLessThanOrEqual(m.rowHeight / 2);
    expect(centerY - 0.12 * box).toBeLessThanOrEqual(m.rowHeight / 2);
  });
});
