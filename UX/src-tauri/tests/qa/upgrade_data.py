#!/usr/bin/env python3
"""Dữ liệu cho ca upgrade của update_e2e.sh.
  fonts <font mẫu> <thư mục> <n>   sinh n font tổng hợp (đổi bảng name)
  compare <trước.db> <sau.db>      mọi bảng/cột có ở bản TRƯỚC phải y nguyên ở bản sau (settings: từng khoá có ở bản trước)
  compare ... --rebuilt            sau khi bản CŨ dựng lại library.db: trạng thái và đường dẫn font đang bật được đổi (hash, số hàng thì không)
"""
import os, sqlite3, struct, sys

SKIP_SETTINGS = ('ui.qa.', 'ui.update.', 'update.')
# app tự ghi lại mỗi lần mở: giờ kiểm lại font đang bật
VOLATILE = {'activation_state': ('verified_at', 'updated_at')}
# hàng đợi chép vào Thư viện: được phép vơi (app chép xong ở nền), không được có hàng lạ
QUEUES = ('library_queue',)
# bản cũ dựng lại thư viện thì tự dò lại font đang bật: Library rỗng → missing_file; quét lại → đường dẫn file gốc thay cho bản chép
REBUILT = {'activation_state': ('status', 'active_path')}

def renamed(font, family, ps):
    records = [(1, family), (2, 'Regular'), (4, family + ' Regular'), (6, ps)]
    head, strings = b'', b''
    for ident, value in records:
        raw = value.encode('utf-16-be')
        head += struct.pack('>6H', 3, 1, 0x409, ident, len(raw), len(strings))
        strings += raw
    table = struct.pack('>3H', 0, len(records), 6 + 12 * len(records)) + head + strings
    out = bytearray(font) + b'\0' * (-len(font) % 4)
    offset = len(out)
    out += table + b'\0' * (-len(table) % 4)
    checksum = sum(struct.unpack_from('>I', out, i)[0] for i in range(offset, len(out), 4)) & 0xffffffff
    for i in range(struct.unpack_from('>H', out, 4)[0]):
        at = 12 + 16 * i
        if out[at:at + 4] == b'name':
            struct.pack_into('>3I', out, at + 4, checksum, offset, len(table))
            return bytes(out)
    raise SystemExit('font mẫu không có bảng name')

def fonts(base, folder, n):
    font = open(base, 'rb').read()
    os.makedirs(folder, exist_ok=True)
    for i in range(n):
        with open(os.path.join(folder, f'QaBulk{i:05d}.ttf'), 'wb') as f:
            f.write(renamed(font, f'QA Bulk {i:05d}', f'QaBulk{i:05d}-Regular'))

def ro(path):
    return sqlite3.connect(f'file:{path}?mode=ro', uri=True)

def compare(before, after, flag=None):
    a, b, bad = ro(before), ro(after), 0
    loose = REBUILT if flag == '--rebuilt' else {}
    tables = [r[0] for r in a.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name")]
    for t in tables:
        cols = [r[1] for r in a.execute(f'pragma table_info("{t}")') if r[1] not in VOLATILE.get(t, ()) + loose.get(t, ())]
        sel = f'select {",".join(chr(34) + c + chr(34) for c in cols)} from "{t}"'
        try:
            old, new = (sorted(map(repr, c.execute(sel))) for c in (a, b))
        except sqlite3.Error as e:
            print(f'  KHÁC {t}: {e}'); bad += 1; continue
        if t == 'settings':
            keep = lambda rows: {r for r in rows if not r.startswith(tuple(f"('{p}" for p in SKIP_SETTINGS))}
            lost = keep(old) - keep(new)
            print(f'  {t}: {len(keep(old))} khoá so, {len(lost)} mất/đổi')
            for r in sorted(lost):
                print('   -', r[:160])
            bad += bool(lost)
        elif t in QUEUES:
            extra = set(new) - set(old)
            print(f'  {t}: {len(old)} → {len(new)} hàng {"(vơi)" if not extra else "CÓ HÀNG LẠ"}')
            bad += bool(extra)
        else:
            same = old == new
            print(f'  {t}: {len(old)} → {len(new)} hàng {"giống" if same else "KHÁC"}')
            bad += not same
    sys.exit(1 if bad else 0)

if __name__ == '__main__':
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == 'fonts':
        fonts(args[0], args[1], int(args[2]))
    elif cmd == 'compare':
        compare(*args)
    else:
        sys.exit(__doc__)
