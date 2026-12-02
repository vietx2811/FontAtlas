# Online Sources: Google Fonts + Adobe Fonts

Date: 2026-12-02 · Status: owner-approved decisions, ready for planning

## Goal

A designer missing a font (design-file check, pairing, search) can get it from inside Font Atlas.
Sources come in exactly two types:

| Type | Members | Who controls the files |
|---|---|---|
| **Online Sources** (Nguồn trực tuyến) | Google Fonts, Adobe Fonts | Google Fonts: Font Atlas downloads into a managed folder. Adobe Fonts: Creative Cloud only. |
| **Local Folder** (Thư mục máy) | disk / cloud-drive folders the user adds | the user |

## Owner decisions (2026-12-02)

1. Google Fonts catalogue and files come from the public `google/fonts` GitHub repo. No API key.
2. The **whole Google Fonts catalogue is listed in the Sidebar** under Online Sources. Fonts download automatically when the user activates them.
3. Downloaded Google fonts go to a managed folder. The default is inside app data, and it can be changed in Settings to another disk.
4. A design file needs a font that is on Google Fonts → **download and activate right away**, no prompt.
5. A newer Google Fonts version → **notify**; the user chooses to update. No auto-update.
6. Adobe Fonts is **read-only** plus a link to fonts.adobe.com. Font Atlas cannot activate Adobe fonts (no public API; activation belongs to Creative Cloud).

## Google Fonts

### Catalogue
- A build script (`tools/gf-catalog/`) reads a pinned `google/fonts` commit. For each family it records: family, category, designers, licence (OFL/Apache/UFL), axes, subsets (incl. `vietnamese`), styles, file path and sha256 for each file, and the repo commit.
- Output `gf-catalog.json.gz` (about 1 MB) is published by the Lead as an asset of a GitHub release in this repo. The app fetches the newest catalogue at most once a day, and caches it for offline use.
- Font files are fetched from `raw.githubusercontent.com/google/fonts/<commit>/<path>`, verified against the sha256 in the catalogue, and discarded on mismatch. When GitHub fails or is slow (429/5xx/timeout/wrong bytes), the same file is fetched from the backup `cdn.jsdelivr.net/gh/google/fonts@<commit>/<path>` (https only, same sha256 check), then the main source is retried with backoff. Up to 6 families download at once (3 files each), streamed to `.part` files and renamed after the checksum matches.

### Sidebar and browsing
- Online Sources → Google Fonts shows the whole catalogue (about 1,900 families) with the same grid, filters and search as local fonts. Filters include category, axes and "Vietnamese".
- Previews of fonts that are not downloaded: fetch the Regular style of the rows that are visible, at most 4 at a time, into the preview cache. Preview files are **not** installed, activated or indexed as library fonts.
- Each card shows a state, with icon and tooltip: not downloaded / downloaded / active / update available.
- If a font of the same family already exists in a Local Folder (matched by PostScript name and version), it is marked and activation uses the local copy.

### Download + activate
- Activate a not-downloaded family → background job (sidebar tray): download all styles → verify → write files + licence text + `provenance.json` (repo commit, URL, sha256, date) into `<managed>/<family>/` → index → activate through the existing activation path.
- Deactivate never deletes. "Remove download" moves the files to the Trash, after confirmation and with undo.
- The managed folder is an internal library, not listed as a Local Folder.

### Design-file check
- Missing font found on Google Fonts → the download+activate job starts automatically. The tray shows "Đã tải từ Google Fonts / Downloaded from Google Fonts" with Undo (deactivate). Works only while Online Sources are enabled.

### Updates
- A newer catalogue with a different sha256 for a downloaded family → "update available" badge + one tray notice per catalogue update. "Update" downloads the new files beside the old ones, swaps them after verification, and moves the old ones to the Trash.

### Settings
- "Dùng nguồn trực tuyến / Use online sources" toggle, default on. When it is off: no network calls, and Online Sources are greyed with a tooltip.
- Managed folder path + "Change…": the new path must be writable; Font Atlas offers to move the existing downloads (move, not copy+delete), then re-registers them.
- Network: only GitHub (release asset + raw files) and, as a backup for font files, jsDelivr (`cdn.jsdelivr.net`). No telemetry, no user data sent.

## Adobe Fonts (read-only)
- List the fonts Creative Cloud has already activated (existing `Owner::AdobeFonts` detection). Read metadata only. **Never copy, move, convert, package or embed these files.**
- Cards show "Quản lý bởi Adobe Creative Cloud / Managed by Adobe Creative Cloud". Activate/deactivate buttons are disabled with a tooltip.
- Missing font that is not on Google Fonts or in a Local Folder → "Tìm trên Adobe Fonts / Find on Adobe Fonts" opens `https://fonts.adobe.com/search?query=<family>` in the browser. Note in tooltip: InDesign/Illustrator activate missing Adobe fonts themselves when the user is signed in to Creative Cloud.
- Delivery packs list Adobe fonts by name only.

## Ownership

| Owner | Work |
|---|---|
| 02 Rust | `tools/gf-catalog` builder; store: catalogue fetch/cache, managed folder, download + sha256 verify, provenance, update diff, change-folder move; Tauri commands. |
| 06 Activation | activate after download; design-file check → auto-fetch hook; Adobe Fonts read-only state + disabled actions; local-copy preference. |
| 05 FE | Sidebar groups (Online Sources / Local Folders); Google Fonts browsing with lazy previews; state icons + tooltips; tray jobs + Undo; Settings toggle + folder; Adobe link. All strings vi + en. |
| 07 QA | Tests with a local mock catalogue + mock file server (no real network in CI); fixtures only; folder-change and offline cases; GUI QA in a debug build with a temp data dir. |
| 08 MCP | After the 02 API is stable: MCP tools to search the Google catalogue and request download+activate (with in-app confirmation). |

## Out of scope
- Adobe Fonts activation, sync, or file access.
- Other online sources (Font Squirrel, foundry stores).
- Google Fonts API keys or fonts.google.com scraping.
