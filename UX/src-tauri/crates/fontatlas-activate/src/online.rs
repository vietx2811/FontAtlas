//! Online Sources (phần của 06): sau khi tải font Google, kích hoạt; kiểm file thiết kế → font thiếu có trên Google Fonts thì tự tải + kích hoạt
//! ("tải luôn", có Undo); ưu tiên bản ở Local Folder nếu trùng; không có thì chỉ ra đường tới Adobe Fonts (chỉ đọc, xem `adobe`).
//!
//! Danh mục + tải + kiểm sha256 + ghi `provenance.json` + lập chỉ mục là việc của store (02): ở đây chỉ là `OnlineSource`.

use std::collections::HashMap;

use fontatlas_store::FaceKey;

use crate::adobe::find_on_adobe_url;
use crate::types::{ActivationError, ActivationReport, FileOutcome};

/// Một font mà thiết kế cần nhưng thư viện chưa có.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MissingFont {
    pub ps: Option<String>,
    pub family: Option<String>,
    pub style: Option<String>,
}

impl MissingFont {
    fn family_label(&self) -> String {
        self.family.clone().or_else(|| self.ps.clone()).unwrap_or_default()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OnlineFace {
    pub postscript_name: String,
    pub version: String,
}

/// Một family có trong danh mục Google Fonts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OnlineFamily {
    pub family: String,
    pub faces: Vec<OnlineFace>,
}

/// Mã lỗi khớp store của 02 (`gf_download`): offline, disabled, sha_mismatch, not_in_catalog, not_writable, io_failed.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum OnlineError {
    /// Không có mạng / GitHub không trả lời.
    #[error("không kết nối được nguồn trực tuyến: {0}")]
    Offline(String),
    /// Cài đặt "Dùng nguồn trực tuyến" đang tắt.
    #[error("nguồn trực tuyến đang tắt")]
    Disabled,
    /// sha256 không khớp danh mục: file bị bỏ.
    #[error("file tải về không khớp sha256: {0}")]
    ShaMismatch(String),
    #[error("không có trong danh mục Google Fonts")]
    NotInCatalog,
    #[error("thư mục tải về không ghi được: {0}")]
    NotWritable(String),
    #[error("{0}")]
    IoFailed(String),
}

impl OnlineError {
    pub fn code(&self) -> &'static str {
        match self {
            OnlineError::Offline(_) => "offline",
            OnlineError::Disabled => "disabled",
            OnlineError::ShaMismatch(_) => "sha_mismatch",
            OnlineError::NotInCatalog => "not_in_catalog",
            OnlineError::NotWritable(_) => "not_writable",
            OnlineError::IoFailed(_) => "io_failed",
        }
    }
}

/// Phần của 02: tra danh mục (đọc cache, không mạng) và tải + kiểm + lập chỉ mục.
pub trait OnlineSource {
    fn lookup(&self, font: &MissingFont) -> Result<Option<OnlineFamily>, OnlineError>;
    /// Tải mọi style của family vào thư mục quản lý, kiểm sha256, ghi licence + `provenance.json`, lập chỉ mục. Trả face đã lập chỉ mục.
    fn fetch(&self, family: &OnlineFamily) -> Result<Vec<FaceKey>, OnlineError>;
}

/// Bản đã có ở Local Folder (khớp PostScript name + version). Không tính thư mục tải về của Google.
pub trait LocalIndex {
    fn find(&self, postscript_name: &str, version: &str) -> Option<FaceKey>;
}

#[derive(Debug, Clone, Copy)]
pub struct ResolveOptions {
    /// Cài đặt "Dùng nguồn trực tuyến". Tắt = không gọi mạng, không tự tải.
    pub online_enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OnlineResolution {
    /// Đã bật bản có sẵn ở Local Folder (không tải). `undo` = face mới bật lần này (rỗng nếu đã bật từ trước).
    UsedLocal { family: String, faces: Vec<FaceKey>, undo: Vec<FaceKey> },
    /// Đã tải từ Google Fonts + bật. UI: "Đã tải từ Google Fonts" + Undo (tắt `undo`; không xoá file).
    Downloaded { family: String, faces: Vec<FaceKey>, undo: Vec<FaceKey> },
    /// Không có trên Google Fonts / Local Folder: gợi ý Adobe Fonts (mở trình duyệt).
    NotFound { adobe_url: String },
    /// Nguồn trực tuyến đang tắt.
    Disabled { adobe_url: String },
    /// Có trên Google Fonts nhưng không dùng được (offline, sha256 sai, kích hoạt lỗi/cần xác nhận).
    Failed { family: String, code: String, message: String, adobe_url: String },
}

fn usable(o: &FileOutcome) -> bool {
    matches!(o, FileOutcome::Activated | FileOutcome::AlreadyActive | FileOutcome::AlreadyAvailable { .. })
}

fn hex(h: &[u8; 32]) -> String {
    h.iter().map(|b| format!("{b:02x}")).collect()
}

/// Kích hoạt các face vừa tải/lập chỉ mục (đường kích hoạt sau tải của Online Sources): tất cả phải dùng được, không ép khi xung đột.
/// Trả các face MỚI bật lần này (để Undo = tắt đúng các face đó, không xoá file), hoặc (mã, thông báo) với mã `conflict`/mã lỗi của engine.
/// `activate` là đường kích hoạt hiện có của app (cùng lý do/scope như bật thủ công từ design-file check).
pub fn activate_fetched(
    activate: &dyn Fn(&[FaceKey]) -> Result<ActivationReport, ActivationError>,
    keys: &[FaceKey],
) -> Result<Vec<FaceKey>, (String, String)> {
    activate_all(activate, keys)
}

/// Kích hoạt `keys`; tất cả phải dùng được. Trả (face, face mới bật) hoặc (mã, thông báo).
fn activate_all(activate: &dyn Fn(&[FaceKey]) -> Result<ActivationReport, ActivationError>, keys: &[FaceKey]) -> Result<Vec<FaceKey>, (String, String)> {
    let rep = activate(keys).map_err(|e| ("activation_failed".to_string(), e.to_string()))?;
    if let Some(bad) = rep.results.iter().find(|r| !usable(&r.outcome)) {
        let code = match &bad.outcome {
            FileOutcome::NeedsConfirmation { .. } => "conflict".to_string(),
            FileOutcome::Failed { code, .. } => code.clone(),
            _ => "activation_failed".to_string(),
        };
        return Err((code, format!("không kích hoạt được {}", bad.hash_hex)));
    }
    let fresh: Vec<FaceKey> =
        keys.iter().filter(|k| rep.results.iter().any(|r| r.hash_hex == hex(&k.hash) && r.outcome == FileOutcome::Activated)).copied().collect();
    Ok(fresh)
}

/// Với mỗi font thiếu: danh mục → (Local Folder trước) → tải → bật. Một family chỉ xử lý một lần trong một lượt.
pub fn resolve_missing(
    opts: ResolveOptions,
    source: &dyn OnlineSource,
    local: &dyn LocalIndex,
    activate: &dyn Fn(&[FaceKey]) -> Result<ActivationReport, ActivationError>,
    missing: &[MissingFont],
) -> Vec<OnlineResolution> {
    let mut done: HashMap<String, OnlineResolution> = HashMap::new();
    missing
        .iter()
        .map(|m| {
            let adobe_url = find_on_adobe_url(&m.family_label());
            if !opts.online_enabled {
                return OnlineResolution::Disabled { adobe_url };
            }
            let fam = match source.lookup(m) {
                Ok(Some(f)) => f,
                Ok(None) => return OnlineResolution::NotFound { adobe_url },
                Err(OnlineError::Disabled) => return OnlineResolution::Disabled { adobe_url },
                Err(OnlineError::NotInCatalog) => return OnlineResolution::NotFound { adobe_url },
                Err(e) => return OnlineResolution::Failed { family: m.family_label(), code: e.code().into(), message: e.to_string(), adobe_url },
            };
            if let Some(r) = done.get(&fam.family) {
                return r.clone();
            }
            let local_keys: Option<Vec<FaceKey>> = fam.faces.iter().map(|f| local.find(&f.postscript_name, &f.version)).collect();
            let fail = |code: String, message: String| OnlineResolution::Failed { family: fam.family.clone(), code, message, adobe_url: adobe_url.clone() };
            let res = match local_keys.filter(|k| !k.is_empty()) {
                Some(keys) => match activate_all(activate, &keys) {
                    Ok(undo) => OnlineResolution::UsedLocal { family: fam.family.clone(), faces: keys, undo },
                    Err((c, m)) => fail(c, m),
                },
                None => match source.fetch(&fam) {
                    Err(OnlineError::NotInCatalog) => OnlineResolution::NotFound { adobe_url: adobe_url.clone() },
                    Err(OnlineError::Disabled) => OnlineResolution::Disabled { adobe_url: adobe_url.clone() },
                    Err(e) => fail(e.code().into(), e.to_string()),
                    Ok(keys) if keys.is_empty() => fail("io_failed".into(), "không có face nào sau khi tải".into()),
                    Ok(keys) => match activate_all(activate, &keys) {
                        Ok(undo) => OnlineResolution::Downloaded { family: fam.family.clone(), faces: keys, undo },
                        Err((c, m)) => fail(c, m),
                    },
                },
            };
            done.insert(fam.family.clone(), res.clone());
            res
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::FileResult;
    use std::cell::RefCell;

    fn key(n: u8) -> FaceKey {
        FaceKey { hash: [n; 32], face_index: 0 }
    }
    fn mf(fam: &str) -> MissingFont {
        MissingFont { family: Some(fam.into()), ..Default::default() }
    }
    fn fam(name: &str, ps: &[&str]) -> OnlineFamily {
        OnlineFamily { family: name.into(), faces: ps.iter().map(|p| OnlineFace { postscript_name: (*p).into(), version: "1.0".into() }).collect() }
    }

    #[derive(Default)]
    struct Fake {
        catalog: Vec<(OnlineFamily, Vec<FaceKey>)>,
        fetched: RefCell<Vec<String>>,
        fetch_err: Option<OnlineError>,
        lookup_err: Option<OnlineError>,
    }
    impl OnlineSource for Fake {
        fn lookup(&self, f: &MissingFont) -> Result<Option<OnlineFamily>, OnlineError> {
            if let Some(e) = &self.lookup_err {
                return Err(e.clone());
            }
            Ok(self.catalog.iter().find(|(c, _)| Some(&c.family) == f.family.as_ref()).map(|(c, _)| c.clone()))
        }
        fn fetch(&self, f: &OnlineFamily) -> Result<Vec<FaceKey>, OnlineError> {
            if let Some(e) = &self.fetch_err {
                return Err(e.clone());
            }
            self.fetched.borrow_mut().push(f.family.clone());
            Ok(self.catalog.iter().find(|(c, _)| c.family == f.family).unwrap().1.clone())
        }
    }
    #[derive(Default)]
    struct Local(Vec<(String, FaceKey)>);
    impl LocalIndex for Local {
        fn find(&self, ps: &str, _v: &str) -> Option<FaceKey> {
            self.0.iter().find(|(p, _)| p == ps).map(|(_, k)| *k)
        }
    }
    fn report(keys: &[FaceKey], out: impl Fn(usize) -> FileOutcome) -> ActivationReport {
        ActivationReport {
            results: keys
                .iter()
                .enumerate()
                .map(|(i, k)| FileResult {
                    hash_hex: hex(&k.hash),
                    path: None,
                    requested_faces: vec![0],
                    extra_faces: vec![],
                    outcome: out(i),
                    replaced: vec![],
                    warning: None,
                })
                .collect(),
            ..Default::default()
        }
    }
    const ON: ResolveOptions = ResolveOptions { online_enabled: true };

    #[test]
    fn downloads_then_activates_with_undo() {
        let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular", "Inter-Bold"]), vec![key(1), key(2)])], ..Default::default() };
        let act = |k: &[FaceKey]| Ok(report(k, |_| FileOutcome::Activated));
        let r = resolve_missing(ON, &src, &Local::default(), &act, &[mf("Inter")]);
        assert_eq!(r, vec![OnlineResolution::Downloaded { family: "Inter".into(), faces: vec![key(1), key(2)], undo: vec![key(1), key(2)] }]);
    }

    #[test]
    fn already_active_faces_are_not_in_undo() {
        let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular", "Inter-Bold"]), vec![key(1), key(2)])], ..Default::default() };
        let act = |k: &[FaceKey]| Ok(report(k, |i| if i == 0 { FileOutcome::AlreadyActive } else { FileOutcome::Activated }));
        let OnlineResolution::Downloaded { undo, .. } = resolve_missing(ON, &src, &Local::default(), &act, &[mf("Inter")]).remove(0) else { panic!() };
        assert_eq!(undo, vec![key(2)]);
    }

    #[test]
    fn local_folder_copy_wins_and_nothing_is_downloaded() {
        let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular"]), vec![key(9)])], ..Default::default() };
        let local = Local(vec![("Inter-Regular".into(), key(5))]);
        let act = |k: &[FaceKey]| Ok(report(k, |_| FileOutcome::Activated));
        let r = resolve_missing(ON, &src, &local, &act, &[mf("Inter")]);
        assert_eq!(r, vec![OnlineResolution::UsedLocal { family: "Inter".into(), faces: vec![key(5)], undo: vec![key(5)] }]);
        assert!(src.fetched.borrow().is_empty());
    }

    #[test]
    fn partial_local_copy_still_downloads_whole_family() {
        let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular", "Inter-Bold"]), vec![key(1), key(2)])], ..Default::default() };
        let local = Local(vec![("Inter-Regular".into(), key(5))]);
        let act = |k: &[FaceKey]| Ok(report(k, |_| FileOutcome::Activated));
        let r = resolve_missing(ON, &src, &local, &act, &[mf("Inter")]);
        assert!(matches!(r[0], OnlineResolution::Downloaded { .. }));
        assert_eq!(*src.fetched.borrow(), vec!["Inter".to_string()]);
    }

    #[test]
    fn unknown_family_points_to_adobe_fonts() {
        let act = |k: &[FaceKey]| Ok(report(k, |_| FileOutcome::Activated));
        let r = resolve_missing(ON, &Fake::default(), &Local::default(), &act, &[mf("Proxima Nova")]);
        assert_eq!(r, vec![OnlineResolution::NotFound { adobe_url: "https://fonts.adobe.com/search?query=Proxima%20Nova".into() }]);
    }

    #[test]
    fn disabled_means_no_lookup_no_fetch() {
        let src = Fake { lookup_err: Some(OnlineError::IoFailed("must not be called".into())), ..Default::default() };
        let act = |_: &[FaceKey]| -> Result<ActivationReport, ActivationError> { panic!("must not activate") };
        let r = resolve_missing(ResolveOptions { online_enabled: false }, &src, &Local::default(), &act, &[mf("Inter")]);
        assert!(matches!(r[0], OnlineResolution::Disabled { .. }));
    }

    #[test]
    fn offline_and_bad_hash_fail_without_activating() {
        for (e, code) in [(OnlineError::Offline("x".into()), "offline"), (OnlineError::ShaMismatch("x".into()), "sha_mismatch"), (OnlineError::NotWritable("x".into()), "not_writable"), (OnlineError::IoFailed("x".into()), "io_failed")] {
            let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular"]), vec![key(1)])], fetch_err: Some(e), ..Default::default() };
            let act = |_: &[FaceKey]| -> Result<ActivationReport, ActivationError> { panic!("must not activate") };
            let OnlineResolution::Failed { code: c, adobe_url, .. } = resolve_missing(ON, &src, &Local::default(), &act, &[mf("Inter")]).remove(0) else { panic!() };
            assert_eq!(c, code);
            assert!(adobe_url.contains("fonts.adobe.com"));
        }
    }

    #[test]
    fn store_side_disabled_and_not_in_catalog_map_to_their_own_outcomes() {
        let act = |_: &[FaceKey]| -> Result<ActivationReport, ActivationError> { panic!("must not activate") };
        for (e, want_disabled) in [(OnlineError::Disabled, true), (OnlineError::NotInCatalog, false)] {
            let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular"]), vec![key(1)])], fetch_err: Some(e), ..Default::default() };
            let r = resolve_missing(ON, &src, &Local::default(), &act, &[mf("Inter")]).remove(0);
            assert_eq!(matches!(r, OnlineResolution::Disabled { .. }), want_disabled);
            assert!(matches!(r, OnlineResolution::Disabled { .. } | OnlineResolution::NotFound { .. }));
        }
    }

    #[test]
    fn conflict_is_reported_not_forced() {
        let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular"]), vec![key(1)])], ..Default::default() };
        let act = |k: &[FaceKey]| Ok(report(k, |_| FileOutcome::NeedsConfirmation { conflicts: vec![] }));
        let OnlineResolution::Failed { code, .. } = resolve_missing(ON, &src, &Local::default(), &act, &[mf("Inter")]).remove(0) else { panic!() };
        assert_eq!(code, "conflict");
    }

    #[test]
    fn same_family_is_fetched_once_per_batch() {
        let src = Fake { catalog: vec![(fam("Inter", &["Inter-Regular"]), vec![key(1)])], ..Default::default() };
        let act = |k: &[FaceKey]| Ok(report(k, |_| FileOutcome::Activated));
        let r = resolve_missing(ON, &src, &Local::default(), &act, &[mf("Inter"), mf("Inter")]);
        assert_eq!(r[0], r[1]);
        assert_eq!(src.fetched.borrow().len(), 1);
    }
}
