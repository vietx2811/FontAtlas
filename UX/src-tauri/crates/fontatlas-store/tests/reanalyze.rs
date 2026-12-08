//! Phân tích lại theo file: chọn đích (kể cả nguồn không quét: Library, font lẻ) và ghi đè kết quả, không đụng vị trí.
mod common;
use common::*;
use fontatlas_store::{FaceKey, SourceKind, Store};

fn make_stale(s: &Store) {
    s.conn().execute_batch("UPDATE analyses SET analyzer_version='core-old', anatomy_json='[]'; UPDATE pipeline_state SET version='core-old' WHERE stage IN ('load','analysis');").unwrap();
}

/// Một font lẻ và một font trong thư mục theo dõi.
fn two_sources(d: &std::path::Path) -> (Store, i64, i64) {
    let mut s = open_store(&d.join("db"));
    let loose = s.add_source(SourceKind::Loose, "Font lẻ", None).unwrap();
    let dir = d.join("F");
    std::fs::create_dir_all(&dir).unwrap();
    let watched = s.add_source(SourceKind::Directory, "F", Some(&dir)).unwrap();
    std::fs::copy(core_fixture("roboto.ttf"), d.join("roboto.ttf")).unwrap();
    s.import_files(loose, &[d.join("roboto.ttf")]).unwrap();
    std::fs::copy(core_fixture("bebas_neue.ttf"), dir.join("eb.ttf")).unwrap();
    s.rescan_source(watched).unwrap();
    (s, loose, watched)
}

#[test]
fn stale_targets_are_the_files_no_directory_scan_would_ever_visit() {
    let d = tmp();
    let (s, _, watched) = two_sources(d.path());
    assert!(s.stale_targets(&[watched], &[]).unwrap().is_empty(), "đang đúng phiên bản thì không có gì");
    make_stale(&s);
    let t = s.stale_targets(&[watched], &[]).unwrap();
    assert_eq!(t.len(), 1, "file thư mục để cho lượt quét: {t:?}");
    assert_eq!(t[0].paths, vec![d.path().join("roboto.ttf")]);
}

#[test]
fn targets_of_faces_give_one_entry_per_file_and_skip_unknown_keys() {
    let d = tmp();
    let (s, _, _) = two_sources(d.path());
    let keys: Vec<FaceKey> = s.faces_at(&[d.path().join("roboto.ttf").to_string_lossy().into()], &[]).unwrap().into_iter().map(|x| x.1).collect();
    let mut asked = keys.clone();
    asked.extend(keys.clone());
    asked.push(FaceKey { hash: [7; 32], face_index: 0 });
    let t = s.reanalyze_targets(&asked, &[]).unwrap();
    assert_eq!(t.len(), 1);
    assert_eq!(t[0].hash, keys[0].hash);
}

#[test]
fn rewriting_replaces_the_stored_analysis_and_leaves_locations_alone() {
    let d = tmp();
    let (mut s, loose, watched) = two_sources(d.path());
    make_stale(&s);
    let loc = |s: &Store| count(s, "SELECT count(*) * 1000000 + sum(source_id * 1000 + scan_gen) FROM file_locations");
    let before = loc(&s);
    let t = s.stale_targets(&[watched], &[]).unwrap();
    let report = fontatlas_core::analyze_path(&t[0].paths[0]).unwrap();
    assert!(s.rewrite_analysis(&t[0].hash, Ok(&report)).unwrap() > 0);
    assert!(s.stale_targets(&[watched], &[]).unwrap().is_empty());
    assert_eq!(loc(&s), before);
    assert_eq!(count(&s, &format!("SELECT count(*) FROM file_locations WHERE source_id={loose}")), 1);
    assert_eq!(count(&s, "SELECT count(*) FROM analyses WHERE anatomy_json='[]'"), count(&s, "SELECT count(*) FROM analyses WHERE analyzer_version='core-old'"), "chỉ file đã làm lại được thay");
}

#[test]
fn a_failed_rewrite_keeps_the_old_data_and_is_not_retried_forever() {
    let d = tmp();
    let (mut s, _, watched) = two_sources(d.path());
    make_stale(&s);
    let t = s.stale_targets(&[watched], &[]).unwrap();
    let faces = count(&s, "SELECT count(*) FROM analyses");
    s.rewrite_analysis(&t[0].hash, Err(("parse", "hỏng"))).unwrap();
    assert_eq!(count(&s, "SELECT count(*) FROM analyses"), faces);
    assert!(s.stale_targets(&[watched], &[]).unwrap().is_empty());
    // lỗi đọc đĩa là tạm thời: lần sau thử lại
    s.rewrite_analysis(&t[0].hash, Err(("io", "ổ rút"))).unwrap();
    assert_eq!(s.stale_targets(&[watched], &[]).unwrap().len(), 1);
}

#[test]
fn forgetting_derived_measurements_queues_traits_and_languages_again() {
    let d = tmp();
    let (s, _, _) = two_sources(d.path());
    let keys: Vec<FaceKey> = s.faces_at(&[d.path().join("roboto.ttf").to_string_lossy().into()], &[]).unwrap().into_iter().map(|x| x.1).collect();
    for k in &keys {
        s.put_face_traits(k, "t1", &[]).unwrap();
        s.conn().execute("INSERT INTO face_traits (hash, face_index, traits_version, trait_id, quality) VALUES (?1,?2,'t1','x','measured')", rusqlite::params![&k.hash[..], k.face_index]).unwrap();
        s.put_face_langs(k, "l1", &[]).unwrap();
    }
    let before = (s.traits_pending("t1", 99).unwrap().len(), s.lang_pending("l1", 99).unwrap().len());
    s.forget_derived(&[keys[0].hash]).unwrap();
    assert_eq!(s.traits_pending("t1", 99).unwrap().len(), before.0 + keys.len());
    assert_eq!(s.lang_pending("l1", 99).unwrap().len(), before.1 + keys.len());
}

#[test]
fn untouchable_sources_are_never_offered_for_reading() {
    let d = tmp();
    let (s, loose, watched) = two_sources(d.path());
    make_stale(&s);
    assert!(s.stale_targets(&[watched], &[loose]).unwrap().is_empty());
    let keys: Vec<FaceKey> = s.faces_at(&[d.path().join("roboto.ttf").to_string_lossy().into()], &[]).unwrap().into_iter().map(|x| x.1).collect();
    let t = s.reanalyze_targets(&keys, &[loose]).unwrap();
    assert!(t[0].paths.is_empty() && t[0].blocked && !t[0].cloud_only);
}
