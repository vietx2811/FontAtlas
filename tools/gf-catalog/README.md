# gf-catalog

Builds `gf-catalog.json.gz` (the Google Fonts catalogue) from a pinned checkout of `google/fonts`.
The builder is the `gf-catalog` binary of the `fontatlas-gfonts` crate (`UX/src-tauri/crates/fontatlas-gfonts`).

```bash
cd UX/src-tauri && cargo run -p fontatlas-gfonts --bin gf-catalog -- --repo <google/fonts checkout> --out gf-catalog.json.gz [--commit <sha>] [--strict]
```

- Read-only on the checkout; no network. A sparse checkout works (only `METADATA.pb`, fonts and licence files are read).
- `--commit` defaults to `git rev-parse HEAD` of the checkout; font URLs in the app are built from it.
- Output is deterministic: same checkout, same bytes.
- Without `--strict`, a broken family is skipped and reported on stderr.
