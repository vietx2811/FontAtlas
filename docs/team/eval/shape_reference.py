#!/usr/bin/env python3
"""Sinh bảng phân vị trục hình dáng (shape-reference-v1.json) từ CSV của `shape_dump` (mỗi họ 1 mặt).

Dùng: shape_reference.py shape.csv out.json "<nguồn: google/fonts@SHA ...>"
"""
import csv
import json
import sys

COLS = {"round": "shape_round", "inflections": "shape_inflections", "extra": "shape_extra_contours"}


def quantiles(values):
    v = sorted(values)
    out = []
    for i in range(101):
        pos = i * (len(v) - 1) / 100
        lo = int(pos)
        hi = min(lo + 1, len(v) - 1)
        out.append(round(v[lo] + (v[hi] - v[lo]) * (pos - lo), 6))
    return out


def main(csv_path, out_path, source):
    rows = list(csv.DictReader(open(csv_path)))
    q = []
    for col, ident in COLS.items():
        vals = [float(r[col]) for r in rows if r[col]]
        q.append({"id": ident, "n": len(vals), "q": quantiles(vals)})
    table = {"version": "shape-ref-v1", "source": source, "traits_version": "anatomy2-4", "quantiles": q}
    with open(out_path, "w") as f:
        json.dump(table, f, separators=(",", ":"))
        f.write("\n")


if __name__ == "__main__":
    main(*sys.argv[1:4])
