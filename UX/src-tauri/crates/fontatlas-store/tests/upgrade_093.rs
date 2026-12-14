//! Nâng cấp thẳng từ 0.9.3 (library v8, user 26) lên bản hiện tại: dữ liệu còn nguyên, Smart Set và facet hãng dùng được.
mod common;
use common::*;
use fontatlas_store::{LIBRARY_FILE, LIBRARY_VERSION, USER_FILE, USER_VERSION, create_v093_for_test, parse_rules};
use rusqlite::Connection;

#[test]
fn upgrade_from_0_9_3_keeps_user_data_and_adds_makers_and_smart_sets() {
    let d = tmp();
    {
        let lib = Connection::open(d.path().join(LIBRARY_FILE)).unwrap();
        let user = Connection::open(d.path().join(USER_FILE)).unwrap();
        create_v093_for_test(&lib, &user);
        lib.execute_batch(
            "INSERT INTO files(file_id,hash,size,container,num_faces,first_seen_at) VALUES (1, zeroblob(32), 1, 'sfnt', 1, 0);
             INSERT INTO file_locations(file_id,source_id,path,size,mtime_ns,last_seen_at) VALUES (1, 1, '/x/a.ttf', 1, 0, 0);
             INSERT INTO faces(face_id,file_id,face_index,family_name,manufacturer,designer,outline_format,license_class,vi_status,family_key,search_text)
               VALUES (1, 1, 0, 'A', 'Monotype Imaging Inc.', 'Đỗ Văn', 'glyf', 'ofl', 'full', 'a', 'a');",
        )
        .unwrap();
        user.execute_batch(
            "INSERT INTO collections(collection_id,name,position,created_at,updated_at) VALUES (5,'Cũ',0,1,1);
             INSERT INTO collection_items(collection_id,hash,face_index,added_at) VALUES (5, zeroblob(32), 0, 1);
             INSERT INTO activation_state(hash,state,scope,method,updated_at) VALUES (zeroblob(32),'active','session','fake',1);
             INSERT INTO activation_reasons(hash,reason,added_at) VALUES (zeroblob(32),'collection:5',1);",
        )
        .unwrap();
    }
    let mut s = open_store(d.path());
    assert_eq!(count(&s, "PRAGMA user_version") as u32, LIBRARY_VERSION);
    assert_eq!(count(&s, "PRAGMA u.user_version") as u32, USER_VERSION);
    assert!(std::fs::read_dir(d.path().join("backups")).unwrap().count() >= 2, "sao lưu cả hai DB trước khi nâng");
    let old = s.collections().unwrap().pop().unwrap();
    assert_eq!((old.id, old.name.as_str(), old.item_count, old.smart), (5, "Cũ", 1, false));
    assert_eq!(count(&s, "SELECT count(*) FROM u.activation_reasons"), 1);
    assert_eq!(count(&s, "SELECT count(*) FROM face_makers WHERE (kind='foundry' AND key='monotype') OR (kind='designer' AND key='do van')"), 2);
    let rules = parse_rules(r#"{"v":1,"match":"all","rules":[{"field":"foundry","op":"is","value":"monotype"}]}"#).unwrap();
    let id = s.create_smart_set("Mới", None, &rules).unwrap();
    assert!(id > 5);
    let before = s.smart_data_stamp().unwrap();
    s.conn().execute("UPDATE faces SET license_class='other'", []).unwrap();
    assert_ne!(s.smart_data_stamp().unwrap(), before, "trigger đếm thay đổi đã có sau nâng cấp");
}
