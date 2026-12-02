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
- `--max-skipped N` (instead of `--strict`): skip broken families (e.g. upstream METADATA.pb naming a font file that is not in the repo, as with ofl/calsans at 659809ed) and report them, but fail when more than N are skipped. The workflow uses `--max-skipped 5`.
