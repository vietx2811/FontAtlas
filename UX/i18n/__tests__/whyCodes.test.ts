import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DESK_I18N as vi } from '../desk'
import { EN_DESK as en } from '../en/desk'

// Mọi mã lý do mà engine Pairing có thể phát ra (core pairing.rs + suggest_pair.rs) phải có chuỗi `why.<mã>` ở cả vi và en.
const EMIT = ['family_count', 'two_display', 'license_mixed', 'pair_clash', 'spacing_ok', 'stem_ok', 'width_ok', 'criterion_ok', 'x_height_ok', 'aperture_open', 'contrast_ok', 'distinctive', 'image_close', 'gate_controlled', 'gate_experimental']

describe('why codes', () => {
  it.each(EMIT)('%s có vi + en', (code) => {
    expect((vi as Record<string, string>)[`why.${code}`], `vi ${code}`).toBeTruthy()
    expect((en as Record<string, string>)[`why.${code}`], `en ${code}`).toBeTruthy()
  })
  it('mã trong Rust đều nằm trong danh sách trên hoặc là mã có tham số', () => {
    const src = readFileSync(join(__dirname, '../../src-tauri/src/services/suggest_pair.rs'), 'utf8')
    const codes = [...src.matchAll(/code: "([a-z_0-9]+)"\.into\(\)/g)].map((m) => m[1])
    for (const c of codes) expect(EMIT, `mã ${c} chưa có trong EMIT`).toContain(c)
  })
  it('mọi mã của core pairing.rs có vi + en', () => {
    const src = readFileSync(join(__dirname, '../../src-tauri/crates/fontatlas-core/src/pairing.rs'), 'utf8')
    const codes = new Set([...src.matchAll(/Reason::(?:new|with)\("([a-z_0-9]+)"/g)].map((m) => m[1]))
    expect(codes.size).toBeGreaterThan(10)
    for (const c of codes) {
      expect((vi as Record<string, string>)[`why.${c}`], `vi ${c}`).toBeTruthy()
      expect((en as Record<string, string>)[`why.${c}`], `en ${c}`).toBeTruthy()
    }
  })
})
