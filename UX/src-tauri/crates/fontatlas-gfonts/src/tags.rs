//! Tag Google Fonts: `tags/all/families.csv` của google/fonts, app tự tải như một nguồn online (không đóng gói: repo không
//! tuyên bố license cho `tags/`). File không có dòng tiêu đề: `họ, vị trí trục, đường dẫn tag, điểm 0–100`.

use std::collections::HashMap;
use std::path::PathBuf;

use crate::cache::{write_atomic, Meta, Refresh, RefreshError, REFRESH_SECS};
use crate::http::{self, Got};
use crate::index::norm;

/// URL cố định theo nhánh `main` (tag đổi không kèm phát hành app).
pub const DEFAULT_TAGS_URL: &str = "https://raw.githubusercontent.com/google/fonts/main/tags/all/families.csv";
pub const FILE: &str = "gf-tags-families.csv";
pub const META: &str = "gf-tags.meta.json";
/// Bản thật ~1,4 MB.
pub const MAX_DOWNLOAD: usize = 8 * 1024 * 1024;
/// Chỉ nhận tag đạt điểm này.
pub const MIN_SCORE: u8 = 50;
/// Nhóm được hiện; còn lại (Quality, quant, Fontquant, Skip, Purpose…) là số đo nội bộ của Google.
const GROUPS: [&str; 7] = ["Expressive", "Sans", "Serif", "Slab", "Script", "Theme", "Seasonal"];

/// Nhóm không hiện ở bộ lọc tag GF nhưng engine vẫn dùng (ánh xạ class, custom tag).
const HIDDEN_GROUPS: [&str; 3] = ["Monospace", "Purpose", "Special use"];

/// Tag thuộc nhóm được hiện ở bộ lọc tag Google Fonts.
pub fn shown(path: &str) -> bool {
    path.strip_prefix('/').and_then(|p| p.split_once('/')).is_some_and(|(g, _)| GROUPS.contains(&g))
}

/// Tag theo họ (khoá = tên đã chuẩn hoá), điểm giảm dần.
#[derive(Debug, Default)]
pub struct TagTable {
    families: HashMap<String, Vec<(String, u8)>>,
}

impl TagTable {
    /// `None` = không phải file tag (không dòng nào đúng dạng), để không ghi đè bản cache bằng trang lỗi.
    pub fn parse(bytes: &[u8]) -> Option<Self> {
        let mut best: HashMap<String, HashMap<String, u8>> = HashMap::new();
        let mut valid = false;
        for line in std::str::from_utf8(bytes).ok()?.lines() {
            let [family, _, path, score] = fields(line)[..] else { continue };
            let Ok(score) = score.trim().parse::<f32>() else { continue };
            if !path.starts_with('/') || !(0.0..=100.0).contains(&score) {
                continue;
            }
            valid = true;
            let score = score.round() as u8;
            let used = shown(path) || path[1..].split_once('/').is_some_and(|(g, _)| HIDDEN_GROUPS.contains(&g));
            if used && score >= MIN_SCORE {
                let slot = best.entry(norm(family)).or_default().entry(path.to_string()).or_default();
                *slot = (*slot).max(score);
            }
        }
        let families = best
            .into_iter()
            .map(|(family, tags)| {
                let mut tags: Vec<_> = tags.into_iter().collect();
                tags.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
                (family, tags)
            })
            .collect();
        valid.then_some(Self { families })
    }

    pub fn family(&self, name: &str) -> &[(String, u8)] {
        self.families.get(&norm(name)).map(Vec::as_slice).unwrap_or_default()
    }

    /// Lọc: có ít nhất một tag trong MỖI nhóm được chọn (hoặc trong nhóm, và giữa các nhóm).
    pub fn family_matches(&self, name: &str, wanted: &[String]) -> bool {
        let have = self.family(name);
        let group = |p: &str| p.split('/').nth(1).map(str::to_string);
        wanted.iter().all(|w| wanted.iter().any(|o| group(o) == group(w) && have.iter().any(|h| h.0 == *o)))
    }

    /// Số họ có ít nhất một tag được hiện.
    pub fn family_count(&self) -> usize {
        self.families.len()
    }
}

/// Tách một dòng CSV; trường trong ngoặc kép được chứa dấu phẩy (vị trí trục "opsz,wght@14,900").
fn fields(line: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let (mut start, mut quoted) = (0, false);
    for (i, c) in line.char_indices() {
        match c {
            '"' => quoted = !quoted,
            ',' if !quoted => {
                out.push(line[start..i].trim_matches('"'));
                start = i + 1;
            }
            _ => {}
        }
    }
    out.push(line[start..].trim_matches('"'));
    out
}

pub struct TagsCache {
    dir: PathBuf,
    ttl: u64,
}

impl TagsCache {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into(), ttl: REFRESH_SECS }
    }

    pub fn with_ttl(mut self, secs: u64) -> Self {
        self.ttl = secs;
        self
    }

    pub fn load(&self) -> Option<TagTable> {
        TagTable::parse(&std::fs::read(self.dir.join(FILE)).ok()?)
    }

    fn meta(&self) -> Option<Meta> {
        std::fs::metadata(self.dir.join(FILE)).ok()?;
        serde_json::from_slice(&std::fs::read(self.dir.join(META)).ok()?).ok()
    }

    /// Làm mới từ `url` (tối đa một lần mỗi 24 giờ trừ khi `force`). Lỗi mạng/dữ liệu không đụng bản cache.
    pub async fn refresh(&self, client: &reqwest::Client, url: &str, local_only: bool, now: u64, force: bool) -> Result<Refresh, RefreshError> {
        let meta = self.meta();
        if !force && meta.as_ref().is_some_and(|m| m.fetched_at <= now && now - m.fetched_at < self.ttl) {
            return Ok(Refresh::Fresh);
        }
        let etag = meta.as_ref().and_then(|m| m.etag.clone());
        let (outcome, etag) = match http::get(client, url, local_only, etag.as_deref(), MAX_DOWNLOAD).await? {
            Got::NotModified if meta.is_some() => (Refresh::Unchanged, etag),
            Got::NotModified => return Err(RefreshError::Invalid),
            Got::Body { bytes, etag } => {
                TagTable::parse(&bytes).ok_or(RefreshError::Invalid)?;
                std::fs::create_dir_all(&self.dir).map_err(|e| RefreshError::Io(e.to_string()))?;
                write_atomic(&self.dir.join(FILE), &bytes)?;
                (Refresh::Updated, etag)
            }
        };
        write_atomic(&self.dir.join(META), &serde_json::to_vec(&Meta { fetched_at: now, etag }).expect("meta serialises"))?;
        Ok(outcome)
    }
}
