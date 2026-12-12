#!/usr/bin/env bash
# Kiểm SAU KHI đăng: hai repo phát hành phải khớp nhau. Chỉ ĐỌC (tải xuống), không đăng gì.
#
#   bash tools/release/check_published.sh <x.y.z> [--pkg <FontAtlas_x.y.z_aarch64.app.tar.gz cục bộ>] [--dmg <file.dmg cục bộ>]
#
# Với mỗi repo trong FONTATLAS_UPDATE_REPOS (mặc định "vietx2811/FontAtlas-releases vietx2811/FontAtlas"):
#   - tải  <gốc>/<repo>/releases/latest/download/latest.json  (bản "Latest" của repo phải là bản vừa đăng);
#   - version == <x.y.z>; url gói trỏ về release của CHÍNH repo đó (không chéo repo, không repo khác);
#   - tải gói theo url đó, tính SHA-256; tải <url>.sig và so với signature trong latest.json;
#   - (có --dmg) tải <gốc>/<repo>/releases/download/v<x.y.z>/<tên file dmg> và tính SHA-256.
# Giữa các repo: version, chữ ký, SHA-256 gói (và SHA-256 DMG) phải giống hệt; có --pkg/--dmg thì phải khớp file cục bộ.
# Lệch bất kỳ điểm nào: in rõ điểm lệch và thoát 1.
# FONTATLAS_GH_BASE: gốc GitHub (mặc định https://github.com; chỉ đổi khi kiểm bằng máy chủ giả).
set -uo pipefail
VER="${1:-}"; shift || true
[ -n "$VER" ] && [[ "$VER" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?$ ]] || { echo "dùng: check_published.sh <x.y.z> [--pkg <gói>] [--dmg <dmg>]"; exit 2; }
PKG=""; DMG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --pkg) PKG="${2:?thiếu đường dẫn sau --pkg}"; shift 2;;
    --dmg) DMG="${2:?thiếu đường dẫn sau --dmg}"; shift 2;;
    *) echo "tham số lạ: $1"; exit 2;;
  esac
done
GH="${FONTATLAS_GH_BASE:-https://github.com}"; GH="${GH%/}"
REPOS="${FONTATLAS_UPDATE_REPOS:-vietx2811/FontAtlas-releases vietx2811/FontAtlas}"
[ -z "$PKG" ] || [ -s "$PKG" ] || { echo "không thấy gói cục bộ: $PKG"; exit 2; }
[ -z "$DMG" ] || [ -s "$DMG" ] || { echo "không thấy DMG cục bộ: $DMG"; exit 2; }
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-pub-check.XXXXXX")"; trap 'rm -rf "$T"' EXIT
BAD=0
bad() { printf 'LỆCH  %s\n' "$1"; BAD=$((BAD + 1)); }
ok() { printf 'ok    %s\n' "$1"; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
# Không dùng `curl --retry`: với -f và HTTP 4xx, bản curl này thoát 0 sau khi thử lại (đã gặp) nên 404 thành "thành công".
fetch() { local i; for i in 1 2 3; do rm -f "$2"; curl -fsSL --max-time 600 -o "$2" "$1" 2>/dev/null && [ -f "$2" ] && return 0; sleep 1; done; return 1; }

LOCAL_PKG_SHA=""; [ -z "$PKG" ] || LOCAL_PKG_SHA="$(sha "$PKG")"
LOCAL_DMG_SHA=""; [ -z "$DMG" ] || LOCAL_DMG_SHA="$(sha "$DMG")"
declare -a SUMMARY=()
for r in $REPOS; do
  n="${r##*/}"; D="$T/$n"; mkdir -p "$D"
  feed="$GH/$r/releases/latest/download/latest.json"
  if ! fetch "$feed" "$D/latest.json"; then bad "$r: không tải được $feed (repo chưa có bản Latest hoặc chưa đăng latest.json)"; continue; fi
  parsed="$(python3 - "$D/latest.json" <<'PY'
import json, sys
j = json.load(open(sys.argv[1]))
p = (j.get("platforms") or {}).get("darwin-aarch64") or {}
print(j.get("version", ""), p.get("url", ""), p.get("signature", ""), sep="\t")
PY
)" || { bad "$r: latest.json không đọc được"; continue; }
  IFS=$'\t' read -r fver furl fsig <<<"$parsed"
  [ "$fver" = "$VER" ] && ok "$r: version $fver" || bad "$r: version trong latest.json là '$fver', cần '$VER'"
  want="$GH/$r/releases/download/v$VER/"
  case "$furl" in "$want"*) ok "$r: url gói trỏ về chính repo";; *) bad "$r: url gói '$furl' không bắt đầu bằng $want (trỏ sai repo/bản)";; esac
  [ -n "$fsig" ] || bad "$r: latest.json thiếu signature"
  if fetch "$furl" "$D/pkg"; then
    psha="$(sha "$D/pkg")"; ok "$r: tải được gói, SHA-256 $psha"
  else psha=""; bad "$r: không tải được gói $furl"; fi
  if fetch "$furl.sig" "$D/pkg.sig"; then
    [ "$(tr -d '\r\n' < "$D/pkg.sig")" = "$(printf '%s' "$fsig" | tr -d '\r\n')" ] && ok "$r: .sig khớp signature trong latest.json" || bad "$r: file .sig khác signature trong latest.json"
  else bad "$r: không tải được $furl.sig"; fi
  dsha=""
  if [ -n "$DMG" ]; then
    durl="$GH/$r/releases/download/v$VER/$(basename "$DMG")"
    if fetch "$durl" "$D/dmg"; then dsha="$(sha "$D/dmg")"; ok "$r: tải được DMG, SHA-256 $dsha"; else bad "$r: không tải được DMG $durl"; fi
  fi
  [ -z "$LOCAL_PKG_SHA" ] || [ "$psha" = "$LOCAL_PKG_SHA" ] || bad "$r: SHA-256 gói lệch bản cục bộ ($psha ≠ $LOCAL_PKG_SHA)"
  [ -z "$LOCAL_DMG_SHA" ] || [ "$dsha" = "$LOCAL_DMG_SHA" ] || bad "$r: SHA-256 DMG lệch bản cục bộ ($dsha ≠ $LOCAL_DMG_SHA)"
  SUMMARY+=("$r|$fver|$fsig|$psha|$dsha")
done

# So chéo giữa các repo.
first=""
for row in "${SUMMARY[@]:-}"; do
  [ -n "$row" ] || continue
  if [ -z "$first" ]; then first="$row"; continue; fi
  IFS='|' read -r r0 v0 s0 p0 d0 <<<"$first"; IFS='|' read -r r1 v1 s1 p1 d1 <<<"$row"
  [ "$v0" = "$v1" ] || bad "version lệch giữa $r0 ($v0) và $r1 ($v1)"
  [ "$s0" = "$s1" ] || bad "chữ ký lệch giữa $r0 và $r1 (cùng một .sig mới đúng)"
  [ "$p0" = "$p1" ] || bad "SHA-256 gói lệch giữa $r0 ($p0) và $r1 ($p1)"
  [ "$d0" = "$d1" ] || bad "SHA-256 DMG lệch giữa $r0 ($d0) và $r1 ($d1)"
done
[ "${#SUMMARY[@]}" -ge 2 ] || bad "cần ít nhất hai repo đọc được để so chéo (đọc được ${#SUMMARY[@]})"
echo "──"
if [ "$BAD" = 0 ]; then echo "PASS check_published $VER"; else echo "FAIL check_published $VER: $BAD chỗ lệch"; exit 1; fi
