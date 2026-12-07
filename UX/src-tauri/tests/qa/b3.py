"""BLAKE3 (32 byte) thuần Python, chỉ để QA đối chiếu `files.hash` của app (app dùng blake3, không phải sha256). Chậm: chỉ dùng cho fixture nhỏ.
Kiểm đúng bằng test_library_qa.sh (vectơ rỗng + vectơ nhiều chunk/ cây)."""
import struct
M = 0xFFFFFFFF
IV = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19]
PERM = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8]
CS, CE, PA, RT = 1, 2, 4, 8
def _r(x, n): return ((x >> n) | (x << (32 - n))) & M
def _g(s, a, b, c, d, mx, my):
    s[a] = (s[a] + s[b] + mx) & M; s[d] = _r(s[d] ^ s[a], 16); s[c] = (s[c] + s[d]) & M; s[b] = _r(s[b] ^ s[c], 12)
    s[a] = (s[a] + s[b] + my) & M; s[d] = _r(s[d] ^ s[a], 8); s[c] = (s[c] + s[d]) & M; s[b] = _r(s[b] ^ s[c], 7)
def _round(s, m):
    _g(s, 0, 4, 8, 12, m[0], m[1]); _g(s, 1, 5, 9, 13, m[2], m[3]); _g(s, 2, 6, 10, 14, m[4], m[5]); _g(s, 3, 7, 11, 15, m[6], m[7])
    _g(s, 0, 5, 10, 15, m[8], m[9]); _g(s, 1, 6, 11, 12, m[10], m[11]); _g(s, 2, 7, 8, 13, m[12], m[13]); _g(s, 3, 4, 9, 14, m[14], m[15])
def _compress(cv, block, counter, blen, flags):
    s = list(cv[:8]) + IV[:4] + [counter & M, (counter >> 32) & M, blen, flags]; m = list(block)
    for i in range(7):
        _round(s, m)
        if i < 6: m = [m[p] for p in PERM]
    for i in range(8): s[i] ^= s[i + 8]; s[i + 8] ^= cv[i]
    return s
def _words(b): b = b + b"\0" * (64 - len(b)); return list(struct.unpack("<16I", b))
def _chunk(data, counter, root):
    cv = IV[:]; blocks = [data[i:i + 64] for i in range(0, len(data), 64)] or [b""]
    for i, b in enumerate(blocks):
        fl = (CS if i == 0 else 0) | ((CE | (RT if root else 0)) if i == len(blocks) - 1 else 0)
        out = _compress(cv, _words(b), counter, len(b), fl); cv = out[:8]
    return out if root else cv
def _tree(chunks, root):
    if len(chunks) == 1: return chunks[0]
    n = len(chunks); left = 1
    while left * 2 < n: left *= 2
    l = _tree(chunks[:left], False); r = _tree(chunks[left:], False)
    out = _compress(IV, l + r, 0, 64, PA | (RT if root else 0))
    return out if root else out[:8]
def blake3(data):
    n = max(1, (len(data) + 1023) // 1024)
    if n == 1: out = _chunk(data, 0, True)
    else:
        cvs = [_chunk(data[i * 1024:(i + 1) * 1024], i, False) for i in range(n)]
        out = _tree_root(cvs)
    return struct.pack("<8I", *out[:8])
def _tree_root(cvs):
    n = len(cvs); left = 1
    while left * 2 < n: left *= 2
    l = _tree(cvs[:left], False); r = _tree(cvs[left:], False)
    return _compress(IV, l + r, 0, 64, PA | RT)
